import test from 'node:test';
import YAML from 'yaml';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import * as F from './helpers/fixtures.mjs';

const LIB = F.LIB;
const KEYS = {
  licon: crypto.generateKeyPairSync('ed25519'),
  wangfang: crypto.generateKeyPairSync('ed25519'),
  zhaomin: crypto.generateKeyPairSync('ed25519'),
};
const PUB = (id) => JSON.stringify(KEYS[id].publicKey.export({ type: 'spki', format: 'pem' }));
function signPayload(actorId, payload) {
  return crypto.sign(null, Buffer.from(payload, 'utf8'), KEYS[actorId].privateKey).toString('base64');
}
const ACTORS = [
  'actors:',
  '  - id: licon', '    kind: human', '    name: 李聪', '    roles: [R1, R10]', '    signer_for: [PRD, MOD, FEAT, TD, ADR, TP, TR, ITER, RELEASE, RUNBOOK, DELIVERY]', `    public_key: ${PUB('licon')}`, '    active: true',
  '  - id: wangfang', '    kind: human', '    name: 王芳', '    roles: [R1, R10]', '    signer_for: [PRD, MOD, FEAT, TD, ADR, TP, TR, ITER, RELEASE, RUNBOOK, DELIVERY]', `    public_key: ${PUB('wangfang')}`, '    active: true',
  '  - id: zhaomin', '    kind: human', '    name: 赵敏', '    roles: [R2, R6]', '    signer_for: [TD, ADR, API, DB, UIUX, TASK]', `    public_key: ${PUB('zhaomin')}`, '    active: true', '',
].join('\n');

function strictRepo() {
  const root = F.initKitSandbox({ prefix: 'sdlc-v21-' });
  F.writeOwnersAndRoles(root);
  fs.writeFileSync(path.join(root, '.sdlc/actors.yaml'), ACTORS);
  fs.writeFileSync(path.join(root, '.sdlc/config.yaml'), 'strict: true\naudit_anchor: not_configured\naudit_anchor_reason: "test fixture explicit anchor waiver"\n');
  return root;
}

function criticPayload(request, rel, overrides = {}) {
  return {
    schema_version: 'critic-result/v2.1', request_id: request.request_id, target_hash: request.target_hash,
    prompt_sha256: request.prompt_sha256, reviewer_kind: 'external_agent', reviewer_run_id: 'critic-run-001', session_id: 'critic-fresh-session-002',
    verdict: 'accept', axes: { spec_compliance: 'pass', code_quality: 'pass' },
    rubric_scores: ['RD-01','RD-02','RD-03','RD-04','RD-05','RD-06','RD-07','RD-08','RD-09','RD-10','RD-11','RD-12'].map(id => ({ id, score: 4, passed: true, reason: '满足可读性要求。' })),
    items: ['SEM-FR-AC-SUFFICIENCY','SEM-AC-SCOPE-NO-CREEP','SEM-BR-CONSISTENCY-MATRIX','SEM-OPEN-ISSUE-HONESTY','SEM-API-MEANING','SEM-FEAT-DEP-DIRECTION'].map(rule_id => ({
      rule_id, subject_id: 'PRD-100 §1', verdict: 'pass', severity: 'P2', evidence: [{ file: rel, anchor: '§1' }], reason: '与上游对齐且可核对。',
    })),
    findings: [], evidence: [{ kind: '静态核验', file: rel, anchor: '§1-§11', detail: '结构与证据完整。' }],
    isolation_attestation: { fresh_context: true, read_only_sandbox: true, separate_workspace: true, verifiable_session_id: true },
    human_attestation: { attested_by: '王芳', attested_at: new Date().toISOString() },
    ...overrides,
  };
}

test('V21-ROLE: 未授权角色启动技能零写盘，授权角色生成 Run Lease', () => {
  const root = strictRepo();
  const before = fs.readdirSync(path.join(root, '.sdlc')).sort();
  const r1 = F.runCli(root, ['context', 'build', '--skill', 'sdlc-to-requirements', '--role', 'R2', '--actor', 'zhaomin', '--json']);
  assert.equal(r1.code, 1);
  assert.equal(r1.json.rule_id, 'ROLE-UNAUTHORIZED-SKILL');
  assert.deepEqual(fs.readdirSync(path.join(root, '.sdlc')).sort(), before, '越权启动必须零写盘');
  const r2 = F.runCli(root, ['context', 'build', '--skill', 'sdlc-to-requirements', '--role', 'R1', '--actor', 'licon', '--output', 'prd', '--json']);
  assert.equal(r2.code, 0);
  assert.equal(r2.json.role, 'R1');
  assert.ok(r2.json.lease?.run_id, '必须生成 Run Lease');
});

test('V21-REVIEW: 独立评审闭环（prompt_only 停下 → 隔离校验 → 整改/通过 → 终审卡 → 人工签发）', () => {
  const root = strictRepo();
  const doc = F.writeDoc(root, 'PRD');
  let r = F.runCli(root, ['context', 'build', '--skill', 'sdlc-to-requirements', '--role', 'R1', '--actor', 'licon', '--output', 'prd', '--json']);
  assert.equal(r.code, 0);
  const lease = r.json.lease.run_id;
  r = F.runCli(root, ['review-self', '--file', doc.rel, '--role', 'R1', '--actor', 'licon', '--output', 'prd', '--json']);
  assert.equal(r.code, 0);
  const stateAfterSelf = JSON.parse(fs.readFileSync(path.join(root, '.sdlc/reviews/PRD-100/state.json'), 'utf8'));
  assert.equal(stateAfterSelf.status, 'self_reviewed', 'review-self 后 state.json status 应为 self_reviewed');
  r = F.runCli(root, ['review-prepare', '--file', doc.rel, '--skill', 'sdlc-to-requirements', '--role', 'R1', '--actor', 'licon', '--run', lease, '--json']);
  assert.equal(r.code, 3, 'prompt_only 停下等待人类派发属于 ACTION_REQUIRED（exit 3）');
  assert.equal(r.json.status, 'awaiting_independent_review');
  assert.equal(r.json.request.dispatch_mode, 'prompt_only');
  const reqPath = path.join(root, r.json.request.prompt_path, '..', 'request-r1.json');
  const request = JSON.parse(fs.readFileSync(reqPath, 'utf8'));
  assert.ok(fs.existsSync(path.join(root, request.prompt_path)), '未验证自动派发时必须输出 prompt 供人类新会话派发');

  // 1) 隔离未证明：subagent 在 prompt_only 请求下被拒绝
  const badIso = criticPayload(request, doc.rel, { reviewer_kind: 'subagent' });
  delete badIso.human_attestation;
  fs.writeFileSync(path.join(root, 'bad-iso.json'), JSON.stringify(badIso));
  r = F.runCli(root, ['review-submit', '--file', doc.rel, '--report', path.join(root, 'bad-iso.json'), '--role', 'R10', '--json']);
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'REVIEWER-ISOLATION-UNVERIFIED');
  assert.equal(F.runCli(root, ['review-card', '--file', doc.rel, '--json']).code, 1, '无独立 accept 不得生成终审卡');

  // 2) 评审通过
  const good = criticPayload(request, doc.rel);
  fs.writeFileSync(path.join(root, 'good.json'), JSON.stringify(good));
  r = F.runCli(root, ['review-submit', '--file', doc.rel, '--report', path.join(root, 'good.json'), '--role', 'R10', '--json']);
  assert.equal(r.code, 0, r.json.message);
  assert.equal(r.json.computedOutcome, 'accept');

  // 3) 目标变化后旧结果失效
  const raw = fs.readFileSync(path.join(root, doc.rel), 'utf8');
  fs.writeFileSync(path.join(root, doc.rel), raw + '\n<!-- changed after accept -->\n');
  r = F.runCli(root, ['review-card', '--file', doc.rel, '--json']);
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'REVIEW-RESULT-STALE');
  fs.writeFileSync(path.join(root, doc.rel), raw);

  // 4) 终审卡与人类非作者签发
  r = F.runCli(root, ['review-card', '--file', doc.rel, '--json']);
  assert.equal(r.code, 0, r.json.message);
  assert.ok(fs.existsSync(path.join(root, r.json.cardPath)));
  r = F.runCli(root, ['approval-payload', '--file', doc.rel, '--signer', '王芳', '--role', 'R1', '--date', '2026-12-24', '--json']);
  assert.equal(r.code, 0, r.json.message);
  const payload = r.json.payload;
  assert.match(payload, /^SDLC-APPROVAL-v1\n/);
  // 负例：无签名 / 坏签名 / 作者自签，均必须拒绝且目标保持 draft
  r = F.runCli(root, ['approve', '--file', doc.rel, '--signer', '王芳', '--role', 'R1', '--date', '2026-12-24', '--json']);
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'APPROVAL-SIGNATURE-REQUIRED');
  const badSig = path.join(root, 'bad.sig');
  fs.writeFileSync(badSig, Buffer.from('not-a-valid-signature').toString('base64'));
  r = F.runCli(root, ['approve', '--file', doc.rel, '--signer', '王芳', '--role', 'R1', '--date', '2026-12-24', '--signature', badSig, '--json']);
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'APPROVAL-SIGNATURE-INVALID');
  const wrongKeySig = path.join(root, 'wrongkey.sig');
  fs.writeFileSync(wrongKeySig, signPayload('licon', payload));
  r = F.runCli(root, ['approve', '--file', doc.rel, '--signer', '王芳', '--role', 'R1', '--date', '2026-12-24', '--signature', wrongKeySig, '--json']);
  assert.equal(r.code, 1, '非签字人私钥签出的载荷不能通过签字人公钥验证');
  assert.equal(r.json.rule_id, 'APPROVAL-SIGNATURE-INVALID');
  const wfSig = path.join(root, 'wangfang.sig');
  fs.writeFileSync(wfSig, signPayload('wangfang', payload));
  r = F.runCli(root, ['approve', '--file', doc.rel, '--signer', '王芳', '--role', 'R1', '--date', '2026-12-24', '--signature', wfSig, '--json']);
  assert.equal(r.code, 0, r.json.message);
  const updated = fs.readFileSync(path.join(root, doc.rel), 'utf8');
  assert.match(updated, /status: effective/);
  assert.match(updated, /payload_sha256:/);
  assert.match(updated, /algorithm: ed25519/);
  // approve 成功后 best-effort 同步评审状态机：approved + approved_at + approval 快照；review-status 返回 completed
  const stateAfterApprove = JSON.parse(fs.readFileSync(path.join(root, '.sdlc/reviews/PRD-100/state.json'), 'utf8'));
  assert.equal(stateAfterApprove.status, 'approved');
  assert.ok(stateAfterApprove.approved_at, 'approve 后 state.json 应写 approved_at');
  assert.equal(stateAfterApprove.approval?.signer_id, 'wangfang');
  assert.equal(stateAfterApprove.approval?.signer_name, '王芳');
  assert.equal(stateAfterApprove.approval?.role, 'R1');
  assert.match(String(stateAfterApprove.approval?.content_sha256 || ''), /^sha256:[0-9a-f]{64}$/);
  assert.ok(stateAfterApprove.approval?.signed_at);
  const rsAfter = F.runCli(root, ['review-status', '--file', doc.rel, '--json']);
  assert.equal(rsAfter.code, 0);
  assert.equal(rsAfter.json.status, 'approved');
  assert.equal(rsAfter.json.next_action, 'completed');
  assert.equal(F.runCli(root, ['review-status', '--file', doc.rel, '--json']).json.message.includes('human_sign_or_reject'), false);
  // 审计日志 hash chain 必须完整且含签发事件；篡改后必报 AUDIT-CHAIN-BROKEN
  r = F.runCli(root, ['audit', 'verify', '--json']);
  assert.equal(r.code, 0, r.json.message);
  assert.ok(r.json.total >= 1);
  const exp = F.runCli(root, ['audit', 'export', '--out', '.sdlc/audit/export-test.json', '--json']);
  assert.equal(exp.code, 0, exp.json.message);
  assert.ok(fs.existsSync(path.join(root, '.sdlc/audit/export-test.json')), 'audit export 必须写出审计包');
  assert.match(exp.json.bundle_sha256 || '', /^[0-9a-f]{64}$/);
  const auditFile = path.join(root, '.sdlc/audit/events.jsonl');
  const auditRaw = fs.readFileSync(auditFile, 'utf8');
  fs.writeFileSync(auditFile, auditRaw.replace('document_approved', 'document_tampered'));
  r = F.runCli(root, ['audit', 'verify', '--json']);
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'AUDIT-CHAIN-BROKEN');
  fs.writeFileSync(auditFile, auditRaw);
});

test('V21-REVIEW: 连续 3 轮同一 finding 触发 REVIEW-ROUND-LIMIT 升级', () => {
  const root = strictRepo();
  const doc = F.writeDoc(root, 'PRD');
  let r = F.runCli(root, ['context', 'build', '--skill', 'sdlc-to-requirements', '--role', 'R1', '--actor', 'licon', '--output', 'prd', '--json']);
  const lease = r.json.lease.run_id;
  F.runCli(root, ['review-self', '--file', doc.rel, '--role', 'R1', '--actor', 'licon', '--output', 'prd', '--json']);
  for (let round = 1; round <= 3; round++) {
    // 每轮目标内容/评审状态变化后，作者必须先重新自检，再进入独立评审
    F.runCli(root, ['review-self', '--file', doc.rel, '--role', 'R1', '--actor', 'licon', '--output', 'prd', '--json']);
    r = F.runCli(root, ['review-prepare', '--file', doc.rel, '--skill', 'sdlc-to-requirements', '--role', 'R1', '--actor', 'licon', '--run', lease, '--json']);
    assert.equal(r.code, 3, `round ${round} prepare prompt_only expected exit 3: ${r.json.message}`);
    const request = JSON.parse(fs.readFileSync(path.join(root, '.sdlc/reviews/PRD-100/request-r' + round + '.json'), 'utf8'));
    const bad = criticPayload(request, doc.rel, { verdict: 'needs_revision' });
    bad.items[0].verdict = 'fail'; bad.items[0].reason = 'AC 缺少可观察结果'; bad.items[0].severity = 'P0'; bad.axes.spec_compliance = 'fail';
    bad.findings = [{ finding_id: 'F-1', severity: 'P0', axis: 'spec', file: doc.rel, anchor: '§1', issue: 'AC 缺少可观察结果', evidence: '§1', required_fix: '补充可观察结果', verification: '重跑 lint' }];
    const p = path.join(root, `bad-r${round}.json`);
    fs.writeFileSync(p, JSON.stringify(bad));
    r = F.runCli(root, ['review-submit', '--file', doc.rel, '--report', p, '--role', 'R10', '--json']);
    if (round < 3) assert.equal(r.code, 0, `round ${round} submit expected needs_revision: ${r.json.message}`);
    else { assert.equal(r.code, 1, `round 3 expected REVIEW-ROUND-LIMIT: ${JSON.stringify(r.json).slice(0, 500)}`); assert.equal(r.json.rule_id, 'REVIEW-ROUND-LIMIT'); }
  }
});

test('V21-RUNNER: 自动派发必须 verified + subprocess + 5 项隔离能力全部可验证，否则 prompt_only', () => {
  const root = strictRepo();
  let cap = LIB.getRunnerCapability(root, 'sdlc-to-requirements');
  assert.equal(cap.can_auto_dispatch, false);
  assert.equal(cap.mode, 'prompt_only');
  fs.writeFileSync(path.join(root, '.sdlc/runners.yaml'), [
    'active_adapter: mock', 'adapters:', '  mock:', '    type: subprocess', '    command: [node, scripts/mock-critic.mjs]',
    '    verified: true', '    capabilities:', '      subagent_dispatch: true', '      fresh_context: true', '      read_only_sandbox: true', '      separate_workspace: true', '      verifiable_session_id: true', '',
  ].join('\n'));
  cap = LIB.getRunnerCapability(root, 'sdlc-to-requirements');
  assert.equal(cap.can_auto_dispatch, true);
  assert.equal(cap.mode, 'auto_if_verified');
  fs.writeFileSync(path.join(root, '.sdlc/runners.yaml'), 'active_adapter: mock\nadapters:\n  mock:\n    type: subprocess\n    command: [node, x.mjs]\n    verified: true\n    capabilities:\n      subagent_dispatch: true\n      fresh_context: true\n');
  cap = LIB.getRunnerCapability(root, 'sdlc-to-requirements');
  assert.equal(cap.can_auto_dispatch, false, '缺少隔离能力必须退回 prompt_only');
});

