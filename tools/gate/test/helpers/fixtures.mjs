/**
 * sdlc-skills 2.0 测试共享夹具库（L1–L4、变异测试与 Golden Eval 共用）。
 * 原则：
 * 1) 沙箱一律通过真实 install-kit.ps1 -Action init 初始化在系统临时目录创建，绝不触碰仓库外真实 ~/.agents/skills 或下游主工作区。
 * 2) 干净基线中的 status=effective 文档全部来自真实 review-pack → review-submit → approveDocument 签发链（测试沙箱内，signer 取自临时 owners.yaml）。
 * 3) 规则单元测试断言 rule_id 命中（绝不只看 exitCode），正例要求目标 rule_id 0 findings。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');
export const KIT_ROOT = path.join(REPO_ROOT, 'sdlc-install', 'assets', 'kit');
export const INSTALL_KIT_PS1 = path.join(REPO_ROOT, 'sdlc-install', 'scripts', 'install-kit.ps1');
export const INSTALL_PS1 = path.join(REPO_ROOT, 'install.ps1');
export const DIST_GATE = path.join(REPO_ROOT, 'tools', 'gate', 'dist', 'sdlc-gate.cjs');
export const DIST_CONTEXT = path.join(REPO_ROOT, 'tools', 'gate', 'dist', 'sdlc-context.cjs');
export const DIST_LIB = path.join(REPO_ROOT, 'tools', 'gate', 'dist', 'sdlc-lib.cjs');

const require = createRequire(import.meta.url);
export const LIB = require(DIST_LIB);

const codegenMod = await import(pathToFileURL(path.join(REPO_ROOT, 'tools', 'codegen', 'generate.mjs')).href);
const templatesMod = await import(pathToFileURL(path.join(REPO_ROOT, 'tools', 'codegen', 'lib', 'templates.mjs')).href);
export const loadContracts = codegenMod.loadContracts;
export const renderTemplateMarkdown = templatesMod.renderTemplateMarkdown;
export const SAMPLE_PLACEMENT = templatesMod.SAMPLE_PLACEMENT;

let _contracts = null;
export function contracts() {
  if (!_contracts) _contracts = loadContracts(REPO_ROOT);
  return _contracts;
}

export const TODAY_ISO = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
})();

export function writeFileEnsured(abs, content) {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
}

export function readText(abs) {
  return fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
}

const trackedDirs = new Set();
let cleanupRegistered = false;
export function trackDir(dir) {
  trackedDirs.add(path.resolve(dir));
  if (!cleanupRegistered) {
    cleanupRegistered = true;
    process.on('exit', () => {
      for (const d of trackedDirs) {
        try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 2 }); } catch { /* best-effort */ }
      }
    });
  }
  return dir;
}

export function runPwshFile(scriptPath, args) {
  const r = spawnSync('pwsh', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return { code: r.status ?? -1, stdout: r.stdout || '', stderr: r.stderr || '', out: (r.stdout || '') + (r.stderr || '') };
}

export function runCli(repoRoot, args, { bundle = path.join(path.resolve(repoRoot), 'docs/00-governance/scripts/sdlc-gate.cjs'), json = true, env = process.env } = {}) {
  const targetBundle = fs.existsSync(bundle) ? bundle : DIST_GATE;
  const fullArgs = [targetBundle, ...args, '--repo-root', path.resolve(repoRoot)];
  if (json && !args.includes('--json')) fullArgs.push('--json');
  const r = spawnSync(process.execPath, fullArgs, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, cwd: repoRoot, env });
  let parsed = null;
  if (json) {
    try { parsed = JSON.parse(r.stdout); } catch { /* non-JSON on early arg errors */ }
  }
  return { code: r.status ?? -1, json: parsed, stdout: r.stdout || '', stderr: r.stderr || '' };
}

