#!/usr/bin/env node
/**
 * 仓库人类文档可读性门禁（只读；本脚本不写任何文件）：
 *   node scripts/check-docs.mjs            文本报告；存在阻断项时 exit 1
 *   node scripts/check-docs.mjs --json     机器可读报告（stdout）
 *   node scripts/check-docs.mjs --strict   告警项也计入退出码（本地自查用）
 *   node scripts/check-docs.mjs --help
 *
 * 覆盖范围（方案 G2–G5 与 §3.4 机器可检项）：
 *   阻断 DOC-LINE-TOO-LONG        人类必读文档非代码/非表格行 > 120 字符
 *   阻断 DOC-PARAGRAPH-TOO-LONG   人类必读文档单段 > 3 句或 > 200 字符
 *   阻断 DOC-BUDGET-EXCEEDED      超出长度预算且未登记例外
 *   阻断 DOC-FORBIDDEN-PHRASE     命中 standard.json 的 forbiddenCompletionPhrases
 *   阻断 DOC-TEMPLATE-FILLER      独占一行的模板填充指纹/模式（描述该规则的说明文字不误判）
 *   阻断 DOC-MAP-UNREGISTERED     docs 活跃文档未在 docs/README.md 文档地图登记
 *   阻断 KIT-TOC-MISSING          kit 规范缺少「## 目录」导航节
 *   阻断 KIT-TOC-STALE            kit 规范目录条目与实际二级章节不一致（顺序或标题漂移）
 *   告警 DOC-ORPHAN               活跃文档无任何入链
 *   告警 DOC-DUPLICATE-SENTENCE   ≥80 字符长句在两份以上活跃文档重复
 *   告警 DOC-H2-NO-CONCLUSION     人类必读文档 H2 首块为散文且无结论/动作词
 *   告警 DOC-FUZZY-WORD           命中 standard.json 的 fuzzyWords（已应用豁免表）
 *   告警 DOC-OPTIONAL-LINE-LONG   选读文档行宽超限（不阻断）
 *   告警 DOC-ACTIVE-UNITS         docs 活跃文档单元 > 14
 *   告警 DOC-MAP-STALE-ENTRY      文档地图登记了不存在的 docs 路径
 *
 * 明确不重复实现：docs 相对链接与 examples|scripts 路径有效性由
 * tools/codegen/check-consistency.mjs（DOC-LINK-MISSING / DOC-PATH-MISSING）负责，
 * 避免出现第二套链接口径；术语是否给出定义属人工抽检项。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
if (has('--help') || has('-h')) {
  console.log('用法：node scripts/check-docs.mjs [--json] [--strict] [--help]');
  process.exit(0);
}
const unknown = argv.filter((a) => !['--json', '--strict'].includes(a));
if (unknown.length) { console.error(`未知参数：${unknown.join(' ')}`); process.exit(2); }
const asJson = has('--json');
const strict = has('--strict');

// ---------------------------------------------------------------- 口径配置（唯一事实源 = 本文件）
const LINE_MAX = 120;
const PARAGRAPH_MAX_CHARS = 200;
const PARAGRAPH_MAX_SENTENCES = 3;
const DUPLICATE_MIN_CHARS = 80;
const ACTIVE_UNITS_MAX = 14;

const MUST_READ = [
  'README.md',
  'docs/README.md',
  'docs/user-guide/quickstart.md',
  'docs/user-guide/cli-reference.md',
  'docs/user-guide/adoption-boundaries.md',
  'docs/user-guide/ci-audit-anchor.md',
  'docs/user-guide/pilot-evidence-archive.md',
  'docs/migration/v2-to-v2.1.md',
  'docs/migration/v2.1-to-v3.0.md',
  'examples/0to1-demo/README.md',
  'adapters/README.md',
  'evals/README.md',
  'CONTRIBUTING.md',
];
const MUST_READ_GLOBS = ['docs/user-guide/role-playbooks/*.md'];
const OPTIONAL_READ = [
  'CHANGELOG.md',
  'docs/design/sdlc-skills-detailed-design-and-usage-guide.md',
  'docs/reports/sdlc-skills-v3.0.0-release-report.md',
  'docs/governance/org-decisions-v2.1.md',
];

/** 长度预算（字节，1KB = 1024B）。超出必须拆分、上移细节或登记例外。 */
const BUDGETS = [
  { match: 'README.md', max: 6 * 1024 },
  { match: 'docs/README.md', max: 6 * 1024 },
  { match: 'docs/user-guide/quickstart.md', max: 10 * 1024 },
  { match: 'docs/user-guide/cli-reference.md', max: 20 * 1024 },
  { match: 'docs/user-guide/adoption-boundaries.md', max: 12 * 1024 },
  { match: 'docs/user-guide/role-playbooks/*.md', max: 8 * 1024 },
  { match: 'docs/design/sdlc-skills-detailed-design-and-usage-guide.md', max: 70 * 1024 },
];

