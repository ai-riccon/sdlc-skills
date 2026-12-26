/**
 * 第三轮整改回归测试（Agent F）：
 *  - F1 strict 禁用 legacy exceptions.md；legacy 行严格字段校验；受保护路径拦截改写
 *  - F2 人类签名终审卡（review-card-payload / review-card-sign）防伪造 G5 DELIVERY 与 TC/BUG reviewed
 *  - F3 legacy exception create 也拒绝 Agent 环境且零写盘
 *  - F4 exec --base 解析 git diff --name-status 状态码（A 新工具产物豁免；M/D/rename 源仍拦截）
 *  - F5 validateConstitution 不误杀含 TODO/TBD/替换为/请填写 的实质句子
 *  - F6 TC 编号引用路径回退必须校验目标 TC 文档 raw 含该编号（严格词边界）
 *  - F7 例外记录绑定决定性 compensating_task_sha256，篡改补偿任务后校验/可用性/verify 失败
 *  - F8 lint --junit XML 引号感知扫描允许属性值内 '>' / '<'，仍拒绝未闭合/错配/非法根
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import * as F from './helpers/fixtures.mjs';

const LIB = F.LIB;
const REPO = F.REPO_ROOT;
const THIS_YEAR = String(new Date().getUTCFullYear());
const KEYS = {
  licon: crypto.generateKeyPairSync('ed25519'),
  wangfang: crypto.generateKeyPairSync('ed25519'),
  r6human: crypto.generateKeyPairSync('ed25519'),
  r7human: crypto.generateKeyPairSync('ed25519'),
  inactive: crypto.generateKeyPairSync('ed25519'),
};
const PUB = (id) => JSON.stringify(KEYS[id].publicKey.export({ type: 'spki', format: 'pem' }));
const signWith = (id, payload) => crypto.sign(null, Buffer.from(payload, 'utf8'), KEYS[id].privateKey).toString('base64');
const sha256File = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const sha256Text = (s) => crypto.createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex');
const CARD_DATE = '2026-12-24';

function strictRepo(prefix = 'sdlc-r3-') {
  const root = F.initKitSandbox({ prefix });
  F.writeOwnersAndRoles(root);
  fs.writeFileSync(path.join(root, '.sdlc/actors.yaml'), [
    'actors:',
    '  - id: licon', '    kind: human', '    name: 李聪', '    roles: [R1, R10]', `    public_key: ${PUB('licon')}`, '    active: true',
    '  - id: wangfang', '    kind: human', '    name: 王芳', '    roles: [R1, R10]', `    public_key: ${PUB('wangfang')}`, '    active: true',
    '  - id: r6human', '    kind: human', '    name: 开发负责人', '    roles: [R6]', `    public_key: ${PUB('r6human')}`, '    active: true',
    '  - id: r7human', '    kind: human', '    name: 测试负责人', '    roles: [R7]', `    public_key: ${PUB('r7human')}`, '    active: true',
    '  - id: agentr10', '    kind: agent', '    name: AgentR10', '    roles: [R10]', `    public_key: ${PUB('wangfang')}`, '    active: true',
    '  - id: inactivehuman', '    kind: human', '    name: 停用人员', '    roles: [R10]', `    public_key: ${PUB('inactive')}`, '    active: false',
    '  - id: nokeyhuman', '    kind: human', '    name: 无公钥人员', '    roles: [R10]', '    active: true',
    '  - id: placeholderhuman', '    kind: human', '    name: 占位人员', '    roles: [R10]', '    public_key: replace-with-real-public-key', '    active: true', '',
  ].join('\n'));
  fs.writeFileSync(path.join(root, '.sdlc/config.yaml'), 'strict: true\naudit_anchor: not_configured\naudit_anchor_reason: "round3 test fixture anchor waiver"\n');
  fs.writeFileSync(path.join(root, '.sdlc/constitution.yaml'), 'project: SDLC 第三轮测试项目\nprinciples:\n  - 人类负责关键评审与签发，Agent 不得签发。\n');
  fs.writeFileSync(path.join(root, '.sdlc/runners.yaml'), 'active_adapter: ""\nrunners: []\n');
  return root;
}

function makeCritic(req, rel) {
  return {
    schema_version: 'critic-result/v2.1', request_id: req.request_id, target_hash: req.target_hash,
    prompt_sha256: req.prompt_sha256, reviewer_kind: 'external_agent', reviewer_run_id: 'r3-critic-run-001', session_id: 'r3-critic-session-002',
    verdict: 'accept', axes: { spec_compliance: 'pass', code_quality: 'pass' },
    rubric_scores: ['RD-01','RD-02','RD-03','RD-04','RD-05','RD-06','RD-07','RD-08','RD-09','RD-10','RD-11','RD-12'].map(id => ({ id, score: 4, passed: true, reason: '满足可读性要求。' })),
    items: (LIB.RUBRICS || []).map(r => ({ rule_id: r.id, subject_id: `${req.target_code || req.target} §1`, verdict: 'pass', severity: 'P2', evidence: [{ file: rel, anchor: '§1' }], reason: '独立核对一致。' })),
    findings: [], evidence: [{ kind: '静态核验', file: rel, anchor: '全文', detail: '结构与证据完整。' }],
    isolation_attestation: { fresh_context: true, read_only_sandbox: true, separate_workspace: true, verifiable_session_id: true },
    human_attestation: { attested_by: 'wangfang', attested_at: new Date().toISOString() },
  };
}

function acceptReview(root, { docRel, role, actor, skill, output, reviewerRole = 'R10', reviewerActor = 'wangfang' }) {
  let r = F.runCli(root, ['context', 'build', '--skill', skill, '--role', role, '--actor', actor, '--output', output, '--json']);
  assert.equal(r.code, 0, `context build failed: ${r.json?.message || r.stdout.slice(-800)}`);
  const lease = r.json.lease.run_id;
  r = F.runCli(root, ['review-self', '--file', docRel, '--role', role, '--actor', actor, '--json']);
  assert.equal(r.code, 0, `review-self failed: ${r.json?.message || JSON.stringify(r.json?.findings || r.json)}`);
  r = F.runCli(root, ['review-prepare', '--file', docRel, '--skill', skill, '--role', role, '--actor', actor, '--run', lease, '--json']);
  assert.equal(r.code, 3, `review-prepare failed: ${r.json?.message || r.stdout.slice(-800)}`);
  const req = JSON.parse(fs.readFileSync(path.join(root, r.json.state.request_path), 'utf8'));
  const reportPath = path.join(root, `r3-critic-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.json`);
  fs.writeFileSync(reportPath, JSON.stringify(makeCritic(req, docRel)));
  r = F.runCli(root, ['review-submit', '--file', docRel, '--report', reportPath, '--role', reviewerRole, '--actor', reviewerActor, '--json']);
  assert.equal(r.code, 0, `review-submit failed: ${r.json?.message || JSON.stringify(r.json)}`);
  assert.equal(r.json.computedOutcome, 'accept');
  return { lease, req, reportPath, submit: r.json };
}

function signCardFlow(root, docRel, { signer = 'wangfang', signerRole = 'R10', date = CARD_DATE } = {}) {
  let r = F.runCli(root, ['review-card', '--file', docRel, '--json']);
  assert.equal(r.code, 0, r.json?.message || JSON.stringify(r.json));
  const p = F.runCli(root, ['review-card-payload', '--file', docRel, '--signer', signer, '--role', signerRole, '--date', date, '--json']);
  assert.equal(p.code, 0, p.json?.message || JSON.stringify(p.json));
  const sig = signWith(signer, p.json.payload);
  const s = F.runCli(root, ['review-card-sign', '--file', docRel, '--signer', signer, '--role', signerRole, '--date', date, '--signature', sig, '--json']);
  assert.equal(s.code, 0, s.json?.message || JSON.stringify(s.json));
  return { card: r.json, payload: p.json, sign: s.json };
}

function readState(root, key) {
  return JSON.parse(fs.readFileSync(path.join(root, '.sdlc/reviews', key, 'state.json'), 'utf8'));
}
function stateAbs(root, key) { return path.join(root, '.sdlc/reviews', key, 'state.json'); }

test('R3-F1-EXCEPTION-STRICT-LEGACY: strict 只认签名 JSON 且拒绝 legacy 行/受保护改写；legacy 行缺列/占位/非法日期/待确认/allow_effective 非真均拒绝', () => {
  const root = strictRepo('sdlc-r3-f1-');
  const doc = F.writeDoc(root, 'PRD');
  const future = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  const legacyFile = 'docs/00-governance/exceptions.md';
  const header = ['| 例外编号 | 关联文档 | 例外内容 | 状态 | 到期日 | 批准人 | 登记人 | allow_effective |', '|---|---|---|---|---|---|---|---|'];
  const row = `| EX-${THIS_YEAR}-701 | ${doc.rel} | 伪造 legacy 行 | 有效 | ${future} | 李聪 | 王芳 | true |`;
  F.writeFileEnsured(path.join(root, legacyFile), ['# 例外登记', '', ...header, row, ''].join('\n'));
  const strictCtx = LIB.buildRepoContext({ repoRoot: root });
  assert.equal(LIB.isExceptionValid(strictCtx, `EX-${THIS_YEAR}-701`, true).ok, false, 'strict 伪造 legacy 行即使字段完整、actors/config 齐备也无效');
  // 受保护路径契约与 scope 拦截
  const perms = JSON.parse(fs.readFileSync(path.join(REPO, 'contracts/roles/permissions.json'), 'utf8'));
  assert.ok(perms.protectedPaths.includes(legacyFile), 'protectedPaths 必须包含 docs/00-governance/exceptions.md');
  assert.equal(LIB.isProtectedGovernancePath(legacyFile), true);
  const taskRel = 'docs/tasks/auth-task-09-11-scope-legacy.md';
  F.writeFileEnsured(path.join(root, taskRel), [
    '---', 'code: TASK-AUTH-09-11', 'status: effective', 'template_version: v2.1', 'author: 李聪', 'title: legacy exceptions 保护',
    '所属特性: 紧急例外补偿评审（无关联特性）', '所属模块: 紧急例外补偿评审（无关联模块）',
    'write_scope:', '  - "src/allowed/**"', 'doc_scope:', '  - "docs/tasks/**"',
    'allowed_commands:', '  - npm test', 'denied_actions:', '  - production-deploy',
    'environment: local-dev-container', 'blocked_by: []',
    '---', '', '# legacy exceptions 保护', '', '## 5. 实现约束（A 编写）', '',
    '<!-- table:write-scope -->', '', '| 允许写入路径（glob） | 说明 |', '| --- | --- |', '| src/allowed/** | 测试写域 |', '',
  ].join('\n'));
  const findings = LIB.runScopeGateRules(LIB.buildRepoContext({ repoRoot: root }), { taskCode: 'TASK-AUTH-09-11', changedFiles: [legacyFile] });
  assert.ok(findings.some(f => f.rule_id === 'EXEC-SCOPE-GATE' && f.message.includes(legacyFile)), JSON.stringify(findings));
  // 声明 write_scope 覆盖 docs/00-governance/exceptions.md 也拒绝
  const taskAbs = path.join(root, taskRel);
  const raw = fs.readFileSync(taskAbs, 'utf8');
  fs.writeFileSync(taskAbs, raw.replace('  - "src/allowed/**"', `  - "${legacyFile}"`).replace('| src/allowed/** | 测试写域 |', `| ${legacyFile} | 测试写域 |`));
  const overlap = LIB.runScopeGateRules(LIB.buildRepoContext({ repoRoot: root }), { taskCode: 'TASK-AUTH-09-11', changedFiles: ['src/allowed/x.ts'] });
  assert.ok(overlap.some(f => f.rule_id === 'EXEC-SCOPE-GATE' && /覆盖受保护/.test(f.message) && f.message.includes(legacyFile)), JSON.stringify(overlap));

  // legacy 模式严格校验
  const legacyRoot = F.initKitSandbox({ prefix: 'sdlc-r3-f1-legacy-' });
  const legacyDoc = F.writeDoc(legacyRoot, 'PRD');
  const writeMd = (rows) => F.writeFileEnsured(path.join(legacyRoot, legacyFile), ['# 例外登记', '', ...header, ...rows, ''].join('\n'));
  const valid = `| EX-${THIS_YEAR}-711 | ${legacyDoc.rel} | 合法历史登记 | 有效 | ${future} | 李聪 | 王芳 | true |`;
  writeMd([valid]);
  assert.equal(LIB.isExceptionValid(LIB.buildRepoContext({ repoRoot: legacyRoot }), `EX-${THIS_YEAR}-711`, true).ok, true);
  assert.equal(LIB.isExceptionValid(LIB.buildRepoContext({ repoRoot: legacyRoot }), `EX-${THIS_YEAR}-711`, false).ok, true);
  const bads = [
    `| EX-${THIS_YEAR}-712 | ${legacyDoc.rel} | 缺批准人 | 有效 | ${future} |  | 王芳 | true |`,
    `| EX-${THIS_YEAR}-713 | ${legacyDoc.rel} | 缺登记人 | 有效 | ${future} | 李聪 | — | true |`,
    `| EX-${THIS_YEAR}-714 | ${legacyDoc.rel} | 占位批准人 | 有效 | ${future} | TODO | 王芳 | true |`,
    `| EX-${THIS_YEAR}-715 | ${legacyDoc.rel} | 角色码 | 有效 | ${future} | 李聪 | R10 | true |`,
    `| EX-${THIS_YEAR}-716 | ${legacyDoc.rel} | 非法日期 | 有效 | 9999-99-99 | 李聪 | 王芳 | true |`,
    `| EX-${THIS_YEAR}-717 | ${legacyDoc.rel} | 假日期 | 有效 | 2027-02-30 | 李聪 | 王芳 | true |`,
    `| EX-${THIS_YEAR}-718 | ${legacyDoc.rel} | 待确认 | 待确认 | ${future} | 李聪 | 王芳 | true |`,
    `| EX-${THIS_YEAR}-719 | ${legacyDoc.rel} | 已关闭 | 已关闭 | ${future} | 李聪 | 王芳 | true |`,
    `| EX-${THIS_YEAR}-720 | ${legacyDoc.rel} | 失效 | 失效 | ${future} | 李聪 | 王芳 | true |`,
    `| EX-${THIS_YEAR}-721 | ${legacyDoc.rel} | closed | closed | ${future} | 李聪 | 王芳 | true |`,
  ];
  for (const bad of bads) {
    writeMd([bad]);
    const id = bad.match(/EX-\d{4}-\d{3}/)[0];
    assert.equal(LIB.isExceptionValid(LIB.buildRepoContext({ repoRoot: legacyRoot }), id, true).ok, false, `legacy 非法行应拒绝：${bad}`);
  }
  // 缺列（表头缺批准人/登记人）
  F.writeFileEnsured(path.join(legacyRoot, legacyFile), [
    '# 例外登记', '', '| 例外编号 | 状态 | 到期日 | allow_effective |', '|---|---|---|---|',
    `| EX-${THIS_YEAR}-722 | 有效 | ${future} | true |`, '',
  ].join('\n'));
  assert.equal(LIB.isExceptionValid(LIB.buildRepoContext({ repoRoot: legacyRoot }), `EX-${THIS_YEAR}-722`, true).ok, false);
  writeMd([valid.replace('| true |', '| false |')]);
  assert.equal(LIB.isExceptionValid(LIB.buildRepoContext({ repoRoot: legacyRoot }), `EX-${THIS_YEAR}-711`, true).ok, false, 'allow_effective=false 不满足要求');
  writeMd([valid.replace('| true |', '| yes |')]);
  assert.equal(LIB.isExceptionValid(LIB.buildRepoContext({ repoRoot: legacyRoot }), `EX-${THIS_YEAR}-711`, true).ok, false, 'allow_effective 仅 true/TRUE/是');
  writeMd([valid]);
  assert.equal(LIB.isExceptionValid(LIB.buildRepoContext({ repoRoot: legacyRoot }), `EX-${THIS_YEAR}-711`, true).ok, true);
});

test('R3-F3-EXCEPTION-AGENT-LEGACY: strict 与 legacy 的 exception create 在 Agent 环境均 EXCEPTION-AGENT-FORBIDDEN 且零写盘', () => {
  const legacyRoot = F.initKitSandbox({ prefix: 'sdlc-r3-f3-' });
  const legacyDoc = F.writeDoc(legacyRoot, 'PRD');
  const expires = new Date(Date.now() + 2 * 86400000).toISOString();
  const comp = new Date(Date.now() + 3 * 86400000).toISOString();
  const created = new Date().toISOString();
  const args = [
    'exception', 'create', '--file', legacyDoc.rel, '--actor', 'licon', '--expires', expires,
    '--compensating-review', comp, '--reason', 'legacy Agent 环境拒绝', '--id', `EX-${THIS_YEAR}-801`,
    '--task-code', 'TASK-EX-08-01', '--created-at', created, '--signature', 'AAAA', '--json',
  ];
  const r = F.runCli(legacyRoot, args, { env: { ...process.env, DOUBAO_AGENT: '1' } });
  assert.equal(r.code, 1, JSON.stringify(r.json));
  assert.equal(r.json.rule_id, 'EXCEPTION-AGENT-FORBIDDEN');
  assert.equal(fs.existsSync(path.join(legacyRoot, '.sdlc/exceptions')), false, 'legacy Agent 拒绝必须零写盘（无例外目录）');
  assert.equal(fs.existsSync(path.join(legacyRoot, 'docs/tasks/ex')), false, 'legacy Agent 拒绝不得写补偿任务');
  // config.yaml#agent_env_vars 追加变量必须对所有人类签名入口一致生效（exception create / approve / review-card-* 共用 helper）
  fs.appendFileSync(path.join(legacyRoot, '.sdlc/config.yaml'), 'agent_env_vars:\n  - MY_AGENT_FLAG\n');
  const rCustomLegacy = F.runCli(legacyRoot, args, { env: { ...process.env, MY_AGENT_FLAG: '1' } });
  assert.equal(rCustomLegacy.code, 1, JSON.stringify(rCustomLegacy.json));
  assert.equal(rCustomLegacy.json.rule_id, 'EXCEPTION-AGENT-FORBIDDEN', 'legacy exception create 必须读取 config.agent_env_vars');
  assert.equal(fs.existsSync(path.join(legacyRoot, '.sdlc/exceptions')), false, 'config 追加 Agent 变量拒绝必须零写盘（无例外目录）');
  assert.equal(fs.existsSync(path.join(legacyRoot, 'docs/tasks/ex')), false, 'config 追加 Agent 变量拒绝不得写补偿任务');
  // strict 同样拒绝且零写盘
  const strictRoot = strictRepo('sdlc-r3-f3-strict-');
  const doc = F.writeDoc(strictRoot, 'PRD');
  const sr = F.runCli(strictRoot, [
    'exception', 'create', '--file', doc.rel, '--actor', 'licon', '--expires', expires,
    '--compensating-review', comp, '--reason', 'strict Agent 环境拒绝', '--id', `EX-${THIS_YEAR}-802`,
    '--task-code', 'TASK-EX-08-02', '--created-at', created, '--signature', 'AAAA', '--json',
  ], { env: { ...process.env, SDLC_AGENT_RUN: '1' } });
  assert.equal(sr.code, 1);
  assert.equal(sr.json.rule_id, 'EXCEPTION-AGENT-FORBIDDEN');
  assert.equal(fs.existsSync(path.join(strictRoot, '.sdlc/exceptions')), false);
  assert.equal(fs.existsSync(path.join(strictRoot, 'docs/tasks/ex')), false);
  fs.appendFileSync(path.join(strictRoot, '.sdlc/config.yaml'), 'agent_env_vars:\n  - MY_AGENT_FLAG\n');
  const srCustom = F.runCli(strictRoot, [
    'exception', 'create', '--file', doc.rel, '--actor', 'licon', '--expires', expires,
    '--compensating-review', comp, '--reason', 'strict config 追加 Agent 环境拒绝', '--id', `EX-${THIS_YEAR}-803`,
    '--task-code', 'TASK-EX-08-03', '--created-at', created, '--signature', 'AAAA', '--json',
  ], { env: { ...process.env, MY_AGENT_FLAG: '1' } });
  assert.equal(srCustom.code, 1, JSON.stringify(srCustom.json));
  assert.equal(srCustom.json.rule_id, 'EXCEPTION-AGENT-FORBIDDEN', 'strict exception create 必须读取 config.agent_env_vars');
  assert.equal(fs.existsSync(path.join(strictRoot, '.sdlc/exceptions')), false);
  assert.equal(fs.existsSync(path.join(strictRoot, 'docs/tasks/ex')), false);
});

test('R3-F7-EXCEPTION-TASK-BINDING: compensating_task_sha256 决定性写入载荷/记录；篡改任务正文/状态、旧记录缺字段、预置不一致任务均失败', () => {
  const root = strictRepo('sdlc-r3-f7-');
  const doc = F.writeDoc(root, 'PRD');
  const now = Date.now();
  const expires = new Date(now + 2 * 86400000).toISOString();
  const comp = new Date(now + 3 * 86400000).toISOString();
  const createdAt = new Date(now).toISOString();
  const expectedTaskDate = new Date(Date.parse(createdAt) + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const id = `EX-${THIS_YEAR}-901`;
  const taskCode = 'TASK-EX-09-01';
  const baseArgs = [
    'exception-payload', '--file', doc.rel, '--actor', 'licon', '--expires', expires,
    '--compensating-review', comp, '--reason', '补偿任务哈希绑定测试', '--id', id, '--task-code', taskCode, '--created-at', createdAt, '--json',
  ];
  const p1 = F.runCli(root, baseArgs);
  assert.equal(p1.code, 0, JSON.stringify(p1.json));
  const p2 = F.runCli(root, baseArgs);
  assert.equal(p2.code, 0, JSON.stringify(p2.json));
  assert.equal(p1.json.compensating_task_sha256, p2.json.compensating_task_sha256, '同一字段集合的 compensating_task_sha256 必须确定一致');
  assert.match(String(p1.json.payload), new RegExp(`"compensating_task_sha256":"sha256:[0-9a-f]{64}"`));
  assert.match(String(p1.json.compensating_task_sha256), /^sha256:[0-9a-f]{64}$/);
  const sig = signWith('licon', p1.json.payload);
  const createArgs = [
    'exception', 'create', '--file', doc.rel, '--actor', 'licon', '--expires', expires,
    '--compensating-review', comp, '--reason', '补偿任务哈希绑定测试', '--id', id, '--task-code', taskCode,
    '--created-at', createdAt, '--signature', sig, '--json',
  ];
  const created = F.runCli(root, createArgs);
  assert.equal(created.code, 0, JSON.stringify(created.json));
  const rec = created.json.exception;
  const recRel = created.json.record_path;
  const taskRel = created.json.compensating_task_path;
  const taskAbs = path.join(root, taskRel);
  const taskRaw = fs.readFileSync(taskAbs, 'utf8');
  const actualSha = `sha256:${sha256Text(taskRaw)}`;
  assert.equal(rec.compensating_task_sha256, actualSha, '记录 sha 必须等于实际落盘补偿任务字节哈希');
  assert.equal(rec.compensating_task_sha256, p1.json.compensating_task_sha256, 'create 必须与 payload 使用同一补偿任务字节哈希');
  assert.match(taskRaw, new RegExp(`\\| v0\\.1 \\| ${expectedTaskDate} \\| 李聪 \\| 由紧急例外 ${id} 自动生成补偿评审任务 \\|`), '补偿任务变更记录日期必须从 created_at 按 +08:00 确定性派生');
  assert.equal(LIB.validateExceptionRecord(root, rec).ok, true);
  assert.equal(LIB.isExceptionUsable(root, id).ok, true);
  assert.equal(F.runCli(root, ['exception', 'verify', '--json']).code, 0);

  // 篡改任务正文（任意章节字符）→ 校验/可用性/verify 全失败
  fs.writeFileSync(taskAbs, taskRaw + '\n<!-- 追加篡改 -->\n');
  const v1 = LIB.validateExceptionRecord(root, rec);
  assert.equal(v1.ok, false);
  assert.match(String(v1.message), /内容哈希.*不一致|补偿评审任务/);
  assert.equal(LIB.isExceptionUsable(root, id).ok, false);
  const ver = F.runCli(root, ['exception', 'verify', '--json']);
  assert.equal(ver.code, 1);
  assert.ok(ver.json.findings.some(f => f.rule_id === 'EXCEPTION-INVALID' && /内容哈希/.test(String(f.message))), JSON.stringify(ver.json.findings));
  // 篡改任务 frontmatter status 同样失败
  fs.writeFileSync(taskAbs, taskRaw.replace(/^status:\s*draft$/m, 'status: effective'));
  assert.equal(LIB.validateExceptionRecord(root, rec).ok, false);
  // 恢复后通过
  fs.writeFileSync(taskAbs, taskRaw);
  assert.equal(LIB.validateExceptionRecord(root, rec).ok, true);

  // 旧记录缺少 compensating_task_sha256 必须判无效
  const recNoSha = { ...rec };
  delete recNoSha.compensating_task_sha256;
  const noSha = LIB.validateExceptionRecord(root, recNoSha);
  assert.equal(noSha.ok, false);
  assert.equal(noSha.rule_id, 'EXCEPTION-INVALID');
  // 修改记录中 sha 字段 → 签名载荷不一致
  const tamperedSha = LIB.validateExceptionRecord(root, { ...rec, compensating_task_sha256: 'sha256:' + '0'.repeat(64) });
  assert.equal(tamperedSha.ok, false);
  assert.equal(tamperedSha.rule_id, 'EXCEPTION-SIGNATURE-INVALID');
  // schema_version 固定 exception/v2.1：非法/篡改即 EXCEPTION-INVALID（文件落盘篡改也验证）
  assert.equal(rec.schema_version, 'exception/v2.1');
  for (const badVer of ['exception/v2.0', 'exception/v2.1-extra', ' ']) {
    const badSchema = LIB.validateExceptionRecord(root, { ...rec, schema_version: badVer });
    assert.equal(badSchema.ok, false, `schema_version=${JSON.stringify(badVer)} 必须拒绝`);
    assert.equal(badSchema.rule_id, 'EXCEPTION-INVALID');
    assert.match(String(badSchema.message), /schema_version/);
  }
  const recAbs = path.join(root, recRel);
  const recRawOnDisk = fs.readFileSync(recAbs, 'utf8');
  fs.writeFileSync(recAbs, JSON.stringify({ ...JSON.parse(recRawOnDisk), schema_version: 'exception/v2.0' }, null, 2) + '\n');
  const badDisk = LIB.validateExceptionRecord(root, recAbs);
  assert.equal(badDisk.ok, false);
  assert.equal(badDisk.rule_id, 'EXCEPTION-INVALID');
  assert.equal(LIB.isExceptionUsable(root, id).ok, false);
  assert.equal(F.runCli(root, ['exception', 'verify', '--json']).code, 1);
  fs.writeFileSync(recAbs, recRawOnDisk);
  assert.equal(LIB.validateExceptionRecord(root, recAbs).ok, true);

  // 已存在补偿任务文件但内容与确定性生成/签名载荷不一致：create 必须拒绝且不写记录
  const id2 = `EX-${THIS_YEAR}-902`;
  const taskCode2 = 'TASK-EX-09-02';
  const preTaskRel = 'docs/tasks/ex/ex-task-09-02-compensating-review.md';
  const payload2 = F.runCli(root, [
    'exception-payload', '--file', doc.rel, '--actor', 'licon', '--expires', expires,
    '--compensating-review', comp, '--reason', '预置任务不一致拒绝', '--id', id2, '--task-code', taskCode2, '--created-at', createdAt, '--json',
  ]);
  assert.equal(payload2.code, 0, JSON.stringify(payload2.json));
  F.writeFileEnsured(path.join(root, preTaskRel), [
    '---', `code: ${taskCode2}`, 'status: draft', 'template_version: v2.1', `exception_id: ${id2}`, 'author: 李聪', '---', '',
    '# 预置但内容不一致的补偿任务', '',
  ].join('\n'));
  const sig2 = signWith('licon', payload2.json.payload);
  const r2 = F.runCli(root, [
    'exception', 'create', '--file', doc.rel, '--actor', 'licon', '--expires', expires,
    '--compensating-review', comp, '--reason', '预置任务不一致拒绝', '--id', id2, '--task-code', taskCode2,
    '--created-at', createdAt, '--signature', sig2, '--json',
  ]);
  assert.equal(r2.code, 1, JSON.stringify(r2.json));
  assert.equal(r2.json.rule_id, 'EXCEPTION-INVALID');
  assert.match(String(r2.json.message), /内容哈希与签名载荷不一致/);
  assert.equal(fs.existsSync(path.join(root, '.sdlc/exceptions', `${id2}.json`)), false, '预置任务不一致时不得写例外记录');
});

test('R3-F2-REVIEW-CARD-SIGN: TC/BUG/DELIVERY/CR 人类签名终审卡正反例、伪造/复制/替换/重放均失败、手改 reviewed 被 G3/lint/docpack 拒绝', () => {
  const root = strictRepo('sdlc-r3-f2-');
  // PRD 可签发文档：review-card-payload / review-card-sign 必须 fail-closed（禁止旁路 approve）
  const prd = F.writeDoc(root, 'PRD');
  acceptReview(root, { docRel: prd.rel, role: 'R1', actor: 'licon', skill: 'sdlc-to-requirements', output: 'prd' });
  const prdCard = F.runCli(root, ['review-card', '--file', prd.rel, '--json']);
  assert.equal(prdCard.code, 0, prdCard.json?.message);
  const prdCardText = fs.readFileSync(path.join(root, '.sdlc/reviews/PRD-100/review-card.md'), 'utf8');
  assert.match(prdCardText, /同意签发/, '签发型终审卡保留同意签发建议');
  assert.match(prdCardText, /拒绝签发/, '签发型终审卡保留拒绝签发提示');
  assert.match(prdCardText, /approve/, '签发型终审卡应指引授权自然人执行 approve');
  let r = F.runCli(root, ['review-card-payload', '--file', prd.rel, '--signer', 'wangfang', '--role', 'R10', '--date', CARD_DATE, '--json']);
  assert.equal(r.code, 1, 'signable 文档不得走 review-card-payload');
  assert.match(String(r.json?.message), /approval-payload|approve/);
  r = F.runCli(root, ['review-card-sign', '--file', prd.rel, '--signer', 'wangfang', '--role', 'R10', '--date', CARD_DATE, '--signature', 'AAAA', '--json']);
  assert.equal(r.code, 1, 'signable 文档不得走 review-card-sign');
  assert.equal(readState(root, 'PRD-100').human_signature, undefined);
  assert.doesNotMatch(fs.readFileSync(path.join(root, prd.rel), 'utf8'), /^status:\s*effective$/m, 'PRD 不得被 review-card-sign 旁路签发为 effective');

  // TC 合法流程：accept 后仍 draft；review-card；payload；非作者人类签名；sign 后 reviewed
  const tc = F.writeDoc(root, 'TC');
  const tcFlow = acceptReview(root, { docRel: tc.rel, role: 'R7', actor: 'r7human', skill: 'sdlc-to-testing', output: 'tc' });
  const tcKey = path.basename(tc.rel, '.md');
  assert.match(fs.readFileSync(path.join(root, tc.rel), 'utf8'), /^status:\s*draft$/m, 'TC review-submit accept 不得提前改 reviewed');
  r = F.runCli(root, ['review-card', '--file', tc.rel, '--json']);
  assert.equal(r.code, 0, r.json?.message);
  const tcCardRel = r.json.cardPath;
  const tcCardAbs = path.join(root, tcCardRel);
  const tcCardShaBefore = sha256File(tcCardAbs);
  assert.equal(r.json.card_sha256, tcCardShaBefore);
  const tcCardText = fs.readFileSync(tcCardAbs, 'utf8');
  assert.doesNotMatch(tcCardText, /同意签发|拒绝签发/, 'TC 非签发型终审卡不得出现“同意签发/拒绝签发”误导文案');
  assert.match(tcCardText, /锁定为 reviewed/, 'TC 终审卡应说明签名成功后锁定 reviewed');
  assert.match(tcCardText, /不走 approve/, 'TC 终审卡应说明非签发型不走 approve');
  assert.match(tcCardText, /review-card-sign/, 'TC 终审卡应指引 review-card-sign');
  assert.ok(tcCardText.split(/\r?\n/).length <= 120, 'TC 终审卡仍不得超过 120 行');
  let rs = F.runCli(root, ['review-status', '--file', tc.rel, '--json']);
  assert.equal(rs.json.next_action, 'sign_review_card');

  // 负例：签名前各种不合格 actor / 环境 / 伪造签名必须零写盘
  const beforeStateRaw = fs.readFileSync(stateAbs(root, tcKey), 'utf8');
  const beforeDocRaw = fs.readFileSync(path.join(root, tc.rel), 'utf8');
  const assertZeroWrite = (label) => {
    assert.equal(fs.readFileSync(stateAbs(root, tcKey), 'utf8'), beforeStateRaw, `${label} 失败不得改写 state.json`);
    assert.equal(fs.readFileSync(path.join(root, tc.rel), 'utf8'), beforeDocRaw, `${label} 失败不得改写 TC 文档`);
    assert.equal(fs.existsSync(tcCardAbs) ? sha256File(tcCardAbs) : '', tcCardShaBefore, `${label} 失败不得改写终审卡`);
  };
  r = F.runCli(root, ['review-card-payload', '--file', tc.rel, '--signer', 'wangfang', '--role', 'R10', '--date', CARD_DATE, '--json']);
  assert.equal(r.code, 0, r.json?.message);
  const validPayload = r.json.payload;
  assert.match(String(r.json.message), /可信终端/);
  assert.match(String(r.json.message), /Agent 环境拒绝/);
  assert.match(validPayload, /^SDLC-REVIEW-CARD-v1\n/);
  assert.ok(validPayload.includes(`file:${tc.rel}\n`));
  assert.ok(validPayload.includes(`card_sha256:${tcCardShaBefore}\n`));
  assert.ok(validPayload.includes(`request_id:${JSON.parse(beforeStateRaw).accepted.request_id}\n`));
  assert.ok(validPayload.includes(`round:1\n`));
  assert.ok(validPayload.includes(`prompt_sha256:${JSON.parse(beforeStateRaw).accepted.prompt_sha256}\n`));
  assert.ok(validPayload.includes(`result_sha256:${sha256File(path.join(path.dirname(stateAbs(root, tcKey)), 'result-r1.json'))}\n`));
  assert.ok(validPayload.includes(`signer:wangfang\n`));
  assert.ok(validPayload.includes('signer_name:王芳\n'));
  assert.ok(validPayload.includes('role:R10\n'));
  assert.ok(validPayload.includes(`date:${CARD_DATE}\n`));
  assert.equal(r.json.payload_sha256, sha256Text(validPayload));

  const badSignCases = [];
  // 作者本人
  badSignCases.push(['作者自签', ['--signer', 'licon', '--role', 'R10', '--signature', signWith('licon', validPayload), '--date', CARD_DATE]]);
  // agent actor
  badSignCases.push(['kind=agent', ['--signer', 'agentr10', '--role', 'R10', '--signature', signWith('wangfang', validPayload), '--date', CARD_DATE]]);
  // 停用人类
  badSignCases.push(['active=false', ['--signer', 'inactivehuman', '--role', 'R10', '--signature', signWith('inactive', validPayload), '--date', CARD_DATE]]);
  // 无公钥
  badSignCases.push(['无 public_key', ['--signer', 'nokeyhuman', '--role', 'R10', '--signature', signWith('wangfang', validPayload), '--date', CARD_DATE]]);
  // 占位公钥
  badSignCases.push(['占位公钥', ['--signer', 'placeholderhuman', '--role', 'R10', '--signature', signWith('wangfang', validPayload), '--date', CARD_DATE]]);
  // 角色未登记
  badSignCases.push(['actor 未登记角色', ['--signer', 'r6human', '--role', 'R10', '--signature', signWith('r6human', validPayload), '--date', CARD_DATE]]);
  // 错误私钥
  badSignCases.push(['错误私钥签名', ['--signer', 'wangfang', '--role', 'R10', '--signature', signWith('licon', validPayload), '--date', CARD_DATE]]);
  // 无签名
  badSignCases.push(['缺签名', ['--signer', 'wangfang', '--role', 'R10', '--date', CARD_DATE]]);
  // 非法日期
  badSignCases.push(['非法日期', ['--signer', 'wangfang', '--role', 'R10', '--signature', signWith('wangfang', validPayload), '--date', '2026-02-30']]);
  for (const [label, extra] of badSignCases) {
    const res = F.runCli(root, ['review-card-sign', '--file', tc.rel, ...extra, '--json']);
    assert.notEqual(res.code, 0, `${label} 必须拒绝：${JSON.stringify(res.json)}`);
    assertZeroWrite(label);
  }
  // Agent 环境（strict 与 legacy 一致拒绝）
  r = F.runCli(root, ['review-card-sign', '--file', tc.rel, '--signer', 'wangfang', '--role', 'R10', '--date', CARD_DATE, '--signature', signWith('wangfang', validPayload), '--json'], { env: { ...process.env, DOUBAO_AGENT: '1' } });
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'APPROVAL-AGENT-FORBIDDEN');
  assertZeroWrite('Agent 环境 strict');
  const legacyRoot = F.initKitSandbox({ prefix: 'sdlc-r3-f2-legacy-' });
  const legacyDoc = F.writeDoc(legacyRoot, 'DELIVERY');
  r = F.runCli(legacyRoot, ['review-card-sign', '--file', legacyDoc.rel, '--signer', 'wangfang', '--role', 'R10', '--date', CARD_DATE, '--signature', 'AAAA', '--json'], { env: { ...process.env, OPENCODE_AGENT: '1' } });
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'APPROVAL-AGENT-FORBIDDEN', 'legacy 模式同样拒绝 Agent 环境');
  assert.equal(fs.existsSync(path.join(legacyRoot, '.sdlc/reviews', path.basename(legacyDoc.rel, '.md'), 'state.json')), false);

  // 目标哈希过期：修改 TC 后 payload/sign 必须失败且零写盘
  fs.appendFileSync(path.join(root, tc.rel), '\n<!-- 目标变化 -->\n');
  r = F.runCli(root, ['review-card-payload', '--file', tc.rel, '--signer', 'wangfang', '--role', 'R10', '--date', CARD_DATE, '--json']);
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'REVIEW-RESULT-STALE');
  fs.writeFileSync(path.join(root, tc.rel), beforeDocRaw);
  assertZeroWrite('目标过期恢复前');

  // 合法签名（使用签名文件输入）：成功后 TC status=reviewed，摘要同步，card_sha256 不变，next_action=completed
  const sigFile = path.join(root, 'tc-card.sig');
  fs.writeFileSync(sigFile, signWith('wangfang', validPayload));
  r = F.runCli(root, ['review-card-sign', '--file', tc.rel, '--signer', 'wangfang', '--role', 'R10', '--date', CARD_DATE, '--signature', sigFile, '--json']);
  assert.equal(r.code, 0, r.json?.message || JSON.stringify(r.json));
  const tcAfterSign = fs.readFileSync(path.join(root, tc.rel), 'utf8');
  assert.match(tcAfterSign, /^status:\s*reviewed$/m);
  assert.match(tcAfterSign, /\*\*状态\*\*：已评审锁定/);
  assert.equal(sha256File(tcCardAbs), tcCardShaBefore, 'review-card-sign 不得改变 card_sha256/卡文件');
  const tcStateSigned = readState(root, tcKey);
  assert.equal(tcStateSigned.card_sha256, tcCardShaBefore);
  assert.equal(tcStateSigned.human_signature.signer_id, 'wangfang');
  assert.equal(tcStateSigned.human_signature.payload_sha256, sha256Text(validPayload));
  rs = F.runCli(root, ['review-status', '--file', tc.rel, '--json']);
  assert.equal(rs.json.next_action, 'completed');
  assert.equal(rs.json.human_signature_valid, true);

  // 合法 TC 通过 G3 / lint / docpack 上游校验
  const g3Ok = LIB.stageCheck({ repoRoot: root, phase: 'G3' });
  assert.equal(g3Ok.findings.some(f => /阶段 G3 要求 TC/.test(String(f.message))), false, JSON.stringify(g3Ok.findings).slice(0, 1200));
  r = F.runCli(root, ['lint', '--path', tc.rel, '--json']);
  assert.equal(r.json.findings.some(f => f.rule_id === 'LINT-APPROVAL-STATE' && /reviewed/.test(String(f.message))), false, JSON.stringify(r.json?.findings));
  let taskRaw = F.renderDoc('TASK').raw;
  taskRaw = F.mutateTableCell(taskRaw, 'task-refs', 0, '引用的文档', tc.rel);
  taskRaw = F.mutateTableCell(taskRaw, 'task-refs', 0, '定位', tc.rel);
  taskRaw = F.mutateTableCell(taskRaw, 'task-refs', 0, '需读章节', '全文');
  taskRaw = F.mutateTableCell(taskRaw, 'task-refs', 0, '校验值', '—');
  const tcTaskRel = 'docs/tasks/auth-task-02-21-tc-signed.md';
  F.writeFileEnsured(path.join(root, tcTaskRel), F.setFrontmatterField(taskRaw, 'code', 'TASK-AUTH-02-21'));
  r = F.runCli(root, ['docpack', 'build', '--path', tcTaskRel, '--json']);
  assert.equal(r.code, 0, `引用已签名 reviewed TC 的 TASK docpack build 应通过：${JSON.stringify(r.json)}`);
  r = F.runCli(root, ['docpack', 'verify', '--path', tcTaskRel, '--json']);
  assert.equal(r.code, 0, JSON.stringify(r.json?.findings));

  // 复制其他文档 state 到 TC key → TC 校验/G3/docpack 均失败
  const tcReviewDir = path.dirname(stateAbs(root, tcKey));
  const savedTcState = fs.readFileSync(stateAbs(root, tcKey), 'utf8');
  const savedTcCard = fs.readFileSync(tcCardAbs, 'utf8');
  const prdKeyDir = path.join(root, '.sdlc/reviews', 'PRD-100');
  fs.writeFileSync(stateAbs(root, tcKey), fs.readFileSync(path.join(prdKeyDir, 'state.json'), 'utf8'));
  const chainRes = LIB.validateOrchestratedState({
    repoRoot: root, targetRel: tc.rel, targetType: 'TC', docCode: null,
    currentHash: JSON.parse(savedTcState).card_target_hash, allowedStatuses: ['awaiting_human_review'],
  });
  assert.equal(chainRes.ok, false, '复制其他文档 state 到 TC key 必须因 target 不一致失败');
  assert.equal(LIB.stageCheck({ repoRoot: root, phase: 'G3' }).findings.some(f => /阶段 G3 要求 TC/.test(String(f.message))), true);
  assert.equal(F.runCli(root, ['docpack', 'verify', '--path', tcTaskRel, '--json']).code, 1);
  assert.equal(F.runCli(root, ['lint', '--path', tc.rel, '--json']).json.findings.some(f => f.rule_id === 'LINT-APPROVAL-STATE' && /reviewed/.test(String(f.message))), true);

  // 替换卡文件（即使同步改 state.card_sha256）→ 人类签名/载荷校验失败
  fs.writeFileSync(stateAbs(root, tcKey), savedTcState);
  fs.writeFileSync(tcCardAbs, savedTcCard + '\n<!-- 替换卡 -->\n');
  const fakeCardState = JSON.parse(savedTcState);
  fakeCardState.card_sha256 = sha256File(tcCardAbs);
  fs.writeFileSync(stateAbs(root, tcKey), JSON.stringify(fakeCardState, null, 2));
  assert.equal(LIB.stageCheck({ repoRoot: root, phase: 'G3' }).findings.some(f => /阶段 G3 要求 TC/.test(String(f.message))), true);
  assert.equal(F.runCli(root, ['docpack', 'verify', '--path', tcTaskRel, '--json']).code, 1);
  // 恢复卡与 state；替换 result 文件内容（改 recorded_at）→ result_sha256 绑定失败
  fs.writeFileSync(tcCardAbs, savedTcCard);
  fs.writeFileSync(stateAbs(root, tcKey), savedTcState);
  const resultAbs = path.join(tcReviewDir, 'result-r1.json');
  const savedResult = fs.readFileSync(resultAbs, 'utf8');
  fs.writeFileSync(resultAbs, JSON.stringify({ ...JSON.parse(savedResult), recorded_at: '2099-01-01T00:00:00.000Z' }, null, 2));
  assert.equal(LIB.stageCheck({ repoRoot: root, phase: 'G3' }).findings.some(f => /阶段 G3 要求 TC/.test(String(f.message))), true);
  assert.equal(F.runCli(root, ['docpack', 'verify', '--path', tcTaskRel, '--json']).code, 1);
  fs.writeFileSync(resultAbs, savedResult);
  // 替换 prompt 文件 → 链校验失败
  const promptAbs = path.join(tcReviewDir, 'prompt-r1.md');
  const savedPrompt = fs.readFileSync(promptAbs, 'utf8');
  fs.appendFileSync(promptAbs, '\n<!-- 替换 prompt -->\n');
  assert.equal(F.runCli(root, ['docpack', 'verify', '--path', tcTaskRel, '--json']).code, 1);
  fs.writeFileSync(promptAbs, savedPrompt);
  assert.equal(F.runCli(root, ['docpack', 'verify', '--path', tcTaskRel, '--json']).code, 0);
  // 重放旧签名：重新生成卡会清除 human_signature；把旧签名塞回新卡链必须因 card_sha256/载荷不匹配失败
  const oldSig = JSON.parse(savedTcState).human_signature;
  const oldCardSha = sha256File(tcCardAbs);
  r = F.runCli(root, ['review-card', '--file', tc.rel, '--json']);
  assert.equal(r.code, 0, r.json?.message || JSON.stringify(r.json));
  let regenerated = readState(root, tcKey);
  assert.equal(regenerated.human_signature, undefined, '重新生成终审卡必须删除旧 human_signature');
  assert.equal(F.runCli(root, ['review-status', '--file', tc.rel, '--json']).json.next_action, 'sign_review_card');
  regenerated.human_signature = oldSig;
  fs.writeFileSync(stateAbs(root, tcKey), JSON.stringify(regenerated, null, 2));
  assert.equal(LIB.stageCheck({ repoRoot: root, phase: 'G3' }).findings.some(f => /阶段 G3 要求 TC/.test(String(f.message))), true, '旧签名重放到新卡必须失败');
  // 恢复为已签名状态前的 TC：重新走 review-card-sign 可恢复
  r = F.runCli(root, ['review-card-payload', '--file', tc.rel, '--signer', 'wangfang', '--role', 'R10', '--date', CARD_DATE, '--json']);
  assert.equal(r.code, 0, r.json?.message);
  const sig2 = signWith('wangfang', r.json.payload);
  r = F.runCli(root, ['review-card-sign', '--file', tc.rel, '--signer', 'wangfang', '--role', 'R10', '--date', CARD_DATE, '--signature', sig2, '--json']);
  assert.equal(r.code, 0, r.json?.message);

  // 手改 TC reviewed 无签名链（新 strict 仓库）：G3/lint/docpack 全拒绝
  const forgeRoot = strictRepo('sdlc-r3-f2-forge-');
  const forgeTc = F.writeDoc(forgeRoot, 'TC');
  fs.writeFileSync(path.join(forgeRoot, forgeTc.rel), F.setFrontmatterField(forgeTc.raw, 'status', 'reviewed'));
  assert.ok(LIB.stageCheck({ repoRoot: forgeRoot, phase: 'G3' }).findings.some(f => /阶段 G3 要求 TC/.test(String(f.message))), '手改 reviewed 必须被 G3 拒绝');
  const forgeLint = F.runCli(forgeRoot, ['lint', '--path', forgeTc.rel, '--json']);
  assert.ok(forgeLint.json.findings.some(f => f.rule_id === 'LINT-APPROVAL-STATE' && /手改状态为 reviewed|终审卡/.test(String(f.message))), JSON.stringify(forgeLint.json?.findings));
  let forgeTask = F.renderDoc('TASK').raw;
  forgeTask = F.mutateTableCell(forgeTask, 'task-refs', 0, '引用的文档', forgeTc.rel);
  forgeTask = F.mutateTableCell(forgeTask, 'task-refs', 0, '定位', forgeTc.rel);
  forgeTask = F.mutateTableCell(forgeTask, 'task-refs', 0, '需读章节', '全文');
  forgeTask = F.mutateTableCell(forgeTask, 'task-refs', 0, '校验值', '—');
  const forgeTaskRel = 'docs/tasks/auth-task-02-22-forged-tc.md';
  F.writeFileEnsured(path.join(forgeRoot, forgeTaskRel), F.setFrontmatterField(forgeTask, 'code', 'TASK-AUTH-02-22'));
  F.runCli(forgeRoot, ['docpack', 'build', '--path', forgeTaskRel, '--allow-draft-upstream', '--json']);
  const forgeDp = F.runCli(forgeRoot, ['docpack', 'verify', '--path', forgeTaskRel, '--json']);
  assert.equal(forgeDp.code, 1, '手改 reviewed TC 无签名链必须被 docpack 上游校验拒绝');
  assert.ok((forgeDp.json?.findings || []).some(f => f.rule_id === 'TASK-UPSTREAM-NOT-EFFECTIVE' && /终审卡|reviewed/.test(String(f.message))), JSON.stringify(forgeDp.json?.findings));

  // DELIVERY：签名后才可 G5；替换/复制其他文档 state 失败
  const delivery = F.writeDoc(forgeRoot, 'DELIVERY');
  const dFlow = acceptReview(forgeRoot, { docRel: delivery.rel, role: 'R6', actor: 'r6human', skill: 'sdlc-implement', output: 'delivery' });
  const dCardRes = signCardFlow(forgeRoot, delivery.rel);
  assert.equal(dCardRes.sign.status_changed, false, 'DELIVERY 签名不改 status');
  const dCardText = fs.readFileSync(path.join(forgeRoot, dCardRes.card.cardPath), 'utf8');
  assert.doesNotMatch(dCardText, /同意签发|拒绝签发/, 'DELIVERY 非签发型终审卡不得出现“同意签发/拒绝签发”');
  assert.match(dCardText, /人类 MR 评审与合并/);
  assert.match(dCardText, /不走 approve/);
  assert.ok(dCardText.split(/\r?\n/).length <= 120, 'DELIVERY 终审卡仍不得超过 120 行');
  assert.equal(F.runCli(forgeRoot, ['review-status', '--file', delivery.rel, '--json']).json.next_action, 'human_mr_review_and_merge');
  assert.equal(LIB.stageCheck({ repoRoot: forgeRoot, phase: 'G5', task: 'TASK-AUTH-02-01' }).findings.some(f => /G5 的 DELIVERY/.test(String(f.message))), false);
  const dKey = path.basename(delivery.rel, '.md');
  const dStateRaw = fs.readFileSync(stateAbs(forgeRoot, dKey), 'utf8');
  // 复制 TC 已签名 state 到 DELIVERY key → target 不匹配失败
  fs.writeFileSync(stateAbs(forgeRoot, dKey), fs.readFileSync(stateAbs(root, tcKey), 'utf8'));
  assert.equal(LIB.validateOrchestratedState({
    repoRoot: forgeRoot, targetRel: delivery.rel, targetType: 'DELIVERY', docCode: null,
    currentHash: JSON.parse(dStateRaw).card_target_hash, allowedStatuses: ['awaiting_human_review'],
    requireCard: true, requireHumanCardSignature: true, docAuthor: '李聪',
  }).ok, false);
  assert.ok(LIB.stageCheck({ repoRoot: forgeRoot, phase: 'G5', task: 'TASK-AUTH-02-01' }).findings.some(f => /G5 的 DELIVERY/.test(String(f.message))));
  fs.writeFileSync(stateAbs(forgeRoot, dKey), dStateRaw);

  // BUG 经签名后锁定 reviewed，next_action=mr_review_and_merge
  const bug = F.writeDoc(root, 'BUG');
  const bugFlow = acceptReview(root, { docRel: bug.rel, role: 'R7', actor: 'r7human', skill: 'sdlc-test-execution', output: 'bug' });
  const bugKey = path.basename(bug.rel, '.md');
  assert.match(fs.readFileSync(path.join(root, bug.rel), 'utf8'), /^status:\s*draft$/m);
  const bugSigned = signCardFlow(root, bug.rel);
  assert.equal(bugSigned.sign.document_status, 'reviewed');
  assert.match(fs.readFileSync(path.join(root, bug.rel), 'utf8'), /^status:\s*reviewed$/m);
  const bugCardText = fs.readFileSync(path.join(root, bugSigned.card.cardPath), 'utf8');
  assert.doesNotMatch(bugCardText, /同意签发|拒绝签发/, 'BUG 非签发型终审卡不得出现“同意签发/拒绝签发”');
  assert.match(bugCardText, /锁定为 reviewed/);
  assert.match(bugCardText, /不走 approve/);
  assert.equal(F.runCli(root, ['review-status', '--file', bug.rel, '--json']).json.next_action, 'mr_review_and_merge');
  // submitInternal 新提交必须清除旧 human_signature 与旧卡元数据（修复旧签名被新链复用）
  r = F.runCli(root, ['review-submit', '--file', bug.rel, '--report', bugFlow.reportPath, '--role', 'R10', '--actor', 'wangfang', '--json']);
  assert.equal(r.code, 0, r.json?.message || JSON.stringify(r.json));
  const bugAfterResubmit = readState(root, bugKey);
  assert.equal(bugAfterResubmit.human_signature, undefined, '新提交必须清除旧 human_signature');
  assert.equal(bugAfterResubmit.card_path, undefined, '新提交必须清除旧卡元数据 card_path');
  assert.equal(bugAfterResubmit.card_sha256, undefined, '新提交必须清除旧卡元数据 card_sha256');

  // CR 非签发型真实流程：签名不改 status，签后 next_action=cr_closure（不引导 approve）
  const cr = F.writeDoc(root, 'CR');
  const crFlow = acceptReview(root, { docRel: cr.rel, role: 'R1', actor: 'licon', skill: 'sdlc-change-request', output: 'cr' });
  const crKey = crFlow.submit.state?.target_code || cr.code;
  const crSigned = signCardFlow(root, cr.rel);
  assert.equal(crSigned.sign.status_changed, false, 'CR 签名不改 status');
  const crCardText = fs.readFileSync(path.join(root, crSigned.card.cardPath), 'utf8');
  assert.doesNotMatch(crCardText, /同意签发|拒绝签发/, 'CR 非签发型终审卡不得出现“同意签发/拒绝签发”');
  assert.match(crCardText, /CR 结论状态机/);
  assert.match(crCardText, /不走 approve/);
  assert.equal(F.runCli(root, ['review-status', '--file', cr.rel, '--json']).json.next_action, 'cr_closure');
  // review-prepare 新一轮必须清除旧 human_signature/card 元数据：修改 DELIVERY 内容触发自检→新轮准备
  const dAbs = path.join(forgeRoot, delivery.rel);
  const dRawRevised = F.appendToSectionBody(fs.readFileSync(dAbs, 'utf8'), '1. 改动摘要', '补充说明：用于验证新一轮评审准备清理旧人类签名与旧终审卡元数据。');
  fs.writeFileSync(dAbs, dRawRevised);
  r = F.runCli(forgeRoot, ['review-self', '--file', delivery.rel, '--role', 'R6', '--actor', 'r6human', '--json']);
  assert.equal(r.code, 0, r.json?.message || JSON.stringify(r.json?.findings || r.json));
  r = F.runCli(forgeRoot, ['review-prepare', '--file', delivery.rel, '--skill', 'sdlc-implement', '--role', 'R6', '--actor', 'r6human', '--run', dFlow.lease, '--json']);
  assert.equal(r.code, 3, r.json?.message || JSON.stringify(r.json));
  const dAfterPrepare = readState(forgeRoot, 'auth-delivery');
  assert.equal(dAfterPrepare.human_signature, undefined, 'review-prepare 新轮次必须清除旧 human_signature');
  assert.equal(dAfterPrepare.card_path, undefined, 'review-prepare 新轮次必须清除旧卡元数据 card_path');
  assert.equal(dAfterPrepare.card_sha256, undefined, 'review-prepare 新轮次必须清除旧卡元数据 card_sha256');
  assert.equal(crKey, 'CR-20261223-001');
  // 复制 TC 已签名 state 到 BUG key → target 不匹配失败；BUG lint 也报 LINT-APPROVAL-STATE
  const bugStateRaw = fs.readFileSync(stateAbs(root, bugKey), 'utf8');
  fs.writeFileSync(stateAbs(root, bugKey), fs.readFileSync(stateAbs(root, tcKey), 'utf8'));
  assert.equal(LIB.validateOrchestratedState({
    repoRoot: root, targetRel: bug.rel, targetType: 'BUG', docCode: null,
    currentHash: JSON.parse(bugStateRaw).card_target_hash, allowedStatuses: ['awaiting_human_review'],
    requireCard: true, requireHumanCardSignature: true, docAuthor: '李聪',
  }).ok, false);
  const bugForgedLint = F.runCli(root, ['lint', '--path', bug.rel, '--json']);
  assert.ok(bugForgedLint.json.findings.some(f => f.rule_id === 'LINT-APPROVAL-STATE' && /reviewed/.test(String(f.message))), JSON.stringify(bugForgedLint.json?.findings));
  fs.writeFileSync(stateAbs(root, bugKey), bugStateRaw);
});

test('R3-F4-SCOPE-BASE-STATUS: --base 解析 A/R/C/M/D 状态码：新增已提交合法工具产物不误报；已跟踪修改/删除与 rename 源仍拦截', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-r3-f4-' });
  const taskRel = 'docs/tasks/auth-task-06-01-base-status.md';
  F.writeFileEnsured(path.join(root, taskRel), [
    '---', 'code: TASK-AUTH-06-01', 'status: effective', 'template_version: v2.1', 'author: 李聪', 'title: base 状态码测试',
    '所属特性: 紧急例外补偿评审（无关联特性）', '所属模块: 紧急例外补偿评审（无关联模块）',
    'write_scope:', '  - "src/allowed/**"', 'doc_scope:', '  - "docs/tasks/**"',
    'allowed_commands:', '  - npm test', 'denied_actions:', '  - production-deploy',
    'environment: local-dev-container', 'blocked_by: []',
    '---', '', '# base 状态码测试', '', '## 5. 实现约束（A 编写）', '',
    '<!-- table:write-scope -->', '', '| 允许写入路径（glob） | 说明 |', '| --- | --- |', '| src/allowed/** | 测试写域 |', '',
  ].join('\n'));
  F.writeFileEnsured(path.join(root, 'src/allowed/keep.ts'), 'export const keep = 1;\n');
  const git = (args) => {
    const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr || r.stdout}`);
    return (r.stdout || '').trim();
  };
  git(['init', '-q']); git(['config', 'user.email', 't@local']); git(['config', 'user.name', 't']);
  git(['add', '-A']); git(['commit', '-q', '-m', 'base']);
  const baseSha = git(['rev-parse', 'HEAD']);
  // 提交新增合法工具产物（A 状态）
  F.writeFileEnsured(path.join(root, '.sdlc/evidence/x.xml'), '<testsuite name="s"><testcase name="t"/></testsuite>\n');
  F.writeFileEnsured(path.join(root, '.sdlc/handoffs/HO-R3-1.json'), '{"handoff_id":"HO-R3-1"}\n');
  F.writeFileEnsured(path.join(root, '.sdlc/reviews/k/state.json'), '{"status":"self_reviewed"}\n');
  git(['add', '.sdlc/evidence/x.xml', '.sdlc/handoffs/HO-R3-1.json', '.sdlc/reviews/k/state.json']);
  git(['commit', '-q', '-m', 'new artifacts']);
  const issueFor = (opts) => LIB.runScopeGateRules(LIB.buildRepoContext({ repoRoot: root }), { taskCode: 'TASK-AUTH-06-01', ...opts })
    .filter(f => f.rule_id === 'EXEC-SCOPE-GATE');
  let findings = issueFor({ base: baseSha });
  assert.deepEqual(findings, [], `--base 下新增已提交合法工具产物（A 状态）不应误报：${JSON.stringify(findings)}`);
  // 已跟踪工具产物被修改（M 状态）必须拦截
  fs.appendFileSync(path.join(root, '.sdlc/evidence/x.xml'), '<!-- modified -->\n');
  findings = issueFor({ base: baseSha });
  assert.ok(findings.some(f => f.message.includes('.sdlc/evidence/x.xml') && /受保护工具产物|一致性校验/.test(f.message)), JSON.stringify(findings));
  // 提交后修改相对 base 为 M（不是 A）：仍拦截
  git(['add', '.sdlc/evidence/x.xml']); git(['commit', '-q', '-m', 'modify evidence']);
  const modSha = git(['rev-parse', 'HEAD']);
  fs.appendFileSync(path.join(root, '.sdlc/evidence/x.xml'), '<!-- modified again -->\n');
  findings = issueFor({ base: modSha });
  assert.ok(findings.some(f => f.message.includes('.sdlc/evidence/x.xml')), `已跟踪修改（M）必须拦截：${JSON.stringify(findings)}`);
  git(['checkout', '--', '.sdlc/evidence/x.xml']);
  // 删除已跟踪工具产物（D 状态）必须拦截
  fs.rmSync(path.join(root, '.sdlc/handoffs/HO-R3-1.json'));
  findings = issueFor({ base: modSha });
  assert.ok(findings.some(f => f.message.includes('.sdlc/handoffs/HO-R3-1.json')), `已跟踪删除（D）必须拦截：${JSON.stringify(findings)}`);
  git(['checkout', '--', '.sdlc/handoffs/HO-R3-1.json']);
  // rename：tracked evidence 改名（R 状态）旧路径 newFile=false 仍拦截；新路径 newFile=true 豁免但源路径已报
  git(['mv', '.sdlc/evidence/x.xml', '.sdlc/evidence/y.xml']);
  git(['commit', '-q', '-m', 'rename evidence']);
  findings = issueFor({ base: modSha });
  assert.ok(findings.some(f => f.message.includes('.sdlc/evidence/x.xml')), `rename 源路径（R）必须拦截：${JSON.stringify(findings)}`);
  assert.equal(findings.some(f => f.message.includes('.sdlc/evidence/y.xml')), false, `rename 新路径（A/R 新侧）不应被误报：${JSON.stringify(findings)}`);
  // 受保护路径 rename 源路径仍拦截
  F.writeFileEnsured(path.join(root, 'contracts/protected.md'), 'baseline\n');
  git(['add', 'contracts/protected.md']); git(['commit', '-q', '-m', 'add protected']);
  const protSha = git(['rev-parse', 'HEAD']);
  git(['mv', 'contracts/protected.md', 'src/allowed/stolen.md']);
  git(['commit', '-q', '-m', 'rename protected']);
  findings = issueFor({ base: protSha });
  assert.ok(findings.some(f => f.message.includes('contracts/protected.md')), `受保护 rename 源路径必须拦截：${JSON.stringify(findings)}`);
});

test('R3-F5-CONSTITUTION: 实质句子含 TODO/FIXME/替换为/请填写/TBD 不误杀；模板指令/整值占位/非法 project 仍拒绝', () => {
  const root = strictRepo('sdlc-r3-f5-');
  const abs = path.join(root, '.sdlc/constitution.yaml');
  const write = (project, principles) => fs.writeFileSync(abs, [
    `project: ${project}`, 'principles:', ...principles.map(p => `  - ${p}`), '',
  ].join('\n'));
  const validPrinciples = [
    '代码评审不得遗留 TODO/FIXME 标记',
    '旧版接口替换为新版前必须完成兼容性验证',
    '申请表关键字段必须由申请人请填写完整',
    '所有 TBD 事项必须在发布前清零',
  ];
  for (const p of validPrinciples) {
    write('支付核心重构项目', [p]);
    const res = LIB.validateConstitution(root);
    assert.equal(res.ok, true, `实质句子被误杀：${p} -> ${res.message}`);
  }
  write('旧版接口替换为统一网关改造项目', ['数据安全：敏感字段必须加密存储。']);
  assert.equal(LIB.validateConstitution(root).ok, true, '合法 project 含“替换为”字词不应误杀');
  write('TODO 清理专项项目', ['所有交付物必须可核对、可追溯。']);
  assert.equal(LIB.validateConstitution(root).ok, true, '合法 project 含 TODO 字词不应误杀');
  const badProjects = ['', '<项目名>', '替换为项目名', 'TODO', 'TBD', '按本项目实际要求填写', '___'];
  for (const p of badProjects) {
    if (p === '') fs.writeFileSync(abs, 'project: ""\nprinciples:\n  - 数据安全：敏感字段必须加密存储。\n');
    else write(p, ['数据安全：敏感字段必须加密存储。']);
    assert.equal(LIB.validateConstitution(root).ok, false, `非法 project 未被拒：${JSON.stringify(p)}`);
  }
  const badPrinciples = ['TODO', 'TBD', 'FIXME', '<项目名>', '__', '请填写', '替换为项目名', '按本项目实际要求填写（例：等保）', '占位'];
  for (const p of badPrinciples) {
    write('真实项目', [p]);
    assert.equal(LIB.validateConstitution(root).ok, false, `非法原则未被拒：${JSON.stringify(p)}`);
  }
  // 空/仅注释/空数组拒绝
  for (const raw of ['# only comment\n', 'project: 真实项目\nprinciples: []\n', 'project: 真实项目\nprinciples:\n  - ""\n']) {
    fs.writeFileSync(abs, raw);
    assert.equal(LIB.validateConstitution(root).ok, false, `非法宪法未被拒：${JSON.stringify(raw)}`);
  }
  // 模板原样仍拒绝
  fs.writeFileSync(abs, fs.readFileSync(path.join(F.KIT_ROOT, 'docs/00-governance/governance-seeds/constitution.yaml.template'), 'utf8'));
  assert.equal(LIB.validateConstitution(root).ok, false);
});

test('R3-F6-TC-ID-REF: TC 编号引用路径回退须校验目标 TC 文档 raw 严格包含该编号；真实编号通过、伪造/边界编号拒绝', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-r3-f6-' });
  const tcRel = 'docs/testing/auth/auth-test-cases.md';
  const tc = F.renderDoc('TC');
  assert.match(tc.raw, /TC-AUTH-01-001/, 'TC 模板应含真实用例编号 TC-AUTH-01-001');
  F.writeFileEnsured(path.join(root, tcRel), F.setFrontmatterField(tc.raw, 'status', 'reviewed'));
  const makeTask = (ref) => {
    let raw = F.renderDoc('TASK').raw;
    raw = F.mutateTableCell(raw, 'task-refs', 0, '引用的文档', ref);
    raw = F.mutateTableCell(raw, 'task-refs', 0, '定位', tcRel);
    raw = F.mutateTableCell(raw, 'task-refs', 0, '需读章节', '全文');
    raw = F.mutateTableCell(raw, 'task-refs', 0, '校验值', '—');
    return raw;
  };
  const taskRel = 'docs/tasks/auth-task-02-31-tc-id.md';
  // 真实编号 TC-AUTH-01-001：路径回退校验通过，TASK 上游 effective 检查通过
  F.writeFileEnsured(path.join(root, taskRel), F.setFrontmatterField(makeTask('TC-AUTH-01-001'), 'code', 'TASK-AUTH-02-31'));
  let r = F.runCli(root, ['docpack', 'build', '--path', taskRel, '--json']);
  assert.equal(r.code, 0, JSON.stringify(r.json));
  r = F.runCli(root, ['docpack', 'verify', '--path', taskRel, '--json']);
  assert.equal(r.code, 0, JSON.stringify(r.json?.findings));
  // 伪造编号 TC-AUTH-01-999（定位路径真实指向 TC 文档，但 raw 不含该编号）：必须不解析 / TASK-UPSTREAM-NOT-EFFECTIVE
  F.writeFileEnsured(path.join(root, taskRel), F.setFrontmatterField(makeTask('TC-AUTH-01-999'), 'code', 'TASK-AUTH-02-31'));
  r = F.runCli(root, ['docpack', 'build', '--path', taskRel, '--json']);
  assert.equal(r.code, 1, `伪造 TC 编号 build 应失败：${JSON.stringify(r.json)}`);
  assert.equal(r.json.findings.some(f => /TC-AUTH-01-999/.test(String(f.message)) && /不存在/.test(String(f.message))), true, JSON.stringify(r.json?.findings));
  r = F.runCli(root, ['docpack', 'verify', '--path', taskRel, '--json']);
  assert.equal(r.code, 1);
  assert.equal(r.json.findings.some(f => f.rule_id === 'TASK-UPSTREAM-NOT-EFFECTIVE'), true, JSON.stringify(r.json?.findings));
  // 编号边界：TC 文档仅含 TC-AUTH-01-0010 时引用 TC-AUTH-01-001 不得命中
  const boundaryTc = tc.raw.replace(/TC-AUTH-01-001(?!0)/g, 'TC-AUTH-01-0010');
  F.writeFileEnsured(path.join(root, tcRel), F.setFrontmatterField(boundaryTc, 'status', 'reviewed'));
  F.writeFileEnsured(path.join(root, taskRel), F.setFrontmatterField(makeTask('TC-AUTH-01-001'), 'code', 'TASK-AUTH-02-31'));
  r = F.runCli(root, ['docpack', 'verify', '--path', taskRel, '--json']);
  assert.equal(r.code, 1, '编号必须严格词边界匹配，TC-AUTH-01-001 不得匹配 TC-AUTH-01-0010');
  assert.equal(r.json.findings.some(f => f.rule_id === 'TASK-UPSTREAM-NOT-EFFECTIVE'), true);
  // 路径/文件名引用不强制 raw 含编号：回退路径引用 reviewed TC 仍通过
  F.writeFileEnsured(path.join(root, tcRel), F.setFrontmatterField(tc.raw, 'status', 'reviewed'));
  F.writeFileEnsured(path.join(root, taskRel), F.setFrontmatterField(makeTask('auth-test-cases.md'), 'code', 'TASK-AUTH-02-31'));
  r = F.runCli(root, ['docpack', 'build', '--path', taskRel, '--json']);
  assert.equal(r.code, 0, JSON.stringify(r.json));
  r = F.runCli(root, ['docpack', 'verify', '--path', taskRel, '--json']);
  assert.equal(r.code, 0, JSON.stringify(r.json?.findings));
});

test('R3-F8-JUNIT-XML-QUOTE: checkWellFormedXml/parseJUnitXml 引号感知，属性值内 >/< 合法；未闭合/错配/非法根/坏属性仍拒绝', () => {
  const base = F.getUnitBase();
  const dir = F.trackDir(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-r3-junit-')));
  const sha = 'abcdef1234567890abcdef1234567890abcdef12';
  const writeXml = (name, content) => { const p = path.join(dir, name); fs.writeFileSync(p, content, 'utf8'); return p; };
  const lint = (args) => F.runCli(base.root, ['lint', '--path', base.rels.PRD, ...args, '--json']);
  const quoted = `<testsuites><testsuite name="S" commit="${sha}" ci="true"><testcase classname="calc" name="x > 0"/><testcase classname="calc" name="y &lt; 5"/><testcase classname="calc" name="z > 0"><system-out>1 &lt; 2</system-out></testcase></testsuite></testsuites>`;
  let r = lint(['--junit', writeXml('quoted.xml', quoted), '--require-provenance', '--require-ci', '--commit', sha]);
  assert.equal(r.code, 0, `属性值含合法 '>' 的 XML 不应误拒：${JSON.stringify(r.json?.findings)}`);
  const cases = LIB.parseJUnitXml(quoted);
  assert.equal(cases.length, 3);
  assert.equal(cases[0].name, 'x > 0');
  assert.equal(cases[1].name, 'y < 5');
  assert.equal(cases[2].name, 'z > 0');
  assert.equal(cases.every(c => c.passed), true);
  // 引号内 raw '<' 也按引号感知允许（不截断标签）
  r = lint(['--junit', writeXml('quoted-lt.xml', `<testsuites><testsuite name="S"><testcase name="a < b"/></testsuite></testsuites>`)]);
  assert.equal(r.code, 0, JSON.stringify(r.json?.findings));
  // 负例：未闭合/错配/非法根/坏属性/空
  const bads = [
    ['未闭合', `<testsuites><testsuite name="S"><testcase name="t"/></testsuite>`],
    ['错配', `<testsuites><testsuite name="S"><testcase name="t"></testsuite></testsuites>`],
    ['非法根', `<notsuite><testcase name="t"/></notsuite>`],
    ['属性缺少引号', `<testsuites><testsuite name=S><testcase name="t"/></testsuite></testsuites>`],
    ['空', ''],
  ];
  for (const [label, xml] of bads) {
    r = lint(['--junit', writeXml(`bad-${label}.xml`, xml)]);
    assert.equal(r.code, 1, `${label} XML 必须失败`);
    assert.ok((r.json?.findings || []).some(f => f.rule_id === 'TRACE-COVERAGE-JUNIT'), `${label}: ${JSON.stringify(r.json?.findings)}`);
  }
});

/**
 * 第四轮整改回归测试（Agent F4）：
 *  - R4-F1 大小写不敏感路径匹配（受保护/写域/工具产物/网关账本）
 *  - R4-F2 docpack TC 编号引用防伪造非 TC 文档 code=TC + 大小写/边界
 *  - R4-F3 exec --base 选项注入 fail-closed
 *  - R4-F4 非 git 且 --files/--base 仍 fail-closed
 *  - R4-F5 exception-payload Agent 环境（strict/legacy + config）
 *  - R4-F6 SDLC-EXCEPTION-v2 载荷键 target（非 file）且验签闭环
 *  - R4-F7 JUnit provenance 引号感知（属性值含合法 >/<）
 *  - R4-F8 JUnit 命名空间前缀 failure/error/skipped 仍拒
 *  - R4-F9 DELIVERY/CR 终审卡生成代数使旧签名失效
 *  - R4-F10 normalizeReadability 整数分数与低分 passed=true 拒
 */
