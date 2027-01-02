// sdlc-guard.js — OpenCode execution-time guard for sdlc-skills projects.
//
// Zero third-party dependencies (Node built-ins only). Default export works with
// OpenCode V2 (`id` + `setup(ctx)` using ctx.tool/shell/permission hooks) and keeps
// a V1 `server()` fallback (`tool.execute.before`). The guard is read-only with
// respect to project files: it never writes logs or other side-effect files.
//
// Policy: built-in defaults + optional `.sdlc/guard-policy.json`
// (`{ schema_version, enabled, extraDenyPaths, extraDenyShell, allowedExternalWriteRoots }`).
// Active implementation scope: `.sdlc/active-task.json` `{ task, plan? }`.

import fs from 'node:fs';
import path from 'node:path';

export const PLUGIN_ID = 'sdlc.guard';

export const DEFAULT_PROTECTED_WRITE = [
  'docs/00-governance/templates',
  'docs/00-governance/scripts',
  'contracts',
  '.sdlc/reviews',
  '.sdlc/evidence',
  'docs/.archive',
];

const ALLOWED_SDLC_DIRS = ['.sdlc/plans', '.sdlc/evidence', '.sdlc/grilling', '.sdlc/triage', '.sdlc/reviews', '.sdlc/review-packs'];

const SENSITIVE_DIR_SEGMENTS = new Set(['secrets', '.aws', '.ssh', '.gnupg', '.azure']);
const SENSITIVE_BASENAMES = new Set([
  '.npmrc', '.netrc', '.pypirc', '.git-credentials', '.htpasswd', '.pgpass', '.envrc',
  'id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519',
]);
const SENSITIVE_EXTENSIONS = ['.pem', '.key', '.p12', '.pfx', '.p8', '.jks', '.keystore', '.ppk', '.kdbx'];

const FIX_SENSITIVE = '使用 `.env.example` 等脱敏模板，密钥交由项目密钥管理/环境变量注入；不要把凭据读入会话或写入仓库。';
const FIX_PROTECTED = '不要直接修改 kit 受保护文件；模板/契约/脚本由 sdlc-skills 受控维护并通过 kit 升级同步，审查记录与证据由门禁/审查命令生成；定稿文档归档请使用 `node docs/00-governance/scripts/sdlc-gate.cjs archive --file <原文档路径> --date YYYYMMDD` 受控命令。';
const FIX_EXTERNAL = '仅在项目根目录内写入；审查包与临时报告使用 `.sdlc/review-packs/`。确需写入外部目录时，由项目负责人在 `.sdlc/guard-policy.json` 的 `allowedExternalWriteRoots` 显式配置允许的绝对目录（默认空）。';
const FIX_DOCPACK = '只编辑 TASK 生成区之外的章节；需要刷新上游切片时修改 §2 引用后运行 `node docs/00-governance/scripts/sdlc-gate.cjs docpack refresh --task <TASK编号>`（首次生成用 `docpack build`）。';
const FIX_SHELL = '改用安全的等价操作（如不带 --force 的 git push、备份后手动操作、通过专用工具/门禁命令处理）；确需高风险操作时由人工在受控终端执行，不要通过 Agent shell 执行。';

// ---------------------------------------------------------------------------
// Basic helpers
// ---------------------------------------------------------------------------

function stripBom(text) {
  return String(text ?? '').replace(/^\uFEFF/, '');
}

function toPosix(value) {
  return String(value ?? '').replace(/\\/g, '/');
}

function normalizeText(value) {
  return stripBom(value).replace(/\r\n?/g, '\n');
}

function normalizeRel(value) {
  const parts = [];
  for (const seg of toPosix(value).trim().split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (parts.length > 0 && parts[parts.length - 1] !== '..') parts.pop();
      else parts.push('..');
    } else {
      parts.push(seg);
    }
  }
  return parts.join('/');
}

function resolveTarget(rootAbs, rawPath) {
  const raw = String(rawPath ?? '').trim().replace(/^["']|["']$/g, '');
  if (!raw) return null;
  const cleaned = toPosix(raw);
  const abs = path.resolve(rootAbs, cleaned);
  const relRaw = toPosix(path.relative(rootAbs, abs));
  const inside = relRaw === '' || (relRaw !== '..' && !relRaw.startsWith('../') && !path.isAbsolute(relRaw));
  const rel = inside ? (normalizeRel(relRaw) || '.') : null;
  return {
    raw,
    abs,
    inside,
    rel,
    matchPath: inside ? rel.toLowerCase() : toPosix(abs).toLowerCase(),
  };
}

function displayPath(target) {
  if (!target) return '(空路径)';
  return target.inside ? target.rel : toPosix(target.abs);
}

function isUnderPrefix(relLower, prefixLower) {
  const rel = String(relLower || '').toLowerCase();
  const prefix = String(prefixLower || '').toLowerCase().replace(/\/+$/, '');
  return rel === prefix || rel.startsWith(prefix + '/');
}

function globToRegExp(pattern) {
  let out = '^';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        i++;
        if (pattern[i + 1] === '/') {
          i++;
          out += '(?:.*/)?';
        } else {
          out += '.*';
        }
      } else {
        out += '[^/]*';
      }
    } else if (ch === '?') {
      out += '[^/]';
    } else if ('\\^$.|+()[]{}'.includes(ch)) {
      out += '\\' + ch;
    } else {
      out += ch;
    }
  }
  out += '$';
  return new RegExp(out, 'i');
}

function globMatch(relPath, pattern) {
  const target = normalizeRel(toPosix(relPath)).toLowerCase();
  let pat = normalizeRel(toPosix(pattern).trim());
  if (!pat) return false;
  pat = pat.toLowerCase();
  if (String(pattern).trim().endsWith('/')) pat += '/**';
  const hasGlob = /[*?]/.test(pat);
  if (!hasGlob) return target === pat || target.startsWith(pat + '/');
  return globToRegExp(pat).test(target);
}

function matchesAnyPattern(relPath, patterns) {
  if (!Array.isArray(patterns)) return false;
  return patterns.some((p) => typeof p === 'string' && globMatch(relPath, p));
}

function pickFirstString(obj, keys) {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const key of keys) {
    if (typeof obj[key] === 'string') return obj[key];
  }
  return undefined;
}

function getInputPath(input) {
  return pickFirstString(input, ['filePath', 'file_path', 'path', 'file', 'filename', 'fileName', 'target', 'targetPath']) || '';
}

function readExisting(absPath) {
  try {
    const stat = fs.statSync(absPath);
    if (!stat.isFile()) return { exists: false, text: '' };
    return { exists: true, text: fs.readFileSync(absPath, 'utf8') };
  } catch {
    return { exists: false, text: '' };
  }
}

// ---------------------------------------------------------------------------
// Sensitive / protected path checks
// ---------------------------------------------------------------------------

export function isSensitivePath(inputPath) {
  const norm = toPosix(inputPath).replace(/^\.\/+/, '').toLowerCase();
  if (!norm) return false;
  const segments = norm.split('/').filter((s) => s && s !== '.' && s !== '..');
  if (segments.length === 0) return false;
  if (segments.some((s) => SENSITIVE_DIR_SEGMENTS.has(s))) return true;
  const base = segments[segments.length - 1] || '';
  if (base === '.env.example') return false;
  if (base === '.env' || base === '.envrc' || base.startsWith('.env.')) return true;
  if (SENSITIVE_BASENAMES.has(base)) return true;
  if (SENSITIVE_EXTENSIONS.some((ext) => base.endsWith(ext))) return true;
  return false;
}

function isSensitiveGlobPattern(pattern) {
  const norm = toPosix(pattern).trim().replace(/^\.\/+/, '').toLowerCase();
  if (!norm) return false;
  const segments = norm.split('/').filter((s) => s && s !== '.');
  if (segments.some((s) => SENSITIVE_DIR_SEGMENTS.has(s))) return true;
  const base = segments[segments.length - 1] || '';
  if (!base) return false;
  if (base === '.env.example') return false;
  if (base === '.env' || base.startsWith('.env.') || base.startsWith('.env*') || base.startsWith('.env?')) return true;
  if (base === '.npmrc' || base === '*.npmrc' || base.startsWith('.npmrc')) return true;
  if (SENSITIVE_EXTENSIONS.some((ext) => base.endsWith(ext))) return true;
  if (/\*\.\{[^}]*(?:pem|key|p12|pfx|p8|jks|keystore|ppk|kdbx)[^}]*\}/.test(base)) return true;
  return false;
}