/** 已登记的预算例外：必须写明取舍理由，收敛后应删除对应条目。 */
const BUDGET_EXCEPTIONS = {
  'docs/README.md': '索引 + 文档地图 + 事实对照 + 术语表 + 门禁登记，删表会重新制造第二事实源（Batch 3 决策）',
  'docs/user-guide/quickstart.md': '签发步骤已去重到 cli-reference；剩余为最短闭环与阶段节点，删减会破坏照做测试',
  'docs/user-guide/adoption-boundaries.md': '评审/签发/strict/legacy 边界 SSOT，压缩会迫使其它文档重抄',
  'docs/design/sdlc-skills-detailed-design-and-usage-guide.md': '方案要求保留 §8 示例 Prompt 与 §9–§12；继续压缩需拆分，与 Q4=A 决策冲突',
};

const CONCLUSION_WORDS = ['结论', '必须', '不得', '禁止', '一律', '只', '先', '推荐', '按', '统一', '任何', '不要', '无需', '需要', '已', '是'];

/** 归档目录：历史快照，不随版本更新，不参与活跃文档口径。 */
const ARCHIVE_PREFIX = 'docs/reports/archive/';

// ---------------------------------------------------------------- 基础工具
const toPosix = (p) => p.split(path.sep).join('/');
const relOf = (abs) => toPosix(path.relative(ROOT, abs));
const absOf = (rel) => path.join(ROOT, rel.split('/').join(path.sep));
const exists = (rel) => fs.existsSync(absOf(rel));
const readText = (rel) => fs.readFileSync(absOf(rel), 'utf8').replace(/^\uFEFF/, '');
const cpLen = (s) => Array.from(s).length;
const globToRegExp = (g) => new RegExp('^' + g.split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*') + '$');
const matches = (pattern, file) => (pattern.includes('*') ? globToRegExp(pattern).test(file) : pattern === file);

function walkMd(dirRel, out = []) {
  const dir = absOf(dirRel);
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git' || e.name === 'dist') continue;
    const childRel = dirRel ? `${dirRel}/${e.name}` : e.name;
    if (e.isDirectory()) walkMd(childRel, out);
    else if (e.name.endsWith('.md')) out.push(childRel);
  }
  return out;
}

