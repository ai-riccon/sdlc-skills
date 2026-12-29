import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  DEFAULT_TASK, cleanupTemp, cloneProject, createCleanProject, findingsOf, mutateDoc, readText, removeFile,
  replaceOnce, ruleIds, runGate, writeText,
} from './helpers/sandbox.mjs';

let base;
before(() => { base = createCleanProject({ prefix: 'sdlc-lineage-base-' }); });
after(() => { if (base) cleanupTemp(base.root); });

const PRD_REL = 'docs/requirements/prd-100-auth.md';
const MOD_REL = 'docs/requirements/auth/auth-mod.md';
const ADR_REL = 'docs/design/auth/auth-adr-0001-monolith.md';
const ARCHIVE_DATE = '20261227';

function archiveRelOf(rel) {
  return `docs/.archive/${ARCHIVE_DATE}/${rel}`;
}

function archiveActive(root, rel) {
  const raw = readText(root, rel);
  const archiveRel = archiveRelOf(rel);
  writeText(root, archiveRel, raw);
  removeFile(root, rel);
  return { raw, archiveRel };
}

function withFrontmatter(raw, fields) {
  const norm = raw.replace(/\r\n/g, '\n');
  const m = norm.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) throw new Error('文档缺少 frontmatter');
  const keys = new Set(Object.keys(fields));
  const lines = m[1].split('\n').filter((l) => {
    const km = l.match(/^([^:\s][^:]*):/);
    return !(km && keys.has(km[1].trim()));
  });
  for (const [k, v] of Object.entries(fields)) {
    if (v === null || v === undefined) continue;
    lines.push(`${k}: ${v}`);
  }
  return `---\n${lines.join('\n')}\n---\n` + norm.slice(m[0].length);
}

function insertChangeMapRows(raw, rows) {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const idx = lines.findIndex((l) => l.trim() === '<!-- table:change-map -->');
  if (idx < 0) throw new Error('缺少 table:change-map 锚点');
  let sep = -1;
  for (let i = idx + 1; i < lines.length; i++) {
    if (/^\|\s*---/.test(lines[i].trim())) { sep = i; break; }
  }
  if (sep < 0) throw new Error('change-map 表缺少分隔行');
  lines.splice(sep + 1, 0, ...rows.map((r) => `| ${r.join(' | ')} |`));
  return lines.join('\n');
}

function removeChangeMapTable(raw) {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const idx = lines.findIndex((l) => l.trim() === '<!-- table:change-map -->');
  if (idx < 0) throw new Error('缺少 table:change-map 锚点');
  let i = idx + 1;
  while (i < lines.length && lines[i].trim() === '') i++;
  while (i < lines.length && lines[i].trim().startsWith('|')) i++;
  lines.splice(idx, i - idx);
  return lines.join('\n');
}

function setImpactRows(root, rows, crRel = 'docs/00-governance/changes/cr-20261223-001.md') {
  const lines = readText(root, crRel).replace(/\r\n/g, '\n').split('\n');
  const idx = lines.findIndex((l) => l.trim() === '<!-- table:change-impact -->');
  if (idx < 0) throw new Error('缺少 table:change-impact 锚点');
  let sep = -1;
  for (let i = idx + 1; i < lines.length; i++) {
    if (/^\|\s*---/.test(lines[i].trim())) { sep = i; break; }
  }
  if (sep < 0) throw new Error('change-impact 表缺少分隔行');
  let end = sep + 1;
  while (end < lines.length && lines[end].trim().startsWith('|')) end++;
  lines.splice(sep + 1, end - (sep + 1), ...rows.map((r) => `| ${r.join(' | ')} |`));
  writeText(root, crRel, lines.join('\n'));
}

function buildPrdReplacement(project, opts = {}) {
  const { root } = project;
  const raw = readText(root, PRD_REL);
  const archiveRel = archiveRelOf(PRD_REL);
  writeText(root, archiveRel, raw);
  removeFile(root, PRD_REL);
  let revised = withFrontmatter(raw, {
    version: opts.version === undefined ? 'v2.0' : opts.version,
    '原文档版本': opts.origVersion === undefined ? 'v1.0' : opts.origVersion,
    '变更来源': opts.changeSource === undefined ? 'CR-20261223-001' : opts.changeSource,
    '替代文档': opts.substitute === undefined ? archiveRel : opts.substitute,
  });
  if (opts.gbrId) revised = revised.replace('GBR-01', opts.gbrId);
  const rows = opts.changeRows === undefined
    ? [[opts.gbrId || 'GBR-01', 'v1.0', '沿用', opts.gbrId || 'GBR-01', '沿用原全局业务规则']]
    : opts.changeRows;
  if (opts.rows !== null) revised = insertChangeMapRows(revised, rows);
  if (opts.removeChangeMap) revised = removeChangeMapTable(revised);
  const newRel = `docs/requirements/prd-100-auth-revised.md`;
  writeText(root, newRel, revised);
  return { root, newRel, archiveRel };
}

test('PRD 替代版本正例：归档原 PRD + 新文件名同 code + version/原文档版本/变更来源/替代文档 + change-map 沿用行，lint 通过', () => {
  const p = cloneProject(base, 'sdlc-lineage-prd-ok-');
  const { root, newRel, archiveRel } = buildPrdReplacement(p, {
    changeRows: [['GBR-01', 'v1.0', '沿用', 'GBR-01', '沿用原全局业务规则']],
  });
  assert.ok(readText(root, archiveRel).includes('GBR-01'));
  const res = runGate(root, ['lint']);
  assert.equal(res.code, 0, res.out);
  assert.equal(findingsOf(res, 'LINEAGE-ARCHIVE-TRACE').length, 0, res.out);
  const targeted = runGate(root, ['lint', '--path', newRel]);
  assert.equal(targeted.code, 0, targeted.out);
});

