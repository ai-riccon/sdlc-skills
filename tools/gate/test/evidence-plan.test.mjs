import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  AUTHOR_SESSION_ID, DEFAULT_TASK, JUNIT_PASS_XML, cleanupTemp, cloneProject, createCleanProject, findingsOf,
  integrityFields, makeCriticReport, mutateDoc, packReview, readText, removeFile, replaceOnce, runGate, runRepoCli,
  submitReport, writeDoc, writeJunit, writeText,
} from './helpers/sandbox.mjs';

const PLAN_REL = `.sdlc/plans/${DEFAULT_TASK}.json`;
const CODE_REL = 'src/main/java/auth/CardFreezeHandler.java';
const TEST_CODE_REL = 'src/test/java/auth/CardFreezeHandlerTest.java';
const EXTRA_CODE_REL = 'src/main/java/auth/ExtraHandler.java';

let base;
before(() => { base = createCleanProject({ prefix: 'sdlc-evplan-base-' }); });
after(() => { if (base) cleanupTemp(base.root); });

function makePlan(overrides = {}) {
  return {
    schema_version: 'task-plan/v1',
    task: DEFAULT_TASK,
    mode: 'feature',
    files: [CODE_REL, TEST_CODE_REL],
    steps: ['写失败测试并确认红', '实现最小代码至绿', '运行 JUnit 与门禁'],
    risks: [{ risk: '并发冻结竞态', mitigation: '唯一约束+事务', rollback: '回退提交' }],
    verification: [{ command: 'mvn -q test', expected: '全部测试通过', evidence: '.sdlc/evidence/junit.xml' }],
    ...overrides,
  };
}

function writePlan(root, plan = makePlan()) {
  writeText(root, PLAN_REL, JSON.stringify(plan, null, 2) + '\n');
}

function reviewDelivery(root, opts = {}) {
  const delivery = opts.delivery || base.docs.DELIVERY;
  const pack = packReview(root, delivery);
  assert.equal(pack.code, 0, pack.out);
  const report = makeCriticReport(pack.json, opts);
  return submitReport(root, delivery, report, opts.name || 'ev-review.json');
}

