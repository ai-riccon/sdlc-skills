import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_TASK, JUNIT_PASS_XML, MINIMAL_OPENAPI, OPENAPI_REL, cleanupTemp, cloneProject, createCleanProject,
  findingsOf, frontmatterKeys, initKit, integrityFields, makeCriticReport, makeTempDir, markTaskListDeveloped, markTaskListTested,
  mutateDoc, packReview, populateMatrix, readText, removeFile, removeStoredReview, replaceOnce, ruleIds, runGate,
  submitPass, submitReport, writeDoc, writeJunit, writeTaskPlan, writeText,
} from './helpers/sandbox.mjs';

let base;
before(() => { base = createCleanProject({ prefix: 'sdlc-stage-base-' }); });
after(() => { if (base) cleanupTemp(base.root); });

const FORBIDDEN_FM_KEYS = new Set([
  'status', 'review', 'approval', 'signature', 'signer', 'author', 'reviewer',
  'review_mode', 'review_decision', 'reviewer_kind', 'review_round', 'approval_status', 'handoff', 'lease',
]);
const FORBIDDEN_PROJECT_FILES = [
  '.sdlc/actors.yaml', '.sdlc/owners.yaml', '.sdlc/roles.yaml', '.sdlc/runners.yaml', '.sdlc/config.yaml',
  '.sdlc/runs', '.sdlc/handoffs', '.sdlc/exceptions', '.sdlc/audit', 'docs/00-governance/governance-seeds',
];