test('R4-F1-CASE-INSENSITIVE-PATH: 受保护/写域/工具产物路径匹配大小写无关；.sdlc/Actors.yaml 写入/声明/--files 均拦截，合法小写路径不误伤', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-r4-f1-' });
  const taskA = 'docs/tasks/auth-task-06-11-case.md';
  const taskB = 'docs/tasks/auth-task-06-12-case-declare.md';
  const makeScopeTask = (code, glob) => [
    '---', `code: ${code}`, 'status: effective', 'template_version: v2.1', 'author: 李聪', 'title: 大小写路径匹配测试',
    '所属特性: 紧急例外补偿评审（无关联特性）', '所属模块: 紧急例外补偿评审（无关联模块）',
    'write_scope:', `  - "${glob}"`, 'doc_scope:', '  - "docs/tasks/**"',
    'allowed_commands:', '  - npm test', 'denied_actions:', '  - production-deploy',
    'environment: local-dev-container', 'blocked_by: []',
    '---', '', '# 大小写路径匹配测试', '', '## 5. 实现约束（A 编写）', '',
    '<!-- table:write-scope -->', '', '| 允许写入路径（glob） | 说明 |', '| --- | --- |', `| ${glob} | 测试写域 |`, '',
  ].join('\n');
  F.writeFileEnsured(path.join(root, taskA), makeScopeTask('TASK-AUTH-06-11', 'src/**'));
  F.writeFileEnsured(path.join(root, taskB), makeScopeTask('TASK-AUTH-06-12', '.sdlc/Actors.yaml'));
  const git = (args) => {
    const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr || r.stdout}`);
    return (r.stdout || '').trim();
  };
  git(['init', '-q']); git(['config', 'user.email', 't@local']); git(['config', 'user.name', 't']);
  git(['add', '-A']); git(['commit', '-q', '-m', 'base']);

  // 纯函数：大小写变体均识别为受保护
  for (const p of ['.sdlc/Actors.yaml', '.sdlc/ACTORS.yaml', '.sdlc/Config.yaml', '.Sdlc/Owners.yaml', 'AGENTS.MD', 'agents.md']) {
    assert.equal(LIB.isProtectedGovernancePath(p), true, `应识别受保护路径大小写变体：${p}`);
  }
  assert.equal(LIB.isProtectedGovernancePath('src/allowed/keep.ts'), false);

  const ctx = LIB.buildRepoContext({ repoRoot: root });
  const scopeFindings = (opts) => LIB.runScopeGateRules(ctx, { taskCode: 'TASK-AUTH-06-11', ...opts })
    .filter(f => f.rule_id === 'EXEC-SCOPE-GATE');

  // 合法小写路径与合法 write_scope 不误伤
  F.writeFileEnsured(path.join(root, 'src/allowed/keep.ts'), 'export const keep = 1;\n');
  let found = scopeFindings({ changedFiles: ['src/allowed/keep.ts'] });
  assert.deepEqual(found, [], `合法写域路径不应误报：${JSON.stringify(found)}`);
  fs.rmSync(path.join(root, 'src/allowed/keep.ts'), { force: true });

  // 默认 git status 写入 .sdlc/Actors.yaml（未在 --files 中）必须拦截
  F.writeFileEnsured(path.join(root, '.sdlc/Actors.yaml'), 'actors: []\n');
  found = scopeFindings({});
  assert.ok(found.some(f => /Actors\.yaml/i.test(f.message) && /禁改区|受保护|一致性/.test(f.message)), `默认 git status 未拦截 .sdlc/Actors.yaml：${JSON.stringify(found)}`);
  fs.rmSync(path.join(root, '.sdlc/Actors.yaml'), { force: true });

  // --files 大小写变体大写路径必须拦截
  found = scopeFindings({ changedFiles: ['.sdlc/ACTORS.yaml'] });
  assert.ok(found.some(f => f.message.includes('.sdlc/ACTORS.yaml') && /禁改区/.test(f.message)), `--files 大小写变体未拦截：${JSON.stringify(found)}`);

  // write_scope 声明大小写变体（.sdlc/Actors.yaml）在声明层即拒绝
  const declFindings = LIB.runScopeGateRules(ctx, { taskCode: 'TASK-AUTH-06-12', changedFiles: ['src/ok.ts'] })
    .filter(f => f.rule_id === 'EXEC-SCOPE-GATE' && /覆盖受保护/.test(f.message));
  assert.ok(declFindings.some(f => f.message.includes('.sdlc/Actors.yaml')), `write_scope 大小写变体声明未拒绝：${JSON.stringify(declFindings)}`);
});

test('R4-F2-TC-SPOOF: 非 TC 文档伪造 code=TC 不能绕过 TC 锁定；大小写/伪造编号/边界拒绝；真实 reviewed+签名链 TC 通过', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-r4-f2-' });
  const tcRel = 'docs/testing/auth/auth-test-cases.md';
  const tc = F.renderDoc('TC');
  F.writeFileEnsured(path.join(root, tcRel), tc.raw); // draft
  const makeTask = (ref, status = 'effective') => {
    let raw = F.renderDoc('TASK').raw;
    raw = F.mutateTableCell(raw, 'task-refs', 0, '引用的文档', ref);
    raw = F.mutateTableCell(raw, 'task-refs', 0, '定位', tcRel);
    raw = F.mutateTableCell(raw, 'task-refs', 0, '需读章节', '全文');
    raw = F.mutateTableCell(raw, 'task-refs', 0, '校验值', '—');
    raw = F.setFrontmatterField(raw, 'code', 'TASK-AUTH-02-31');
    raw = F.setFrontmatterField(raw, 'status', status);
    return raw;
  };
  const taskRel = 'docs/tasks/auth-task-02-31-tc-spoof.md';
  F.writeFileEnsured(path.join(root, taskRel), makeTask('TC-AUTH-01-001'));
  // 伪造非 TC 文档（docs/tasks 下 type=TASK）带 code=TC-AUTH-01-001 + status=effective
  const spoofRel = 'docs/tasks/auth-task-99-01-spoof-tc.md';
  F.writeFileEnsured(path.join(root, spoofRel), [
    '---', 'code: TC-AUTH-01-001', 'status: effective', 'template_version: v2.1', 'author: 李聪',
    'title: 伪造 TC 编号的非 TC 文档', '---', '', '# 伪造 TC 编号的非 TC 文档', '', '伪造文档不得作为上游 TC 使用。', '',
  ].join('\n'));
  let r = F.runCli(root, ['docpack', 'verify', '--path', taskRel, '--json']);
  assert.equal(r.code, 1, `伪造 non-TC code=TC 文档不得让 draft TC 通过 docpack verify：${JSON.stringify(r.json)}`);
  assert.ok((r.json?.findings || []).some(f => f.rule_id === 'TASK-UPSTREAM-NOT-EFFECTIVE' && /TC|draft|未锁定/.test(String(f.message))), JSON.stringify(r.json?.findings));
  r = F.runCli(root, ['docpack', 'build', '--path', taskRel, '--json']);
  assert.equal(r.code, 1, `伪造 non-TC code=TC 文档不得让 docpack build 通过：${JSON.stringify(r.json)}`);
  assert.ok((r.json?.findings || []).some(f => /TASK-UPSTREAM|TASK-SLICE-SET-MATCH/.test(f.rule_id) && /TC-AUTH-01-001|draft|reviewed|未锁定|未生效|不存在/.test(String(f.message))), JSON.stringify(r.json?.findings));
  r = F.runCli(root, ['lint', '--path', taskRel, '--json']);
  assert.equal(r.code, 1);
  assert.ok((r.json?.findings || []).some(f => f.rule_id === 'TASK-UPSTREAM-NOT-EFFECTIVE'), `lint/runUpstreamEffectiveRule 未拦截伪造 TC：${JSON.stringify(r.json?.findings)}`);

  // 真实 TC 正文仅含 TC-AUTH-01-999：引用 TC-AUTH-01-001 与小写 tc-auth-01-001 均拒（不存在）
  const tc999 = tc.raw.replace(/TC-AUTH-01-001(?!0)/g, 'TC-AUTH-01-999');
  F.writeFileEnsured(path.join(root, tcRel), F.setFrontmatterField(tc999, 'status', 'reviewed'));
  for (const ref of ['TC-AUTH-01-001', 'tc-auth-01-001']) {
    F.writeFileEnsured(path.join(root, taskRel), makeTask(ref));
    r = F.runCli(root, ['docpack', 'verify', '--path', taskRel, '--json']);
    assert.equal(r.code, 1, `引用 ${ref} 但 TC raw 仅含 999 必须失败`);
    assert.ok((r.json?.findings || []).some(f => f.rule_id === 'TASK-UPSTREAM-NOT-EFFECTIVE' && /不存在/.test(String(f.message))), `${ref}: ${JSON.stringify(r.json?.findings)}`);
  }
  // 编号边界：TC 仅含 TC-AUTH-01-0010 时引用 TC-AUTH-01-001 不得命中
  const tc0010 = tc.raw.replace(/TC-AUTH-01-001(?!0)/g, 'TC-AUTH-01-0010');
  F.writeFileEnsured(path.join(root, tcRel), F.setFrontmatterField(tc0010, 'status', 'reviewed'));
  F.writeFileEnsured(path.join(root, taskRel), makeTask('TC-AUTH-01-001'));
  r = F.runCli(root, ['docpack', 'verify', '--path', taskRel, '--json']);
  assert.equal(r.code, 1, '编号必须严格词边界匹配，TC-AUTH-01-001 不得匹配 TC-AUTH-01-0010');
  assert.ok((r.json?.findings || []).some(f => f.rule_id === 'TASK-UPSTREAM-NOT-EFFECTIVE'), JSON.stringify(r.json?.findings));

  // 真实 TC 正文含编号：大写/小写引用均可解析（legacy 无签名链路径，reviewed 状态有效）
  F.writeFileEnsured(path.join(root, tcRel), F.setFrontmatterField(tc.raw, 'status', 'reviewed'));
  for (const ref of ['TC-AUTH-01-001', 'tc-auth-01-001']) {
    F.writeFileEnsured(path.join(root, taskRel), makeTask(ref));
    r = F.runCli(root, ['docpack', 'build', '--path', taskRel, '--json']);
    assert.equal(r.code, 0, `真实 TC 编号 ${ref} 应解析通过：${JSON.stringify(r.json)}`);
    r = F.runCli(root, ['docpack', 'verify', '--path', taskRel, '--json']);
    assert.equal(r.code, 0, `真实 TC 编号 ${ref} verify 应通过：${JSON.stringify(r.json?.findings)}`);
  }

  // 严格项目：真实 reviewed + 人类签名终审卡评审链的 TC 通过 docpack build/verify
  const strictRoot = strictRepo('sdlc-r4-f2-signed-');
  const strictTc = F.writeDoc(strictRoot, 'TC');
  acceptReview(strictRoot, { docRel: strictTc.rel, role: 'R7', actor: 'r7human', skill: 'sdlc-to-testing', output: 'tc' });
  signCardFlow(strictRoot, strictTc.rel);
  let signedTask = F.renderDoc('TASK').raw;
  signedTask = F.mutateTableCell(signedTask, 'task-refs', 0, '引用的文档', strictTc.rel);
  signedTask = F.mutateTableCell(signedTask, 'task-refs', 0, '定位', strictTc.rel);
  signedTask = F.mutateTableCell(signedTask, 'task-refs', 0, '需读章节', '全文');
  signedTask = F.mutateTableCell(signedTask, 'task-refs', 0, '校验值', '—');
  const signedTaskRel = 'docs/tasks/auth-task-02-32-tc-signed.md';
  F.writeFileEnsured(path.join(strictRoot, signedTaskRel), F.setFrontmatterField(signedTask, 'code', 'TASK-AUTH-02-32'));
  r = F.runCli(strictRoot, ['docpack', 'build', '--path', signedTaskRel, '--json']);
  assert.equal(r.code, 0, `真实 reviewed+签名链 TC 的 docpack build 应通过：${JSON.stringify(r.json)}`);
  r = F.runCli(strictRoot, ['docpack', 'verify', '--path', signedTaskRel, '--json']);
  assert.equal(r.code, 0, `真实 reviewed+签名链 TC 的 docpack verify 应通过：${JSON.stringify(r.json?.findings)}`);
});

test('R4-F3-BASE-INJECTION: exec --base 选项型/空/非法值 fail-closed 且不产生输出副作用；合法 commit/分支仍可用', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-r4-f3-' });
  const taskRel = 'docs/tasks/auth-task-06-01-base.md';
  F.writeFileEnsured(path.join(root, taskRel), [
    '---', 'code: TASK-AUTH-06-01', 'status: effective', 'template_version: v2.1', 'author: 李聪', 'title: base 注入防护测试',
    '所属特性: 紧急例外补偿评审（无关联特性）', '所属模块: 紧急例外补偿评审（无关联模块）',
    'write_scope:', '  - "src/allowed/**"', 'doc_scope:', '  - "docs/tasks/**"',
    'allowed_commands:', '  - npm test', 'denied_actions:', '  - production-deploy',
    'environment: local-dev-container', 'blocked_by: []',
    '---', '', '# base 注入防护测试', '', '## 5. 实现约束（A 编写）', '',
    '<!-- table:write-scope -->', '', '| 允许写入路径（glob） | 说明 |', '| --- | --- |', '| src/allowed/** | 测试写域 |', '',
  ].join('\n'));
  const git = (args) => {
    const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr || r.stdout}`);
    return (r.stdout || '').trim();
  };
  git(['init', '-q']); git(['config', 'user.email', 't@local']); git(['config', 'user.name', 't']);
  git(['add', '-A']); git(['commit', '-q', '-m', 'base']);
  const baseSha = git(['rev-parse', 'HEAD']);
  git(['branch', 'base-branch', baseSha]);
  const ctx = () => LIB.buildRepoContext({ repoRoot: root });
  const scope = (opts) => LIB.runScopeGateRules(ctx(), { taskCode: 'TASK-AUTH-06-01', ...opts }).filter(f => f.rule_id === 'EXEC-SCOPE-GATE');

  // 合法 commit hash / 分支名 / HEAD 仍可用，合法写域改动通过
  F.writeFileEnsured(path.join(root, 'src/allowed/new.ts'), 'export const n = 1;\n');
  for (const base of [baseSha, 'base-branch', 'HEAD']) {
    const found = scope({ base, changedFiles: ['src/allowed/new.ts'] });
    assert.deepEqual(found, [], `合法 base=${base} 不应误报：${JSON.stringify(found)}`);
  }
  // 选项注入值：CLI 与核心均 fail-closed，且不得创建输出文件
  for (const bad of ['--diff-filter=A', '--', '--output=injected-out.txt']) {
    let r = F.runCli(root, ['exec', 'scope', '--task', 'TASK-AUTH-06-01', `--base=${bad}`, '--json']);
    assert.notEqual(r.code, 0, `--base=${bad} 必须 fail-closed`);
    assert.ok((r.json?.findings || []).some(f => f.rule_id === 'EXEC-SCOPE-GATE' && /--base|git diff/.test(String(f.message))), `--base=${bad}: ${JSON.stringify(r.json?.findings)}`);
    assert.equal(fs.existsSync(path.join(root, 'injected-out.txt')), false, `--base=${bad} 不得产生 injected-out.txt 副作用`);
    const direct = scope({ base: bad });
    assert.ok(direct.some(f => /--base 校验失败/.test(f.message)), `核心 runScopeGateRules 未拒绝 ${bad}: ${JSON.stringify(direct)}`);
  }
  assert.equal(fs.existsSync(path.join(root, 'injected-out.txt')), false);
  // 空值/不存在的 ref 同样 fail-closed
  for (const bad of ['', '   ', 'no-such-ref-xyz']) {
    const found = scope({ base: bad });
    assert.ok(found.some(f => /--base/.test(f.message)), `非法 base=${JSON.stringify(bad)} 未拒绝：${JSON.stringify(found)}`);
  }
  // check-diff 的 --base 同样不得透传选项 / 产生输出文件副作用
  const cd = F.runCli(root, ['check-diff', '--base=--output=injected-checkdiff.txt', '--json']);
  assert.notEqual(cd.code, 0, 'check-diff --base 选项型值必须 fail-closed');
  assert.equal(fs.existsSync(path.join(root, 'injected-checkdiff.txt')), false, 'check-diff 不得产生注入输出文件');
  // 即使显式传 --files，同时传入的非法 --base 也必须先校验并 fail-closed
  const cdFiles = F.runCli(root, ['check-diff', '--files', 'README.md', '--base=--output=injected-checkdiff-files.txt', '--json']);
  assert.notEqual(cdFiles.code, 0, 'check-diff 同时传 --files 与非法 --base 必须 fail-closed');
  assert.ok((cdFiles.json?.findings || []).some(f => f.rule_id === 'GATE-ENV-UNRECOGNIZED' && /--base/.test(String(f.message))), JSON.stringify(cdFiles.json));
  assert.equal(fs.existsSync(path.join(root, 'injected-checkdiff-files.txt')), false, 'check-diff --files 场景也不得产生注入输出文件');
});