test('V21-WORKFLOW: 阶段交接绑定上游哈希，上游变化即 FLOW-HANDOFF-STALE', () => {
  const base = F.getUnitBase();
  const leaseRoot = F.initKitSandbox({ prefix: 'sdlc-v21-flow-' });
  F.writeOwnersAndRoles(leaseRoot);
  fs.writeFileSync(path.join(leaseRoot, '.sdlc/actors.yaml'), ACTORS);
  // 用 unitBase 的完整生效文档做阶段门测试
  const root = base.root;
  fs.writeFileSync(path.join(root, '.sdlc/actors.yaml'), ACTORS);
  fs.writeFileSync(path.join(root, '.sdlc/config.yaml'), 'strict: true\naudit_anchor: not_configured\naudit_anchor_reason: "test fixture explicit anchor waiver"\n');
  fs.writeFileSync(path.join(root, '.sdlc/constitution.yaml'), 'project: SDLC 测试项目\nprinciples:\n  - 人类负责关键评审与签发，Agent 不得签发。\n');
  fs.writeFileSync(path.join(root, '.sdlc/runners.yaml'), 'active_adapter: ""\nrunners:\n  - id: auto-subagent\n    capabilities: { subagent_dispatch: true, fresh_context: true, read_only_sandbox: true, separate_workspace: true, verifiable_session_id: true, subagent_dispatch_verified: true }\n');
  const cr = LIB.createHandoff({ repoRoot: root, phase: 'G0', fromRole: 'R10', toRole: 'R1', toSkill: 'sdlc-to-requirements', actor: 'licon' });
  assert.equal(cr.ok, true, cr.message);
  assert.equal(LIB.verifyHandoffs(root).stale, 0);
  const sc = LIB.stageCheck({ repoRoot: root, phase: 'G1' });
  assert.equal(sc.ok, true, JSON.stringify(sc.findings));
  // 修改 G0 交接绑定的治理基座文件（actors.yaml）=> handoff 过期
  fs.appendFileSync(path.join(root, '.sdlc/actors.yaml'), '\n# changed after handoff\n');
  const v = LIB.verifyHandoffs(root);
  assert.ok(v.stale >= 1);
  assert.equal(v.findings[0].rule_id, 'FLOW-HANDOFF-STALE');
});

test('V21-REWORK: 1/100 口径、零事件样本阈值与防虚假宣称', () => {
  const root = strictRepo();
  const z = 1.959963984540054;
  const need30 = Math.ceil(z * z * (1 / 0.003 - 1));
  assert.equal(need30, LIB.requiredHandoffsForZeroEvent(0.3));
  assert.ok(LIB.wilsonUpper(0, need30) < 0.003);
  assert.ok(LIB.wilsonUpper(0, need30 - 1) >= 0.003);

  // 未冻结基线、无样本 → 不得宣称
  let m = LIB.computeReworkMetrics({ repoRoot: root });
  assert.equal(m.claimedRework100xSupported, false);
  assert.ok(m.claim_blockers.length > 0);

  // 冻结合法基线但 H 不足 → 仍不得宣称 100 倍
  const fb = LIB.freezeBaseline({ repoRoot: root, baselineId: 'BL-001', rBaseline: 0.3, h: 100, w: 30, source: 'measured', frozenCommit: '287e0437' });
  assert.equal(fb.ok, true);
  fs.mkdirSync(path.join(root, '.sdlc/metrics'), { recursive: true });
  const lines = [];
  for (let i = 0; i < 10; i++) lines.push(JSON.stringify({ handoff_id: `H-${i}`, outcome: 'accepted', created_at: new Date().toISOString() }));
  fs.writeFileSync(path.join(root, '.sdlc/metrics/rework-events.jsonl'), lines.join('\n') + '\n');
  m = LIB.computeReworkMetrics({ repoRoot: root });
  assert.equal(m.observed.H, 10);
  assert.equal(m.observed.R_post, 0);
  assert.equal(m.claimedRework100xSupported, false);
  assert.ok(m.claim_blockers.some(x => /样本量不足/.test(x)));

  // 篡改基线 integrity → 阻止
  const bpath = path.join(root, '.sdlc/metrics/rework-baseline.json');
  const b = JSON.parse(fs.readFileSync(bpath, 'utf8'));
  b.r_baseline = 0.9;
  fs.writeFileSync(bpath, JSON.stringify(b));
  m = LIB.computeReworkMetrics({ repoRoot: root });
  assert.ok(m.claim_blockers.some(x => /integrity_sha256/.test(x)));
});

test('V21-EXEC: 严格模式 exec preflight 强制有效 Run Lease，无租约或租约技能不匹配均阻断', () => {
  const base = F.getUnitBase();
  const root = base.root;
  fs.writeFileSync(path.join(root, '.sdlc/actors.yaml'), ACTORS);
  fs.writeFileSync(path.join(root, '.sdlc/config.yaml'), 'strict: true\naudit_anchor: not_configured\naudit_anchor_reason: "test fixture explicit anchor waiver"\n');
  const hasRule = (r, id) => Array.isArray(r.json?.findings) && r.json.findings.some(f => f.rule_id === id);

  let r = F.runCli(root, ['exec', 'preflight', '--task', 'TASK-AUTH-02-01', '--json']);
  assert.notEqual(r.code, 0);
  assert.ok(hasRule(r, 'EXEC-LEASE-REQUIRED'), '严格模式无 --run 必须触发 EXEC-LEASE-REQUIRED');

  // R2 的租约不能用于实现 preflight
  r = F.runCli(root, ['context', 'build', '--skill', 'sdlc-to-tech-design', '--role', 'R2', '--actor', 'zhaomin', '--output', 'td', '--json']);
  assert.equal(r.code, 0, r.json?.message);
  const wrongLease = r.json.lease.run_id;
  r = F.runCli(root, ['exec', 'preflight', '--task', 'TASK-AUTH-02-01', '--run', wrongLease, '--json']);
  assert.notEqual(r.code, 0);
  assert.ok(hasRule(r, 'EXEC-LEASE-REQUIRED'), '非 R6/实现技能租约必须被拒绝');

  // R6 用 sdlc-implement 生成租约后，不再触发租约类错误
  r = F.runCli(root, ['context', 'build', '--skill', 'sdlc-implement', '--role', 'R6', '--actor', 'zhaomin', '--json']);
  assert.equal(r.code, 0, r.json?.message);
  const goodLease = r.json.lease.run_id;
  r = F.runCli(root, ['exec', 'preflight', '--task', 'TASK-AUTH-02-01', '--run', goodLease, '--role', 'R6', '--actor', 'zhaomin', '--json']);
  assert.equal(hasRule(r, 'EXEC-LEASE-REQUIRED'), false, '合法 R6 实现租约不应再报租约错误');
});

test('V21-REVIEW: 已验证 subprocess adapter 自动派发独立评审并进入 human-review', () => {
  const root = strictRepo();
  const mockScript = [
    "let raw=''; process.stdin.on('data', d => raw += d); process.stdin.on('end', () => {",
    '  const req = JSON.parse(raw);',
    "  const rules = ['SEM-FR-AC-SUFFICIENCY','SEM-AC-SCOPE-NO-CREEP','SEM-BR-CONSISTENCY-MATRIX','SEM-OPEN-ISSUE-HONESTY','SEM-API-MEANING','SEM-FEAT-DEP-DIRECTION'];",
    '  const readIds = Array.from({length: 12}, (_, i) => `RD-${String(i + 1).padStart(2, \'0\')}`);',
    '  const iso = { fresh_context: true, read_only_sandbox: true, separate_workspace: true, verifiable_session_id: true };',
    "  const result = { schema_version: 'critic-result/v2.1', request_id: req.request_id, target_hash: req.target_hash, prompt_sha256: req.prompt_sha256, reviewer_kind: 'subagent', reviewer_run_id: 'critic-auto-run-001', session_id: 'critic-auto-session-002', verdict: 'accept', axes: { spec_compliance: 'pass', code_quality: 'pass' }, rubric_scores: readIds.map(id => ({ id, score: 4, passed: true, reason: '满足可读性要求。' })), items: rules.map(rule_id => ({ rule_id, subject_id: 'PRD-100 §1', verdict: 'pass', severity: 'P2', evidence: [{ file: req.target, anchor: '§1' }], reason: '独立核验通过。' })), findings: [], evidence: [{ kind: '静态核验', file: req.target, anchor: '§1-§11', detail: '独立快照与上游契约一致。' }], isolation_attestation: iso };",
    "  console.log(JSON.stringify({ session_id: 'critic-auto-session-002', reviewer_run_id: 'critic-auto-run-001', isolation_attestation: iso, result }));",
    '});',
  ].join('\n');
  fs.writeFileSync(path.join(root, '.sdlc/mock-critic.mjs'), mockScript);
  fs.writeFileSync(path.join(root, '.sdlc/runners.yaml'), [
    'active_adapter: mock', 'adapters:', '  mock:', '    type: subprocess', '    command: [node, .sdlc/mock-critic.mjs]',
    '    verified: true', '    capabilities:', '      subagent_dispatch: true', '      fresh_context: true', '      read_only_sandbox: true', '      separate_workspace: true', '      verifiable_session_id: true', '',
  ].join('\n'));
  const doc = F.writeDoc(root, 'PRD');
  let r = F.runCli(root, ['context', 'build', '--skill', 'sdlc-to-requirements', '--role', 'R1', '--actor', 'licon', '--output', 'prd', '--json']);
  assert.equal(r.code, 0);
  const lease = r.json.lease.run_id;
  assert.equal(F.runCli(root, ['review-self', '--file', doc.rel, '--role', 'R1', '--actor', 'licon', '--json']).code, 0);
  r = F.runCli(root, ['review-prepare', '--file', doc.rel, '--skill', 'sdlc-to-requirements', '--role', 'R1', '--actor', 'licon', '--run', lease, '--json']);
  assert.equal(r.code, 0, r.json.message);
  assert.equal(r.json.dispatch?.ok, true, `自动派发应成功：${JSON.stringify(r.json.dispatch || r.json).slice(0, 500)}`);
  assert.equal(r.json.computedOutcome, 'accept');
  assert.equal(r.json.state?.status, 'independent_review_passed');
  // review-status 给出下一步人类终审
  const rs = F.runCli(root, ['review-status', '--file', doc.rel, '--json']);
  assert.equal(rs.code, 0);
  assert.equal(rs.json.next_action, 'human_final_review_and_approve');
  const receiptPath = path.join(root, '.sdlc/reviews/PRD-100/dispatch-receipt-r1.json');
  assert.ok(fs.existsSync(receiptPath), '自动派发必须落盘 dispatch-receipt');
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
  assert.equal(receipt.session_id, 'critic-auto-session-002');
  assert.equal(receipt.reviewer_run_id, 'critic-auto-run-001');
  const auditEvents = fs.readFileSync(path.join(root, '.sdlc/audit/events.jsonl'), 'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse);
  assert.ok(auditEvents.some(e => e.type === 'review_dispatched' && e.request_id === receipt.request_id), '自动派发必须进入审计链');
});

test('V21-EXCEPTION: R10 人类验签紧急例外 ≤7 天，自动生成补偿评审 TASK，过期/缺任务可审计', () => {
  const root = strictRepo();
  const doc = F.writeDoc(root, 'PRD');
  const expires = new Date(Date.now() + 2 * 86400000).toISOString();
  const comp = new Date(Date.now() + 3 * 86400000).toISOString();
  const reason = '生产阻断缺陷紧急放行';
  let r = F.runCli(root, ['exception-payload', '--file', doc.rel, '--actor', 'licon', '--expires', expires, '--compensating-review', comp, '--reason', reason, '--json']);
  assert.equal(r.code, 0, r.json?.message);
  const payloadText = r.json.payload;
  const payloadMeta = r.json;
  assert.match(String(payloadMeta.exception_id), /^EX-\d{4}-\d{3}$/, '例外编号必须符合契约 EX-YYYY-NNN');
  assert.match(String(payloadMeta.compensating_task_code), /^TASK-EX-\d{2}-\d{2}$/);
  assert.ok(String(payloadMeta.created_at || '').trim(), '载荷必须绑定 created_at');
  // --compensating-review 必须是 ISO 日期时间，不是 TASK 编号
  r = F.runCli(root, ['exception-payload', '--file', doc.rel, '--actor', 'licon', '--expires', expires, '--compensating-review', 'TASK-COMP-01', '--reason', reason, '--json']);
  assert.equal(r.code, 2);
  assert.match(String(r.json?.message), /compensating-review.*ISO/);
  const sigPath = path.join(root, 'exception.sig');
  fs.writeFileSync(sigPath, signPayload('licon', payloadText));
  const idArgs = ['--id', payloadMeta.exception_id, '--task-code', payloadMeta.compensating_task_code, '--created-at', payloadMeta.created_at];

  // 无签名/非 R10/Agent 环境均拒绝
  r = F.runCli(root, ['exception', 'create', '--file', doc.rel, ...idArgs, '--reason', reason, '--expires', expires, '--compensating-review', comp, '--actor', 'licon', '--output', 'prd', '--json']);
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'EXCEPTION-SIGNATURE-REQUIRED');
  r = F.runCli(root, ['exception', 'create', '--file', doc.rel, ...idArgs, '--reason', reason, '--expires', expires, '--compensating-review', comp, '--actor', 'wangfang', '--signature', sigPath, '--json']);
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'EXCEPTION-SIGNATURE-INVALID');
  r = F.runCli(root, ['exception', 'create', '--file', doc.rel, ...idArgs, '--reason', reason, '--expires', expires, '--compensating-review', comp, '--actor', 'licon', '--signature', sigPath, '--json'], { env: { ...process.env, DOUBAO_AGENT: '1' } });
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'EXCEPTION-AGENT-FORBIDDEN');

  // 合法例外：生成记录 + 补偿评审 TASK + 审计事件
  r = F.runCli(root, ['exception', 'create', '--file', doc.rel, ...idArgs, '--reason', reason, '--expires', expires, '--compensating-review', comp, '--actor', 'licon', '--signature', sigPath, '--json']);
  assert.equal(r.code, 0, r.json?.message);
  const rec = r.json.exception;
  assert.match(rec.exception_id, /^EX-\d{4}-\d{3}$/);
  assert.equal(rec.allow_effective, false, '未传 --allow-effective 时签名绑定 false');
  assert.match(String(rec.file_sha256 || ''), /^sha256:[0-9a-f]{64}$/);
  assert.ok(String(rec.signature || '').length > 20, '例外记录必须落盘签名材料');
  assert.match(String(rec.compensating_task_code || ''), /^TASK-EX-\d{2}-\d{2}$/);
  assert.ok(String(r.json.compensating_task_path).startsWith('docs/tasks/ex/'), '补偿评审 TASK 应位于 docs/tasks/ex/ 下');
  assert.ok(fs.existsSync(path.join(root, r.json.record_path)));
  const savedRec = JSON.parse(fs.readFileSync(path.join(root, r.json.record_path), 'utf8'));
  assert.equal(savedRec.file_sha256, rec.file_sha256);
  assert.equal(savedRec.signature, rec.signature);
  assert.ok(fs.existsSync(path.join(root, r.json.compensating_task_path)), '必须自动生成补偿评审 TASK');
  assert.match(fs.readFileSync(path.join(root, r.json.compensating_task_path), 'utf8'), new RegExp(rec.exception_id));
  const taskLint = F.runCli(root, ['lint', '--path', r.json.compensating_task_path, '--json']);
  assert.equal(taskLint.code, 0, `补偿评审 TASK 必须通过 lint：${JSON.stringify(taskLint.json?.findings || taskLint.stdout)}`);

  let list = F.runCli(root, ['exception', 'list', '--active', '--json']);
  assert.equal(list.code, 0);
  assert.equal(list.json.active, 1);
  let ver = F.runCli(root, ['exception', 'verify', '--json']);
  assert.equal(ver.code, 0, ver.json?.message);
  ver = F.runCli(root, ['audit', 'verify', '--json']);
  assert.equal(ver.code, 0);
  assert.ok(ver.json.total >= 1, '例外登记必须写入 hash-chain 审计日志');

  // 删除补偿任务后必须被审计发现
  fs.rmSync(path.join(root, r.json.compensating_task_path));
  ver = F.runCli(root, ['exception', 'verify', '--json']);
  assert.equal(ver.code, 1);
  assert.ok(ver.json.findings.some(f => f.rule_id === 'EXCEPTION-NO-COMPENSATING-TASK'));
});

test('V21-APPROVAL: 检测到 Agent 自动化环境时严格模式拒签（APPROVAL-AGENT-FORBIDDEN）', () => {
  const root = strictRepo();
  const doc = F.writeDoc(root, 'PRD');
  const r = F.runCli(root, ['approve', '--file', doc.rel, '--signer', '王芳', '--role', 'R1', '--json'], { env: { ...process.env, CLAUDECODE: '1' } });
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'APPROVAL-AGENT-FORBIDDEN');
  assert.match(fs.readFileSync(path.join(root, doc.rel), 'utf8'), /status: draft/, '拒签后文档必须保持 draft 未改');
});

test('V21-CR-PROPAGATION: CR 目标沿正文/字段引用 BFS 传播到 FEAT/TD/TASK 间接受影响文档', () => {
  const mk = (code, type, relPath, body, fields = {}) => ({ code, type, relPath, absPath: relPath, body, fields, frontmatter: {}, tables: [], kv: {}, sections: [] });
  const cr = mk('CR-100', 'CR', 'docs/change-requests/cr-100.md', '目标：PRD-100', { '目标文档': 'PRD-100' });
  const prd = mk('PRD-100', 'PRD', 'docs/requirements/prd-100.md', '总纲', {});
  const feat = mk('FEAT-100', 'FEAT', 'docs/requirements/feat-100.md', '实现 PRD-100 的冻结能力', { '所属总纲': 'PRD-100' });
  const td = mk('TD-100', 'TD', 'docs/design/td-100.md', '依据 FEAT-100 实现架构', { '对应特性': 'FEAT-100' });
  const task = mk('TASK-100', 'TASK', 'docs/tasks/task-100.md', '任务实现见 TD-100', {});
  const unrelated = mk('TASK-900', 'TASK', 'docs/tasks/task-900.md', '无关任务', {});
  const docs = [cr, prd, feat, td, task, unrelated];
  const docsByCode = new Map();
  for (const d of docs) docsByCode.set(d.code, [...(docsByCode.get(d.code) || []), d]);
  const impact = LIB.computeCrImpact({ docs, docsByCode }, cr);
  assert.deepEqual(impact.direct, ['PRD-100']);
  const indirect = Object.fromEntries(impact.indirect.map(i => [i.code, i.via]));
  assert.equal(indirect['FEAT-100'], 'PRD-100');
  assert.equal(indirect['TD-100'], 'FEAT-100');
  assert.equal(indirect['TASK-100'], 'TD-100');
  assert.equal(indirect['TASK-900'], undefined, '无引用的无关任务不得被误标受影响');
  assert.ok(impact.indirect.every(i => i.depth >= 1));
});