test('单人 + 多 Agent 全流程 G0–G8：无角色、无签批、无签批文件也能完成 0→1 交付', () => {
  const root = makeTempDir('sdlc-e2e-');
  initKit(root);
  const docs = {};
  const gate = (args) => runGate(root, args);

  // G0：kit 基座与 constitution
  let r = gate(['stage-check', '--phase', 'G0']);
  assert.equal(r.code, 0, r.out);
  assert.ok(r.json.evidence.some((x) => x.includes('kit 基座')));
  assert.ok(r.json.evidence.some((x) => x.includes('Constitution 校验通过')));

  // G1：PRD / MOD / FEAT（含独立 Critic 通过记录）
  for (const t of ['PRD', 'MOD', 'FEAT']) docs[t] = writeDoc(root, t).rel;
  for (const t of ['PRD', 'MOD', 'FEAT']) {
    const pass = submitPass(root, docs[t], { name: `g1-${t.toLowerCase()}.json` });
    assert.equal(pass.code, 0, pass.out);
  }
  r = gate(['stage-check', '--phase', 'G1']);
  assert.equal(r.code, 0, r.out);
  assert.equal(gate(['lint', '--path', docs.PRD, '--path', docs.MOD, '--path', docs.FEAT]).code, 0);

  // G2：TD / ADR + 条件性 API / DB / UIUX（含独立 Critic 通过记录）
  for (const t of ['TD', 'ADR', 'API', 'DB', 'UIUX']) docs[t] = writeDoc(root, t).rel;
  writeText(root, OPENAPI_REL, MINIMAL_OPENAPI);
  for (const t of ['TD', 'ADR', 'API', 'DB', 'UIUX']) {
    const pass = submitPass(root, docs[t], { name: `g2-${t.toLowerCase()}.json` });
    assert.equal(pass.code, 0, pass.out);
  }
  r = gate(['stage-check', '--phase', 'G2']);
  assert.equal(r.code, 0, r.out);

  // G3：TP / TC / TASK / TASKLIST；未 build 切片前必须拒绝，build 后通过
  for (const t of ['TP', 'TC', 'TASK', 'TASKLIST']) docs[t] = writeDoc(root, t).rel;
  const preDocpack = gate(['stage-check', '--phase', 'G3']);
  assert.equal(preDocpack.code, 1, preDocpack.out);
  assert.ok(ruleIds(preDocpack).includes('TASK-SLICE-SET-MATCH'), preDocpack.out);
  const build = gate(['docpack', 'build', '--path', docs.TASK]);
  assert.equal(build.code, 0, build.out);
  for (const t of ['TP', 'TC', 'TASK']) {
    const pass = submitPass(root, docs[t], { name: `g3-${t.toLowerCase()}.json` });
    assert.equal(pass.code, 0, pass.out);
  }
  r = gate(['stage-check', '--phase', 'G3']);
  assert.equal(r.code, 0, r.out);
  assert.equal(gate(['docpack', 'verify', '--task', DEFAULT_TASK]).code, 0);

  // G4：TASK 就绪
  r = gate(['stage-check', '--phase', 'G4']);
  assert.equal(r.code, 0, r.out);

  // G5：DELIVERY + 实现计划 + 真实 JUnit 证据 + 独立 Critic 通过结果（无签名/签卡）
  docs.DELIVERY = writeDoc(root, 'DELIVERY').rel;
  writeJunit(root, JUNIT_PASS_XML);
  writeTaskPlan(root, DEFAULT_TASK);
  markTaskListDeveloped(root, docs.TASKLIST);
  const review = submitPass(root, docs.DELIVERY, { name: 'e2e-delivery-pass.json' });
  assert.equal(review.code, 0, review.out);
  assert.equal(review.json.verdict, 'pass');
  r = gate(['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(r.code, 0, r.out);
  assert.ok(r.json.evidence.some((x) => x.includes('JUnit 证据')));
  assert.ok(r.json.evidence.some((x) => x.includes('Critic 审查结果通过')));

  // G6：TR / BUG / JUnit + 任务清单全部 AC 测试通过（TC 结果更新后重新提交 Critic 记录）
  for (const t of ['TR', 'BUG']) docs[t] = writeDoc(root, t).rel;
  markTaskListTested(root, docs.TASKLIST, docs.TC);
  for (const t of ['TR', 'BUG', 'TC']) {
    const pass = submitPass(root, docs[t], { name: `g6-${t.toLowerCase()}.json` });
    assert.equal(pass.code, 0, pass.out);
  }
  r = gate(['stage-check', '--phase', 'G6']);
  assert.equal(r.code, 0, r.out);

  // G7：RELEASE / ITER / RUNBOOK（SECURITY 条件性产出）
  for (const t of ['ITER', 'RELEASE', 'RUNBOOK', 'SECURITY']) docs[t] = writeDoc(root, t).rel;
  for (const t of ['ITER', 'RELEASE', 'RUNBOOK', 'SECURITY']) {
    const pass = submitPass(root, docs[t], { name: `g7-${t.toLowerCase()}.json` });
    assert.equal(pass.code, 0, pass.out);
  }
  r = gate(['stage-check', '--phase', 'G7']);
  assert.equal(r.code, 0, r.out);

  // G8：REVIEW 复盘/审查记录（INCIDENT / CR 条件性产出）
  for (const t of ['REVIEW', 'CR', 'INCIDENT']) docs[t] = writeDoc(root, t).rel;
  for (const t of ['REVIEW', 'CR', 'INCIDENT']) {
    const pass = submitPass(root, docs[t], { name: `g8-${t.toLowerCase()}.json` });
    assert.equal(pass.code, 0, pass.out);
  }
  r = gate(['stage-check', '--phase', 'G8']);
  assert.equal(r.code, 0, r.out);

  // 全量 22 类文档齐全：lint / docpack / trace / 全部阶段复核
  populateMatrix(root);
  assert.equal(Object.keys(docs).length, 22);
  const lint = gate(['lint']);
  assert.equal(lint.code, 0, lint.out);
  assert.equal(lint.json.checkedCount, 22);
  const trace = gate(['trace', '--junit', '.sdlc/evidence/junit.xml']);
  assert.equal(trace.code, 0, trace.out);
  for (const phase of ['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8']) {
    const phaseRes = gate(['stage-check', '--phase', phase]);
    assert.equal(phaseRes.code, 0, `${phase}: ${phaseRes.out}`);
  }

  // 无任何角色/签批/流程字段与配置文件：单一模式对单人/多 Agent 完全一致
  for (const [type, rel] of Object.entries(docs)) {
    const raw = readText(root, rel);
    const banned = frontmatterKeys(raw).filter((k) => FORBIDDEN_FM_KEYS.has(k));
    assert.deepEqual(banned, [], `${type} (${rel}) frontmatter 不得含流程字段：${banned.join(', ')}`);
  }
  for (const rel of FORBIDDEN_PROJECT_FILES) {
    assert.ok(!fs.existsSync(path.join(root, rel)), `项目不应生成流程配置文件：${rel}`);
  }
});

test('G0 负例：缺 constitution、占位 constitution、缺 kit 基座文件均 STAGE-CHECK-GATE', () => {
  const noConst = cloneProject(base);
  removeFile(noConst.root, '.sdlc/constitution.yaml');
  let r = runGate(noConst.root, ['stage-check', '--phase', 'G0']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'STAGE-CHECK-GATE').some((f) => /缺少 \.sdlc\/constitution\.yaml/.test(f.message)), r.out);

  const placeholder = cloneProject(base);
  writeText(placeholder.root, '.sdlc/constitution.yaml', 'project: "示例项目"\nprinciples:\n  - 待填写\n');
  r = runGate(placeholder.root, ['stage-check', '--phase', 'G0']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'STAGE-CHECK-GATE').some((f) => /仍为模板占位值/.test(f.message)), r.out);

  const noKit = cloneProject(base);
  removeFile(noKit.root, 'docs/00-governance/scripts/sdlc-gate.cjs');
  r = runGate(noKit.root, ['stage-check', '--phase', 'G0']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'STAGE-CHECK-GATE').some((f) => /G0 kit 基座缺失/.test(f.message)), r.out);
});