test('LINEAGE-ARCHIVE-TRACE 负例：缺归档文件、未知/缺失 CR、版本缺失或相同、缺 change-map', () => {
  const noArchive = cloneProject(base, 'sdlc-lineage-p1-');
  const raw = readText(noArchive.root, PRD_REL);
  const archiveRel = archiveRelOf(PRD_REL);
  removeFile(noArchive.root, PRD_REL);
  const newRel = 'docs/requirements/prd-100-auth-revised.md';
  let revised = withFrontmatter(raw, {
    version: 'v2.0', '原文档版本': 'v1.0', '变更来源': 'CR-20261223-001', '替代文档': archiveRel,
  });
  revised = insertChangeMapRows(revised, [['GBR-01', 'v1.0', '沿用', 'GBR-01', '沿用原规则']]);
  writeText(noArchive.root, newRel, revised);
  let r = runGate(noArchive.root, ['lint', '--path', newRel]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'LINEAGE-ARCHIVE-TRACE').some((f) => /归档文件不存在/.test(f.message)), r.out);

  const badCr = cloneProject(base, 'sdlc-lineage-p2-');
  const res2 = buildPrdReplacement(badCr, { changeSource: 'CR-20261223-999' });
  r = runGate(badCr.root, ['lint', '--path', res2.newRel]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'LINEAGE-ARCHIVE-TRACE').some((f) => /CR-20261223-999/.test(f.message) && /不存在/.test(f.message)), r.out);

  const noCr = cloneProject(base, 'sdlc-lineage-p2b-');
  const res2b = buildPrdReplacement(noCr, { changeSource: null });
  r = runGate(noCr.root, ['lint', '--path', res2b.newRel]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'LINEAGE-ARCHIVE-TRACE').some((f) => /必须包含 变更来源/.test(f.message)), r.out);

  const sameVer = cloneProject(base, 'sdlc-lineage-p3-');
  const res3 = buildPrdReplacement(sameVer, { version: 'v1.0', origVersion: 'v1.0' });
  r = runGate(sameVer.root, ['lint', '--path', res3.newRel]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'LINEAGE-ARCHIVE-TRACE').some((f) => /必须不同于 原文档版本/.test(f.message)), r.out);

  const noVer = cloneProject(base, 'sdlc-lineage-p3b-');
  const res3b = buildPrdReplacement(noVer, { version: null, origVersion: 'v1.0' });
  r = runGate(noVer.root, ['lint', '--path', res3b.newRel]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'LINEAGE-ARCHIVE-TRACE').some((f) => /必须包含非空 version/.test(f.message)), r.out);

  const noMap = cloneProject(base, 'sdlc-lineage-p4-');
  const res4 = buildPrdReplacement(noMap, { removeChangeMap: true });
  r = runGate(noMap.root, ['lint', '--path', res4.newRel]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'LINEAGE-ARCHIVE-TRACE').some((f) => /缺少版本归属标注表 change-map/.test(f.message)), r.out);
});

test('LINEAGE-ARCHIVE-TRACE 负例：旧 GBR 换新号未说明、旧编号标新增', () => {
  const swapped = cloneProject(base, 'sdlc-lineage-gbr-swap-');
  const res = buildPrdReplacement(swapped, {
    gbrId: 'GBR-02',
    changeRows: [['GBR-02', 'v1.0', '新增', 'GBR-02', '新增全局规则']],
  });
  let r = runGate(swapped.root, ['lint', '--path', res.newRel]);
  assert.equal(r.code, 1, r.out);
  const ff = findingsOf(r, 'LINEAGE-ARCHIVE-TRACE');
  assert.ok(ff.some((f) => /旧归档文档结构化定义 GBR GBR-01 未在 change-map 说明/.test(f.message)), r.out);

  const oldNew = cloneProject(base, 'sdlc-lineage-old-as-new-');
  const res2 = buildPrdReplacement(oldNew, {
    changeRows: [['GBR-01', 'v1.0', '新增', 'GBR-01', '误标新增']],
  });
  r = runGate(oldNew.root, ['lint', '--path', res2.newRel]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'LINEAGE-ARCHIVE-TRACE').some((f) => /旧编号 GBR-01 不能标 新增/.test(f.message)), r.out);
});

test('LINEAGE-ARCHIVE-TRACE 负例：无结构化定义文档 change-map 空表必须报错', () => {
  const p = cloneProject(base, 'sdlc-lineage-adr-');
  const raw = readText(p.root, ADR_REL);
  const archiveRel = archiveRelOf(ADR_REL);
  writeText(p.root, archiveRel, raw);
  removeFile(p.root, ADR_REL);
  const newRel = 'docs/design/auth/auth-adr-0001-monolith-revised.md';
  const revised = withFrontmatter(raw, {
    version: 'v2.0', '原文档版本': 'v1.0', '变更来源': 'CR-20261223-001', '替代文档': archiveRel,
  });
  writeText(p.root, newRel, revised);
  const r = runGate(p.root, ['lint', '--path', newRel]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'LINEAGE-ARCHIVE-TRACE').some((f) => /change-map 变更标注表为空/.test(f.message)), r.out);
});

