import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { META } from './contracts';
import { buildRepoContext, Doc } from './doc-model';
import { EngineOptions, resolveRepoRoot, runGate } from './engine';
import { runTaskSliceRule, runUpstreamEffectiveRule, refreshOrBuildTask, atomicWriteText, normalizeSliceFilter } from './docpack';
import { finding } from './finding';
import { Finding, GateResult } from './types';
import { approveDocument, buildReviewPack, submitReview } from './review';
import { runMigrate } from './migrate';
import { buildContext } from './context';
import { buildInventory, buildDependencyIndex, syncStandards, runCheckDiff, computeMetrics } from './gov-tools';

export const EXIT_OK = 0;
export const EXIT_VIOLATION = 1;
export const EXIT_ENV = 2;
export const EXIT_ACTION_REQUIRED = 3;

interface ParsedArgs {
  sub: string;
  subAction: string;
  positionals: string[];
  flags: Set<string>;
  values: Map<string, string[]>;
  unknownFlags?: string[];
}

const CANON_VALUE_KEYS = [
  'repo-root', 'project-root', 'path', 'paths', 'rules', 'exclude-rules', 'junit', 'junit-out', 'openapi', 'branch', 'task', 'base', 'files', 'bump', 'mode', 'signer', 'date', 'reviewer', 'out', 'out-dir', 'caller-pack-version', 'skill', 'feature', 'max-tokens', 'tags', 'source-dir', 'target-dir', 'input', 'report', 'filter-fr', 'filter-ac', 'filter-module', 'target', 'file', 'rubric-file',
];

const CANON_BOOL_KEYS = [
  'json', 'fail-on-warn', 'write', 'apply', 'apply-migration', 'force', 'force-shrink', 'freeze-baseline', 'skip-kit-lock', 'require-kit-manifest', 'all', 'help', 'version', 'allow-draft-upstream', 'no-cards', 'allow-machine-lint-warnings', 'backup-conflicts', 'dry-run', 'scan-explicit-any', 'clear-filter',
];

const CANON_VALUE_SET = new Set(CANON_VALUE_KEYS);
const CANON_BOOL_SET = new Set(CANON_BOOL_KEYS);
const normFlagKey = (s: string): string => String(s).toLowerCase().replace(/[-_]/g, '');
const FLAG_CANON = new Map<string, string>();
for (const k of CANON_VALUE_KEYS) FLAG_CANON.set(normFlagKey(k), k);
for (const k of CANON_BOOL_KEYS) FLAG_CANON.set(normFlagKey(k), k);
for (const [k, v] of Object.entries({
  reporoot: 'repo-root', projectroot: 'repo-root', root: 'repo-root',
  filepath: 'path', filepaths: 'path', excluderules: 'exclude-rules', includerules: 'rules', rule: 'rules',
  sourcedir: 'source-dir', source: 'source-dir', targetdir: 'target-dir',
  strict: 'fail-on-warn', update: 'write', rubricfile: 'rubric-file',
  v: 'version', h: 'help',
} as Record<string, string>)) FLAG_CANON.set(k, v);

const canonicalFlag = (key: string): string | undefined => FLAG_CANON.get(normFlagKey(key));

function parseArgs(argv: string[], invokedAsContext: boolean): ParsedArgs {
  const args = [...argv];
  let sub = '';
  let subAction = '';
  const positionals: string[] = [];
  const flags = new Set<string>();
  const values = new Map<string, string[]>();
  const unknownFlags: string[] = [];

  const takePositionalToken = (tok: string): boolean => {
    if (!sub) {
      sub = tok;
      return true;
    }
    if (!subAction && (sub === 'context' || sub === 'docpack' || sub === 'exec')) {
      subAction = tok;
      return true;
    }
    positionals.push(tok);
    return true;
  };

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') {
      for (let j = i + 1; j < args.length; j++) takePositionalToken(args[j]);
      break;
    }
    if (a.startsWith('-') && a !== '-') {
      const stripped = a.replace(/^--?/, '');
      const eq = stripped.indexOf('=');
      let key = eq >= 0 ? stripped.slice(0, eq) : stripped;
      const inlineVal = eq >= 0 ? stripped.slice(eq + 1) : undefined;

      const canonKey = canonicalFlag(key);

      if (canonKey && CANON_VALUE_SET.has(canonKey)) {
        let val = inlineVal;
        if (val === undefined) {
          const next = args[i + 1];
          if (next !== undefined && !(next.startsWith('-') && next !== '-' && !/^-\d/.test(next))) {
            val = next;
            i++;
          } else {
            // Allow --junit with no value to just mean output default? No, junit expects a path; record empty string and error later where required
            val = '';
          }
        }
        if (!values.has(canonKey)) values.set(canonKey, []);
        values.get(canonKey)!.push(val);
      } else if (canonKey && CANON_BOOL_SET.has(canonKey)) {
        // Boolean flag (also accept --json=true/false)
        if (inlineVal === 'false' || inlineVal === '0') flags.delete(canonKey);
        else flags.add(canonKey);
      } else {
        unknownFlags.push('--' + key);
      }
      continue;
    }
    takePositionalToken(a);
  }

  if (invokedAsContext) {
    if (!sub) {
      sub = 'context';
      subAction = subAction || 'build';
    } else if (sub === 'build' && !subAction) {
      sub = 'context';
      subAction = 'build';
    } else if (sub === 'context' && !subAction) {
      subAction = 'build';
    }
  }
  return { sub, subAction, positionals, flags, values, unknownFlags } as ParsedArgs & { unknownFlags: string[] };
}