function isProtectedWriteTarget(relLower, extraDenyPaths) {
  if (!relLower) return null;
  for (const prefix of DEFAULT_PROTECTED_WRITE) {
    if (isUnderPrefix(relLower, prefix)) return { kind: 'protected', matched: prefix };
  }
  if (Array.isArray(extraDenyPaths)) {
    for (const pat of extraDenyPaths) {
      if (globMatch(relLower, pat)) return { kind: 'policy', matched: pat };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Policy / frontmatter / TASK generated-region helpers
// ---------------------------------------------------------------------------

function normalizePattern(rootAbs, pattern) {
  let p = toPosix(String(pattern ?? '').trim()).replace(/^\.\/+/, '');
  if (!p) return '';
  if (/^[A-Za-z]:\//.test(p) || p.startsWith('/')) {
    const resolved = resolveTarget(rootAbs, p);
    if (resolved && resolved.inside) p = resolved.rel;
  }
  return normalizeRel(p);
}

function normalizePatternList(rootAbs, list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const p = normalizePattern(rootAbs, item);
    if (!p) continue;
    const key = p.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(p);
    }
  }
  return out;
}

function loadPolicy(rootAbs) {
  const defaults = { enabled: true, extraDenyPaths: [], extraDenyShell: [], allowedExternalWriteRoots: [] };
  let parsed = null;
  try {
    const raw = fs.readFileSync(path.join(rootAbs, '.sdlc', 'guard-policy.json'), 'utf8');
    const obj = JSON.parse(stripBom(raw));
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) parsed = obj;
  } catch {
    parsed = null;
  }
  const merged = parsed ? { ...defaults, ...parsed } : defaults;
  const disabled = merged.disabled === true || merged.enabled === false;
  const extraDenyPaths = normalizePatternList(rootAbs, merged.extraDenyPaths);
  const extraDenyShell = [];
  if (Array.isArray(merged.extraDenyShell)) {
    for (const item of merged.extraDenyShell) {
      const pattern = typeof item === 'string' ? item : (item && typeof item.pattern === 'string' ? item.pattern : '');
      if (!pattern) continue;
      try {
        extraDenyShell.push({
          pattern,
          re: new RegExp(pattern, 'i'),
          reason: item && typeof item === 'object' && item.reason ? String(item.reason) : '',
        });
      } catch {
        // invalid user regex: ignore, keep built-in defaults active
      }
    }
  }
  const allowedExternalWriteRoots = [];
  if (Array.isArray(merged.allowedExternalWriteRoots)) {
    for (const item of merged.allowedExternalWriteRoots) {
      if (typeof item !== 'string') continue;
      const raw = item.trim();
      if (!raw || !path.isAbsolute(raw)) continue;
      allowedExternalWriteRoots.push(path.resolve(raw));
    }
  }
  return { enabled: !disabled, extraDenyPaths, extraDenyShell, allowedExternalWriteRoots };
}

