import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TASK, cleanupTemp, cloneProject, createCleanProject, findingsOf, mutateDoc, readText,
  removeFile, renderDoc, replaceOnce, ruleIds, runGate, submitPass, writeDoc, writeText,
} from './helpers/sandbox.mjs';

let base;
before(() => { base = createCleanProject({ prefix: 'sdlc-sharding-base-' }); });
after(() => { if (base) cleanupTemp(base.root); });

const ROOT_TASKLIST = 'docs/tasks/task-list.md';
const MATRIX_REL = 'docs/00-governance/traceability-matrix.md';
const SHARD_TL_A = 'docs/tasks/auth/task-list.md';
const SHARD_TL_B = 'docs/tasks/auth/task-list-release-r1.md';
const SHARD_MATRIX = 'docs/00-governance/traceability/auth/traceability-matrix.md';

function upsertFrontmatter(raw, fields) {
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

function clearTableRows(raw, anchor) {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const a = lines.findIndex((l) => l.trim() === `<!-- table:${anchor} -->`);
  if (a < 0) throw new Error(`缺少 table:${anchor}`);
  let sep = -1;
  for (let i = a + 1; i < lines.length; i++) {
    if (/^\|\s*---/.test(lines[i].trim())) { sep = i; break; }
  }
  if (sep < 0) throw new Error(`table:${anchor} 缺少分隔行`);
  let end = sep + 1;
  while (end < lines.length && lines[end].trim().startsWith('|')) end++;
  lines.splice(sep + 1, end - (sep + 1));
  return lines.join('\n');
}

function addOverviewIndex(raw, rows) {
  const table = [
    '### 分片索引', '',
    '<!-- table:task-list-index -->', '',
    '| 清单范围 | 清单路径 | 类型 | 特性数 | AC 总数 | 开发完成 AC 数 | 测试通过 AC 数 | 状态 | 最近更新 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map((r) => `| ${r.join(' | ')} |`),
    '',
  ].join('\n');
  const marker = '## 4. 需求开发与测试清单';
  const idx = raw.indexOf(marker);
  if (idx < 0) throw new Error('缺少 §3');
  return raw.slice(0, idx) + table + '\n' + raw.slice(idx);
}

function addIndexRow(raw, anchor, cells) {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const a = lines.findIndex((l) => l.trim() === `<!-- table:${anchor} -->`);
  if (a < 0) throw new Error(`缺少 table:${anchor}`);
  let sep = -1;
  for (let i = a + 1; i < lines.length; i++) {
    if (/^\|\s*---/.test(lines[i].trim())) { sep = i; break; }
  }
  if (sep < 0) throw new Error(`table:${anchor} 缺少分隔行`);
  lines.splice(sep + 1, 0, `| ${cells.join(' | ')} |`);
  return lines.join('\n');
}

function makeShardedTasklistProject(prefix = 'sdlc-sharding-tl-') {
  const p = cloneProject(base, prefix);
  const { root } = p;
  const baseRaw = readText(root, ROOT_TASKLIST);

  // TASK-AUTH-02-01 与明细分片同目录（docs/tasks/auth/）
  const task1Old = 'docs/tasks/auth-task-02-01-freeze.md';
  const task1New = 'docs/tasks/auth/auth-task-02-01-freeze.md';
  writeText(root, task1New, readText(root, task1Old));
  removeFile(root, task1Old);
  const task1Pass = submitPass(root, task1New, { name: 'pass-task1-moved.json' });
  if (task1Pass.code !== 0) throw new Error(`sharding TASK-AUTH-02-01 迁移后 Critic 记录失败：${task1Pass.out}`);

  // 明细分片 A 复用原单清单（FEAT-AUTH-01 / TASK-AUTH-02-01）
  writeText(root, SHARD_TL_A, baseRaw);

  // 明细分片 B 覆盖 FEAT-AUTH-02 / TASK-AUTH-02-02
  let shardB = baseRaw
    .replaceAll('FEAT-AUTH-01', 'FEAT-AUTH-02')
    .replaceAll('FR-AUTH-01-01', 'FR-AUTH-02-01')
    .replaceAll('AC-AUTH-01-01', 'AC-AUTH-02-01')
    .replaceAll('TASK-AUTH-02-01', 'TASK-AUTH-02-02')
    .replaceAll('auth-task-02-01-freeze.md', 'auth-task-02-02-freeze.md')
    .replaceAll('TC-AUTH-01-001', 'TC-AUTH-02-001')
    .replaceAll('docs/tasks/auth-delivery.md', 'docs/tasks/auth/auth-task-02-02-delivery.md');
  shardB = upsertFrontmatter(shardB, { title: '账户模块任务清单（发布 r1 分片）' });
  writeText(root, SHARD_TL_B, shardB);

  // 根总览：清单模式: 总览 + 四张必需表空表 + task-list-index
  let overview = upsertFrontmatter(baseRaw, { 清单模式: '总览' });
  overview = clearTableRows(overview, 'task-order');
  overview = clearTableRows(overview, 'task-progress');
  overview = clearTableRows(overview, 'task-checklist');
  overview = clearTableRows(overview, 'task-index');
  overview = addOverviewIndex(overview, [
    ['账户认证', SHARD_TL_A, '域', '1', '1', '1', '1', '已完成', '2026-12-23'],
    ['账户认证发布 r1', SHARD_TL_B, '发布', '1', '1', '1', '1', '已完成', '2026-12-23'],
  ]);
  writeText(root, ROOT_TASKLIST, overview);

  // FEAT-AUTH-02
  let featRaw = renderDoc('FEAT', {
    placementOverrides: { code: 'FEAT-AUTH-02', title: '账户冻结特性二' },
    fmOverrides: { 所属模块: 'MOD-AUTH' },
  });
  featRaw = featRaw
    .replaceAll('FR-AUTH-01-01', 'FR-AUTH-02-01')
    .replaceAll('AC-AUTH-01-01', 'AC-AUTH-02-01')
    .replaceAll('FEAT-AUTH-01', 'FEAT-AUTH-02');
  writeText(root, 'docs/requirements/auth/auth-feat-02-freeze.md', featRaw);

  // TASK-AUTH-02-02 + DELIVERY + TC
  const task2Rel = 'docs/tasks/auth/auth-task-02-02-freeze.md';
  writeDoc(root, 'TASK', {
    rel: task2Rel,
    placementOverrides: { code: 'TASK-AUTH-02-02', title: '账户冻结特性二实现任务包' },
    fmOverrides: { 所属特性: 'FEAT-AUTH-02', 所属模块: 'MOD-AUTH' },
  });
  writeDoc(root, 'DELIVERY', {
    rel: 'docs/tasks/auth/auth-task-02-02-delivery.md',
    placementOverrides: { title: '账户冻结特性二交付说明' },
    fmOverrides: { 任务包: 'TASK-AUTH-02-02', 提交范围: 'src/main/java/auth/Freeze2Handler.java' },
  });
  let tcRaw = renderDoc('TC', {
    placementOverrides: { title: '账户冻结特性二测试用例集' },
    fmOverrides: { 特性: 'FEAT-AUTH-02', 被测版本: 'v1.0.0' },
  });
  tcRaw = tcRaw
    .replaceAll('TC-AUTH-01-001', 'TC-AUTH-02-001')
    .replaceAll('AC-AUTH-01-01', 'AC-AUTH-02-01')
    .replace('| 未执行 | com.riccon.auth.CardFreezeServiceTest#freezeRejectsConsumption | — |',
      '| 通过 | com.riccon.auth.CardFreezeServiceTest#freezeRejectsConsumption | .sdlc/evidence/junit.xml |');
  writeText(root, 'docs/testing/auth/auth-feat-02-test-cases.md', tcRaw);

  // 追溯矩阵增加 FEAT-AUTH-02 行（单根矩阵，用于 TASKLIST 分片测试）
  const row1 = '| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-01 | BR-AUTH-01-01 | AC-AUTH-01-01 | TD-AUTH-001 | API-AUTH-001 | DB-AUTH-001 | TASK-AUTH-02-01 | commit:abc1234 | TC-AUTH-01-001 | TR-AUTH-v1.0.0 | — | v1.0.0 | 已上线 | docs/testing/auth/auth-tr-v1.0.0.md |';
  const row2 = '| MOD-AUTH | FEAT-AUTH-02 | FR-AUTH-02-01 | BR-AUTH-01-01 | AC-AUTH-02-01 | TD-AUTH-001 | API-AUTH-001 | DB-AUTH-001 | TASK-AUTH-02-02 | commit:def5678 | TC-AUTH-02-001 | TR-AUTH-v1.0.0 | — | — | 已验收 | docs/testing/auth/auth-tr-v1.0.0.md |';
  mutateDoc(root, MATRIX_REL, (raw) => {
    if (!raw.includes(row1)) throw new Error('追溯矩阵缺少默认行');
    return raw.replace(row1, `${row1}\n${row2}`);
  });

  const build = runGate(root, ['docpack', 'build', '--task', 'TASK-AUTH-02-02']);
  if (build.code !== 0) throw new Error(`TASK-AUTH-02-02 docpack build 失败：${build.out}`);
  for (const [rel, name] of [[task2Rel, 'pass-task2.json'], ['docs/testing/auth/auth-feat-02-test-cases.md', 'pass-tc2.json']]) {
    const pass = submitPass(root, rel, { name });
    if (pass.code !== 0) throw new Error(`sharding 新交付物 Critic 记录失败（${rel}）：${pass.out}`);
  }
  return p;
}

function makeMatrixShardProject(prefix = 'sdlc-sharding-mx-', { duplicateInRoot = false } = {}) {
  const p = cloneProject(base, prefix);
  const { root } = p;
  const raw = readText(root, MATRIX_REL).replace(/\r\n/g, '\n');
  const lines = raw.split('\n');
  const mainRowIdx = lines.findIndex((l) => l.startsWith('| MOD-AUTH | FEAT-AUTH-01 |'));
  const mainRow = mainRowIdx >= 0 ? lines[mainRowIdx] : '';
  if (!mainRow) throw new Error('根矩阵缺少默认主表数据行');
  const anchorIdx = lines.findIndex((l) => l.trim() === '<!-- table:traceability-main -->');
  if (anchorIdx < 0) throw new Error('根矩阵缺少 traceability-main 锚点');
  const headerLine = lines.slice(anchorIdx + 1).find((l) => l.trim().startsWith('|'));
  const sepIdx = lines.findIndex((l, i) => i > anchorIdx && /^\|\s*---/.test(l.trim()));
  const sepLine = sepIdx >= 0 ? lines[sepIdx] : '';
  if (!headerLine || !sepLine) throw new Error('根矩阵缺少主表表头/分隔行');

  const rootLines = lines.slice();
  if (!duplicateInRoot) rootLines.splice(mainRowIdx, 1);
  let rootRaw = rootLines.join('\n');
  rootRaw = addIndexRow(rootRaw, 'traceability-index', [
    '账户认证', SHARD_MATRIX, '域', '1', '已完成', '2026-12-23',
  ]);
  writeText(root, MATRIX_REL, rootRaw);

  const shardRaw = [
    '# 追溯矩阵分片（账户认证）', '',
    '<!-- table:traceability-main -->', '',
    headerLine, sepLine, mainRow, '',
  ].join('\n');
  writeText(root, SHARD_MATRIX, shardRaw);
  return p;
}

// ---------------------------------------------------------------- TASKLIST sharding

test('TASKLIST 分片正例：根总览 + 2 个明细分片覆盖多 FEAT/多 TASK，lint/trace/G3/G5/G6 通过', () => {
  const p = makeShardedTasklistProject();
  const lint = runGate(p.root, ['lint']);
  assert.equal(lint.code, 0, lint.out);
  assert.equal(findingsOf(lint, 'TASKLIST-CONSISTENCY').length, 0, lint.out);
  const rootText = readText(p.root, ROOT_TASKLIST);
  assert.match(rootText, /^清单模式: 总览$/m);
  assert.ok(rootText.includes('<!-- table:task-list-index -->'));

  const trace = runGate(p.root, ['trace', '--repo-root', '.']);
  assert.equal(trace.code, 0, trace.out);
  assert.equal(findingsOf(trace, 'TASKLIST-CONSISTENCY').length, 0, trace.out);

  const g3 = runGate(p.root, ['stage-check', '--phase', 'G3']);
  assert.equal(g3.code, 0, g3.out);
  const g5 = runGate(p.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 0, g5.out);
  const g6 = runGate(p.root, ['stage-check', '--phase', 'G6']);
  assert.equal(g6.code, 0, g6.out);
});

test('TASKLIST 分片负例：总览索引漏列/幽灵/计数不符/状态日期非法/缺索引表', () => {
  const missingRow = cloneProject(makeShardedTasklistProject('sdlc-sharding-tl-miss-'), 'sdlc-sharding-tl-miss2-');
  mutateDoc(missingRow.root, ROOT_TASKLIST, (raw) => raw.split('\n').filter((l) => !l.startsWith(`| 账户认证发布 r1 | ${SHARD_TL_B} |`)).join('\n'));
  let r = runGate(missingRow.root, ['lint', '--path', ROOT_TASKLIST]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /task-list-index 遗漏明细分片/.test(f.message) && f.message.includes(SHARD_TL_B)), r.out);

  const ghost = cloneProject(makeShardedTasklistProject('sdlc-sharding-tl-ghost-'), 'sdlc-sharding-tl-ghost2-');
  replaceOnce(ghost.root, ROOT_TASKLIST,
    `| 账户认证发布 r1 | ${SHARD_TL_B} |`,
    '| 账户认证发布 r1 | docs/tasks/auth/missing-task-list.md |');
  r = runGate(ghost.root, ['lint', '--path', ROOT_TASKLIST]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /清单路径不存在或不是活动明细分片/.test(f.message) && f.message.includes('missing-task-list.md')), r.out);

  const count = cloneProject(makeShardedTasklistProject('sdlc-sharding-tl-count-'), 'sdlc-sharding-tl-count2-');
  replaceOnce(count.root, ROOT_TASKLIST,
    `| 账户认证 | ${SHARD_TL_A} | 域 | 1 | 1 | 1 | 1 | 已完成 | 2026-12-23 |`,
    `| 账户认证 | ${SHARD_TL_A} | 域 | 2 | 1 | 1 | 1 | 已完成 | 2026-12-23 |`);
  r = runGate(count.root, ['lint', '--path', ROOT_TASKLIST]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /的 特性数 不符：实际=2，应为 1/.test(f.message)), r.out);

  const statusDate = cloneProject(makeShardedTasklistProject('sdlc-sharding-tl-sd-'), 'sdlc-sharding-tl-sd2-');
  replaceOnce(statusDate.root, ROOT_TASKLIST,
    `| 账户认证 | ${SHARD_TL_A} | 域 | 1 | 1 | 1 | 1 | 已完成 | 2026-12-23 |`,
    `| 账户认证 | ${SHARD_TL_A} | 域 | 1 | 1 | 1 | 1 | 进行中 | 2026/12/23 |`);
  r = runGate(statusDate.root, ['lint', '--path', ROOT_TASKLIST]);
  assert.equal(r.code, 1, r.out);
  const sdMsgs = findingsOf(r, 'TASKLIST-CONSISTENCY').map((f) => f.message).join('\n');
  assert.match(sdMsgs, /状态=进行中 与计数不符/);
  assert.match(sdMsgs, /最近更新 必须为 YYYY-MM-DD 日期/);

  const noIndex = cloneProject(makeShardedTasklistProject('sdlc-sharding-tl-noidx-'), 'sdlc-sharding-tl-noidx2-');
  replaceOnce(noIndex.root, ROOT_TASKLIST, '<!-- table:task-list-index -->\n', '');
  r = runGate(noIndex.root, ['lint', '--path', ROOT_TASKLIST]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /总览模式缺少明细分片索引表/.test(f.message)), r.out);
});