export function initKitSandbox({ prefix = 'sdlc-fix-', legacy = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  trackDir(root);
  const init = runPwshFile(INSTALL_KIT_PS1, ['-Action', 'init', '-ProjectRoot', root]);
  if (init.code !== 0) {
    throw new Error(`install-kit init 失败（exit=${init.code}）:\n${init.out.slice(-3000)}`);
  }
  if (legacy) {
    // 兼容旧规则测试：显式 legacy opt-out（strict:false + 非空 strict_reason）——新项目默认 strict:true。
    writeFileEnsured(path.join(root, '.sdlc/config.yaml'), [
      '# 测试夹具：显式 legacy 逃生口（用于保留非严格历史文档兼容行为测试）',
      'strict: false',
      'strict_reason: "legacy test fixture explicit opt-out"',
      '',
    ].join('\n'));
    writeOwnersAndRoles(root);
  }
  return root;
}

/** 干净默认安装沙箱：保留 install-kit init 生成的 strict:true 配置，不写 owners.yaml / actors.yaml。 */
export function initCleanStrictSandbox({ prefix = 'sdlc-strict-default-' } = {}) {
  return initKitSandbox({ prefix, legacy: false });
}

export function writeOwnersAndRoles(root) {
  writeFileEnsured(path.join(root, '.sdlc/owners.yaml'), [
    'owners:',
    '  - id: wangfang',
    '    name: 王芳',
    '  - id: zhaomin',
    '    name: 赵敏',
    '  - id: sunmin',
    '    name: 孙敏',
    '  - id: licon',
    '    name: 李聪',
    '',
  ].join('\n'));
  writeFileEnsured(path.join(root, '.sdlc/roles.yaml'), [
    'roles:',
    '  - 安全管理员',
    '  - 普通用户',
    '  - 系统管理员',
    '  - 审计员',
    '  - 持卡人',
    '  - 客服人员',
    '',
  ].join('\n'));
}

export function renderDoc(type, opts = {}) {
  // fillGuidance 默认 true：夹具文档代表「已填写」的干净基线（模板填写指引句式会被 v3.0.0 的 DOC-FILLER-ZERO 拦截）；
  // 需要刻意保留模板指引以测试填充句检测时，显式传 { fillGuidance: false }。
  const raw = renderTemplateMarkdown(type, contracts(), { fillGuidance: true, ...opts });
  const rel = opts.rel || SAMPLE_PLACEMENT[type].relPath;
  return { type, raw, rel, absRel: rel.replace(/\//g, path.sep) };
}

export function writeDoc(root, type, opts = {}) {
  const doc = renderDoc(type, opts);
  const abs = path.join(root, doc.rel);
  writeFileEnsured(abs, doc.raw);
  return { ...doc, abs };
}

export function makeCritic(pack, opts = {}) {
  const rubricIds = (pack.rubric_set || []).map((r) => r.id);
  const defaultItems = rubricIds.map((id) => ({
    rule_id: id,
    subject_id: opts.subjectId || pack.target_code,
    verdict: 'pass',
    severity: 'P2',
    evidence: [{ file: pack.target_path, anchor: id }],
    reason: `独立核对 review-pack 上游切片与目标正文后，未发现违反 ${id} 细则的实据`,
  }));
  const items = opts.items ? [...opts.items] : defaultItems;
  // Ensure reviewed_rubrics + items cover all 6 rubrics (submitReview requires full 6-rubric coverage)
  const reviewed = opts.reviewedRubrics || rubricIds;
  const covered = new Set([...reviewed, ...items.map((i) => i.rule_id)]);
  for (const id of rubricIds) {
    if (!covered.has(id)) items.push(defaultItems.find((d) => d.rule_id === id));
  }
  return {
    review_id: opts.reviewId || `REV-${TODAY_ISO.replace(/-/g, '')}-900`,
    target_code: pack.target_code,
    target_content_sha256: pack.target_content_sha256,
    review_mode: pack.review_mode || 'independent',
    reviewer_agent_model: opts.reviewer || 'isolated-critic-golden-model',
    reviewed_rubrics: reviewed,
    items,
    verdict_summary: opts.verdictSummary !== undefined ? opts.verdictSummary : 'pass',
  };
}

/**
 * 在测试沙箱内执行真实七步链的评审与签发段（review-pack → review-submit → approve）。
 * 仅用于隔离临时测试目录，测试数据明确标注 synthetic/test sandbox。
 */
export function runReviewAndApprove(root, rel, opts = {}) {
  const reviewer = opts.reviewer || 'isolated-critic-golden-model';
  const signer = opts.signer || '王芳';
  const packRes = LIB.buildReviewPack({
    repoRoot: root,
    target: rel,
    mode: opts.mode || 'independent',
    reviewerModel: reviewer,
    bump: opts.bump,
    skipKitLock: true,
  });
  if (!packRes.ok || !packRes.pack) {
    return { ok: false, stage: 'review-pack', packRes, pack: packRes.pack || null };
  }
  const pack = packRes.pack;
  const critic = opts.critic ? opts.critic(pack) : makeCritic(pack, { reviewer, items: opts.criticItems, verdictSummary: opts.criticSummary });
  const criticDir = path.join(root, '.sdlc');
  fs.mkdirSync(criticDir, { recursive: true });
  const criticFile = path.join(criticDir, `test-critic-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.json`);
  fs.writeFileSync(criticFile, JSON.stringify(critic, null, 2), 'utf8');
  const subRes = LIB.submitReview({
    repoRoot: root,
    target: rel,
    rubricFile: criticFile,
    reviewer,
    bump: opts.bump,
    skipKitLock: true,
  });
  if (opts.skipApprove) return { ok: subRes.ok, stage: 'review-submit', pack, packRes, subRes, reviewFile: subRes.reviewFile };
  if (!subRes.ok) return { ok: false, stage: 'review-submit', pack, packRes, subRes };
  const appRes = LIB.approveDocument({ repoRoot: root, file: rel, signer, skipKitLock: true });
  return { ok: appRes.ok, stage: 'approve', pack, packRes, subRes, appRes, reviewFile: subRes.reviewFile };
}

export function findReviewDocInRepo(root, targetCode) {
  const dir = path.join(root, 'docs/00-governance/reviews');
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md').map((f) => path.join(dir, f)).sort();
  for (const f of files.reverse()) {
    const raw = readText(f);
    if (raw.includes(targetCode) && raw.includes('sdlc-review-result')) return { abs: f, rel: path.relative(root, f).replace(/\\/g, '/'), raw };
  }
  return null;
}

/**
 * 将种子追溯矩阵改造为结构合规、检查项结论齐备的干净状态（不伪造任何上游编号）。
 * 主表行默认给 1 行 FEAT-AUTH-01（状态=开发中，不触发 TR/发布强校验）。
 */
export function cleanMatrixRaw({ mainRows = null, checkVerdict = '是' } = {}) {
  const kitMatrix = readText(path.join(KIT_ROOT, 'docs/00-governance/traceability-matrix.md'));
  let raw = kitMatrix.replace(/\| 按追溯主表与受管文档证据核对 \| 待填 \|/g, `| 按追溯主表与受管文档证据核对 | ${checkVerdict} |`);
  const rows = mainRows !== null ? mainRows : [
    ['MOD-AUTH', 'FEAT-AUTH-01', 'FR-AUTH-01-01', 'BR-AUTH-01-01', 'AC-AUTH-01-01', 'TD-AUTH-001', 'API-AUTH-001', '—', 'TASK-AUTH-02-01', '—', 'TC-AUTH-01-001', '—', '—', '—', '开发中', 'docs/requirements/auth/auth-feat-01-login.md'],
  ];
  if (rows.length) {
    const sep = '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |';
    const body = rows.map((r) => `| ${r.join(' | ')} |`).join('\n');
    raw = raw.replace(sep, `${sep}\n${body}`);
  }
  return raw;
}

let _unitBase = null;
let _unitBaseInfo = null;

/**
 * L2/L4 共享的“全绿已签发基线”沙箱（只构建一次）：
 * - PRD-100 / MOD-AUTH / FEAT-AUTH-01 / TD-AUTH-001 / API-AUTH-001 全部经真实签发链 status=effective
 * - OpenAPI 契约文件落盘 docs/design/auth/auth-api-001-card.openapi.yaml
 * - TASK-AUTH-02-01 通过 docpack build 生成（上游 MOD-AUTH 已生效）
 * - TC-AUTH-01-001 关联 AC-AUTH-01-01
 * - 追溯矩阵结构合规、17 检查项结论=是、主表含 FEAT-AUTH-01
 */
export function getUnitBase() {
  if (_unitBase) return _unitBaseInfo;
  const root = initKitSandbox({ prefix: 'sdlc-unit-base-' });
  writeDoc(root, 'PRD');
  writeDoc(root, 'MOD');
  writeDoc(root, 'FEAT');
  writeDoc(root, 'TD');
  writeDoc(root, 'API');
  writeDoc(root, 'DB');
  writeDoc(root, 'UIUX');
  fs.copyFileSync(path.join(root, 'docs/00-governance/templates/openapi-skeleton.yaml'), path.join(root, 'docs/design/auth/auth-api-001-card.openapi.yaml'));

  const rels = {
    PRD: SAMPLE_PLACEMENT.PRD.relPath,
    MOD: SAMPLE_PLACEMENT.MOD.relPath,
    FEAT: SAMPLE_PLACEMENT.FEAT.relPath,
    TD: SAMPLE_PLACEMENT.TD.relPath,
    API: SAMPLE_PLACEMENT.API.relPath,
    DB: SAMPLE_PLACEMENT.DB.relPath,
    UIUX: SAMPLE_PLACEMENT.UIUX.relPath,
    TASK: SAMPLE_PLACEMENT.TASK.relPath,
    TC: SAMPLE_PLACEMENT.TC.relPath,
    MATRIX: 'docs/00-governance/traceability-matrix.md',
    OPENAPI: 'docs/design/auth/auth-api-001-card.openapi.yaml',
  };
  for (const key of ['PRD', 'MOD', 'FEAT', 'TD', 'API']) {
    const r = runReviewAndApprove(root, rels[key]);
    if (!r.ok) {
      throw new Error(`unitBase 基线签发失败于 ${key}: stage=${r.stage}\n${JSON.stringify(r.appRes || r.subRes || r.packRes, null, 2).slice(0, 5000)}`);
    }
  }
  const taskPath = writeDoc(root, 'TASK');
  const dp = runCli(root, ['docpack', 'build', '--path', rels.TASK]);
  if (dp.code !== 0) throw new Error(`unitBase docpack build 失败: ${dp.stdout}\n${dp.stderr}`);
  writeDoc(root, 'TC');
  writeFileEnsured(path.join(root, rels.MATRIX), cleanMatrixRaw());

  const baseLint = LIB.runGate({ repoRoot: root, command: 'lint', skipKitLock: true });
  const baseLintErrs = baseLint.findings.filter((f) => f.severity === 'error');
  if (baseLintErrs.length > 0) {
    throw new Error(`unitBase 基线 lint 非全绿:\n${baseLintErrs.map((f) => `${f.rule_id} ${f.file}: ${f.message}`).join('\n')}`);
  }
  const matrixRaw = readText(path.join(root, rels.MATRIX));
  const openapiRaw = readText(path.join(root, rels.OPENAPI));
  const docsRaw = {};
  for (const [k, rel] of Object.entries(rels)) {
    if (k === 'MATRIX' || k === 'OPENAPI') continue;
    docsRaw[k] = readText(path.join(root, rel));
  }
  // A real REVIEW report generated by submitReview for FEAT (used for LINT-REVIEW-REPORT positive baseline)
  const reviewDoc = findReviewDocInRepo(root, 'FEAT-AUTH-01');
  // 干净 git 基线：exec scope 在非 git 环境必须 fail-closed，正例夹具需要真实可确认的干净工作区。
  for (const args of [
    ['init', '-q'],
    ['config', 'user.email', 'fixture@local'],
    ['config', 'user.name', 'fixture'],
    ['config', 'core.autocrlf', 'false'],
    ['add', '-A'],
    ['commit', '-q', '-m', 'unit-base baseline'],
  ]) {
    const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`unitBase git ${args.join(' ')} 失败：${r.stderr || r.stdout}`);
  }
  _unitBase = root;
  _unitBaseInfo = { root, rels, docsRaw, matrixRaw, openapiRaw, reviewDoc, taskPath };
  return _unitBaseInfo;
}

/**
 * 在 UNIT_BASE 上通过内存 filesOverride 执行指定规则子集（不改动基线磁盘文件）。
 */
export function runOnBase(spec = {}) {
  const base = getUnitBase();
  const filesOverride = new Map();
  if (spec.overlay) {
    for (const [rel, content] of Object.entries(spec.overlay)) {
      if (content === null) continue;
      const abs = path.isAbsolute(rel) ? rel : path.join(base.root, rel);
      filesOverride.set(abs, content);
    }
  }
  const command = spec.command || (spec.families && !spec.families.includes('lint') ? (spec.families.includes('trace') ? 'trace' : 'exec') : 'lint');
  const res = LIB.runGate({
    repoRoot: base.root,
    command,
    families: spec.families,
    paths: spec.paths,
    rules: spec.rules,
    excludeRules: spec.excludeRules,
    junit: spec.junit,
    openapi: spec.openapi,
    branch: spec.branch,
    task: spec.task,
    changedFiles: spec.changedFiles,
    failOnWarn: Boolean(spec.failOnWarn),
    skipKitLock: spec.skipKitLock !== undefined ? spec.skipKitLock : true,
    callerPackVersion: spec.callerPackVersion,
    requireKitManifest: spec.requireKitManifest,
    execAction: spec.execAction,
    base: spec.base,
    filesOverride: filesOverride.size ? filesOverride : undefined,
  });
  return res;
}

export function findingsByRule(res, ruleId) {
  return (res.findings || []).filter((f) => f.rule_id === ruleId);
}

/**
 * 替换 Markdown 指定 H2 章节内容（保持标题行不变）。
 */
export function replaceSectionBody(raw, h2Title, newBody) {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const startIdx = lines.findIndex((l) => l.trim() === `## ${h2Title}`);
  if (startIdx < 0) throw new Error(`未找到章节 ## ${h2Title}`);
  let endIdx = lines.length;
  for (let i = startIdx + 1; i < lines.length; i++) {
    if (lines[i].startsWith('## ')) { endIdx = i; break; }
  }
  const out = [...lines.slice(0, startIdx + 1), '', ...newBody.split('\n'), '', ...lines.slice(endIdx)];
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

/**
 * 纯切片替换（绝不使用 JS 字符串 replace 的 $ 特殊展开，绝不静默空替换）。
 * 要求 search 精确出现 expectedCount 次（默认 1 次），否则抛错。
 */
export function mustReplace(raw, search, replacement, expectedCount = 1) {
  const s = String(raw);
  let count = 0;
  let idx = 0;
  while ((idx = s.indexOf(search, idx)) !== -1) {
    count++;
    idx += search.length;
  }
  if (count !== expectedCount) {
    throw new Error(`mustReplace 匹配数不符：期望 ${expectedCount} 次，实际 ${count} 次，search=${JSON.stringify(search.slice(0, 120))}`);
  }
  if (count === 0) return s;
  const first = s.indexOf(search);
  return s.slice(0, first) + replacement + s.slice(first + search.length);
}

/**
 * 替换 YAML frontmatter 顶层简单字段值（仅测试用轻量替换，支持标量或 JSON flow 数组）。
 */
export function setFrontmatterField(raw, key, value) {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  if (lines[0].trim() !== '---') throw new Error('缺少 YAML frontmatter');
  const end = lines.indexOf('---', 1);
  if (end < 0) throw new Error('YAML frontmatter 未闭合');
  const prefix = `${key}:`;
  const idx = lines.findIndex((l, i) => i > 0 && i < end && l.startsWith(prefix));
  const rendered = typeof value === 'string' && /^[\w./:-]+$/.test(value) ? value : (typeof value === 'string' && !value.startsWith('[') && !value.startsWith('{') ? JSON.stringify(value) : JSON.stringify(value));
  if (idx >= 0) lines[idx] = `${prefix} ${rendered}`;
  else lines.splice(end, 0, `${prefix} ${rendered}`);
  return lines.join('\n');
}

/** 按前缀或正则精确替换唯一一行（匹配数 != 1 立即抛错，杜绝静默空替换） */
export function replaceLine(raw, prefixOrRe, newLine) {
  const lines = String(raw).replace(/\r\n/g, '\n').split('\n');
  const matched = [];
  lines.forEach((l, i) => {
    const ok = prefixOrRe instanceof RegExp ? prefixOrRe.test(l) : l.startsWith(prefixOrRe);
    if (ok) matched.push(i);
  });
  if (matched.length !== 1) {
    throw new Error(`replaceLine 期望唯一匹配行，实际 ${matched.length} 行：pattern=${String(prefixOrRe)}`);
  }
  lines[matched[0]] = typeof newLine === 'function' ? newLine(lines[matched[0]]) : newLine;
  return lines.join('\n');
}

/** 在两个标记之间（闭区间含尾标记）的片段内执行 mustReplace */
export function mutateInBlock(raw, startMarker, endMarker, search, replacement, expectedCount = 1) {
  const s = String(raw);
  const b = s.indexOf(startMarker);
  if (b < 0) throw new Error(`mutateInBlock 未找到起始标记：${startMarker}`);
  const e0 = s.indexOf(endMarker, b + startMarker.length);
  if (e0 < 0) throw new Error(`mutateInBlock 未找到结束标记：${endMarker}`);
  const e = e0 + endMarker.length;
  const inner = mustReplace(s.slice(b, e), search, replacement, expectedCount);
  return s.slice(0, b) + inner + s.slice(e);
}

/** 在指定 H2 章节末尾追加一段文本（不改变 H2 序列） */
export function appendToSectionBody(raw, h2Title, addition) {
  const lines = String(raw).replace(/\r\n/g, '\n').split('\n');
  const startIdx = lines.findIndex((l) => l.trim() === `## ${h2Title}`);
  if (startIdx < 0) throw new Error(`appendToSectionBody 未找到章节：## ${h2Title}`);
  let endIdx = lines.length;
  for (let i = startIdx + 1; i < lines.length; i++) {
    if (lines[i].startsWith('## ')) { endIdx = i; break; }
  }
  return [...lines.slice(0, endIdx), '', addition, ''].concat(lines.slice(endIdx)).join('\n');
}

export function splitTableLine(line) {
  const t = String(line).trim();
  if (!t.startsWith('|') || !t.endsWith('|')) throw new Error(`非 Markdown 表格行：${line}`);
  const parts = t.slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim());
  return parts;
}

function locateAnchorTable(lines, anchor) {
  const anchorIdx = lines.findIndex((l) => l.trim() === `<!-- table:${anchor} -->`);
  if (anchorIdx < 0) throw new Error(`未找到表锚点 <!-- table:${anchor} -->`);
  let headerIdx = -1;
  for (let i = anchorIdx + 1; i < lines.length; i++) {
    const t = lines[i].trim();
    if (t.startsWith('## ') || t.startsWith('<!-- table:')) break;
    if (t.startsWith('|') && t.endsWith('|')) { headerIdx = i; break; }
  }
  if (headerIdx < 0 || headerIdx + 1 >= lines.length) throw new Error(`锚点 ${anchor} 后未找到表格`);
  const headers = splitTableLine(lines[headerIdx]).map((h) => h.replace(/[（(].*$/, '').trim());
  let lastRowIdx = headerIdx + 1;
  while (lastRowIdx + 1 < lines.length) {
    const t = lines[lastRowIdx + 1].trim();
    if (t.startsWith('|') && t.endsWith('|')) lastRowIdx++;
    else break;
  }
  return { anchorIdx, headerIdx, lastRowIdx, headers, dataStartIdx: headerIdx + 2 };
}

function buildTableRow(cellsRaw) {
  const cells = cellsRaw.map((c) => String(c ?? '').replace(/\|/g, '\\|'));
  return `| ${cells.join(' | ')} |`;
}

export function mutateTableCell(raw, anchor, rowIndex, headerName, newVal) {
  const lines = String(raw).replace(/\r\n/g, '\n').split('\n');
  const { headers, dataStartIdx } = locateAnchorTable(lines, anchor);
  const ci = headers.indexOf(headerName);
  if (ci < 0) throw new Error(`表 ${anchor} 缺少列【${headerName}】，实际列=${headers.join(',')}`);
  const ri = dataStartIdx + rowIndex;
  if (ri > locateAnchorTable(lines, anchor).lastRowIdx) throw new Error(`表 ${anchor} 行号 ${rowIndex} 超出数据行范围`);
  const cells = splitTableLine(lines[ri]);
  cells[ci] = String(newVal ?? '').replace(/\|/g, '\\|');
  lines[ri] = buildTableRow(cells);
  return lines.join('\n');
}

export function getTableCell(raw, anchor, rowIndex, headerName) {
  const lines = String(raw).replace(/\r\n/g, '\n').split('\n');
  const { headers, dataStartIdx } = locateAnchorTable(lines, anchor);
  const ci = headers.indexOf(headerName);
  if (ci < 0) throw new Error(`表 ${anchor} 缺少列【${headerName}】`);
  return splitTableLine(lines[dataStartIdx + rowIndex])[ci];
}

export function appendTableRow(raw, anchor, cellsRaw) {
  const lines = String(raw).replace(/\r\n/g, '\n').split('\n');
  const loc = locateAnchorTable(lines, anchor);
  if (cellsRaw.length !== loc.headers.length) {
    throw new Error(`appendTableRow 列数不符：表 ${anchor} 需要 ${loc.headers.length} 列，收到 ${cellsRaw.length} 列（headers=${loc.headers.join(',')}）`);
  }
  lines.splice(loc.lastRowIdx + 1, 0, buildTableRow(cellsRaw));
  return lines.join('\n');
}

export function removeTableRow(raw, anchor, rowIndex) {
  const lines = String(raw).replace(/\r\n/g, '\n').split('\n');
  const loc = locateAnchorTable(lines, anchor);
  const ri = loc.dataStartIdx + rowIndex;
  if (ri > loc.lastRowIdx) throw new Error(`removeTableRow 行号越界：${rowIndex}`);
  lines.splice(ri, 1);
  return lines.join('\n');
}

export function removeFrontmatterBlock(raw, key) {
  const lines = String(raw).replace(/\r\n/g, '\n').split('\n');
  const end = lines.indexOf('---', 1);
  const hits = [];
  for (let i = 1; i < end; i++) if (lines[i].startsWith(`${key}:`)) hits.push(i);
  if (hits.length !== 1) throw new Error(`removeFrontmatterBlock 键 ${key} 匹配 ${hits.length} 次`);
  let delEnd = hits[0] + 1;
  while (delEnd < end && /^[ \t]+/.test(lines[delEnd])) delEnd++;
  lines.splice(hits[0], delEnd - hits[0]);
  return lines.join('\n');
}

export function setFrontmatterNestedField(raw, parentKey, subKey, value) {
  const lines = String(raw).replace(/\r\n/g, '\n').split('\n');
  const end = lines.indexOf('---', 1);
  const pIdx = lines.findIndex((l, i) => i > 0 && i < end && l.startsWith(`${parentKey}:`));
  if (pIdx < 0) throw new Error(`setFrontmatterNestedField 未找到父键 ${parentKey}`);
  let found = -1;
  for (let i = pIdx + 1; i < end; i++) {
    if (lines[i] && !/^[ \t]/.test(lines[i])) break;
    if (lines[i].startsWith(`  ${subKey}:`)) { found = i; break; }
  }
  if (found < 0) throw new Error(`setFrontmatterNestedField 未找到 ${parentKey}.${subKey}`);
  const rendered = typeof value === 'string' && /^[A-Za-z0-9_.\/-]+$/.test(value) ? value : (typeof value === 'string' ? JSON.stringify(value) : JSON.stringify(value));
  lines[found] = `  ${subKey}: ${rendered}`;
  return lines.join('\n');
}