// ---------------------------------------------------------------- 行模型
function parseLines(text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  let inFence = false;
  let fenceChar = '';
  let inComment = false;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const t = raw.trim();
    const fence = t.match(/^(`{3,}|~{3,})/);
    if (fence) {
      if (!inFence) { inFence = true; fenceChar = fence[1][0]; } else if (t[0] === fenceChar) { inFence = false; }
      out.push({ n: i + 1, raw, kind: 'fence' });
      continue;
    }
    if (inFence) { out.push({ n: i + 1, raw, kind: 'code' }); continue; }
    if (inComment) {
      if (t.includes('-->')) inComment = false;
      out.push({ n: i + 1, raw, kind: 'comment' });
      continue;
    }
    if (t.startsWith('<!--')) {
      if (!t.includes('-->')) inComment = true;
      out.push({ n: i + 1, raw, kind: 'comment' });
      continue;
    }
    if (/^\|/.test(t)) { out.push({ n: i + 1, raw, kind: 'table' }); continue; }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) { out.push({ n: i + 1, raw, kind: 'rule' }); continue; }
    const heading = t.match(/^(#{1,6})\s+(.*)$/);
    if (heading) { out.push({ n: i + 1, raw, kind: 'heading', level: heading[1].length, text: heading[2].trim() }); continue; }
    if (/^\[[^\]]+\]:\s/.test(t)) { out.push({ n: i + 1, raw, kind: 'linkdef' }); continue; }
    if (/^([-*+]|\d+[.)])\s/.test(t) || /^>\s?/.test(t)) { out.push({ n: i + 1, raw, kind: 'list' }); continue; }
    if (t === '') { out.push({ n: i + 1, raw, kind: 'blank' }); continue; }
    out.push({ n: i + 1, raw, kind: 'prose' });
  }
  return out;
}

function paragraphs(model) {
  const out = [];
  let cur = null;
  for (const l of model) {
    if (l.kind === 'prose') {
      if (!cur) cur = { startLine: l.n, lines: [] };
      cur.lines.push(l.raw.trim());
    } else if (cur) {
      out.push(cur);
      cur = null;
    }
  }
  if (cur) out.push(cur);
  return out.map((p) => {
    const text = p.lines.join('');
    const sentences = text.split(/[。！？；!?;]+/).map((s) => s.trim()).filter((s) => s.length > 0);
    return { startLine: p.startLine, text, chars: cpLen(text), sentences: sentences.length };
  });
}

// ---------------------------------------------------------------- 范围
const repoMd = walkMd('').sort();
const mustRead = [...MUST_READ, ...MUST_READ_GLOBS.flatMap((g) => {
  const dir = g.slice(0, g.lastIndexOf('/'));
  return walkMd(dir).filter((f) => matches(g, f));
})].filter((f) => exists(f)).sort();
const optionalRead = OPTIONAL_READ.filter((f) => exists(f));
const archiveDocs = repoMd.filter((f) => f.startsWith(ARCHIVE_PREFIX));
const activeDocs = repoMd.filter((f) => !f.startsWith(ARCHIVE_PREFIX));
const outOfScope = activeDocs.filter((f) => !mustRead.includes(f) && !optionalRead.includes(f));

const standard = JSON.parse(readText('contracts/readability/standard.json'));
const blocking = [];
const warnings = [];
const info = { outOfScope, archiveDocs: archiveDocs.length };
const add = (list, code, file, line, message) => list.push({ code, file, line, message });

// ---------------------------------------------------------------- 逐文件检查
const models = new Map();
for (const file of [...mustRead, ...optionalRead]) models.set(file, parseLines(readText(file)));

for (const file of mustRead) {
  const model = models.get(file);
  for (const l of model) {
    if (l.kind === 'prose' || l.kind === 'list') {
      const len = cpLen(l.raw);
      if (len > LINE_MAX) add(blocking, 'DOC-LINE-TOO-LONG', file, l.n, `行宽 ${len} > ${LINE_MAX}`);
    }
  }
  for (const p of paragraphs(model)) {
    if (p.chars > PARAGRAPH_MAX_CHARS || p.sentences > PARAGRAPH_MAX_SENTENCES) {
      add(blocking, 'DOC-PARAGRAPH-TOO-LONG', file, p.startLine, `段落 ${p.chars} 字符 / ${p.sentences} 句（上限 ${PARAGRAPH_MAX_CHARS} 字符 / ${PARAGRAPH_MAX_SENTENCES} 句）`);
    }
  }
}

for (const file of optionalRead) {
  const model = models.get(file);
  const hits = [];
  for (const l of model) {
    if (l.kind !== 'prose' && l.kind !== 'list') continue;
    const len = cpLen(l.raw);
    if (len > LINE_MAX) hits.push({ line: l.n, len });
  }
  if (hits.length) {
    const worst = hits.reduce((a, b) => (b.len > a.len ? b : a));
    add(warnings, 'DOC-OPTIONAL-LINE-LONG', file, worst.line, `行宽超限 ${hits.length} 行，最长 ${worst.len} 字符（选读文档不阻断）`);
  }
}

const stripLead = (raw) => raw.trim().replace(/^([-*+>]|\d+[.)])\s*/, '').replace(/^\|/, '').trim();
for (const file of [...mustRead, ...optionalRead]) {
  const lines = readText(file).split(/\r?\n/);
  lines.forEach((raw, idx) => {
    const body = stripLead(raw);
    if (!body) return;
    for (const phrase of standard.forbiddenCompletionPhrases || []) {
      if (body.includes(phrase)) add(blocking, 'DOC-FORBIDDEN-PHRASE', file, idx + 1, `命中禁用完成语「${phrase}」`);
    }
    // 填充句门禁只拦截「独占一行」的模板指引句，避免把描述该规则的说明文字误判为填充
    for (const fp of standard.genericFillerFingerprints || []) {
      if (body.startsWith(fp)) add(blocking, 'DOC-TEMPLATE-FILLER', file, idx + 1, `命中模板填充指纹「${fp.slice(0, 24)}…」`);
    }
    for (const pat of standard.genericFillerPatterns || []) {
      const m = body.match(new RegExp(pat));
      if (m && body.startsWith(m[0])) add(blocking, 'DOC-TEMPLATE-FILLER', file, idx + 1, `命中模板填充模式「${m[0].slice(0, 24)}…」`);
    }
  });
}

const exemptions = standard.fuzzyContextExemptions || [];
for (const file of mustRead) {
  const model = models.get(file);
  const hits = [];
  for (const l of model) {
    if (l.kind !== 'prose' && l.kind !== 'list') continue;
    for (const word of standard.fuzzyWords || []) {
      let from = 0;
      for (;;) {
        const idx = l.raw.indexOf(word, from);
        if (idx < 0) break;
        from = idx + word.length;
        const covered = exemptions.some((ex) => ex.includes(word) && l.raw.includes(ex));
        if (!covered) hits.push({ line: l.n, word });
      }
    }
  }
  if (hits.length) {
    const sample = hits.slice(0, 3).map((h) => `${h.word}@${h.line}`).join('、');
    add(warnings, 'DOC-FUZZY-WORD', file, hits[0].line, `模糊词 ${hits.length} 处（${sample}）`);
  }
}

for (const file of mustRead) {
  const model = models.get(file);
  for (let i = 0; i < model.length; i++) {
    const l = model[i];
    if (l.kind !== 'heading' || l.level !== 2) continue;
    let first = null;
    for (let j = i + 1; j < model.length; j++) {
      const k = model[j].kind;
      if (k === 'blank' || k === 'comment' || k === 'rule') continue;
      if (k === 'heading') break;
      first = model[j];
      break;
    }
    if (!first) continue;
    if (first.kind !== 'prose') continue;
    const body = first.raw.trim();
    const labeled = /^[^：:]{1,12}[：:]/.test(body);
    const leadIn = /[：:]$/.test(body);
    if (labeled || leadIn || CONCLUSION_WORDS.some((w) => body.includes(w))) continue;
    add(warnings, 'DOC-H2-NO-CONCLUSION', file, first.n, `H2「${l.text}」首块为散文但无结论/动作词`);
  }
}

// ---------------------------------------------------------------- 预算
const budgetExceptions = [];
for (const b of BUDGETS) {
  const targets = b.match.includes('*')
    ? walkMd(b.match.slice(0, b.match.lastIndexOf('/'))).filter((f) => matches(b.match, f))
    : (exists(b.match) ? [b.match] : []);
  for (const file of targets) {
    const size = fs.statSync(absOf(file)).size;
    if (size <= b.max) continue;
    const reason = BUDGET_EXCEPTIONS[file];
    if (reason) {
      budgetExceptions.push({ file, actual: size, limit: b.max, reason });
      continue;
    }
    add(blocking, 'DOC-BUDGET-EXCEEDED', file, 0, `${size}B > 预算 ${b.max}B（未登记例外）`);
  }
}

// ---------------------------------------------------------------- kit 规范目录防漂移
const KIT_STANDARDS_DIR = 'sdlc-install/assets/kit/docs/standards';
const kitStandards = exists(KIT_STANDARDS_DIR)
  ? fs.readdirSync(absOf(KIT_STANDARDS_DIR)).filter((f) => f.endsWith('.md') && f !== 'AGENTS.md').sort().map((f) => `${KIT_STANDARDS_DIR}/${f}`)
  : [];
for (const file of kitStandards) {
  const model = parseLines(readText(file));
  const h2 = model.filter((l) => l.kind === 'heading' && l.level === 2);
  const tocHeading = h2.find((l) => l.text === '目录');
  if (!tocHeading) { add(blocking, 'KIT-TOC-MISSING', file, 0, '缺少「## 目录」导航节'); continue; }
  const expected = h2.filter((l) => l.text !== '目录').map((l) => l.text);
  const items = [];
  for (const l of model) {
    if (l.n <= tocHeading.n) continue;
    if (l.kind === 'heading') break;
    if (l.kind !== 'list') continue;
    const m = l.raw.trim().match(/^[-*+]\s+(.*)$/);
    if (m) items.push(m[1].trim());
  }
  if (items.length !== expected.length || items.some((t, i) => t !== expected[i])) {
    add(blocking, 'KIT-TOC-STALE', file, tocHeading.n, `目录条目 ${items.length} 与实际二级章节 ${expected.length} 不一致（顺序或标题漂移）`);
  }
}

// ---------------------------------------------------------------- 文档地图登记
const mapFile = 'docs/README.md';
const mapEntries = [];
if (exists(mapFile)) {
  const model = models.get(mapFile) || parseLines(readText(mapFile));
  let inMap = false;
  for (const l of model) {
    if (l.kind === 'heading') { inMap = /文档地图/.test(l.text || ''); continue; }
    if (!inMap || l.kind !== 'table') continue;
    const cells = l.raw.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    const first = cells[0] || '';
    const m = first.match(/^`([^`]+)`$/);
    if (m) mapEntries.push(m[1]);
  }
}
if (!mapEntries.length) {
  add(blocking, 'DOC-MAP-MISSING', mapFile, 0, '未解析到「文档地图」表格，无法校验新增文档登记');
} else {
  for (const file of activeDocs.filter((f) => f.startsWith('docs/'))) {
    const registered = mapEntries.some((entry) => {
      if (entry.includes('*')) return globToRegExp(entry).test(file);
      if (entry.endsWith('/')) return file.startsWith(entry);
      return entry === file;
    });
    if (!registered) add(blocking, 'DOC-MAP-UNREGISTERED', file, 0, '未在 docs/README.md 文档地图登记类型与唯一事实源');
  }
  for (const entry of mapEntries) {
    if (!entry.startsWith('docs/') || entry.includes('*')) continue;
    const probe = entry.endsWith('/') ? entry : entry;
    if (!exists(probe)) add(warnings, 'DOC-MAP-STALE-ENTRY', mapFile, 0, `文档地图登记了不存在的路径：${entry}`);
  }
}

// ---------------------------------------------------------------- 孤儿文档与重复长句
const orphanScope = activeDocs.filter((f) => f.startsWith('docs/') || mustRead.includes(f) || optionalRead.includes(f));
const inbound = new Map(orphanScope.map((f) => [f, new Set()]));
const linkRe = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
for (const src of repoMd) {
  const text = readText(src);
  const dir = path.posix.dirname(src);
  const targets = new Set();
  for (const m of text.matchAll(linkRe)) targets.add(m[1]);
  for (const m of text.matchAll(/`([^`\n]*\.md)`/g)) targets.add(m[1]);
  for (const raw of targets) {
    if (/^(https?:|mailto:|#)/.test(raw)) continue;
    const clean = raw.split('#')[0].trim();
    if (!clean) continue;
    const candidates = [path.posix.normalize(path.posix.join(dir, clean)), path.posix.normalize(clean)]
      .map((c) => c.replace(/\/+$/, ''));
    for (const cand of candidates) {
      if (!cand || cand.startsWith('..')) continue;
      if (inbound.has(cand)) { if (cand !== src) inbound.get(cand).add(src); continue; }
      if (exists(cand) && fs.statSync(absOf(cand)).isDirectory()) {
        for (const f of orphanScope) if (f.startsWith(cand + '/') && f !== src) inbound.get(f).add(src);
      }
    }
  }
}
for (const [file, sources] of inbound) {
  if (sources.size === 0) add(warnings, 'DOC-ORPHAN', file, 0, '无任何入链（README/docs/其它文档均未链接）');
}

const sentenceIndex = new Map();
for (const file of [...mustRead, ...optionalRead]) {
  const model = models.get(file);
  for (const l of model) {
    if (l.kind !== 'prose' && l.kind !== 'list') continue;
    for (const s of l.raw.split(/[。！？；!?;]+/)) {
      const norm = s.replace(/[`*_\s]/g, '');
      if (cpLen(norm) < DUPLICATE_MIN_CHARS) continue;
      if (!sentenceIndex.has(norm)) sentenceIndex.set(norm, new Set());
      sentenceIndex.get(norm).add(file);
    }
  }
}
const dupGroups = [...sentenceIndex.entries()].filter(([, files]) => files.size > 1);
for (const [norm, files] of dupGroups.slice(0, 20)) {
  add(warnings, 'DOC-DUPLICATE-SENTENCE', [...files][0], 0, `长句重复于 ${[...files].join(' / ')}：「${norm.slice(0, 40)}…」`);
}
if (dupGroups.length > 20) info.duplicateGroupsTotal = dupGroups.length;