function makeHelper(p: ParsedArgs, cwd: string) {
  const ckeys = (keys: string[]) => Array.from(new Set(keys.map((k) => canonicalFlag(k) || k)));
  const firstVal = (keys: string[]): string | undefined => {
    for (const k of ckeys(keys)) {
      const arr = p.values.get(k);
      if (arr && arr.length) return arr[arr.length - 1];
    }
    return undefined;
  };
  const listVals = (keys: string[]): string[] => {
    const out: string[] = [];
    for (const k of ckeys(keys)) {
      for (const v of p.values.get(k) || []) {
        for (const part of String(v).split(',').map((s) => s.trim()).filter(Boolean)) out.push(part);
      }
    }
    return out;
  };
  const has = (...keys: string[]) => keys.some((k) => p.flags.has(canonicalFlag(k) || k));
  return { firstVal, listVals, has, cwd };
}

function resolveRepoRootOpt(repoRootArg: string | undefined, cwd: string): string {
  if (repoRootArg) return path.resolve(cwd, repoRootArg);
  const envRoot = process.env.SDLC_PROJECT_ROOT || '';
  if (envRoot && fs.existsSync(envRoot)) return path.resolve(envRoot);
  return resolveRepoRoot(cwd) || cwd;
}

function resolveInputPath(p: string, repoRoot: string, cwd: string): string {
  if (path.isAbsolute(p)) return path.normalize(p);
  const fromCwd = path.resolve(cwd, p);
  if (fs.existsSync(fromCwd)) return fromCwd;
  const fromRepo = path.resolve(repoRoot, p);
  return fromRepo;
}

function formatGateText(res: GateResult): string {
  const lines: string[] = [];
  lines.push(`[sdlc-gate] command=${res.command} ok=${res.ok} exitCode=${res.exitCode} checked=${res.checkedCount} findings=${res.findings.length} duration=${res.durationMs ?? 0}ms`);
  const errors = res.findings.filter((f) => f.severity === 'error');
  const warns = res.findings.filter((f) => f.severity === 'warning');
  lines.push(`errors=${errors.length} warnings=${warns.length}`);
  const byRule = new Map<string, Finding[]>();
  for (const f of res.findings) {
    const rid = String(f.rule_id || 'UNKNOWN');
    if (!byRule.has(rid)) byRule.set(rid, []);
    byRule.get(rid)!.push(f);
  }
  const sortedRules = [...byRule.keys()].sort((a, b) => (byRule.get(b)?.length || 0) - (byRule.get(a)?.length || 0) || String(a).localeCompare(String(b)));
  for (const rid of sortedRules) {
    const list = byRule.get(rid)!;
    lines.push(`  ${rid} (${list.length})`);
    for (const f of list.slice(0, 12)) {
      lines.push(`    [${f.severity}] ${f.file}:${f.line} ${f.message}`);
    }
    if (list.length > 12) lines.push(`    … 其余 ${list.length - 12} 条详见 --json 或 --out 报告`);
  }
  return lines.join('\n') + '\n';
}