test('归档解析：原上游归档并出现新版本后，旧 TASK docpack verify 仍解析归档旧版本切片并通过', () => {
  const p = cloneProject(base, 'sdlc-lineage-task-');
  const raw = readText(p.root, MOD_REL);
  const archiveRel = archiveRelOf(MOD_REL);
  writeText(p.root, archiveRel, raw);
  removeFile(p.root, MOD_REL);
  const newRel = 'docs/requirements/auth/auth-mod-revised.md';
  let revised = withFrontmatter(raw, {
    version: 'v2.0', '原文档版本': 'v1.0', '变更来源': 'CR-20261223-001', '替代文档': archiveRel,
  });
  revised = insertChangeMapRows(revised, [['BR-AUTH-01-01', 'v1.0', '沿用', 'BR-AUTH-01-01', '沿用原模块规则']]);
  writeText(p.root, newRel, revised);
  setImpactRows(p.root, [
    ['MOD-AUTH', '本CR修订', '已同步', '新版本保留原编号段并在 frontmatter 写 变更来源: CR-20261223-001，change-map 标注齐全；lint 退出码 0'],
    ['PRD-100', '同级', '核对无需修改', 'PRD-100 模块清单/规则适用模块引用 MOD-AUTH 编号未变更，核验一致；lint/trace 退出码 0'],
    ['FEAT-AUTH-01', '下游', '核对无需修改', 'FEAT-AUTH-01 引用 MOD-AUTH 的 BR/FR 编号未变更，核验一致；lint/trace 退出码 0'],
    ['TD-AUTH-001', '下游', '核对无需修改', 'TD trace-map 引用的 BR-AUTH-01-01 未变更，核验一致；lint 退出码 0'],
    ['ADR-0001', '下游', '核对无需修改', 'ADR 所属模块/关联技术方案引用编号未变更，核验一致；lint 退出码 0'],
    ['v1.0.0', '下游', '核对无需修改', 'RELEASE 发布范围引用 MOD/FEAT/TR/TASK 编号未变更，核验一致；lint 退出码 0'],
    ['TASK-AUTH-02-01', '下游', '核对无需修改', '旧 TASK §2 引用原 MOD 路径并由归档旧版切片解析，固定不改写；新范围由新 TASK 承接；docpack verify 退出码 0'],
    ['docs/tasks/task-list.md', '下游', '活文档更新', '任务清单已按原 AC/TASK 编号核对，无新增/删除 AC 行，状态与证据一致；lint 退出码 0'],
  ]);

  const verify = runGate(p.root, ['docpack', 'verify', '--task', DEFAULT_TASK]);
  assert.equal(verify.code, 0, verify.out);
  assert.equal(verify.json.findings.length, 0, verify.out);
  const build = runGate(p.root, ['docpack', 'build', '--task', DEFAULT_TASK]);
  assert.equal(build.code, 0, build.out);
  const lintNew = runGate(p.root, ['lint', '--path', newRel]);
  assert.equal(lintNew.code, 0, lintNew.out);
});

test('LINEAGE 归档解析：CR 目标文档编号存在于归档文档时 trace 不误报不存在', () => {
  const p = cloneProject(base, 'sdlc-lineage-cr-archive-');
  const uiuxRel = 'docs/design/auth/auth-uiux-001-login.md';
  archiveActive(p.root, uiuxRel);
  replaceOnce(p.root, p.docs.CR, '目标文档: PRD-100', '目标文档: PRD-100, UIUX-AUTH-001');
  const r = runGate(p.root, ['trace', '--repo-root', '.']);
  assert.equal(r.code, 0, r.out);
  assert.equal(findingsOf(r, 'TRACE-GRAPH-FIELDS-ONLY').length, 0, r.out);
});

// ---------------------------------------------------------------- TASKLIST

function lintTasklist(root) {
  return runGate(root, ['lint', '--path', 'docs/tasks/task-list.md']);
}

test('TASKLIST 正例：干净项目 TASKLIST-CONSISTENCY 通过（lint 与 trace）', () => {
  const lint = runGate(base.root, ['lint']);
  assert.equal(lint.code, 0, lint.out);
  assert.equal(findingsOf(lint, 'TASKLIST-CONSISTENCY').length, 0, lint.out);
  const trace = runGate(base.root, ['trace', '--repo-root', '.']);
  assert.equal(trace.code, 0, trace.out);
  assert.equal(findingsOf(trace, 'TASKLIST-CONSISTENCY').length, 0, trace.out);
});

test('TASKLIST-CONSISTENCY 负例：漏 AC、幽灵 FEAT/FR/AC/TASK/TC', () => {
  const missing = cloneProject(base, 'sdlc-tl-missing-');
  mutateDoc(missing.root, missing.docs.TASKLIST, (raw) =>
    raw.split('\n').filter((l) => !l.startsWith('| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-01 | AC-AUTH-01-01 |')).join('\n'));
  let r = lintTasklist(missing.root);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /遗漏活动验收标准/.test(f.message) && /AC-AUTH-01-01/.test(f.message)), r.out);

  const ghost = cloneProject(base, 'sdlc-tl-ghost-');
  replaceOnce(ghost.root, ghost.docs.TASKLIST,
    '| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-01 | AC-AUTH-01-01 | TASK-AUTH-02-01 | 开发完成 | TC-AUTH-01-001 | 测试通过 | docs/tasks/auth-delivery.md；.sdlc/evidence/junit.xml |',
    '| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-99 | AC-AUTH-01-99 | TASK-AUTH-99-99 | 开发完成 | TC-AUTH-01-999 | 测试通过 | — |');
  replaceOnce(ghost.root, ghost.docs.TASKLIST,
    '| MOD-AUTH | FEAT-AUTH-01 | 1 | 1 | 1 | 1 | 已完成 | 2026-12-23 |',
    '| MOD-AUTH | FEAT-AUTH-99 | 1 | 1 | 1 | 1 | 已完成 | 2026-12-23 |');
  r = lintTasklist(ghost.root);
  assert.equal(r.code, 1, r.out);
  const gm = findingsOf(r, 'TASKLIST-CONSISTENCY').map((f) => f.message).join('\n');
  assert.match(gm, /功能需求编号 FR-AUTH-01-99 不存在/);
  assert.match(gm, /验收标准编号 AC-AUTH-01-99 不存在/);
  assert.match(gm, /TASK TASK-AUTH-99-99 不存在/);
  assert.match(gm, /TC TC-AUTH-01-999 不存在/);
  assert.match(gm, /task-progress 特性 FEAT-AUTH-99 不存在于活动 FEAT/);
});

