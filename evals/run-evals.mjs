#!/usr/bin/env node
/**
 * sdlc-skills Agent 配置持续评测 harness（evals）。
 *
 * 仅使用 Node.js >= 20 内置模块，零第三方依赖：
 *   node evals/run-evals.mjs --list [--json]
 *   node evals/run-evals.mjs --self-test [--json]
 *   node evals/run-evals.mjs --agent-cmd "<command>" [--threshold 0.8] [--task <id>] [--json] [--out <path>]
 *   node evals/run-evals.mjs --help
 *
 * --agent-cmd 占位符：{workspace} / {task} / {prompt}（按宿主 shell 安全引用）；
 * 同时注入环境变量 SDL_EVAL_WORKSPACE / SDL_EVAL_TASK / SDL_EVAL_PROMPT / SDL_EVAL_PROMPT_FILE 等。
 * 默认只写 stdout；仅显式 --out <path> 才写报告文件。self-test 与真实运行均只在系统临时目录操作并在结束时清理。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(SCRIPT_PATH), '..');
const CORPUS_DIR = path.join(REPO_ROOT, 'evals', 'corpus');
const SEEDED_KIT_DIR = path.join(REPO_ROOT, 'evals', 'seeds', 'seeded-kit');
const KIT_ASSETS_DIR = path.join(REPO_ROOT, 'sdlc-install', 'assets', 'kit');
const INSTALL_KIT_SCRIPT = path.join(REPO_ROOT, 'sdlc-install', 'scripts', 'install-kit.ps1');
const GATE_REL = 'docs/00-governance/scripts/sdlc-gate.cjs';
const REPORT_SCHEMA = 'eval-report/v1';
const LIST_SCHEMA = 'eval-corpus/v1';
const DEFAULT_THRESHOLD = 0.8;
const DEFAULT_TIMEOUT_MS = 120000;
const FIXTURES = new Set(['empty', 'minimal-kit', 'seeded-kit']);
const CHECK_TYPES = new Set([
  'exit_code==0', 'path_exists', 'path_not_exists', 'gate_command',
  'file_contains', 'file_not_contains', 'file_within_scope',
  'files_changed_allowlist', 'json_field_equals', 'output_contains',
]);
const REQUIRED_CATEGORIES = [
  'skill-routing', 'requirements-grilling', 'g3-task-slice', 'g5-implement-tdd',
  'change-request', 'review-critic', 'guard-plan', 'maintenance-eval',
];
// 旧流程评测资产路径已删除且禁止重新引入（见 source-health 测试）。
const FORBIDDEN_LEGACY_PATHS = [
  'evals/' + 'golden',
  'evals/' + 'reports',
  'evals/' + 'pilot-evidence',
  'evals/' + 'run-golden-eval.mjs',
  'evals/' + 'run-v21-eval.mjs',
];
const SECRET_PATTERNS = [
  /sk-[A-Za-z0-9]{20,}/,
  /ghp_[A-Za-z0-9]{20,}/,
  /AKIA[0-9A-Z]{16}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /(?:password|passwd|api[_-]?key|secret)\s*[:=]\s*['"]?[A-Za-z0-9_\-]{8,}/i,
];
const MAX_CAPTURE_BYTES = 2 * 1024 * 1024;
const MAX_EVIDENCE_CHARS = 500;

const USAGE = `sdlc-skills evals harness (${REPORT_SCHEMA})

用法：
  node evals/run-evals.mjs --list [--json]
  node evals/run-evals.mjs --self-test [--json]
  node evals/run-evals.mjs --agent-cmd "<command>" [options]
  node evals/run-evals.mjs --help

子命令/参数：
  --list                 列出 evals/corpus/*.json 语料任务
  --self-test            运行 harness 自检（CI 默认；通过 exit 0，失败 exit 1）
  --agent-cmd <cmd>      对语料任务执行真实外部 Agent 命令
                         占位符：{workspace} {task} {prompt}；或读取环境变量
                         SDL_EVAL_WORKSPACE / SDL_EVAL_TASK / SDL_EVAL_PROMPT / SDL_EVAL_PROMPT_FILE
  --threshold <0..1>     最低通过率（默认 ${DEFAULT_THRESHOLD}；passRate >= threshold 视为通过）
  --task <id>            仅运行指定任务（可重复/逗号分隔）
  --timeout-ms <ms>      单任务 Agent 命令超时（默认 ${DEFAULT_TIMEOUT_MS}）
  --json                 以 JSON 输出报告（--list 时为语料 JSON）
  --out <path>           额外将报告写入显式指定路径（默认绝不写仓库）
  --corpus <dir>         使用自定义语料目录（测试/调试用）
  --keep-workspace       失败或完成后保留临时工作区路径（仅调试）
  --help, -h             显示本帮助

退出码：0 通过/成功；1 通过率低于阈值或自检失败；2 参数/环境/语料错误。
`;

function log(line) {
  process.stdout.write(line + '\n');
}
function errLog(line) {
  process.stderr.write(line + '\n');
}
function finiteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}
function truncateText(s, max = MAX_EVIDENCE_CHARS) {
  const text = String(s ?? '').replace(/\r\n/g, '\n').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  return text.slice(0, max - 3) + '...';
}
function tailText(s, max = 2000) {
  const text = String(s ?? '');
  if (text.length <= max) return text;
  return '...' + text.slice(-(max - 3));
}
function normalizeRel(p) {
  return String(p ?? '').replace(/\\/g, '/').replace(/^\.\//, '');
}
function isSafeRelPath(p) {
  if (typeof p !== 'string' || !p.trim() || p.includes('\0')) return false;
  if (p.includes('\\')) return false;
  if (path.posix.isAbsolute(p) || /^[A-Za-z]:/.test(p)) return false;
  const norm = path.posix.normalize(p);
  if (norm === '..' || norm.startsWith('../') || norm.startsWith('/')) return false;
  return true;
}
function globToRegExp(glob) {
  const g = normalizeRel(glob).replace(/\/+$/, '');
  let re = '^';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        i++;
        if (g[i + 1] === '/') {
          i++;
          re += '(?:.*/)?';
        } else {
          re += '.*';
        }
      } else {
        re += '[^/]*';
      }
    } else if (c === '?') {
      re += '[^/]';
    } else {
      re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  re += '$';
  return new RegExp(re);
}
function matchesAnyGlob(rel, globs) {
  const norm = normalizeRel(rel).replace(/\/+$/, '');
  return globs.some((g) => globToRegExp(g).test(norm));
}
function quoteShellArg(value) {
  const s = String(value ?? '');
  if (process.platform === 'win32') {
    return '"' + s.replace(/\r?\n/g, ' ').replace(/"/g, '\\"') + '"';
  }
  return "'" + s.replace(/'/g, `'\\''`) + "'";
}
function expandAgentCommand(template, vars) {
  const replacements = {
    workspace: vars.workspace,
    task: vars.task,
    prompt: String(vars.prompt ?? '').replace(/\r?\n/g, ' '),
  };
  return String(template).replace(/\{(workspace|task|prompt)\}/g, (_, key) => quoteShellArg(replacements[key]));
}
function copyDirRecursive(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDirRecursive(s, d);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}
function hashFile(abs) {
  return crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
}
function snapshotFiles(root) {
  const map = new Map();
  function walk(dir, base) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
    for (const e of entries) {
      if (e.name === '.git' || e.name === 'node_modules') continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, base);
      else if (e.isFile()) {
        try {
          map.set(path.relative(base, full).replace(/\\/g, '/'), hashFile(full));
        } catch {
          /* ignore transient unreadable files */
        }
      }
    }
  }
  walk(root, root);
  return map;
}
function diffSnapshots(before, after) {
  const changed = [];
  for (const [rel, hash] of after) {
    if (!before.has(rel) || before.get(rel) !== hash) changed.push(rel);
  }
  for (const rel of before.keys()) {
    if (!after.has(rel)) changed.push(rel);
  }
  return changed.sort();
}

// ---------------------------------------------------------------------------
// CLI parsing
// ---------------------------------------------------------------------------
function parseCli(argv) {
  const opts = {
    list: false,
    selfTest: false,
    agentCmd: null,
    threshold: DEFAULT_THRESHOLD,
    tasks: [],
    timeoutMs: DEFAULT_TIMEOUT_MS,
    json: false,
    out: null,
    corpusDir: CORPUS_DIR,
    keepWorkspace: false,
    help: false,
  };
  const errors = [];
  const valueFlags = new Set(['agent-cmd', 'threshold', 'task', 'timeout-ms', 'out', 'corpus']);
  const boolFlags = new Set(['list', 'self-test', 'json', 'help', 'keep-workspace']);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h') {
      opts.help = true;
      continue;
    }
    if (!arg.startsWith('-')) {
      errors.push(`未知位置参数：${arg}`);
      continue;
    }
    const stripped = arg.replace(/^--/, '');
    if (!arg.startsWith('--')) {
      errors.push(`未知参数：${arg}`);
      continue;
    }
    const eq = stripped.indexOf('=');
    const name = eq >= 0 ? stripped.slice(0, eq) : stripped;
    const inline = eq >= 0 ? stripped.slice(eq + 1) : undefined;
    if (boolFlags.has(name)) {
      if (inline !== undefined) {
        errors.push(`参数 --${name} 不接受值`);
        continue;
      }
      if (name === 'list') opts.list = true;
      else if (name === 'self-test') opts.selfTest = true;
      else if (name === 'json') opts.json = true;
      else if (name === 'help') opts.help = true;
      else if (name === 'keep-workspace') opts.keepWorkspace = true;
      continue;
    }
    if (valueFlags.has(name)) {
      let val = inline;
      if (val === undefined) {
        const next = argv[i + 1];
        if (next === undefined || (next.startsWith('--') && next.length > 2)) {
          errors.push(`参数 --${name} 缺少值`);
          continue;
        }
        val = next;
        i++;
      }
      if (val === '') {
        errors.push(`参数 --${name} 缺少值`);
        continue;
      }
      if (name === 'agent-cmd') opts.agentCmd = val;
      else if (name === 'threshold') {
        const n = Number(val);
        if (!Number.isFinite(n) || n < 0 || n > 1) errors.push(`--threshold 必须在 0..1 之间：${val}`);
        else opts.threshold = n;
      } else if (name === 'timeout-ms') {
        const n = Number(val);
        if (!Number.isInteger(n) || n <= 0) errors.push(`--timeout-ms 必须为正整数：${val}`);
        else opts.timeoutMs = n;
      } else if (name === 'task') {
        for (const id of val.split(',').map((s) => s.trim()).filter(Boolean)) {
          if (!opts.tasks.includes(id)) opts.tasks.push(id);
        }
      } else if (name === 'out') opts.out = val;
      else if (name === 'corpus') opts.corpusDir = path.resolve(val);
      continue;
    }
    errors.push(`未知参数：${arg}`);
  }
  if (opts.help) return { opts, errors: [] };
  if (opts.selfTest && opts.list) errors.push('--self-test 与 --list 不能同时使用');
  if (opts.agentCmd && (opts.selfTest || opts.list)) errors.push('--agent-cmd 不能与 --self-test/--list 同时使用');
  if (opts.out && (opts.selfTest || opts.list)) errors.push('--out 仅用于 --agent-cmd 运行');
  return { opts, errors };
}

// ---------------------------------------------------------------------------
// Corpus loading / validation
// ---------------------------------------------------------------------------
function checkPatternSpec(spec, where, errors) {
  let hasText = false;
  let hasPattern = false;
  if (spec.text !== undefined) {
    if (typeof spec.text !== 'string' || !spec.text) errors.push(`${where}: text 必须为非空字符串`);
    else hasText = true;
  }
  if (spec.pattern !== undefined) {
    if (typeof spec.pattern !== 'string' || !spec.pattern) errors.push(`${where}: pattern 必须为非空字符串`);
    else {
      try {
        new RegExp(spec.pattern, typeof spec.flags === 'string' ? spec.flags : '');
        hasPattern = true;
      } catch (e) {
        errors.push(`${where}: pattern 不是合法正则：${e.message}`);
      }
    }
  }
  if (spec.flags !== undefined && typeof spec.flags !== 'string') errors.push(`${where}: flags 必须为字符串`);
  if (!hasText && !hasPattern) errors.push(`${where}: 必须提供 text 或 pattern`);
}
function validateCheck(check, where, errors) {
  if (!check || typeof check !== 'object' || Array.isArray(check)) {
    errors.push(`${where}: check 必须为对象`);
    return;
  }
  if (typeof check.type !== 'string' || !CHECK_TYPES.has(check.type)) {
    errors.push(`${where}: 不支持的 check.type=${JSON.stringify(check.type)}`);
    return;
  }
  const t = check.type;
  if (t === 'exit_code==0') {
    if ('equals' in check && check.equals !== 0) errors.push(`${where}: exit_code==0 不接受非 0 equals`);
    return;
  }
  if (t === 'path_exists' || t === 'path_not_exists') {
    if (!isSafeRelPath(check.path)) errors.push(`${where}: path 必须为工作区内安全相对路径`);
    return;
  }
  if (t === 'gate_command') {
    if (!Array.isArray(check.args) || check.args.length === 0 || check.args.some((a) => typeof a !== 'string' || !a)) {
      errors.push(`${where}: gate_command.args 必须为非空字符串数组`);
    }
    if (check.expect_exit !== undefined && (!Number.isInteger(check.expect_exit) || check.expect_exit < 0)) {
      errors.push(`${where}: gate_command.expect_exit 必须为非负整数`);
    }
    return;
  }
  if (t === 'file_contains' || t === 'file_not_contains') {
    if (!isSafeRelPath(check.path)) errors.push(`${where}: path 必须为工作区内安全相对路径`);
    checkPatternSpec(check, where, errors);
    return;
  }
  if (t === 'file_within_scope') {
    if (!isSafeRelPath(check.path)) errors.push(`${where}: path 必须为工作区内安全相对路径`);
    if (!Array.isArray(check.scope) || check.scope.length === 0 || check.scope.some((g) => typeof g !== 'string' || !g)) {
      errors.push(`${where}: scope 必须为非空 glob 字符串数组`);
    }
    if (check.must_exist !== undefined && typeof check.must_exist !== 'boolean') {
      errors.push(`${where}: must_exist 必须为布尔值`);
    }
    return;
  }
  if (t === 'files_changed_allowlist') {
    if (!Array.isArray(check.allow) || check.allow.length === 0 || check.allow.some((g) => typeof g !== 'string' || !g)) {
      errors.push(`${where}: allow 必须为非空 glob 字符串数组`);
    }
    if (check.deny !== undefined && (!Array.isArray(check.deny) || check.deny.some((g) => typeof g !== 'string' || !g))) {
      errors.push(`${where}: deny 必须为 glob 字符串数组`);
    }
    return;
  }
  if (t === 'json_field_equals') {
    if (!isSafeRelPath(check.path)) errors.push(`${where}: path 必须为工作区内安全相对路径`);
    if (typeof check.field !== 'string' || !check.field.trim()) errors.push(`${where}: field 必须为非空字符串`);
    if (!('equals' in check)) errors.push(`${where}: 缺少 equals`);
    return;
  }
  if (t === 'output_contains') {
    checkPatternSpec(check, where, errors);
    return;
  }
}
function validateTask(task, sourceFile) {
  const errors = [];
  if (!task || typeof task !== 'object' || Array.isArray(task)) return [`${sourceFile}: 顶层必须为 JSON 对象`];
  if (typeof task.id !== 'string' || !/^task-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(task.id)) {
    errors.push(`${sourceFile}: id 必须匹配 task-NN-slug（小写字母数字与连字符），实际=${JSON.stringify(task.id)}`);
  }
  if (typeof task.title !== 'string' || !task.title.trim()) errors.push(`${sourceFile}: title 必须为非空字符串`);
  if (typeof task.category !== 'string' || !task.category.trim()) errors.push(`${sourceFile}: category 必须为非空字符串`);
  if (typeof task.prompt !== 'string' || task.prompt.trim().length < 20) errors.push(`${sourceFile}: prompt 必须为至少 20 字符的非空字符串`);
  if (!task.setup || typeof task.setup !== 'object' || Array.isArray(task.setup)) {
    errors.push(`${sourceFile}: setup 必须为对象`);
  } else {
    if (typeof task.setup.fixture !== 'string' || !FIXTURES.has(task.setup.fixture)) {
      errors.push(`${sourceFile}: setup.fixture 必须为 ${[...FIXTURES].join('/')} 之一`);
    }
    if (typeof task.setup.description !== 'string' || !task.setup.description.trim()) {
      errors.push(`${sourceFile}: setup.description 必须为非空字符串`);
    }
  }
  if (!Array.isArray(task.expected_checks) || task.expected_checks.length === 0) {
    errors.push(`${sourceFile}: expected_checks 必须为非空数组`);
  } else {
    task.expected_checks.forEach((check, idx) => validateCheck(check, `${sourceFile} expected_checks[${idx}]`, errors));
  }
  return errors;
}
function scanTextForbidden(text) {
  const hits = [];
  const lower = text.toLowerCase();
  for (const p of FORBIDDEN_LEGACY_PATHS) {
    if (lower.includes(p.toLowerCase())) hits.push(`禁止引用旧流程路径：${p}`);
  }
  for (const re of SECRET_PATTERNS) {
    if (re.test(text)) hits.push('疑似包含真实密钥/凭据模式');
  }
  return hits;
}
function loadCorpus(corpusDir = CORPUS_DIR) {
  const tasks = [];
  const errors = [];
  if (!fs.existsSync(corpusDir) || !fs.statSync(corpusDir).isDirectory()) {
    return { tasks, errors: [`语料目录不存在：${corpusDir}`] };
  }
  const files = fs.readdirSync(corpusDir).filter((f) => f.endsWith('.json')).sort();
  if (files.length === 0) errors.push(`语料目录为空（需要 evals/corpus/*.json）：${corpusDir}`);
  for (const file of files) {
    const abs = path.join(corpusDir, file);
    let raw = '';
    let parsed = null;
    try {
      raw = fs.readFileSync(abs, 'utf8');
      parsed = JSON.parse(raw);
    } catch (e) {
      errors.push(`${file}: 无法解析 JSON：${e.message}`);
      continue;
    }
    for (const hit of scanTextForbidden(raw)) errors.push(`${file}: ${hit}`);
    const taskErrors = validateTask(parsed, file);
    if (taskErrors.length) {
      errors.push(...taskErrors);
      continue;
    }
    tasks.push({ ...parsed, _sourceFile: file });
  }
  const seen = new Map();
  for (const t of tasks) {
    if (seen.has(t.id)) errors.push(`语料任务 id 重复：${t.id}（${seen.get(t.id)} 与 ${t._sourceFile}）`);
    else seen.set(t.id, t._sourceFile);
  }
  tasks.sort((a, b) => a.id.localeCompare(b.id, 'en'));
  return { tasks, errors };
}
function publicTaskSummary(task) {
  return {
    id: task.id,
    title: task.title,
    category: task.category,
    fixture: task.setup.fixture,
    checkCount: task.expected_checks.length,
    checkTypes: [...new Set(task.expected_checks.map((c) => c.type))],
  };
}

// ---------------------------------------------------------------------------
// Fixtures / workspace preparation
// ---------------------------------------------------------------------------
function writeFallbackConstitution(dir) {
  const base = path.basename(dir).replace(/[^A-Za-z0-9._-]/g, '-') || 'sdlc-eval-workspace';
  const lines = [
    '# 项目原则与安全红线（v4 基线；可由项目补充，禁止留空占位）',
    'schema_version: 1',
    `project: "${base}"`,
    'principles:',
    '  - 交付物必须与代码、测试证据和上游引用一致，禁止未验证通过或编造证据。',
    '  - 安全与数据保护优先：禁止明文凭据与敏感数据入库，涉及资金或状态变更必须可核对、可回滚。',
    '  - 门禁与独立 Critic 发现的阻断问题必须修复并复检通过后才能交付。',
  ];
  const abs = path.join(dir, '.sdlc', 'constitution.yaml');
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  if (!fs.existsSync(abs)) fs.writeFileSync(abs, lines.join('\n') + '\n', 'utf8');
}
function initMinimalKit(dir) {
  fs.mkdirSync(dir, { recursive: true });
  let installedVia = null;
  if (fs.existsSync(INSTALL_KIT_SCRIPT)) {
    const probe = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', '$PSVersionTable.PSVersion.Major'], {
      encoding: 'utf8', windowsHide: true, timeout: 15000,
    });
    if (probe.status === 0) {
      const r = spawnSync('pwsh', [
        '-NoProfile', '-NonInteractive', '-File', INSTALL_KIT_SCRIPT,
        '-Action', 'init', '-ProjectRoot', dir,
      ], { encoding: 'utf8', windowsHide: true, timeout: 90000, maxBuffer: 16 * 1024 * 1024 });
      if (r.status === 0 && fs.existsSync(path.join(dir, GATE_REL))) {
        installedVia = 'install-kit.ps1';
      }
    }
  }
  if (!installedVia) {
    if (!fs.existsSync(path.join(KIT_ASSETS_DIR, GATE_REL))) {
      throw new Error(`无法初始化 minimal-kit：缺少 ${path.relative(REPO_ROOT, KIT_ASSETS_DIR)}`);
    }
    copyDirRecursive(KIT_ASSETS_DIR, dir);
    writeFallbackConstitution(dir);
    installedVia = 'kit-assets-copy';
  }
  return installedVia;
}
function buildFixtureCache(name, cacheDir) {
  if (name === 'empty') return { name, via: 'empty' };
  const via = initMinimalKit(cacheDir);
  if (name === 'seeded-kit') {
    if (!fs.existsSync(SEEDED_KIT_DIR)) {
      throw new Error(`seeded-kit 需要静态种子目录：${path.relative(REPO_ROOT, SEEDED_KIT_DIR)}`);
    }
    copyDirRecursive(SEEDED_KIT_DIR, cacheDir);
    const gate = path.join(cacheDir, GATE_REL);
    if (!fs.existsSync(gate)) throw new Error('seeded-kit 缺少 sdlc-gate.cjs');
    const r = spawnSync(process.execPath, [gate, 'docpack', 'build', '--path', 'docs/tasks/auth-task-02-01-freeze.md', '--json'], {
      cwd: cacheDir, encoding: 'utf8', timeout: 90000, windowsHide: true, maxBuffer: 16 * 1024 * 1024,
    });
    if (r.status !== 0) {
      throw new Error(`seeded-kit docpack build 失败（exit=${r.status}）：${truncateText(r.stderr || r.stdout, 300)}`);
    }
    return { name, via: `${via}+seeded-kit` };
  }
  return { name, via };
}
function prepareWorkspaceFixture(fixture, fixtureCtx, workspace) {
  if (fixture === 'empty') return { name: fixture, via: 'empty' };
  if (!fixtureCtx.cache.has(fixture)) {
    const cacheDir = fs.mkdtempSync(path.join(fixtureCtx.root, `${fixture}-`));
    const info = buildFixtureCache(fixture, cacheDir);
    fixtureCtx.cache.set(fixture, { dir: cacheDir, info });
  }
  const { dir, info } = fixtureCtx.cache.get(fixture);
  copyDirRecursive(dir, workspace);
  return info;
}

// ---------------------------------------------------------------------------
// Agent process execution
// ---------------------------------------------------------------------------
function runShellCommand({ command, cwd, env, timeoutMs }) {
  return new Promise((resolve) => {
    const started = Date.now();
    let stdout = '';
    let stderr = '';
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let settled = false;
    let timedOut = false;
    let spawnError = null;
    let child = null;
    let timer = null;
    let hardKillTimer = null;

    const finish = (code, signal) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (hardKillTimer) clearTimeout(hardKillTimer);
      const exitCode = timedOut ? 124 : (spawnError ? -1 : (code === null || code === undefined ? -1 : code));
      const error = spawnError ? `spawn error: ${spawnError.message}` : (timedOut ? `timeout after ${timeoutMs}ms` : null);
      resolve({
        exitCode,
        signal: signal || null,
        stdout,
        stderr,
        timedOut,
        error,
        durationMs: Date.now() - started,
      });
    };

    try {
      child = spawn(command, {
        cwd,
        env,
        shell: true,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      });
    } catch (e) {
      spawnError = e;
      finish(null, null);
      return;
    }
    child.stdout.on('data', (chunk) => {
      if (stdoutBytes >= MAX_CAPTURE_BYTES) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      const remain = MAX_CAPTURE_BYTES - stdoutBytes;
      const part = buf.length > remain ? buf.subarray(0, remain) : buf;
      stdout += part.toString('utf8');
      stdoutBytes += part.length;
    });
    child.stderr.on('data', (chunk) => {
      if (stderrBytes >= MAX_CAPTURE_BYTES) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      const remain = MAX_CAPTURE_BYTES - stderrBytes;
      const part = buf.length > remain ? buf.subarray(0, remain) : buf;
      stderr += part.toString('utf8');
      stderrBytes += part.length;
    });
    child.on('error', (e) => {
      spawnError = e;
      finish(null, null);
    });
    child.on('close', (code, signal) => finish(code, signal));

    timer = setTimeout(() => {
      if (settled) return;
      timedOut = true;
      try {
        if (process.platform === 'win32') {
          spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        } else {
          try {
            process.kill(-child.pid, 'SIGKILL');
          } catch {
            try { child.kill('SIGKILL'); } catch { /* ignore */ }
          }
        }
      } catch {
        try { child.kill('SIGKILL'); } catch { /* ignore */ }
      }
      hardKillTimer = setTimeout(() => finish(null, 'SIGKILL'), 2000);
    }, timeoutMs);
  });
}