test('TASKLIST 分片负例：跨分片重复 FEAT/AC/TASK、漏活动 FEAT/AC/TASK、分片缺 FEAT progress', () => {
  const dupFeat = cloneProject(makeShardedTasklistProject('sdlc-sharding-tl-df-'), 'sdlc-sharding-tl-df2-');
  replaceOnce(dupFeat.root, SHARD_TL_B,
    '| MOD-AUTH | FEAT-AUTH-02 | 1 | 1 | 1 | 1 | 已完成 | 2026-12-23 |',
    '| MOD-AUTH | FEAT-AUTH-01 | 1 | 1 | 1 | 1 | 已完成 | 2026-12-23 |');
  let r = runGate(dupFeat.root, ['lint', '--path', ROOT_TASKLIST]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /跨分片重复 FEAT FEAT-AUTH-01/.test(f.message)), r.out);

  const dupAc = cloneProject(makeShardedTasklistProject('sdlc-sharding-tl-da-'), 'sdlc-sharding-tl-da2-');
  replaceOnce(dupAc.root, SHARD_TL_B,
    '| MOD-AUTH | FEAT-AUTH-02 | FR-AUTH-02-01 | AC-AUTH-02-01 | TASK-AUTH-02-02 | 开发完成 | TC-AUTH-02-001 | 测试通过 | docs/tasks/auth/auth-task-02-02-delivery.md；.sdlc/evidence/junit.xml |',
    '| MOD-AUTH | FEAT-AUTH-02 | FR-AUTH-02-01 | AC-AUTH-01-01 | TASK-AUTH-02-02 | 开发完成 | TC-AUTH-02-001 | 测试通过 | docs/tasks/auth/auth-task-02-02-delivery.md；.sdlc/evidence/junit.xml |');
  r = runGate(dupAc.root, ['lint', '--path', ROOT_TASKLIST]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /跨分片重复 AC AC-AUTH-01-01/.test(f.message)), r.out);

  const dupTask = cloneProject(makeShardedTasklistProject('sdlc-sharding-tl-dt-'), 'sdlc-sharding-tl-dt2-');
  replaceOnce(dupTask.root, SHARD_TL_B,
    '| TASK-AUTH-02-02 | docs/tasks/auth/auth-task-02-02-delivery.md | AC-AUTH-02-01 | FR-AUTH-02-01 | FEAT-AUTH-02 | MOD-AUTH | .sdlc/evidence/junit.xml |',
    '| TASK-AUTH-02-01 | docs/tasks/auth/auth-task-02-02-delivery.md | AC-AUTH-02-01 | FR-AUTH-02-01 | FEAT-AUTH-02 | MOD-AUTH | .sdlc/evidence/junit.xml |');
  r = runGate(dupTask.root, ['lint', '--path', ROOT_TASKLIST]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /跨分片重复 TASK TASK-AUTH-02-01/.test(f.message)), r.out);

  const missing = cloneProject(makeShardedTasklistProject('sdlc-sharding-tl-misscov-'), 'sdlc-sharding-tl-misscov2-');
  removeFile(missing.root, SHARD_TL_B);
  r = runGate(missing.root, ['lint', '--path', ROOT_TASKLIST]);
  assert.equal(r.code, 1, r.out);
  const mm = findingsOf(r, 'TASKLIST-CONSISTENCY').map((f) => f.message).join('\n');
  assert.match(mm, /明细分片遗漏活动特性/);
  assert.match(mm, /FEAT-AUTH-02/);
  assert.match(mm, /遗漏活动验收标准/);
  assert.match(mm, /AC-AUTH-02-01/);
  assert.match(mm, /遗漏活动 TASK/);
  assert.match(mm, /TASK-AUTH-02-02/);

  const noProgress = cloneProject(makeShardedTasklistProject('sdlc-sharding-tl-noprog-'), 'sdlc-sharding-tl-noprog2-');
  replaceOnce(noProgress.root, SHARD_TL_B,
    '| MOD-AUTH | FEAT-AUTH-02 | 1 | 1 | 1 | 1 | 已完成 | 2026-12-23 |\n',
    '');
  r = runGate(noProgress.root, ['lint', '--path', ROOT_TASKLIST]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /task-progress 缺少活动特性行：FEAT-AUTH-02/.test(f.message)), r.out);
});