test('TASKLIST-CONSISTENCY 负例：开发完成缺 DELIVERY、测试通过与 TC/证据/TR 事实不符', () => {
  const noDelivery = cloneProject(base, 'sdlc-tl-nodel-');
  removeFile(noDelivery.root, noDelivery.docs.DELIVERY);
  let r = lintTasklist(noDelivery.root);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /开发状态=开发完成/.test(f.message) && /无活动 DELIVERY/.test(f.message)), r.out);

  const tcFailed = cloneProject(base, 'sdlc-tl-tcfail-');
  replaceOnce(tcFailed.root, tcFailed.docs.TC, '| AC-AUTH-01-01 | 通过 |', '| AC-AUTH-01-01 | 失败 |');
  r = lintTasklist(tcFailed.root);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /TC TC-AUTH-01-001 结果为 失败/.test(f.message)), r.out);

  const tcEvidence = cloneProject(base, 'sdlc-tl-tcev-');
  replaceOnce(tcEvidence.root, tcEvidence.docs.TC, 'com.riccon.auth.CardFreezeServiceTest#freezeRejectsConsumption | .sdlc/evidence/junit.xml |',
    'com.riccon.auth.CardFreezeServiceTest#freezeRejectsConsumption | — |');
  r = lintTasklist(tcEvidence.root);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /TC TC-AUTH-01-001 证据为空或占位/.test(f.message)), r.out);

  const listEvidence = cloneProject(base, 'sdlc-tl-listev-');
  replaceOnce(listEvidence.root, listEvidence.docs.TASKLIST,
    '| 测试通过 | docs/tasks/auth-delivery.md；.sdlc/evidence/junit.xml |',
    '| 测试通过 | — |');
  r = lintTasklist(listEvidence.root);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /清单行 证据 为空或占位/.test(f.message)), r.out);

  const noTr = cloneProject(base, 'sdlc-tl-notr-');
  removeFile(noTr.root, noTr.docs.TR);
  r = lintTasklist(noTr.root);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /仓库缺少活动 TR/.test(f.message)), r.out);

  const staleStatus = cloneProject(base, 'sdlc-tl-stale-test-');
  replaceOnce(staleStatus.root, staleStatus.docs.TASKLIST,
    '| TASK-AUTH-02-01 | 开发完成 | TC-AUTH-01-001 | 测试通过 |',
    '| TASK-AUTH-02-01 | 开发完成 | TC-AUTH-01-001 | 未测试 |');
  replaceOnce(staleStatus.root, staleStatus.docs.TASKLIST,
    '| 1 | 1 | 1 | 1 | 已完成 | 2026-12-23 |',
    '| 1 | 1 | 1 | 0 | 待测试 | 2026-12-23 |');
  r = lintTasklist(staleStatus.root);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /列出的 TC 均已通过且证据完整并存在活动 TR，测试状态必须为 测试通过/.test(f.message)), r.out);
});

test('TASKLIST-CONSISTENCY 负例：进度计数/状态不一致与 task-index 双向不一致', () => {
  const count = cloneProject(base, 'sdlc-tl-count-');
  replaceOnce(count.root, count.docs.TASKLIST, '| 1 | 1 | 1 | 1 | 已完成 | 2026-12-23 |', '| 1 | 1 | 0 | 1 | 已完成 | 2026-12-23 |');
  let r = lintTasklist(count.root);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /开发完成 AC 数 不符：实际=0，应为 1/.test(f.message)), r.out);

  const status = cloneProject(base, 'sdlc-tl-status-');
  replaceOnce(status.root, status.docs.TASKLIST, '| 1 | 1 | 1 | 1 | 已完成 | 2026-12-23 |', '| 1 | 1 | 1 | 1 | 未开始 | 2026-12-23 |');
  r = lintTasklist(status.root);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /状态=未开始/.test(f.message)), r.out);

  const bidir = cloneProject(base, 'sdlc-tl-bidir-');
  replaceOnce(bidir.root, bidir.docs.TASKLIST,
    '| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-01 | AC-AUTH-01-01 | TASK-AUTH-02-01 | 开发完成 | TC-AUTH-01-001 | 测试通过 | docs/tasks/auth-delivery.md；.sdlc/evidence/junit.xml |',
    '| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-01 | AC-AUTH-01-01 | — | 未开始 | TC-AUTH-01-001 | 测试通过 | docs/tasks/auth-delivery.md；.sdlc/evidence/junit.xml |');
  replaceOnce(bidir.root, bidir.docs.TASKLIST, '| 1 | 1 | 1 | 1 | 已完成 | 2026-12-23 |', '| 1 | 1 | 0 | 1 | 已完成 | 2026-12-23 |');
  r = lintTasklist(bidir.root);
  assert.equal(r.code, 1, r.out);
  const bm = findingsOf(r, 'TASKLIST-CONSISTENCY').map((f) => f.message).join('\n');
  assert.match(bm, /task-index 任务包 TASK-AUTH-02-01 的 覆盖 AC AC-AUTH-01-01 未在 task-checklist/);
  assert.match(bm, /活动 TASK TASK-AUTH-02-01 未被任何 task-checklist 行/);

  const mapping = cloneProject(base, 'sdlc-tl-map-');
  replaceOnce(mapping.root, mapping.docs.TASKLIST,
    '| TASK-AUTH-02-01 | docs/tasks/auth-delivery.md | AC-AUTH-01-01 | FR-AUTH-01-01 | FEAT-AUTH-01 | MOD-AUTH | .sdlc/evidence/junit.xml |',
    '| TASK-AUTH-02-01 | docs/tasks/auth-delivery.md | AC-AUTH-01-01 | — | FEAT-AUTH-01 | MOD-AUTH | .sdlc/evidence/junit.xml |');
  r = lintTasklist(mapping.root);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /对应 FR 集合与覆盖 AC 推导不一致/.test(f.message)), r.out);
});