test('V21-JUNIT-PROVENANCE: 要求 CI=true 与 commit 匹配，拒绝无 provenance/本地伪造/过时 commit 的 JUnit', () => {
  const xmlOk = '<testsuites><testsuite name="TR-100" tests="1" commit="abcdef1234567890" ci="true"><testcase classname="c" name="t"/></testsuite></testsuites>';
  const xmlProp = '<testsuites><testsuite name="TR-100"><properties><property name="git_sha" value="abcdef1234567890"/><property name="ci" value="true"/></properties><testcase classname="c" name="t"/></testsuite></testsuites>';
  const xmlNoProv = '<testsuites><testsuite name="TR-100"><testcase classname="c" name="t"/></testsuite></testsuites>';
  const xmlLocal = '<testsuites><testsuite name="TR-100" commit="abcdef1234567890"><testcase classname="c" name="t"/></testsuite></testsuites>';
  const ok1 = LIB.evaluateJunitProvenance(xmlOk, 'abcdef1234567890abcdef1234567890abcdef12', true);
  assert.equal(ok1.ok, true, ok1.message);
  assert.equal(LIB.evaluateJunitProvenance(xmlProp, 'abcdef1234567890', true).ok, true);
  const noProv = LIB.evaluateJunitProvenance(xmlNoProv, 'abcdef1234567890', true);
  assert.equal(noProv.ok, false);
  assert.equal(noProv.rule_id, 'TRACE-JUNIT-UNATTESTED');
  const local = LIB.evaluateJunitProvenance(xmlLocal, 'abcdef1234567890', true);
  assert.equal(local.ok, false);
  assert.equal(local.rule_id, 'TRACE-JUNIT-UNATTESTED');
  const stale = LIB.evaluateJunitProvenance(xmlOk, '0000000000000000', true);
  assert.equal(stale.ok, false);
  assert.equal(stale.rule_id, 'TRACE-EVIDENCE-COMMIT-MISMATCH');
  const noExpected = LIB.evaluateJunitProvenance(xmlOk, null, true);
  assert.equal(noExpected.ok, false);
  assert.equal(noExpected.rule_id, 'TRACE-JUNIT-UNATTESTED');
});

test('V21-RETRY-LIMIT: 同一 TASK 连续 3 次门禁失败触发 EXEC-RETRY-LIMIT，R2/R6/R10 决策新 TASK/CR 后解除', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-v21-retry-' });
  const taskRel = 'docs/tasks/TASK-RETRY-01-demo.md';
  F.writeFileEnsured(path.join(root, taskRel), ['---', 'code: TASK-RETRY-01', 'status: draft', 'template_version: v2.1', 'title: 重试上限演示', 'write_scope:', '  - "src/**"', '---', '', '# 重试上限演示', '', '## 完成判据', '', '- [ ] 完成', ''].join('\n'));
  let last;
  for (let i = 1; i <= 3; i++) {
    last = F.runCli(root, ['exec', 'preflight', '--task', 'TASK-RETRY-01']);
    const h = LIB.retryStatus({ repoRoot: root, task: 'TASK-RETRY-01' });
    if (i < 3) {
      assert.equal(h.blocked, false, `第 ${i} 次失败不应提前触发上限`);
      assert.equal(last.json.findings.some(f => f.rule_id === 'EXEC-RETRY-LIMIT'), false);
    } else {
      assert.equal(h.blocked, true, '第 3 次连续失败后必须进入 blocked');
      assert.ok(last.json.findings.some(f => f.rule_id === 'EXEC-RETRY-LIMIT'), '第 3 次失败响应必须包含 EXEC-RETRY-LIMIT');
    }
  }
  // 达到上限后即使再次调用也被 fail-closed 拒绝
  const blocked = F.runCli(root, ['exec', 'preflight', '--task', 'TASK-RETRY-01']);
  assert.equal(blocked.code, 1);
  assert.ok(blocked.json.findings.some(f => f.rule_id === 'EXEC-RETRY-LIMIT' && /连续失败/.test(f.message)));
  // 必须提供 R2/R6/R10 决策引用的新 TASK/CR 才能解除
  const badResolve = F.runCli(root, ['retry', 'resolve', '--task', 'TASK-RETRY-01', '--rule', 'EXEC-SCOPE-GATE', '--decision', '']);
  assert.notEqual(badResolve.code, 0, '无 decisionRef 的解除必须被拒绝');
  const streaksAll = LIB.retryStatus({ repoRoot: root, task: 'TASK-RETRY-01' }).streaks;
  for (const s of streaksAll) {
    assert.equal(F.runCli(root, ['retry', 'resolve', '--task', 'TASK-RETRY-01', '--rule', s.ruleId, '--decision', 'CR-2026-001']).code, 0);
  }
  assert.equal(LIB.retryStatus({ repoRoot: root, task: 'TASK-RETRY-01' }).blocked, false);
});

test('V21-REFLOW-48H: 逃逸归因 CR 超过 48h 缺 gate_improvement_ref 被 reflow 检出', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-v21-reflow-' });
  const crRel = F.SAMPLE_PLACEMENT.CR.relPath;
  const old = new Date(Date.now() - 72 * 3600 * 1000).toISOString();
  F.writeFileEnsured(path.join(root, crRel), ['---', 'code: CR-REFLOW-01', 'title: 逃逸归因演示', 'status: draft', 'template_version: v2.1', 'should_gate_have_caught: "yes"', `closed_at: ${old}`, '---', '', '# 逃逸归因演示', '', '## 1. 变更摘要', '演示', ''].join('\n'));
  const rep = LIB.reflowSlaReport({ repoRoot: root });
  assert.equal(rep.ok, false);
  assert.ok(rep.overdue.some(o => o.code === 'CR-REFLOW-01' && /48h/.test(o.reason) || /gate_improvement_ref/.test(o.reason)));
  const cli = F.runCli(root, ['reflow']);
  assert.equal(cli.code, 1);
  assert.equal(cli.json.overdue.length >= 1, true);
});

function g0ReadyStrict() {
  const root = strictRepo();
  fs.writeFileSync(path.join(root, '.sdlc/constitution.yaml'), 'project: SDLC 测试项目\nprinciples:\n  - 人类负责关键评审与签发，Agent 不得签发。\n');
  fs.writeFileSync(path.join(root, '.sdlc/runners.yaml'), 'active_adapter: ""\nrunners: []\n');
  return root;
}

function startPromptOnlyReview(root, doc, { role = 'R1', actor = 'licon', skill = 'sdlc-to-requirements', output = 'prd' } = {}) {
  let r = F.runCli(root, ['context', 'build', '--skill', skill, '--role', role, '--actor', actor, '--output', output, '--json']);
  assert.equal(r.code, 0, r.json?.message || r.stdout.slice(-400));
  const lease = r.json.lease.run_id;
  r = F.runCli(root, ['review-self', '--file', doc.rel, '--role', role, '--actor', actor, '--output', output, '--json']);
  assert.equal(r.code, 0, r.json?.message || r.stdout.slice(-400));
  r = F.runCli(root, ['review-prepare', '--file', doc.rel, '--skill', skill, '--role', role, '--actor', actor, '--run', lease, '--json']);
  assert.equal(r.code, 3, `prompt_only review-prepare 必须 exit 3：${r.json?.message || r.stdout.slice(-400)}`);
  assert.equal(r.json.status, 'awaiting_independent_review');
  const reqPath = path.join(root, r.json.state.request_path);
  const request = JSON.parse(fs.readFileSync(reqPath, 'utf8'));
  return { lease, request, reqPath };
}

function treeSnapshot(dir, base = dir, out = {}) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    const rel = path.relative(base, abs).replace(/\\/g, '/');
    if (e.isDirectory()) treeSnapshot(abs, base, out);
    else out[rel] = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
  }
  return out;
}

test('V21-F01-STRICT-DEFAULT: 干净 init 默认 strict，无 actors 时 context/exec/approve 全部 fail-closed；legacy 逃生口需书面理由', () => {
  const root = F.initCleanStrictSandbox();
  const cfg = fs.readFileSync(path.join(root, '.sdlc/config.yaml'), 'utf8');
  assert.match(cfg, /strict:\s*true/);
  assert.equal(fs.existsSync(path.join(root, '.sdlc/actors.yaml')), false);
  let r = F.runCli(root, ['context', 'build', '--skill', 'sdlc-implement', '--json']);
  assert.equal(r.code, 1, r.stdout);
  assert.ok(['ROLE-ACTOR-NOT-REGISTERED', 'ROLE-UNAUTHORIZED-SKILL'].includes(r.json.rule_id), JSON.stringify(r.json));
  assert.equal(fs.existsSync(path.join(root, '.sdlc/runs')), false, '授权失败必须零写盘');
  const doc = F.writeDoc(root, 'PRD');
  r = F.runCli(root, ['approve', '--file', doc.rel, '--signer', '王芳', '--json']);
  assert.equal(r.code, 1, r.stdout);
  assert.ok(['APPROVAL-SIGNATURE-REQUIRED', 'APPROVAL-AGENT-FORBIDDEN'].includes(r.json.rule_id), JSON.stringify(r.json));
  assert.match(fs.readFileSync(path.join(root, doc.rel), 'utf8'), /status: draft/);
  F.writeDoc(root, 'TASK');
  r = F.runCli(root, ['exec', 'preflight', '--task', 'TASK-AUTH-02-01', '--json']);
  assert.notEqual(r.code, 0);
  assert.ok(r.json.findings.some(f => f.rule_id === 'EXEC-LEASE-REQUIRED'), JSON.stringify(r.json).slice(0, 600));

  // strict:false 缺 strict_reason 仍按 strict 处理（fail-closed）
  const noReason = F.initCleanStrictSandbox();
  fs.writeFileSync(path.join(noReason, '.sdlc/config.yaml'), 'strict: false\n');
  r = F.runCli(noReason, ['context', 'build', '--skill', 'sdlc-implement', '--role', 'R6', '--json']);
  assert.equal(r.code, 1);
  assert.ok(['ROLE-ACTOR-NOT-REGISTERED', 'ROLE-UNAUTHORIZED-SKILL'].includes(r.json.rule_id));

  // 显式 strict:false + strict_reason 才进入 legacy 兼容
  const optOut = F.initCleanStrictSandbox();
  fs.writeFileSync(path.join(optOut, '.sdlc/config.yaml'), 'strict: false\nstrict_reason: "R10 书面批准的 legacy 过渡期"\n');
  r = F.runCli(optOut, ['context', 'build', '--skill', 'sdlc-implement', '--role', 'R6', '--json']);
  assert.equal(r.code, 0, JSON.stringify(r.json).slice(0, 400));

  // D-1 坑位：老项目无 config.yaml（未显式声明 strict）upgrade 必须进入破坏性预检 exit 3 零写盘，不能静默翻成 strict
  const old = F.initCleanStrictSandbox({ prefix: 'sdlc-f01-upgrade-' });
  fs.rmSync(path.join(old, '.sdlc/config.yaml'), { force: true });
  const before = treeSnapshot(old);
  const pre = F.runPwshFile(F.INSTALL_KIT_PS1, ['-Action', 'upgrade', '-ProjectRoot', old, '-Json']);
  assert.equal(pre.code, 3, pre.out.slice(-800));
  const preJson = JSON.parse(pre.stdout.replace(/^[^{]*/, '').replace(/[^}]*$/, ''));
  assert.equal(preJson.strictDefaultChange, true);
  assert.deepEqual(treeSnapshot(old), before, '破坏性预检必须零写盘');
  const applied = F.runPwshFile(F.INSTALL_KIT_PS1, ['-Action', 'upgrade', '-ProjectRoot', old, '-ApplyMigration']);
  assert.ok([0, 3].includes(applied.code), applied.out.slice(-800));
  assert.match(fs.readFileSync(path.join(old, '.sdlc/config.yaml'), 'utf8'), /strict:\s*true/);
});

test('V21-F02-LEASE-TAMPER: 篡改/伪造 Run Lease 被审计指纹拦截；受保护路径含工具产物与 contracts', () => {
  const root = strictRepo();
  const r0 = F.runCli(root, ['context', 'build', '--skill', 'sdlc-implement', '--role', 'R6', '--actor', 'zhaomin', '--json']);
  assert.equal(r0.code, 0, r0.json?.message);
  const leaseId = r0.json.lease.run_id;
  const auditFile = path.join(root, '.sdlc/audit/events.jsonl');
  const auditText = fs.readFileSync(auditFile, 'utf8');
  assert.ok(auditText.split(/\r?\n/).filter(Boolean).map(JSON.parse).some(e => e.type === 'run_lease_issued' && e.run_id === leaseId), '租约签发必须写审计 hash-chain 事件');
  // 篡改 role/skill
  const leaseAbs = path.join(root, '.sdlc/runs', `${leaseId}.yaml`);
  let leaseRaw = fs.readFileSync(leaseAbs, 'utf8');
  leaseRaw = leaseRaw.replace(/^role:\s*R6\s*$/m, 'role: R5').replace(/^skill:\s*sdlc-implement\s*$/m, 'skill: sdlc-to-requirements');
  fs.writeFileSync(leaseAbs, leaseRaw);
  let r = F.runCli(root, ['exec', 'preflight', '--task', 'TASK-AUTH-02-01', '--run', leaseId, '--json']);
  assert.notEqual(r.code, 0);
  assert.ok(r.json.findings.some(f => f.rule_id === 'EXEC-LEASE-REQUIRED') || /ROLE|EXEC-LEASE/.test(JSON.stringify(r.json)), JSON.stringify(r.json).slice(0, 800));
  assert.ok(r.json.findings.some(f => f.rule_id === 'EXEC-LEASE-REQUIRED' && /篡改|不一致|审计/.test(f.message)), JSON.stringify(r.json).slice(0, 900));

  // 伪造（复制改 run_id）：缺少签发审计记录
  const forgedId = 'run-forged-0001';
  fs.writeFileSync(path.join(root, '.sdlc/runs', `${forgedId}.yaml`), fs.readFileSync(leaseAbs, 'utf8').replace(/^run_id:.*$/m, `run_id: ${forgedId}`));
  r = F.runCli(root, ['exec', 'preflight', '--task', 'TASK-AUTH-02-01', '--run', forgedId, '--json']);
  assert.notEqual(r.code, 0);
  assert.ok(r.json.findings.some(f => f.rule_id === 'EXEC-LEASE-REQUIRED' && /签发审计记录/.test(f.message)), JSON.stringify(r.json).slice(0, 900));

  // 契约受保护路径包含 .sdlc/runs/reviews/handoffs/evidence 与 contracts/**
  const perms = JSON.parse(fs.readFileSync(path.join(F.REPO_ROOT, 'contracts/roles/permissions.json'), 'utf8'));
  for (const p of ['.sdlc/runs/**', '.sdlc/reviews/**', '.sdlc/handoffs/**', '.sdlc/evidence/**', 'contracts/**']) {
    assert.ok(perms.protectedPaths.includes(p), `protectedPaths 缺少 ${p}`);
  }
  const taskRaw = ['---', 'code: TASK-SCOPE-01', 'status: effective', 'template_version: v2.1', 'title: 越界测试', 'write_scope:', '  - ".sdlc/runs/**"', '  - "contracts/**"', '  - "src/**"', '---', '', '# 越界测试', '', '## 完成判据', '', '- [ ] 不改治理路径', ''].join('\n');
  const taskAbs = path.join(root, 'docs/tasks/TASK-SCOPE-01-demo.md');
  fs.mkdirSync(path.dirname(taskAbs), { recursive: true });
  fs.writeFileSync(taskAbs, taskRaw);
  const doc = LIB.parseDocFromRaw(taskAbs, taskRaw, root);
  const ctx = { repoRoot: root, docs: [doc], docsByCode: new Map([[doc.code, [doc]]]) };
  const findings = LIB.runScopeGateRules(ctx, { taskCode: doc.code, changedFiles: ['.sdlc/runs/evil.yaml', 'contracts/roles/permissions.json', 'src/ok.ts'] });
  assert.ok(findings.some(f => f.rule_id === 'EXEC-SCOPE-GATE' && /\.sdlc\/runs\/evil\.yaml/.test(f.message) && /禁改区/.test(f.message)), JSON.stringify(findings));
  assert.ok(findings.some(f => f.rule_id === 'EXEC-SCOPE-GATE' && /contracts\/roles\/permissions\.json/.test(f.message) && /禁改区/.test(f.message)), JSON.stringify(findings));
});