test('R4-F4-NONGIT-FAILCLOSED: 无 .git 项目即使传 --files/--base 也 fail-closed；磁盘隐藏受保护/越界改动仍阻断', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-r4-f4-' });
  fs.rmSync(path.join(root, '.git'), { recursive: true, force: true });
  const taskRel = 'docs/tasks/auth-task-06-02-nogit.md';
  F.writeFileEnsured(path.join(root, taskRel), [
    '---', 'code: TASK-AUTH-06-02', 'status: effective', 'template_version: v2.1', 'author: 李聪', 'title: 非 git fail-closed 测试',
    '所属特性: 紧急例外补偿评审（无关联特性）', '所属模块: 紧急例外补偿评审（无关联模块）',
    'write_scope:', '  - "src/allowed/**"', 'doc_scope:', '  - "docs/tasks/**"',
    'allowed_commands:', '  - npm test', 'denied_actions:', '  - production-deploy',
    'environment: local-dev-container', 'blocked_by: []',
    '---', '', '# 非 git fail-closed 测试', '', '## 5. 实现约束（A 编写）', '',
    '<!-- table:write-scope -->', '', '| 允许写入路径（glob） | 说明 |', '| --- | --- |', '| src/allowed/** | 测试写域 |', '',
  ].join('\n'));
  F.writeFileEnsured(path.join(root, 'src/allowed/x.ts'), 'export const x = 1;\n');
  F.writeFileEnsured(path.join(root, '.sdlc/mcp-trust.json'), '{"keys":{}}\n');
  F.writeFileEnsured(path.join(root, 'src/evil.ts'), 'export const evil = 1;\n');
  const ctx = LIB.buildRepoContext({ repoRoot: root });
  for (const opts of [
    { changedFiles: ['src/allowed/x.ts'] },
    { changedFiles: ['src/allowed/x.ts'], base: 'HEAD' },
    {},
  ]) {
    const findings = LIB.runScopeGateRules(ctx, { taskCode: 'TASK-AUTH-06-02', ...opts }).filter(f => f.rule_id === 'EXEC-SCOPE-GATE');
    assert.ok(findings.some(f => /无法读取 git status|fail-closed/.test(f.message)), `无 .git（opts=${JSON.stringify(opts)}）必须 fail-closed：${JSON.stringify(findings)}`);
  }
  let r = F.runCli(root, ['exec', 'scope', '--task', 'TASK-AUTH-06-02', '--files', 'src/allowed/x.ts', '--json']);
  assert.equal(r.code, 1, 'CLI 无 .git + --files 必须 exit 1');
  assert.ok((r.json?.findings || []).some(f => f.rule_id === 'EXEC-SCOPE-GATE' && /无法读取 git status|fail-closed/.test(String(f.message))), JSON.stringify(r.json?.findings));
  r = F.runCli(root, ['exec', 'scope', '--task', 'TASK-AUTH-06-02', '--json']);
  assert.equal(r.code, 1, 'CLI 无 .git 无 --files 必须 exit 1');
});