test('TASKLIST-CONSISTENCY：共享 AC 多任务时部分交付允许开发中，G5 --task 不被共享 AC 卡住', () => {
  const p = cloneProject(base, 'sdlc-tl-shared-');
  const task2Rel = 'docs/tasks/auth-task-02-02-share.md';
  writeText(p.root, task2Rel, [
    '---', 'code: TASK-AUTH-02-02', 'template_version: v4.0', 'version: v1.0', 'title: 共享 AC 第二任务', '---', '',
    '# 共享 AC 第二任务', '',
  ].join('\n'));
  // TC 尚未执行，避免“TC 已通过却仍写未测试”的事实冲突
  replaceOnce(p.root, p.docs.TC,
    '| AC-AUTH-01-01 | 通过 | com.riccon.auth.CardFreezeServiceTest#freezeRejectsConsumption | .sdlc/evidence/junit.xml |',
    '| AC-AUTH-01-01 | 未执行 | com.riccon.auth.CardFreezeServiceTest#freezeRejectsConsumption | — |');
  replaceOnce(p.root, p.docs.TASKLIST,
    '| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-01 | AC-AUTH-01-01 | TASK-AUTH-02-01 | 开发完成 | TC-AUTH-01-001 | 测试通过 | docs/tasks/auth-delivery.md；.sdlc/evidence/junit.xml |',
    '| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-01 | AC-AUTH-01-01 | TASK-AUTH-02-01、TASK-AUTH-02-02 | 开发中 | TC-AUTH-01-001 | 未测试 | docs/tasks/auth-delivery.md |');
  replaceOnce(p.root, p.docs.TASKLIST,
    '| MOD-AUTH | FEAT-AUTH-01 | 1 | 1 | 1 | 1 | 已完成 | 2026-12-23 |',
    '| MOD-AUTH | FEAT-AUTH-01 | 1 | 1 | 0 | 0 | 开发中 | 2026-12-23 |');
  mutateDoc(p.root, p.docs.TASKLIST, (raw) => raw.replace(
    '| TASK-AUTH-02-01 | docs/tasks/auth-delivery.md | AC-AUTH-01-01 | FR-AUTH-01-01 | FEAT-AUTH-01 | MOD-AUTH | .sdlc/evidence/junit.xml |',
    '| TASK-AUTH-02-01 | docs/tasks/auth-delivery.md | AC-AUTH-01-01 | FR-AUTH-01-01 | FEAT-AUTH-01 | MOD-AUTH | .sdlc/evidence/junit.xml |\n| TASK-AUTH-02-02 | — | AC-AUTH-01-01 | FR-AUTH-01-01 | FEAT-AUTH-01 | MOD-AUTH | — |',
  ).replace(
    '| 1 | [TASK-AUTH-02-01](auth-task-02-01-freeze.md) | 无 | 无 | 无前置依赖；可直接调度单个 Agent 完成任务包实现、自测与门禁验证 |',
    '| 1 | [TASK-AUTH-02-01](auth-task-02-01-freeze.md) | 无 | 无 | 无前置依赖；可直接调度单个 Agent 完成任务包实现、自测与门禁验证 |\n| 2 | TASK-AUTH-02-02 | 无 | 无 | 共享 AC 第二任务；在第一任务后串行调度 |',
  ));
  const lint = lintTasklist(p.root);
  assert.equal(lint.code, 0, lint.out);
  const g5 = runGate(p.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 0, g5.out);

  // 若共享 AC 行误标 开发完成 而第二任务尚无 DELIVERY，必须报错
  const bad = cloneProject({ ...p, root: p.root }, 'sdlc-tl-shared-bad-');
  replaceOnce(bad.root, bad.docs.TASKLIST,
    '| TASK-AUTH-02-01、TASK-AUTH-02-02 | 开发中 |',
    '| TASK-AUTH-02-01、TASK-AUTH-02-02 | 开发完成 |');
  const badLint = lintTasklist(bad.root);
  assert.equal(badLint.code, 1, badLint.out);
  assert.ok(findingsOf(badLint, 'TASKLIST-CONSISTENCY').some((f) => /TASK-AUTH-02-02 缺失\/不存在或无活动 DELIVERY/.test(f.message)), badLint.out);

  // 若第二任务也交付，则全部列出 TASK 已交付，清单必须标 开发完成
  const allDelivered = cloneProject(p, 'sdlc-tl-shared-all-');
  writeText(allDelivered.root, 'docs/tasks/auth-task-02-02-delivery.md', [
    '---', 'title: 第二任务交付说明', 'template_version: v4.0', 'version: v1.0',
    '任务包: TASK-AUTH-02-02', '提交范围: src/main/java/auth/ShareHandler.java', '---', '',
  ].join('\n'));
  const stillDoing = lintTasklist(allDelivered.root);
  assert.equal(stillDoing.code, 1, stillDoing.out);
  assert.ok(findingsOf(stillDoing, 'TASKLIST-CONSISTENCY').some((f) => /列出的 TASK 均已存在活动 DELIVERY，开发状态必须为 开发完成/.test(f.message)), stillDoing.out);
});