test('V21-F03-SIGNER-ACTORS: 严格模式仅治理种子四件套且无 owners.yaml 也能由 actors.yaml 非作者人类完成签发', () => {
  const root = g0ReadyStrict();
  fs.rmSync(path.join(root, '.sdlc/owners.yaml'), { force: true });
  const doc = F.writeDoc(root, 'PRD');
  const { request } = startPromptOnlyReview(root, doc);
  const good = criticPayload(request, doc.rel);
  fs.writeFileSync(path.join(root, 'good.json'), JSON.stringify(good));
  let r = F.runCli(root, ['review-submit', '--file', doc.rel, '--report', path.join(root, 'good.json'), '--role', 'R10', '--json']);
  assert.equal(r.code, 0, r.json?.message);
  assert.equal(r.json.computedOutcome, 'accept');
  r = F.runCli(root, ['review-card', '--file', doc.rel, '--json']);
  assert.equal(r.code, 0, r.json?.message);
  r = F.runCli(root, ['approval-payload', '--file', doc.rel, '--signer', '王芳', '--role', 'R1', '--date', '2026-12-24', '--json']);
  assert.equal(r.code, 0, r.json?.message);
  const sigPath = path.join(root, 'wangfang.sig');
  fs.writeFileSync(sigPath, signPayload('wangfang', r.json.payload));
  r = F.runCli(root, ['approve', '--file', doc.rel, '--signer', '王芳', '--role', 'R1', '--date', '2026-12-24', '--signature', sigPath, '--json']);
  assert.equal(r.code, 0, r.json?.message || r.stdout.slice(-800));
  assert.match(fs.readFileSync(path.join(root, doc.rel), 'utf8'), /status: effective/);

  // owners.yaml 存在但不一致时不再成为严格模式签发依据
  const root2 = strictRepo();
  fs.writeFileSync(path.join(root2, '.sdlc/owners.yaml'), 'owners:\n  - id: ghost\n    name: 幽灵\n');
  const doc2 = F.writeDoc(root2, 'PRD');
  r = F.runCli(root2, ['approve', '--file', doc2.rel, '--signer', '幽灵', '--role', 'R1', '--json']);
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'APPROVAL-SIGNATURE-REQUIRED', JSON.stringify(r.json));
  assert.match(String(r.json.message), /actors\.yaml/);
});

test('V21-F04-AGENT-ENV: SDLC_AGENT_RUN=1 与 config 声明的变量均触发 APPROVAL-AGENT-FORBIDDEN（与 strict 解耦）', () => {
  const root = strictRepo();
  const doc = F.writeDoc(root, 'PRD');
  let r = F.runCli(root, ['approve', '--file', doc.rel, '--signer', '王芳', '--role', 'R1', '--json'], { env: { ...process.env, SDLC_AGENT_RUN: '1' } });
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'APPROVAL-AGENT-FORBIDDEN');
  assert.match(fs.readFileSync(path.join(root, doc.rel), 'utf8'), /status: draft/);
  // 非 strict legacy 路径同样检测 Agent 环境
  const legacy = F.initKitSandbox({ prefix: 'sdlc-f04-legacy-' });
  const doc2 = F.writeDoc(legacy, 'PRD');
  r = F.runCli(legacy, ['approve', '--file', doc2.rel, '--signer', '王芳', '--json'], { env: { ...process.env, SDLC_AGENT_RUN: 'true' } });
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'APPROVAL-AGENT-FORBIDDEN');
  // config 可追加声明 agent 环境变量
  fs.appendFileSync(path.join(root, '.sdlc/config.yaml'), 'agent_env_vars:\n  - MY_AGENT_FLAG\n');
  r = F.runCli(root, ['approve', '--file', doc.rel, '--signer', '王芳', '--role', 'R1', '--json'], { env: { ...process.env, MY_AGENT_FLAG: '1' } });
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'APPROVAL-AGENT-FORBIDDEN');
});

test('V21-F05-ROUND-BYPASS: 连续 --round 1 重放 needs_revision 第 3 次触发 REVIEW-ROUND-LIMIT；非法轮次被拒', () => {
  const root = strictRepo();
  const doc = F.writeDoc(root, 'PRD');
  const { lease } = startPromptOnlyReview(root, doc);
  let escalated = false;
  for (let attempt = 1; attempt <= 5; attempt++) {
    F.runCli(root, ['review-self', '--file', doc.rel, '--role', 'R1', '--actor', 'licon', '--output', 'prd', '--json']);
    const prep = F.runCli(root, ['review-prepare', '--file', doc.rel, '--skill', 'sdlc-to-requirements', '--role', 'R1', '--actor', 'licon', '--run', lease, '--round', '1', '--json']);
    if (prep.json?.rule_id === 'REVIEW-ROUND-LIMIT') { escalated = true; break; }
    assert.equal(prep.code, 3, `attempt ${attempt} prepare: ${prep.json?.message}`);
    const request = JSON.parse(fs.readFileSync(path.join(root, '.sdlc/reviews/PRD-100/request-r1.json'), 'utf8'));
    const bad = criticPayload(request, doc.rel, { verdict: 'needs_revision' });
    bad.items[0].verdict = 'fail'; bad.items[0].reason = '同一问题未整改'; bad.items[0].severity = 'P0'; bad.axes.spec_compliance = 'fail';
    bad.findings = [{ finding_id: 'F-1', severity: 'P0', axis: 'spec', file: doc.rel, anchor: '§1', issue: '同一问题', evidence: '§1', required_fix: '整改', verification: '重跑' }];
    const p = path.join(root, `bad-r1-${attempt}.json`);
    fs.writeFileSync(p, JSON.stringify(bad));
    const sub = F.runCli(root, ['review-submit', '--file', doc.rel, '--report', p, '--role', 'R10', '--json']);
    if (attempt < 3) assert.equal(sub.code, 0, `attempt ${attempt}: ${sub.json?.message}`);
    else { assert.equal(sub.code, 1); assert.equal(sub.json.rule_id, 'REVIEW-ROUND-LIMIT'); escalated = true; break; }
  }
  assert.equal(escalated, true, '第 3 次重放提交必须升级 REVIEW-ROUND-LIMIT');
  const st = JSON.parse(fs.readFileSync(path.join(root, '.sdlc/reviews/PRD-100/state.json'), 'utf8'));
  assert.equal(st.escalated, true);
  // 跳轮/倒退被拒绝
  const root2 = strictRepo();
  const doc2 = F.writeDoc(root2, 'PRD');
  const { lease: lease2 } = startPromptOnlyReview(root2, doc2);
  const badRound = F.runCli(root2, ['review-prepare', '--file', doc2.rel, '--skill', 'sdlc-to-requirements', '--role', 'R1', '--actor', 'licon', '--run', lease2, '--round', '5', '--json']);
  assert.equal(badRound.code, 1);
  assert.equal(badRound.json.rule_id, 'REVIEW-ROUND-LIMIT');
});

test('V21-F06-READABILITY-SCHEMA: passed:true 不覆盖低分；rubric_scores 少于 12 项被 criticResultSchema 拒绝', () => {
  const root = strictRepo();
  const doc = F.writeDoc(root, 'PRD');
  const { request } = startPromptOnlyReview(root, doc);
  const low = criticPayload(request, doc.rel, {
    rubric_scores: ['RD-01','RD-02','RD-03','RD-04','RD-05','RD-06','RD-07','RD-08','RD-09','RD-10','RD-11','RD-12'].map(id => ({ id, score: 1, passed: true, reason: '自报通过' })),
  });
  fs.writeFileSync(path.join(root, 'low.json'), JSON.stringify(low));
  let r = F.runCli(root, ['review-submit', '--file', doc.rel, '--report', path.join(root, 'low.json'), '--role', 'R10', '--json']);
  assert.equal(r.code, 0, r.json?.message);
  assert.equal(r.json.computedOutcome, 'needs_revision', JSON.stringify(r.json.result || r.json).slice(0, 600));
  assert.ok((r.json.result?.readability_errors || []).length > 0);

  const root2 = strictRepo();
  const doc2 = F.writeDoc(root2, 'PRD');
  const { request: req2 } = startPromptOnlyReview(root2, doc2);
  const short = criticPayload(req2, doc2.rel, { rubric_scores: ['RD-01','RD-02','RD-03','RD-04','RD-05','RD-06'].map(id => ({ id, score: 4, passed: true, reason: 'ok' })) });
  fs.writeFileSync(path.join(root2, 'short.json'), JSON.stringify(short));
  r = F.runCli(root2, ['review-submit', '--file', doc2.rel, '--report', path.join(root2, 'short.json'), '--role', 'R10', '--json']);
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'REVIEW-SCHEMA-INVALID');
  assert.match(String(r.json.message), /rubric_scores|minItems|12/);
});

test('V21-F07-REVIEW-ROLES: 严格模式校验评审角色 review_roles 与派发 human actor；自动派发落 dispatch receipt', () => {
  const root = strictRepo();
  const doc = F.writeDoc(root, 'PRD');
  const { request } = startPromptOnlyReview(root, doc);
  const good = criticPayload(request, doc.rel);
  fs.writeFileSync(path.join(root, 'good.json'), JSON.stringify(good));
  // 未登记派发人
  const ghost = criticPayload(request, doc.rel, { human_attestation: { attested_by: '幽灵人', attested_at: new Date().toISOString() } });
  fs.writeFileSync(path.join(root, 'ghost.json'), JSON.stringify(ghost));
  let r = F.runCli(root, ['review-submit', '--file', doc.rel, '--report', path.join(root, 'ghost.json'), '--role', 'R10', '--json']);
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'ROLE-ACTOR-NOT-REGISTERED');
  // 角色不在 review_roles（R1 不是本技能 review_roles）
  r = F.runCli(root, ['review-submit', '--file', doc.rel, '--report', path.join(root, 'good.json'), '--role', 'R1', '--json']);
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'ROLE-UNAUTHORIZED-REVIEW');
  // 缺少 --role fail-closed
  r = F.runCli(root, ['review-submit', '--file', doc.rel, '--report', path.join(root, 'good.json'), '--json']);
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'ROLE-UNAUTHORIZED-REVIEW');
  // 合法评审角色 + 登记派发人
  r = F.runCli(root, ['review-submit', '--file', doc.rel, '--report', path.join(root, 'good.json'), '--role', 'R10', '--actor', 'wangfang', '--json']);
  assert.equal(r.code, 0, r.json?.message);
  assert.equal(r.json.computedOutcome, 'accept');
});

test('V21-F08-HANDOFF-POLICY-CRITERIA: kit 分发 contracts 使 policy_sha256 生效；自定义出口准则缺机器证据被拒且不固定 true', () => {
  const root = g0ReadyStrict();
  assert.ok(fs.existsSync(path.join(root, 'contracts/roles/permissions.json')), 'kit 必须分发 contracts/roles/permissions.json');
  const cr = LIB.createHandoff({ repoRoot: root, phase: 'G0', fromRole: 'R10', toRole: 'R1', toSkill: 'sdlc-to-requirements', actor: 'licon' });
  assert.equal(cr.ok, true, cr.message);
  const emptyHash = crypto.createHash('sha256').update('').update('').digest('hex');
  assert.notEqual(cr.handoff.policy_sha256, emptyHash, 'policy_sha256 不得恒为 sha256("")');
  assert.ok(Array.isArray(cr.handoff.criteria_results) && cr.handoff.criteria_results.length === cr.handoff.exit_criteria.length);
  for (const c of cr.handoff.criteria_results) {
    assert.equal(c.passed, true);
    assert.ok(String(c.evidence || '').length > 10, 'criteria_results 必须带具体证据');
    assert.ok(c.evidence_source, 'criteria_results 必须标注证据来源');
  }
  const bad = LIB.createHandoff({ repoRoot: root, phase: 'G0', fromRole: 'R10', toRole: 'R1', toSkill: 'sdlc-to-requirements', actor: 'licon', exitCriteria: ['human-delight-criterion'] });
  assert.equal(bad.ok, false);
  assert.equal(bad.rule_id, 'FLOW-PHASE-GATE');
  assert.equal(bad.criteria_results?.[0]?.passed, false);
  assert.match(String(bad.criteria_results?.[0]?.evidence), /机器证据/);
  const custom = LIB.createHandoff({ repoRoot: root, phase: 'G0', fromRole: 'R10', toRole: 'R1', toSkill: 'sdlc-to-requirements', actor: 'licon', exitCriteria: ['G0 严格治理基座'] });
  assert.equal(custom.ok, true, custom.message);
  assert.match(custom.handoff.criteria_results[0].evidence, /G0 严格治理基座/);
  assert.match(String(custom.handoff.criteria_results[0].evidence_source), /stage-check G0/);
  // 修改项目侧 permissions.json -> handoff verify 报 FLOW-HANDOFF-STALE（policy 变化）
  fs.appendFileSync(path.join(root, 'contracts/roles/permissions.json'), '\n');
  const v = LIB.verifyHandoffs(root);
  assert.ok(v.findings.some(f => f.rule_id === 'FLOW-HANDOFF-STALE' && /policy_sha256|治理基线/.test(f.message)), JSON.stringify(v.findings).slice(0, 600));
});

test('V21-F09-JUNIT-STAGE: 无 commit/ci=true provenance 的 JUnit 使 stage-check G5/G6 失败；skipped 不算通过', () => {
  const root = F.initCleanStrictSandbox();
  const evDir = path.join(root, '.sdlc/evidence');
  fs.mkdirSync(evDir, { recursive: true });
  const badXml = '<testsuites><testsuite name="s"><testcase name="t"/></testsuite></testsuites>';
  fs.writeFileSync(path.join(evDir, 'forged.xml'), badXml, 'utf8');
  const git = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  assert.equal(git(['init', '-q']).status, 0);
  assert.equal(git(['config', 'user.email', 't@local']).status, 0);
  assert.equal(git(['config', 'user.name', 't']).status, 0);
  assert.equal(git(['add', '-A']).status, 0);
  assert.equal(git(['commit', '-q', '-m', 'init']).status, 0);
  const head = git(['rev-parse', 'HEAD']).stdout.trim();
  const sum = LIB.inspectJunitEvidence(root, '.sdlc/evidence', { requireProvenance: true, expectedCommit: head, requireCi: true });
  assert.equal(sum.valid.length, 0);
  assert.ok(sum.invalid_provenance.some(p => p.rule_id === 'TRACE-JUNIT-UNATTESTED'));
  let r = F.runCli(root, ['stage-check', '--phase', 'G5', '--task', 'TASK-AUTH-02-01', '--json']);
  assert.equal(r.code, 1);
  assert.ok(r.json.findings.some(f => f.rule_id === 'FLOW-PHASE-GATE' && /JUnit/.test(f.message) && /provenance|commit/.test(f.message)), JSON.stringify(r.json.findings).slice(0, 800));
  r = F.runCli(root, ['stage-check', '--phase', 'G6', '--json']);
  assert.equal(r.code, 1);
  assert.ok(r.json.findings.some(f => f.rule_id === 'FLOW-PHASE-GATE' && /JUnit/.test(f.message) && /provenance|commit/.test(f.message)), JSON.stringify(r.json.findings).slice(0, 800));
  // skipped 证据也不算通过
  fs.writeFileSync(path.join(evDir, 'skipped.xml'), `<testsuites><testsuite name="s" commit="${head}" ci="true"><testcase name="t"><skipped/></testcase></testsuite></testsuites>`, 'utf8');
  const sum2 = LIB.inspectJunitEvidence(root, '.sdlc/evidence', { requireProvenance: true, expectedCommit: head, requireCi: true });
  assert.equal(sum2.valid.length, 0);
});

test('V21-F10-CONVERGE-PROTECTED: 默认路径 converge 忽略 .sdlc 工具产物并返回 CONVERGE-CLEAN；contracts/** 写入被 EXEC 拦截', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-f10-' });
  const taskRel = 'docs/tasks/TASK-CONV-01-demo.md';
  const taskRaw = ['---', 'code: TASK-CONV-01', 'status: draft', 'template_version: v2.1', 'title: 收敛工具产物测试', 'write_scope:', '  - "src/**"', '  - "tests/**"', '---', '', '# 收敛工具产物测试', '', '## 完成判据', '', '- [x] 金额使用 BIGINT 分', '- [x] 提供自动化测试（node --test tests/demo.test.ts 通过）', ''].join('\n');
  F.writeFileEnsured(path.join(root, taskRel), taskRaw);
  const git = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  git(['init', '-q']); git(['config', 'user.email', 't@local']); git(['config', 'user.name', 't']); git(['add', '-A']); git(['commit', '-q', '-m', 'base']);
  F.writeFileEnsured(path.join(root, 'src/demo.ts'), 'export const amount = 100;\n');
  F.writeFileEnsured(path.join(root, 'tests/demo.test.ts'), 'import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("amount", () => assert.equal(100, 100));\n');
  F.writeFileEnsured(path.join(root, '.sdlc/runs/run-x.yaml'), 'run_id: run-x\nstatus: active\n');
  F.writeFileEnsured(path.join(root, '.sdlc/reviews/PRD-100/state.json'), '{"status":"awaiting_independent_review"}\n');
  F.writeFileEnsured(path.join(root, '.sdlc/handoffs/HO-G0-x.json'), '{"handoff_id":"HO-G0-x"}\n');
  let r = F.runCli(root, ['converge', '--file', taskRel, '--json']);
  assert.equal(r.code, 0, JSON.stringify(r.json).slice(0, 900));
  assert.equal(r.json.rule_id, 'CONVERGE-CLEAN');
  assert.ok(!(r.json.changed_files || []).some(f => /^\.sdlc\//.test(f)), '工具产物不应计入业务变更集');

  // EXEC-SCOPE-GATE 拦截 contracts/** 与 .sdlc/runs/**（即便 write_scope 声明包含）
  const scopeRaw = ['---', 'code: TASK-CONV-02', 'status: effective', 'template_version: v2.1', 'title: 越界', 'write_scope:', '  - "contracts/**"', '  - ".sdlc/runs/**"', '---', '', '# 越界', '', '## 完成判据', '', '- [ ] x', ''].join('\n');
  const abs = path.join(root, 'docs/tasks/TASK-CONV-02-demo.md');
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, scopeRaw);
  const doc = LIB.parseDocFromRaw(abs, scopeRaw, root);
  const findings = LIB.runScopeGateRules({ repoRoot: root, docs: [doc], docsByCode: new Map([[doc.code, [doc]]]) }, { taskCode: doc.code, changedFiles: ['contracts/roles/permissions.json', '.sdlc/runs/run-x.yaml'] });
  assert.ok(findings.some(f => /contracts\/roles\/permissions\.json/.test(f.message) && /禁改区/.test(f.message)), JSON.stringify(findings));
  assert.ok(findings.some(f => /\.sdlc\/runs\/run-x\.yaml/.test(f.message) && /禁改区/.test(f.message)), JSON.stringify(findings));
});