test('TASKLIST 分片负例：总览当明细、非根声明总览、多清单无总览根', () => {
  const overviewAsDetail = cloneProject(base, 'sdlc-sharding-tl-ovdet-');
  mutateDoc(overviewAsDetail.root, ROOT_TASKLIST, (raw) => upsertFrontmatter(raw, { 清单模式: '总览' }));
  let r = runGate(overviewAsDetail.root, ['lint', '--path', ROOT_TASKLIST]);
  assert.equal(r.code, 1, r.out);
  const om = findingsOf(r, 'TASKLIST-CONSISTENCY').map((f) => f.message).join('\n');
  assert.match(om, /总览模式根清单 task-checklist 必须为空表/);
  assert.match(om, /总览模式缺少明细分片索引表/);

  const nonRootOverview = cloneProject(makeShardedTasklistProject('sdlc-sharding-tl-nrov-'), 'sdlc-sharding-tl-nrov2-');
  mutateDoc(nonRootOverview.root, SHARD_TL_A, (raw) => upsertFrontmatter(raw, { 清单模式: '总览' }));
  r = runGate(nonRootOverview.root, ['lint', '--path', ROOT_TASKLIST]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /仅根 docs\/tasks\/task-list\.md 允许 清单模式: 总览/.test(f.message)), r.out);

  const multiNoRoot = cloneProject(base, 'sdlc-sharding-tl-multi-');
  writeText(multiNoRoot.root, 'docs/tasks/auth/task-list-auth.md', readText(multiNoRoot.root, ROOT_TASKLIST));
  r = runGate(multiNoRoot.root, ['lint', '--path', ROOT_TASKLIST]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /存在多个 TASKLIST 文档但根清单未设置 清单模式: 总览/.test(f.message)), r.out);
});