test('TASKLIST 与任务包同目录：同目录嵌套单清单通过；根清单与嵌套任务包不匹配被拦截', () => {
  const okProj = cloneProject(base, 'sdlc-tl-colocated-');
  const taskRel = 'docs/tasks/auth-task-02-01-freeze.md';
  const nestedTask = 'docs/tasks/auth/auth-task-02-01-freeze.md';
  const nestedList = 'docs/tasks/auth/task-list.md';
  writeText(okProj.root, nestedTask, readText(okProj.root, taskRel));
  removeFile(okProj.root, taskRel);
  writeText(okProj.root, nestedList, readText(okProj.root, okProj.docs.TASKLIST));
  removeFile(okProj.root, okProj.docs.TASKLIST);
  // 调度表链接使用相对同目录任务包的文件名，移动后无需修改即可解析
  const ok = runGate(okProj.root, ['lint', '--path', nestedList]);
  assert.equal(ok.code, 0, ok.out);
  assert.equal(findingsOf(ok, 'TASKLIST-CONSISTENCY').length, 0, ok.out);

  const badProj = cloneProject(base, 'sdlc-tl-not-colocated-');
  writeText(badProj.root, nestedTask, readText(badProj.root, taskRel));
  removeFile(badProj.root, taskRel);
  const bad = runGate(badProj.root, ['lint', '--path', badProj.docs.TASKLIST]);
  assert.equal(bad.code, 1, bad.out);
  assert.ok(findingsOf(bad, 'TASKLIST-CONSISTENCY').some((f) => /任务清单应与任务包同目录/.test(f.message)), bad.out);
});

test('TASKLIST-CONSISTENCY 负例：task-order 缺行、依赖/并行不实、顺序不连续、调度说明占位', () => {
  const missing = cloneProject(base, 'sdlc-tl-order-missing-');
  mutateDoc(missing.root, missing.docs.TASKLIST, (raw) => raw.split('\n').filter((l) => !l.startsWith('| 1 | [TASK-AUTH-02-01]')).join('\n'));
  let r = lintTasklist(missing.root);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /task-order 表为空/.test(f.message)), r.out);

  const deps = cloneProject(base, 'sdlc-tl-order-deps-');
  replaceOnce(deps.root, deps.docs.TASKLIST,
    '| 1 | [TASK-AUTH-02-01](auth-task-02-01-freeze.md) | 无 | 无 |',
    '| 1 | [TASK-AUTH-02-01](auth-task-02-01-freeze.md) | TASK-AUTH-02-01 | 无 |');
  r = lintTasklist(deps.root);
  assert.equal(r.code, 1, r.out);
  const dm = findingsOf(r, 'TASKLIST-CONSISTENCY').map((f) => f.message).join('\n');
  assert.match(dm, /无 blocked_by 依赖，依赖任务 应写 无/);
  assert.match(dm, /不得指向自身/);

  const parallel = cloneProject(base, 'sdlc-tl-order-par-');
  replaceOnce(parallel.root, parallel.docs.TASKLIST,
    '| 1 | [TASK-AUTH-02-01](auth-task-02-01-freeze.md) | 无 | 无 |',
    '| 1 | [TASK-AUTH-02-01](auth-task-02-01-freeze.md) | 无 | TASK-AUTH-02-01 |');
  r = lintTasklist(parallel.root);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /单独执行顺序 1，可并行任务 应写 无/.test(f.message)), r.out);

  const order = cloneProject(base, 'sdlc-tl-order-gap-');
  replaceOnce(order.root, order.docs.TASKLIST,
    '| 1 | [TASK-AUTH-02-01](auth-task-02-01-freeze.md) | 无 | 无 |',
    '| 2 | [TASK-AUTH-02-01](auth-task-02-01-freeze.md) | 无 | 无 |');
  r = lintTasklist(order.root);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /执行顺序 须从 1 开始连续编号/.test(f.message)), r.out);

  const placeholder = cloneProject(base, 'sdlc-tl-order-note-');
  replaceOnce(placeholder.root, placeholder.docs.TASKLIST,
    '| 无前置依赖；可直接调度单个 Agent 完成任务包实现、自测与门禁验证 |',
    '| 待补充 |');
  r = lintTasklist(placeholder.root);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /调度说明 不得为空或占位/.test(f.message)), r.out);
});