test('G1/G2 负例：缺必需交付物与文档错误被拦截；G2 条件性文档缺失不阻断', () => {
  const g1Missing = cloneProject(base);
  for (const rel of [g1Missing.docs.PRD, g1Missing.docs.MOD, g1Missing.docs.FEAT]) removeFile(g1Missing.root, rel);
  let r = runGate(g1Missing.root, ['stage-check', '--phase', 'G1']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'STAGE-CHECK-GATE').some((f) => /要求产出 PRD/.test(f.message)), r.out);
  assert.ok(findingsOf(r, 'STAGE-CHECK-GATE').some((f) => /要求产出 MOD/.test(f.message)), r.out);
  assert.ok(findingsOf(r, 'STAGE-CHECK-GATE').some((f) => /要求产出 FEAT/.test(f.message)), r.out);

  const g1Invalid = cloneProject(base);
  replaceOnce(g1Invalid.root, g1Invalid.docs.PRD, 'template_version: v4.0', 'template_version: v2.1');
  r = runGate(g1Invalid.root, ['stage-check', '--phase', 'G1']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'LINT-TEMPLATE-VERSION').length >= 1, r.out);

  const g2Conditional = cloneProject(base);
  for (const rel of [
    g2Conditional.docs.API, 'docs/design/auth/auth-api-001-card.openapi.yaml',
    g2Conditional.docs.DB, g2Conditional.docs.UIUX,
  ]) removeFile(g2Conditional.root, rel);
  r = runGate(g2Conditional.root, ['stage-check', '--phase', 'G2']);
  assert.equal(r.code, 0, r.out);

  const g2Missing = cloneProject(base);
  removeFile(g2Missing.root, g2Missing.docs.TD);
  r = runGate(g2Missing.root, ['stage-check', '--phase', 'G2']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'STAGE-CHECK-GATE').some((f) => /要求产出 TD/.test(f.message)), r.out);
});

test('G3/G4 负例：缺 TP/TC/TASK/TASKLIST、TASK 写域非法与 TASKLIST 缺失被拦截', () => {
  const missing = cloneProject(base);
  for (const rel of [missing.docs.TP, missing.docs.TC, missing.docs.TASK, missing.docs.TASKLIST]) removeFile(missing.root, rel);
  let r = runGate(missing.root, ['stage-check', '--phase', 'G3']);
  assert.equal(r.code, 1, r.out);
  for (const t of ['TP', 'TC', 'TASK', 'TASKLIST']) {
    assert.ok(findingsOf(r, 'STAGE-CHECK-GATE').some((f) => f.message.includes(`要求产出 ${t}`)), r.out);
  }

  const noTaskList = cloneProject(base);
  removeFile(noTaskList.root, noTaskList.docs.TASKLIST);
  r = runGate(noTaskList.root, ['stage-check', '--phase', 'G3']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'STAGE-CHECK-GATE').some((f) => /要求产出 TASKLIST/.test(f.message)), r.out);

  const noTask = cloneProject(base);
  removeFile(noTask.root, noTask.docs.TASK);
  r = runGate(noTask.root, ['stage-check', '--phase', 'G4']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'STAGE-CHECK-GATE').some((f) => /G4 要求存在 TASK 任务包/.test(f.message)), r.out);

  const badScope = cloneProject(base);
  replaceOnce(badScope.root, badScope.docs.TASK, '  - src/test/java/auth/**', '  - ../escape/**');
  r = runGate(badScope.root, ['stage-check', '--phase', 'G4']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASK-WRITE-SCOPE').some((f) => /不得包含 \.\. 越界路径/.test(f.message)), r.out);
});