function normAbsForCompare(absPath) {
  const resolved = path.resolve(absPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isInsideDirectory(absPath, dirAbs) {
  const rel = path.relative(normAbsForCompare(dirAbs), normAbsForCompare(absPath));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function isAllowedExternalWritePath(absPath, policy) {
  const roots = policy && Array.isArray(policy.allowedExternalWriteRoots) ? policy.allowedExternalWriteRoots : [];
  if (roots.length === 0) return false;
  return roots.some((root) => isInsideDirectory(absPath, root));
}

function parseFrontmatter(text) {
  const src = normalizeText(text);
  const m = src.match(/^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
  return m ? m[1] : null;
}

function unquoteYaml(value) {
  let s = String(value ?? '').trim();
  if (!s) return '';
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    const quote = s[0];
    s = s.slice(1, -1);
    if (quote === '"') s = s.replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    return s.trim();
  }
  const comment = s.search(/\s#/);
  if (comment >= 0) s = s.slice(0, comment).trim();
  return s.trim();
}

function parseFrontmatterScalar(fm, key) {
  if (!fm) return '';
  const m = fm.match(new RegExp('^' + key + ':[ \\t]*(.*)$', 'm'));
  return m ? unquoteYaml(m[1]) : '';
}

function parseFrontmatterList(fm, key) {
  if (!fm) return [];
  const lines = fm.split('\n');
  const re = new RegExp('^' + key + ':[ \\t]*(.*)$');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(re);
    if (!m) continue;
    const rest = m[1].trim();
    if (rest) {
      if (rest.startsWith('[')) {
        const inner = rest.replace(/^\[/, '').replace(/\].*$/, '');
        const items = [];
        let cur = '';
        let quote = '';
        for (const ch of inner) {
          if (quote) {
            if (ch === quote) quote = '';
            else cur += ch;
          } else if (ch === '"' || ch === "'") {
            quote = ch;
          } else if (ch === ',') {
            if (cur.trim()) items.push(unquoteYaml(cur));
            cur = '';
          } else {
            cur += ch;
          }
        }
        if (cur.trim()) items.push(unquoteYaml(cur));
        return items.filter(Boolean);
      }
      const value = unquoteYaml(rest);
      return value ? [value] : [];
    }
    const out = [];
    for (let j = i + 1; j < lines.length; j++) {
      const line = lines[j];
      if (/^\s*$/.test(line) || /^\s*#/.test(line)) continue;
      const lm = line.match(/^\s*-\s+(.*)$/);
      if (!lm) break;
      const item = unquoteYaml(lm[1]);
      if (item) out.push(item);
    }
    return out;
  }
  return [];
}

function hasTaskCode(text) {
  if (!text) return false;
  const fm = parseFrontmatter(text);
  if (fm) {
    const code = parseFrontmatterScalar(fm, 'code');
    if (/^TASK-/i.test(code)) return true;
  }
  // Patch text / raw fragments: accept lines prefixed by '+' or whitespace.
  return /(?:^|\n)[+ \t]*code:\s*["']?TASK-[A-Za-z0-9_-]+/i.test(normalizeText(text));
}

function isTaskMarkdown(rel, existingText, proposedText, active) {
  const relLower = String(rel || '').toLowerCase();
  if (!relLower.startsWith('docs/tasks/') || !relLower.endsWith('.md')) return false;
  if (active) {
    if (active.taskDocRel && active.taskDocRel.toLowerCase() === relLower) return true;
    if (active.task) {
      const code = parseFrontmatterScalar(parseFrontmatter(existingText) || '', 'code')
        || parseFrontmatterScalar(parseFrontmatter(proposedText) || '', 'code');
      if (code && code.toLowerCase() === active.task.toLowerCase()) return true;
    }
  }
  return hasTaskCode(existingText) || hasTaskCode(proposedText);
}

const GEN_BLOCK_RE = /<!--\s*SDLC:GENERATED:BEGIN\s*-->[\s\S]*?<!--\s*SDLC:GENERATED:END\s*-->/g;
const GEN_TOKEN_RE = /SDLC:GENERATED:(?:BEGIN|END)/;

function extractGeneratedBlocks(text) {
  const src = normalizeText(text);
  const blocks = [];
  GEN_BLOCK_RE.lastIndex = 0;
  let m;
  while ((m = GEN_BLOCK_RE.exec(src))) blocks.push(m[0]);
  const leftover = src.replace(GEN_BLOCK_RE, '');
  return { blocks, malformed: GEN_TOKEN_RE.test(leftover) };
}

function generatedInner(block) {
  const openEnd = block.indexOf('-->');
  const closeStart = block.lastIndexOf('<!--');
  if (openEnd < 0 || closeStart <= openEnd) return '';
  return block.slice(openEnd + 3, closeStart);
}

function isPlaceholderGeneratedBlock(block) {
  const inner = normalizeText(generatedInner(block)).trim();
  if (!inner) return true;
  return /^(?:ctx:\s*(?:无|待填|待生成|待刷新|待补|todo|tbd|placeholder)?)$/i.test(inner);
}

function checkGeneratedRegion({ exists, existingText, proposedText }) {
  const existing = extractGeneratedBlocks(existingText || '');
  const proposed = extractGeneratedBlocks(proposedText || '');
  if (!exists) {
    if (proposed.malformed) return 'TASK 生成区标记不完整（缺少 SDLC:GENERATED:END 或 BEGIN）';
    if (proposed.blocks.some((b) => !isPlaceholderGeneratedBlock(b))) {
      return '新 TASK 文档的生成区只能保留模板占位（如 `ctx: 无`），不能手工写入生成内容';
    }
    return null;
  }
  if (proposed.malformed) return 'TASK 生成区标记不完整（缺少 SDLC:GENERATED:END 或 BEGIN）';
  if (existing.malformed) return '现有 TASK 生成区标记不完整；请先运行 docpack refresh 修复';
  if (existing.blocks.length !== proposed.blocks.length) return 'TASK 生成区标记数量发生变化';
  for (let i = 0; i < existing.blocks.length; i++) {
    if (existing.blocks[i] !== proposed.blocks[i]) return '修改命中 TASK 生成区内容';
  }
  return null;
}

function generatedLineRanges(text) {
  const lines = normalizeText(text).split('\n');
  const ranges = [];
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/<!--\s*SDLC:GENERATED:BEGIN\s*-->/.test(lines[i])) start = i + 1;
    else if (/<!--\s*SDLC:GENERATED:END\s*-->/.test(lines[i]) && start > 0) {
      ranges.push({ start, end: i + 1 });
      start = -1;
    }
  }
  return ranges;
}

function checkPatchGenerated({ existingText, patchText, exists, patchKind }) {
  const src = normalizeText(patchText || '');
  if (!src) return null;
  const lines = src.split('\n');
  // New file: collect added lines and reuse the placeholder rule.
  if (!exists) {
    const added = lines
      .filter((l) => l.startsWith('+') && !l.startsWith('+++'))
      .map((l) => l.slice(1))
      .join('\n');
    if (!GEN_TOKEN_RE.test(added) && !GEN_TOKEN_RE.test(src)) return null;
    return checkGeneratedRegion({ exists: false, existingText: '', proposedText: added || src });
  }
  const existing = extractGeneratedBlocks(existingText || '');
  if (existing.malformed) return '现有 TASK 生成区标记不完整；请先运行 docpack refresh 修复';
  if (patchKind === 'delete' && existing.blocks.length > 0) return '禁止通过 patch 删除含生成区的 TASK 文档';
  if (/SDLC:GENERATED:(?:BEGIN|END)/.test(src)) {
    // Marker lines may legitimately appear as context; only flag added/removed marker lines.
    for (const l of lines) {
      if ((l.startsWith('+') && !l.startsWith('+++')) || (l.startsWith('-') && !l.startsWith('---'))) {
        if (GEN_TOKEN_RE.test(l)) return '补丁试图新增/删除 TASK 生成区标记';
      }
    }
  }
  if (existing.blocks.length === 0) return null;

  const ranges = generatedLineRanges(existingText);
  const hits = (oldLine, isInsertion) => ranges.some((r) => {
    if (isInsertion) return oldLine > r.start && oldLine <= r.end;
    return oldLine >= r.start && oldLine <= r.end;
  });

  let appliedHunk = false;
  let oldLine = 0;
  let inHunk = false;
  const changedLines = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const hm = line.match(/^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/);
    if (hm) {
      oldLine = Number(hm[1]);
      inHunk = true;
      appliedHunk = true;
      continue;
    }
    if (/^(?:diff --git |\*\*\* (?:Begin|End|Add|Update|Delete|Move)\b)/.test(line)) {
      inHunk = false;
      continue;
    }
    if (!inHunk) continue;
    if (line.startsWith('--- ') && i + 1 < lines.length && lines[i + 1].startsWith('+++ ')) {
      inHunk = false;
      continue;
    }
    if (line.startsWith('@@')) continue;
    if (line.startsWith('+')) {
      if (!line.startsWith('+++')) {
        if (hits(oldLine, true)) return '补丁在 TASK 生成区内部插入/修改内容';
        changedLines.push(line.slice(1));
      }
      continue;
    }
    if (line.startsWith('-')) {
      if (!line.startsWith('---')) {
        if (hits(oldLine, false)) return '补丁删除/修改了 TASK 生成区内容';
        changedLines.push(line.slice(1));
        oldLine++;
      }
      continue;
    }
    if (line.startsWith('\\')) continue;
    // context line (including empty line in some diffs)
    oldLine++;
  }
  if (!appliedHunk) {
    const genLines = new Set();
    for (const b of existing.blocks) {
      for (const l of generatedInner(b).split('\n')) {
        const t = l.trim();
        if (t) genLines.add(t);
      }
    }
    for (const line of lines) {
      if ((line.startsWith('+') && !line.startsWith('+++')) || (line.startsWith('-') && !line.startsWith('---'))) {
        const content = line.slice(1).trim();
        if (content && genLines.has(content)) return '补丁内容命中 TASK 生成区';
      }
    }
    if (changedLines.length === 0 && /SDLC:GENERATED:/.test(src)) return '补丁引用了 TASK 生成区';
  }
  return null;
}

// ---------------------------------------------------------------------------
// Active task / plan
// ---------------------------------------------------------------------------

function findTaskDocByCode(rootAbs, code) {
  const target = String(code || '').toLowerCase();
  const tasksDir = path.join(rootAbs, 'docs', 'tasks');
  const stack = [tasksDir];
  const files = [];
  while (stack.length > 0) {
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
    for (const entry of entries) {
      if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.archive') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) files.push(full);
    }
  }
  files.sort();
  for (const abs of files) {
    let raw;
    try {
      raw = fs.readFileSync(abs, 'utf8');
    } catch {
      continue;
    }
    const fm = parseFrontmatter(raw);
    if (!fm) continue;
    const c = parseFrontmatterScalar(fm, 'code');
    if (c && c.toLowerCase() === target) {
      return normalizeRel(toPosix(path.relative(rootAbs, abs)));
    }
  }
  return '';
}

function loadActiveContext(rootAbs) {
  const activeAbs = path.join(rootAbs, '.sdlc', 'active-task.json');
  let raw;
  try {
    raw = fs.readFileSync(activeAbs, 'utf8');
  } catch {
    return null;
  }
  let obj;
  try {
    obj = JSON.parse(stripBom(raw));
  } catch {
    return null;
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const task = typeof obj.task === 'string' ? obj.task.trim() : '';
  if (!task) return null;
  const planField = pickFirstString(obj, ['plan', 'planPath', 'plan_path']) || '';
  const planRel = planField || `.sdlc/plans/${task}.json`;
  const planTarget = resolveTarget(rootAbs, planRel);
  let plan = null;
  if (planTarget) {
    try {
      const parsed = JSON.parse(stripBom(fs.readFileSync(planTarget.abs, 'utf8')));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) plan = parsed;
    } catch {
      plan = null;
    }
  }
  const files = normalizePatternList(rootAbs, plan && plan.files);
  const newTestFiles = normalizePatternList(rootAbs, plan && (plan.new_test_files ?? plan.newTestFiles));
  const mode = String(plan && plan.mode ? plan.mode : 'feature').trim().toLowerCase();

  let taskDocRel = '';
  const directDoc = [
    obj.taskDoc, obj.taskPath, obj.task_doc, obj.doc, obj.path,
    plan && plan.task_doc, plan && plan.taskDoc,
  ].find((v) => typeof v === 'string' && v.trim());
  if (directDoc) {
    const t = resolveTarget(rootAbs, directDoc);
    if (t && t.inside) taskDocRel = t.rel;
  }
  if (!taskDocRel) taskDocRel = findTaskDocByCode(rootAbs, task);

  let writeScope = [];
  let docScope = [];
  if (taskDocRel) {
    try {
      const docRaw = fs.readFileSync(path.join(rootAbs, taskDocRel), 'utf8');
      const fm = parseFrontmatter(docRaw);
      if (fm) {
        writeScope = normalizePatternList(rootAbs, parseFrontmatterList(fm, 'write_scope'));
        docScope = normalizePatternList(rootAbs, parseFrontmatterList(fm, 'doc_scope'));
      }
    } catch {
      // ignore unreadable TASK doc; plan files still apply
    }
  }
  return {
    task,
    planPath: planTarget && planTarget.inside ? planTarget.rel : planRel,
    hasPlan: Boolean(plan),
    mode,
    files,
    newTestFiles,
    taskDocRel,
    writeScope,
    docScope,
  };
}

// ---------------------------------------------------------------------------
// Decision helpers
// ---------------------------------------------------------------------------

function deny(rule, reason, fix) {
  return { allowed: false, rule, reason: `[${rule}] ${reason} 修复方法：${fix}` };
}

function guardError(result) {
  const error = new Error(result.reason);
  error.code = 'SDLC_GUARD_DENIED';
  error.rule = result.rule;
  return error;
}

function normalizeToolName(tool) {
  const t = String(tool ?? '').trim().toLowerCase();
  if (!t) return '';
  if (['read', 'read_file', 'readfile', 'view_file'].includes(t)) return 'read';
  if (['write', 'write_file', 'writefile', 'create_file', 'createfile', 'save_file'].includes(t)) return 'write';
  if (['edit', 'edit_file', 'editfile', 'multiedit', 'multi_edit', 'replace_file', 'str_replace'].includes(t)) return 'edit';
  if (['patch', 'apply_patch', 'applypatch'].includes(t)) return 'patch';
  if (['glob', 'find_files', 'list_files', 'listfiles'].includes(t)) return 'glob';
  if (['grep', 'search_files', 'ripgrep'].includes(t)) return 'grep';
  if (['shell', 'bash', 'powershell', 'sh', 'zsh', 'execute_shell', 'run_command'].includes(t)) return 'shell';
  return t;
}

function isTestFile(relLower) {
  const segments = relLower.split('/');
  if (segments.some((s) => s === 'test' || s === 'tests' || s === '__tests__')) return true;
  const base = segments[segments.length - 1] || '';
  return /\.(?:test|spec)\.[^/]+$/i.test(base);
}

// ---------------------------------------------------------------------------
// Read / write tool evaluation
// ---------------------------------------------------------------------------

function evaluateReadLike(tool, input, rootAbs) {
  const rawPath = getInputPath(input);
  if (rawPath) {
    const target = resolveTarget(rootAbs, rawPath);
    if (target) {
      const checkPath = target.inside ? target.rel : toPosix(target.abs);
      if (isSensitivePath(checkPath)) {
        return deny('GUARD-SENSITIVE-PATH', `${tool} 命中敏感文件/目录：${displayPath(target)}`, FIX_SENSITIVE);
      }
    }
  }
  if (tool === 'glob') {
    const pattern = pickFirstString(input, ['pattern', 'glob', 'query']);
    if (pattern && isSensitiveGlobPattern(pattern)) {
      return deny('GUARD-SENSITIVE-PATH', `glob 模式命中敏感文件/目录：${pattern}`, FIX_SENSITIVE);
    }
  }
  return { allowed: true, tool };
}

function collectEdits(input) {
  const edits = [];
  if (Array.isArray(input.edits)) {
    for (const item of input.edits) {
      if (!item || typeof item !== 'object') continue;
      const oldStr = pickFirstString(item, ['oldString', 'old_string', 'oldText', 'old_text', 'old']);
      const newStr = pickFirstString(item, ['newString', 'new_string', 'newText', 'new_text', 'new']);
      edits.push({ old: oldStr ?? '', new: newStr ?? '' });
    }
    return edits;
  }
  const oldStr = pickFirstString(input, ['oldString', 'old_string', 'oldText', 'old_text', 'old']);
  const newStr = pickFirstString(input, ['newString', 'new_string', 'newText', 'new_text', 'new']);
  if (oldStr !== undefined || newStr !== undefined) edits.push({ old: oldStr ?? '', new: newStr ?? '' });
  return edits;
}

function applyEdits(base, edits, replaceAll) {
  let out = base;
  for (const edit of edits) {
    const oldStr = edit.old;
    const newStr = edit.new;
    if (typeof oldStr !== 'string' || oldStr === '') continue;
    if (replaceAll) {
      out = out.split(oldStr).join(newStr);
    } else {
      const idx = out.indexOf(oldStr);
      if (idx >= 0) out = out.slice(0, idx) + newStr + out.slice(idx + oldStr.length);
    }
  }
  return out;
}

function stripDiffPrefix(p) {
  let s = String(p || '').trim().replace(/^["']|["']$/g, '');
  if (s.startsWith('a/') || s.startsWith('b/')) s = s.slice(2);
  return s;
}

function parsePatchTargets(patchText) {
  const src = normalizeText(patchText || '');
  const out = [];
  const seen = new Set();
  const add = (rawPath, kind) => {
    let p = String(rawPath || '').trim().replace(/^["']|["']$/g, '');
    if (!p || p === '/dev/null') return;
    const key = p.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ path: p, kind });
  };
  const lines = src.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m;
    if ((m = line.match(/^\*\*\* (Add|Update|Delete) File:\s*(.+?)\s*$/))) {
      const kind = m[1].toLowerCase();
      add(m[2], kind === 'add' ? 'add' : kind === 'delete' ? 'delete' : 'update');
      continue;
    }
    if ((m = line.match(/^\*\*\* Move to:\s*(.+?)\s*$/))) {
      add(m[1], 'update');
      continue;
    }
    if ((m = line.match(/^diff --git\s+(?:a\/)?(.+?)\s+(?:b\/)?(.+?)\s*$/))) {
      add(stripDiffPrefix(m[2]), 'update');
      continue;
    }
    if ((m = line.match(/^---\s+(.+?)\s*$/))) {
      const oldRaw = m[1].split('\t')[0].trim().replace(/^["']|["']$/g, '');
      let j = i + 1;
      while (j < lines.length && !lines[j].startsWith('+++')) j++;
      if (j < lines.length) {
        const newRaw = lines[j].replace(/^\+\+\+\s+/, '').split('\t')[0].trim().replace(/^["']|["']$/g, '');
        if (newRaw !== '/dev/null') add(stripDiffPrefix(newRaw), 'update');
        else if (oldRaw !== '/dev/null') add(stripDiffPrefix(oldRaw), 'delete');
        i = j;
      }
    }
  }
  return out;
}

function checkWriteTarget(opts) {
  const { tool, rawPath, rootAbs, policy, active } = opts;
  const target = resolveTarget(rootAbs, rawPath);
  if (!target) return { allowed: true, tool };

  // 1) Sensitive paths: never read or write.
  if (isSensitivePath(target.inside ? target.rel : toPosix(target.abs))) {
    return deny('GUARD-SENSITIVE-PATH', `${tool} 命中敏感文件/目录：${displayPath(target)}`, FIX_SENSITIVE);
  }

  // 2) Writes outside the project root are refused unless explicitly allowlisted by policy.
  if (!target.inside) {
    if (isAllowedExternalWritePath(target.abs, policy)) return { allowed: true, tool };
    return deny(
      'GUARD-EXTERNAL-WRITE',
      `${tool} 目标位于项目根目录之外：${toPosix(target.abs)}`,
      FIX_EXTERNAL,
    );
  }

  const rel = target.rel;
  const relLower = rel.toLowerCase();

  // 3) Global protected write paths + policy extraDenyPaths.
  const protectedHit = isProtectedWriteTarget(relLower, policy.extraDenyPaths);
  if (protectedHit) {
    if (protectedHit.kind === 'policy') {
      return deny(
        'GUARD-POLICY-PATH',
        `写入目标命中 .sdlc/guard-policy.json extraDenyPaths：${rel}（规则 ${protectedHit.matched}）`,
        `不要修改该路径；如为误拦，请由项目负责人调整 .sdlc/guard-policy.json 的 extraDenyPaths。`,
      );
    }
    return deny('GUARD-PROTECTED-PATH', `受保护路径禁止通过 ${tool} 修改：${rel}`, FIX_PROTECTED);
  }

  const existing = opts.existingText !== undefined
    ? { exists: opts.existsOverride === true, text: opts.existingText || '' }
    : readExisting(target.abs);
  const proposedText = opts.proposedText;
  const patchText = opts.patchText;

  // 4) TASK §3 generated region protection.
  if (tool === 'patch') {
    const isTask = isTaskMarkdown(rel, existing.text, patchText, active);
    if (isTask) {
      const genFailure = checkPatchGenerated({
        existingText: existing.text,
        patchText: patchText || '',
        exists: existing.exists,
        patchKind: opts.patchKind,
      });
      if (genFailure) return deny('GUARD-TASK-GENERATED', `TASK 生成区保护：${rel}：${genFailure}`, FIX_DOCPACK);
    }
  } else if (typeof proposedText === 'string') {
    const isTask = isTaskMarkdown(rel, existing.text, proposedText, active);
    if (isTask) {
      const genFailure = checkGeneratedRegion({
        exists: existing.exists,
        existingText: existing.text,
        proposedText,
      });
      if (genFailure) return deny('GUARD-TASK-GENERATED', `TASK 生成区保护：${rel}：${genFailure}`, FIX_DOCPACK);
    }
  }

  // 5) Active task dynamic rules (scope + bugfix test protection).
  if (active) {
    if (relLower === '.sdlc/active-task.json') {
      return deny(
        'GUARD-ACTIVE-TASK',
        '活动任务运行期间禁止改写 .sdlc/active-task.json（防止绕过写域校验）',
        '任务完成/失败后由入口技能清理该文件；切换任务请先在会话外清理旧的 active-task 再由入口技能写入新任务。',
      );
    }
    if (active.mode === 'bugfix' && isTestFile(relLower)) {
      if (existing.exists) {
        return deny(
          'GUARD-BUGFIX-TEST',
          `bugfix 模式禁止修改/删除已存在的测试文件：${rel}`,
          `仅允许在计划 new_test_files 中登记且当前不存在的新测试文件；既有测试不可改，如确需调整请改为 feature 计划并经人类确认。`,
        );
      }
      if (!matchesAnyPattern(rel, active.newTestFiles)) {
        return deny(
          'GUARD-BUGFIX-TEST',
          `bugfix 模式只允许创建计划 new_test_files 中登记的新测试文件：${rel} 未登记`,
          `先在 .sdlc/plans/${active.task}.json 的 new_test_files 登记该路径并确认后再创建。`,
        );
      }
    }
    const inScope = matchesAnyPattern(rel, active.files)
      || matchesAnyPattern(rel, active.newTestFiles)
      || matchesAnyPattern(rel, active.writeScope)
      || matchesAnyPattern(rel, active.docScope)
      || ALLOWED_SDLC_DIRS.some((dir) => isUnderPrefix(relLower, dir));
    if (!inScope) {
      return deny(
        'GUARD-TASK-SCOPE',
        `写入目标越出当前活动任务 ${active.task} 的允许范围：${rel}`,
        `将改动限制在 .sdlc/plans/${active.task}.json 的 files、TASK frontmatter write_scope/doc_scope 或 .sdlc/plans|grilling（工具生成目录）内；确需扩大范围时先更新计划/TASK 并经人类确认；非实现阶段请清理 .sdlc/active-task.json。`,
      );
    }
  }

  return { allowed: true, tool };
}

function evaluateWriteTool(tool, input, rootAbs, policy, active) {
  if (tool === 'write') {
    const rawPath = getInputPath(input);
    if (!rawPath) return { allowed: true, tool };
    const content = pickFirstString(input, ['content', 'text', 'contents']);
    const proposedText = typeof content === 'string' ? content : JSON.stringify(content ?? '');
    return checkWriteTarget({ tool, rawPath, rootAbs, policy, active, proposedText });
  }

  if (tool === 'edit') {
    const rawPath = getInputPath(input);
    if (!rawPath) return { allowed: true, tool };
    const target = resolveTarget(rootAbs, rawPath);
    const existing = target ? readExisting(target.abs) : { exists: false, text: '' };
    const edits = collectEdits(input);
    const replaceAll = input.replaceAll === true || input.replace_all === true;
    const proposedText = existing.exists
      ? applyEdits(existing.text, edits, replaceAll)
      : edits.map((e) => e.new ?? '').join('\n');
    return checkWriteTarget({
      tool, rawPath, rootAbs, policy, active, proposedText,
      existingText: existing.text, existsOverride: existing.exists,
    });
  }

  if (tool === 'patch') {
    const patchText = pickFirstString(input, ['patchText', 'patch', 'diff']) ?? '';
    const targets = parsePatchTargets(patchText);
    if (targets.length === 0) {
      const rawPath = getInputPath(input);
      if (!rawPath) return { allowed: true, tool };
      return checkWriteTarget({ tool, rawPath, rootAbs, policy, active, patchText });
    }
    for (const t of targets) {
      const result = checkWriteTarget({
        tool, rawPath: t.path, rootAbs, policy, active, patchText, patchKind: t.kind,
      });
      if (!result.allowed) return result;
    }
    return { allowed: true, tool };
  }

  return { allowed: true, tool };
}

// ---------------------------------------------------------------------------
// Shell command evaluation
// ---------------------------------------------------------------------------

function tokenizeCommand(segment) {
  const tokens = [];
  let cur = '';
  let quote = '';
  const push = () => {
    if (cur.length > 0) tokens.push(cur);
    cur = '';
  };
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (quote) {
      if (ch === quote) {
        quote = '';
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch) || ';|&<>()'.includes(ch)) {
      push();
      continue;
    }
    cur += ch;
  }
  push();
  return tokens;
}

function baseCommand(token) {
  const normalized = toPosix(String(token || '')).toLowerCase();
  const parts = normalized.split('/');
  let base = parts[parts.length - 1] || normalized;
  base = base.replace(/\.(?:exe|cmd|bat|ps1)$/i, '');
  return base;
}

function analyzeCommandTokens(tokens) {
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i];
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(token)) {
      i++;
      continue;
    }
    const base = baseCommand(token);
    if (['sudo', 'env', 'command', 'exec', 'nohup', 'time'].includes(base)) {
      i++;
      while (i < tokens.length && tokens[i].startsWith('-')) i++;
      continue;
    }
    return { cmd: base, cmdIndex: i, args: tokens.slice(i + 1), tokensAfter: tokens.slice(i + 1) };
  }
  return { cmd: '', cmdIndex: -1, args: [], tokensAfter: [] };
}

function detectGitDanger(args) {
  let i = 0;
  const optsWithValue = new Set(['-c', '-C', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env', '--exec-path']);
  while (i < args.length) {
    const t = args[i];
    if (t === '--') {
      i++;
      break;
    }
    if (optsWithValue.has(t)) {
      i += 2;
      continue;
    }
    if (t.startsWith('-')) {
      i++;
      continue;
    }
    break;
  }
  const sub = String(args[i] || '').toLowerCase();
  const rest = args.slice(i + 1);
  if (sub === 'push') {
    for (const token of rest) {
      const l = token.toLowerCase();
      if (l === '--force' || l === '--force-with-lease' || l === '--force-if-includes'
        || l.startsWith('--force-with-lease=') || l.startsWith('--force-if-includes=')
        || /^-[a-zA-Z]*f[a-zA-Z]*$/.test(token)) {
        return 'git push --force/-f 属于高风险强制推送，会改写共享历史';
      }
    }
  }
  if (sub === 'reset' && rest.some((t) => t.toLowerCase() === '--hard')) {
    return 'git reset --hard 会丢弃未提交的工作区改动';
  }
  if (sub === 'clean' && rest.some((t) => t.toLowerCase() === '--force' || /^-[a-zA-Z]*f[a-zA-Z]*$/.test(t))) {
    return 'git clean -f/-fdx 会不可恢复地删除未跟踪文件';
  }
  return null;
}

function isRootTargetToken(token) {
  const t = toPosix(String(token || '')).trim().toLowerCase();
  return /^\/\*?$/.test(t) || /^[a-z]:\/\*?$/.test(t) || t === '~' || t === '~/';
}

function detectDangerousTokens(info, allTokens) {
  const cmd = info.cmd;
  const args = info.args;
  if (cmd === 'git') {
    const msg = detectGitDanger(args);
    if (msg) return { rule: 'GUARD-SHELL-DANGER', reason: msg };
  }
  if (cmd === 'rm') {
    let recursive = false;
    let force = false;
    const targets = [];
    let endOpts = false;
    for (const token of args) {
      if (!endOpts && token === '--') {
        endOpts = true;
        continue;
      }
      if (!endOpts && token.startsWith('--')) {
        if (token === '--recursive') recursive = true;
        if (token === '--force') force = true;
        continue;
      }
      if (!endOpts && token.startsWith('-') && token.length > 1) {
        const flags = token.slice(1).toLowerCase();
        if (flags.includes('r')) recursive = true;
        if (flags.includes('f')) force = true;
        continue;
      }
      targets.push(token);
    }
    if (recursive && force && targets.some(isRootTargetToken)) {
      return { rule: 'GUARD-SHELL-DANGER', reason: 'rm -rf /（或根目录通配）会破坏系统/项目环境' };
    }
  }
  if (cmd === 'remove-item') {
    const lower = args.map((t) => t.toLowerCase());
    const recursive = lower.includes('-recurse');
    const force = lower.includes('-force');
    const targets = args.filter((t) => !t.startsWith('-'));
    if (recursive && force && targets.some(isRootTargetToken)) {
      return { rule: 'GUARD-SHELL-DANGER', reason: 'Remove-Item -Recurse -Force 指向磁盘/根目录会破坏环境' };
    }
  }
  if (cmd === 'drop') {
    const second = String(args[0] || '').toLowerCase();
    if (['database', 'schema', 'table'].includes(second)) {
      return { rule: 'GUARD-SHELL-DANGER', reason: `DROP ${second.toUpperCase()} 属于破坏性数据库操作` };
    }
  }
  const sqlClients = new Set(['psql', 'mysql', 'mariadb', 'sqlite3', 'sqlcmd', 'mysqlsh']);
  if (sqlClients.has(cmd)) {
    const joined = args.join(' ');
    if (/\bdrop\s+(?:database|schema|table)\b/i.test(joined)) {
      return { rule: 'GUARD-SHELL-DANGER', reason: '命令包含 DROP DATABASE/TABLE 破坏性数据库操作' };
    }
  }
  if (cmd === 'truncate') {
    const joined = args.join(' ');
    if (/(?:^|\s)-s\s*0(?:\s|$)/.test(joined) || /--size(?:=|\s+)0(?:\s|$)/.test(joined)) {
      return { rule: 'GUARD-SHELL-DANGER', reason: 'truncate -s 0 会破坏目标文件内容' };
    }
  }
  // PowerShell/cmd destructive root redirection patterns handled by rm/remove-item/redirection heuristics.
  void allTokens;
  return null;
}

function shellInvocationInner(cmd, args) {
  if (!['bash', 'sh', 'zsh', 'pwsh', 'powershell', 'cmd'].includes(cmd)) return null;
  for (let i = 0; i < args.length; i++) {
    const l = args[i].toLowerCase();
    if (l === '-c' || l === '-lc' || l === '-command' || l === '-cmd' || l === '/c') {
      const inner = args.slice(i + 1).join(' ').trim();
      return inner || null;
    }
  }
  return null;
}

function shellTokenCandidates(token) {
  const out = [];
  const t = String(token || '').trim();
  if (!t) return out;
  out.push(t);
  if (t.includes('=')) out.push(t.slice(t.indexOf('=') + 1));
  return out;
}

function isSensitiveShellToken(token) {
  let t = String(token || '').trim();
  if (!t) return false;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) return false;
  if (t.startsWith('-')) {
    const eq = t.indexOf('=');
    if (eq > 0) t = t.slice(eq + 1);
    else return false;
  } else if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t)) {
    t = t.slice(t.indexOf('=') + 1);
  }
  t = t.replace(/^["']|["']$/g, '').trim();
  if (!t) return false;
  const norm = toPosix(t).replace(/^\.\/+/, '');
  const lower = norm.toLowerCase();
  const segments = lower.split('/').filter((s) => s && s !== '.' && s !== '..');
  if (segments.length === 0) return false;
  const hasSeparator = /[\\/]/.test(norm);
  if (hasSeparator && segments.some((s) => SENSITIVE_DIR_SEGMENTS.has(s))) return true;
  const base = segments[segments.length - 1] || '';
  if (base === '.env.example') return false;
  if (base === '.env' || base === '.envrc' || base.startsWith('.env.')) return true;
  if (SENSITIVE_BASENAMES.has(base)) return true;
  if (SENSITIVE_EXTENSIONS.some((ext) => base.endsWith(ext))) return true;
  return false;
}

function resolveShellPath(rootAbs, cwd, token) {
  const clean = toPosix(String(token || '').trim().replace(/^["']|["']$/g, ''));
  if (!clean) return null;
  const cwdAbs = cwd ? path.resolve(rootAbs, toPosix(String(cwd))) : rootAbs;
  const abs = path.resolve(cwdAbs, clean);
  const relRaw = toPosix(path.relative(rootAbs, abs));
  const inside = relRaw !== '' && relRaw !== '..' && !relRaw.startsWith('../') && !path.isAbsolute(relRaw);
  return {
    raw: clean,
    abs,
    inside,
    rel: inside ? normalizeRel(relRaw) : null,
    matchPath: inside ? normalizeRel(relRaw).toLowerCase() : toPosix(abs).toLowerCase(),
  };
}

function isEvidenceDirRel(relLower) {
  return relLower === '.sdlc/evidence' || relLower.startsWith('.sdlc/evidence/');
}

function isDirectoryCreateCommand(cmd, args) {
  if (cmd === 'mkdir' || cmd === 'md') return true;
  if (cmd !== 'new-item') return false;
  for (let i = 0; i < args.length; i++) {
    const token = String(args[i] || '').toLowerCase();
    if (token === '-itemtype' || token === '-type') {
      const value = String(args[i + 1] || '').toLowerCase();
      if (value === 'directory' || value === 'dir') return true;
    }
    if (['-itemtype:directory', '-type:directory', '-itemtype:dir', '-type:dir'].includes(token)) return true;
  }
  return false;
}

function classifyShellWriteToken(rootAbs, cwd, token, policy, options = {}) {
  let rawToken = String(token || '').trim();
  if (!rawToken) return null;
  if (rawToken.startsWith('-')) {
    const eq = rawToken.indexOf('=');
    if (eq > 0) rawToken = rawToken.slice(eq + 1);
    else return null;
  }
  if (rawToken === '-' || rawToken === '/dev/null' || rawToken.toLowerCase() === 'nul') return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(rawToken)) return null;
  const target = resolveShellPath(rootAbs, cwd, rawToken);
  if (!target) return null;
  if (!target.inside) {
    if (isAllowedExternalWritePath(target.abs, policy)) return null;
    return deny(
      'GUARD-SHELL-EXTERNAL-WRITE',
      `shell 写入目标位于项目根目录之外：${toPosix(target.abs)}`,
      FIX_EXTERNAL,
    );
  }
  const relLower = target.rel.toLowerCase();
  const protectedHit = isProtectedWriteTarget(relLower, policy.extraDenyPaths);
  if (protectedHit) {
    // Only directory creation targeting .sdlc/evidence (or subdirectories) is allowed;
    // file writes, deletions and other protected paths remain blocked.
    if (options.directoryCreate === true && protectedHit.kind === 'protected' && isEvidenceDirRel(relLower)) return null;
    if (protectedHit.kind === 'policy') {
      return deny(
        'GUARD-SHELL-PROTECTED',
        `shell 写入目标命中 guard-policy extraDenyPaths：${target.rel}（规则 ${protectedHit.matched}）`,
        '改用允许的路径；如为误拦，请由项目负责人调整 .sdlc/guard-policy.json。',
      );
    }
    return deny('GUARD-SHELL-PROTECTED', `shell 命令试图写入受保护路径：${target.rel}`, FIX_PROTECTED);
  }
  if (relLower.startsWith('docs/tasks/') && relLower.endsWith('.md') && fs.existsSync(target.abs)) {
    const existing = readExisting(target.abs);
    if (existing.exists && hasTaskCode(existing.text) && extractGeneratedBlocks(existing.text).blocks.length > 0) {
      return deny(
        'GUARD-TASK-GENERATED',
        `shell 写入目标为 TASK 文档：${target.rel}；禁止通过 shell 重定向/拷贝改写 TASK §3 生成区`,
        FIX_DOCPACK,
      );
    }
  }
  return null;
}

function extractCallArgs(text, openParenIndex) {
  const args = [];
  let cur = '';
  let depthParen = 0;
  let depthBracket = 0;
  let depthBrace = 0;
  let quote = '';
  for (let i = openParenIndex + 1; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      cur += ch;
      if (ch === '\\' && i + 1 < text.length) {
        cur += text[++i];
        continue;
      }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '(') depthParen++;
    else if (ch === ')') {
      if (depthParen === 0 && depthBracket === 0 && depthBrace === 0) {
        args.push(cur.trim());
        return args;
      }
      depthParen--;
    } else if (ch === '[') depthBracket++;
    else if (ch === ']') depthBracket--;
    else if (ch === '{') depthBrace++;
    else if (ch === '}') depthBrace--;
    else if (ch === ',' && depthParen === 0 && depthBracket === 0 && depthBrace === 0) {
      args.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  return null;
}

function decodeQuotedLiteral(expr) {
  const s = String(expr || '').trim();
  if (s.length < 2) return null;
  const quote = s[0];
  if (!['\'', '"', '`'].includes(quote) || s[s.length - 1] !== quote) return null;
  const inner = s.slice(1, -1);
  if (quote === '`' && inner.includes('${')) return null;
  let out = '';
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === '\\' && i + 1 < inner.length) {
      const next = inner[++i];
      if (next === 'n') out += '\n';
      else if (next === 'r') out += '\r';
      else if (next === 't') out += '\t';
      else out += next;
    } else {
      out += ch;
    }
  }
  return out;
}

function splitTopLevelPlus(expr) {
  const parts = [];
  let cur = '';
  let quote = '';
  let depth = 0;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (quote) {
      cur += ch;
      if (ch === '\\' && i + 1 < expr.length) {
        cur += expr[++i];
        continue;
      }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    else if (ch === '+' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  parts.push(cur.trim());
  return parts.filter((part) => part.length > 0);
}

function collectConstStrings(raw) {
  const map = new Map();
  const re = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*([^;\n]+)/g;
  let m;
  while ((m = re.exec(raw))) {
    if (!map.has(m[1])) map.set(m[1], m[2].trim());
  }
  return map;
}

function resolveStringExpression(exprRaw, constMap, seen = new Set(), depth = 0) {
  if (depth > 6) return { full: null, fragments: [] };
  let expr = String(exprRaw || '').trim();
  while (expr.startsWith('(') && expr.endsWith(')')) {
    let depthParen = 0;
    let quote = '';
    let wrapsWhole = true;
    for (let i = 0; i < expr.length; i++) {
      const ch = expr[i];
      if (quote) {
        if (ch === '\\') i++;
        else if (ch === quote) quote = '';
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        quote = ch;
      } else if (ch === '(') {
        depthParen++;
      } else if (ch === ')') {
        depthParen--;
        if (depthParen === 0 && i < expr.length - 1) {
          wrapsWhole = false;
          break;
        }
      }
    }
    if (!wrapsWhole) break;
    expr = expr.slice(1, -1).trim();
  }
  if (!expr) return { full: null, fragments: [] };

  if (/^[A-Za-z_$][\w$]*$/.test(expr)) {
    if (constMap.has(expr) && !seen.has(expr)) {
      const nextSeen = new Set(seen);
      nextSeen.add(expr);
      return resolveStringExpression(constMap.get(expr), constMap, nextSeen, depth + 1);
    }
    return { full: null, fragments: [] };
  }

  if (expr.startsWith('`') && expr.endsWith('`')) {
    const inner = expr.slice(1, -1);
    if (!inner.includes('${')) {
      const literal = decodeQuotedLiteral(expr);
      return literal !== null ? { full: literal, fragments: [] } : { full: null, fragments: [] };
    }
    let complete = true;
    let assembled = '';
    const fragments = [];
    let last = 0;
    const re = /\$\{([^{}]*)\}/g;
    let m;
    while ((m = re.exec(inner))) {
      assembled += inner.slice(last, m.index);
      const sub = resolveStringExpression(m[1], constMap, seen, depth + 1);
      if (sub.full !== null) assembled += sub.full;
      else {
        complete = false;
        fragments.push(...sub.fragments);
      }
      last = m.index + m[0].length;
    }
    assembled += inner.slice(last);
    if (complete) return { full: assembled, fragments: [] };
    return { full: null, fragments: [assembled, ...fragments].filter(Boolean) };
  }

  const literal = decodeQuotedLiteral(expr);
  if (literal !== null) return { full: literal, fragments: [] };

  const pathCall = expr.match(/^(?:path\s*\.\s*(?:posix\s*\.\s*)?)(?:join|resolve)\s*\(/);
  if (pathCall) {
    const openIdx = expr.indexOf('(');
    const args = extractCallArgs(expr, openIdx);
    if (args && args.length > 0) {
      const resolved = args.map((arg) => resolveStringExpression(arg, constMap, seen, depth + 1));
      if (resolved.every((r) => r.full !== null)) {
        return { full: resolved.map((r) => r.full).join('/'), fragments: [] };
      }
      return { full: null, fragments: resolved.flatMap((r) => r.fragments) };
    }
  }

  const plusParts = splitTopLevelPlus(expr);
  if (plusParts.length > 1) {
    const resolved = plusParts.map((part) => resolveStringExpression(part, constMap, seen, depth + 1));
    if (resolved.every((r) => r.full !== null)) {
      return { full: resolved.map((r) => r.full).join(''), fragments: [] };
    }
    return { full: null, fragments: resolved.flatMap((r) => r.fragments) };
  }
  return { full: null, fragments: [] };
}

function writeApiTargetIndex(apiName) {
  return ['renameSync', 'rename', 'copyFileSync', 'copyFile', 'cpSync', 'cp'].includes(apiName) ? 1 : 0;
}

function checkShellWriteApiCalls(raw, cwd, rootAbs, policy) {
  // Only inspect the destination argument of explicit write/delete/rename/copy APIs.
  // Paths passed to read APIs or subprocesses (e.g. execFileSync(..., [sdlc-gate.cjs, ...]))
  // are never treated as write targets.
  const apiRe = /\b(?:fs\s*\.\s*(?:promises\s*\.\s*)?(writeFileSync|writeFile|appendFileSync|appendFile|createWriteStream|unlinkSync|unlink|rmSync|rmdirSync|mkdirSync|mkdir|rm|renameSync|rename|copyFileSync|copyFile|cpSync|cp|write)|(writeFileSync|writeFile|appendFileSync|appendFile|createWriteStream|unlinkSync|unlink|rmSync|rmdirSync|mkdirSync|mkdir|renameSync|rename|copyFileSync|copyFile|cpSync|cp))\s*\(/g;
  const constMap = collectConstStrings(raw);
  let match;
  while ((match = apiRe.exec(raw))) {
    const apiName = match[1] || match[2];
    const openIdx = match.index + match[0].length - 1;
    const args = extractCallArgs(raw, openIdx);
    if (!args) continue;
    const targetExpr = args[writeApiTargetIndex(apiName)];
    if (targetExpr === undefined) continue;
    const resolved = resolveStringExpression(targetExpr, constMap);
    const candidates = resolved.full !== null ? [resolved.full] : resolved.fragments;
    const directoryCreate = apiName === 'mkdirSync' || apiName === 'mkdir';
    for (const candidate of candidates) {
      if (!candidate) continue;
      const result = classifyShellWriteToken(rootAbs, cwd, candidate, policy, { directoryCreate });
      if (result) return result;
    }
  }
  return null;
}

function collectPowerShellWriteTargets(args) {
  const pathOptions = new Set(['-path', '-filepath', '-literalpath', '-pspath']);
  const valueOptions = new Set(['-value', '-inputobject', '-encoding', '-stream', '-width', '-itemtype', '-type', '-name']);
  const targets = [];
  let sawPathOption = false;
  let sawPositional = false;
  for (let i = 0; i < args.length; i++) {
    const raw = String(args[i] ?? '');
    const lower = raw.toLowerCase();
    if (lower.startsWith('-')) {
      const colon = lower.indexOf(':');
      const opt = colon > 0 ? lower.slice(0, colon) : lower;
      if (colon > 0 && pathOptions.has(opt)) {
        const val = raw.slice(colon + 1).trim();
        if (val) { targets.push(val); sawPathOption = true; }
        continue;
      }
      if (pathOptions.has(opt)) {
        if (args[i + 1] !== undefined && !String(args[i + 1]).startsWith('-')) {
          targets.push(args[i + 1]);
          sawPathOption = true;
          i++;
        }
        continue;
      }
      if (valueOptions.has(opt)) {
        if (args[i + 1] !== undefined) i++;
        continue;
      }
      continue;
    }
    if (!sawPathOption && !sawPositional) {
      targets.push(raw);
      sawPositional = true;
    }
  }
  return targets;
}

function checkShellProtectedWrites(raw, cwd, rootAbs, policy, segments) {
  // 1) Redirection targets (> file, >> file, 2> file, Out-File handled below).
  const redirRe = /(?:^|[^<>])(?:&>>?|\d?>>?)\s*(?:"([^"]+)"|'([^']+)'|([^\s;&|<>]+))/g;
  let m;
  while ((m = redirRe.exec(raw))) {
    const target = m[1] || m[2] || m[3];
    if (!target || target.startsWith('&')) continue;
    const result = classifyShellWriteToken(rootAbs, cwd, target, policy);
    if (result) return result;
  }

  const copyMove = new Set(['cp', 'copy', 'copy-item', 'xcopy', 'robocopy', 'mv', 'move', 'move-item']);
  const destructive = new Set([
    'rm', 'del', 'erase', 'remove-item', 'rmdir', 'rd', 'truncate', 'touch', 'tee', 'tee-object',
    'set-content', 'add-content', 'out-file', 'new-item', 'mkdir', 'md', 'ln', 'chmod', 'chown', 'install',
  ]);

  for (const seg of segments) {
    const tokens = tokenizeCommand(seg);
    if (tokens.length === 0) continue;
    const info = analyzeCommandTokens(tokens);
    if (!info.cmd) continue;
    const args = info.args;

    if (copyMove.has(info.cmd)) {
      let destination = null;
      for (let i = 0; i < args.length; i++) {
        const l = args[i].toLowerCase();
        if ((l === '-destination' || l === '-dest' || l === '-t' || l === '--target-directory') && args[i + 1]) {
          destination = args[i + 1];
          break;
        }
      }
      if (!destination) {
        for (const token of args) {
          if (token.startsWith('-')) continue;
          if ((info.cmd === 'xcopy' || info.cmd === 'robocopy') && token.startsWith('/')) continue;
          destination = token;
        }
      }
      if (destination) {
        const result = classifyShellWriteToken(rootAbs, cwd, destination, policy);
        if (result) return result;
      }
      continue;
    }

    if (info.cmd === 'sed') {
      const inPlace = args.some((t) => /^-[a-zA-Z]*i/.test(t) || t === '--in-place');
      if (!inPlace) continue;
      for (const token of args) {
        if (token.startsWith('-')) continue;
        const result = classifyShellWriteToken(rootAbs, cwd, token, policy);
        if (result) return result;
      }
      continue;
    }

    if (destructive.has(info.cmd)) {
      const directoryCreate = isDirectoryCreateCommand(info.cmd, args);
      const psWriteCmdlets = new Set(['set-content', 'add-content', 'out-file', 'new-item']);
      const targetTokens = psWriteCmdlets.has(info.cmd)
        ? collectPowerShellWriteTargets(args)
        : args;
      for (const token of targetTokens) {
        if (token.startsWith('-')) continue;
        if ((info.cmd === 'xcopy' || info.cmd === 'robocopy') && token.startsWith('/')) continue;
        const result = classifyShellWriteToken(rootAbs, cwd, token, policy, { directoryCreate });
        if (result) return result;
      }
    }
  }

  // 2) Explicit write/delete/rename/copy API calls: only check the target argument.
  const apiFailure = checkShellWriteApiCalls(raw, cwd, rootAbs, policy);
  if (apiFailure) return apiFailure;

  return null;
}

function evaluateShellInternal(command, cwd, rootAbs, policy, depth = 0) {
  if (!policy.enabled) return { allowed: true, disabled: true };
  const raw = String(command ?? '');
  if (!raw.trim()) return { allowed: true };
  if (depth > 3) return { allowed: true };

  const flat = raw.replace(/\s+/g, ' ').trim();

  for (const rule of policy.extraDenyShell) {
    rule.re.lastIndex = 0;
    if (rule.re.test(raw) || rule.re.test(flat)) {
      return deny(
        'GUARD-SHELL-POLICY',
        `shell 命令命中 .sdlc/guard-policy.json extraDenyShell（${rule.pattern}）${rule.reason ? '：' + rule.reason : ''}`,
        '改用安全的等价命令；如为误拦，请由项目负责人调整 .sdlc/guard-policy.json。',
      );
    }
  }

  const segments = raw.replace(/\r\n?/g, '\n').split(/[;\n]|&&|\|\||\|/);
  const allTokens = [];
  for (const seg of segments) {
    const tokens = tokenizeCommand(seg);
    if (tokens.length === 0) continue;
    allTokens.push(...tokens);
    const info = analyzeCommandTokens(tokens);
    if (!info.cmd) continue;

    const inner = shellInvocationInner(info.cmd, info.args);
    if (inner) {
      const nested = evaluateShellInternal(inner, cwd, rootAbs, policy, depth + 1);
      if (!nested.allowed) return nested;
    }

    const danger = detectDangerousTokens(info, tokens);
    if (danger) return deny(danger.rule, danger.reason, FIX_SHELL);
  }

  for (const token of allTokens) {
    for (const candidate of shellTokenCandidates(token)) {
      if (isSensitiveShellToken(candidate)) {
        return deny(
          'GUARD-SHELL-SENSITIVE',
          `shell 命令访问敏感文件/目录：${candidate}（禁止 cat/type/Get-Content 等读取 .env、secrets、证书密钥）`,
          FIX_SENSITIVE,
        );
      }
    }
  }

  const writeFailure = checkShellProtectedWrites(raw, cwd, rootAbs, policy, segments);
  if (writeFailure) return writeFailure;

  return { allowed: true };
}

function evaluateShell(command, cwd, rootAbs, policy) {
  const effectivePolicy = policy || loadPolicy(rootAbs);
  return evaluateShellInternal(command, cwd, rootAbs, effectivePolicy, 0);
}

// ---------------------------------------------------------------------------
// Permission hook evaluation
// ---------------------------------------------------------------------------

function evaluatePermissionEvent(event, rootAbs, policy) {
  if (!policy.enabled) return { allowed: true, disabled: true };
  if (!event || typeof event !== 'object') return { allowed: true };
  if (event.effect === 'deny') return { allowed: true, skipped: true };
  const action = String(event.action || '').toLowerCase();
  const resources = Array.isArray(event.resources)
    ? event.resources.filter((r) => typeof r === 'string')
    : (typeof event.resources === 'string' ? [event.resources] : []);

  let decision = { allowed: true };
  if (action === 'read') {
    for (const resource of resources) {
      const target = resolveTarget(rootAbs, resource);
      if (!target) continue;
      const checkPath = target.inside ? target.rel : toPosix(target.abs);
      if (isSensitivePath(checkPath)) {
        decision = deny('GUARD-SENSITIVE-PATH', `permission(${action}) 命中敏感文件/目录：${displayPath(target)}`, FIX_SENSITIVE);
        break;
      }
    }
  } else if (action === 'edit') {
    const active = loadActiveContext(rootAbs);
    for (const resource of resources) {
      const result = checkWriteTarget({
        tool: 'edit', rawPath: resource, rootAbs, policy, active,
        existingText: undefined, proposedText: undefined,
      });
      if (!result.allowed) {
        decision = result;
        break;
      }
    }
  } else if (action === 'shell') {
    for (const resource of resources) {
      const result = evaluateShell(resource, undefined, rootAbs, policy);
      if (!result.allowed) {
        decision = result;
        break;
      }
    }
  }

  if (!decision.allowed) {
    event.effect = 'deny';
    event.message = decision.reason;
  }
  return decision;
}

// ---------------------------------------------------------------------------
// Tool call evaluation entry
// ---------------------------------------------------------------------------

function evaluateToolCall(toolRaw, inputRaw, rootAbs) {
  const policy = loadPolicy(rootAbs);
  const tool = normalizeToolName(toolRaw);
  const input = inputRaw && typeof inputRaw === 'object' ? inputRaw : {};
  if (!policy.enabled) return { allowed: true, tool, disabled: true };

  if (tool === 'shell') {
    const command = pickFirstString(input, ['command', 'cmd', 'script']) ?? '';
    return evaluateShell(command, typeof input.cwd === 'string' ? input.cwd : undefined, rootAbs, policy);
  }
  if (tool === 'read' || tool === 'glob' || tool === 'grep') {
    return evaluateReadLike(tool, input, rootAbs);
  }
  if (tool === 'write' || tool === 'edit' || tool === 'patch') {
    const active = loadActiveContext(rootAbs);
    return evaluateWriteTool(tool, input, rootAbs, policy, active);
  }
  return { allowed: true, tool };
}

function normalizeToolEventArgs(arg1, arg2) {
  if (typeof arg1 === 'string') return { tool: arg1, input: arg2 && typeof arg2 === 'object' ? arg2 : {} };
  if (arg1 && typeof arg1 === 'object') {
    const tool = typeof arg1.tool === 'string' ? arg1.tool : (typeof arg1.name === 'string' ? arg1.name : '');
    let input = arg1.input;
    if (input === undefined) input = arg1.args;
    if (input === undefined && (arg1.filePath || arg1.path || arg1.patchText || arg1.command)) input = arg1;
    return { tool, input: input && typeof input === 'object' ? input : {} };
  }
  return { tool: '', input: {} };
}

// ---------------------------------------------------------------------------
// Public guard factory + default OpenCode plugin export
// ---------------------------------------------------------------------------

export function createGuard(rootDir) {
  const rootAbs = path.resolve(String(rootDir || process.cwd()));
  const guard = {
    id: PLUGIN_ID,
    rootDir: rootAbs,
    checkToolCall(arg1, arg2) {
      const event = normalizeToolEventArgs(arg1, arg2);
      return evaluateToolCall(event.tool, event.input, rootAbs);
    },
    assertToolCall(arg1, arg2) {
      const result = guard.checkToolCall(arg1, arg2);
      if (!result.allowed) throw guardError(result);
      return result;
    },
    checkShell(command, cwd) {
      const policy = loadPolicy(rootAbs);
      return evaluateShell(command, cwd, rootAbs, policy);
    },
    assertShell(command, cwd) {
      const result = guard.checkShell(command, cwd);
      if (!result.allowed) throw guardError(result);
      return result;
    },
    evaluatePermission(event) {
      const policy = loadPolicy(rootAbs);
      return evaluatePermissionEvent(event, rootAbs, policy);
    },
    applyPermission(event) {
      return guard.evaluatePermission(event);
    },
    loadPolicy() {
      return loadPolicy(rootAbs);
    },
    loadActiveTask() {
      return loadActiveContext(rootAbs);
    },
  };
  return guard;
}

export function checkToolCall(rootDir, arg1, arg2) {
  const guard = createGuard(rootDir);
  if (arg1 && typeof arg1 === 'object' && !Array.isArray(arg1)
    && (typeof arg1.tool === 'string' || typeof arg1.name === 'string')) {
    return guard.checkToolCall(arg1);
  }
  return guard.checkToolCall(arg1, arg2);
}

export function checkShellCommand(rootDir, command, cwd) {
  return createGuard(rootDir).checkShell(command, cwd);
}

function resolveRootFromContext(ctx) {
  const candidates = [
    ctx && ctx.location && ctx.location.directory,
    ctx && ctx.location && ctx.location.project && ctx.location.project.directory,
    ctx && ctx.location && ctx.location.project && ctx.location.project.canonical,
    ctx && ctx.directory,
    ctx && ctx.cwd,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c;
  }
  return process.cwd();
}

function resolveRootFromV1(input) {
  const candidates = [
    input && input.directory,
    input && input.worktree,
    input && input.project && input.project.directory,
    input && input.project && input.project.worktree,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c;
  }
  return process.cwd();
}

export default {
  id: PLUGIN_ID,

  async setup(ctx) {
    const guard = createGuard(resolveRootFromContext(ctx));

    if (ctx && ctx.tool && typeof ctx.tool.hook === 'function') {
      await ctx.tool.hook('execute.before', (event) => {
        const tool = event && (event.tool ?? event.name);
        const input = event && (event.input ?? event.args) ? (event.input ?? event.args) : {};
        guard.assertToolCall(tool, input);
      });
    }

    if (ctx && ctx.shell && typeof ctx.shell.hook === 'function') {
      await ctx.shell.hook('create.before', (event) => {
        guard.assertShell(event && event.command, event && event.cwd);
      });
    }

    if (ctx && ctx.permission && typeof ctx.permission.hook === 'function') {
      await ctx.permission.hook('evaluate', (event) => {
        guard.applyPermission(event);
      });
    }
  },

  async server(input) {
    const guard = createGuard(resolveRootFromV1(input));
    return {
      'tool.execute.before': async (hookInput, output) => {
        const tool = hookInput && (hookInput.tool ?? hookInput.name);
        const args = output && output.args ? output.args
          : (hookInput && (hookInput.args ?? hookInput.input) ? (hookInput.args ?? hookInput.input) : {});
        guard.assertToolCall(tool, args);
      },
    };
  },
};