function makeParallelTasklistProject(prefix, opts = {}) {
  const p = cloneProject(base, prefix);
  const { root } = p;
  const task2Rel = 'docs/tasks/auth-task-02-02-share.md';
  const task2Code = 'TASK-AUTH-02-02';
  const writeScope = opts.writeScope || ['src/main/java/share/**', 'src/test/java/share/**'];
  const docScope = opts.docScope || ['docs/design/share/**'];
  const blockedBy = opts.blockedBy || [];
  if (opts.task1DocScope) {
    replaceOnce(root, p.docs.TASK,
      'doc_scope:\n  - docs/tasks/**',
      ['doc_scope:', ...opts.task1DocScope.map((g) => `  - ${g}`)].join('\n'));
  }
  const fm = [
    '---',
    `code: ${task2Code}`,
    'template_version: v4.0',
    'version: v1.0',
    'title: 同序并行写域测试任务',
    'write_scope:',
    ...writeScope.map((g) => `  - "${g}"`),
    'doc_scope:',
    ...docScope.map((g) => `  - "${g}"`),
    ...(blockedBy.length ? ['blocked_by:', ...blockedBy.map((t) => `  - ${t}`)] : []),
    '---',
    '',
    '# 同序并行写域测试任务',
    '',
  ].join('\n');
  writeText(root, task2Rel, fm);
  // TC 尚未执行，且第二任务尚未交付：共享 AC 行须为 开发中/未测试
  replaceOnce(root, p.docs.TC,
    '| AC-AUTH-01-01 | 通过 | com.riccon.auth.CardFreezeServiceTest#freezeRejectsConsumption | .sdlc/evidence/junit.xml |',
    '| AC-AUTH-01-01 | 未执行 | com.riccon.auth.CardFreezeServiceTest#freezeRejectsConsumption | — |');
  replaceOnce(root, p.docs.TASKLIST,
    '| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-01 | AC-AUTH-01-01 | TASK-AUTH-02-01 | 开发完成 | TC-AUTH-01-001 | 测试通过 | docs/tasks/auth-delivery.md；.sdlc/evidence/junit.xml |',
    '| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-01 | AC-AUTH-01-01 | TASK-AUTH-02-01、TASK-AUTH-02-02 | 开发中 | TC-AUTH-01-001 | 未测试 | docs/tasks/auth-delivery.md |');
  replaceOnce(root, p.docs.TASKLIST,
    '| MOD-AUTH | FEAT-AUTH-01 | 1 | 1 | 1 | 1 | 已完成 | 2026-12-23 |',
    '| MOD-AUTH | FEAT-AUTH-01 | 1 | 1 | 0 | 0 | 开发中 | 2026-12-23 |');
  mutateDoc(root, p.docs.TASKLIST, (raw) => {
    let next = raw.replace(
      '| TASK-AUTH-02-01 | docs/tasks/auth-delivery.md | AC-AUTH-01-01 | FR-AUTH-01-01 | FEAT-AUTH-01 | MOD-AUTH | .sdlc/evidence/junit.xml |',
      '| TASK-AUTH-02-01 | docs/tasks/auth-delivery.md | AC-AUTH-01-01 | FR-AUTH-01-01 | FEAT-AUTH-01 | MOD-AUTH | .sdlc/evidence/junit.xml |\n| TASK-AUTH-02-02 | — | AC-AUTH-01-01 | FR-AUTH-01-01 | FEAT-AUTH-01 | MOD-AUTH | — |');
    const orderRow1 = '| 1 | [TASK-AUTH-02-01](auth-task-02-01-freeze.md) | 无 | 无 | 无前置依赖；可直接调度单个 Agent 完成任务包实现、自测与门禁验证 |';
    if (opts.order2) {
      const deps = blockedBy.length ? blockedBy.join('、') : '无';
      next = next.replace(orderRow1,
        `${orderRow1}\n| 2 | TASK-AUTH-02-02 | ${deps} | 无 | 顺序执行第二任务；共享 AC 待后续实现 |`);
    } else {
      next = next.replace(orderRow1,
        '| 1 | [TASK-AUTH-02-01](auth-task-02-01-freeze.md) | 无 | TASK-AUTH-02-02 | 同序并行两个任务，写域互不重叠 |\n| 1 | TASK-AUTH-02-02 | 无 | TASK-AUTH-02-01 | 同序并行第二任务，写域互不重叠 |');
    }
    return next;
  });
  return { ...p, task2Rel, task2Code };
}

test('TASKLIST-CONSISTENCY 并行写域：同序互不重叠通过；write_scope/doc_scope 重叠被拦截并提示串行化', () => {
  const ok = makeParallelTasklistProject('sdlc-tl-overlap-ok-');
  let r = lintTasklist(ok.root);
  assert.equal(r.code, 0, r.out);
  assert.equal(findingsOf(r, 'TASKLIST-CONSISTENCY').length, 0, r.out);

  const writeOverlap = makeParallelTasklistProject('sdlc-tl-overlap-write-', {
    writeScope: ['src/main/java/auth/**', 'src/test/java/share/**'],
  });
  r = lintTasklist(writeOverlap.root);
  assert.equal(r.code, 1, r.out);
  const writeFindings = findingsOf(r, 'TASKLIST-CONSISTENCY').filter((f) => /写域重叠/.test(f.message));
  assert.equal(writeFindings.length, 1, r.out);
  assert.match(writeFindings[0].message, /TASK-AUTH-02-01/);
  assert.match(writeFindings[0].message, /TASK-AUTH-02-02/);
  assert.match(writeFindings[0].message, /write_scope/);
  assert.match(writeFindings[0].message, /src\/main\/java\/auth\/\*\*/);
  assert.match(writeFindings[0].message, /互不重叠/);
  assert.match(writeFindings[0].message, /blocked_by/);
  assert.match(writeFindings[0].message, /调整执行顺序/);
  assert.match(writeFindings[0].message, /拆分/);
  const rawLines = readText(writeOverlap.root, writeOverlap.docs.TASKLIST).replace(/\r\n/g, '\n').split('\n');
  const expectedLine = rawLines.findIndex((l) => l.startsWith('| 1 | [TASK-AUTH-02-01]')) + 1;
  assert.ok(expectedLine > 0);
  assert.equal(writeFindings[0].line, expectedLine);

  // 字面路径被另一任务 glob 匹配同样判定为重叠
  const literalOverlap = makeParallelTasklistProject('sdlc-tl-overlap-literal-', {
    writeScope: ['src/main/java/auth/CardFreezeHandler.java'],
  });
  r = lintTasklist(literalOverlap.root);
  assert.equal(r.code, 1, r.out);
  const literalFindings = findingsOf(r, 'TASKLIST-CONSISTENCY').filter((f) => /写域重叠/.test(f.message));
  assert.equal(literalFindings.length, 1, r.out);
  assert.match(literalFindings[0].message, /src\/main\/java\/auth\/CardFreezeHandler\.java/);
  assert.match(literalFindings[0].message, /src\/main\/java\/auth\/\*\*/);

  const docOverlap = makeParallelTasklistProject('sdlc-tl-overlap-doc-', {
    docScope: ['docs/tasks/other/**'],
  });
  r = lintTasklist(docOverlap.root);
  assert.equal(r.code, 1, r.out);
  const docFindings = findingsOf(r, 'TASKLIST-CONSISTENCY').filter((f) => /写域重叠/.test(f.message));
  assert.equal(docFindings.length, 1, r.out);
  assert.match(docFindings[0].message, /TASK-AUTH-02-01/);
  assert.match(docFindings[0].message, /TASK-AUTH-02-02/);
  assert.match(docFindings[0].message, /doc_scope/);
  assert.match(docFindings[0].message, /docs\/tasks\/\*\*/);
  assert.match(docFindings[0].message, /docs\/tasks\/other\/\*\*/);
  assert.match(docFindings[0].message, /互不重叠/);
  assert.match(docFindings[0].message, /blocked_by/);
});