const unitKey = (f) => (f.startsWith('docs/user-guide/role-playbooks/') ? 'docs/user-guide/role-playbooks/' : f);
const activeUnits = new Set(activeDocs.filter((f) => f.startsWith('docs/')).map(unitKey));
if (activeUnits.size > ACTIVE_UNITS_MAX) {
  add(warnings, 'DOC-ACTIVE-UNITS', 'docs/', 0, `活跃文档单元 ${activeUnits.size} > ${ACTIVE_UNITS_MAX}（role-playbooks 记为 1 个单元）`);
}

// ---------------------------------------------------------------- 报告
const report = {
  ok: blocking.length === 0,
  scope: { mustRead: mustRead.length, optionalRead: optionalRead.length, outOfScope: outOfScope.length, archive: archiveDocs.length },
  stats: {
    filesScanned: mustRead.length + optionalRead.length,
    kitStandards: kitStandards.length,
    blocking: blocking.length,
    warnings: warnings.length,
    budgetExceptions: budgetExceptions.length,
    duplicateGroups: dupGroups.length,
    activeUnits: activeUnits.size,
  },
  blocking,
  warnings,
  budgetExceptions,
  info,
};

if (asJson) {
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
} else {
  const group = (list) => {
    const byCode = new Map();
    for (const f of list) { if (!byCode.has(f.code)) byCode.set(f.code, []); byCode.get(f.code).push(f); }
    return [...byCode.entries()];
  };
  console.log(`[check-docs] 扫描 ${report.stats.filesScanned} 份文档（必读 ${mustRead.length} / 选读 ${optionalRead.length}）+ kit 规范 ${kitStandards.length} 份；阻断 ${blocking.length}，告警 ${warnings.length}，预算例外 ${budgetExceptions.length}`);
  for (const [code, items] of group(blocking)) {
    console.log(`\n✖ ${code}（${items.length}）`);
    for (const it of items.slice(0, 12)) console.log(`  - ${it.file}${it.line ? ':' + it.line : ''} ${it.message}`);
    if (items.length > 12) console.log(`  … 另有 ${items.length - 12} 条`);
  }
  for (const [code, items] of group(warnings)) {
    console.log(`\n! ${code}（${items.length}）`);
    for (const it of items.slice(0, 12)) console.log(`  - ${it.file}${it.line ? ':' + it.line : ''} ${it.message}`);
    if (items.length > 12) console.log(`  … 另有 ${items.length - 12} 条`);
  }
  if (budgetExceptions.length) {
    console.log('\n已登记预算例外（收敛后应删除）：');
    for (const e of budgetExceptions) console.log(`  - ${e.file} ${e.actual}B / ${e.limit}B：${e.reason}`);
  }
  if (outOfScope.length) {
    const skillKit = outOfScope.filter((f) => f.startsWith('sdlc-'));
    const others = outOfScope.filter((f) => !f.startsWith('sdlc-'));
    console.log(`\n未纳入本门禁：${outOfScope.length} 份（技能与 kit ${skillKit.length} 份；其它 ${others.length} 份${others.length ? '：' + others.join('、') : ''}）`);
  }
  console.log(`\n[check-docs] ${report.ok ? 'OK' : 'FAIL'}：阻断 ${blocking.length}，告警 ${warnings.length}` + (strict && warnings.length ? '（--strict：告警计入退出码）' : ''));
}

process.exit(blocking.length || (strict && warnings.length) ? 1 : 0);