test('V21-F11-MIGRATE-NORMALIZE: migrate --to v3/v3.0/3/3.0/V3 + --write 全部拒绝写盘；未知目标 fail-closed', () => {
  const root = F.initCleanStrictSandbox({ prefix: 'sdlc-f11-' });
  const before = treeSnapshot(root);
  for (const t of ['v3', 'v3.0', '3', '3.0', 'V3']) {
    const r = F.runCli(root, ['migrate', '--to', t, '--write', '--json']);
    assert.equal(r.code, 1, `--to ${t} --write 必须 exit 1`);
    assert.equal(r.json.ok, false);
    assert.equal(r.json.writtenCount, 0);
    assert.deepEqual(treeSnapshot(root), before, `--to ${t} --write 不得写盘`);
  }
  for (const bad of ['vX', 'v9', 'v2']) {
    const r = F.runCli(root, ['migrate', '--to', bad, '--write', '--json']);
    assert.equal(r.code, 1, `未知 --to ${bad} 必须 fail-closed`);
    assert.equal(r.json.ok, false);
    assert.equal(r.json.writtenCount, 0);
    assert.ok((r.json.warnings || []).some(w => /未知迁移目标版本/.test(w)));
    assert.deepEqual(treeSnapshot(root), before);
  }
});

test('V21-F12-CLI-DOC-PARAMS: CLI 文档/help 参数全部在白名单且生效；--result 不再被静默忽略', () => {
  const root = g0ReadyStrict();
  const doc = F.writeDoc(root, 'PRD');
  let r = F.runCli(root, ['handoff', 'create', '--phase', 'G0', '--from', 'R10', '--to', 'R1', '--to-skill', 'sdlc-to-requirements', '--actor', 'licon', '--doc', doc.rel, '--unresolved', '待确认项A', '--exit', 'kit 基座', '--json']);
  assert.equal(r.code, 0, JSON.stringify(r.json).slice(0, 700));
  assert.ok(r.json.handoff.unresolved.includes('待确认项A'));
  assert.deepEqual(r.json.handoff.exit_criteria, ['kit 基座']);
  assert.ok(r.json.handoff.criteria_results[0].evidence_source);
  r = F.runCli(root, ['retry', 'resolve', '--task', 'TASK-X', '--rule', 'R', '--decision', 'CR-1', '--note', 'hello', '--json']);
  assert.equal(r.code, 0, JSON.stringify(r.json));
  r = F.runCli(root, ['retry', 'status', '--task', 'TASK-X', '--limit', '5', '--json']);
  assert.notEqual(r.code, 2);
  r = F.runCli(root, ['reflow', '--now', '2026-12-01T00:00:00Z', '--hours', '48', '--json']);
  assert.notEqual(r.code, 2);
  assert.equal(r.json.slaHours, 48);
  r = F.runCli(root, ['exec', 'preflight', '--task', 'TASK-X', '--retry-limit', '2', '--json']);
  assert.notEqual(r.code, 2, JSON.stringify(r.json).slice(0, 400));
  r = F.runCli(root, ['review-self', '--file', doc.rel, '--result', 'x.json', '--json']);
  assert.equal(r.code, 2);
  assert.match(String(r.json.message), /--result/);

  // 文档参数表解析 vs CANON_*_KEYS 一致性
  const docText = fs.readFileSync(path.join(F.REPO_ROOT, 'docs/user-guide/cli-reference.md'), 'utf8');
  const docParams = new Set();
  for (const m of docText.matchAll(/--[a-z][a-z0-9-]*/g)) {
    if (m[0].endsWith('-')) continue;
    docParams.add(m[0].slice(2));
  }
  const cliSrc = fs.readFileSync(path.join(F.REPO_ROOT, 'tools/gate/src/cli.ts'), 'utf8');
  const canon = new Set();
  for (const arr of ['CANON_VALUE_KEYS', 'CANON_BOOL_KEYS']) {
    const seg = (cliSrc.match(new RegExp(`const ${arr} = \\[([\\s\\S]*?)\\];`)) || [])[1] || '';
    for (const m of seg.matchAll(/'([^']+)'/g)) canon.add(m[1]);
  }
  const missing = [...docParams].filter(k => !canon.has(k));
  assert.deepEqual(missing, [], `文档参数未在 CLI 白名单：${missing.join(', ')}`);
  assert.equal(docParams.has('result'), false, 'review-self --result 已从文档移除');
  const help = F.runCli(root, ['--help'], { json: false });
  assert.equal(help.code, 0);
  assert.equal(/--result/.test(help.stdout), false, 'help 不得再宣传 --result');
});

test('V21-F13-CONTRACT-ENFORCEMENT: 权限契约每个字段有实现读取点或显式 enforced:false 登记', () => {
  const r = spawnSync(process.execPath, [path.join(F.REPO_ROOT, 'scripts/check-contract-enforcement.mjs'), '--json'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.ok, true);
  assert.ok(j.totalFields >= 30);
  assert.equal(j.violations.length, 0);
  assert.ok(j.enforcedCount >= 15 && j.declarativeOnlyCount >= 10);
  const perms = JSON.parse(fs.readFileSync(path.join(F.REPO_ROOT, 'contracts/roles/permissions.json'), 'utf8'));
  for (const v of Object.values(perms.enforcement?.declarativeOnly || {})) assert.equal(v.enforced, false);
});

test('V21-F14-F15-CONTRACTS: types.json 无过期 templateVersion；RD-10 判定对象与 review-card 行数上限契约明确', () => {
  const typesDoc = JSON.parse(fs.readFileSync(path.join(F.REPO_ROOT, 'contracts/docs/types.json'), 'utf8'));
  const meta = JSON.parse(fs.readFileSync(path.join(F.REPO_ROOT, 'contracts/meta.json'), 'utf8'));
  const bad = Object.entries(typesDoc.types).filter(([, spec]) => spec.templateVersion !== undefined && spec.templateVersion !== meta.templateVersion);
  assert.deepEqual(bad.map(([k]) => k), []);
  const std = JSON.parse(fs.readFileSync(path.join(F.REPO_ROOT, 'contracts/readability/standard.json'), 'utf8'));
  const rd10 = std.clauses.find(c => c.id === 'RD-10');
  assert.match(rd10.requirement, /决策摘要/);
  assert.match(rd10.requirement, /review-card/);
  assert.match(rd10.requirement, /reviewCardMaxLines/);
  const review = JSON.parse(fs.readFileSync(path.join(F.REPO_ROOT, 'contracts/review/review.json'), 'utf8'));
  assert.equal(review.reviewCardMaxLines, 120);
  assert.match(String(review.promptOnlyIsolationNote), /不构成机器隔离证明/);
});

test('V21-F17-F18: rework ok 与 exitCode===0 恒等；strict 无角色 fail-closed 且 legacy 兼容路径仍可显式启用', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-f17-' });
  const m = LIB.computeReworkMetrics({ repoRoot: root });
  assert.equal(m.ok, m.exitCode === 0);
  const cli = F.runCli(root, ['rework', '--json']);
  assert.equal(cli.json.ok, cli.json.exitCode === 0);
  assert.equal(cli.code, cli.json.exitCode);
  const legacyAuth = LIB.authorizeSkillStart({ repoRoot: root, skill: 'sdlc-to-requirements' });
  assert.equal(legacyAuth.ok, true, '显式 legacy opt-out 项目保留无角色兼容');
  const strictRoot = strictRepo();
  const strictAuth = LIB.authorizeSkillStart({ repoRoot: strictRoot, skill: 'sdlc-to-requirements' });
  assert.equal(strictAuth.ok, false);
  assert.ok(['ROLE-UNAUTHORIZED-SKILL', 'ROLE-ACTOR-NOT-REGISTERED'].includes(strictAuth.rule_id), JSON.stringify(strictAuth));
});

test('V21-F19-BUILD-EVIDENCE: 受控 src.sha256 可离线校验且 dist 与 kit bundle 哈希一致', () => {
  const stamp = path.join(F.REPO_ROOT, 'tools/gate/src.sha256');
  assert.ok(fs.existsSync(stamp), '缺少受版本控制的 tools/gate/src.sha256');
  assert.match(fs.readFileSync(stamp, 'utf8').trim(), /^[0-9a-f]{64}$/);
  const r = spawnSync(process.execPath, [path.join(F.REPO_ROOT, 'scripts/verify-dist-src.mjs'), '--json'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.ok, true);
  assert.ok(Array.isArray(j.bundles) && j.bundles.length === 2);
  for (const b of j.bundles) { assert.equal(b.equal, true); assert.equal(b.dist_sha256, b.kit_sha256); }
});


test('V21-R01-AUDIT-CHAIN: 伪造租约+伪造签发审计事件被 hash-chain 校验拦截；.sdlc/audit|metrics|converge 纳入受保护路径', () => {
  const root = strictRepo();
  let r = F.runCli(root, ['context', 'build', '--skill', 'sdlc-implement', '--role', 'R6', '--actor', 'zhaomin', '--json']);
  assert.equal(r.code, 0, r.json?.message);
  const leaseId = r.json.lease.run_id;
  const leaseAbs = path.join(root, '.sdlc/runs', `${leaseId}.yaml`);
  const raw = fs.readFileSync(leaseAbs, 'utf8');
  const auditFile = path.join(root, '.sdlc/audit/events.jsonl');
  const auditEvents = fs.readFileSync(auditFile, 'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse);
  const issuedEvent = auditEvents.find(e => e.type === 'run_lease_issued' && e.run_id === leaseId);
  assert.ok(issuedEvent, '存在合法 run_lease_issued 事件');
  assert.equal(LIB.leaseFingerprint(YAML.parse(raw)), issuedEvent.lease_fingerprint, 'YAML 解析后的租约指纹与签发事件一致');
  // 伪造租约（复制改 run_id）+ 伪造单行审计事件（指纹按同算法计算，但无 seq/prev_hash/event_hash 链）
  const forgedId = 'run-forged-audit-001';
  const forgedRaw = raw.replace(/^run_id:.*$/m, `run_id: ${forgedId}`).replace(/^nonce:.*$/m, 'nonce: forgedauditnonce001');
  fs.writeFileSync(path.join(root, '.sdlc/runs', `${forgedId}.yaml`), forgedRaw);
  const forgedFp = LIB.leaseFingerprint(YAML.parse(forgedRaw));
  fs.writeFileSync(auditFile, JSON.stringify({ type: 'run_lease_issued', run_id: forgedId, lease_fingerprint: forgedFp }) + '\n', 'utf8');
  r = F.runCli(root, ['exec', 'preflight', '--task', 'TASK-AUTH-02-01', '--run', forgedId, '--json']);
  assert.notEqual(r.code, 0);
  assert.ok(r.json.findings.some(f => f.rule_id === 'EXEC-LEASE-REQUIRED' && /审计|AUDIT|hash-chain|完整性/.test(String(f.message))), JSON.stringify(r.json.findings).slice(0, 900));
  const av = F.runCli(root, ['audit', 'verify', '--json']);
  assert.equal(av.code, 1);
  // 受保护路径包含 audit/metrics/converge
  const perms = JSON.parse(fs.readFileSync(path.join(F.REPO_ROOT, 'contracts/roles/permissions.json'), 'utf8'));
  for (const p of ['.sdlc/audit/**', '.sdlc/metrics/**', '.sdlc/converge/**']) assert.ok(perms.protectedPaths.includes(p), `protectedPaths 缺少 ${p}`);
  // 显式改动 .sdlc/audit/events.jsonl 被 EXEC-SCOPE-GATE 判为受保护治理路径
  const taskRaw = ['---', 'code: TASK-AUDIT-01', 'status: effective', 'template_version: v2.1', 'title: 审计保护', 'write_scope:', '  - "src/**"', '---', '', '# 审计保护', '', '## 完成判据', '', '- [ ] x', ''].join('\n');
  const abs = path.join(root, 'docs/tasks/TASK-AUDIT-01-demo.md');
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, taskRaw);
  const doc = LIB.parseDocFromRaw(abs, taskRaw, root);
  const findings = LIB.runScopeGateRules({ repoRoot: root, docs: [doc], docsByCode: new Map([[doc.code, [doc]]]) }, { taskCode: doc.code, changedFiles: ['.sdlc/audit/events.jsonl'] });
  assert.ok(findings.some(f => f.rule_id === 'EXEC-SCOPE-GATE' && /\.sdlc\/audit\/events\.jsonl/.test(f.message) && /禁改区/.test(f.message)), JSON.stringify(findings));
});

test('V21-R02-G4G5-AUDIT: stage-check G4/G5 复用租约审计指纹校验，伪造/篡改租约不再被阶段门接受', () => {
  const root = strictRepo();
  const r = F.runCli(root, ['context', 'build', '--skill', 'sdlc-implement', '--role', 'R6', '--actor', 'zhaomin', '--json']);
  assert.equal(r.code, 0, r.json?.message);
  const leaseId = r.json.lease.run_id;
  const leaseAbs = path.join(root, '.sdlc/runs', `${leaseId}.yaml`);
  const raw = fs.readFileSync(leaseAbs, 'utf8');
  // 伪造活跃租约：复制改 run_id（无签发审计）
  const forgedId = 'run-forged-g4-001';
  fs.writeFileSync(path.join(root, '.sdlc/runs', `${forgedId}.yaml`), raw.replace(/^run_id:.*$/m, `run_id: ${forgedId}`));
  fs.rmSync(leaseAbs, { force: true });
  let sc = LIB.stageCheck({ repoRoot: root, phase: 'G4', task: 'TASK-AUTH-02-01' });
  assert.equal(sc.ok, false);
  assert.ok(sc.findings.some(f => f.rule_id === 'FLOW-PHASE-GATE' && /Run Lease/.test(f.message) && /审计|无效/.test(f.message)), JSON.stringify(sc.findings).slice(0, 800));
  assert.ok(!(sc.evidence || []).some(e => String(e).includes(forgedId)), '伪造租约不得出现在有效证据');
  // 伪造已完成租约：把租约改 completed 但不写状态审计（原事件指纹不匹配）
  const forgedDone = raw.replace(/^status:\s*active\s*$/m, 'status: completed') + `completed_at: ${new Date().toISOString()}\n`;
  fs.writeFileSync(path.join(root, '.sdlc/runs', 'run-forged-g5-001.yaml'), forgedDone.replace(/^run_id:.*$/m, 'run_id: run-forged-g5-001'));
  sc = LIB.stageCheck({ repoRoot: root, phase: 'G5', task: 'TASK-AUTH-02-01' });
  assert.equal(sc.ok, false);
  assert.ok(sc.findings.some(f => f.rule_id === 'FLOW-PHASE-GATE' && /已完成.*Run Lease|Run Lease/.test(f.message) && /审计|篡改|无效/.test(f.message)), JSON.stringify(sc.findings).slice(0, 800));
});

test('V21-R03-SCOPE-ARTIFACTS: 默认 scope 仅豁免与审计/签发记录一致的工具产物与未改动 kit 基线；伪造/篡改仍被拦，gate-failures 不计入', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-r03-' });
  const taskRel = 'docs/tasks/TASK-AUTH-03-01-demo.md';
  const taskRaw = ['---', 'code: TASK-AUTH-03-01', 'status: effective', 'template_version: v2.1', 'title: scope 产物过滤', 'write_scope:', '  - "src/**"', '---', '', '# scope 产物过滤', '', '## 完成判据', '', '- [ ] x', ''].join('\n');
  F.writeFileEnsured(path.join(root, taskRel), taskRaw);
  const git = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  git(['init', '-q']); git(['config', 'user.email', 't@local']); git(['config', 'user.name', 't']);
  // 只提交任务与基础治理，故意不提交 kit 契约（模拟 kit 安装产物未提交）
  git(['add', taskRel, '.sdlc/owners.yaml', '.sdlc/roles.yaml', '.sdlc/config.yaml', 'docs/00-governance/kit-manifest.json']);
  git(['commit', '-q', '-m', 'base']);
  // 合法工具产物：真实门禁生成（合法审计链 + 审计指纹一致的租约）；其余为未跟踪的新产物
  const leaseRes = F.runCli(root, ['context', 'build', '--skill', 'sdlc-implement', '--role', 'R6', '--task', 'TASK-AUTH-03-01', '--json']);
  assert.equal(leaseRes.code, 0, JSON.stringify(leaseRes.json).slice(0, 500));
  const leaseId = leaseRes.json.lease.run_id;
  F.writeFileEnsured(path.join(root, 'src/a.ts'), 'export const a = 1;\n');
  F.writeFileEnsured(path.join(root, '.sdlc/reviews/k/state.json'), '{"status":"draft"}\n');
  F.writeFileEnsured(path.join(root, '.sdlc/handoffs/HO-1.json'), '{"handoff_id":"HO-1"}\n');
  F.writeFileEnsured(path.join(root, '.sdlc/evidence/e.xml'), '<testsuite/>\n');
  F.writeFileEnsured(path.join(root, '.sdlc/metrics/gate-failures.jsonl'), '{"rule_id":"X"}\n');
  F.writeFileEnsured(path.join(root, '.sdlc/converge/repair-task-1.md'), '# repair\n');
  const ctx = LIB.buildRepoContext({ repoRoot: root });
  let findings = LIB.runScopeGateRules(ctx, { taskCode: 'TASK-AUTH-03-01' });
  let msgs = findings.map(f => f.message).join('\n');
  assert.ok(!msgs.includes(`改动文件【.sdlc/runs/${leaseId}.yaml】`), `合法租约不应判越界：\n${msgs}`);
  assert.ok(!msgs.includes('改动文件【.sdlc/audit/events.jsonl】'), `合法审计链不应判越界：\n${msgs}`);
  assert.ok(!/改动文件【\.sdlc\/(reviews|handoffs|evidence|metrics|converge)\//.test(msgs), `未跟踪的新工具产物不应判越界：\n${msgs}`);
  assert.ok(!msgs.includes('改动文件【contracts/'), `未改动 kit 基线契约不应判越界：\n${msgs}`);
  // 伪造租约（复制改 run_id、无对应审计签发记录）默认路径必须产生 EXEC-SCOPE-GATE
  const forgedId = 'run-forged-r03';
  const leaseRaw = fs.readFileSync(path.join(root, '.sdlc/runs', `${leaseId}.yaml`), 'utf8');
  F.writeFileEnsured(path.join(root, '.sdlc/runs', `${forgedId}.yaml`), leaseRaw.replace(/^run_id:.*$/m, `run_id: ${forgedId}`));
  findings = LIB.runScopeGateRules(ctx, { taskCode: 'TASK-AUTH-03-01' });
  assert.ok(findings.some(f => f.rule_id === 'EXEC-SCOPE-GATE' && f.message.includes(`.sdlc/runs/${forgedId}.yaml`) && /一致性校验|受保护工具产物/.test(f.message)), JSON.stringify(findings).slice(0, 1000));
  // 显式 --files：受保护治理文件仍被拦截；gate-failures 账本自身不计入
  findings = LIB.runScopeGateRules(ctx, { taskCode: 'TASK-AUTH-03-01', changedFiles: ['.sdlc/audit/events.jsonl'] });
  assert.ok(findings.some(f => f.rule_id === 'EXEC-SCOPE-GATE' && /\.sdlc\/audit\/events\.jsonl/.test(f.message) && /禁改区|受保护工具产物/.test(f.message)), JSON.stringify(findings));
  findings = LIB.runScopeGateRules(ctx, { taskCode: 'TASK-AUTH-03-01', changedFiles: ['.sdlc/metrics/gate-failures.jsonl', 'src/a.ts'] });
  assert.ok(!findings.some(f => /gate-failures\.jsonl/.test(f.message)), JSON.stringify(findings));
});

test('V21-R04-RECEIPT: 自动派发失败降级 prompt_only；auto_if_verified 缺少 receipt 时拒绝 subagent 报告', () => {
  const root = strictRepo();
  fs.writeFileSync(path.join(root, '.sdlc/runners.yaml'), [
    'active_adapter: bad', 'adapters:', '  bad:', '    type: subprocess', '    command: [node, -e, "process.exit(1)"]',
    '    verified: true', '    capabilities:', '      subagent_dispatch: true', '      fresh_context: true', '      read_only_sandbox: true', '      separate_workspace: true', '      verifiable_session_id: true', '',
  ].join('\n'));
  const doc = F.writeDoc(root, 'PRD');
  let r = F.runCli(root, ['context', 'build', '--skill', 'sdlc-to-requirements', '--role', 'R1', '--actor', 'licon', '--output', 'prd', '--json']);
  assert.equal(r.code, 0, r.json?.message);
  const lease = r.json.lease.run_id;
  assert.equal(F.runCli(root, ['review-self', '--file', doc.rel, '--role', 'R1', '--actor', 'licon', '--output', 'prd', '--json']).code, 0);
  r = F.runCli(root, ['review-prepare', '--file', doc.rel, '--skill', 'sdlc-to-requirements', '--role', 'R1', '--actor', 'licon', '--run', lease, '--json']);
  assert.equal(r.code, 3, r.json?.message);
  assert.equal(r.json.rule_id, 'REVIEW-DISPATCH-REQUIRED');
  const reqPath = path.join(root, '.sdlc/reviews/PRD-100/request-r1.json');
  const request = JSON.parse(fs.readFileSync(reqPath, 'utf8'));
  assert.equal(request.dispatch_mode, 'prompt_only', '自动派发失败必须降级为 prompt_only 并落盘');
  assert.equal(request.dispatch_fallback_from, 'auto_if_verified');
  const sub = criticPayload(request, doc.rel, { reviewer_kind: 'subagent' });
  delete sub.human_attestation;
  fs.writeFileSync(path.join(root, 'sub.json'), JSON.stringify(sub));
  r = F.runCli(root, ['review-submit', '--file', doc.rel, '--report', path.join(root, 'sub.json'), '--json']);
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'REVIEWER-ISOLATION-UNVERIFIED');

  // 即使请求文件被改成 auto_if_verified，缺少 receipt 也必须拒绝 subagent 报告
  const root2 = strictRepo();
  const doc2 = F.writeDoc(root2, 'PRD');
  const started = startPromptOnlyReview(root2, doc2);
  const req2Path = started.reqPath;
  const req2 = JSON.parse(fs.readFileSync(req2Path, 'utf8'));
  req2.dispatch_mode = 'auto_if_verified';
  fs.writeFileSync(req2Path, JSON.stringify(req2, null, 2));
  const sub2 = criticPayload(req2, doc2.rel, { reviewer_kind: 'subagent' });
  delete sub2.human_attestation;
  fs.writeFileSync(path.join(root2, 'sub2.json'), JSON.stringify(sub2));
  r = F.runCli(root2, ['review-submit', '--file', doc2.rel, '--report', path.join(root2, 'sub2.json'), '--json']);
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'REVIEWER-ISOLATION-UNVERIFIED');
  assert.match(String(r.json.message), /receipt/);
});