test('TASKLIST-CONSISTENCY 并行写域：同序任务共享活文档 task-list.md/追溯矩阵允许，共享非活文档仍拦截', () => {
  const liveOk = makeParallelTasklistProject('sdlc-tl-overlap-live-', {
    task1DocScope: [
      'docs/tasks/task-list.md',
      'docs/tasks/auth-delivery.md',
      'docs/tasks/auth-task-02-01-freeze.md',
    ],
    docScope: [
      'docs/tasks/task-list.md',
      'docs/tasks/auth-task-02-02-delivery.md',
      'docs/tasks/auth-task-02-02-share.md',
    ],
  });
  let r = lintTasklist(liveOk.root);
  assert.equal(r.code, 0, r.out);
  assert.equal(findingsOf(r, 'TASKLIST-CONSISTENCY').length, 0, r.out);

  // 活文档模式（task-list-*.md、traceability-matrix.md、traceability-*.md、traceability/**）均允许共享
  const livePatterns = makeParallelTasklistProject('sdlc-tl-overlap-live2-', {
    task1DocScope: [
      'docs/tasks/task-list-*.md',
      'docs/tasks/task-list-auth.md',
      'docs/00-governance/traceability-matrix.md',
      'docs/00-governance/traceability-*.md',
      'docs/00-governance/traceability/**',
      'docs/tasks/auth-delivery.md',
    ],
    docScope: [
      'docs/tasks/task-list-*.md',
      'docs/tasks/task-list-auth.md',
      'docs/00-governance/traceability-matrix.md',
      'docs/00-governance/traceability-*.md',
      'docs/00-governance/traceability/auth/traceability-matrix.md',
      'docs/tasks/auth-task-02-02-delivery.md',
    ],
  });
  r = lintTasklist(livePatterns.root);
  assert.equal(r.code, 0, r.out);
  assert.equal(findingsOf(r, 'TASKLIST-CONSISTENCY').length, 0, r.out);

  // 共享活文档豁免不掩盖同一 doc_scope 中的非活文档重叠
  const sharedNonLive = makeParallelTasklistProject('sdlc-tl-overlap-shared-', {
    task1DocScope: ['docs/tasks/task-list.md', 'docs/tasks/shared-notes.md', 'docs/tasks/auth-delivery.md'],
    docScope: ['docs/tasks/task-list.md', 'docs/tasks/shared-notes.md', 'docs/tasks/auth-task-02-02-delivery.md'],
  });
  r = lintTasklist(sharedNonLive.root);
  assert.equal(r.code, 1, r.out);
  const sharedFindings = findingsOf(r, 'TASKLIST-CONSISTENCY').filter((f) => /写域重叠/.test(f.message));
  assert.equal(sharedFindings.length, 1, r.out);
  assert.match(sharedFindings[0].message, /TASK-AUTH-02-01/);
  assert.match(sharedFindings[0].message, /TASK-AUTH-02-02/);
  assert.match(sharedFindings[0].message, /doc_scope/);
  assert.match(sharedFindings[0].message, /docs\/tasks\/shared-notes\.md/);
  assert.doesNotMatch(sharedFindings[0].message, /docs\/tasks\/task-list\.md/);

  // 宽泛 glob（同时覆盖非活文档）不因包含活文档而整体忽略
  const broad = makeParallelTasklistProject('sdlc-tl-overlap-broad-', {
    task1DocScope: ['docs/tasks/**'],
    docScope: ['docs/tasks/task-list.md', 'docs/tasks/auth-task-02-02-delivery.md'],
  });
  r = lintTasklist(broad.root);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /写域重叠/.test(f.message) && /doc_scope/.test(f.message)), r.out);
});

test('TASKLIST-CONSISTENCY 并行写域：不同执行顺序或 blocked_by 顺序递增时允许写域重叠', () => {
  const sequential = makeParallelTasklistProject('sdlc-tl-overlap-seq-', {
    order2: true,
    writeScope: ['src/main/java/auth/**', 'src/test/java/auth/**'],
    docScope: ['docs/tasks/**'],
  });
  let r = lintTasklist(sequential.root);
  assert.equal(r.code, 0, r.out);
  assert.equal(findingsOf(r, 'TASKLIST-CONSISTENCY').length, 0, r.out);

  const blocked = makeParallelTasklistProject('sdlc-tl-overlap-blocked-', {
    order2: true,
    blockedBy: ['TASK-AUTH-02-01'],
    writeScope: ['src/main/java/auth/**', 'src/test/java/auth/**'],
    docScope: ['docs/tasks/**'],
  });
  r = lintTasklist(blocked.root);
  assert.equal(r.code, 0, r.out);
  assert.equal(findingsOf(r, 'TASKLIST-CONSISTENCY').length, 0, r.out);
});

test('trace 命令同样暴露 TASKLIST-CONSISTENCY 与 LINEAGE-ARCHIVE-TRACE', () => {
  const p = cloneProject(base, 'sdlc-tl-trace-');
  replaceOnce(p.root, p.docs.TASKLIST,
    '| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-01 | AC-AUTH-01-01 | TASK-AUTH-02-01 | 开发完成 | TC-AUTH-01-001 | 测试通过 | docs/tasks/auth-delivery.md；.sdlc/evidence/junit.xml |',
    '| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-01 | AC-AUTH-01-99 | TASK-AUTH-02-01 | 开发完成 | TC-AUTH-01-001 | 测试通过 | docs/tasks/auth-delivery.md；.sdlc/evidence/junit.xml |');
  const r = runGate(p.root, ['trace', '--repo-root', '.']);
  assert.equal(r.code, 1, r.out);
  assert.ok(ruleIds(r).includes('TASKLIST-CONSISTENCY'), r.out);
});