test('G5 负例：缺 DELIVERY、缺/坏 JUnit、缺 Critic 结果与阻断 Critic 结果均被拦截', () => {
  const noDelivery = cloneProject(base);
  removeFile(noDelivery.root, noDelivery.docs.DELIVERY);
  let r = runGate(noDelivery.root, ['stage-check', '--phase', 'G5']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'STAGE-CHECK-GATE').some((f) => /G5 要求 DELIVERY 交付说明/.test(f.message)), r.out);

  const noJunit = cloneProject(base);
  removeFile(noJunit.root, '.sdlc/evidence/junit.xml');
  r = runGate(noJunit.root, ['stage-check', '--phase', 'G5']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'STAGE-CHECK-GATE').some((f) => /G5 要求真实 JUnit 证据/.test(f.message)), r.out);

  const badJunit = cloneProject(base);
  writeJunit(badJunit.root, `<?xml version="1.0"?><testsuite name="auth"><testcase classname="com.riccon.auth.CardFreezeServiceTest" name="freezeRejectsConsumption"><failure message="boom"/></testcase></testsuite>`);
  r = runGate(badJunit.root, ['stage-check', '--phase', 'G5']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TRACE-COVERAGE-JUNIT').length >= 1, r.out);

  const noCritic = cloneProject(base);
  removeFile(noCritic.root, '.sdlc/reviews');
  r = runGate(noCritic.root, ['stage-check', '--phase', 'G5']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'STAGE-CHECK-GATE').some((f) => /G5 要求独立 Critic 审查结果/.test(f.message)), r.out);

  const blocking = cloneProject(base);
  const pack = runGate(blocking.root, ['review', 'pack', '--file', blocking.docs.DELIVERY]);
  assert.equal(pack.code, 0, pack.out);
  const submit = submitReport(blocking.root, blocking.docs.DELIVERY, {
    schema_version: 'critic-report/v1',
    target: pack.json.target,
    target_hash: pack.json.target_hash,
    evidence_hash: pack.json.evidence_hash,
    verdict: 'revise',
    findings: [{ severity: 'major', summary: '交付说明缺少验证证据', evidence: '§5', suggestion: '补充命令退出码与证据路径' }],
    ...integrityFields({ docType: 'DELIVERY' }),
  }, 'blocking-g5.json');
  assert.equal(submit.code, 1, submit.out);
  r = runGate(blocking.root, ['stage-check', '--phase', 'G5']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'REVIEW-BLOCKING-FINDINGS').length >= 1, r.out);

  const taskNotDone = cloneProject(base);
  replaceOnce(taskNotDone.root, taskNotDone.docs.TASKLIST,
    '| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-01 | AC-AUTH-01-01 | TASK-AUTH-02-01 | 开发完成 | TC-AUTH-01-001 | 测试通过 | docs/tasks/auth-delivery.md；.sdlc/evidence/junit.xml |',
    '| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-01 | AC-AUTH-01-01 | TASK-AUTH-02-01 | 未开始 | TC-AUTH-01-001 | 测试通过 | docs/tasks/auth-delivery.md；.sdlc/evidence/junit.xml |');
  r = runGate(taskNotDone.root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'TASKLIST-CONSISTENCY').some((f) => /开发状态必须为 开发完成/.test(f.message)), r.out);
});