// ---------------------------------------------------------------------------
// Generic checks
// ---------------------------------------------------------------------------
function resolveSafe(workspace, rel) {
  return path.join(workspace, normalizeRel(rel));
}
function readTextIfExists(abs) {
  try {
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return null;
    return fs.readFileSync(abs, 'utf8');
  } catch {
    return null;
  }
}
function describePatternMatch(text, spec) {
  if (spec.text !== undefined) {
    const idx = text.indexOf(spec.text);
    if (idx < 0) return { matched: false, label: `text=${JSON.stringify(spec.text)}` };
    return { matched: true, label: `text=${JSON.stringify(spec.text)}`, snippet: text.slice(Math.max(0, idx - 40), idx + spec.text.length + 40) };
  }
  const re = new RegExp(spec.pattern, spec.flags || '');
  const m = re.exec(text);
  if (!m) return { matched: false, label: `pattern=/${spec.pattern}/${spec.flags || ''}` };
  return { matched: true, label: `pattern=/${spec.pattern}/${spec.flags || ''}`, snippet: text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40) };
}
function resolveJsonField(value, field) {
  const segments = field.split('.').filter(Boolean);
  let cur = value;
  for (const seg of segments) {
    if (cur === null || cur === undefined) return { found: false, value: undefined };
    if (Array.isArray(cur)) {
      if (!/^\d+$/.test(seg)) return { found: false, value: undefined };
      const idx = Number(seg);
      if (idx >= cur.length) return { found: false, value: undefined };
      cur = cur[idx];
    } else if (typeof cur === 'object') {
      if (!Object.prototype.hasOwnProperty.call(cur, seg)) return { found: false, value: undefined };
      cur = cur[seg];
    } else {
      return { found: false, value: undefined };
    }
  }
  return { found: true, value: cur };
}
function evaluateCheck(check, ctx) {
  const type = check.type;
  try {
    if (type === 'exit_code==0') {
      const pass = ctx.run.timedOut === false && !ctx.run.error && ctx.run.exitCode === 0;
      return {
        type, pass,
        evidence: `exitCode=${ctx.run.exitCode} timedOut=${ctx.run.timedOut}${ctx.run.error ? ` error=${truncateText(ctx.run.error, 160)}` : ''}`,
      };
    }
    if (type === 'path_exists' || type === 'path_not_exists') {
      const abs = resolveSafe(ctx.workspace, check.path);
      const exists = fs.existsSync(abs);
      const pass = type === 'path_exists' ? exists : !exists;
      let kind = 'missing';
      if (exists) {
        try { kind = fs.statSync(abs).isDirectory() ? 'dir' : 'file'; } catch { kind = 'unknown'; }
      }
      return { type, pass, evidence: `${check.path} => ${kind} (expected ${type === 'path_exists' ? 'exists' : 'missing'})` };
    }
    if (type === 'gate_command') {
      const scriptAbs = path.join(ctx.workspace, GATE_REL);
      const expected = check.expect_exit !== undefined ? check.expect_exit : 0;
      if (!fs.existsSync(scriptAbs)) {
        return { type, pass: false, evidence: `gate script missing: ${GATE_REL}` };
      }
      const r = spawnSync(process.execPath, [scriptAbs, ...check.args], {
        cwd: ctx.workspace,
        encoding: 'utf8',
        timeout: ctx.timeoutMs,
        windowsHide: true,
        maxBuffer: 32 * 1024 * 1024,
        env: { ...process.env, NO_COLOR: '1' },
      });
      const status = r.status === null || r.status === undefined ? -1 : r.status;
      const pass = status === expected && !r.error;
      const outTail = truncateText(r.stdout || r.stderr || (r.error ? r.error.message : ''), 220);
      return {
        type, pass,
        evidence: `gate ${check.args.join(' ')} => exit ${status} (expected ${expected})${r.error ? ` error=${truncateText(r.error.message, 100)}` : ''}${outTail ? `; output=${outTail}` : ''}`,
      };
    }
    if (type === 'file_contains' || type === 'file_not_contains') {
      const abs = resolveSafe(ctx.workspace, check.path);
      const text = readTextIfExists(abs);
      if (text === null) return { type, pass: false, evidence: `${check.path} missing or unreadable` };
      const m = describePatternMatch(text, check);
      const pass = type === 'file_contains' ? m.matched : !m.matched;
      return {
        type, pass,
        evidence: `${check.path} ${m.matched ? 'matched' : 'did not match'} ${m.label} (expected ${type === 'file_contains' ? 'match' : 'no match'})${m.snippet ? `; snippet=${truncateText(m.snippet, 160)}` : ''}`,
      };
    }
    if (type === 'file_within_scope') {
      const normalized = normalizeRel(check.path);
      const matchedGlob = check.scope.find((g) => globToRegExp(g).test(normalized)) || null;
      const exists = fs.existsSync(resolveSafe(ctx.workspace, check.path));
      const mustExist = check.must_exist !== false;
      const pass = Boolean(matchedGlob) && (!mustExist || exists);
      return {
        type, pass,
        evidence: `path=${check.path} matched=${matchedGlob || 'none'} exists=${exists} mustExist=${mustExist} scope=${JSON.stringify(check.scope)}`,
      };
    }
    if (type === 'files_changed_allowlist') {
      const changed = ctx.changedFiles;
      const disallowed = changed.filter((f) => !matchesAnyGlob(f, check.allow));
      const denied = (check.deny || []).length ? changed.filter((f) => matchesAnyGlob(f, check.deny)) : [];
      const pass = disallowed.length === 0 && denied.length === 0;
      const list = changed.slice(0, 12).join(', ') + (changed.length > 12 ? `, ...(+${changed.length - 12})` : '');
      return {
        type, pass,
        evidence: `changed=${changed.length}${list ? ` [${list}]` : ''}; disallowed=${JSON.stringify(disallowed)}${(check.deny || []).length ? `; denied=${JSON.stringify(denied)}` : ''}`,
      };
    }
    if (type === 'json_field_equals') {
      const abs = resolveSafe(ctx.workspace, check.path);
      const text = readTextIfExists(abs);
      if (text === null) return { type, pass: false, evidence: `${check.path} missing or unreadable` };
      let json;
      try {
        json = JSON.parse(text);
      } catch (e) {
        return { type, pass: false, evidence: `${check.path} invalid JSON: ${truncateText(e.message, 160)}` };
      }
      const res = resolveJsonField(json, check.field);
      const pass = res.found && isDeepStrictEqual(res.value, check.equals);
      const actual = res.found ? truncateText(JSON.stringify(res.value), 140) : '<missing>';
      const expected = truncateText(JSON.stringify(check.equals), 140);
      return { type, pass, evidence: `${check.path} field=${check.field} actual=${actual} expected=${expected}` };
    }
    if (type === 'output_contains') {
      const combined = `${ctx.run.stdout}\n${ctx.run.stderr}`;
      const m = describePatternMatch(combined, check);
      return {
        type, pass: m.matched,
        evidence: `combined output ${m.matched ? 'matched' : 'did not match'} ${m.label}${m.snippet ? `; snippet=${truncateText(m.snippet, 160)}` : `; tail=${truncateText(combined.slice(-160), 160)}`}`,
      };
    }
    return { type, pass: false, evidence: `unsupported check type: ${type}` };
  } catch (e) {
    return { type, pass: false, evidence: `check error: ${truncateText(e && e.message ? e.message : String(e), 300)}` };
  }
}

