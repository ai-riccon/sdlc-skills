#!/usr/bin/env node
// v4 0→1 端到端示例：单人 + 多 Agent 同模式，无角色、无签批、无流程配置。
// 在系统临时目录用真实 install-kit.ps1 init 建立项目，渲染 22 类 v4 模板样例（原 21 类 + TASKLIST），
// 走通 lint / docpack / trace / review / stage-check G0–G8，并验证错误结果会被拦截。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_TASK, DEFAULT_TASK_PLAN_REL, OPENAPI_REL, cleanupTemp, cloneProject, createCleanProject,
  frontmatterKeys, removeFile, runGate, submitReport, makeCriticReport, packReview,
} from '../../tools/gate/test/helpers/sandbox.mjs';

const FORBIDDEN_FM_KEYS = new Set([
  'status', 'review', 'approval', 'signature', 'signer', 'author', 'reviewer',
  'review_mode', 'review_decision', 'reviewer_kind', 'review_round', 'approval_status', 'handoff', 'lease',
]);

let passed = 0;
function check(cond, label) {
  assert.ok(cond, label);
  passed++;
  console.log(`[PASS] ${label}`);
}

let project = null;
let negative = null;
try {
  console.log('=== sdlc-skills v4.0 0→1 示例（临时沙箱，无角色/无签批） ===');
  project = createCleanProject({ prefix: 'sdlc-demo-' });
  const { root, docs } = project;

  check(Object.keys(docs).length === 22, 'install-kit init 后按 v4 模板生成 22 类文档（原 21 类不删减 + 新增 TASKLIST）');
  check(fs.existsSync(path.join(root, OPENAPI_REL)), 'API 文档绑定同目录 OpenAPI 3.1 契约');
  check(fs.existsSync(path.join(root, '.sdlc', 'constitution.yaml')), 'G0 基线 .sdlc/constitution.yaml 已生成');
  check(fs.existsSync(path.join(root, DEFAULT_TASK_PLAN_REL)), '计划文件 .sdlc/plans/<TASK>.json（task-plan/v1）已生成');
  check(!fs.existsSync(path.join(root, '.sdlc', 'actors.yaml')) && !fs.existsSync(path.join(root, '.sdlc', 'owners.yaml')),
    '项目不存在 actors/owners/roles 等角色配置文件');

  const lint = runGate(root, ['lint']);
  check(lint.code === 0 && lint.json.checkedCount === 22 && lint.json.findings.length === 0, 'lint 检查全部 22 类文档通过（0 error）');

  const dpVerify = runGate(root, ['docpack', 'verify', '--task', 'TASK-AUTH-02-01']);
  check(dpVerify.code === 0 && dpVerify.json.findings.length === 0, 'docpack verify：TASK §2 引用与 §3 生成区切片一致');

  const trace = runGate(root, ['trace', '--junit', '.sdlc/evidence/junit.xml']);
  check(trace.code === 0 && trace.json.findings.length === 0, 'trace：矩阵 17 项齐全、AC↔TC↔JUnit 证据一致');

  const pack = packReview(root, docs.DELIVERY);
  check(pack.code === 0 && /^sha256:[0-9a-f]{64}$/.test(pack.json.target_hash) && pack.json.dimensions.length === 6,
    'review pack 输出目标哈希与 6 个独立 Critic 审查维度');
  check(pack.code === 0 && /^sha256:[0-9a-f]{64}$/.test(pack.json.evidence_hash)
    && pack.json.delivery_evidence && pack.json.report_template.evidence_hash === pack.json.evidence_hash,
    'DELIVERY review pack 自动附带 delivery_evidence、evidence_hash 与报告模板证据哈希绑定');
  const review = submitReport(root, docs.DELIVERY, makeCriticReport(pack.json), 'demo-critic-pass.json');
  check(review.code === 0 && review.json.verdict === 'pass' && review.json.blocking_count === 0,
    'review submit 校验并记录 critic-result/v1 通过结果');
  const storedDeliveryReview = JSON.parse(fs.readFileSync(path.join(root, review.json.result_path), 'utf8'));
  check(storedDeliveryReview.evidence_hash === pack.json.evidence_hash
    && storedDeliveryReview.evidence && storedDeliveryReview.evidence.mode === 'declared'
    && storedDeliveryReview.provenance && storedDeliveryReview.provenance.pack_version === '4.0.0',
    'DELIVERY 审查记录保存 evidence/evidence_hash/provenance');

  for (const phase of ['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8']) {
    const r = runGate(root, ['stage-check', '--phase', phase]);
    check(r.code === 0, `stage-check --phase ${phase} 通过`);
  }
  const g5Task = runGate(root, ['stage-check', '--phase', 'G5', '--task', DEFAULT_TASK]);
  check(g5Task.code === 0 && g5Task.json.evidence.some((x) => x.includes('G5 证据绑定')),
    'stage-check G5 --task 校验计划/write_scope/evidence_hash 绑定一致');

  const banned = [];
  for (const rel of Object.values(docs)) {
    for (const k of frontmatterKeys(fs.readFileSync(path.join(root, rel), 'utf8'))) {
      if (FORBIDDEN_FM_KEYS.has(k)) banned.push(`${rel}:${k}`);
    }
  }
  check(banned.length === 0, '22 类文档 frontmatter 无 status/review/approval/signature 等流程字段');

  // 负向证明：错误结果必须被对应规则拦截
  negative = cloneProject(project, 'sdlc-demo-neg-');
  const featAbs = path.join(negative.root, negative.docs.FEAT);
  const featRaw = fs.readFileSync(featAbs, 'utf8');
  const mutated = featRaw.replace('返回业务结果码 0', '返回正常结果');
  check(mutated !== featRaw, '负向样例可构造（AC 预期结果改为模糊词）');
  fs.writeFileSync(featAbs, mutated, 'utf8');
  const badLint = runGate(negative.root, ['lint', '--path', negative.docs.FEAT]);
  check(badLint.code === 1 && badLint.json.findings.some((f) => f.rule_id === 'LINT-AC-TESTABLE'),
    '错误 AC（模糊词“正常”）被 LINT-AC-TESTABLE 拦截（exit 1）');

  removeFile(negative.root, negative.docs.REVIEW);
  const badG8 = runGate(negative.root, ['stage-check', '--phase', 'G8']);
  check(badG8.code === 1 && badG8.json.findings.some((f) => f.rule_id === 'STAGE-CHECK-GATE'),
    '缺少 G8 交付物被 STAGE-CHECK-GATE 拦截（exit 1）');

  console.log(`[DEMO PASS] ${passed} 项断言全部通过（单人 + 多 Agent 同模式；无角色、无签批、无签名）`);
} catch (err) {
  console.error(`[DEMO FAIL] ${err && err.stack ? err.stack : err}`);
  process.exitCode = 1;
} finally {
  if (negative) cleanupTemp(negative.root);
  if (project) cleanupTemp(project.root);
}