test('V21-R05-LEASE-STATUS: completed 租约改回 active 被审计指纹拦截；状态迁移写审计链', () => {
  const root = strictRepo();
  let r = F.runCli(root, ['context', 'build', '--skill', 'sdlc-implement', '--role', 'R6', '--actor', 'zhaomin', '--json']);
  assert.equal(r.code, 0, r.json?.message);
  const leaseId = r.json.lease.run_id;
  const leaseAbs = path.join(root, '.sdlc/runs', `${leaseId}.yaml`);
  r = F.runCli(root, ['context', 'complete', '--run', leaseId, '--json']);
  assert.equal(r.code, 0, r.json?.message);
  assert.equal(r.json.lease.status, 'completed');
  let events = fs.readFileSync(path.join(root, '.sdlc/audit/events.jsonl'), 'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse);
  assert.ok(events.some(e => e.type === 'run_lease_updated' && e.run_id === leaseId && e.status === 'completed'), 'completed 状态迁移必须写审计事件');
  assert.equal(F.runCli(root, ['audit', 'verify', '--json']).code, 0);
  // 回改为 active 并去掉 completed_at，使租约字段回到签发时形态（旧实现会因指纹不变而放行）
  let raw = fs.readFileSync(leaseAbs, 'utf8');
  raw = raw.replace(/^status:\s*completed\s*$/m, 'status: active').replace(/^completed_at:.*$/m, '');
  fs.writeFileSync(leaseAbs, raw);
  r = F.runCli(root, ['exec', 'preflight', '--task', 'TASK-AUTH-02-01', '--run', leaseId, '--json']);
  assert.notEqual(r.code, 0);
  assert.ok(r.json.findings.some(f => f.rule_id === 'EXEC-LEASE-REQUIRED' && /篡改|不一致|审计|状态/.test(f.message)), JSON.stringify(r.json.findings).slice(0, 900));
});


function canonicalAuditJson(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonicalAuditJson).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonicalAuditJson(v[k])).join(',') + '}';
}

function buildAuditChain(cores) {
  let prev = '0'.repeat(64);
  const out = [];
  cores.forEach((core, i) => {
    const fullCore = { schema_version: 'audit-event/v2.1', seq: i + 1, ts: core.ts || new Date().toISOString(), ...core, prev_hash: prev };
    delete fullCore.event_hash;
    const ev = { ...fullCore, event_hash: crypto.createHash('sha256').update(prev + '\n' + canonicalAuditJson(fullCore)).digest('hex') };
    out.push(ev);
    prev = ev.event_hash;
  });
  return out;
}