function git(root, args) {
  const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} 失败：${r.stderr || r.stdout}`);
  return r.stdout;
}

function initGitBaseline(root) {
  git(root, ['init']);
  git(root, ['config', 'user.email', 'test@example.com']);
  git(root, ['config', 'user.name', 'Tester']);
  git(root, ['add', '-A']);
  git(root, ['commit', '-m', 'baseline']);
  return String(git(root, ['rev-parse', 'HEAD'])).trim();
}

function bundleSubmit(root, files, report, name = 'bundle-report.json') {
  const reportRel = `.sdlc/evidence/${name}`;
  writeText(root, reportRel, JSON.stringify(report, null, 2) + '\n');
  return runGate(root, ['review', 'submit', '--files', files.join(','), '--report', path.join(root, reportRel), '--author-session', AUTHOR_SESSION_ID]);
}

// ---------------------------------------------------------------- evidence binding

test('G5 正例：DELIVERY pack 附带 delivery_evidence/evidence_hash，记录证据与 provenance，G5 --task 通过', () => {
  const p = cloneProject(base);
  writeText(p.root, CODE_REL, 'class CardFreezeHandler { /* v1 */ }\n');
  const pack = packReview(p.root, p.docs.DELIVERY);
  assert.equal(pack.code, 0, pack.out);
  const j = pack.json;
  assert.match(j.evidence_hash, /^sha256:[0-9a-f]{64}$/);
  assert.equal(j.report_template.evidence_hash, j.evidence_hash);
  assert.equal(j.delivery_evidence.schema_version, 'delivery-evidence/v1');
  assert.equal(j.delivery_evidence.mode, 'declared');
  assert.equal(j.delivery_evidence.task, DEFAULT_TASK);
  assert.ok(j.delivery_evidence.changed_files.includes(CODE_REL), pack.out);
  assert.ok(j.delivery_evidence.changed_files.includes(TEST_CODE_REL), pack.out);
  assert.match(j.delivery_evidence.plan_hash, /^sha256:[0-9a-f]{64}$/);
  assert.equal(j.delivery_evidence.plan_path, PLAN_REL);
  const junitEntry = j.delivery_evidence.junit_files.find((x) => x.path === '.sdlc/evidence/junit.xml');
  assert.ok(junitEntry && /^sha256:[0-9a-f]{64}$/.test(junitEntry.sha256), pack.out);
  const codeEntry = j.delivery_evidence.code_files.find((x) => x.path === CODE_REL);
  assert.ok(codeEntry && /^sha256:[0-9a-f]{64}$/.test(codeEntry.sha256), pack.out);

  const report = makeCriticReport(j);
  assert.equal(report.evidence_hash, j.evidence_hash);
  const res = submitReport(p.root, p.docs.DELIVERY, report, 'g5-evidence-pass.json');
  assert.equal(res.code, 0, res.out);
  const stored = JSON.parse(readText(p.root, res.json.result_path));
  assert.equal(stored.evidence_hash, j.evidence_hash);
  assert.deepEqual(stored.evidence, j.delivery_evidence);
  assert.ok(stored.provenance && typeof stored.provenance === 'object');
  assert.equal(stored.provenance.pack_version, '4.1.0');
  assert.equal(stored.provenance.kit_version, '4.1.0');
  assert.equal(stored.provenance.template_version, 'v4.0');
  assert.equal(stored.provenance.node_version, process.version);
  assert.match(stored.provenance.timestamp, /^\d{4}-\d{2}-\d{2}T/);
  assert.ok(stored.provenance.gate_bundle_sha256 === null || /^[0-9a-f]{64}$/.test(stored.provenance.gate_bundle_sha256));

  const g5 = runGate(p.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 0, g5.out);
  assert.ok(g5.json.evidence.some((x) => x.includes('G5 证据绑定')), g5.out);
  assert.ok(g5.json.notChecked.some((x) => x.includes('Critic') && x.includes('证据绑定')), g5.out);
});

test('G5-EVIDENCE-STALE：review 后修改代码、JUnit 或计划均被 G5 拒绝', () => {
  const codeChanged = cloneProject(base);
  writeText(codeChanged.root, CODE_REL, 'class CardFreezeHandler { /* v1 */ }\n');
  assert.equal(reviewDelivery(codeChanged.root, { name: 'stale-code-review.json' }).code, 0);
  assert.equal(runGate(codeChanged.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]).code, 0);
  writeText(codeChanged.root, CODE_REL, 'class CardFreezeHandler { /* v2 */ }\n');
  let g5 = runGate(codeChanged.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.ok(findingsOf(g5, 'G5-EVIDENCE-STALE').some((f) => /evidence_hash/.test(f.message)), g5.out);

  const junitChanged = cloneProject(base);
  assert.equal(reviewDelivery(junitChanged.root, { name: 'stale-junit-review.json' }).code, 0);
  writeJunit(junitChanged.root, JUNIT_PASS_XML.replace('time="0.01"', 'time="0.02"'));
  g5 = runGate(junitChanged.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.ok(findingsOf(g5, 'G5-EVIDENCE-STALE').length >= 1, g5.out);

  const planChanged = cloneProject(base);
  assert.equal(reviewDelivery(planChanged.root, { name: 'stale-plan-review.json' }).code, 0);
  writePlan(planChanged.root, makePlan({ steps: ['修改后的步骤'] }));
  g5 = runGate(planChanged.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.ok(findingsOf(g5, 'G5-EVIDENCE-STALE').length >= 1, g5.out);
});

test('review submit：DELIVERY 报告 evidence_hash 缺失或与当前证据不一致被拒绝（REVIEW-SCHEMA-INVALID）', () => {
  const p = cloneProject(base);
  const pack = packReview(p.root, p.docs.DELIVERY);
  assert.equal(pack.code, 0, pack.out);

  const missing = makeCriticReport(pack.json);
  delete missing.evidence_hash;
  const r1 = submitReport(p.root, p.docs.DELIVERY, missing, 'missing-evidence-hash.json');
  assert.equal(r1.code, 1, r1.out);
  assert.equal(r1.json.rule_id, 'REVIEW-SCHEMA-INVALID');
  assert.ok(findingsOf(r1, 'REVIEW-SCHEMA-INVALID').some((f) => /evidence_hash/.test(f.message)), r1.out);

  writeText(p.root, CODE_REL, 'class CardFreezeHandler { /* changed after pack */ }\n');
  const r2 = submitReport(p.root, p.docs.DELIVERY, makeCriticReport(pack.json), 'stale-evidence-hash.json');
  assert.equal(r2.code, 1, r2.out);
  assert.equal(r2.json.rule_id, 'REVIEW-SCHEMA-INVALID');
  assert.ok(findingsOf(r2, 'REVIEW-SCHEMA-INVALID').some((f) => /evidence_hash/.test(f.message)), r2.out);

  // 非 DELIVERY 文档保持单文档兼容：报告无需 evidence_hash
  const prdPack = packReview(p.root, p.docs.PRD);
  assert.equal(prdPack.code, 0, prdPack.out);
  assert.equal(prdPack.json.evidence_hash, undefined);
  const prdReport = makeCriticReport(prdPack.json);
  const prdSubmit = submitReport(p.root, p.docs.PRD, prdReport, 'prd-compat.json');
  assert.equal(prdSubmit.code, 0, prdSubmit.out);
});

// ---------------------------------------------------------------- scope / plan

test('TASK-SCOPE-DIFF：write_scope 越界与 kit 受保护路径被拒绝', () => {
  const outOfScope = cloneProject(base);
  replaceOnce(outOfScope.root, outOfScope.docs.DELIVERY,
    '提交范围: src/main/java/auth/CardFreezeHandler.java',
    '提交范围: src/main/java/auth/CardFreezeHandler.java, src/other/Evil.java');
  assert.equal(reviewDelivery(outOfScope.root, { name: 'scope-out-review.json' }).code, 0);
  let g5 = runGate(outOfScope.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.ok(findingsOf(g5, 'TASK-SCOPE-DIFF').some((f) =>
    f.message.includes('src/other/Evil.java') && /write_scope\/doc_scope/.test(f.message)), g5.out);

  const protectedPath = cloneProject(base);
  replaceOnce(protectedPath.root, protectedPath.docs.DELIVERY,
    '提交范围: src/main/java/auth/CardFreezeHandler.java',
    '提交范围: src/main/java/auth/CardFreezeHandler.java, contracts/meta.json');
  assert.equal(reviewDelivery(protectedPath.root, { name: 'scope-protected-review.json' }).code, 0);
  g5 = runGate(protectedPath.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.ok(findingsOf(g5, 'TASK-SCOPE-DIFF').some((f) =>
    f.message.includes('contracts/meta.json') && /受保护路径/.test(f.message)), g5.out);
});

test('G5 忽略非受管 .sdlc/triage 与 .sdlc/grilling 记录（不触发 TASK-SCOPE-DIFF）', () => {
  const p = cloneProject(base);
  writeText(p.root, '.sdlc/triage/triage-20270102-001.json', '{"status":"running"}\n');
  writeText(p.root, '.sdlc/triage/triage-20270102-001-report.md', '# triage report\n');
  writeText(p.root, '.sdlc/grilling/session-01.md', '# grilling notes\n');
  assert.equal(reviewDelivery(p.root, { name: 'triage-state-review.json' }).code, 0);
  const g5 = runGate(p.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 0, g5.out);
  assert.equal(findingsOf(g5, 'TASK-SCOPE-DIFF').length, 0, g5.out);
});

test('TASK-PLAN-MISSING：计划缺失、JSON 非法、结构非法与计划文件越界均被拒绝', () => {
  const missing = cloneProject(base);
  removeFile(missing.root, PLAN_REL);
  assert.equal(reviewDelivery(missing.root, { name: 'plan-missing-review.json' }).code, 0);
  let g5 = runGate(missing.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.ok(findingsOf(g5, 'TASK-PLAN-MISSING').some((f) => f.message.includes(PLAN_REL)), g5.out);

  const badSchema = cloneProject(base);
  writePlan(badSchema.root, makePlan({ schema_version: 'task-plan/v0' }));
  assert.equal(reviewDelivery(badSchema.root, { name: 'plan-schema-review.json' }).code, 0);
  g5 = runGate(badSchema.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.ok(findingsOf(g5, 'TASK-PLAN-MISSING').some((f) => /schema_version/.test(f.message)), g5.out);

  const badJson = cloneProject(base);
  writeText(badJson.root, PLAN_REL, '{ not-json');
  assert.equal(reviewDelivery(badJson.root, { name: 'plan-json-review.json' }).code, 0);
  g5 = runGate(badJson.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.ok(findingsOf(g5, 'TASK-PLAN-MISSING').some((f) => /解析失败/.test(f.message)), g5.out);

  const outOfScopePlan = cloneProject(base);
  writePlan(outOfScopePlan.root, makePlan({ files: [CODE_REL, 'src/other/Evil.java'] }));
  assert.equal(reviewDelivery(outOfScopePlan.root, { name: 'plan-scope-review.json' }).code, 0);
  g5 = runGate(outOfScopePlan.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.ok(findingsOf(g5, 'TASK-PLAN-MISSING').some((f) =>
    f.message.includes('src/other/Evil.java') && /write_scope/.test(f.message)), g5.out);

  const badFields = cloneProject(base);
  writePlan(badFields.root, makePlan({ steps: [], risks: [{ risk: 'x' }] }));
  assert.equal(reviewDelivery(badFields.root, { name: 'plan-fields-review.json' }).code, 0);
  g5 = runGate(badFields.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  const msgs = findingsOf(g5, 'TASK-PLAN-MISSING').map((f) => f.message).join('\n');
  assert.match(msgs, /steps/);
  assert.match(msgs, /risks/);
});

test('TASK-PLAN-MISMATCH：计划外代码改动被拒，DELIVERY §3 登记偏差后放行', () => {
  const p = cloneProject(base);
  replaceOnce(p.root, p.docs.DELIVERY,
    '提交范围: src/main/java/auth/CardFreezeHandler.java',
    '提交范围: src/main/java/auth/CardFreezeHandler.java, src/main/java/auth/ExtraHandler.java');
  assert.equal(reviewDelivery(p.root, { name: 'mismatch-review.json' }).code, 0);
  let g5 = runGate(p.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.equal(findingsOf(g5, 'TASK-SCOPE-DIFF').length, 0, g5.out);
  assert.ok(findingsOf(g5, 'TASK-PLAN-MISMATCH').some((f) =>
    f.message.includes('src/main/java/auth/ExtraHandler.java')), g5.out);

  mutateDoc(p.root, p.docs.DELIVERY, (raw) => raw.replace(
    '\n## 4. 遗留清单',
    '\n偏差：src/main/java/auth/ExtraHandler.java 属于写域内补充实现（原因：边界条件处理；影响：单文件新增；验证：JUnit 通过）。\n\n## 4. 遗留清单',
  ));
  assert.equal(reviewDelivery(p.root, { name: 'mismatch-deviation-review.json' }).code, 0);
  g5 = runGate(p.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 0, g5.out);
  assert.equal(findingsOf(g5, 'TASK-PLAN-MISMATCH').length, 0, g5.out);
});

const TASK2_CODE = 'TASK-AUTH-02-02';
const TASK2_REL = 'docs/tasks/auth-task-02-02-share.md';
const TASK2_DELIVERY_REL = 'docs/tasks/auth-task-02-02-delivery.md';

/** 顺序任务 A(TASK-AUTH-02-01) → B(TASK-AUTH-02-02) 的共享 AC 项目：两个 DELIVERY 均已交付、任务清单与 TC 自洽。 */
function makeSequentialTasksProject(prefix = 'sdlc-evseq-') {
  const p = cloneProject(base, prefix);
  const { root } = p;
  writeText(root, TASK2_REL, [
    '---',
    `code: ${TASK2_CODE}`,
    'template_version: v4.0',
    'version: v1.0',
    'title: 顺序共享文件第二任务',
    '所属模块: MOD-AUTH',
    '所属特性: FEAT-AUTH-01',
    'write_scope:',
    '  - "src/main/java/auth/**"',
    '  - "src/test/java/auth/**"',
    'doc_scope:',
    '  - "docs/tasks/task-list.md"',
    '  - "docs/tasks/**"',
    '---',
    '',
    '# 顺序共享文件第二任务',
    '',
  ].join('\n'));
  writeDoc(root, 'DELIVERY', {
    rel: TASK2_DELIVERY_REL,
    placementOverrides: { title: '共享文件第二任务交付说明' },
    fmOverrides: { 任务包: TASK2_CODE, 提交范围: CODE_REL },
  });
  writeText(root, `.sdlc/plans/${TASK2_CODE}.json`, JSON.stringify({
    ...makePlan(),
    task: TASK2_CODE,
  }, null, 2) + '\n');
  replaceOnce(root, p.docs.TASKLIST,
    `| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-01 | AC-AUTH-01-01 | ${DEFAULT_TASK} | 开发完成 | TC-AUTH-01-001 | 测试通过 | docs/tasks/auth-delivery.md；.sdlc/evidence/junit.xml |`,
    `| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-01 | AC-AUTH-01-01 | ${DEFAULT_TASK}、${TASK2_CODE} | 开发完成 | TC-AUTH-01-001 | 测试通过 | docs/tasks/auth-delivery.md；${TASK2_DELIVERY_REL}；.sdlc/evidence/junit.xml |`);
  mutateDoc(root, p.docs.TASKLIST, (raw) => {
    let next = raw.replace(
      `| ${DEFAULT_TASK} | docs/tasks/auth-delivery.md | AC-AUTH-01-01 | FR-AUTH-01-01 | FEAT-AUTH-01 | MOD-AUTH | .sdlc/evidence/junit.xml |`,
      `| ${DEFAULT_TASK} | docs/tasks/auth-delivery.md | AC-AUTH-01-01 | FR-AUTH-01-01 | FEAT-AUTH-01 | MOD-AUTH | .sdlc/evidence/junit.xml |\n| ${TASK2_CODE} | ${TASK2_DELIVERY_REL} | AC-AUTH-01-01 | FR-AUTH-01-01 | FEAT-AUTH-01 | MOD-AUTH | .sdlc/evidence/junit.xml |`,
    );
    next = next.replace(
      `| 1 | [${DEFAULT_TASK}](auth-task-02-01-freeze.md) | 无 | 无 | 无前置依赖；可直接调度单个 Agent 完成任务包实现、自测与门禁验证 |`,
      `| 1 | [${DEFAULT_TASK}](auth-task-02-01-freeze.md) | 无 | 无 | 无前置依赖；可直接调度单个 Agent 完成任务包实现、自测与门禁验证 |\n| 2 | ${TASK2_CODE} | 无 | 无 | 顺序执行第二任务；在第一任务交付后修改共享文件 |`,
    );
    return next;
  });
  return p;
}

/** 顺序任务 A→B：A 交付共享文件 f 并审查 pass、提交；B 修改 f 并审查 pass、提交。 */
function reviewSequentialSharedFileProject(prefix = 'sdlc-evseq-run-') {
  const p = makeSequentialTasksProject(prefix);
  const { root } = p;
  writeText(root, CODE_REL, 'class CardFreezeHandler { /* baseline */ }\n');
  initGitBaseline(root);
  // A 修改共享文件 f 并审查 pass、提交
  writeText(root, CODE_REL, 'class CardFreezeHandler { /* task A v1 */ }\n');
  const packA = packReview(root, p.docs.DELIVERY);
  assert.equal(packA.code, 0, packA.out);
  assert.equal(packA.json.delivery_evidence.mode, 'git');
  assert.ok(packA.json.delivery_evidence.changed_files.includes(CODE_REL), packA.out);
  const submitA = submitReport(root, p.docs.DELIVERY, makeCriticReport(packA.json), 'seq-task-a-review.json');
  assert.equal(submitA.code, 0, submitA.out);
  git(root, ['add', '-A']);
  git(root, ['commit', '-m', 'deliver task A']);
  // B 在自身已批准 write_scope/计划内修改同一共享文件 f 并审查 pass、提交
  writeText(root, CODE_REL, 'class CardFreezeHandler { /* task B v2 */ }\n');
  const packB = packReview(root, TASK2_DELIVERY_REL);
  assert.equal(packB.code, 0, packB.out);
  assert.equal(packB.json.delivery_evidence.mode, 'git');
  assert.ok(packB.json.delivery_evidence.changed_files.includes(CODE_REL), packB.out);
  const submitB = submitReport(root, TASK2_DELIVERY_REL, makeCriticReport(packB.json), 'seq-task-b-review.json');
  assert.equal(submitB.code, 0, submitB.out);
  git(root, ['add', '-A']);
  git(root, ['commit', '-m', 'deliver task B']);
  return { ...p, packA, submitA, packB, submitB };
}

test('G5 证据继承：顺序任务 A→B 在 B 修改共享文件并审查 pass 后，--task A 与 --task B 均通过', () => {
  const p = reviewSequentialSharedFileProject('sdlc-evseq-pass-');
  const g5A = runGate(p.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5A.code, 0, g5A.out);
  assert.equal(findingsOf(g5A, 'G5-EVIDENCE-STALE').length, 0, g5A.out);
  assert.ok(g5A.json.evidence.some((x) => x.includes('G5 证据绑定一致') && x.includes(`evidence_hash=${p.submitA.json.evidence_hash}`)), g5A.out);

  const g5B = runGate(p.root, ['stage-check', '--phase', 'G5', '--task', TASK2_CODE]);
  assert.equal(g5B.code, 0, g5B.out);
  assert.equal(findingsOf(g5B, 'G5-EVIDENCE-STALE').length, 0, g5B.out);
});

test('G5 证据继承：后续已审查任务删除共享文件且其证据 changed_files 显式包含该路径时视为已继承', () => {
  const p = makeSequentialTasksProject('sdlc-evseq-delete-');
  const { root } = p;
  writeText(root, CODE_REL, 'class CardFreezeHandler { /* baseline */ }\n');
  initGitBaseline(root);
  writeText(root, CODE_REL, 'class CardFreezeHandler { /* task A v1 */ }\n');
  const packA = packReview(root, p.docs.DELIVERY);
  assert.equal(packA.code, 0, packA.out);
  assert.equal(submitReport(root, p.docs.DELIVERY, makeCriticReport(packA.json), 'delete-a-review.json').code, 0);
  git(root, ['add', '-A']);
  git(root, ['commit', '-m', 'deliver A']);
  removeFile(root, CODE_REL);
  const packB = packReview(root, TASK2_DELIVERY_REL);
  assert.equal(packB.code, 0, packB.out);
  assert.equal(packB.json.delivery_evidence.mode, 'git');
  assert.ok(packB.json.delivery_evidence.changed_files.includes(CODE_REL), packB.out);
  assert.ok(!packB.json.delivery_evidence.code_files.some((x) => x.path === CODE_REL), packB.out);
  assert.equal(submitReport(root, TASK2_DELIVERY_REL, makeCriticReport(packB.json), 'delete-b-review.json').code, 0);
  git(root, ['add', '-A']);
  git(root, ['commit', '-m', 'deliver B deleting shared file']);

  const g5A = runGate(root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5A.code, 0, g5A.out);
  assert.equal(findingsOf(g5A, 'G5-EVIDENCE-STALE').length, 0, g5A.out);
  const g5B = runGate(root, ['stage-check', '--phase', 'G5', '--task', TASK2_CODE]);
  assert.equal(g5B.code, 0, g5B.out);
});

test('G5 证据继承负例：共享文件被未审查内容篡改、JUnit 变化或计划变化时仍报 G5-EVIDENCE-STALE', () => {
  const tampered = reviewSequentialSharedFileProject('sdlc-evseq-tamper-');
  writeText(tampered.root, CODE_REL, 'class CardFreezeHandler { /* unreviewed tamper */ }\n');
  git(tampered.root, ['add', '-A']);
  git(tampered.root, ['commit', '-m', 'unreviewed tamper']);
  let g5 = runGate(tampered.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.ok(findingsOf(g5, 'G5-EVIDENCE-STALE').some((f) => f.message.includes(CODE_REL)), g5.out);

  const junitChanged = reviewSequentialSharedFileProject('sdlc-evseq-junit-');
  writeJunit(junitChanged.root, JUNIT_PASS_XML.replace('time="0.01"', 'time="0.07"'));
  g5 = runGate(junitChanged.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.ok(findingsOf(g5, 'G5-EVIDENCE-STALE').length >= 1, g5.out);

  const planChanged = reviewSequentialSharedFileProject('sdlc-evseq-plan-');
  writePlan(planChanged.root, makePlan({ steps: ['顺序任务计划被修改'] }));
  g5 = runGate(planChanged.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.ok(findingsOf(g5, 'G5-EVIDENCE-STALE').length >= 1, g5.out);
});

test('G5 证据继承负例：后续记录为 revise/blocking 或 evidence_hash 不自洽时不能作为继承来源', () => {
  // B 的审查记录为 revise（含阻断 finding），不能作为 A 共享文件变更的继承来源
  const reviseRoot = makeSequentialTasksProject('sdlc-evseq-revise-');
  writeText(reviseRoot.root, CODE_REL, 'class CardFreezeHandler { /* baseline */ }\n');
  initGitBaseline(reviseRoot.root);
  writeText(reviseRoot.root, CODE_REL, 'class CardFreezeHandler { /* task A v1 */ }\n');
  const packA = packReview(reviseRoot.root, reviseRoot.docs.DELIVERY);
  assert.equal(packA.code, 0, packA.out);
  assert.equal(submitReport(reviseRoot.root, reviseRoot.docs.DELIVERY, makeCriticReport(packA.json), 'revise-a-review.json').code, 0);
  git(reviseRoot.root, ['add', '-A']);
  git(reviseRoot.root, ['commit', '-m', 'deliver A']);
  writeText(reviseRoot.root, CODE_REL, 'class CardFreezeHandler { /* task B v2 */ }\n');
  const packB = packReview(reviseRoot.root, TASK2_DELIVERY_REL);
  assert.equal(packB.code, 0, packB.out);
  const reviseB = submitReport(reviseRoot.root, TASK2_DELIVERY_REL, makeCriticReport(packB.json, {
    verdict: 'revise',
    findings: [{
      severity: 'major', dimension: 'implementation-correctness', location: CODE_REL,
      summary: '共享文件修改未通过审查', evidence: CODE_REL, suggestion: '修复后重审',
    }],
  }), 'revise-b-report.json');
  assert.equal(reviseB.code, 1, reviseB.out);
  assert.equal(reviseB.json.verdict, 'revise');
  git(reviseRoot.root, ['add', '-A']);
  git(reviseRoot.root, ['commit', '-m', 'deliver B with revise record']);
  let g5 = runGate(reviseRoot.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.equal(findingsOf(g5, 'G5-EVIDENCE-STALE').length >= 1, true, g5.out);

  // B 的记录 verdict=pass 但 evidence_hash 与 evidence 快照不自洽（损坏/伪造），也不能作为继承来源
  const forged = reviewSequentialSharedFileProject('sdlc-evseq-forged-');
  const recordRel = forged.submitB.json.result_path;
  writeText(forged.root, recordRel, JSON.stringify({
    ...JSON.parse(readText(forged.root, recordRel)),
    evidence_hash: 'sha256:' + '0'.repeat(64),
  }, null, 2) + '\n');
  g5 = runGate(forged.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.equal(findingsOf(g5, 'G5-EVIDENCE-STALE').length >= 1, true, g5.out);
});

// ---------------------------------------------------------------- git mode

test('Git 模式证据：base_commit/工作区与未跟踪文件/代码与 JUnit 哈希绑定并校验 G5', () => {
  const p = cloneProject(base);
  writeText(p.root, CODE_REL, 'class CardFreezeHandler { /* committed */ }\n');
  const baseCommit = initGitBaseline(p.root);

  // 工作区修改已跟踪代码 + 新增未跟踪测试文件（均在 write_scope 与计划 files 内）
  writeText(p.root, CODE_REL, 'class CardFreezeHandler { /* working */ }\n');
  writeText(p.root, TEST_CODE_REL, 'class CardFreezeHandlerTest {}\n');
  const pack = packReview(p.root, p.docs.DELIVERY);
  assert.equal(pack.code, 0, pack.out);
  const ev = pack.json.delivery_evidence;
  assert.equal(ev.mode, 'git');
  assert.equal(ev.base_commit, baseCommit);
  assert.ok(ev.changed_files.includes(CODE_REL), pack.out);
  assert.ok(ev.changed_files.includes(TEST_CODE_REL), pack.out);
  assert.ok(ev.code_files.some((x) => x.path === CODE_REL), pack.out);
  assert.ok(ev.code_files.some((x) => x.path === TEST_CODE_REL), pack.out);
  assert.ok(!ev.changed_files.some((x) => x.startsWith('.sdlc/')), pack.out);
  assert.equal(pack.json.report_template.evidence_hash, pack.json.evidence_hash);
  const submitted = submitReport(p.root, p.docs.DELIVERY, makeCriticReport(pack.json), 'git-evidence-review.json');
  assert.equal(submitted.code, 0, submitted.out);
  let g5 = runGate(p.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 0, g5.out);

  // 审查后改代码 → G5-EVIDENCE-STALE
  writeText(p.root, CODE_REL, 'class CardFreezeHandler { /* after review */ }\n');
  g5 = runGate(p.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.ok(findingsOf(g5, 'G5-EVIDENCE-STALE').length >= 1, g5.out);

  // 审查后改 JUnit → G5-EVIDENCE-STALE
  const junit = cloneProject(base);
  writeText(junit.root, CODE_REL, 'class CardFreezeHandler {}\n');
  initGitBaseline(junit.root);
  writeText(junit.root, CODE_REL, 'class CardFreezeHandler { /* v2 */ }\n');
  const junitPack = packReview(junit.root, junit.docs.DELIVERY);
  assert.equal(junitPack.code, 0, junitPack.out);
  assert.equal(submitReport(junit.root, junit.docs.DELIVERY, makeCriticReport(junitPack.json), 'git-junit-review.json').code, 0);
  assert.equal(runGate(junit.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]).code, 0);
  writeJunit(junit.root, JUNIT_PASS_XML.replace('time="0.01"', 'time="0.03"'));
  g5 = runGate(junit.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.ok(findingsOf(g5, 'G5-EVIDENCE-STALE').length >= 1, g5.out);
});

test('Git 模式证据跨提交稳定：验收提交后与后续无关提交后 G5 仍通过，提交后篡改任务文件仍判 stale', () => {
  const p = cloneProject(base);
  writeText(p.root, CODE_REL, 'class CardFreezeHandler { /* committed baseline */ }\n');
  initGitBaseline(p.root);
  writeText(p.root, CODE_REL, 'class CardFreezeHandler { /* task delivered */ }\n');
  const pack = packReview(p.root, p.docs.DELIVERY);
  assert.equal(pack.code, 0, pack.out);
  assert.equal(pack.json.delivery_evidence.mode, 'git');
  const submitted = submitReport(p.root, p.docs.DELIVERY, makeCriticReport(pack.json), 'git-committed-review.json');
  assert.equal(submitted.code, 0, submitted.out);

  // 作者交付后 Leader 在工作区提交本任务 → 基线前进到包含交付内容的 commit
  git(p.root, ['add', '-A']);
  git(p.root, ['commit', '-m', 'deliver task']);
  let g5 = runGate(p.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 0, g5.out);
  assert.equal(findingsOf(g5, 'G5-EVIDENCE-STALE').length, 0, g5.out);

  // 后续无关提交仍不影响本任务证据稳定性
  writeText(p.root, 'notes-unrelated.txt', 'unrelated\n');
  git(p.root, ['add', '-A']);
  git(p.root, ['commit', '-m', 'unrelated']);
  g5 = runGate(p.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 0, g5.out);

  // 提交后篡改已交付代码并再次提交 → 仍应识别为证据过期
  writeText(p.root, CODE_REL, 'class CardFreezeHandler { /* tampered */ }\n');
  git(p.root, ['add', '-A']);
  git(p.root, ['commit', '-m', 'tamper']);
  g5 = runGate(p.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.ok(findingsOf(g5, 'G5-EVIDENCE-STALE').length >= 1, g5.out);
});

test('Git 模式负例：未跟踪计划外文件、越界文件与受保护路径被 G5 拒绝', () => {
  const extra = cloneProject(base);
  writeText(extra.root, CODE_REL, 'class CardFreezeHandler {}\n');
  initGitBaseline(extra.root);
  writeText(extra.root, EXTRA_CODE_REL, 'class ExtraHandler {}\n');
  const extraPack = packReview(extra.root, extra.docs.DELIVERY);
  assert.equal(extraPack.code, 0, extraPack.out);
  assert.ok(extraPack.json.delivery_evidence.changed_files.includes(EXTRA_CODE_REL), extraPack.out);
  assert.equal(submitReport(extra.root, extra.docs.DELIVERY, makeCriticReport(extraPack.json), 'git-extra-review.json').code, 0);
  let g5 = runGate(extra.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.ok(findingsOf(g5, 'TASK-PLAN-MISMATCH').some((f) => f.message.includes(EXTRA_CODE_REL)), g5.out);

  const outOfScope = cloneProject(base);
  writeText(outOfScope.root, CODE_REL, 'class CardFreezeHandler {}\n');
  initGitBaseline(outOfScope.root);
  writeText(outOfScope.root, 'src/other/Evil.java', 'class Evil {}\n');
  const scopePack = packReview(outOfScope.root, outOfScope.docs.DELIVERY);
  assert.equal(scopePack.code, 0, scopePack.out);
  assert.equal(submitReport(outOfScope.root, outOfScope.docs.DELIVERY, makeCriticReport(scopePack.json), 'git-scope-review.json').code, 0);
  g5 = runGate(outOfScope.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.ok(findingsOf(g5, 'TASK-SCOPE-DIFF').some((f) => f.message.includes('src/other/Evil.java')), g5.out);

  const protectedPath = cloneProject(base);
  writeText(protectedPath.root, CODE_REL, 'class CardFreezeHandler {}\n');
  initGitBaseline(protectedPath.root);
  mutateDoc(protectedPath.root, 'contracts/meta.json', (raw) => raw + '\n');
  const protPack = packReview(protectedPath.root, protectedPath.docs.DELIVERY);
  assert.equal(protPack.code, 0, protPack.out);
  assert.equal(submitReport(protectedPath.root, protectedPath.docs.DELIVERY, makeCriticReport(protPack.json), 'git-protected-review.json').code, 0);
  g5 = runGate(protectedPath.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.ok(findingsOf(g5, 'TASK-SCOPE-DIFF').some((f) =>
    f.message.includes('contracts/meta.json') && /受保护路径/.test(f.message)), g5.out);
});

// ---------------------------------------------------------------- declared JUnit evidence

const TASK1_JUNIT_REL = '.sdlc/evidence/TASK-AUTH-02-01-junit.xml';
const TASK2_JUNIT_REL = '.sdlc/evidence/TASK-AUTH-02-02-junit.xml';

function planWithJunit(evidenceRel) {
  return makePlan({
    verification: [{ command: 'mvn -q test', expected: '全部测试通过', evidence: evidenceRel }],
  });
}

function reviewDeliveryWithJunitPlan(root, evidenceRel, name) {
  writePlan(root, planWithJunit(evidenceRel));
  return reviewDelivery(root, { name });
}

test('计划声明的 JUnit 绑定：仅纳入计划声明 XML，其他任务 XML 新增/改写不影响已通过证据', () => {
  const p = cloneProject(base);
  writePlan(p.root, planWithJunit(TASK1_JUNIT_REL));
  writeText(p.root, TASK1_JUNIT_REL, JUNIT_PASS_XML);
  const pack1 = packReview(p.root, p.docs.DELIVERY);
  assert.equal(pack1.code, 0, pack1.out);
  const evHash1 = pack1.json.evidence_hash;
  assert.deepEqual(pack1.json.delivery_evidence.junit_files.map((x) => x.path), [TASK1_JUNIT_REL]);
  const submit1 = submitReport(p.root, p.docs.DELIVERY, makeCriticReport(pack1.json), 'task1-junit-review.json');
  assert.equal(submit1.code, 0, submit1.out);
  const stored = JSON.parse(readText(p.root, submit1.json.result_path));
  assert.equal(stored.evidence_hash, evHash1);
  assert.equal(runGate(p.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]).code, 0);

  // 任务 2 写入独立 JUnit，同时改写目录中其他（含旧的 junit.xml）XML；任务 1 证据不应受影响
  writeText(p.root, TASK2_JUNIT_REL, JUNIT_PASS_XML.replace('time="0.01"', 'time="0.02"'));
  writeText(p.root, '.sdlc/evidence/junit.xml', JUNIT_PASS_XML.replace('time="0.01"', 'time="0.09"'));
  const pack2 = packReview(p.root, p.docs.DELIVERY);
  assert.equal(pack2.code, 0, pack2.out);
  assert.equal(pack2.json.evidence_hash, evHash1);
  assert.deepEqual(pack2.json.delivery_evidence.junit_files.map((x) => x.path), [TASK1_JUNIT_REL]);
  const g5 = runGate(p.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 0, g5.out);
  assert.equal(findingsOf(g5, 'G5-EVIDENCE-STALE').length, 0, g5.out);
});

test('计划声明的 JUnit 变化触发 G5-EVIDENCE-STALE；计划声明 XML 缺失被阻断', () => {
  const stale = cloneProject(base);
  writeText(stale.root, TASK1_JUNIT_REL, JUNIT_PASS_XML);
  assert.equal(reviewDeliveryWithJunitPlan(stale.root, TASK1_JUNIT_REL, 'task1-junit-stale.json').code, 0);
  assert.equal(runGate(stale.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]).code, 0);
  writeText(stale.root, TASK1_JUNIT_REL, JUNIT_PASS_XML.replace('time="0.01"', 'time="0.05"'));
  let g5 = runGate(stale.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  assert.ok(findingsOf(g5, 'G5-EVIDENCE-STALE').some((f) => /evidence_hash/.test(f.message)), g5.out);

  const missing = cloneProject(base);
  const missingRel = '.sdlc/evidence/TASK-AUTH-02-01-missing-junit.xml';
  assert.equal(reviewDeliveryWithJunitPlan(missing.root, missingRel, 'missing-declared-junit-review.json').code, 0);
  g5 = runGate(missing.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 1, g5.out);
  const missingFindings = [...findingsOf(g5, 'G5-EVIDENCE-STALE'), ...findingsOf(g5, 'TASK-PLAN-MISSING')];
  assert.ok(missingFindings.some((f) => f.message.includes(missingRel) && /(缺失|不存在)/.test(f.message)), g5.out);
});

test('旧计划无 XML 声明时回退扫描 .sdlc/evidence/*.xml', () => {
  const p = cloneProject(base);
  writePlan(p.root, makePlan({ verification: [{ command: 'mvn -q test', expected: '全部测试通过' }] }));
  const pack = packReview(p.root, p.docs.DELIVERY);
  assert.equal(pack.code, 0, pack.out);
  assert.ok(pack.json.delivery_evidence.junit_files.some((x) => x.path === '.sdlc/evidence/junit.xml'), pack.out);
  const submit = submitReport(p.root, p.docs.DELIVERY, makeCriticReport(pack.json), 'legacy-junit-fallback-review.json');
  assert.equal(submit.code, 0, submit.out);
  assert.equal(runGate(p.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]).code, 0);
});

// ---------------------------------------------------------------- bundle critic

test('批量 review pack/submit 正例：bundle_hash/targets/模板与逐文档 critic-result/v1 记录', () => {
  const p = cloneProject(base);
  const files = [p.docs.PRD, p.docs.MOD];
  const pack = runGate(p.root, ['review', 'pack', '--files', files.join(',')]);
  assert.equal(pack.code, 0, pack.out);
  const j = pack.json;
  assert.match(j.bundle_hash, /^sha256:[0-9a-f]{64}$/);
  assert.equal(j.targets.length, 2);
  for (const t of j.targets) {
    assert.ok(files.includes(t.target), pack.out);
    assert.match(t.target_hash, /^sha256:[0-9a-f]{64}$/);
    assert.ok(t.doc_type === 'PRD' || t.doc_type === 'MOD');
    assert.ok(typeof t.title === 'string' && t.title.length > 0);
    assert.ok(typeof t.content === 'string' && t.content.length > 0);
  }
  assert.deepEqual(j.dimensions.map((d) => d.id), [
    'spec-correctness', 'consistency-traceability', 'api-db-uiux',
    'implementation-correctness', 'tests-evidence', 'security-readability',
  ]);
  assert.equal(j.report_template.schema_version, 'critic-report-bundle/v1');
  assert.equal(j.report_template.bundle_hash, j.bundle_hash);
  assert.ok(j.report_template.findings[0].target.includes(p.docs.PRD), pack.out);
  assert.ok(Array.isArray(j.report_template.targets) && j.report_template.targets.length === 2);
  assert.ok(j.instructions.some((s) => s.includes('一次列全全部 blocker/major findings')), pack.out);

  // 输入顺序不影响 bundle_hash（规范排序）
  const reversed = runGate(p.root, ['review', 'pack', '--files', [p.docs.MOD, p.docs.PRD].join(',')]);
  assert.equal(reversed.code, 0, reversed.out);
  assert.equal(reversed.json.bundle_hash, j.bundle_hash);

  const report = {
    schema_version: 'critic-report-bundle/v1',
    bundle_hash: j.bundle_hash,
    targets: j.targets.map((t) => ({ target: t.target, target_hash: t.target_hash })),
    verdict: 'pass',
    findings: [{
      target: p.docs.PRD, severity: 'minor', dimension: 'spec-correctness', location: '§1',
      summary: '措辞可优化', evidence: `${p.docs.PRD} §1`, suggestion: '补充验证范围说明',
    }],
    ...integrityFields(),
  };
  const submit = bundleSubmit(p.root, files, report, 'bundle-pass.json');
  assert.equal(submit.code, 0, submit.out);
  assert.equal(submit.json.ok, true);
  assert.equal(submit.json.results.length, 2);
  assert.equal(submit.json.blocking_count, 0);
  const prdRes = submit.json.results.find((r) => r.target === p.docs.PRD);
  const modRes = submit.json.results.find((r) => r.target === p.docs.MOD);
  assert.ok(prdRes && modRes, submit.out);
  const prdStored = JSON.parse(readText(p.root, prdRes.result_path));
  assert.equal(prdStored.schema_version, 'critic-result/v1');
  assert.equal(prdStored.target, p.docs.PRD);
  assert.equal(prdStored.target_hash, j.targets.find((t) => t.target === p.docs.PRD).target_hash);
  assert.equal(prdStored.verdict, 'pass');
  assert.equal(prdStored.blocking_count, 0);
  assert.equal(prdStored.finding_count, 1);
  assert.equal(prdStored.findings[0].summary, '措辞可优化');
  assert.equal(prdStored.bundle_hash, submit.json.bundle_hash);
  assert.equal(prdStored.bundle_size, 2);
  assert.deepEqual([...prdStored.bundle_targets].sort(), [...files].sort());
  const modStored = JSON.parse(readText(p.root, modRes.result_path));
  assert.equal(modStored.target, p.docs.MOD);
  assert.equal(modStored.finding_count, 0);
  assert.equal(modStored.bundle_hash, submit.json.bundle_hash);
  assert.ok(Array.isArray(modStored.attempts) && modStored.attempts.length >= 1);
  assert.equal(runGate(p.root, ['stage-check', '--phase', 'G1']).code, 0);
  const reportRes = runGate(p.root, ['report', '--json']);
  assert.equal(reportRes.code, 0, reportRes.out);
  assert.equal(reportRes.json.reviews.bundleHashRecords, 2);
  assert.ok(reportRes.json.reviews.uniqueBundleHashes >= 1, reportRes.out);
});

test('批量 review pack/submit：含 DELIVERY 时记录 evidence/evidence_hash，G5 --task 通过', () => {
  const p = cloneProject(base);
  writeText(p.root, CODE_REL, 'class CardFreezeHandler { /* bundle */ }\n');
  const files = [p.docs.PRD, p.docs.DELIVERY];
  const pack = runGate(p.root, ['review', 'pack', '--files', files.join(',')]);
  assert.equal(pack.code, 0, pack.out);
  const deliveryTarget = pack.json.targets.find((t) => t.target === p.docs.DELIVERY);
  assert.ok(deliveryTarget, pack.out);
  assert.match(deliveryTarget.evidence_hash, /^sha256:[0-9a-f]{64}$/);
  assert.equal(deliveryTarget.delivery_evidence.mode, 'declared');

  const report = {
    schema_version: 'critic-report-bundle/v1',
    bundle_hash: pack.json.bundle_hash,
    verdict: 'pass',
    findings: [],
    ...integrityFields({ docType: 'DELIVERY' }),
  };
  const submit = bundleSubmit(p.root, files, report, 'bundle-delivery-pass.json');
  assert.equal(submit.code, 0, submit.out);
  const deliveryRes = submit.json.results.find((r) => r.target === p.docs.DELIVERY);
  assert.ok(deliveryRes, submit.out);
  const stored = JSON.parse(readText(p.root, deliveryRes.result_path));
  assert.equal(stored.evidence_hash, deliveryTarget.evidence_hash);
  assert.deepEqual(stored.evidence, deliveryTarget.delivery_evidence);
  assert.equal(stored.bundle_hash, submit.json.bundle_hash);
  assert.equal(stored.bundle_hash, pack.json.bundle_hash);
  assert.ok(stored.provenance && stored.provenance.pack_version === '4.1.0');
  const g5 = runGate(p.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(g5.code, 0, g5.out);
});

test('批量 review submit 阻断负例：exit 1 记录阻断并按目标写入 revise/pass，单文档 --recheck 可用', () => {
  const p = cloneProject(base);
  const files = [p.docs.PRD, p.docs.MOD];
  const pack = runGate(p.root, ['review', 'pack', '--files', files.join(',')]);
  assert.equal(pack.code, 0, pack.out);
  const report = {
    schema_version: 'critic-report-bundle/v1',
    bundle_hash: pack.json.bundle_hash,
    targets: pack.json.targets.map((t) => ({ target: t.target, target_hash: t.target_hash })),
    verdict: 'revise',
    findings: [
      { target: p.docs.PRD, severity: 'major', dimension: 'spec-correctness', summary: '验收标准缺失', evidence: '§6 空', suggestion: '补充 AC' },
      { target: p.docs.MOD, severity: 'minor', summary: '措辞可优化', evidence: '§1', suggestion: '优化' },
    ],
    ...integrityFields(),
  };
  const submit = bundleSubmit(p.root, files, report, 'bundle-blocking.json');
  assert.equal(submit.code, 1, submit.out);
  assert.equal(submit.json.ok, false);
  assert.equal(submit.json.rule_id, 'REVIEW-BLOCKING-FINDINGS');
  assert.equal(submit.json.blocking_count, 1);
  assert.equal(submit.json.finding_count, 2);
  const prdRes = submit.json.results.find((r) => r.target === p.docs.PRD);
  const modRes = submit.json.results.find((r) => r.target === p.docs.MOD);
  const prdStored = JSON.parse(readText(p.root, prdRes.result_path));
  assert.equal(prdStored.verdict, 'revise');
  assert.equal(prdStored.blocking_count, 1);
  assert.equal(prdStored.finding_count, 1);
  assert.equal(prdStored.bundle_hash, submit.json.bundle_hash);
  const modStored = JSON.parse(readText(p.root, modRes.result_path));
  assert.equal(modStored.verdict, 'pass');
  assert.equal(modStored.blocking_count, 0);
  assert.equal(modStored.bundle_hash, submit.json.bundle_hash);

  const g1 = runGate(p.root, ['stage-check', '--phase', 'G1']);
  assert.equal(g1.code, 1, g1.out);
  assert.ok(findingsOf(g1, 'REVIEW-BLOCKING-FINDINGS').some((f) => f.file === p.docs.PRD), g1.out);

  const recheck = runGate(p.root, ['review', 'pack', '--file', p.docs.PRD, '--recheck']);
  assert.equal(recheck.code, 0, recheck.out);
  assert.equal(recheck.json.previous_findings.length, 1);
  assert.equal(recheck.json.previous_findings[0].summary, '验收标准缺失');
});

test('批量 review submit 负例：bundle_hash/target_hash/target 归属/schema/verdict 自洽/维度均校验', () => {
  const p = cloneProject(base);
  const files = [p.docs.PRD, p.docs.MOD];
  const pack = runGate(p.root, ['review', 'pack', '--files', files.join(',')]);
  assert.equal(pack.code, 0, pack.out);
  const j = pack.json;
  const baseReport = () => ({
    schema_version: 'critic-report-bundle/v1',
    bundle_hash: j.bundle_hash,
    targets: j.targets.map((t) => ({ target: t.target, target_hash: t.target_hash })),
    verdict: 'pass',
    findings: [],
    ...integrityFields(),
  });
  const cases = [
    { name: 'bad-bundle-hash', report: { ...baseReport(), bundle_hash: 'sha256:' + '0'.repeat(64) }, expect: /bundle_hash/ },
    { name: 'bad-target-hash', report: { ...baseReport(), targets: baseReport().targets.map((t, i) => i === 0 ? { ...t, target_hash: 'sha256:' + '1'.repeat(64) } : t) }, expect: /target_hash/ },
    { name: 'bad-schema-version', report: { ...baseReport(), schema_version: 'critic-report-bundle/v0' }, expect: /schema_version/ },
    { name: 'finding-missing-target', report: { ...baseReport(), findings: [{ severity: 'minor', summary: 'x', evidence: 'y', suggestion: 'z' }] }, expect: /\.target 缺失/ },
    { name: 'finding-unknown-target', report: { ...baseReport(), findings: [{ target: 'docs/nope.md', severity: 'minor', summary: 'x', evidence: 'y', suggestion: 'z' }] }, expect: /不属于本 bundle 目标/ },
    { name: 'finding-bad-dimension', report: { ...baseReport(), findings: [{ target: p.docs.PRD, severity: 'minor', dimension: 'nope', summary: 'x', evidence: 'y', suggestion: 'z' }] }, expect: /dimension 非法/ },
    { name: 'verdict-mismatch', report: { ...baseReport(), findings: [{ target: p.docs.PRD, severity: 'major', summary: 'x', evidence: 'y', suggestion: 'z' }] }, expect: /verdict=pass 与 findings 不一致/ },
    { name: 'missing-field', report: { ...baseReport(), findings: [{ target: p.docs.PRD, severity: 'minor', evidence: 'y', suggestion: 'z' }] }, expect: /summary 缺失或为空/ },
  ];
  for (const c of cases) {
    const res = bundleSubmit(p.root, files, c.report, `${c.name}.json`);
    assert.equal(res.code, 1, `${c.name}: ${res.out}`);
    assert.equal(res.json.rule_id, 'REVIEW-SCHEMA-INVALID', `${c.name}: ${res.out}`);
    assert.ok(findingsOf(res, 'REVIEW-SCHEMA-INVALID').some((f) => c.expect.test(f.message)), `${c.name}: ${res.out}`);
  }

  // 目标变更后旧 bundle_hash 过期
  mutateDoc(p.root, p.docs.MOD, (raw) => raw.replace('\n## ', '\n\n## '));
  const stale = bundleSubmit(p.root, files, baseReport(), 'stale-bundle.json');
  assert.equal(stale.code, 1, stale.out);
  assert.equal(stale.json.rule_id, 'REVIEW-SCHEMA-INVALID');
  assert.ok(findingsOf(stale, 'REVIEW-SCHEMA-INVALID').some((f) => /bundle_hash/.test(f.message)), stale.out);
});

test('CLI --files 参数：与 --file 互斥、缺值/缺 report/--recheck 组合 fail-closed exit 2，帮助包含 --files', () => {
  const p = cloneProject(base);
  const cases = [
    ['review', 'pack', '--file', p.docs.PRD, '--files', p.docs.MOD],
    ['review', 'pack', '--files'],
    ['review', 'pack', '--files='],
    ['review', 'pack', '--files', p.docs.PRD, '--recheck'],
    ['review', 'submit', '--files', p.docs.PRD],
    ['review', 'submit', '--file', p.docs.PRD, '--files', p.docs.MOD, '--report', 'r.json'],
  ];
  for (const args of cases) {
    const res = runGate(p.root, args);
    assert.equal(res.code, 2, `${args.join(' ')} 应 exit 2，实际 ${res.code}: ${res.out}`);
    assert.equal(res.json.rule_id, 'GATE-ARGS-UNKNOWN', `${args.join(' ')} rule_id：${res.out}`);
  }
  const help = runRepoCli(['--help']);
  assert.equal(help.code, 0, help.out);
  assert.ok(help.stdout.includes('--files'), help.out);
});