function legacyActorRepo(prefix) {
  const root = strictRepo(prefix);
  fs.writeFileSync(path.join(root, '.sdlc/config.yaml'), 'strict: false\nstrict_reason: "round4 legacy fixture explicit opt-out"\n');
  return root;
}

test('R4-F5-F6-EXCEPTION-PAYLOAD: exception-payload 在 strict/legacy + 环境变量/config 追加变量下拒绝且零写盘；载荷键 target（无 file）且 payload→create→verify 闭环', () => {
  const expires = new Date(Date.now() + 2 * 86400000).toISOString();
  const comp = new Date(Date.now() + 3 * 86400000).toISOString();
  const baseArgs = (docRel) => [
    'exception-payload', '--file', docRel, '--actor', 'licon', '--expires', expires,
    '--compensating-review', comp, '--reason', '第四轮例外 payload 验证',
  ];
  for (const [label, makeRoot] of [['strict', () => strictRepo('sdlc-r4-f5-strict-')], ['legacy', () => legacyActorRepo('sdlc-r4-f5-legacy-')]]) {
    const root = makeRoot();
    const doc = F.writeDoc(root, 'PRD');
    const snapshot = () => {
      const exDir = path.join(root, '.sdlc/exceptions');
      const taskDir = path.join(root, 'docs/tasks/ex');
      return JSON.stringify({
        exceptions: fs.existsSync(exDir) ? fs.readdirSync(exDir).sort() : [],
        tasks: fs.existsSync(taskDir) ? fs.readdirSync(taskDir).sort() : [],
      });
    };
    const before = snapshot();
    // SDLC_AGENT_RUN=1 拒绝且不写盘
    let r = F.runCli(root, [...baseArgs(doc.rel), '--json'], { env: { ...process.env, SDLC_AGENT_RUN: '1' } });
    assert.equal(r.code, 1, `${label} SDLC_AGENT_RUN 必须 exit 1`);
    assert.equal(r.json?.rule_id, 'EXCEPTION-AGENT-FORBIDDEN', `${label}: ${JSON.stringify(r.json)}`);
    assert.equal(snapshot(), before, `${label} Agent 环境拒绝后不得写盘`);
    // config 追加 agent_env_vars 同样拒绝且不写盘
    fs.appendFileSync(path.join(root, '.sdlc/config.yaml'), 'agent_env_vars:\n  - MY_AGENT_FLAG\n');
    r = F.runCli(root, [...baseArgs(doc.rel), '--json'], { env: { ...process.env, MY_AGENT_FLAG: '1' } });
    assert.equal(r.code, 1, `${label} config agent_env_vars 必须 exit 1`);
    assert.equal(r.json?.rule_id, 'EXCEPTION-AGENT-FORBIDDEN', `${label}: ${JSON.stringify(r.json)}`);
    assert.equal(snapshot(), before, `${label} config Agent 环境拒绝后不得写盘`);

    // 正常人类环境：payload 生成成功；规范 JSON 键为 target 不含 file；签名 create/verify 闭环
    r = F.runCli(root, [...baseArgs(doc.rel), '--json']);
    assert.equal(r.code, 0, `${label} 人类环境 exception-payload 应成功：${JSON.stringify(r.json)}`);
    const payload = String(r.json.payload || '');
    assert.match(payload, /^SDLC-EXCEPTION-v2\n/);
    const line = payload.split('\n')[1] || '{}';
    const parsed = JSON.parse(line);
    assert.equal(parsed.target, doc.rel.replace(/\\/g, '/'), `${label} 载荷必须含 target 字段`);
    assert.equal(Object.prototype.hasOwnProperty.call(parsed, 'file'), false, `${label} 载荷不得再含 file 键`);
    assert.ok(payload.includes(`"target":"${doc.rel.replace(/\\/g, '/')}"`), `${label} canonical JSON 应含 "target":"<rel>"`);
    assert.equal(payload.includes('"file":'), false, `${label} canonical JSON 不得含 "file":`);
    const sig = signWith('licon', payload);
    const createArgs = [
      'exception', 'create', '--file', doc.rel, '--actor', 'licon', '--expires', expires,
      '--compensating-review', comp, '--reason', '第四轮例外 payload 验证',
      '--signature', sig, '--id', r.json.exception_id, '--task-code', r.json.compensating_task_code,
      '--created-at', r.json.created_at, '--json',
    ];
    let c = F.runCli(root, createArgs);
    assert.equal(c.code, 0, `${label} 人类环境 exception create 应成功：${JSON.stringify(c.json)}`);
    assert.equal(c.json.exception?.target, doc.rel.replace(/\\/g, '/'));
    assert.equal(LIB.validateExceptionRecord(root, c.json.record_path).ok, true, `${label} 例外记录验签闭环应通过`);
    const ver = F.runCli(root, ['exception', 'verify', '--json']);
    assert.equal(ver.code, 0, `${label} exception verify：${JSON.stringify(ver.json)}`);
  }
});

