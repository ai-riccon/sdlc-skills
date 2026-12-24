import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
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
  fs.writeFileSync(path.join(root, '.sdlc/config.yaml'), 'strict: true\n');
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
  r = F.runCli(root, ['review-prepare', '--file', doc.rel, '--skill', 'sdlc-to-requirements', '--role', 'R1', '--actor', 'licon', '--run', lease, '--json']);
  assert.equal(r.code, 0);
  assert.equal(r.json.status, 'awaiting_independent_review');
  assert.equal(r.json.request.dispatch_mode, 'prompt_only');
  const reqPath = path.join(root, r.json.request.prompt_path, '..', 'request-r1.json');
  const request = JSON.parse(fs.readFileSync(reqPath, 'utf8'));
  assert.ok(fs.existsSync(path.join(root, request.prompt_path)), '未验证自动派发时必须输出 prompt 供人类新会话派发');

  // 1) 隔离未证明：subagent 在 prompt_only 请求下被拒绝
  const badIso = criticPayload(request, doc.rel, { reviewer_kind: 'subagent' });
  delete badIso.human_attestation;
  fs.writeFileSync(path.join(root, 'bad-iso.json'), JSON.stringify(badIso));
  r = F.runCli(root, ['review-submit', '--file', doc.rel, '--report', path.join(root, 'bad-iso.json'), '--role', 'R1', '--json']);
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'REVIEWER-ISOLATION-UNVERIFIED');
  assert.equal(F.runCli(root, ['review-card', '--file', doc.rel, '--json']).code, 1, '无独立 accept 不得生成终审卡');

  // 2) 评审通过
  const good = criticPayload(request, doc.rel);
  fs.writeFileSync(path.join(root, 'good.json'), JSON.stringify(good));
  r = F.runCli(root, ['review-submit', '--file', doc.rel, '--report', path.join(root, 'good.json'), '--role', 'R1', '--json']);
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
    assert.equal(r.code, 0, `round ${round} prepare: ${r.json.message}`);
    const request = JSON.parse(fs.readFileSync(path.join(root, '.sdlc/reviews/PRD-100/request-r' + round + '.json'), 'utf8'));
    const bad = criticPayload(request, doc.rel, { verdict: 'needs_revision' });
    bad.items[0].verdict = 'fail'; bad.items[0].reason = 'AC 缺少可观察结果'; bad.items[0].severity = 'P0'; bad.axes.spec_compliance = 'fail';
    bad.findings = [{ finding_id: 'F-1', severity: 'P0', axis: 'spec', file: doc.rel, anchor: '§1', issue: 'AC 缺少可观察结果', evidence: '§1', required_fix: '补充可观察结果', verification: '重跑 lint' }];
    const p = path.join(root, `bad-r${round}.json`);
    fs.writeFileSync(p, JSON.stringify(bad));
    r = F.runCli(root, ['review-submit', '--file', doc.rel, '--report', p, '--role', 'R1', '--json']);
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
  fs.writeFileSync(path.join(root, '.sdlc/config.yaml'), 'strict: true\n');
  fs.writeFileSync(path.join(root, '.sdlc/constitution.yaml'), 'constitution:\n  - 人类负责关键评审与签发，Agent 不得签发。\n');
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
  fs.writeFileSync(path.join(root, '.sdlc/config.yaml'), 'strict: true\n');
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
});

test('V21-EXCEPTION: R10 人类验签紧急例外 ≤7 天，自动生成补偿评审 TASK，过期/缺任务可审计', () => {
  const root = strictRepo();
  const doc = F.writeDoc(root, 'PRD');
  const expires = new Date(Date.now() + 2 * 86400000).toISOString();
  const comp = new Date(Date.now() + 3 * 86400000).toISOString();
  const reason = '生产阻断缺陷紧急放行';
  let r = F.runCli(root, ['exception-payload', '--file', doc.rel, '--actor', 'licon', '--expires', expires, '--compensating-review', comp, '--reason', reason, '--json']);
  assert.equal(r.code, 0, r.json?.message);
  const sigPath = path.join(root, 'exception.sig');
  fs.writeFileSync(sigPath, signPayload('licon', r.json.payload));

  // 无签名/非 R10/Agent 环境均拒绝
  r = F.runCli(root, ['exception', 'create', '--file', doc.rel, '--reason', reason, '--expires', expires, '--compensating-review', comp, '--actor', 'licon', '--output', 'prd', '--json']);
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'EXCEPTION-SIGNATURE-REQUIRED');
  r = F.runCli(root, ['exception', 'create', '--file', doc.rel, '--reason', reason, '--expires', expires, '--compensating-review', comp, '--actor', 'wangfang', '--signature', sigPath, '--json']);
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'EXCEPTION-SIGNATURE-INVALID');
  r = F.runCli(root, ['exception', 'create', '--file', doc.rel, '--reason', reason, '--expires', expires, '--compensating-review', comp, '--actor', 'licon', '--signature', sigPath, '--json'], { env: { ...process.env, DOUBAO_AGENT: '1' } });
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'EXCEPTION-AGENT-FORBIDDEN');

  // 合法例外：生成记录 + 补偿评审 TASK + 审计事件
  r = F.runCli(root, ['exception', 'create', '--file', doc.rel, '--reason', reason, '--expires', expires, '--compensating-review', comp, '--actor', 'licon', '--signature', sigPath, '--json']);
  assert.equal(r.code, 0, r.json?.message);
  const rec = r.json.exception;
  assert.match(rec.exception_id, /^EX-\d{8}-[0-9a-f]{4}$/);
  assert.ok(fs.existsSync(path.join(root, r.json.record_path)));
  assert.ok(fs.existsSync(path.join(root, r.json.compensating_task_path)), '必须自动生成补偿评审 TASK');
  assert.match(fs.readFileSync(path.join(root, r.json.compensating_task_path), 'utf8'), new RegExp(rec.exception_id));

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