test('V21-R06-ANCHOR-TAMPER: 外部锚点拦截自洽重写审计链+伪造租约；跟踪审计日志被篡改默认 scope 必须告警；write_scope 声明受保护路径被拒', () => {
  const root = strictRepo();
  let r = F.runCli(root, ['context', 'build', '--skill', 'sdlc-implement', '--role', 'R6', '--actor', 'zhaomin', '--json']);
  assert.equal(r.code, 0, r.json?.message);
  const originalRun = r.json.lease.run_id;
  const leaseAbs = path.join(root, '.sdlc/runs', `${originalRun}.yaml`);
  const leaseObj = YAML.parse(fs.readFileSync(leaseAbs, 'utf8'));
  const auditAbs = path.join(root, '.sdlc/audit/events.jsonl');
  const originalEvents = fs.readFileSync(auditAbs, 'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse);
  const anchorDir = F.trackDir(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-anchor-')));
  const anchorFile = path.join(anchorDir, 'anchor.json');
  fs.writeFileSync(anchorFile, JSON.stringify({
    schema_version: 'audit-anchor/v2.1', url: 'https://ci.local/audit', pushed_at: new Date().toISOString(),
    count: originalEvents.length, root_hash: originalEvents[originalEvents.length - 1].event_hash, http_status: 200,
  }, null, 2));
  // 自洽伪造：整条链按同一算法重算（单条伪造签发事件）+ 伪造租约（指纹同算法计算）
  const forgedId = 'run-forged-chain-001';
  const forgedLease = { ...leaseObj, run_id: forgedId, nonce: 'forgednonce000000000001', issued_at: new Date().toISOString(), created_at: new Date().toISOString() };
  delete forgedLease.lease_path;
  fs.writeFileSync(path.join(root, '.sdlc/runs', `${forgedId}.yaml`), YAML.stringify(forgedLease));
  const forgedEvents = buildAuditChain([{
    type: 'run_lease_issued', run_id: forgedId, actor_id: forgedLease.actor_id, actor_name: forgedLease.actor_name,
    actor_kind: forgedLease.actor_kind, role: forgedLease.role, skill: forgedLease.skill, output_type: forgedLease.output_type,
    output_types: forgedLease.output_types, policy_sha256: forgedLease.policy_sha256, skill_sha256: forgedLease.skill_sha256,
    issued_at: forgedLease.issued_at, expires_at: forgedLease.expires_at, nonce: forgedLease.nonce,
    lease_fingerprint: LIB.leaseFingerprint(forgedLease),
  }]);
  fs.writeFileSync(auditAbs, forgedEvents.map(e => JSON.stringify(e)).join('\n') + '\n');
  // 无锚点时本地自洽链通过（本地链自锚的已知边界）；配置外部锚点后整链重写被拦截
  assert.equal(F.runCli(root, ['audit', 'verify', '--json']).code, 0, '整链自洽重写无锚点时 hash-chain 仍通过（需外部锚点发现）');
  const envAnchor = { ...process.env, SDLC_AUDIT_ANCHOR_FILE: anchorFile };
  let av = F.runCli(root, ['audit', 'verify', '--json'], { env: envAnchor });
  assert.equal(av.code, 1, JSON.stringify(av.json));
  assert.equal(av.json.rule_id, 'AUDIT-ANCHOR-MISMATCH');
  r = F.runCli(root, ['exec', 'preflight', '--task', 'TASK-AUTH-02-01', '--run', forgedId, '--json'], { env: envAnchor });
  assert.notEqual(r.code, 0);
  assert.ok(r.json.findings.some(f => f.rule_id === 'EXEC-LEASE-REQUIRED' && /锚点|AUDIT-ANCHOR-MISMATCH|完整性/.test(String(f.message))), JSON.stringify(r.json.findings).slice(0, 900));
  av = F.runCli(root, ['audit', 'verify', '--json'], { env: { ...process.env, SDLC_AUDIT_ANCHOR_FILE: path.join(anchorDir, 'missing.json') } });
  assert.equal(av.code, 1);
  assert.equal(av.json.rule_id, 'AUDIT-ANCHOR-MISMATCH');
  assert.match(String(av.json.message), /外部审计锚点文件不存在/);

  // 已提交后被篡改的 .sdlc/audit/events.jsonl：默认变更集必须产生 EXEC-SCOPE-GATE（非追加重写可见）
  const root2 = strictRepo();
  const taskRel = 'docs/tasks/TASK-AUTH-06-01-demo.md';
  const taskRaw = ['---', 'code: TASK-AUTH-06-01', 'status: effective', 'template_version: v2.1', 'title: 审计篡改可见', 'write_scope:', '  - "src/**"', '---', '', '# 审计篡改可见', '', '## 完成判据', '', '- [ ] x', ''].join('\n');
  F.writeFileEnsured(path.join(root2, taskRel), taskRaw);
  const git = (args) => spawnSync('git', args, { cwd: root2, encoding: 'utf8' });
  git(['init', '-q']); git(['config', 'user.email', 't@local']); git(['config', 'user.name', 't']);
  let rr = F.runCli(root2, ['context', 'build', '--skill', 'sdlc-implement', '--role', 'R6', '--actor', 'zhaomin', '--json']);
  assert.equal(rr.code, 0, rr.json?.message);
  git(['add', '-A']); git(['commit', '-q', '-m', 'base']);
  const audit2 = path.join(root2, '.sdlc/audit/events.jsonl');
  const ev2 = fs.readFileSync(audit2, 'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse);
  const rewritten = buildAuditChain(ev2.map(e => { const { seq, prev_hash, event_hash, schema_version, ...rest } = e; return { ...rest, ts: '2000-01-01T00:00:00.000Z' }; }));
  fs.writeFileSync(audit2, rewritten.map(e => JSON.stringify(e)).join('\n') + '\n');
  assert.equal(F.runCli(root2, ['audit', 'verify', '--json']).code, 0, '重写后的链自洽（无锚点时 hash-chain 通过）');
  const ctx2 = LIB.buildRepoContext({ repoRoot: root2 });
  const findings2 = LIB.runScopeGateRules(ctx2, { taskCode: 'TASK-AUTH-06-01' });
  assert.ok(findings2.some(f => f.rule_id === 'EXEC-SCOPE-GATE' && f.message.includes('.sdlc/audit/events.jsonl') && /一致性校验|非追加|篡改/.test(f.message)), JSON.stringify(findings2).slice(0, 1000));

  // TASK 在 write_scope 中声明受保护治理/工具产物路径，即使默认变更集为空也被拒
  const scopeRaw = ['---', 'code: TASK-AUTH-06-02', 'status: effective', 'template_version: v2.1', 'title: 受保护写域', 'write_scope:', '  - ".sdlc/runs/**"', '  - ".sdlc/audit/**"', '  - "src/**"', '---', '', '# 受保护写域', '', '## 完成判据', '', '- [ ] x', ''].join('\n');
  const scopeAbs = path.join(root2, 'docs/tasks/TASK-AUTH-06-02-demo.md');
  fs.writeFileSync(scopeAbs, scopeRaw);
  const scopeDoc = LIB.parseDocFromRaw(scopeAbs, scopeRaw, root2);
  const findings3 = LIB.runScopeGateRules({ repoRoot: root2, docs: [scopeDoc], docsByCode: new Map([[scopeDoc.code, [scopeDoc]]]) }, { taskCode: scopeDoc.code, changedFiles: ['src/a.ts'] });
  assert.ok(findings3.some(f => /覆盖受保护/.test(f.message) && /\.sdlc\/runs\/\*\*/.test(f.message)), JSON.stringify(findings3));
  assert.ok(findings3.some(f => /覆盖受保护/.test(f.message) && /\.sdlc\/audit\/\*\*/.test(f.message)), JSON.stringify(findings3));
});

test('V21-R07-GOVERNANCE-SEEDS: 未跟踪且等于模板/默认值的治理种子免于受保护越界；被人工改写后即拦截', () => {
  const root = F.initCleanStrictSandbox({ prefix: 'sdlc-r07-' });
  const seedsDir = path.join(root, 'docs/00-governance/governance-seeds');
  assert.ok(fs.existsSync(seedsDir), 'kit 应分发 governance-seeds 模板');
  for (const [tpl, dst] of [['actors.yaml.template', 'actors.yaml'], ['constitution.yaml.template', 'constitution.yaml'], ['runners.yaml.template', 'runners.yaml']]) {
    fs.copyFileSync(path.join(seedsDir, tpl), path.join(root, '.sdlc', dst));
  }
  const taskRel = 'docs/tasks/TASK-AUTH-07-01-demo.md';
  const taskRaw = ['---', 'code: TASK-AUTH-07-01', 'status: effective', 'template_version: v2.1', 'title: 种子豁免', 'write_scope:', '  - "src/**"', '---', '', '# 种子豁免', '', '## 完成判据', '', '- [ ] x', ''].join('\n');
  F.writeFileEnsured(path.join(root, taskRel), taskRaw);
  const git = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  git(['init', '-q']); git(['config', 'user.email', 't@local']); git(['config', 'user.name', 't']);
  git(['add', taskRel]); git(['commit', '-q', '-m', 'base']);
  const ctx = LIB.buildRepoContext({ repoRoot: root });
  let findings = LIB.runScopeGateRules(ctx, { taskCode: 'TASK-AUTH-07-01' });
  const msgs = findings.map(f => f.message).join('\n');
  for (const f of ['.sdlc/actors.yaml', '.sdlc/config.yaml', '.sdlc/constitution.yaml', '.sdlc/runners.yaml']) {
    assert.ok(!msgs.includes(`改动文件【${f}】`), `未改动的治理种子 ${f} 不应告警：\n${msgs}`);
  }
  fs.appendFileSync(path.join(root, '.sdlc/actors.yaml'), '\n# 人工填写真实公钥后须提交基线\n');
  findings = LIB.runScopeGateRules(ctx, { taskCode: 'TASK-AUTH-07-01' });
  assert.ok(findings.some(f => f.rule_id === 'EXEC-SCOPE-GATE' && f.message.includes('.sdlc/actors.yaml') && /禁改区/.test(f.message)), JSON.stringify(findings).slice(0, 900));
});

test('V21-R08-COMPLETE-ROLLBACK: 审计追加失败时 context complete 回滚/不写入租约状态，不留不一致文件', () => {
  const root = strictRepo();
  let r = F.runCli(root, ['context', 'build', '--skill', 'sdlc-implement', '--role', 'R6', '--actor', 'zhaomin', '--json']);
  assert.equal(r.code, 0, r.json?.message);
  const leaseId = r.json.lease.run_id;
  const leaseAbs = path.join(root, '.sdlc/runs', `${leaseId}.yaml`);
  const beforeLease = fs.readFileSync(leaseAbs, 'utf8');
  const auditAbs = path.join(root, '.sdlc/audit/events.jsonl');
  const beforeAudit = fs.readFileSync(auditAbs, 'utf8');
  fs.writeFileSync(auditAbs, beforeAudit + '{not-valid-json\n', 'utf8');
  r = F.runCli(root, ['context', 'complete', '--run', leaseId, '--json']);
  assert.equal(r.code, 1, JSON.stringify(r.json));
  assert.equal(r.json.ok, false);
  assert.match(String(r.json.message), /审计事件追加失败|未写入/);
  assert.equal(fs.readFileSync(leaseAbs, 'utf8'), beforeLease, '审计失败时租约文件必须保持原样（status=active）');
  assert.match(fs.readFileSync(leaseAbs, 'utf8'), /^status: active\s*$/m);
  assert.ok(fs.readFileSync(auditAbs, 'utf8').endsWith('{not-valid-json\n'), '审计日志保持原样（未追加新事件）');
});


test('V21-R09-ANCHOR-POLICY: 严格模式强制显式审计锚点策略；未配置/未豁免即拒；本地 anchor.json 不作锚点一致依据', () => {
  // 1) 干净新项目默认 init 配置 audit_anchor: external 且未设置 SDLC_AUDIT_ANCHOR_FILE => G0/preflight fail-closed
  const fresh = F.initCleanStrictSandbox({ prefix: 'sdlc-r09-fresh-' });
  const cfgFresh = fs.readFileSync(path.join(fresh, '.sdlc/config.yaml'), 'utf8');
  assert.match(cfgFresh, /audit_anchor:\s*external/);
  let r = F.runCli(fresh, ['stage-check', '--phase', 'G0', '--json']);
  assert.equal(r.code, 1);
  assert.ok(r.json.findings.some(f => f.rule_id === 'FLOW-PHASE-GATE' && /审计锚点策略未满足|audit_anchor/.test(String(f.message))), JSON.stringify(r.json.findings).slice(0, 900));
  r = F.runCli(fresh, ['exec', 'preflight', '--task', 'TASK-AUTH-02-01', '--run', 'run-any', '--json']);
  assert.equal(r.code, 1);
  assert.ok(r.json.findings.some(f => f.rule_id === 'EXEC-LEASE-REQUIRED' && /AUDIT-ANCHOR-POLICY/.test(String(f.message)) && /SDLC_AUDIT_ANCHOR_FILE|audit_anchor/.test(String(f.message))), JSON.stringify(r.json.findings).slice(0, 900));

  // 2) strict: true 但缺失 audit_anchor 声明 => 拒绝（不得以未锚定默认态运行）
  const noAnchor = strictRepo();
  fs.writeFileSync(path.join(noAnchor, '.sdlc/config.yaml'), 'strict: true\n');
  let sc = LIB.stageCheck({ repoRoot: noAnchor, phase: 'G0' });
  assert.equal(sc.ok, false);
  assert.ok(sc.findings.some(f => f.rule_id === 'FLOW-PHASE-GATE' && /audit_anchor/.test(String(f.message)) && /external|not_configured/.test(String(f.message))), JSON.stringify(sc.findings).slice(0, 900));
  let ex = F.runCli(noAnchor, ['exec', 'preflight', '--task', 'TASK-AUTH-02-01', '--run', 'run-any', '--json']);
  assert.equal(ex.code, 1);
  assert.ok(ex.json.findings.some(f => f.rule_id === 'EXEC-LEASE-REQUIRED' && /AUDIT-ANCHOR-POLICY/.test(String(f.message)) && /audit_anchor/.test(String(f.message))), JSON.stringify(ex.json.findings).slice(0, 900));

  // 3) audit_anchor: not_configured 但缺 audit_anchor_reason => 拒绝；带书面理由 => 显式豁免通过
  fs.writeFileSync(path.join(noAnchor, '.sdlc/config.yaml'), 'strict: true\naudit_anchor: not_configured\n');
  sc = LIB.stageCheck({ repoRoot: noAnchor, phase: 'G0' });
  assert.ok(sc.findings.some(f => f.rule_id === 'FLOW-PHASE-GATE' && /audit_anchor_reason/.test(String(f.message))), JSON.stringify(sc.findings).slice(0, 900));
  ex = F.runCli(noAnchor, ['exec', 'preflight', '--task', 'TASK-AUTH-02-01', '--run', 'run-any', '--json']);
  assert.ok(ex.json.findings.some(f => f.rule_id === 'EXEC-LEASE-REQUIRED' && /AUDIT-ANCHOR-POLICY/.test(String(f.message)) && /audit_anchor_reason/.test(String(f.message))), JSON.stringify(ex.json.findings).slice(0, 900));
  fs.writeFileSync(path.join(noAnchor, '.sdlc/config.yaml'), 'strict: true\naudit_anchor: not_configured\naudit_anchor_reason: "R10 书面豁免：本阶段仅本地离线演练，接入 CI 后切换 external"\n');
  fs.writeFileSync(path.join(noAnchor, '.sdlc/constitution.yaml'), 'project: SDLC 测试项目\nprinciples:\n  - 人类负责关键评审与签发，Agent 不得签发。\n');
  fs.writeFileSync(path.join(noAnchor, '.sdlc/runners.yaml'), 'active_adapter: ""\nrunners: []\n');
  sc = LIB.stageCheck({ repoRoot: noAnchor, phase: 'G0' });
  assert.equal(sc.ok, true, JSON.stringify(sc.findings));
  assert.ok((sc.evidence || []).some(e => /审计锚点显式豁免|not_configured/.test(String(e))), JSON.stringify(sc.evidence));
  let ctxB = F.runCli(noAnchor, ['context', 'build', '--skill', 'sdlc-implement', '--role', 'R6', '--actor', 'zhaomin', '--json']);
  assert.equal(ctxB.code, 0, ctxB.json?.message);
  ex = F.runCli(noAnchor, ['exec', 'preflight', '--task', 'TASK-AUTH-02-01', '--run', ctxB.json.lease.run_id, '--role', 'R6', '--actor', 'zhaomin', '--json']);
  assert.equal(ex.json.findings.some(f => f.rule_id === 'EXEC-LEASE-REQUIRED' && /AUDIT-ANCHOR-POLICY/.test(String(f.message))), false, JSON.stringify(ex.json.findings).slice(0, 900));

  // 4) audit_anchor: external + SDLC_AUDIT_ANCHOR_FILE 匹配链头 => 租约校验通过（无 AUDIT-ANCHOR 错误）
  const extRoot = strictRepo();
  fs.writeFileSync(path.join(extRoot, '.sdlc/config.yaml'), 'strict: true\naudit_anchor: external\n');
  let cb = F.runCli(extRoot, ['context', 'build', '--skill', 'sdlc-implement', '--role', 'R6', '--actor', 'zhaomin', '--json']);
  assert.equal(cb.code, 0, cb.json?.message);
  const evLines = fs.readFileSync(path.join(extRoot, '.sdlc/audit/events.jsonl'), 'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse);
  const anchorDir = F.trackDir(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-anchor-r09-')));
  const okAnchor = path.join(anchorDir, 'anchor-ok.json');
  fs.writeFileSync(okAnchor, JSON.stringify({ schema_version: 'audit-anchor/v2.1', count: evLines.length, root_hash: evLines[evLines.length - 1].event_hash }));
  ex = F.runCli(extRoot, ['exec', 'preflight', '--task', 'TASK-AUTH-02-01', '--run', cb.json.lease.run_id, '--role', 'R6', '--actor', 'zhaomin', '--json'], { env: { ...process.env, SDLC_AUDIT_ANCHOR_FILE: okAnchor } });
  assert.equal(ex.json.findings.some(f => f.rule_id === 'EXEC-LEASE-REQUIRED' && /AUDIT-ANCHOR/.test(String(f.message))), false, JSON.stringify(ex.json.findings).slice(0, 900));
  // external 但无 env => 拒绝
  ex = F.runCli(extRoot, ['exec', 'preflight', '--task', 'TASK-AUTH-02-01', '--run', cb.json.lease.run_id, '--role', 'R6', '--actor', 'zhaomin', '--json']);
  assert.ok(ex.json.findings.some(f => f.rule_id === 'EXEC-LEASE-REQUIRED' && /AUDIT-ANCHOR-POLICY/.test(String(f.message)) && /SDLC_AUDIT_ANCHOR_FILE/.test(String(f.message))), JSON.stringify(ex.json.findings).slice(0, 900));

  // 5) 本地 anchor.json 可伪造：不得再被当作「锚点一致」通过信息；且 external 模式下伪造本地锚点仍被策略拒绝
  const localRoot = strictRepo();
  fs.writeFileSync(path.join(localRoot, '.sdlc/config.yaml'), 'strict: true\naudit_anchor: external\n');
  let lb = F.runCli(localRoot, ['context', 'build', '--skill', 'sdlc-implement', '--role', 'R6', '--actor', 'zhaomin', '--json']);
  assert.equal(lb.code, 0, lb.json?.message);
  const ev2 = fs.readFileSync(path.join(localRoot, '.sdlc/audit/events.jsonl'), 'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse);
  fs.writeFileSync(path.join(localRoot, '.sdlc/audit/anchor.json'), JSON.stringify({ schema_version: 'audit-anchor/v2.1', count: ev2.length, root_hash: ev2[ev2.length - 1].event_hash }));
  const av = F.runCli(localRoot, ['audit', 'verify', '--json']);
  assert.equal(av.code, 0, JSON.stringify(av.json));
  assert.equal(av.json.anchored, false);
  assert.equal(av.json.anchors_ok, null);
  assert.ok(!/锚点一致/.test(String(av.json.message)), `本地 anchor.json 不得产生“锚点一致”正向信息：${av.json.message}`);
  assert.match(String(av.json.message), /未配置外部审计锚点/);
  ex = F.runCli(localRoot, ['exec', 'preflight', '--task', 'TASK-AUTH-02-01', '--run', lb.json.lease.run_id, '--role', 'R6', '--actor', 'zhaomin', '--json']);
  assert.ok(ex.json.findings.some(f => f.rule_id === 'EXEC-LEASE-REQUIRED' && /AUDIT-ANCHOR-POLICY/.test(String(f.message))), '伪造本地锚点不能替代 external 外部锚点策略');
});

test('V21-R10-TRACKED-ARTIFACTS: 已跟踪 jsonl 账本追加放行/重写拦截；已跟踪 reviews 状态改动被拦并提示 .gitignore', () => {
  const root = strictRepo();
  const taskRel = 'docs/tasks/TASK-AUTH-10-01-demo.md';
  const taskRaw = ['---', 'code: TASK-AUTH-10-01', 'status: effective', 'template_version: v2.1', 'title: 跟踪工具产物', 'write_scope:', '  - "src/**"', '---', '', '# 跟踪工具产物', '', '## 完成判据', '', '- [ ] x', ''].join('\n');
  F.writeFileEnsured(path.join(root, taskRel), taskRaw);
  const reworkRel = '.sdlc/metrics/rework-events.jsonl';
  const stateRel = '.sdlc/reviews/k/state.json';
  F.writeFileEnsured(path.join(root, reworkRel), '{"kind":"accepted","id":"1"}\n');
  F.writeFileEnsured(path.join(root, stateRel), '{"status":"draft"}\n');
  const git = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  git(['init', '-q']); git(['config', 'user.email', 't@local']); git(['config', 'user.name', 't']);
  git(['add', '-A']); git(['commit', '-q', '-m', 'base']);
  // gate 正常追加账本 + 更新评审状态
  fs.appendFileSync(path.join(root, reworkRel), '{"kind":"reworked","id":"2"}\n');
  fs.writeFileSync(path.join(root, stateRel), '{"status":"awaiting_independent_review"}\n');
  const ctx = LIB.buildRepoContext({ repoRoot: root });
  let findings = LIB.runScopeGateRules(ctx, { taskCode: 'TASK-AUTH-10-01' });
  let msgs = findings.map(f => f.message).join('\n');
  assert.ok(!msgs.includes('rework-events.jsonl'), `jsonl 账本追加式更新不应判越界：\n${msgs}`);
  assert.ok(findings.some(f => f.rule_id === 'EXEC-SCOPE-GATE' && f.message.includes('.sdlc/reviews/k/state.json') && /已跟踪工具产物|\.gitignore/.test(f.message)), JSON.stringify(findings).slice(0, 900));
  // 已跟踪 jsonl 账本被重写（非追加）必须拦截
  fs.writeFileSync(path.join(root, reworkRel), '{"kind":"tampered","id":"1"}\n');
  findings = LIB.runScopeGateRules(ctx, { taskCode: 'TASK-AUTH-10-01' });
  assert.ok(findings.some(f => f.rule_id === 'EXEC-SCOPE-GATE' && f.message.includes('rework-events.jsonl') && /一致性校验|非追加/.test(f.message)), JSON.stringify(findings).slice(0, 900));
});

function fullTeamActorsYaml() {
  const roles = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10'];
  const lines = ['actors:'];
  const addActor = (id, name, roleList, signerFor) => {
    const kp = crypto.generateKeyPairSync('ed25519');
    const pub = JSON.stringify(kp.publicKey.export({ type: 'spki', format: 'pem' }));
    lines.push(
      `  - id: ${id}`, '    kind: human', `    name: ${name}`, `    roles: [${roleList.join(', ')}]`,
      `    signer_for: [${signerFor.join(', ')}]`, `    public_key: ${pub}`, '    active: true',
    );
  };
  for (const r of roles) {
    const id = `${r.toLowerCase()}-owner`;
    const signerTypes = Object.entries(JSON.parse(fs.readFileSync(path.join(F.REPO_ROOT, 'contracts/roles/permissions.json'), 'utf8')).docTypes)
      .filter(([, d]) => (d.signerRoles || []).includes(r)).map(([t]) => t);
    addActor(id, `成员${r}`, [r], signerTypes);
  }
  addActor('r10-deputy', '复核人R10', ['R10'], ['PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'TP', 'TR', 'ITER', 'RELEASE', 'RUNBOOK', 'INCIDENT', 'SECURITY']);
  // TASK/API/DB/UIUX 的第二签发角色由对应角色覆盖；如单角色仍有非作者要求，补兼岗签发人
  addActor('arch-signer', '架构签发人', ['R2'], ['TD', 'ADR', 'API', 'DB', 'TASK']);
  addActor('req-signer', '需求签发人', ['R1'], ['PRD', 'MOD', 'FEAT', 'UIUX']);
  addActor('qa-signer', '测试签发人', ['R7'], ['TP', 'TR']);
  addActor('rel-signer', '发布签发人', ['R8'], ['RELEASE']);
  return lines.join('\n') + '\n';
}

function runRepoScript(args, opts = {}) {
  return spawnSync(process.execPath, args, { cwd: F.REPO_ROOT, encoding: 'utf8', timeout: 120000, ...opts });
}

test('V21-OBLIGATIONS-SURFACE: obligations CLI 与 review-card 显式提示声明性义务（仍非机器强制）', () => {
  const root = strictRepo();
  let r = F.runCli(root, ['obligations', '--type', 'RELEASE', '--json']);
  assert.equal(r.code, 0, r.json?.message);
  assert.equal(r.json.docType, 'RELEASE');
  assert.ok(r.json.obligations.some((o) => o.field === 'dualSignRecommended' && o.enforcement === 'declarative-only' && /非机器强制/.test(o.action)), JSON.stringify(r.json));
  const checks = [
    ['DELIVERY', 'requiresMrReview'], ['TC', 'reviewedLock'], ['TC', 'neverEffective'],
    ['BUG', 'rowCloseGate'], ['UIUX', 'requiredWhen'], ['UIUX', 'allowNotApplicable'], ['TASK', 'requiredUpstream'],
  ];
  for (const [type, field] of checks) {
    const res = F.runCli(root, ['obligations', '--type', type, '--json']);
    assert.equal(res.code, 0, `${type}: ${res.json?.message}`);
    assert.ok(res.json.obligations.some((o) => o.field === field), `${type} 缺少 ${field} 义务：${JSON.stringify(res.json)}`);
  }
  r = F.runCli(root, ['obligations', '--type', 'NOPE', '--json']);
  assert.equal(r.code, 1);
  r = F.runCli(root, ['obligations', '--json']);
  assert.equal(r.code, 2);
  const apiRes = LIB.organizationObligationsForType('RELEASE');
  assert.equal(apiRes.ok, true);
  assert.ok(apiRes.obligations.some((o) => o.field === 'dualSignRecommended'));

  // MOD（requiredUpstream=PRD）走完整评审后生成终审卡：必须包含组织流程义务行且不超过 120 行
  const doc = F.writeDoc(root, 'MOD');
  const { request } = startPromptOnlyReview(root, doc, { role: 'R1', actor: 'licon', skill: 'sdlc-to-requirements', output: 'mod' });
  const good = criticPayload(request, doc.rel);
  if (doc.code) good.items.forEach((it) => { it.subject_id = `${doc.code} §1`; });
  fs.writeFileSync(path.join(root, 'good.json'), JSON.stringify(good));
  r = F.runCli(root, ['review-submit', '--file', doc.rel, '--report', path.join(root, 'good.json'), '--role', 'R10', '--actor', 'wangfang', '--json']);
  assert.equal(r.code, 0, r.json?.message);
  r = F.runCli(root, ['review-card', '--file', doc.rel, '--json']);
  assert.equal(r.code, 0, r.json?.message);
  const cardPath = path.join(root, r.json.cardPath || r.json.card?.path);
  const card = fs.readFileSync(cardPath, 'utf8');
  assert.match(card, /组织流程义务（声明性，非机器强制）/);
  assert.match(card, /requiredUpstream/);
  assert.match(card, /MOD/);
  assert.ok(card.split(/\r?\n/).length <= 120, '加入义务提示后终审卡仍不得超过 120 行');
});

test('V21-R11-PILOT-READINESS: 试点就绪检查覆盖 strict/锚点/宪法/角色矩阵与 ITER 双 R10 死锁', () => {
  const script = path.join(F.REPO_ROOT, 'scripts/check-pilot-readiness.mjs');
  const root = g0ReadyStrict();
  fs.writeFileSync(path.join(root, '.sdlc/actors.yaml'), fullTeamActorsYaml());
  // 默认（not_configured 书面豁免）可过，但应给出锚点豁免 warning
  let r = runRepoScript([script, '--project-root', root, '--json']);
  assert.equal(r.status, 0, r.stdout.slice(-1200) + r.stderr);
  let j = JSON.parse(r.stdout);
  assert.equal(j.schema_version, 'pilot-readiness/v1');
  assert.equal(j.ok, true);
  assert.ok(j.summary.r10_active_humans >= 2);
  assert.deepEqual(j.summary.roles_missing, []);
  assert.ok(j.findings.some((f) => f.rule_id === 'PILOT-READINESS-ANCHOR-WAIVED' && f.severity === 'warning'), JSON.stringify(j.findings));
  // --require-external-anchor 下书面豁免视为 error
  r = runRepoScript([script, '--project-root', root, '--require-external-anchor', '--json']);
  assert.equal(r.status, 1);
  j = JSON.parse(r.stdout);
  assert.ok(j.findings.some((f) => f.rule_id === 'PILOT-READINESS-ANCHOR-WAIVED' && f.severity === 'error'));

  // external + 仓库外锚点文件存在 => --require-external-anchor 通过
  const anchorDir = F.trackDir(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-r11-readiness-')));
  const anchorFile = path.join(anchorDir, 'anchor.json');
  fs.writeFileSync(anchorFile, JSON.stringify({ count: 1, root_hash: 'a'.repeat(64) }));
  fs.writeFileSync(path.join(root, '.sdlc/config.yaml'), 'strict: true\naudit_anchor: external\n');
  r = runRepoScript([script, '--project-root', root, '--require-external-anchor', '--json'], { env: { ...process.env, SDLC_AUDIT_ANCHOR_FILE: anchorFile } });
  assert.equal(r.status, 0, r.stdout.slice(-1200));
  // 仓库内锚点路径被 readiness 拒绝
  fs.writeFileSync(path.join(root, 'inside-anchor.json'), JSON.stringify({ count: 1, root_hash: 'a'.repeat(64) }));
  r = runRepoScript([script, '--project-root', root, '--json'], { env: { ...process.env, SDLC_AUDIT_ANCHOR_FILE: path.join(root, 'inside-anchor.json') } });
  assert.equal(r.status, 1);
  j = JSON.parse(r.stdout);
  assert.ok(j.findings.some((f) => f.rule_id === 'PILOT-READINESS-ANCHOR-INSIDE-REPO'), JSON.stringify(j.findings));

  // 少一名 R10（只剩 1 名）=> ITER 非作者签发死锁
  const actorsRaw = fullTeamActorsYaml().split('\n').filter((l, idx, arr) => !(arr[idx].includes('- id: r10-deputy'))).join('\n');
  // 更稳妥：按条目块删除 r10-deputy 整块
  const blocks = fs.readFileSync(path.join(root, '.sdlc/actors.yaml'), 'utf8').split(/\n(?=  - id: )/).map((x, i) => i === 0 ? x : '  - id: ' + x.replace(/^  - id: /, ''));
  const kept = blocks.filter((b) => !/^\s*- id: r10-deputy/m.test(b));
  // 重新拼接（blocks[0] 是 'actors:' 头）
  fs.writeFileSync(path.join(root, '.sdlc/actors.yaml'), kept.join('\n'));
  r = runRepoScript([script, '--project-root', root, '--json'], { env: { ...process.env, SDLC_AUDIT_ANCHOR_FILE: anchorFile } });
  assert.equal(r.status, 1, r.stdout.slice(-1200));
  j = JSON.parse(r.stdout);
  assert.ok(j.findings.some((f) => f.rule_id === 'PILOT-READINESS-SIGNER-DEADLOCK' && /ITER/.test(f.message) && /2 名活跃 R10/.test(f.message)), JSON.stringify(j.findings));

  // 缺宪法 => 报 CONSTITUTION
  const root2 = g0ReadyStrict();
  fs.writeFileSync(path.join(root2, '.sdlc/actors.yaml'), fullTeamActorsYaml());
  fs.rmSync(path.join(root2, '.sdlc/constitution.yaml'), { force: true });
  r = runRepoScript([script, '--project-root', root2, '--json']);
  assert.equal(r.status, 1);
  j = JSON.parse(r.stdout);
  assert.ok(j.findings.some((f) => f.rule_id === 'PILOT-READINESS-CONSTITUTION'), JSON.stringify(j.findings));

  // 空目录 => NO-PROJECT + 多个 error
  const empty = F.trackDir(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-r11-empty-')));
  r = runRepoScript([script, '--project-root', empty, '--json']);
  assert.equal(r.status, 1);
  j = JSON.parse(r.stdout);
  assert.ok(j.findings.some((f) => f.rule_id === 'PILOT-READINESS-NO-PROJECT'));
});

test('V21-R12-PROMOTION-EVIDENCE: 推广证据门诚实报告 0/7；7 项达标结构可过；旧版本/缺失/模拟标记被拒', () => {
  const script = path.join(F.REPO_ROOT, 'scripts/check-promotion-evidence.mjs');
  let r = runRepoScript([script, '--json']);
  assert.equal(r.status, 0, r.stderr);
  let j = JSON.parse(r.stdout);
  assert.equal(j.ready, false);
  assert.equal(j.summary.total, 7);
  assert.equal(j.satisfied.length, 0);
  assert.equal(j.missing.length, 7);
  assert.match(j.message, /禁止宣称已具备推广证据/);
  r = runRepoScript([script, '--require']);
  assert.equal(r.status, 1);

  const dir = F.trackDir(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-r12-evidence-')));
  const pv = JSON.parse(fs.readFileSync(path.join(F.REPO_ROOT, 'contracts/meta.json'), 'utf8')).packVersion;
  const now = new Date().toISOString();
  const files = {
    'real-pilot-0to1.json': { kind: 'real-pilot-0to1', is_real_project: true, project_name: 'demo-real-pilot', executed_at: now, owner: 'R10 张', result_summary: 'G0–G8 试点完成，含未达标项', stages_covered: ['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8'], evidence_links: ['ci-artifact://pilot/123'], pack_version: pv },
    'rework-baseline-measured.json': { source: 'measured', is_real_org_baseline: true, frozen: true, generated_at: now, frozen_at: now, frozen_by: 'R10 张', window_days: 28, releases: 2, pack_version: pv },
    'readability-pilot-real.json': { is_real_human_pilot: true, documents: 30, readers_per_document: 3, question_accuracy: 0.96, reading_time_reduction: 0.35, generated_at: now, conducted_by: 'R10 张', pack_version: pv },
    'adapter-acceptance.json': { tool: 'vendor-agent', accepted_at: now, accepted_by: 'R10 张', evidence_path: 'ci-artifact://adapter/1', verified: true, pack_version: pv, capabilities: { subagent_dispatch: true, fresh_context: true, read_only_sandbox: true, separate_workspace: true, verifiable_session_id: true } },
    'ci-audit-anchor.json': { mode: 'external', anchor_location_outside_repo: true, verified: true, provider: 'github-actions+object-store', anchor_location: 's3://org-ci/sdlc-anchor/anchor.json', pushed_at: now, evidence_path: 'ci-artifact://audit/1', pack_version: pv },
    'org-readiness.json': { schema_version: 'pilot-readiness/v1', ok: true, pack_version: pv, summary: { strict: true, audit_anchor: 'external', r10_active_humans: 2, roles_missing: [], signable_doc_types: 16 } },
    'semantic-quality-sample.json': { is_real_human_sample: true, sampled_documents: 5, independent_reviewers: 2, non_author_reviews: true, false_pass_count: 0, escaped_defect_count: 0, sample_method: '按类型分层随机抽取 5 份已签发文档，由 2 名非作者复核', reviewed_by: '复核人甲/复核人乙', conclusion: '抽样未发现门禁通过但语义不达标文档；继续按季度抽样', generated_at: now, pack_version: pv },
  };
  for (const [f, obj] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), JSON.stringify(obj, null, 2));
  r = runRepoScript([script, '--evidence-dir', dir, '--json']);
  assert.equal(r.status, 0, r.stderr);
  j = JSON.parse(r.stdout);
  assert.equal(j.ready, true, JSON.stringify(j.items));
  assert.equal(j.satisfied.length, 7);
  r = runRepoScript([script, '--evidence-dir', dir, '--require']);
  assert.equal(r.status, 0, r.stdout);

  // 模拟/旧版本被打回 invalid
  fs.writeFileSync(path.join(dir, 'rework-baseline-measured.json'), JSON.stringify({ ...files['rework-baseline-measured.json'], source: 'simulated' }));
  fs.writeFileSync(path.join(dir, 'real-pilot-0to1.json'), JSON.stringify({ ...files['real-pilot-0to1.json'], pack_version: '2.1.4' }));
  r = runRepoScript([script, '--evidence-dir', dir, '--require', '--json']);
  assert.equal(r.status, 1);
  j = JSON.parse(r.stdout);
  assert.equal(j.ready, false);
  assert.ok(j.invalid.includes('measured_rework_baseline'));
  assert.ok(j.invalid.includes('real_0to1_pilot'));
  assert.ok(j.items.find((x) => x.id === 'measured_rework_baseline').reasons.some((x) => /source 必须为 measured/.test(x)));
  assert.ok(j.items.find((x) => x.id === 'real_0to1_pilot').reasons.some((x) => /pack_version/.test(x)));
});

test('V21-R13-ANCHOR-PUSH-BOOTSTRAP: 首次 audit push 必须 --init-anchor（不静默建锚），bootstrap 后可验签且整链重写被锚点拦截', async () => {
  const root = strictRepo();
  fs.writeFileSync(path.join(root, '.sdlc/config.yaml'), 'strict: true\naudit_anchor: external\n');
  const cb = F.runCli(root, ['context', 'build', '--skill', 'sdlc-implement', '--role', 'R6', '--actor', 'zhaomin', '--json']);
  assert.equal(cb.code, 0, cb.json?.message);
  const leaseId = cb.json.lease.run_id;
  const anchorDir = F.trackDir(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-r13-anchor-')));
  const anchorFile = path.join(anchorDir, 'anchor.json');
  const envWith = { ...process.env, SDLC_AUDIT_ANCHOR_FILE: anchorFile };
  // 仓库内锚点路径：exec preflight 与 audit verify 均拒绝
  const insideAnchor = path.join(root, 'inside-anchor.json');
  fs.writeFileSync(insideAnchor, JSON.stringify({ schema_version: 'audit-anchor/v2.1', count: 1, root_hash: 'f'.repeat(64) }));
  let ex = F.runCli(root, ['exec', 'preflight', '--task', 'TASK-AUTH-02-01', '--run', leaseId, '--role', 'R6', '--actor', 'zhaomin', '--json'], { env: { ...process.env, SDLC_AUDIT_ANCHOR_FILE: insideAnchor } });
  assert.equal(ex.code, 1);
  assert.ok(ex.json.findings.some((f) => f.rule_id === 'EXEC-LEASE-REQUIRED' && /仓库外|仓库内/.test(String(f.message))), JSON.stringify(ex.json.findings).slice(0, 900));
  let av = F.runCli(root, ['audit', 'verify', '--json'], { env: { ...process.env, SDLC_AUDIT_ANCHOR_FILE: insideAnchor } });
  assert.equal(av.code, 1);
  assert.equal(av.json.rule_id, 'AUDIT-ANCHOR-MISMATCH');
  assert.match(String(av.json.message), /仓库内/);

  const serverCode = "const http=require('node:http');const s=http.createServer((req,res)=>{req.on('data',()=>{});req.on('end',()=>{res.statusCode=200;res.end('{\"ok\":true}');});});s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);});";
  const srv = spawn(process.execPath, ['-e', serverCode], { stdio: ['ignore', 'pipe', 'inherit'] });
  const port = await new Promise((resolve, reject) => {
    let buf = '';
    srv.stdout.on('data', (d) => { buf += String(d); if (buf.includes('\n')) resolve(Number(buf.trim().split('\n')[0])); });
    srv.on('exit', (c) => reject(new Error(`mock audit server exited ${c}`)));
  });
  const url = `http://127.0.0.1:${port}/audit`;
  try {
    // 未 --init-anchor 且锚点文件缺失：fail-closed（不得静默覆盖/建锚）
    let push = F.runCli(root, ['audit', 'push', '--url', url, '--token', 't', '--json'], { env: envWith });
    assert.equal(push.code, 1, JSON.stringify(push.json));
    assert.match(String(push.json.message), /外部审计锚点文件不存在/);
    // --init-anchor 未设置 SDLC_AUDIT_ANCHOR_FILE：参数/环境错误 exit 2
    const envNoAnchor = { ...process.env };
    delete envNoAnchor.SDLC_AUDIT_ANCHOR_FILE;
    push = F.runCli(root, ['audit', 'push', '--url', url, '--init-anchor', '--json'], { env: envNoAnchor });
    assert.equal(push.code, 2, JSON.stringify(push.json));
    assert.match(String(push.json.message), /SDLC_AUDIT_ANCHOR_FILE/);
    // 显式 bootstrap 成功写入仓库外锚点
    push = F.runCli(root, ['audit', 'push', '--url', url, '--token', 't', '--init-anchor', '--json'], { env: envWith });
    assert.equal(push.code, 0, JSON.stringify(push.json));
    assert.equal(push.json.anchor_bootstrapped, true);
    assert.ok(fs.existsSync(anchorFile));
    av = F.runCli(root, ['audit', 'verify', '--json'], { env: envWith });
    assert.equal(av.code, 0, JSON.stringify(av.json));
    assert.equal(av.json.anchors_ok, true);
    // 锚点已存在后自洽重写整链：verify 必须报 AUDIT-ANCHOR-MISMATCH
    const auditAbs = path.join(root, '.sdlc/audit/events.jsonl');
    const events = fs.readFileSync(auditAbs, 'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse);
    const rewritten = buildAuditChain(events.map((e) => { const { seq, prev_hash, event_hash, schema_version, ...rest } = e; return { ...rest, ts: '2000-01-01T00:00:00.000Z' }; }));
    fs.writeFileSync(auditAbs, rewritten.map((e) => JSON.stringify(e)).join('\n') + '\n');
    av = F.runCli(root, ['audit', 'verify', '--json'], { env: envWith });
    assert.equal(av.code, 1);
    assert.equal(av.json.rule_id, 'AUDIT-ANCHOR-MISMATCH');
    // 重写后再次 push（非 init）也不得覆盖既有锚点
    push = F.runCli(root, ['audit', 'push', '--url', url, '--token', 't', '--json'], { env: envWith });
    assert.equal(push.code, 1);
    assert.match(String(push.json.message), /推送前完整性校验失败/);
  } finally {
    try { srv.kill(); } catch { /* ignore */ }
  }
});