test('R4-F7-F8-JUNIT-PROVENANCE-NS: provenance 引号感知允许属性值合法 >/<；命名空间前缀 failure/error/skipped 仍拒', () => {
  const sha = 'abcdef1234567890abcdef1234567890abcdef12';
  const xmlGt = `<testsuites><testsuite name="x > 0" commit="${sha}" ci="true"><testcase classname="c" name="t"/></testsuite></testsuites>`;
  const xmlPropGt = `<testsuites><testsuite name="S"><properties><property name="commit" value="a > b"/><property name="ci" value="true"/></properties><testcase classname="c" name="t"/></testsuite></testsuites>`;
  const xmlPropLt = `<testsuite name='q' commit="a &lt; b" ci='true'><testcase name="t"/></testsuite>`;
  assert.equal(LIB.evaluateJunitProvenance(xmlGt, sha, true).ok, true);
  const parsedGt = LIB.parseJUnitProvenance(xmlGt);
  assert.equal(parsedGt.commit, sha);
  assert.equal(parsedGt.ci, 'true');
  const parsedProp = LIB.parseJUnitProvenance(xmlPropGt);
  assert.equal(parsedProp.commit, 'a > b');
  assert.equal(parsedProp.ci, 'true');
  assert.equal(LIB.evaluateJunitProvenance(xmlPropGt, 'a > b', true).ok, true);
  const parsedLt = LIB.parseJUnitProvenance(xmlPropLt);
  assert.equal(parsedLt.commit, 'a < b');
  assert.equal(parsedLt.ci, 'true');
  assert.equal(LIB.evaluateJunitProvenance(xmlPropLt, 'a < b', true).ok, true);
  // 原有负例仍拒
  const noCi = `<testsuite name="S" commit="${sha}"><testcase name="t"/></testsuite>`;
  assert.equal(LIB.evaluateJunitProvenance(noCi, sha, true).ok, false);
  const badCommit = `<testsuite name="S" commit="${sha}" ci="true"><testcase name="t"/></testsuite>`;
  assert.equal(LIB.evaluateJunitProvenance(badCommit, '0'.repeat(40), true).rule_id, 'TRACE-EVIDENCE-COMMIT-MISMATCH');

  // lint --junit：引号内合法 '>' 通过 provenance
  const base = F.getUnitBase();
  const dir = F.trackDir(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-r4-junit-')));
  const writeXml = (name, content) => { const p = path.join(dir, name); fs.writeFileSync(p, content, 'utf8'); return p; };
  const lint = (args) => F.runCli(base.root, ['lint', '--path', base.rels.PRD, ...args, '--json']);
  let r = lint(['--junit', writeXml('gt.xml', xmlGt), '--require-provenance', '--require-ci', '--commit', sha]);
  assert.equal(r.code, 0, `testsuite 属性含合法 '>' 不应误拒：${JSON.stringify(r.json?.findings)}`);
  r = lint(['--junit', writeXml('prop-gt.xml', xmlPropGt), '--require-provenance', '--require-ci', '--commit', 'a > b']);
  assert.equal(r.code, 0, `property 属性含合法 '>' 不应误拒：${JSON.stringify(r.json?.findings)}`);

  // 命名空间前缀 failure/error/skipped：lint 报 TRACE-COVERAGE-JUNIT；parseJUnitXml passed=false
  for (const [label, tag] of [['ns-failure', '<j:failure message="x"/>'], ['ns-error', '<x:error/>'], ['ns-skipped', '<ns:skipped/>']]) {
    const xml = `<testsuites><testsuite name="S" commit="${sha}" ci="true"><testcase classname="c" name="t">${tag}</testcase></testsuite></testsuites>`;
    r = lint(['--junit', writeXml(`${label}.xml`, xml)]);
    assert.equal(r.code, 1, `${label} 必须失败`);
    assert.ok((r.json?.findings || []).some(f => f.rule_id === 'TRACE-COVERAGE-JUNIT' && /failure|error|skipped/.test(String(f.message))), `${label}: ${JSON.stringify(r.json?.findings)}`);
    const cases = LIB.parseJUnitXml(xml);
    assert.equal(cases.length, 1);
    assert.equal(cases[0].passed, false, `${label} parseJUnitXml 必须判失败`);
  }
  // evidence 形态校验：命名空间前缀失败标签不视为 valid
  const evRoot = F.trackDir(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-r4-evidence-')));
  const evDir = path.join(evRoot, '.sdlc/evidence');
  fs.mkdirSync(evDir, { recursive: true });
  fs.writeFileSync(path.join(evDir, 'good.xml'), `<testsuite name="S" commit="${sha}" ci="true"><testcase classname="c" name="t"/></testsuite>`);
  fs.writeFileSync(path.join(evDir, 'ns-bad.xml'), `<testsuite name="S" commit="${sha}" ci="true"><testcase classname="c" name="t"><j:failure message="x"/></testcase></testsuite>`);
  const evidence = LIB.inspectJunitEvidence(evRoot, '.sdlc/evidence');
  assert.ok(evidence.valid.includes('good.xml'), JSON.stringify(evidence));
  assert.equal(evidence.valid.includes('ns-bad.xml'), false, `命名空间 failure 不得被列为 valid：${JSON.stringify(evidence)}`);
});

test('R4-F9-CARD-GENERATION: DELIVERY/CR 重新生成终审卡必改变 card_sha 并作废旧签名；旧签名注入新卡链必败，重新签发通过', () => {
  const root = strictRepo('sdlc-r4-f9-');
  // docCode 必须与 CLI 落盘键一致（生产调用方一律传 doc.code，见 docpack / lint / workflow / review-orchestrator）：
  // CR 的 front matter code（CR-20261223-001）与文件名（cr-20261223-001.md）大小写不同，传 null 会让校验器按
  // basename 找 state.json，在大小写敏感文件系统（Linux）上必然落空，Windows 因大小写不敏感才"碰巧通过"。
  const verifySigned = (docRel, docType, key, currentHash) => LIB.validateOrchestratedState({
    repoRoot: root, targetRel: docRel, targetType: docType, docCode: key,
    currentHash, allowedStatuses: ['awaiting_human_review'],
    requireCard: true, requireHumanCardSignature: true,
  });

  for (const spec of [
    { type: 'DELIVERY', skill: 'sdlc-implement', role: 'R6', actor: 'r6human', output: 'delivery', docType: 'DELIVERY' },
    { type: 'CR', skill: 'sdlc-change-request', role: 'R1', actor: 'licon', output: 'cr', docType: 'CR' },
  ]) {
    const doc = F.writeDoc(root, spec.type);
    const flow = acceptReview(root, { docRel: doc.rel, role: spec.role, actor: spec.actor, skill: spec.skill, output: spec.output });
    const key = spec.type === 'CR' ? (flow.submit.state?.target_code || doc.code) : path.basename(doc.rel, '.md');
    const signed = signCardFlow(root, doc.rel);
    let st = readState(root, key);
    const oldCardAbs = path.join(root, signed.card.cardPath);
    const oldCardSha = signed.card.card_sha256;
    const oldTex = fs.readFileSync(oldCardAbs, 'utf8');
    assert.match(oldTex, /终审卡生成代数：第 1 次生成/, `${spec.type} 首次终审卡应含生成代数 1`);
    assert.ok(oldTex.split(/\r?\n/).length <= 120, `${spec.type} 终审卡不得超过 120 行`);
    assert.equal(st.human_signature?.signer_id, 'wangfang');
    assert.equal(st.card_generation, 1);
    const oldSig = JSON.parse(JSON.stringify(st.human_signature));

    // 重新生成卡：代数递增 → 卡字节/哈希变化，旧人类签名被清
    let r = F.runCli(root, ['review-card', '--file', doc.rel, '--json']);
    assert.equal(r.code, 0, `${spec.type} 重新生成终审卡失败：${JSON.stringify(r.json)}`);
    st = readState(root, key);
    const newCardAbs = path.join(root, r.json.cardPath);
    const newTex = fs.readFileSync(newCardAbs, 'utf8');
    assert.notEqual(r.json.card_sha256, oldCardSha, `${spec.type} 重新生成终审卡必须改变 card_sha256`);
    assert.equal(st.card_generation, 2, `${spec.type} card_generation 必须递增为 2`);
    assert.match(newTex, /终审卡生成代数：第 2 次生成/, `${spec.type} 新卡应含生成代数 2`);
    assert.ok(newTex.split(/\r?\n/).length <= 120, `${spec.type} 新卡不得超过 120 行`);
    assert.equal(st.human_signature, undefined, `${spec.type} 重新生成卡必须清除 human_signature`);
    assert.equal(st.human_review_signed_at, undefined);

    // 把旧 human_signature 塞回新 state：载荷绑定 card_sha 变化 → requireHumanCardSignature 校验失败
    st.human_signature = oldSig;
    fs.writeFileSync(stateAbs(root, key), JSON.stringify(st, null, 2));
    const replay = verifySigned(doc.rel, spec.docType, key, st.card_target_hash);
    assert.equal(replay.ok, false, `${spec.type} 旧签名重放到新卡必须失败`);
    // 假失败护栏：必须因载荷绑定不匹配而失败，不得因"找不到 state.json"等环境原因恰好为 false（否则 Linux 类问题会被掩盖）
    assert.match(String(replay.message || ''), /payload_sha256/, `${spec.type} 旧签名重放必须因 payload_sha256 与重建载荷不一致而失败（实际：${replay.message || replay.rule_id || '无消息'}）`);
    // 重新 review-card-payload → 签名 → review-card-sign 后恢复有效
    r = F.runCli(root, ['review-card-payload', '--file', doc.rel, '--signer', 'wangfang', '--role', 'R10', '--date', CARD_DATE, '--json']);
    assert.equal(r.code, 0, `${spec.type} 重新生成 payload 失败：${JSON.stringify(r.json)}`);
    const newSig = signWith('wangfang', r.json.payload);
    r = F.runCli(root, ['review-card-sign', '--file', doc.rel, '--signer', 'wangfang', '--role', 'R10', '--date', CARD_DATE, '--signature', newSig, '--json']);
    assert.equal(r.code, 0, `${spec.type} 重新签名失败：${JSON.stringify(r.json)}`);
    const stAfter = readState(root, key);
    assert.equal(verifySigned(doc.rel, spec.docType, key, stAfter.card_target_hash).ok, true, `${spec.type} 重新签发后校验应通过`);
  }
});

test('R4-F10-READABILITY-STRICT: 非整数分数/低分 passed=true 自相矛盾均拒绝；合法整数全通过', () => {
  const submitScores = (prefix, scores) => {
    const root = strictRepo(prefix);
    const doc = F.writeDoc(root, 'PRD');
    let r = F.runCli(root, ['context', 'build', '--skill', 'sdlc-to-requirements', '--role', 'R1', '--actor', 'licon', '--output', 'prd', '--json']);
    assert.equal(r.code, 0, r.json?.message);
    const lease = r.json.lease.run_id;
    r = F.runCli(root, ['review-self', '--file', doc.rel, '--role', 'R1', '--actor', 'licon', '--output', 'prd', '--json']);
    assert.equal(r.code, 0, r.json?.message);
    r = F.runCli(root, ['review-prepare', '--file', doc.rel, '--skill', 'sdlc-to-requirements', '--role', 'R1', '--actor', 'licon', '--run', lease, '--json']);
    assert.equal(r.code, 3, r.json?.message);
    const req = JSON.parse(fs.readFileSync(path.join(root, r.json.state.request_path), 'utf8'));
    const report = makeCritic(req, doc.rel);
    assert.equal(report.rubric_scores.length, 12);
    report.rubric_scores = report.rubric_scores.map((x, i) => ({ ...x, score: scores[i], passed: true }));
    const reportPath = path.join(root, 'critic-readability.json');
    fs.writeFileSync(reportPath, JSON.stringify(report));
    r = F.runCli(root, ['review-submit', '--file', doc.rel, '--report', reportPath, '--role', 'R10', '--actor', 'wangfang', '--json']);
    return { root, r };
  };
  // 3.5 分（即使其余 4 分总分>=11）：非整数必须拒绝
  let res = submitScores('sdlc-r4-f10-frac-', [4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 3.5]);
  assert.equal(res.r.code, 0, res.r.json?.message);
  assert.notEqual(res.r.json.computedOutcome, 'accept', `3.5 分即使总分>=11 也不得 accept：${JSON.stringify(res.r.json.result)}`);
  assert.ok((res.r.json.result?.readability_errors || []).some(e => /整数|得分非法/.test(String(e))), JSON.stringify(res.r.json.result?.readability_errors));
  // 11 项 4 分 passed=true + 1 项 2 分 passed=true：不得因计数忽略矛盾而通过
  res = submitScores('sdlc-r4-f10-low-', [4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 2]);
  assert.equal(res.r.code, 0, res.r.json?.message);
  assert.notEqual(res.r.json.computedOutcome, 'accept', `低分 passed=true 不得通过：${JSON.stringify(res.r.json.result)}`);
  assert.ok((res.r.json.result?.readability_errors || []).some(e => /低于 3|自相矛盾/.test(String(e))), JSON.stringify(res.r.json.result?.readability_errors));
  // 合法整数全 4 分 passed=true：通过
  res = submitScores('sdlc-r4-f10-ok-', [4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4]);
  assert.equal(res.r.code, 0, res.r.json?.message);
  assert.equal(res.r.json.computedOutcome, 'accept', `合法整数全通过应 accept：${JSON.stringify(res.r.json.result)}`);
});

test('R5-F1-WHITESPACE-PATHS: exec scope 与 converge 保留真实路径首尾空白，不 trim 成写域内路径；正常路径不误伤', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-r5-f1-' });
  const taskRel = 'docs/tasks/auth-task-06-31-whitespace.md';
  const taskRaw = [
    '---', 'code: TASK-AUTH-06-31', 'status: effective', 'template_version: v2.1', 'author: 李聪', 'title: 空白路径绕过测试',
    '所属特性: 紧急例外补偿评审（无关联特性）', '所属模块: 紧急例外补偿评审（无关联模块）',
    'write_scope:', '  - "src/allowed/**"', 'doc_scope:', '  - "docs/tasks/**"',
    'allowed_commands:', '  - npm test', 'denied_actions:', '  - production-deploy',
    'environment: local-dev-container', 'blocked_by: []',
    '---', '', '# 空白路径绕过测试', '', '## 5. 实现约束（A 编写）', '',
    '<!-- table:write-scope -->', '', '| 允许写入路径（glob） | 说明 |', '| --- | --- |', '| src/allowed/** | 测试写域 |', '',
  ].join('\n');
  F.writeFileEnsured(path.join(root, taskRel), taskRaw);
  const git = (args) => {
    const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr || r.stdout}`);
    return (r.stdout || '').trim();
  };
  git(['init', '-q']); git(['config', 'user.email', 't@local']); git(['config', 'user.name', 't']);
  git(['add', '-A']); git(['commit', '-q', '-m', 'base']);
  const ctx = LIB.buildRepoContext({ repoRoot: root });
  const taskDoc = ctx.docs.find(d => d.type === 'TASK' && d.code === 'TASK-AUTH-06-31');
  assert.ok(taskDoc, '应解析到 TASK-AUTH-06-31');

  // 正常路径不误伤：write_scope 内改动 exec scope 通过、converge 干净（含测试变更证据）
  F.writeFileEnsured(path.join(root, 'src/allowed/ok.test.ts'), 'export const ok = 1;\n');
  let scoped = LIB.runScopeGateRules(ctx, { taskCode: 'TASK-AUTH-06-31' }).filter(f => f.rule_id === 'EXEC-SCOPE-GATE');
  assert.deepEqual(scoped, [], `正常写域路径不应误报：${JSON.stringify(scoped)}`);
  let conv = LIB.convergeCheck({ repoRoot: root, target: taskRel });
  assert.equal(conv.ok, true, `正常路径 converge 应干净：${JSON.stringify(conv.gaps || conv.message)}`);
  assert.equal((conv.gaps || []).length, 0);
  fs.rmSync(path.join(root, 'src/allowed/ok.test.ts'), { force: true });

  // 前导空格路径（目录名 " src"）：trim 后会被归一成 src/allowed/evil.ts 绕过写域；必须保持真实路径并拦截
  const weirdRel = ' src/allowed/evil.ts';
  F.writeFileEnsured(path.join(root, weirdRel), 'export const evil = 1;\n');
  scoped = LIB.runScopeGateRules(ctx, { taskCode: 'TASK-AUTH-06-31' }).filter(f => f.rule_id === 'EXEC-SCOPE-GATE');
  assert.ok(scoped.some(f => f.message.includes(weirdRel) && /超出任务包声明的允许写入范围/.test(f.message)), `git status 前导空格路径必须拦截：${JSON.stringify(scoped)}`);
  // 显式 API 传入路径（非 git）同样不 trim
  const direct = LIB.runScopeGateRules(ctx, { taskCode: 'TASK-AUTH-06-31', changedFiles: [weirdRel] }).filter(f => f.rule_id === 'EXEC-SCOPE-GATE');
  assert.ok(direct.some(f => f.message.includes(weirdRel) && /超出任务包声明的允许写入范围/.test(f.message)), `显式 changedFiles 前导空格路径必须拦截：${JSON.stringify(direct)}`);
  // converge 默认 git status -z 解析必须保留空白并报告未授权改动
  conv = LIB.convergeCheck({ repoRoot: root, target: taskRel });
  assert.equal(conv.ok, false, 'converge 必须检出具前导空格的未授权改动');
  assert.ok((conv.gaps || []).some(g => g.class === 'unrequested' && String(g.item).includes(weirdRel)), `converge 未报告前导空格路径：${JSON.stringify(conv.gaps || conv)}`);
  assert.ok(!(conv.gaps || []).some(g => g.class === 'unrequested' && String(g.item).includes('src/allowed/evil.ts') && !String(g.item).includes(weirdRel)), '不得把带空白路径归一为无空白写域路径');
  // converge 显式 --files 同样保留原路径
  conv = LIB.convergeCheck({ repoRoot: root, target: taskRel, files: [path.join(root, weirdRel)] });
  assert.ok((conv.gaps || []).some(g => g.class === 'unrequested' && String(g.item).includes(weirdRel)), `converge --files 未保留前导空格：${JSON.stringify(conv.gaps || conv)}`);
});

test('R5-F2-TC-SLICE-SPOOF: docpack 切片来源与上游判定同口径：TC 编号引用定位指向非 TC 文件必须 fail-closed，合规真实 TC 引用通过', () => {
  const root = strictRepo('sdlc-r5-f2-');
  const tc = F.writeDoc(root, 'TC');
  acceptReview(root, { docRel: tc.rel, role: 'R7', actor: 'r7human', skill: 'sdlc-to-testing', output: 'tc' });
  signCardFlow(root, tc.rel);
  const spoofRel = 'docs/notes/extra-note.md';
  const SPOOF = 'SPOOF_MARKER_R5_F2_TC_SLICE';
  F.writeFileEnsured(path.join(root, spoofRel), [
    '---', 'status: effective', 'title: 伪造笔记', '---', '', '# 外部笔记', '', SPOOF, '', '## 1. 伪造章节', '', '不得作为 TC 切片来源。', '',
  ].join('\n'));
  let taskSeq = 40;
  const makeTask = (ref, loc, status = 'effective') => {
    let raw = F.renderDoc('TASK').raw;
    raw = F.mutateTableCell(raw, 'task-refs', 0, '引用的文档', ref);
    raw = F.mutateTableCell(raw, 'task-refs', 0, '定位', loc);
    raw = F.mutateTableCell(raw, 'task-refs', 0, '需读章节', '全文');
    raw = F.mutateTableCell(raw, 'task-refs', 0, '校验值', '—');
    raw = F.setFrontmatterField(raw, 'code', `TASK-AUTH-02-${taskSeq}`);
    raw = F.setFrontmatterField(raw, 'status', status);
    return raw;
  };
  const writeTask = (raw) => {
    const rel = `docs/tasks/auth-task-02-${taskSeq}-tc-slice.md`;
    F.writeFileEnsured(path.join(root, rel), raw);
    return rel;
  };

  // 1) 伪造定位：真实 reviewed+签名 TC 存在，但 §2 定位指向非 TC spoof 文件 → build/verify/lint 必须非 0 且不得嵌入 SPOOF
  let rel = writeTask(makeTask('TC-AUTH-01-001', spoofRel));
  let r = F.runCli(root, ['docpack', 'build', '--path', rel, '--json']);
  assert.notEqual(r.code, 0, `TC 引用定位到非 TC 文件 build 必须失败：${JSON.stringify(r.json)}`);
  assert.equal(fs.readFileSync(path.join(root, rel), 'utf8').includes(SPOOF), false, 'build 失败不得写入 spoof 切片');
  assert.ok((r.json?.findings || []).some(f => /定位|TC|真实 TC|无法定位/.test(String(f.message))), JSON.stringify(r.json?.findings));
  r = F.runCli(root, ['docpack', 'verify', '--path', rel, '--json']);
  assert.notEqual(r.code, 0, 'TC 引用定位到非 TC 文件 verify 必须失败');
  assert.ok((r.json?.findings || []).some(f => f.rule_id === 'TASK-SLICE-SET-MATCH' || f.rule_id === 'TASK-UPSTREAM-NOT-EFFECTIVE'), JSON.stringify(r.json?.findings));
  r = F.runCli(root, ['lint', '--path', rel, '--json']);
  assert.notEqual(r.code, 0, 'TC 引用定位到非 TC 文件 lint 必须失败');
  assert.ok((r.json?.findings || []).some(f => f.rule_id === 'TASK-SLICE-SET-MATCH' || f.rule_id === 'TASK-UPSTREAM-NOT-EFFECTIVE' || /TC/.test(String(f.message))), JSON.stringify(r.json?.findings));

  // 2) 伪造旧切片：先用合法 TC 路径 build 通过，再把定位改为 spoof → verify/lint 必须拒绝旧切片
  rel = writeTask(makeTask('TC-AUTH-01-001', tc.rel));
  r = F.runCli(root, ['docpack', 'build', '--path', rel, '--json']);
  assert.equal(r.code, 0, `真实 reviewed+签名 TC 路径引用 build 应通过：${JSON.stringify(r.json)}`);
  r = F.runCli(root, ['docpack', 'verify', '--path', rel, '--json']);
  assert.equal(r.code, 0, `真实 TC 路径引用 verify 应通过：${JSON.stringify(r.json?.findings)}`);
  const forged = F.mutateTableCell(fs.readFileSync(path.join(root, rel), 'utf8'), 'task-refs', 0, '定位', spoofRel);
  fs.writeFileSync(path.join(root, rel), forged, 'utf8');
  r = F.runCli(root, ['docpack', 'verify', '--path', rel, '--json']);
  assert.notEqual(r.code, 0, 'build 后把定位改为非 TC 文件，verify 必须拒绝旧切片');
  assert.equal(fs.readFileSync(path.join(root, rel), 'utf8').includes(SPOOF), false);
  r = F.runCli(root, ['lint', '--path', rel, '--json']);
  assert.notEqual(r.code, 0, 'build 后把定位改为非 TC 文件，lint 必须拒绝');

  // 3) 合规引用仍通过：编号引用+真实路径、路径引用、文件名引用、空定位按编号回退
  for (const [ref, loc] of [['TC-AUTH-01-001', tc.rel], [tc.rel, tc.rel], [path.basename(tc.rel), tc.rel], ['TC-AUTH-01-001', '—']]) {
    taskSeq += 1;
    rel = writeTask(makeTask(ref, loc));
    r = F.runCli(root, ['docpack', 'build', '--path', rel, '--json']);
    assert.equal(r.code, 0, `合规引用 (${ref} @ ${loc}) build 应通过：${JSON.stringify(r.json)}`);
    assert.equal(fs.readFileSync(path.join(root, rel), 'utf8').includes(SPOOF), false, '合规 TC 构建不得混入 spoof 内容');
    r = F.runCli(root, ['docpack', 'verify', '--path', rel, '--json']);
    assert.equal(r.code, 0, `合规引用 (${ref} @ ${loc}) verify 应通过：${JSON.stringify(r.json?.findings)}`);
  }
});

test('R5-F3-F4-JUNIT-QNAME-STRUCT: 任意/前导冒号 QName 坏标签拒绝；inspectJunitEvidence 复用良构+真实 testcase 校验', () => {
  const sha = 'abcdef1234567890abcdef1234567890abcdef12';
  const base = F.getUnitBase();
  const dir = F.trackDir(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-r5-junit-')));
  const writeXml = (name, content) => { const p = path.join(dir, name); fs.writeFileSync(p, content, 'utf8'); return p; };
  const lint = (args) => F.runCli(base.root, ['lint', '--path', base.rels.PRD, ...args, '--json']);
  // 任意数量/前导冒号前缀的 failure/error/skipped
  for (const [label, tag] of [
    ['multi-failure', '<a:b:failure message="x"/>'],
    ['lead-failure', '<:failure message="x"/>'],
    ['multi-skipped', '<a:b:skipped/>'],
    ['multi-error', '<a:b:error/>'],
  ]) {
    const xml = `<testsuites><testsuite name="S" commit="${sha}" ci="true"><testcase classname="c" name="t">${tag}</testcase></testsuite></testsuites>`;
    const cases = LIB.parseJUnitXml(xml);
    assert.equal(cases.length, 1, `${label} 应解析出 1 个 testcase`);
    assert.equal(cases[0].passed, false, `${label} parseJUnitXml 必须判失败`);
    const r = lint(['--junit', writeXml(`${label}.xml`, xml)]);
    assert.equal(r.code, 1, `${label} lint 必须失败`);
    assert.ok((r.json?.findings || []).some(f => f.rule_id === 'TRACE-COVERAGE-JUNIT' && /failure|error|skipped/.test(String(f.message))), `${label}: ${JSON.stringify(r.json?.findings)}`);
  }

  // inspectJunitEvidence 结构校验：伪 testcase/未闭合/空 suite/非法根/多冒号坏标签均不得列 valid
  const evRoot = F.trackDir(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-r5-evidence-')));
  const evDir = path.join(evRoot, '.sdlc/evidence');
  fs.mkdirSync(evDir, { recursive: true });
  const files = {
    'good.xml': `<testsuite name="S" commit="${sha}" ci="true"><testcase classname="c" name="t"/></testsuite>`,
    'comment-fake.xml': `<testsuite name="S" commit="${sha}" ci="true"><!-- <testcase classname="c" name="t"/> --></testsuite>`,
    'attr-fake.xml': `<testsuite name="<testcase x>" commit="${sha}" ci="true"></testsuite>`,
    'unclosed.xml': `<testsuite name="S" commit="${sha}" ci="true"><testcase classname="c" name="t"/>`,
    'empty-suite.xml': `<testsuite name="S" commit="${sha}" ci="true"></testsuite>`,
    'bad-root.xml': `<notsuite commit="${sha}" ci="true"><testcase classname="c" name="t"/></notsuite>`,
    'multi-qname.xml': `<testsuite name="S" commit="${sha}" ci="true"><testcase classname="c" name="t"><a:b:failure/></testcase></testsuite>`,
  };
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(evDir, name), content, 'utf8');
  const ev = LIB.inspectJunitEvidence(evRoot, '.sdlc/evidence', { requireProvenance: true, expectedCommit: sha, requireCi: true });
  assert.deepEqual(ev.valid, ['good.xml'], `仅良构且全通过的标准 JUnit 可列 valid：${JSON.stringify(ev)}`);
  // lint --junit 与 inspect 结构口径一致：注释伪 testcase / 属性伪 testcase 均报 TRACE-COVERAGE-JUNIT
  for (const name of ['comment-fake.xml', 'attr-fake.xml', 'unclosed.xml', 'empty-suite.xml', 'bad-root.xml', 'multi-qname.xml']) {
    const r = lint(['--junit', path.join(evDir, name), '--require-provenance', '--require-ci', '--commit', sha]);
    assert.equal(r.code, 1, `${name} lint 必须失败`);
    assert.ok((r.json?.findings || []).some(f => f.rule_id === 'TRACE-COVERAGE-JUNIT'), `${name}: ${JSON.stringify(r.json?.findings)}`);
  }
});

test('R5-F5-READABILITY-TYPE: score 必须为 JSON number 整数，true/[4]/"4"/null 不得被 Number() 强转绕过', () => {
  const submitScoreType = (prefix, score, passed) => {
    const root = strictRepo(prefix);
    const doc = F.writeDoc(root, 'PRD');
    let r = F.runCli(root, ['context', 'build', '--skill', 'sdlc-to-requirements', '--role', 'R1', '--actor', 'licon', '--output', 'prd', '--json']);
    assert.equal(r.code, 0, r.json?.message);
    const lease = r.json.lease.run_id;
    r = F.runCli(root, ['review-self', '--file', doc.rel, '--role', 'R1', '--actor', 'licon', '--output', 'prd', '--json']);
    assert.equal(r.code, 0, r.json?.message);
    r = F.runCli(root, ['review-prepare', '--file', doc.rel, '--skill', 'sdlc-to-requirements', '--role', 'R1', '--actor', 'licon', '--run', lease, '--json']);
    assert.equal(r.code, 3, r.json?.message);
    const req = JSON.parse(fs.readFileSync(path.join(root, r.json.state.request_path), 'utf8'));
    const report = makeCritic(req, doc.rel);
    report.rubric_scores = report.rubric_scores.map((x, i) => i === 11 ? { ...x, score, passed } : x);
    const reportPath = path.join(root, 'critic-type.json');
    fs.writeFileSync(reportPath, JSON.stringify(report));
    r = F.runCli(root, ['review-submit', '--file', doc.rel, '--report', reportPath, '--role', 'R10', '--actor', 'wangfang', '--json']);
    return r;
  };
  for (const [label, score, passed] of [['bool-true', true, false], ['array-4', [4], true], ['string-4', '4', true], ['null', null, false]]) {
    const r = submitScoreType(`sdlc-r5-f5-${label}-`, score, passed);
    assert.notEqual(r.json?.computedOutcome, 'accept', `${label} 类型不得 accept：${JSON.stringify(r.json)}`);
    assert.equal(r.json?.computedOutcome, 'needs_revision', `${label} 应为 needs_revision：${JSON.stringify(r.json?.message || r.json)}`);
    assert.ok((r.json?.result?.readability_errors || []).some(e => /得分非法/.test(String(e))), `${label} 应报得分非法：${JSON.stringify(r.json?.result?.readability_errors)}`);
  }
});

test('R6-F1-DOCPACK-REF-CONSISTENCY: 路径/code/定位引用统一解析；E1/E2 伪造错配 fail-closed 且不嵌入；TC 空定位回退；旧切片 verify 拒', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-r6-f1-' });
  const mod = F.writeDoc(root, 'MOD');
  const modRel = mod.rel.replace(/\\/g, '/');
  fs.writeFileSync(path.join(root, modRel), F.setFrontmatterField(mod.raw, 'status', 'effective'), 'utf8');
  const tcRel = 'docs/testing/auth/auth-test-cases.md';
  const tcDraftRaw = F.renderDoc('TC').raw;
  const tcReviewedRaw = F.setFrontmatterField(tcDraftRaw, 'status', 'reviewed');
  F.writeFileEnsured(path.join(root, tcRel), tcReviewedRaw);
  const spoofRel = 'docs/notes/extra-note.md';
  const SPOOF = 'SPOOF_MARKER_R6_PATHREF';
  F.writeFileEnsured(path.join(root, spoofRel), [
    '---', 'status: effective', 'title: 伪造笔记', '---', '', '# 外部笔记', '', SPOOF, '', '## 1. 伪造章节', '', '不得作为上游切片。', '',
  ].join('\n'));
  let seq = 10;
  const makeTask = (ref, loc) => {
    const code = `TASK-AUTH-02-${seq}`;
    let raw = F.renderDoc('TASK').raw;
    raw = F.mutateTableCell(raw, 'task-refs', 0, '引用的文档', ref);
    raw = F.mutateTableCell(raw, 'task-refs', 0, '定位', loc);
    raw = F.mutateTableCell(raw, 'task-refs', 0, '需读章节', '全文');
    raw = F.mutateTableCell(raw, 'task-refs', 0, '校验值', '—');
    raw = F.setFrontmatterField(raw, 'code', code);
    raw = F.setFrontmatterField(raw, 'status', 'effective');
    const rel = `docs/tasks/auth-task-02-${seq}-r6-ref.md`;
    F.writeFileEnsured(path.join(root, rel), raw);
    seq += 1;
    return { rel, code };
  };
  const assertPass = (label, ref, loc) => {
    const t = makeTask(ref, loc);
    let r = F.runCli(root, ['docpack', 'build', '--path', t.rel, '--json']);
    assert.equal(r.code, 0, `${label} build 应通过：${JSON.stringify(r.json)}`);
    r = F.runCli(root, ['docpack', 'verify', '--path', t.rel, '--json']);
    assert.equal(r.code, 0, `${label} verify 应通过：${JSON.stringify(r.json?.findings)}`);
  };
  const assertFail = (label, ref, loc, opts = {}) => {
    const t = makeTask(ref, loc);
    const rBuild = F.runCli(root, ['docpack', 'build', '--path', t.rel, '--json']);
    assert.notEqual(rBuild.code, 0, `${label} build 必须失败：${JSON.stringify(rBuild.json)}`);
    const built = fs.readFileSync(path.join(root, t.rel), 'utf8');
    for (const token of opts.forbid || []) assert.equal(built.includes(token), false, `${label} 不得嵌入禁止内容 ${token}`);
    const rVerify = F.runCli(root, ['docpack', 'verify', '--path', t.rel, '--json']);
    assert.notEqual(rVerify.code, 0, `${label} verify 必须失败`);
    const vFindings = rVerify.json?.findings || [];
    assert.ok(vFindings.some(f => f.rule_id === 'TASK-SLICE-SET-MATCH' || f.rule_id === 'TASK-UPSTREAM-NOT-EFFECTIVE'), `${label} verify 应报切片/上游规则：${JSON.stringify(vFindings)}`);
    if (opts.verifyMessage) assert.ok(vFindings.some(f => opts.verifyMessage.test(String(f.message))), `${label} verify 消息不匹配 ${opts.verifyMessage}：${JSON.stringify(vFindings)}`);
    const rLint = F.runCli(root, ['lint', '--path', t.rel, '--json']);
    assert.notEqual(rLint.code, 0, `${label} lint 必须失败`);
    const rUp = F.runCli(root, ['exec', 'upstream', '--task', t.code, '--json']);
    assert.notEqual(rUp.code, 0, `${label} exec upstream 必须失败：${JSON.stringify(rUp.json)}`);
    assert.ok((rUp.json?.findings || []).some(f => f.rule_id === 'TASK-UPSTREAM-NOT-EFFECTIVE'), `${label} exec upstream 应报 TASK-UPSTREAM-NOT-EFFECTIVE：${JSON.stringify(rUp.json?.findings)}`);
    return { t, rBuild, rVerify, rLint, rUp, built };
  };

  // E1: 路径型引用指向非受治理 spoof 文件 + 定位指向 effective MOD → 全失败，不嵌入 spoof
  assertFail('E1 spoof-ref-decoy-loc', spoofRel, modRel, { forbid: [SPOOF], verifyMessage: /路径型引用|受治理/ });
  // E2: 路径型引用指向 draft TC + 定位指向 effective MOD → 冲突全失败，不嵌入 draft TC
  F.writeFileEnsured(path.join(root, tcRel), tcDraftRaw);
  assertFail('E2 draft-TC-path-decoy-loc', tcRel, modRel, { forbid: ['账户模块测试用例集'], verifyMessage: /不同上游文档|拒绝解析/ });
  // code 型引用 + 定位指向不同受治理文档 → 冲突失败
  F.writeFileEnsured(path.join(root, tcRel), tcReviewedRaw);
  {
    const res = assertFail('code+loc-mismatch', 'MOD-AUTH', tcRel, { forbid: ['账户模块测试用例集'], verifyMessage: /不同上游文档|拒绝解析/ });
    assert.ok(res.built.includes('TASK-AUTH'), '失败任务保持原文未写入生成区');
  }

  // 合法路径型/等价路径匹配同一受治理文档
  assertPass('path-ref+loc-same-MOD', modRel, modRel);
  assertPass('filename-ref+loc-MOD', path.basename(modRel), modRel);
  assertPass('relative-task-path-ref+loc-MOD', '../requirements/auth/auth-mod.md', modRel);
  assertPass('code-ref+loc-same-MOD', 'MOD-AUTH', modRel);
  assertPass('TC-path-ref+loc-same', tcRel, tcRel);
  assertPass('TC-filename-ref+loc-same', path.basename(tcRel), tcRel);
  assertPass('TC-relative-task-path-ref+loc-same', '../testing/auth/auth-test-cases.md', tcRel);

  // TC 编号型引用：显式真实路径通过；空/— 定位按编号回退通过；显式错配拒绝
  assertPass('TC-id+explicit-real-path', 'TC-AUTH-01-001', tcRel);
  assertPass('TC-id+em-dash-loc-fallback', 'TC-AUTH-01-001', '—');
  assertPass('TC-id+empty-loc-fallback', 'TC-AUTH-01-001', '');
  assertFail('TC-id+wrong-loc', 'TC-AUTH-01-001', modRel, { forbid: ['账户模块测试用例集'] });

  // 旧切片篡改：合法 build 后在生成区内追加文本，verify 必须拒绝
  {
    const t = makeTask(tcRel, tcRel);
    let r = F.runCli(root, ['docpack', 'build', '--path', t.rel, '--json']);
    assert.equal(r.code, 0, `合法 TC 路径引用 build 应通过：${JSON.stringify(r.json)}`);
    const built = fs.readFileSync(path.join(root, t.rel), 'utf8');
    assert.ok(built.includes('<!-- ctx:end -->'), '生成区应含 ctx:end 标记');
    const tampered = built.replace('<!-- ctx:end -->', 'TAMPERED_SLICE_TEXT_R6\n<!-- ctx:end -->');
    fs.writeFileSync(path.join(root, t.rel), tampered, 'utf8');
    r = F.runCli(root, ['docpack', 'verify', '--path', t.rel, '--json']);
    assert.notEqual(r.code, 0, '篡改生成区切片后 verify 必须失败');
    assert.ok((r.json?.findings || []).some(f => f.rule_id === 'TASK-SLICE-SET-MATCH'), JSON.stringify(r.json?.findings));
  }
});

test('R6-F2-JUNIT-SANITIZE: 统一清洗注释/CDATA/PI/DOCTYPE；PI 伪 testcase 不计数；文本内 <failure> 不误报；真实坏标签仍拒', () => {
  const sha = 'abcdef1234567890abcdef1234567890abcdef12';
  const mkSuite = (inner, root = 'testsuite') => root === 'testsuite'
    ? `<testsuite name="S" commit="${sha}" ci="true">${inner}</testsuite>`
    : `<testsuites><testsuite name="S" commit="${sha}" ci="true">${inner}</testsuite></testsuites>`;
  const cases = {
    good: mkSuite('<testcase classname="c" name="t"/>'),
    piFake: mkSuite('<?pi <testcase classname="c" name="fake"/> ?>'),
    piFakeInTestsuites: mkSuite('<?pi <testcase classname="c" name="fake"/> ?>', 'testsuites'),
    piTestsuitesOnly: `<testsuites><?pi <testcase name="fake"/>?></testsuites>`,
    xmlDeclFake: `<?xml version="1.0"?><?x <testcase name="f"/>?><testsuite name="S" commit="${sha}" ci="true"></testsuite>`,
    selfClosingFake: `<testsuite name="S" commit="${sha}" ci="true"><?pi <testcase name="fake"/>?></testsuite>`,
    cdataFailureText: mkSuite('<testcase classname="c" name="t"/><system-out><![CDATA[log line <failure> is only text]]></system-out>'),
    commentFailureText: mkSuite('<testcase classname="c" name="t"/><!-- note: <failure> in comment -->'),
    piFailureText: mkSuite('<testcase classname="c" name="t"/><?pi <failure/> ?>'),
    attrLtGt: `<testsuite name="x < 1 > 0" commit="${sha}" ci="true"><testcase name="a > b" classname="c"/></testsuite>`,
    singleQuote: `<testsuite name='S' commit='${sha}' ci='true'><testcase name='t' classname='c'/></testsuite>`,
    multiPrefix: mkSuite('<testcase name="t"><a:b:failure/></testcase>'),
    leadColon: mkSuite('<testcase name="t"><:failure/></testcase>'),
    multiSkipped: mkSuite('<testcase name="t"><a:b:skipped/></testcase>'),
    multiError: mkSuite('<testcase name="t"><a:b:error/></testcase>'),
  };
  const invalidCases = new Set(['piFake', 'piFakeInTestsuites', 'piTestsuitesOnly', 'xmlDeclFake', 'selfClosingFake', 'multiPrefix', 'leadColon', 'multiSkipped', 'multiError']);
  const fakeCaseKeys = new Set(['piFake', 'piFakeInTestsuites', 'piTestsuitesOnly', 'xmlDeclFake', 'selfClosingFake']);
  const evRoot = F.trackDir(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-r6-junit2-')));
  const evDir = path.join(evRoot, '.sdlc/evidence');
  fs.mkdirSync(evDir, { recursive: true });
  for (const [k, xml] of Object.entries(cases)) fs.writeFileSync(path.join(evDir, k + '.xml'), xml, 'utf8');
  // parseJUnitXml：PI/XML 声明伪 testcase 一律 0 cases；真实坏标签 1 case passed=false
  for (const k of fakeCaseKeys) assert.equal(LIB.parseJUnitXml(cases[k]).length, 0, `${k} 不得解析出 testcase`);
  for (const k of ['multiPrefix', 'leadColon', 'multiSkipped', 'multiError']) {
    const c = LIB.parseJUnitXml(cases[k]);
    assert.equal(c.length, 1, `${k} 应解析 1 个 testcase`);
    assert.equal(c[0].passed, false, `${k} 应判失败`);
  }
  for (const k of ['cdataFailureText', 'commentFailureText', 'piFailureText', 'attrLtGt', 'singleQuote', 'good']) {
    const c = LIB.parseJUnitXml(cases[k]);
    assert.equal(c.length, 1, `${k} 应解析 1 个 testcase`);
    assert.equal(c[0].passed, true, `${k} 文本内 <failure> 不得误判失败`);
  }
  // inspectJunitEvidence 仅列正常/文本含 <failure> 的合法证据
  const expectedValid = ['attrLtGt.xml', 'cdataFailureText.xml', 'commentFailureText.xml', 'good.xml', 'piFailureText.xml', 'singleQuote.xml'];
  const ev = LIB.inspectJunitEvidence(evRoot, '.sdlc/evidence', { requireProvenance: true, expectedCommit: sha, requireCi: true });
  assert.deepEqual(ev.valid, expectedValid, `inspectJunitEvidence valid 不符：${JSON.stringify(ev)}`);
  for (const k of fakeCaseKeys) assert.equal(ev.valid.includes(k + '.xml'), false, `${k} 不得列 valid`);
  // lint --junit 与 inspect 同口径
  const base = F.getUnitBase();
  const lint = (file) => F.runCli(base.root, ['lint', '--path', base.rels.PRD, '--junit', path.join(evDir, file), '--require-provenance', '--require-ci', '--commit', sha, '--json']);
  for (const k of Object.keys(cases)) {
    const r = lint(k + '.xml');
    if (invalidCases.has(k)) {
      assert.equal(r.code, 1, `${k} lint 必须失败`);
      assert.ok((r.json?.findings || []).some(f => f.rule_id === 'TRACE-COVERAGE-JUNIT'), `${k}: ${JSON.stringify(r.json?.findings)}`);
      if (fakeCaseKeys.has(k)) {
        assert.ok((r.json?.findings || []).some(f => f.rule_id === 'TRACE-COVERAGE-JUNIT' && /无 testcase|无法解析/.test(String(f.message))), `${k} 应报无 testcase/解析失败：${JSON.stringify(r.json?.findings)}`);
      }
    } else {
      assert.equal(r.code, 0, `${k} 合法 JUnit 应通过 lint：${JSON.stringify(r.json?.findings)}`);
    }
  }
});

test('R6-F3-CLI-RAW-PATHS: CLI --files 保留首尾空白；converge/exec scope 均拦截非法空白路径，正常路径通过', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-r6-f3-' });
  const taskRel = 'docs/tasks/auth-task-06-31-whitespace.md';
  const taskRaw = [
    '---', 'code: TASK-AUTH-06-31', 'status: effective', 'template_version: v2.1', 'author: Li', 'title: 空白路径绕过',
    '所属特性: 紧急例外补偿评审', '所属模块: 紧急例外补偿评审',
    'write_scope:', '  - "src/allowed/**"', 'doc_scope:', '  - "docs/tasks/**"',
    'allowed_commands:', '  - npm run build', 'denied_actions:', '  - production-deploy',
    'environment: local-dev-container', 'blocked_by: []',
    '---', '', '# 空白路径绕过', '', '## 5. 实现约束（A 编写）', '',
    '<!-- table:write-scope -->', '', '| 允许写入路径（glob） | 说明 |', '| --- | --- |', '| src/allowed/** | 写域 |', '',
  ].join('\n');
  F.writeFileEnsured(path.join(root, taskRel), taskRaw);
  const git = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  for (const args of [['init', '-q'], ['config', 'user.email', 't@local'], ['config', 'user.name', 't'], ['add', '-A'], ['commit', '-q', '-m', 'base']]) {
    const g = git(args);
    assert.equal(g.status, 0, `git ${args.join(' ')} failed: ${g.stderr || g.stdout}`);
  }
  // 正常路径：CLI converge / exec scope 均通过
  F.writeFileEnsured(path.join(root, 'src/allowed/ok.test.ts'), 'export const ok = 1;\n');
  let r = F.runCli(root, ['converge', '--file', taskRel, '--files', 'src/allowed/ok.test.ts', '--json']);
  assert.equal(r.code, 0, `正常 converge --files 应通过：${JSON.stringify(r.json)}`);
  r = F.runCli(root, ['exec', 'scope', '--task', 'TASK-AUTH-06-31', '--files', 'src/allowed/ok.test.ts', '--json']);
  assert.equal(r.code, 0, `正常 exec scope --files 应通过：${JSON.stringify(r.json?.findings)}`);

  // 前导空格文件：CLI converge --files / 默认 git status / exec --files 均保留并拦截
  const leading = ' src/allowed/evil.ts';
  const trailing = 'src/allowed/evil.ts ';
  F.writeFileEnsured(path.join(root, leading), 'export const evil = 1;\n');
  r = F.runCli(root, ['converge', '--file', taskRel, '--files', leading, '--json']);
  assert.equal(r.code, 1, 'CLI converge --files 前导空格路径必须 exit 1');
  assert.ok((r.json?.changed_files || []).includes(leading), `converge 应保留前导空格路径：${JSON.stringify(r.json?.changed_files)}`);
  assert.ok((r.json?.gaps || []).some(g => g.class === 'unrequested' && String(g.item).includes(leading)), `converge 应报未授权路径：${JSON.stringify(r.json?.gaps)}`);
  r = F.runCli(root, ['converge', '--file', taskRel, '--files', trailing, '--json']);
  assert.equal(r.code, 1, 'CLI converge --files 尾随空格路径必须 exit 1');
  assert.ok((r.json?.changed_files || []).includes(trailing), `converge 应保留尾随空格路径：${JSON.stringify(r.json?.changed_files)}`);
  assert.ok((r.json?.gaps || []).some(g => g.class === 'unrequested' && String(g.item).includes(trailing)), `converge 应报尾随空格未授权路径：${JSON.stringify(r.json?.gaps)}`);
  r = F.runCli(root, ['converge', '--file', taskRel, '--json']);
  assert.equal(r.code, 1, 'CLI converge 默认 git status 必须拦截前导空格文件');
  assert.ok((r.json?.gaps || []).some(g => g.class === 'unrequested' && String(g.item).includes(leading)), JSON.stringify(r.json?.gaps));

  // 删除磁盘上的前导空格文件后，CLI exec scope --files 仍必须保留原始参数并拦截（不可 trim 成允许路径）
  fs.rmSync(path.join(root, leading), { force: true });
  r = F.runCli(root, ['exec', 'scope', '--task', 'TASK-AUTH-06-31', '--files', leading, '--json']);
  assert.equal(r.code, 1, 'CLI exec scope --files 前导空格路径必须 exit 1');
  assert.ok((r.json?.findings || []).some(f => f.rule_id === 'EXEC-SCOPE-GATE' && String(f.message).includes(leading)), JSON.stringify(r.json?.findings));
  r = F.runCli(root, ['exec', 'scope', '--task', 'TASK-AUTH-06-31', '--files', trailing, '--json']);
  assert.equal(r.code, 1, 'CLI exec scope --files 尾随空格路径必须 exit 1');
  assert.ok((r.json?.findings || []).some(f => f.rule_id === 'EXEC-SCOPE-GATE' && String(f.message).includes(trailing)), JSON.stringify(r.json?.findings));
});

test('R6-F4-CHECKDIFF-Z: check-diff 使用 -z 原样解析，非 ASCII/空白路径 docs/*.md 不被静默跳过', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-r6-f4-' });
  const rel = 'docs/notes/中文 笔记.md';
  const git = (args) => {
    const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    assert.equal(r.status, 0, `git ${args.join(' ')} failed: ${r.stderr || r.stdout}`);
    return (r.stdout || '').trim();
  };
  git('init -q'.split(' '));
  git(['config', 'user.email', 't@local']); git(['config', 'user.name', 't']);
  git(['add', '-A']); git(['commit', '-q', '-m', 'base']);
  F.writeFileEnsured(path.join(root, rel), '# 中文笔记\n\n未被跟踪的中文空白路径文档。\n');
  // untracked 路径（ls-files --others -z）
  let res = LIB.runCheckDiff({ repoRoot: root });
  assert.ok(Array.isArray(res.extra.changedFiles) && res.extra.changedFiles.includes(rel), `changedFiles 应含中文空白路径：${JSON.stringify(res.extra)}`);
  assert.equal(res.extra.incrementalScopeCount, 1, `中文路径 docs/*.md 应计入增量范围：${JSON.stringify(res.extra)}`);
  assert.equal(res.extra.skippedReason, undefined, '不得误判 no-governed-markdown-changes');
  // 提交后修改，--base diff -z 同样计入
  git(['add', '--', rel]); git(['commit', '-q', '-m', 'add zh note']);
  const baseSha = git(['rev-parse', 'HEAD']);
  fs.writeFileSync(path.join(root, rel), '# 中文笔记\n\n已修改内容。\n', 'utf8');
  res = LIB.runCheckDiff({ repoRoot: root, base: baseSha });
  assert.ok(res.extra.changedFiles.includes(rel), `--base changedFiles 应含中文空白路径：${JSON.stringify(res.extra)}`);
  assert.equal(res.extra.incrementalScopeCount, 1, `--base 中文路径应计入增量范围：${JSON.stringify(res.extra)}`);
  assert.equal(res.extra.skippedReason, undefined, '--base 不得误判 no-governed-markdown-changes');
});

test('R7-F1-JUNIT-LEXICAL: 原始 XML 词法/良构校验；split-tag/注释属性/DOCTYPE 吞标签拒绝；合法 DOCTYPE 内部子集通过；注释/CDATA/PI 文本 failure 不误报', () => {
  const sha = 'abcdef1234567890abcdef1234567890abcdef12';
  const S = (inner) => `<testsuite name="S" commit="${sha}" ci="true">${inner}</testsuite>`;
  const positive = {
    good: S('<testcase classname="c" name="t"/>'),
    doctypeSubset: `<!DOCTYPE testsuite [ <!ELEMENT testsuite ANY> ]><testsuite name="S" commit="${sha}" ci="true"><testcase name="t"/></testsuite>`,
    doctypeSimple: `<!DOCTYPE testsuite><testsuite name="S" commit="${sha}" ci="true"><testcase name="t"/></testsuite>`,
    cdataFailureText: S('<testcase name="t"/><system-out><![CDATA[log <failure> <error> <skipped> text]]></system-out>'),
    commentFailureText: S('<testcase name="t"/><!-- <failure/> <error/> <skipped/> -->'),
    piFailureText: S('<testcase name="t"/><?pi <failure/> ?>'),
    attrQuoted: `<testsuite name="x < 1 > 0" commit="${sha}" ci="true"><testcase name="a > b" classname="c"/></testsuite>`,
    singleQuote: `<testsuite name='S' commit='${sha}' ci='true'><testcase name='t' classname='c'/></testsuite>`,
    piAfterRoot: S('<testcase name="t"/>') + '<?pi <testcase name="fake"/> ?>',
    prologMisc: `<?xml version="1.0"?><!-- <testcase name="fake"/> --><?pi <failure/> ?><testsuite name="S" commit="${sha}" ci="true"><testcase name="t"/></testsuite>`,
  };
  const malformed = {
    splitTagPi: S('<test<?p?>case classname="c" name="t"/>'),
    splitTagComment: S('<test<!-- -->case classname="c" name="t"/>'),
    splitTagCdata: S('<test<![CDATA[]]>case classname="c" name="t"/>'),
    commentInsideSuiteName: `<testsuite name="S" commit="${sha}" ci="true"<!-- -->><testcase name="t"/></testsuite>`,
    splitCloseTagPi: S('<testcase name="t"<?p?>></testcase>'),
    hideFailDoctype: S('<testcase name="t"><!DOCTYPE x <failure message="m"/></testcase>'),
    hideFailDoctypeTwo: S('<testcase name="t"><!DOCTYPE x <failure/><!DOCTYPE y <error/></testcase>'),
    hideFailCommentSplit: S('<testcase name="t"><fail<!-- -->ure/></testcase>'),
    commentInAttr: `<testsuite name="a<!-- -->b" commit="${sha}" ci="true"><testcase name="t"/></testsuite>`,
    doctypeInAttr: `<testsuite name="a<!DOCTYPE x >b" commit="${sha}" ci="true"><testcase name="t"/></testsuite>`,
    doctypeAfterRoot: `<testsuite name="S" commit="${sha}" ci="true"><testcase name="t"/></testsuite><!DOCTYPE testsuite>`,
    duplicateDoctype: `<!DOCTYPE testsuite><!DOCTYPE testsuite><testsuite name="S" commit="${sha}" ci="true"><testcase name="t"/></testsuite>`,
    unclosedDoctype: `<!DOCTYPE testsuite [ <!ELEMENT testsuite ANY> <testsuite name="S" commit="${sha}" ci="true"><testcase name="t"/></testsuite>`,
    cdataOutsideRoot: `<![CDATA[x]]><testsuite name="S" commit="${sha}" ci="true"><testcase name="t"/></testsuite>`,
    unclosedComment: S('<!-- <testcase name="t"/>'),
    unclosedPi: S('<?pi <testcase name="t"/>'),
    unclosedCdata: S('<![CDATA[ <testcase name="t"/>'),
    commentFake: S('<!-- <testcase name="t"/> -->'),
    attrFake: `<testsuite name="<testcase x>" commit="${sha}" ci="true"></testsuite>`,
    selfCloseOnly: `<testsuite name="S" commit="${sha}" ci="true"/>`,
    piFake: S('<?pi <testcase classname="c" name="fake"/> ?>'),
    xmlDeclFake: `<?xml version="1.0"?><?x <testcase name="f"/>?><testsuite name="S" commit="${sha}" ci="true"></testsuite>`,
    selfClosingFake: `<testsuite name="S" commit="${sha}" ci="true"><?pi <testcase name="fake"/>?></testsuite>`,
  };
  const badTags = {
    realMultiFailure: S('<testcase name="t"><a:b:failure/></testcase>'),
    realLeadColon: S('<testcase name="t"><:failure/></testcase>'),
    realMultiSkipped: S('<testcase name="t"><a:b:skipped/></testcase>'),
    realMultiError: S('<testcase name="t"><a:b:error/></testcase>'),
  };

  // 词法/结构接口直接断言
  for (const [k, xml] of Object.entries(positive)) {
    assert.equal(LIB.scanXmlDocument(xml).ok, true, `${k} scanXmlDocument 应通过：${JSON.stringify(LIB.scanXmlDocument(xml).reason)}`);
    assert.equal(LIB.validateJunitEvidenceXml(xml).ok, true, `${k} validateJunitEvidenceXml 应通过：${LIB.validateJunitEvidenceXml(xml).reason}`);
    const cs = LIB.parseJUnitXml(xml);
    assert.equal(cs.length, 1, `${k} 应解析 1 个 testcase`);
    assert.equal(cs[0].passed, true, `${k} 应 passed=true`);
  }
  for (const k of ['cdataFailureText', 'commentFailureText', 'piFailureText', 'prologMisc']) {
    assert.deepEqual(LIB.junitBadTags(positive[k]), [], `${k} 注释/CDATA/PI 文本中的 failure 不得被识别为坏标签`);
  }
  const wellFormedNoCase = new Set(['commentFake', 'attrFake', 'selfCloseOnly', 'piFake', 'xmlDeclFake', 'selfClosingFake']);
  for (const [k, xml] of Object.entries(malformed)) {
    assert.equal(LIB.scanXmlDocument(xml).ok, wellFormedNoCase.has(k), `${k} scanXmlDocument 结果不符`);
    assert.equal(LIB.validateJunitEvidenceXml(xml).ok, false, `${k} validateJunitEvidenceXml 必须拒绝`);
    assert.equal(LIB.parseJUnitXml(xml).length, 0, `${k} parseJUnitXml 不得产生 testcase`);
  }
  for (const [k, xml] of Object.entries(badTags)) {
    assert.equal(LIB.validateJunitEvidenceXml(xml).ok, false, `${k} 坏标签必须拒绝`);
    const cs = LIB.parseJUnitXml(xml);
    assert.equal(cs.length, 1, `${k} 应解析 1 个 testcase`);
    assert.equal(cs[0].passed, false, `${k} 应 passed=false`);
    assert.ok(LIB.junitBadTags(xml).length > 0, `${k} junitBadTags 应命中原生坏标签`);
  }

  // inspectJunitEvidence 与 lint --junit 同口径
  const evRoot = F.trackDir(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-r7-junit-lex-')));
  const evDir = path.join(evRoot, '.sdlc/evidence');
  fs.mkdirSync(evDir, { recursive: true });
  const all = { ...positive, ...malformed, ...badTags };
  for (const [k, xml] of Object.entries(all)) fs.writeFileSync(path.join(evDir, k + '.xml'), xml, 'utf8');
  const ev = LIB.inspectJunitEvidence(evRoot, '.sdlc/evidence', { requireProvenance: true, expectedCommit: sha, requireCi: true });
  assert.deepEqual(ev.valid, Object.keys(positive).map(k => k + '.xml').sort(), `inspectJunitEvidence valid 名单不符：${JSON.stringify(ev)}`);
  const base = F.getUnitBase();
  const lint = (file) => F.runCli(base.root, ['lint', '--path', base.rels.PRD, '--junit', path.join(evDir, file), '--require-provenance', '--require-ci', '--commit', sha, '--json']);
  for (const k of Object.keys(positive)) {
    const r = lint(k + '.xml');
    assert.equal(r.code, 0, `${k} lint 应通过：${JSON.stringify(r.json?.findings)}`);
  }
  for (const k of [...Object.keys(malformed), ...Object.keys(badTags)]) {
    const r = lint(k + '.xml');
    assert.equal(r.code, 1, `${k} lint 必须失败`);
    assert.ok((r.json?.findings || []).some(f => f.rule_id === 'TRACE-COVERAGE-JUNIT'), `${k}: ${JSON.stringify(r.json?.findings)}`);
  }
});