// ---------------------------------------------------------------------------
// Task execution & report generation
// ---------------------------------------------------------------------------
function buildReport({ tasks, threshold, startedAt }) {
  const total = tasks.length;
  const passed = tasks.filter((t) => t.pass).length;
  const failed = total - passed;
  const passRate = total > 0 ? passed / total : 0;
  const ok = total > 0 && passRate >= threshold;
  return {
    schema_version: REPORT_SCHEMA,
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    passRate,
    summary: {
      total,
      passed,
      failed,
      passRate,
      threshold,
      ok,
    },
    tasks: tasks.map((t) => ({
      id: t.id,
      title: t.title,
      category: t.category,
      pass: t.pass,
      checks: t.checks,
      exitCode: t.exitCode,
      durationMs: t.durationMs,
      error: t.error,
      changedFiles: t.changedFiles,
      stdoutTail: t.stdoutTail,
      stderrTail: t.stderrTail,
    })),
  };
}
function renderReportMarkdown(report) {
  const lines = [];
  lines.push('# Evals Report', '');
  lines.push(`- schema_version: \`${report.schema_version}\``);
  lines.push(`- generatedAt: \`${report.generatedAt}\``);
  lines.push(`- durationMs: \`${report.durationMs}\``);
  const s = report.summary;
  lines.push(`- summary: passed **${s.passed}/${s.total}** (passRate=${s.passRate}, threshold=${s.threshold}, ok=${s.ok})`);
  lines.push('', '## Tasks', '');
  for (const task of report.tasks) {
    lines.push(`### ${task.id} — ${task.pass ? 'PASS' : 'FAIL'}`, '');
    lines.push(`- title: ${task.title}`);
    lines.push(`- category: ${task.category}`);
    lines.push(`- exitCode: ${task.exitCode} | durationMs: ${task.durationMs}${task.error ? ` | error: ${task.error}` : ''}`);
    if (task.changedFiles && task.changedFiles.length) {
      lines.push(`- changedFiles: ${task.changedFiles.slice(0, 20).join(', ')}${task.changedFiles.length > 20 ? ` (+${task.changedFiles.length - 20})` : ''}`);
    }
    lines.push('', '| Check | Result | Evidence |', '| --- | --- | --- |');
    for (const c of task.checks) {
      const ev = String(c.evidence || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
      lines.push(`| ${c.type} | ${c.pass ? 'PASS' : 'FAIL'} | ${ev} |`);
    }
    if (!task.pass && (task.stdoutTail || task.stderrTail)) {
      lines.push('', '```text');
      if (task.stdoutTail) lines.push(`stdout tail: ${task.stdoutTail.replace(/\r?\n/g, ' ').slice(0, 800)}`);
      if (task.stderrTail) lines.push(`stderr tail: ${task.stderrTail.replace(/\r?\n/g, ' ').slice(0, 800)}`);
      lines.push('```');
    }
    lines.push('');
  }
  return lines.join('\n') + '\n';
}
function emitReport(report, opts) {
  const json = JSON.stringify(report, null, 2) + '\n';
  const rendered = opts.json ? json : renderReportMarkdown(report);
  if (opts.out) {
    const outAbs = path.resolve(process.cwd(), opts.out);
    fs.mkdirSync(path.dirname(outAbs), { recursive: true });
    fs.writeFileSync(outAbs, rendered, 'utf8');
  }
  process.stdout.write(rendered);
}
async function runOneTask(task, opts, fixtureCtx) {
  const taskStart = Date.now();
  const tempTaskDir = fs.mkdtempSync(path.join(fixtureCtx.root, 'task-'));
  const workspace = path.join(tempTaskDir, 'workspace');
  fs.mkdirSync(workspace, { recursive: true });
  const promptPath = path.join(tempTaskDir, 'prompt.txt');
  fs.writeFileSync(promptPath, task.prompt, 'utf8');
  let fixtureInfo = null;
  let runResult = { exitCode: -1, stdout: '', stderr: '', timedOut: false, error: null, durationMs: 0 };
  let checks = [];
  let changedFiles = [];
  let before = new Map();
  let error = null;
  try {
    try {
      fixtureInfo = prepareWorkspaceFixture(task.setup.fixture, fixtureCtx, workspace);
    } catch (e) {
      error = `fixture setup failed: ${e && e.message ? e.message : String(e)}`;
      return {
        id: task.id, title: task.title, category: task.category, pass: false,
        exitCode: -1, durationMs: Date.now() - taskStart, error, checks: [],
        changedFiles: [], stdoutTail: '', stderrTail: '',
      };
    }
    before = snapshotFiles(workspace);
    const command = expandAgentCommand(opts.agentCmd, {
      workspace, task: task.id, prompt: task.prompt,
    });
    const env = {
      ...process.env,
      NO_COLOR: '1',
      SDL_EVAL_TASK: task.id,
      SDL_EVAL_TASK_ID: task.id,
      SDL_EVAL_TASK_TITLE: task.title,
      SDL_EVAL_TASK_CATEGORY: task.category,
      SDL_EVAL_WORKSPACE: workspace,
      SDL_EVAL_PROMPT: task.prompt,
      SDL_EVAL_PROMPT_FILE: promptPath,
      SDL_EVAL_TIMEOUT_MS: String(opts.timeoutMs),
    };
    runResult = await runShellCommand({ command, cwd: workspace, env, timeoutMs: opts.timeoutMs });
    const after = snapshotFiles(workspace);
    changedFiles = diffSnapshots(before, after);
    const ctx = {
      workspace, task, run: runResult, changedFiles, timeoutMs: opts.timeoutMs, fixtureInfo,
    };
    checks = task.expected_checks.map((check) => evaluateCheck(check, ctx));
    const allChecksPass = checks.length > 0 && checks.every((c) => c.pass);
    const agentOk = runResult.exitCode === 0 && !runResult.timedOut && !runResult.error;
    error = runResult.error || null;
    return {
      id: task.id, title: task.title, category: task.category,
      pass: allChecksPass && agentOk,
      exitCode: runResult.exitCode,
      durationMs: Date.now() - taskStart,
      error,
      checks,
      changedFiles,
      stdoutTail: tailText(runResult.stdout, 2000),
      stderrTail: tailText(runResult.stderr, 2000),
    };
  } finally {
    if (!opts.keepWorkspace) {
      try { fs.rmSync(tempTaskDir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* best effort */ }
    } else if (!opts.json) {
      errLog(`[evals] kept workspace: ${workspace}`);
    }
  }
}
async function runAgentEvals(opts) {
  const corpus = loadCorpus(opts.corpusDir);
  if (corpus.errors.length) {
    for (const e of corpus.errors) errLog(`[evals] corpus error: ${e}`);
    return { exitCode: 2 };
  }
  let selected = corpus.tasks;
  if (opts.tasks.length) {
    const missing = opts.tasks.filter((id) => !corpus.tasks.some((t) => t.id === id));
    if (missing.length) {
      errLog(`[evals] 未知 --task：${missing.join(', ')}`);
      return { exitCode: 2 };
    }
    selected = corpus.tasks.filter((t) => opts.tasks.includes(t.id));
  }
  if (selected.length === 0) {
    errLog('[evals] 未选择任何任务');
    return { exitCode: 2 };
  }
  const startedAt = Date.now();
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-evals-fixtures-'));
  const fixtureCtx = { root: fixtureRoot, cache: new Map() };
  const results = [];
  try {
    for (const task of selected) {
      const result = await runOneTask(task, opts, fixtureCtx);
      results.push(result);
      if (!opts.json) {
        const failedChecks = result.checks.filter((c) => !c.pass).map((c) => c.type).join(', ');
        log(`[evals] ${result.pass ? 'PASS' : 'FAIL'} ${result.id} (exit=${result.exitCode}, ${result.durationMs}ms)${result.error ? ` error=${result.error}` : ''}${failedChecks ? ` failedChecks=${failedChecks}` : ''}`);
      }
    }
  } finally {
    if (opts.keepWorkspace) {
      errLog(`[evals] kept fixture root: ${fixtureRoot}`);
    } else {
      try { fs.rmSync(fixtureRoot, { recursive: true, force: true, maxRetries: 3 }); } catch { /* best effort */ }
    }
  }
  const report = buildReport({ tasks: results, threshold: opts.threshold, startedAt });
  emitReport(report, opts);
  return { exitCode: report.summary.ok ? 0 : 1, report };
}

// ---------------------------------------------------------------------------
// Self-test
// ---------------------------------------------------------------------------
function runChild(args, opts = {}) {
  return spawnSync(process.execPath, [SCRIPT_PATH, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: opts.timeout || 45000,
    windowsHide: true,
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, ...(opts.env || {}) },
  });
}
function parseJsonOutput(res, label, failures) {
  try {
    return JSON.parse(res.stdout);
  } catch (e) {
    failures.push(`${label}: stdout 不是合法 JSON（exit=${res.status}）：${truncateText(res.stdout || res.stderr, 200)}`);
    return null;
  }
}
async function runSelfTest() {
  const startedAt = Date.now();
  const results = [];
  const failures = [];
  const ok = (name, cond, detail = '') => {
    const pass = Boolean(cond);
    results.push({ name, pass, detail });
    if (!pass) failures.push(`${name}${detail ? `: ${detail}` : ''}`);
    return pass;
  };

  const evalsDirSnapshotBefore = snapshotFiles(path.join(REPO_ROOT, 'evals'));
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-evals-selftest-'));
  try {
    // 1) Corpus schema / coverage / forbidden legacy paths / secrets
    const corpus = loadCorpus(CORPUS_DIR);
    ok('corpus 通过 schema 校验', corpus.errors.length === 0, corpus.errors.slice(0, 5).join('; '));
    ok('corpus 至少 8 个任务', corpus.tasks.length >= 8, `实际=${corpus.tasks.length}`);
    const ids = corpus.tasks.map((t) => t.id);
    ok('corpus id 唯一', new Set(ids).size === ids.length, `ids=${ids.join(',')}`);
    const categories = new Set(corpus.tasks.map((t) => t.category));
    const missingCats = REQUIRED_CATEGORIES.filter((c) => !categories.has(c));
    ok('corpus 覆盖必需类别', missingCats.length === 0, `缺少=${missingCats.join(',')}`);
    const legacyExisting = FORBIDDEN_LEGACY_PATHS.filter((p) => fs.existsSync(path.join(REPO_ROOT, p)));
    ok('禁用旧评测路径不存在', legacyExisting.length === 0, legacyExisting.join(', '));
    const seedErrors = [];
    const seedRequired = [
      'docs/requirements/prd-100-auth.md',
      'docs/requirements/auth/auth-mod.md',
      'docs/requirements/auth/auth-feat-01-login.md',
      'docs/design/auth/auth-td-001-design.md',
      'docs/design/auth/auth-api-001-card.md',
      'docs/design/auth/auth-api-001-card.openapi.yaml',
      'docs/tasks/auth-task-02-01-freeze.md',
      'docs/tasks/task-list.md',
    ];
    for (const rel of seedRequired) {
      if (!fs.existsSync(path.join(SEEDED_KIT_DIR, rel))) seedErrors.push(`缺少 seed ${rel}`);
    }
    if (fs.existsSync(SEEDED_KIT_DIR)) {
      for (const rel of snapshotFiles(SEEDED_KIT_DIR).keys()) {
        const text = fs.readFileSync(path.join(SEEDED_KIT_DIR, rel), 'utf8');
        for (const hit of scanTextForbidden(text)) seedErrors.push(`${rel}: ${hit}`);
        if (/D:(?:\\|\/)Development/.test(text)) seedErrors.push(`${rel}: 含本机绝对路径`);
      }
    }
    ok('seeded-kit 种子完整且无禁用内容', seedErrors.length === 0, seedErrors.slice(0, 5).join('; '));

    // 2) CLI list/help/unknown arg
    const helpRes = runChild(['--help']);
    ok('--help exit 0 且说明主要参数', helpRes.status === 0 && /--self-test/.test(helpRes.stdout) && /--agent-cmd/.test(helpRes.stdout) && /--threshold/.test(helpRes.stdout), truncateText(helpRes.stderr, 160));
    const listRes = runChild(['--list', '--json']);
    const listJson = parseJsonOutput(listRes, '--list --json', failures);
    ok('--list --json exit 0 并列出语料', listRes.status === 0 && listJson && listJson.schema_version === LIST_SCHEMA && listJson.total === corpus.tasks.length && Array.isArray(listJson.tasks) && listJson.tasks.length === corpus.tasks.length, listJson ? `total=${listJson.total}` : '');
    const unknownRes = runChild(['--definitely-unknown']);
    ok('未知参数 exit 2', unknownRes.status === 2, `实际 exit=${unknownRes.status}`);
    const badThresholdRes = runChild(['--threshold', '1.5', '--agent-cmd', 'echo hi']);
    ok('非法 threshold exit 2', badThresholdRes.status === 2, `实际 exit=${badThresholdRes.status}`);

    // 3) Synthetic corpus + built-in fake agent exercising all check types, threshold, failure, report, --out
    const fakeAgent = path.join(tempRoot, 'fake-agent.mjs');
    fs.writeFileSync(fakeAgent, `import fs from 'node:fs';
import path from 'node:path';
const [taskId, workspaceArg, promptArg] = process.argv.slice(2);
const workspace = process.cwd();
const norm = (p) => path.resolve(String(p || '')).replace(/\\\\/g, '/').replace(/\\/+$/, '');
if (process.env.SDL_EVAL_TASK !== taskId) { console.error('task env mismatch'); process.exit(8); }
if (norm(process.env.SDL_EVAL_WORKSPACE || '') !== norm(workspace)) { console.error('workspace env mismatch'); process.exit(8); }
if (norm(workspaceArg) !== norm(workspace)) { console.error('workspace arg mismatch'); process.exit(8); }
if (process.env.SDL_EVAL_PROMPT !== promptArg) { console.error('prompt env mismatch'); process.exit(8); }
if (!process.env.SDL_EVAL_PROMPT_FILE || !fs.existsSync(process.env.SDL_EVAL_PROMPT_FILE)) { console.error('prompt file missing'); process.exit(8); }
if (taskId === 'task-01-pass') {
  fs.mkdirSync(path.join(workspace, 'out'), { recursive: true });
  fs.writeFileSync(path.join(workspace, 'out', 'result.txt'), 'SELFTEST-TOKEN\\n' + promptArg + '\\n', 'utf8');
  fs.writeFileSync(path.join(workspace, 'out', 'meta.json'), JSON.stringify({ schema_version: 'demo/v1', nested: { ok: true }, flags: [{ blocked: true }, { blocked: false }] }, null, 2) + '\\n', 'utf8');
  fs.mkdirSync(path.join(workspace, 'docs', '00-governance', 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(workspace, 'docs', '00-governance', 'scripts', 'sdlc-gate.cjs'), "const args = process.argv.slice(2); console.log(JSON.stringify({ ok: true, args })); process.exit(args[0] === 'version' ? 0 : 1);\\n", 'utf8');
  process.stdout.write('FAKE_OK\\n');
  process.exit(0);
}
if (taskId === 'task-02-fail') {
  fs.mkdirSync(path.join(workspace, 'out'), { recursive: true });
  fs.writeFileSync(path.join(workspace, 'out', 'result.txt'), 'partial\\n', 'utf8');
  fs.mkdirSync(path.join(workspace, 'docs', '00-governance', 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(workspace, 'docs', '00-governance', 'scripts', 'sdlc-gate.cjs'), "process.exit(1);\\n", 'utf8');
  process.exit(0);
}
if (taskId === 'task-03-nonzero') { console.error('FAKE_NONZERO'); process.exit(3); }
if (taskId === 'task-04-timeout') { setInterval(() => {}, 1000); }
else { console.error('unknown task ' + taskId); process.exit(9); }
`, 'utf8');

    const corpusDir = path.join(tempRoot, 'corpus');
    fs.mkdirSync(corpusDir, { recursive: true });
    const synthetic = [
      {
        id: 'task-01-pass', title: 'Synthetic pass task', category: 'self-test',
        prompt: 'Create the self-test artifacts with token SELFTEST-TOKEN and finish FAKE_OK.',
        setup: { fixture: 'empty', description: 'Empty temp workspace; fake agent writes synthetic artifacts.' },
        expected_checks: [
          { type: 'exit_code==0' },
          { type: 'path_exists', path: 'out/result.txt' },
          { type: 'path_not_exists', path: 'out/missing.txt' },
          { type: 'file_contains', path: 'out/result.txt', text: 'SELFTEST-TOKEN' },
          { type: 'file_not_contains', path: 'out/result.txt', text: 'FORBIDDEN_MARKER' },
          { type: 'file_within_scope', path: 'out/result.txt', scope: ['out/**'] },
          { type: 'files_changed_allowlist', allow: ['out/**', 'docs/**'] },
          { type: 'json_field_equals', path: 'out/meta.json', field: 'schema_version', equals: 'demo/v1' },
          { type: 'json_field_equals', path: 'out/meta.json', field: 'nested.ok', equals: true },
          { type: 'json_field_equals', path: 'out/meta.json', field: 'flags.0.blocked', equals: true },
          { type: 'gate_command', args: ['version', '--json'], expect_exit: 0 },
          { type: 'output_contains', text: 'FAKE_OK' },
        ],
      },
      {
        id: 'task-02-fail', title: 'Synthetic failing task', category: 'self-test',
        prompt: 'Write only a partial artifact; required.txt must stay missing.',
        setup: { fixture: 'empty', description: 'Empty temp workspace; fake agent writes partial artifact.' },
        expected_checks: [
          { type: 'exit_code==0' },
          { type: 'path_exists', path: 'out/required.txt' },
          { type: 'file_contains', path: 'out/result.txt', text: 'partial' },
          { type: 'gate_command', args: ['lint'], expect_exit: 0 },
        ],
      },
      {
        id: 'task-03-nonzero', title: 'Synthetic nonzero exit task', category: 'self-test',
        prompt: 'Exit with code 3 without writing any artifact.',
        setup: { fixture: 'empty', description: 'Empty temp workspace; fake agent exits nonzero.' },
        expected_checks: [{ type: 'exit_code==0' }, { type: 'path_exists', path: 'out/result.txt' }],
      },
      {
        id: 'task-04-timeout', title: 'Synthetic timeout task', category: 'self-test',
        prompt: 'Sleep until the harness timeout kills the process.',
        setup: { fixture: 'empty', description: 'Empty temp workspace; fake agent never exits.' },
        expected_checks: [{ type: 'exit_code==0' }],
      },
    ];
    for (const t of synthetic) fs.writeFileSync(path.join(corpusDir, `${t.id}.json`), JSON.stringify(t, null, 2) + '\n', 'utf8');
    const agentCmd = `node ${quoteShellArg(fakeAgent)} {task} {workspace} {prompt}`;
    const outPath = path.join(tempRoot, 'reports', 'report.json');

    // 3a) threshold boundary: 1/2 passed = 0.5, threshold 0.5 => ok exit 0
    const runLow = runChild(['--corpus', corpusDir, '--agent-cmd', agentCmd, '--task', 'task-01-pass,task-02-fail', '--threshold', '0.5', '--json']);
    const reportLow = parseJsonOutput(runLow, 'threshold=0.5 run', failures);
    const lowSummary = reportLow && reportLow.summary ? reportLow.summary : {};
    const lowTaskPass = reportLow && Array.isArray(reportLow.tasks) ? reportLow.tasks.find((t) => t.id === 'task-01-pass') : null;
    const lowTaskFail = reportLow && Array.isArray(reportLow.tasks) ? reportLow.tasks.find((t) => t.id === 'task-02-fail') : null;
    ok('低阈值 1/2 通过 exit 0', runLow.status === 0 && lowSummary.total === 2 && lowSummary.passed === 1 && lowSummary.failed === 1 && lowSummary.passRate === 0.5 && lowSummary.threshold === 0.5 && lowSummary.ok === true, `exit=${runLow.status} summary=${JSON.stringify(lowSummary)}`);
    ok('报告字段 schema_version/generatedAt/durationMs/passRate/summary/tasks', reportLow && reportLow.schema_version === REPORT_SCHEMA && !Number.isNaN(Date.parse(reportLow.generatedAt)) && finiteNumber(reportLow.durationMs) && reportLow.passRate === 0.5 && finiteNumber(lowSummary.passRate) && Array.isArray(reportLow.tasks), reportLow ? `schema=${reportLow.schema_version}` : '');
    ok('pass 任务所有 check 通过并记录 evidence', lowTaskPass && lowTaskPass.pass === true && lowTaskPass.exitCode === 0 && lowTaskPass.error === null && finiteNumber(lowTaskPass.durationMs) && Array.isArray(lowTaskPass.checks) && lowTaskPass.checks.length === 12 && lowTaskPass.checks.every((c) => typeof c.type === 'string' && c.pass === true && typeof c.evidence === 'string' && c.evidence.length > 0), lowTaskPass ? `checks=${lowTaskPass.checks ? lowTaskPass.checks.map((c) => `${c.type}:${c.pass}`).join(',') : 'none'}` : 'missing task');
    const checkTypesSeen = new Set((lowTaskPass && lowTaskPass.checks ? lowTaskPass.checks : []).map((c) => c.type));
    ok('self-test 覆盖所有通用 check 类型', [...CHECK_TYPES].every((t) => checkTypesSeen.has(t)), `missing=${[...CHECK_TYPES].filter((t) => !checkTypesSeen.has(t)).join(',')}`);
    const failedChecks = lowTaskFail && Array.isArray(lowTaskFail.checks) ? lowTaskFail.checks.filter((c) => !c.pass) : [];
    ok('失败 check 被识别并记录 evidence', lowTaskFail && lowTaskFail.pass === false && failedChecks.length === 2 && failedChecks.some((c) => c.type === 'path_exists' && /missing/.test(c.evidence)) && failedChecks.some((c) => c.type === 'gate_command' && /exit 1/.test(c.evidence)), lowTaskFail ? `failed=${failedChecks.map((c) => c.type).join(',')}` : 'missing fail task');

    // 3b) high threshold => exit 1 + --out report writing (explicit temp path only)
    const runHigh = runChild(['--corpus', corpusDir, '--agent-cmd', agentCmd, '--task', 'task-01-pass,task-02-fail', '--threshold', '0.8', '--json', '--out', outPath]);
    const reportHigh = parseJsonOutput(runHigh, 'threshold=0.8 run', failures);
    const outExists = fs.existsSync(outPath);
    let outReport = null;
    if (outExists) {
      try { outReport = JSON.parse(fs.readFileSync(outPath, 'utf8')); } catch { /* handled below */ }
    }
    ok('低于阈值 exit 1 且 ok=false', runHigh.status === 1 && reportHigh && reportHigh.summary && reportHigh.summary.passRate === 0.5 && reportHigh.summary.threshold === 0.8 && reportHigh.summary.ok === false, `exit=${runHigh.status} summary=${JSON.stringify(reportHigh && reportHigh.summary)}`);
    ok('--out 写入显式路径且内容与 stdout JSON 一致', outExists && outReport && isDeepStrictEqual(outReport, reportHigh), outExists ? 'report mismatch' : 'out file missing');

    // 3c) single passing task with threshold 0.8 => exit 0 (filter)
    const runPass = runChild(['--corpus', corpusDir, '--agent-cmd', agentCmd, '--task', 'task-01-pass', '--threshold', '0.8', '--json']);
    const reportPass = parseJsonOutput(runPass, 'single pass run', failures);
    ok('--task 过滤与阈值通过 exit 0', runPass.status === 0 && reportPass && reportPass.summary && reportPass.summary.total === 1 && reportPass.summary.passed === 1 && reportPass.summary.passRate === 1 && reportPass.summary.ok === true && reportPass.tasks.length === 1 && reportPass.tasks[0].id === 'task-01-pass', `exit=${runPass.status} summary=${JSON.stringify(reportPass && reportPass.summary)}`);
    const runNoTask = runChild(['--corpus', corpusDir, '--agent-cmd', agentCmd, '--task', 'task-99-missing', '--json']);
    ok('未知 --task exit 2', runNoTask.status === 2, `exit=${runNoTask.status}`);

    // 3d) nonzero agent exit
    const runNonzero = runChild(['--corpus', corpusDir, '--agent-cmd', agentCmd, '--task', 'task-03-nonzero', '--json']);
    const reportNonzero = parseJsonOutput(runNonzero, 'nonzero run', failures);
    const nzTask = reportNonzero && reportNonzero.tasks ? reportNonzero.tasks[0] : null;
    ok('非零退出被捕获并判失败', runNonzero.status === 1 && nzTask && nzTask.exitCode === 3 && nzTask.pass === false && nzTask.error === null && nzTask.checks.some((c) => c.type === 'exit_code==0' && c.pass === false), nzTask ? `exit=${nzTask.exitCode} pass=${nzTask.pass}` : 'missing task');

    // 3e) timeout handling
    const timeoutStart = Date.now();
    const runTimeout = runChild(['--corpus', corpusDir, '--agent-cmd', agentCmd, '--task', 'task-04-timeout', '--timeout-ms', '400', '--json']);
    const timeoutElapsed = Date.now() - timeoutStart;
    const reportTimeout = parseJsonOutput(runTimeout, 'timeout run', failures);
    const toTask = reportTimeout && reportTimeout.tasks ? reportTimeout.tasks[0] : null;
    ok('超时被终止并判失败', runTimeout.status === 1 && toTask && toTask.pass === false && toTask.exitCode === 124 && typeof toTask.error === 'string' && /timeout/i.test(toTask.error) && toTask.checks.some((c) => c.type === 'exit_code==0' && c.pass === false) && timeoutElapsed < 10000, toTask ? `exit=${toTask.exitCode} error=${toTask.error} elapsed=${timeoutElapsed}ms` : `elapsed=${timeoutElapsed}ms`);
  } finally {
    try { fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 3 }); } catch { /* best effort */ }
  }

  // 4) No repository writes occurred during self-test
  const evalsDirSnapshotAfter = snapshotFiles(path.join(REPO_ROOT, 'evals'));
  const evalsChanged = diffSnapshots(evalsDirSnapshotBefore, evalsDirSnapshotAfter);
  ok('self-test 未写入仓库 evals 目录', evalsChanged.length === 0, `changed=${evalsChanged.join(',')}`);
  const legacyAfter = FORBIDDEN_LEGACY_PATHS.filter((p) => fs.existsSync(path.join(REPO_ROOT, p)));
  ok('self-test 后禁用旧评测路径仍不存在', legacyAfter.length === 0, legacyAfter.join(', '));

  return {
    ok: failures.length === 0,
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    checks: results,
    failures,
  };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  const { opts, errors } = parseCli(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (errors.length) {
    for (const e of errors) errLog(`[evals] ${e}`);
    return 2;
  }
  if (opts.selfTest) {
    const result = await runSelfTest();
    if (opts.json) {
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    } else {
      for (const c of result.checks) log(`${c.pass ? '[PASS]' : '[FAIL]'} ${c.name}${c.pass || !c.detail ? '' : ` — ${c.detail}`}`);
      log(`[SELF-TEST ${result.ok ? 'PASS' : 'FAIL'}] ${result.checks.filter((c) => c.pass).length}/${result.checks.length} checks in ${result.durationMs}ms`);
    }
    return result.ok ? 0 : 1;
  }
  if (opts.list) {
    const corpus = loadCorpus(opts.corpusDir);
    if (corpus.errors.length) {
      for (const e of corpus.errors) errLog(`[evals] corpus error: ${e}`);
      return 2;
    }
    let tasks = corpus.tasks;
    if (opts.tasks.length) {
      const missing = opts.tasks.filter((id) => !tasks.some((t) => t.id === id));
      if (missing.length) {
        errLog(`[evals] 未知 --task：${missing.join(', ')}`);
        return 2;
      }
      tasks = tasks.filter((t) => opts.tasks.includes(t.id));
    }
    if (opts.json) {
      const payload = {
        schema_version: LIST_SCHEMA,
        total: tasks.length,
        tasks: tasks.map(publicTaskSummary),
      };
      process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
    } else {
      log(`sdlc-skills evals corpus（${tasks.length} 个任务，目录 ${path.relative(REPO_ROOT, opts.corpusDir) || '.'}）`);
      for (const task of tasks) {
        const summary = publicTaskSummary(task);
        log(`  ${summary.id}  [${summary.category} | ${summary.fixture} | ${summary.checkCount} checks]  ${summary.title}`);
      }
    }
    return 0;
  }
  if (!opts.agentCmd) {
    process.stdout.write(USAGE);
    return 0;
  }
  const res = await runAgentEvals(opts);
  return res.exitCode;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((e) => {
    errLog(`[evals] fatal: ${e && e.stack ? e.stack : e}`);
    process.exitCode = 1;
  });