test('G6/G7/G8 负例：缺 TR、缺 RELEASE/ITER/RUNBOOK、缺 REVIEW 均被拦截', () => {
  const noTr = cloneProject(base);
  removeFile(noTr.root, noTr.docs.TR);
  let r = runGate(noTr.root, ['stage-check', '--phase', 'G6']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'STAGE-CHECK-GATE').some((f) => /要求产出 TR/.test(f.message)), r.out);

  const noG7 = cloneProject(base);
  for (const rel of [noG7.docs.RELEASE, noG7.docs.ITER, noG7.docs.RUNBOOK]) removeFile(noG7.root, rel);
  r = runGate(noG7.root, ['stage-check', '--phase', 'G7']);
  assert.equal(r.code, 1, r.out);
  for (const t of ['RELEASE', 'ITER', 'RUNBOOK']) {
    assert.ok(findingsOf(r, 'STAGE-CHECK-GATE').some((f) => f.message.includes(`要求产出 ${t}`)), r.out);
  }

  const noReview = cloneProject(base);
  removeFile(noReview.root, noReview.docs.REVIEW);
  r = runGate(noReview.root, ['stage-check', '--phase', 'G8']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'STAGE-CHECK-GATE').some((f) => /G8 要求质量复盘\/审查记录/.test(f.message)), r.out);

  const g6NotTested = cloneProject(base);
  replaceOnce(g6NotTested.root, g6NotTested.docs.TASKLIST,
    '| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-01 | AC-AUTH-01-01 | TASK-AUTH-02-01 | 开发完成 | TC-AUTH-01-001 | 测试通过 | docs/tasks/auth-delivery.md；.sdlc/evidence/junit.xml |',
    '| MOD-AUTH | FEAT-AUTH-01 | FR-AUTH-01-01 | AC-AUTH-01-01 | TASK-AUTH-02-01 | 开发完成 | TC-AUTH-01-001 | 未测试 | docs/tasks/auth-delivery.md；.sdlc/evidence/junit.xml |');
  r = runGate(g6NotTested.root, ['stage-check', '--phase', 'G6']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'STAGE-CHECK-GATE').some((f) => /G6.*AC-AUTH-01-01/.test(f.message)), r.out);
});

test('G1–G8 负例：阶段交付物缺Critic记录/记录过期/审查阻断均被拦截；TASKLIST 活文档除外', () => {
  const missingG2 = cloneProject(base);
  removeStoredReview(missingG2.root, missingG2.docs.API);
  let r = runGate(missingG2.root, ['stage-check', '--phase', 'G2']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'STAGE-CHECK-GATE').some((f) =>
    f.message.includes('G2 要求独立 Critic 审查结果') && f.message.includes(missingG2.docs.API)), r.out);

  const staleG1 = cloneProject(base);
  mutateDoc(staleG1.root, staleG1.docs.PRD, (raw) => raw.replace('\n## ', '\n\n## '));
  r = runGate(staleG1.root, ['stage-check', '--phase', 'G1']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'REVIEW-RESULT-STALE').some((f) => f.file === staleG1.docs.PRD), r.out);

  const blockingG7 = cloneProject(base);
  const pack = packReview(blockingG7.root, blockingG7.docs.RELEASE);
  assert.equal(pack.code, 0, pack.out);
  const blockingReport = makeCriticReport(pack.json, {
    findings: [{ severity: 'major', summary: '发布范围未验证', evidence: '§3', suggestion: '补充验证证据' }],
  });
  const submit = submitReport(blockingG7.root, blockingG7.docs.RELEASE, blockingReport, 'blocking-g7.json');
  assert.equal(submit.code, 1, submit.out);
  r = runGate(blockingG7.root, ['stage-check', '--phase', 'G7']);
  assert.equal(r.code, 1, r.out);
  assert.ok(findingsOf(r, 'REVIEW-BLOCKING-FINDINGS').some((f) => f.file === blockingG7.docs.RELEASE), r.out);

  const living = cloneProject(base);
  mutateDoc(living.root, living.docs.TASKLIST, (raw) => raw.replace('\n## ', '\n\n## '));
  r = runGate(living.root, ['stage-check', '--phase', 'G3']);
  assert.equal(r.code, 0, r.out);
});