// ---------------------------------------------------------------- Traceability matrix sharding

test('追溯矩阵分片正例：根 17 项检查/空主表 + 分片索引 + 分片主表，trace 通过', () => {
  const p = makeMatrixShardProject();
  const res = runGate(p.root, ['trace', '--repo-root', '.']);
  assert.equal(res.code, 0, res.out);
  assert.equal(res.json.findings.length, 0, res.out);
  const lint = runGate(p.root, ['lint']);
  assert.equal(lint.code, 0, lint.out);
});

test('追溯矩阵分片负例：索引漏列/幽灵/计数、FEAT 重复、分片未覆盖 FEAT、17 项缺失', () => {
  const missing = cloneProject(makeMatrixShardProject('sdlc-sharding-mx-miss-'), 'sdlc-sharding-mx-miss2-');
  mutateDoc(missing.root, MATRIX_REL, (raw) => raw.split('\n').filter((l) => !l.startsWith(`| 账户认证 | ${SHARD_MATRIX} |`)).join('\n'));
  let r = runGate(missing.root, ['trace', '--repo-root', '.']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TRACE-ORPHAN-MATRIX').some((f) => /traceability-index 遗漏矩阵分片/.test(f.message) && f.message.includes(SHARD_MATRIX)), r.out);

  const ghost = cloneProject(makeMatrixShardProject('sdlc-sharding-mx-ghost-'), 'sdlc-sharding-mx-ghost2-');
  mutateDoc(ghost.root, MATRIX_REL, (raw) => addIndexRow(raw, 'traceability-index', [
    '幽灵分片', 'docs/00-governance/traceability/ghost/traceability-matrix.md', '域', '1', '已完成', '2026-12-23',
  ]));
  r = runGate(ghost.root, ['trace', '--repo-root', '.']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TRACE-ORPHAN-MATRIX').some((f) => /矩阵路径不存在或不是活动矩阵分片/.test(f.message) && f.message.includes('ghost/traceability-matrix.md')), r.out);

  const count = cloneProject(makeMatrixShardProject('sdlc-sharding-mx-count-'), 'sdlc-sharding-mx-count2-');
  replaceOnce(count.root, MATRIX_REL,
    `| 账户认证 | ${SHARD_MATRIX} | 域 | 1 | 已完成 | 2026-12-23 |`,
    `| 账户认证 | ${SHARD_MATRIX} | 域 | 2 | 已完成 | 2026-12-23 |`);
  r = runGate(count.root, ['trace', '--repo-root', '.']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TRACE-ORPHAN-MATRIX').some((f) => /的 特性数 不符：实际=2，应为 1/.test(f.message)), r.out);

  const dup = cloneProject(makeMatrixShardProject('sdlc-sharding-mx-dup-', { duplicateInRoot: true }), 'sdlc-sharding-mx-dup2-');
  r = runGate(dup.root, ['trace', '--repo-root', '.']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TRACE-ORPHAN-MATRIX').some((f) => /特性 FEAT-AUTH-01 在追溯矩阵主表重复出现/.test(f.message) && /每个 FEAT 必须恰好出现一次/.test(f.message)), r.out);

  const uncovered = cloneProject(makeMatrixShardProject('sdlc-sharding-mx-uncov-'), 'sdlc-sharding-mx-uncov2-');
  mutateDoc(uncovered.root, SHARD_MATRIX, (raw) => raw.split('\n').filter((l) => !l.startsWith('| MOD-AUTH | FEAT-AUTH-01 |')).join('\n'));
  r = runGate(uncovered.root, ['trace', '--repo-root', '.']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TRACE-ORPHAN-MATRIX').some((f) => /属于孤立特性/.test(f.message) && /FEAT-AUTH-01/.test(f.message)), r.out);

  const missingChecks = cloneProject(makeMatrixShardProject('sdlc-sharding-mx-checks-'), 'sdlc-sharding-mx-checks2-');
  mutateDoc(missingChecks.root, MATRIX_REL, (raw) => raw.split('\n').filter((l) => !l.includes('每个需求总纲模块都在对应模块需求文档头部登记')).join('\n'));
  r = runGate(missingChecks.root, ['trace', '--repo-root', '.']);
  assert.equal(r.code, 1, r.out);
  assert.ok(ruleIds(r).includes('TRACE-COVERAGE-ALL-ITEMS'), r.out);
  assert.ok(findingsOf(r, 'TRACE-COVERAGE-ALL-ITEMS').some((f) => /缺少契约要求的 2\.1\/2\.2 检查项/.test(f.message)), r.out);
});