function toJUnitXml(res: GateResult): string {
  const esc = (s: string) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const cases: string[] = [];
  for (const f of res.findings) {
    cases.push(`  <testcase classname="sdlc-gate.${esc(f.rule_id)}" name="${esc(f.file + ':' + f.line)}">\n    <failure message="${esc(f.message)}" type="${esc(f.rule_id)}">${esc(JSON.stringify(f))}</failure>\n  </testcase>`);
  }
  if (!cases.length) {
    cases.push(`  <testcase classname="sdlc-gate" name="all-gates-passed"/>`);
  }
  const failures = res.findings.length;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites tests="${Math.max(1, failures)}" failures="${failures}">\n<testsuite name="sdlc-gate-${esc(res.command)}" tests="${Math.max(1, failures)}" failures="${failures}">\n${cases.join('\n')}\n</testsuite>\n</testsuites>\n`;
}

function helpText(): string {
  return [
    `sdlc-gate ${META.packVersion} — SDLC 机器门禁与治理 CLI（kit ${META.kitVersion}, template ${META.templateVersion}）`,
    '',
    '用法：node sdlc-gate.cjs <子命令> [子动作] [选项]  （或 PowerShell 薄包装 sdlc-gate.ps1 / 旧脚本）',
    '',
    '通用选项：',
    '  --repo-root <dir> / --project-root <dir>  项目根目录（默认向上查找 docs/00-governance 或 .git）',
    '  --path <file|dir>（可多次或逗号分隔）      显式指定检查目标（防 0 文档假绿）',
    '  --json                                   stdout 只输出一个 JSON 对象，诊断走 stderr',
    '  --junit <xml文件>                        输入 JUnit 测试结果（供 TRACE-COVERAGE-JUNIT）',
    '  --junit-out <xml文件>                    输出 JUnit 格式门禁报告（供 GitLab/GitHub CI）',
    '  --out <文件>                             将完整报告写入指定文件',
    '  --rules a,b / --exclude-rules c          仅启用/排除指定 rule_id',
    '  --fail-on-warn（或 -Strict）             将 warning 升级为 error',
    '  --caller-pack-version <x.y.z>            技能包版本锁校验（不一致退出 2）',
    '  --skip-kit-lock                          跳过 kit-manifest 版本锁（仅测试/迁移场景）',
    '',
    '子命令：',
    '  lint                                     结构与 lint 规则族（38 机器规则中的 lint 部分）',
    '  check                                    lint + trace（--all 含 exec）',
    '  trace                                    追溯矩阵与图一致性规则族',
    '  exec [cr|branch|scope|upstream|all]       执行门禁：CR 未结清拦截/分支规范/写入范围/上游生效',
    '      --task TASK-xxx --branch feat/... --files a.java,b.java 或 --base origin/main',
    '  docpack [build|refresh|verify]            任务包 C 区切片生成与快照校验',
    '      build/refresh 默认拒绝非 effective 上游；--allow-draft-upstream 仅用于测试',
    '      --filter-fr FR-... --filter-ac AC-... --filter-module 模块名（持久化 slice_filter；verify 须一致，--clear-filter 清除）',
    '  review-pack --file <doc> [--mode independent|self-review] --reviewer <评审模型标识> [--bump minor]',
    '                                           生成 Critic 评审包（剥离自辩节），输出 target_content_sha256（--reviewer 必填）',
    '  review-submit --file <doc> --report <critic-result.json> [--reviewer id]',
    '                                           校验 Schema/规则 ID/哈希并重算结论，原子写入 REVIEW 报告',
    '  approve --file <doc> --signer <owners.yaml中的姓名或id> [--date YYYY-MM-DD]',
    '                                           七步真人签发：版本锁→签字人→评审绑定→上游哈希→开放问题→SemVer→全仓预检+原子写盘',
    '  migrate [--path ...] [--write]           确定性迁移（默认 dry-run 打印计划；--write 落盘）',
    '  context [build] --skill <名> [--feature FEAT-...] [--tags a,b] [--max-tokens N]',
    '                                           规则卡片与上游切片上下文装配（P0 100% 覆盖）',
    '  inventory                                输出文档清单（--write 可配 --out）',
    '  dependency-index [--write] [--out path]   从 FEAT“依赖”边派生反向依赖索引（不改上游文档）',
    '  sync-standards --source-dir <kit的docs/standards> [--write] [--force-shrink]',
    '                                           安全同步规范（自动备份 .sdlc-backup；0 源或 <50% 拒绝）',
    '  check-diff [--base ref] [--files a,b]     变更文件增量门禁',
    '  metrics [--input metrics-input.json] [--write] [--freeze-baseline]',
    '                                           Wilson 95% CI 度量看板与试点前冻结基线',
    '  --version / -V                           打印 pack/kit/template 版本',
    '',
    '退出码：0 通过；1 门禁/规则不通过；2 环境/参数/版本锁错误；3 基线篡改或需人工升级动作。',
  ].join('\n');
}

export function main(rawArgv?: string[]): number {
  const argv = rawArgv || process.argv.slice(2);
  const invokedPath = String(process.argv[1] || '').toLowerCase();
  const invokedAsContext = path.basename(invokedPath).includes('sdlc-context');

  // Global --version before subcommand detection
  if (argv.length === 1 && (argv[0] === '--version' || argv[0] === '-V' || argv[0] === 'version')) {
    const info = { packVersion: META.packVersion, kitVersion: META.kitVersion, templateVersion: META.templateVersion, node: process.versions.node, entry: invokedAsContext ? 'sdlc-context' : 'sdlc-gate' };
    if (argv.includes('--json')) process.stdout.write(JSON.stringify(info, null, 2) + '\n');
    else process.stdout.write(`sdlc-gate ${info.packVersion} (kit ${info.kitVersion}, template ${info.templateVersion})\n`);
    return 0;
  }

  const major = parseInt(process.versions.node.split('.')[0], 10);
  if (Number.isFinite(major) && major < META.minNodeMajor) {
    process.stderr.write(`[sdlc-gate] Node.js 版本过低：当前 ${process.versions.node}，要求 >= ${META.minNodeMajor}\n`);
    return EXIT_ENV;
  }

  const p = parseArgs(argv, invokedAsContext);
  if (p.unknownFlags && p.unknownFlags.length > 0) {
    const msg = '未知参数（fail-closed 拒绝静默忽略）：' + p.unknownFlags.join(', ');
    if (process.argv.includes('--json')) { process.stdout.write(JSON.stringify({ ok: false, exitCode: 2, rule_id: 'GATE-ARGS-UNKNOWN', message: msg }, null, 2) + '\n'); }
    else { process.stderr.write('[sdlc-gate] ' + msg + '\n'); }
    process.exit(2);
  }
  const h = makeHelper(p, process.cwd());
  const jsonMode = h.has('json');
  const cwd = process.cwd();

  const emitResult = (obj: any, exitCode: number, humanText?: string, extraOut?: { content: string; defaultName?: string }) => {
    const outPath = h.firstVal(['out']);
    if (outPath && extraOut) {
      const absOut = path.resolve(cwd, outPath);
      fs.mkdirSync(path.dirname(absOut), { recursive: true });
      fs.writeFileSync(absOut, extraOut.content, 'utf8');
    }
    if (jsonMode) {
      process.stdout.write(JSON.stringify(obj, null, 2) + '\n');
    } else if (humanText !== undefined) {
      process.stdout.write(humanText.endsWith('\n') ? humanText : humanText + '\n');
    } else {
      process.stdout.write(JSON.stringify(obj, null, 2) + '\n');
    }
    if (extraOut?.content && !outPath && !h.firstVal(['junit-out'])) {
      void extraOut;
    }
    return exitCode;
  };

  const emitGate = (res: GateResult) => {
    const jOut = h.firstVal(['junit-out']);
    if (jOut) {
      const absJ = path.resolve(cwd, jOut);
      fs.mkdirSync(path.dirname(absJ), { recursive: true });
      fs.writeFileSync(absJ, toJUnitXml(res), 'utf8');
    }
    const outPath = h.firstVal(['out']);
    if (outPath) {
      const absOut = path.resolve(cwd, outPath);
      fs.mkdirSync(path.dirname(absOut), { recursive: true });
      fs.writeFileSync(absOut, JSON.stringify(res, null, 2) + '\n', 'utf8');
    }
    if (jsonMode) process.stdout.write(JSON.stringify(res, null, 2) + '\n');
    else process.stdout.write(formatGateText(res));
    return res.exitCode;
  };

  if (p.flags.has('version') || p.sub === 'version') {
    const info = { packVersion: META.packVersion, kitVersion: META.kitVersion, templateVersion: META.templateVersion, node: process.versions.node, entry: invokedAsContext ? 'sdlc-context' : 'sdlc-gate' };
    if (jsonMode) process.stdout.write(JSON.stringify(info, null, 2) + '\n');
    else process.stdout.write(`sdlc-gate ${info.packVersion} (kit ${info.kitVersion}, template ${info.templateVersion})\n`);
    return 0;
  }

  if (h.has('help', 'h') || !p.sub) {
    process.stdout.write(helpText() + '\n');
    return p.sub ? 0 : (argv.length === 0 ? 2 : 0);
  }
  if (p.sub === '--version' || p.sub === '-V') {
    process.stdout.write(`sdlc-gate ${META.packVersion}\n`);
    return 0;
  }

  const repoRoot = resolveRepoRootOpt(h.firstVal(['repo-root', 'project-root']), cwd);
  const skipKitLock = h.has('skip-kit-lock', 'skipKitLock');
  const failOnWarn = h.has('fail-on-warn', 'Strict', 'strict');
  const callerPackVersion = h.firstVal(['caller-pack-version']);
  const rawPaths = h.listVals(['path', 'paths', 'Path']);
  const paths = rawPaths.map((x) => resolveInputPath(x, repoRoot, cwd));

  // Never silently drop bare positional file/dir arguments on lint/check/trace/docpack: failing to lint the exact file requested is a false-green hazard.
  const positionalPaths = p.positionals.map((x) => resolveInputPath(x, repoRoot, cwd));
  const allPaths = Array.from(new Set([...paths, ...positionalPaths]));

  const baseEngineOpts = (): EngineOptions => {
    const o: EngineOptions = { repoRoot, command: p.sub };
    if (allPaths.length) o.paths = allPaths;
    if (skipKitLock) o.skipKitLock = true;
    if (h.has('require-kit-manifest')) o.requireKitManifest = true;
    if (failOnWarn) o.failOnWarn = true;
    if (callerPackVersion) o.callerPackVersion = callerPackVersion;
    if (h.has('scan-explicit-any')) o.reqLayerScanExplicitAny = true;
    const rules = h.listVals(['rules']);
    if (rules.length) o.rules = rules;
    const exRules = h.listVals(['exclude-rules']);
    if (exRules.length) o.excludeRules = exRules;
    const junit = h.firstVal(['junit']);
    if (junit) o.junit = resolveInputPath(junit, repoRoot, cwd);
    return o;
  };

  try {
    switch (p.sub) {
      case 'lint':
      case 'check':
      case 'trace':
      case 'matrix':
      case 'pre-release': {
        const eo = baseEngineOpts();
        if (p.sub === 'matrix') eo.command = 'trace';
        else if (p.sub === 'pre-release') eo.command = 'check';
        else eo.command = p.sub;
        if (h.has('all')) eo.families = ['lint', 'trace', 'exec'];
        if (h.firstVal(['branch'])) eo.branch = h.firstVal(['branch']);
        if (h.firstVal(['task'])) eo.task = h.firstVal(['task']);
        if (h.firstVal(['openapi'])) eo.openapi = resolveInputPath(h.firstVal(['openapi'])!, repoRoot, cwd);
        const res = runGate(eo);
        return emitGate(res);
      }

      case 'exec': {
        const eo = baseEngineOpts();
        eo.command = 'exec';
        eo.families = ['exec'];
        const action = (p.subAction || 'all').toLowerCase();
        eo.execAction = action;
        eo.branch = h.firstVal(['branch']);
        eo.task = h.firstVal(['task']);
        eo.base = h.firstVal(['base']);
        const filesArg = h.listVals(['files']);
        if (filesArg.length) eo.changedFiles = filesArg.map((f) => resolveInputPath(f, repoRoot, cwd));
        const res = runGate(eo);
        return emitGate(res);
      }

      case 'docpack': {
        const action = (p.subAction || 'verify').toLowerCase();
        const ctx = buildRepoContext({ repoRoot });
        let taskDocs: Doc[] = [];
        const taskCodeArg = h.firstVal(['task']);
        if (allPaths.length) {
          const pathSet = new Set(allPaths.map((x) => path.resolve(x).toLowerCase()));
          taskDocs = ctx.docs.filter((d) => d.type === 'TASK' && (pathSet.has(path.resolve(d.absPath).toLowerCase()) || allPaths.some((p) => fs.existsSync(p) && fs.statSync(p).isDirectory() && path.resolve(d.absPath).startsWith(path.resolve(p) + path.sep))));
        } else if (taskCodeArg) {
          taskDocs = (ctx.docsByCode.get(taskCodeArg) || []).filter((d) => d.type === 'TASK');
        } else {
          taskDocs = ctx.docs.filter((d) => d.type === 'TASK');
        }
        taskDocs = taskDocs.sort((a, b) => a.absPath.localeCompare(b.absPath, 'en'));

        const results: any[] = [];
        const findings: Finding[] = [];
        let exitCode = 0;

        const frFilter = h.listVals(['filter-fr']);
        const acFilter = h.listVals(['filter-ac']);
        const modFilter = h.listVals(['filter-module']).join(',');
        const clearFilter = h.has('clear-filter');
        const cliFilterRaw = (frFilter.length || acFilter.length || modFilter) ? { fr: frFilter.length ? frFilter : undefined, ac: acFilter.length ? acFilter : undefined, module: modFilter || undefined } : undefined;
        const cliFilter = normalizeSliceFilter(cliFilterRaw);
        if (cliFilter && clearFilter) {
          const msg = 'docpack 不能同时使用 --clear-filter 与 --filter-fr/--filter-ac/--filter-module';
          return emitResult({ ok: false, exitCode: 2, command: `docpack ${action}`, message: msg }, 2, `[sdlc-gate] ${msg}\n`);
        }

        if (action === 'build' || action === 'refresh') {
          if (!taskDocs.length) {
            findings.push(finding('GATE-ENV-NO-DOCS', 'docs/tasks', 1, `docpack ${action} 未找到目标任务包（用 --path 或 --task 指定，拒绝空跑假绿）`));
            exitCode = 2;
          }
          for (const t of taskDocs) {
            const r = refreshOrBuildTask(t, ctx, { allowDraftUpstream: h.has('allow-draft-upstream'), filter: cliFilter || undefined, clearFilter });
            if (r.error) {
              exitCode = 1;
              results.push({ file: t.relPath, ok: false, written: false, error: r.error });
              findings.push(finding('TASK-SLICE-SET-MATCH', t.relPath, 1, r.error));
            } else {
              const changed = t.raw.replace(/\r\n/g, '\n') !== r.raw.replace(/\r\n/g, '\n');
              if (changed) atomicWriteText(t.absPath, r.raw);
              results.push({ file: t.relPath, ok: true, written: true, changed, sliceCount: r.docpack?.slices?.length ?? 0, declaredSectionSet: r.docpack?.declaredSectionSet || [] });
            }
          }
        } else if (action === 'verify') {
          // Read-only verification: slice hash + ctx set + generated region body integrity (NEVER checks whole-doc hash)
          if (!taskDocs.length) {
            findings.push(finding('GATE-ENV-NO-DOCS', 'docs/tasks', 1, 'docpack verify 未找到任何 TASK 文档（防 0 文档假绿）'));
            exitCode = 2;
          } else {
            const requestedFilter = clearFilter ? null : cliFilter;
            for (const t of taskDocs) {
              const persisted = normalizeSliceFilter(t.frontmatter?.slice_filter);
              if ((cliFilter || clearFilter) && JSON.stringify(persisted) !== JSON.stringify(requestedFilter)) {
                findings.push(finding('TASK-SLICE-SET-MATCH', t.relPath, 1,
                  `verify 过滤参数与任务包持久化的 frontmatter.slice_filter 不一致（持久化=${JSON.stringify(persisted)}，校验参数=${JSON.stringify(requestedFilter)}）；请先运行 docpack build/refresh 将过滤持久化后再 verify`));
              }
              findings.push(...runTaskSliceRule(ctx, [t]));
            }
            findings.push(...runUpstreamEffectiveRule(ctx, taskDocs));
            for (const t of taskDocs) {
              const fsList = findings.filter((f) => f.file === t.relPath);
              results.push({ file: t.relPath, ok: fsList.length === 0, findingCount: fsList.length });
            }
            if (findings.length > 0) exitCode = findings.some((f) => f.severity === 'error') ? 1 : (failOnWarn ? 1 : 0);
          }
        } else {
          findings.push(finding('GATE-ENV-NO-DOCS', 'docs/tasks', 1, `未知 docpack 子动作：${action}（支持 build|refresh|verify）`));
          exitCode = 2;
        }

        const payload = {
          ok: exitCode === 0,
          exitCode,
          command: `docpack ${action}`,
          writeMode: action !== 'verify',
          tasks: results,
          findings,
        };
        const text = `[sdlc-gate] docpack ${action}: ok=${payload.ok} tasks=${taskDocs.length} exitCode=${exitCode}\n` +
          results.map((r) => `  ${r.ok ? 'OK' : 'FAIL'} ${r.file}${r.error ? ' — ' + r.error : r.written ? ` (written, changed=${r.changed})` : ''}`).join('\n') + '\n';
        return emitResult(payload, exitCode, text);
      }

      case 'review-pack': {
        const target = h.firstVal(['file', 'target']) || paths[0] || p.positionals[0];
        if (!target) {
          return emitResult({ ok: false, exitCode: 2, message: 'review-pack 需要 --file <目标文档>' }, 2, '[sdlc-gate] review-pack 需要 --file <目标文档>');
        }
        const modeRaw = h.firstVal(['mode']);
        const mode = modeRaw === undefined ? 'independent' : modeRaw;
        if (mode !== 'independent' && mode !== 'self-review') {
          const msg = `review-pack --mode 非法：${String(modeRaw)}（仅支持 independent | self-review，拒绝静默降级）`;
          return emitResult({ ok: false, exitCode: 2, message: msg }, 2, `[sdlc-gate] ${msg}\n`);
        }
        const reviewer = h.firstVal(['reviewer']);
        const res = buildReviewPack({
          repoRoot,
          target,
          mode,
          reviewerModel: reviewer,
          bump: h.firstVal(['bump']) || undefined,
          outDir: h.firstVal(['out-dir']) || undefined,
          skipKitLock,
        });
        const human = `[sdlc-gate] review-pack: ok=${res.ok} exit=${res.exitCode}\n${res.message}\n` +
          (res.packPath ? `评审包 JSON: ${res.packPath}\nCritic 阅读版 MD: ${res.markdownPath}\ntarget_content_sha256: ${res.targetContentSha256}\n` : '');
        return emitResult(res, res.exitCode, human);
      }

      case 'review-submit': {
        const target = h.firstVal(['file', 'target']) || p.positionals[0];
        const rubricFile = h.firstVal(['report', 'rubric-file']) || p.positionals[1];
        if (!target || !rubricFile) {
          return emitResult({ ok: false, exitCode: 2, message: 'review-submit 需要 --file <目标文档> --report <critic-result.json>（兼容 --target / --rubric-file）' }, 2, '[sdlc-gate] review-submit 需要 --file 与 --report');
        }
        const res = submitReview({
          repoRoot,
          target,
          rubricFile,
          reviewer: h.firstVal(['reviewer']) || undefined,
          bump: h.firstVal(['bump']) || undefined,
          skipKitLock,
          allowMachineLintWarnings: h.has('allow-machine-lint-warnings'),
        });
        const human = `[sdlc-gate] review-submit: ok=${res.ok} exit=${res.exitCode} decision=${res.reviewDecision || '—'}\n${res.message}\n` +
          (res.reviewReportPath ? `评审报告: ${res.reviewReportPath}\n` : '');
        return emitResult(res, res.exitCode, human);
      }

      case 'approve': {
        const file = h.firstVal(['file', 'target']) || paths[0] || p.positionals[0];
        const signer = h.firstVal(['signer']) || '';
        if (!file || !signer) {
          return emitResult({ ok: false, exitCode: 2, step: 'args', message: 'approve 必须同时提供 --file <文档> 与 --signer <owners.yaml 登记的姓名或 id>' }, 2, '[sdlc-gate] approve 必须提供 --file 与 --signer');
        }
        const res = approveDocument({
          repoRoot,
          file,
          signer,
          date: h.firstVal(['date']) || undefined,
          skipKitLock,
        });
        const human = `[sdlc-gate] approve [${res.step}]: ok=${res.ok} exit=${res.exitCode}\n${res.message}\n`;
        return emitResult(res, res.exitCode, human);
      }

      case 'migrate': {
        const writeMode = h.has('write', 'Write', 'apply');
        const report = runMigrate({
          repoRoot,
          paths: allPaths.length ? allPaths : undefined,
          write: writeMode,
          today: h.firstVal(['date']) || undefined,
        });
        const exitCode = report.ok ? 0 : 1;
        const text = [
          `[sdlc-gate] migrate ${report.dryRun ? 'DRY-RUN（未写盘，加 --write 落盘）' : 'WRITE（已落盘）'}: scanned=${report.scanned} changed=${report.changed} unchanged=${report.unchanged} written=${report.writtenCount}`,
          ...report.files.filter((f) => f.changed || f.actions.length).slice(0, 60).map((f) => `  ${f.changed ? (writeMode ? '[已写入]' : '[计划修改]') : '[动作记录]'} ${f.relPath} (${f.fromStatus || '—'} → ${f.toStatus || '—'})`),
          ...(report.warnings.length ? ['警告：', ...report.warnings.map((w) => '  - ' + w)] : []),
        ].join('\n') + '\n';
        return emitResult(report, exitCode, text, { content: JSON.stringify(report, null, 2) + '\n' });
      }

      case 'context': {
        const skill = h.firstVal(['skill']) || '';
        const maxTokensRaw = h.firstVal(['max-tokens']);
        const res = buildContext({
          repoRoot,
          skill,
          feature: h.firstVal(['feature']) || undefined,
          task: h.firstVal(['task']) || undefined,
          tags: h.listVals(['tags']),
          maxTokens: maxTokensRaw ? Number(maxTokensRaw) : undefined,
        });
        const code = res.ok ? 0 : (res.exitCode || 2);
        // Non-json context output defaults to raw markdown for direct prompt consumption (unless --out given)
        if (!jsonMode && !h.firstVal(['out'])) {
          if (!res.ok) {
            process.stderr.write(`[sdlc-gate] context build 失败：${res.error || '未知错误'}\n`);
            return code;
          }
          process.stdout.write(res.markdown);
          return 0;
        }
        return emitResult(res, code, res.ok ? res.markdown : `[sdlc-gate] context build 失败：${res.error || '未知错误'}\n`, { content: res.ok ? res.markdown : '' });
      }

      case 'inventory': {
        const ctx = buildRepoContext({ repoRoot });
        const rep = buildInventory(ctx);
        return emitResult(rep, 0, rep.markdown, { content: rep.markdown });
      }

      case 'dependency-index': {
        const ctx = buildRepoContext({ repoRoot });
        const rep = buildDependencyIndex(ctx, { write: h.has('write', 'Write'), outPath: h.firstVal(['out']) });
        return emitResult(rep, 0, rep.markdown);
      }

      case 'sync-standards': {
        let sourceDir = h.firstVal(['source-dir', 'source']) || process.env.SDLC_KIT_STANDARDS || '';
        if (!sourceDir) {
          // Try pack home current.json kitPath
          const curJson = path.join(os.homedir(), '.sdlc-skills', 'current.json');
          if (fs.existsSync(curJson)) {
            try {
              const cur = JSON.parse(fs.readFileSync(curJson, 'utf8'));
              if (cur.kitPath) {
                const cand = path.join(cur.kitPath, 'docs', 'standards');
                if (fs.existsSync(cand)) sourceDir = cand;
              }
            } catch { /* ignore */ }
          }
        }
        if (!sourceDir) {
          const msg = 'sync-standards 未找到规范源目录：请用 -Source 指定规范源目录（即 --source-dir 指定 kit 的 docs/standards），或设置环境变量 SDLC_KIT_STANDARDS';
          return emitResult({ ok: false, exitCode: 2, command: 'sync-standards', message: msg }, 2, msg + '\n');
        }
        const rep = syncStandards({
          repoRoot,
          sourceDir: resolveInputPath(sourceDir, repoRoot, cwd),
          targetDir: h.firstVal(['target-dir']) ? resolveInputPath(h.firstVal(['target-dir'])!, repoRoot, cwd) : undefined,
          write: h.has('write', 'Write'),
          forceShrink: h.has('force-shrink', 'forceShrink'),
        });
        return emitResult(rep, rep.exitCode, `[sdlc-gate] sync-standards: exit=${rep.exitCode} ok=${rep.ok}\n${rep.message}\n`);
      }

      case 'check-diff': {
        const filesArg = h.listVals(['files']);
        const res = runCheckDiff({
          repoRoot,
          base: h.firstVal(['base']),
          files: filesArg.length ? filesArg : undefined,
          command: h.firstVal(['mode']) === 'lint' ? 'lint' : 'check',
          junit: h.firstVal(['junit']) ? resolveInputPath(h.firstVal(['junit'])!, repoRoot, cwd) : undefined,
          branch: h.firstVal(['branch']) || undefined,
        });
        return emitGate(res);
      }

      case 'metrics': {
        const rep = computeMetrics({
          repoRoot,
          inputPath: h.firstVal(['input']),
          outPath: h.firstVal(['out']) ? resolveInputPath(h.firstVal(['out'])!, repoRoot, cwd) : undefined,
          write: h.has('write', 'Write'),
          freezeBaseline: h.has('freeze-baseline'),
        });
        // Baseline tamper is a governance escalation -> exit 3
        const exitCode = !rep.baselineUntouched ? 3 : 0;
        return emitResult({ ...rep, exitCode }, exitCode, rep.markdown);
      }

      default: {
        const msg = `未知子命令：${p.sub}（运行 sdlc-gate --help 查看完整命令）`;
        return emitResult({ ok: false, exitCode: 2, message: msg }, 2, msg + '\n');
      }
    }
  } catch (err: any) {
    const msg = `引擎异常（环境/内部错误）：${err && err.stack ? err.stack : String(err)}`;
    process.stderr.write(msg + '\n');
    if (jsonMode) process.stdout.write(JSON.stringify({ ok: false, exitCode: 2, error: String(err && err.message ? err.message : err) }, null, 2) + '\n');
    return EXIT_ENV;
  }
}

if (process.env.SDLC_GATE_NO_AUTORUN !== '1') {
  const code = main();
  process.exitCode = code;
}
