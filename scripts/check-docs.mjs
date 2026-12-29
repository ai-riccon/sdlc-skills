#!/usr/bin/env node
/**
 * v4.0 人类文档轻量门禁（只读）：
 *   node scripts/check-docs.mjs          文本输出；存在阻断项 exit 1
 *   node scripts/check-docs.mjs --json   结构化 JSON 输出
 * 检查项：
 *   1. 活动文档清单存在且非空，大小在宽松上限内（CHANGELOG 单独放宽）
 *   2. 活动文档相对 Markdown 链接指向存在的文件/目录（CHANGELOG 除外）
 *   3. 活动文档中回引仓库路径（scripts/、tools/、examples/、adapters/、evals/、sdlc-install/ 等）真实存在
 *   4. 已删除旧脚本/旧文档名不再出现在活动文档（CHANGELOG 除外）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
if (has('--help') || has('-h')) {
  console.log('用法：node scripts/check-docs.mjs [--json] [--help]');
  process.exit(0);
}
const unknown = argv.filter((a) => !['--json'].includes(a));
if (unknown.length) { console.error(`未知参数：${unknown.join(' ')}`); process.exit(2); }
const asJson = has('--json');

const ACTIVE_DOCS = [
  'README.md',
  'CONTRIBUTING.md',
  'docs/README.md',
  'docs/user-guide/quickstart.md',
  'docs/user-guide/cli-reference.md',
  'docs/user-guide/review-reference.md',
  'docs/user-guide/adoption-boundaries.md',
  'docs/user-guide/pilot-evidence-archive.md',
  'docs/migration/v3-to-v4.md',
  'docs/migration/v4.0-to-v4.1.md',
  'docs/architecture.md',
  'docs/maintainers.md',
  'adapters/README.md',
  'examples/0to1-demo/README.md',
  'evals/README.md',
  'CHANGELOG.md',
];
const DEFAULT_MAX_BYTES = 32 * 1024;
const CHANGELOG_MAX_BYTES = 256 * 1024;
const LINK_CHECK_SKIP = new Set(['CHANGELOG.md']);
const PATH_CHECK_SKIP = new Set(['CHANGELOG.md']);
const REMOVED_NAME_SKIP = new Set(['CHANGELOG.md']);
const REMOVED_NAMES = [
  'check-pilot-readiness.mjs', 'check-promotion-evidence.mjs', 'collect-readability-pilot.mjs',
  'install-role-bundle.ps1', 'rehearse-v3-migration.mjs', 'run-full-flow-sim.mjs',
  'run-pilot-converge-closure.mjs', 'run-runner-equivalence.mjs', 'run-simulated-evals.mjs',
  'check-contract-enforcement.mjs', 'run-full-flow.mjs', 'run-golden-eval.mjs', 'run-v21-eval.mjs',
  'ci-audit-anchor.md',
];
const REPO_PATH_RE = /(?:^|[\s(])((?:scripts|tools|examples|adapters|evals|sdlc-install|contracts|\.github)\/[A-Za-z0-9_./-]+|sdlc-[a-z0-9-]+\/[A-Za-z0-9_./-]+)/g;
const SKIP_PATH_PREFIXES = ['tools/gate/dist/', 'tools/gate/node_modules/', 'contracts/roles/', 'evals/golden/', 'evals/reports/'];

const blocking = [];
const warnings = [];
const stats = { active: ACTIVE_DOCS.length, linksChecked: 0, pathsChecked: 0 };
const addBlocking = (file, line, message) => blocking.push({ file, line, message });
const relOf = (abs) => path.relative(ROOT, abs).replace(/\\/g, '/');

function readDoc(rel) {
  const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  return raw.replace(/\r\n/g, '\n');
}
function withoutFences(text) {
  const out = [];
  let inFence = false;
  let fenceChar = '';
  for (let i = 0; i < text.split('\n').length; i++) out.push('');
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const fm = trimmed.match(/^(`{3,}|~{3,})/);
    if (fm) {
      if (!inFence) { inFence = true; fenceChar = fm[1][0]; } else if (trimmed.startsWith(fenceChar)) { inFence = false; }
      out[i] = '';
      continue;
    }
    out[i] = inFence ? '' : lines[i];
  }
  return out;
}
function isExternal(target) {
  return /^(?:https?:|mailto:|tel:|#)/i.test(target);
}

// 1) 必要文档存在、非空、大小上限
const texts = new Map();
for (const rel of ACTIVE_DOCS) {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    addBlocking(rel, 0, '必需活动文档不存在');
    continue;
  }
  const raw = readDoc(rel);
  texts.set(rel, raw);
  if (!raw.trim()) addBlocking(rel, 0, '活动文档为空');
  const size = fs.statSync(abs).size;
  const max = rel === 'CHANGELOG.md' ? CHANGELOG_MAX_BYTES : DEFAULT_MAX_BYTES;
  if (size > max) addBlocking(rel, 0, `文档体积 ${size}B 超过宽松上限 ${max}B（请拆分或精简）`);
}

// 2) 相对 Markdown 链接与 3) 仓库路径引用
for (const rel of ACTIVE_DOCS) {
  const raw = texts.get(rel);
  if (raw === undefined) continue;
  const lines = raw.split('\n');
  if (!LINK_CHECK_SKIP.has(rel)) {
    const visible = withoutFences(raw).join('\n').split('\n');
    const checkTarget = (targetRaw, lineNo) => {
      const target = String(targetRaw || '').trim().replace(/^<|>$/g, '');
      if (!target || isExternal(target)) return;
      const clean = target.split('#')[0].split('?')[0].trim();
      if (!clean) return;
      if (/^[a-z]+:/i.test(clean)) return;
      let decoded = clean;
      try { decoded = decodeURIComponent(clean); } catch { /* keep */ }
      const base = decoded.startsWith('/') ? decoded.slice(1) : path.posix.join(path.posix.dirname(rel), decoded);
      const norm = path.posix.normalize(base).replace(/\/+$/, '');
      if (!norm || norm.startsWith('..')) { addBlocking(rel, lineNo, `链接越出仓库或非法：${target}`); return; }
      stats.linksChecked++;
      const abs = path.join(ROOT, norm);
      if (!fs.existsSync(abs)) addBlocking(rel, lineNo, `相对链接目标不存在：${target}`);
    };
    for (let i = 0; i < visible.length; i++) {
      const line = visible[i];
      for (const m of line.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) checkTarget(m[1], i + 1);
      const ref = line.match(/^\s*\[[^\]]+\]:\s*(\S+)/);
      if (ref) checkTarget(ref[1], i + 1);
    }
  }

  if (!PATH_CHECK_SKIP.has(rel)) {
    const visible = withoutFences(raw).join('\n').split('\n');
    for (let i = 0; i < visible.length; i++) {
      const line = visible[i];
      for (const m of line.matchAll(/`([^`\n]+)`/g)) {
        const span = m[1];
        for (const pm of span.matchAll(REPO_PATH_RE)) {
          let candidate = pm[1].replace(/[.,;:)\]]+$/, '');
          if (!candidate || candidate.includes('*') || candidate.includes('...') || /[<>{}$]/.test(candidate)) continue;
          if (SKIP_PATH_PREFIXES.some((p) => candidate.startsWith(p))) continue;
          // 形如 scripts/xxx.mjs:12 的行号后缀去掉
          candidate = candidate.replace(/:\d+(?::\d+)?$/, '');
          if (!path.extname(candidate) && !candidate.endsWith('/')) {
            // 目录路径（如 scripts/、sdlc-install/assets/kit/）保留检查
          }
          stats.pathsChecked++;
          if (!fs.existsSync(path.join(ROOT, candidate))) addBlocking(rel, i + 1, `引用的仓库路径不存在：${candidate}`);
        }
      }
    }
  }

  if (!REMOVED_NAME_SKIP.has(rel)) {
    for (const name of REMOVED_NAMES) {
      if (raw.includes(name)) addBlocking(rel, 0, `引用已删除的旧脚本/旧文档：${name}`);
    }
  }
}

const report = {
  ok: blocking.length === 0,
  scope: { activeDocs: ACTIVE_DOCS.length },
  stats: { ...stats, blocking: blocking.length, warnings: warnings.length },
  blocking,
  warnings,
};
if (asJson) {
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
} else {
  console.log(`[check-docs] 活动文档 ${ACTIVE_DOCS.length} 份；检查链接 ${stats.linksChecked} 个、仓库路径引用 ${stats.pathsChecked} 个；阻断 ${blocking.length}，告警 ${warnings.length}`);
  for (const b of blocking) console.log(`  ✖ ${b.file}${b.line ? ':' + b.line : ''} ${b.message}`);
  console.log(`[check-docs] ${report.ok ? 'OK' : 'FAIL'}`);
}
process.exit(report.ok ? 0 : 1);
