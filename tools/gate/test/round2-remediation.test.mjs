/**
 * 第二轮整改回归测试（Agent D）：
 *  - EXEC scope 全量变更集（git rename 双侧 / --base 未跟踪 / --files 不遮蔽）
 *  - 例外记录统一安全模型（EX-YYYY-NNN、签名载荷控制字段、目标哈希/补偿任务校验、策略票）
 *  - G5 DELIVERY 防伪造（state/result/request/prompt/card 哈希链）
 *  - 评审状态机（self_review_failed、非签发类型 review-status 与 accept 文案）
 *  - TC docpack verify / G3 effectiveDocs 锁定语义
 *  - lint --junit 缺值与 --commit provenance 触发
 *  - validateConstitution 不误杀合法（例：/ <IE11>）原则
 *  - CLI help awaiting_human_review 与 review 契约状态同步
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
};
const PUB = (id) => JSON.stringify(KEYS[id].publicKey.export({ type: 'spki', format: 'pem' }));
const signPayload = (id, payload) => crypto.sign(null, Buffer.from(payload, 'utf8'), KEYS[id].privateKey).toString('base64');
const sha256File = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

function strictRepo(prefix = 'sdlc-r2-') {
  const root = F.initKitSandbox({ prefix });
  F.writeOwnersAndRoles(root);
  fs.writeFileSync(path.join(root, '.sdlc/actors.yaml'), [
    'actors:',
    '  - id: licon', '    kind: human', '    name: 李聪', '    roles: [R1, R10]', '    signer_for: [PRD, MOD, FEAT, TD, ADR, TP, TR, ITER, RELEASE, RUNBOOK, DELIVERY]', `    public_key: ${PUB('licon')}`, '    active: true',
    '  - id: wangfang', '    kind: human', '    name: 王芳', '    roles: [R1, R10]', '    signer_for: [PRD, MOD, FEAT, TD, ADR, TP, TR, ITER, RELEASE, RUNBOOK, DELIVERY]', `    public_key: ${PUB('wangfang')}`, '    active: true',
    '  - id: r6human', '    kind: human', '    name: 开发负责人', '    roles: [R6]', '    signer_for: [TASK, DELIVERY]', `    public_key: ${PUB('r6human')}`, '    active: true',
    '  - id: r7human', '    kind: human', '    name: 测试负责人', '    roles: [R7]', '    signer_for: [TP, TR]', `    public_key: ${PUB('r7human')}`, '    active: true', '',
  ].join('\n'));
  fs.writeFileSync(path.join(root, '.sdlc/config.yaml'), 'strict: true\naudit_anchor: not_configured\naudit_anchor_reason: "round2 test fixture anchor waiver"\n');
  fs.writeFileSync(path.join(root, '.sdlc/constitution.yaml'), 'project: SDLC 测试项目\nprinciples:\n  - 人类负责关键评审与签发，Agent 不得签发。\n');
  fs.writeFileSync(path.join(root, '.sdlc/runners.yaml'), 'active_adapter: ""\nrunners: []\n');
  return root;
}

function git(root, args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr || r.stdout}`);
  return (r.stdout || '').trim();
}

function makeCriticResult(req, rel) {
  return {
    schema_version: 'critic-result/v2.1', request_id: req.request_id, target_hash: req.target_hash,
    prompt_sha256: req.prompt_sha256, reviewer_kind: 'external_agent', reviewer_run_id: 'r2-critic-run-001', session_id: 'r2-critic-session-002',
    verdict: 'accept', axes: { spec_compliance: 'pass', code_quality: 'pass' },
    rubric_scores: ['RD-01','RD-02','RD-03','RD-04','RD-05','RD-06','RD-07','RD-08','RD-09','RD-10','RD-11','RD-12'].map(id => ({ id, score: 4, passed: true, reason: '满足可读性要求。' })),
    items: (LIB.RUBRICS || []).map(r => ({ rule_id: r.id, subject_id: `${req.target_code || req.target} §1`, verdict: 'pass', severity: 'P2', evidence: [{ file: rel, anchor: '§1' }], reason: '独立核对一致。' })),
    findings: [], evidence: [{ kind: '静态核验', file: rel, anchor: '全文', detail: '结构与证据完整。' }],
    isolation_attestation: { fresh_context: true, read_only_sandbox: true, separate_workspace: true, verifiable_session_id: true },
    human_attestation: { attested_by: 'wangfang', attested_at: new Date().toISOString() },
  };
}

test('R2-SCOPE-COMPLETE: git rename 源路径、--base 未跟踪与 --files 隐藏改动均纳入 EXEC scope，合法改动通过', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-r2-scope-' });
  const taskRel = 'docs/tasks/auth-task-09-09-scope.md';
  F.writeFileEnsured(path.join(root, taskRel), [
    '---', 'code: TASK-AUTH-09-09', 'status: effective', 'template_version: v2.1', 'author: 李聪', 'title: 写域完整收集',
    '所属特性: 紧急例外补偿评审（无关联特性）', '所属模块: 紧急例外补偿评审（无关联模块）',
    'write_scope:', '  - "src/allowed/**"', 'doc_scope:', '  - "docs/tasks/**"',
    'allowed_commands:', '  - npm test', 'denied_actions:', '  - production-deploy',
    'environment: local-dev-container', 'blocked_by: []',
    '---', '', '# 写域完整收集', '', '## 5. 实现约束（A 编写）', '',
    '<!-- table:write-scope -->', '', '| 允许写入路径（glob） | 说明 |', '| --- | --- |', '| src/allowed/** | 测试写域 |', '',
  ].join('\n'));
  F.writeFileEnsured(path.join(root, 'contracts/protected.md'), 'protected baseline\n');
  F.writeFileEnsured(path.join(root, 'src/allowed/keep.ts'), 'export const keep = 1;\n');
  git(root, ['init', '-q']);
  git(root, ['config', 'user.email', 't@local']);
  git(root, ['config', 'user.name', 't']);
  git(root, ['add', '-A']);
  git(root, ['commit', '-q', '-m', 'base']);
  const baseSha = git(root, ['rev-parse', 'HEAD']);
  const ctx = () => LIB.buildRepoContext({ repoRoot: root });
  const issues = (findings) => findings.filter(f => f.rule_id === 'EXEC-SCOPE-GATE');

  let findings = LIB.runScopeGateRules(ctx(), { taskCode: 'TASK-AUTH-09-09' });
  assert.deepEqual(issues(findings), [], `干净基线不应误报：${JSON.stringify(findings)}`);

  // git mv 受保护文件到写域：改名源路径（contracts/protected.md）必须被拦截
  git(root, ['mv', 'contracts/protected.md', 'src/allowed/stolen.md']);
  findings = LIB.runScopeGateRules(ctx(), { taskCode: 'TASK-AUTH-09-09' });
  assert.ok(findings.some(f => f.rule_id === 'EXEC-SCOPE-GATE' && f.message.includes('contracts/protected.md')),
    `git mv 受保护文件源路径未被拦截：${JSON.stringify(findings)}`);
  // --base diff 的 rename 双侧同样必须拦截（提交 rename 后与 base 比较）
  git(root, ['commit', '-q', '-m', 'rename protected']);
  findings = LIB.runScopeGateRules(ctx(), { taskCode: 'TASK-AUTH-09-09', base: baseSha });
  assert.ok(findings.some(f => f.rule_id === 'EXEC-SCOPE-GATE' && f.message.includes('contracts/protected.md')),
    `--base rename 源路径未被拦截：${JSON.stringify(findings)}`);
  git(root, ['reset', '--hard', '-q', baseSha]);
  git(root, ['clean', '-fd', '-q']);

  // --base 合并工作区未跟踪文件（含受保护 .sdlc/mcp-trust.json 与越界文件）
  F.writeFileEnsured(path.join(root, '.sdlc/mcp-trust.json'), '{"keys":{}}\n');
  F.writeFileEnsured(path.join(root, 'src/other/out.ts'), 'export const out = 1;\n');
  findings = LIB.runScopeGateRules(ctx(), { taskCode: 'TASK-AUTH-09-09', base: 'HEAD', changedFiles: ['src/allowed/keep.ts'] });
  assert.ok(findings.some(f => f.rule_id === 'EXEC-SCOPE-GATE' && f.message.includes('.sdlc/mcp-trust.json') && /禁改区/.test(f.message)),
    `--base 下未跟踪受保护文件未被拦截：${JSON.stringify(findings)}`);
  assert.ok(findings.some(f => f.rule_id === 'EXEC-SCOPE-GATE' && f.message.includes('src/other/out.ts')),
    `--base 下未跟踪越界文件未被拦截：${JSON.stringify(findings)}`);

  // --files 不能遮蔽工作区未列出的越界/受保护改动
  findings = LIB.runScopeGateRules(ctx(), { taskCode: 'TASK-AUTH-09-09', changedFiles: ['src/allowed/keep.ts'] });
  assert.ok(findings.some(f => f.rule_id === 'EXEC-SCOPE-GATE' && f.message.includes('src/other/out.ts')),
    `--files 遮蔽了未列出的越界文件：${JSON.stringify(findings)}`);
  assert.ok(findings.some(f => f.rule_id === 'EXEC-SCOPE-GATE' && f.message.includes('.sdlc/mcp-trust.json')),
    `--files 遮蔽了未列出的受保护文件：${JSON.stringify(findings)}`);

  // 清理越界与受保护改动后：合法写域改动 + 合法新工具产物均不应误报
  fs.rmSync(path.join(root, 'src/other/out.ts'), { force: true });
  fs.rmSync(path.join(root, '.sdlc/mcp-trust.json'), { force: true });
  F.writeFileEnsured(path.join(root, 'src/allowed/new.ts'), 'export const n = 2;\n');
  F.writeFileEnsured(path.join(root, '.sdlc/evidence/ok.xml'), '<testsuite name="s"><testcase name="t"/></testsuite>\n');
  findings = LIB.runScopeGateRules(ctx(), { taskCode: 'TASK-AUTH-09-09', changedFiles: ['src/allowed/new.ts'] });
  assert.deepEqual(issues(findings), [], `合法改动不应误报：${JSON.stringify(findings)}`);

  // 工作区跟踪文件越界修改（未传 --files）仍被拦截
  git(root, ['add', 'src/allowed/new.ts']);
  git(root, ['commit', '-q', '-m', 'allowed']);
  const allowedSha = git(root, ['rev-parse', 'HEAD']);
  F.writeFileEnsured(path.join(root, 'contracts/protected.md'), 'changed\n');
  findings = LIB.runScopeGateRules(ctx(), { taskCode: 'TASK-AUTH-09-09', base: allowedSha });
  assert.ok(findings.some(f => f.rule_id === 'EXEC-SCOPE-GATE' && f.message.includes('contracts/protected.md')), JSON.stringify(findings));
});

function createSignedException(root, docRel, opts = {}) {
  const expires = opts.expires || new Date(Date.now() + 2 * 86400000).toISOString();
  const comp = opts.comp || new Date(Date.now() + 3 * 86400000).toISOString();
  const createdAt = opts.createdAt || new Date().toISOString();
  const id = opts.id || `EX-${THIS_YEAR}-101`;
  const taskCode = opts.taskCode || 'TASK-EX-02-01';
  const reason = opts.reason || '生产阻断缺陷紧急放行';
  const payloadArgs = [
    'exception-payload', '--file', docRel, '--actor', 'licon', '--expires', expires,
    '--compensating-review', comp, '--reason', reason, '--id', id, '--task-code', taskCode, '--created-at', createdAt,
  ];
  if (opts.allowEffective) payloadArgs.push('--allow-effective');
  payloadArgs.push('--json');
  let r = F.runCli(root, payloadArgs);
  assert.equal(r.code, 0, `exception-payload 失败：${JSON.stringify(r.json)}`);
  const sig = signPayload('licon', r.json.payload);
  const createArgs = [
    'exception', 'create', '--file', docRel, '--actor', 'licon', '--expires', expires,
    '--compensating-review', comp, '--reason', reason, '--id', id, '--task-code', taskCode,
    '--created-at', createdAt, '--signature', sig, '--json',
  ];
  if (opts.allowEffective) createArgs.push('--allow-effective');
  r = F.runCli(root, createArgs);
  return { create: r, payload: r.json?.payload, payloadRes: null };
}

test('R2-EXCEPTION-SECURITY: EX-YYYY-NNN 统一、签名绑定控制字段、目标哈希/补偿任务校验、补偿 TASK lint+docpack 双通过', () => {
  const root = strictRepo('sdlc-r2-ex-');
  const doc = F.writeDoc(root, 'PRD');
  const expires = new Date(Date.now() + 2 * 86400000).toISOString();
  const comp = new Date(Date.now() + 3 * 86400000).toISOString();
  const id = `EX-${THIS_YEAR}-101`;
  const payloadRes = F.runCli(root, [
    'exception-payload', '--file', doc.rel, '--actor', 'licon', '--expires', expires,
    '--compensating-review', comp, '--reason', '生产阻断缺陷紧急放行', '--id', id,
    '--task-code', 'TASK-EX-02-01', '--created-at', new Date().toISOString(), '--allow-effective', '--json',
  ]);
  assert.equal(payloadRes.code, 0, JSON.stringify(payloadRes.json));
  assert.equal(payloadRes.json.exception_id, id);
  assert.equal(payloadRes.json.allow_effective, true);
  assert.match(payloadRes.json.payload, /^SDLC-EXCEPTION-v2\n/);
  const sig = signPayload('licon', payloadRes.json.payload);
  const create = F.runCli(root, [
    'exception', 'create', '--file', doc.rel, '--actor', 'licon', '--expires', expires,
    '--compensating-review', comp, '--reason', '生产阻断缺陷紧急放行', '--id', payloadRes.json.exception_id,
    '--task-code', payloadRes.json.compensating_task_code, '--created-at', payloadRes.json.created_at,
    '--allow-effective', '--signature', sig, '--json',
  ]);
  assert.equal(create.code, 0, JSON.stringify(create.json));
  const rec = create.json.exception;
  assert.match(rec.exception_id, /^EX-\d{4}-\d{3}$/);
  assert.equal(rec.allow_effective, true);
  assert.equal(rec.status, 'active');
  assert.equal(rec.compensating_task, 'docs/tasks/ex/ex-task-02-01-compensating-review.md');
  const taskRel = create.json.compensating_task_path;
  const recRel = create.json.record_path;
  assert.equal(LIB.validateExceptionRecord(root, rec).ok, true);
  assert.equal(LIB.isExceptionUsable(root, id).ok, true);
  assert.equal(F.runCli(root, ['exception', 'verify', '--json']).code, 0);
  // 补偿 TASK：lint + docpack verify（目标 draft）
  let r = F.runCli(root, ['lint', '--path', taskRel, '--json']);
  assert.equal(r.code, 0, `补偿 TASK lint 失败：${JSON.stringify(r.json?.findings)}`);
  r = F.runCli(root, ['docpack', 'verify', '--path', taskRel, '--json']);
  assert.equal(r.code, 0, `补偿 TASK docpack verify 失败：${JSON.stringify(r.json?.findings)}`);
  // 目标文档翻为 effective（status 不参与内容哈希，file_sha256 不变）后仍须通过 lint + docpack verify + verify
  const targetAbs = path.join(root, doc.rel);
  const originalRaw = fs.readFileSync(targetAbs, 'utf8');
  const taskRawBeforeFlip = fs.readFileSync(path.join(root, taskRel), 'utf8');
  fs.writeFileSync(targetAbs, F.setFrontmatterField(originalRaw, 'status', 'effective'));
  r = F.runCli(root, ['docpack', 'verify', '--path', taskRel, '--json']);
  assert.equal(r.code, 0, `目标 effective 后补偿 TASK docpack verify 失败：${JSON.stringify(r.json?.findings)}`);
  r = F.runCli(root, ['docpack', 'build', '--path', taskRel, '--json']);
  assert.equal(r.code, 0, `目标 effective 后补偿 TASK docpack build 失败：${JSON.stringify(r.json)}`);
  r = F.runCli(root, ['lint', '--path', taskRel, '--json']);
  assert.equal(r.code, 0, JSON.stringify(r.json?.findings));
  // docpack build 刷新了补偿任务 §2 状态快照 → 任务字节变化 → compensating_task_sha256 绑定使旧例外失效（须重新评审/或恢复目标后刷新）
  const verAfterTaskRefresh = F.runCli(root, ['exception', 'verify', '--json']);
  assert.equal(verAfterTaskRefresh.code, 1, '补偿任务内容刷新后旧例外必须失效');
  assert.ok((verAfterTaskRefresh.json?.findings || []).some(f => f.rule_id === 'EXCEPTION-INVALID' && /内容哈希/.test(String(f.message))), JSON.stringify(verAfterTaskRefresh.json?.findings));
  fs.writeFileSync(targetAbs, originalRaw);
  fs.writeFileSync(path.join(root, taskRel), taskRawBeforeFlip);
  assert.equal(F.runCli(root, ['exception', 'verify', '--json']).code, 0, '恢复目标与原始补偿任务字节后签名绑定哈希重新匹配');

  // isExceptionValid：JSON 新记录满足 allow_effective=true / 缺失时不满足 requireAllowEffective
  const ctx = LIB.buildRepoContext({ repoRoot: root });
  assert.equal(LIB.isExceptionValid(ctx, id, true).ok, true);
  assert.equal(LIB.isExceptionValid(ctx, id, false).ok, true);

  // 篡改控制字段（status/compensating_task/exception_id/allow_effective）均必须校验失败
  const recAbs = path.join(root, recRel);
  for (const [label, mutated] of [
    ['status', { ...rec, status: 'revoked' }],
    ['compensating_task', { ...rec, compensating_task: 'docs/tasks/ex/ex-task-09-09-compensating-review.md' }],
    ['exception_id', { ...rec, exception_id: `EX-${THIS_YEAR}-999` }],
    ['allow_effective', { ...rec, allow_effective: false }],
    ['compensating_task_code', { ...rec, compensating_task_code: 'TASK-EX-09-09' }],
  ]) {
    assert.equal(LIB.validateExceptionRecord(root, mutated).ok, false, `篡改 ${label} 不应通过校验`);
  }
  // 目标内容变动后旧例外失效（且 exception verify 报错）
  fs.writeFileSync(targetAbs, originalRaw + '\n<!-- 目标内容变更 -->\n');
  const targetChanged = LIB.validateExceptionRecord(root, rec);
  assert.equal(targetChanged.ok, false);
  assert.equal(targetChanged.rule_id, 'EXCEPTION-INVALID');
  assert.ok(F.runCli(root, ['exception', 'verify', '--json']).json.findings.some(f => f.rule_id === 'EXCEPTION-INVALID'));
  assert.equal(LIB.isExceptionUsable(root, id).ok, false);
  fs.writeFileSync(targetAbs, originalRaw);
  assert.equal(LIB.validateExceptionRecord(root, rec).ok, true);

  // 补偿任务路径必须为契约路径（即使文件存在）
  const recObj = JSON.parse(fs.readFileSync(recAbs, 'utf8'));
  const wrongTask = { ...recObj, compensating_task: 'docs/tasks/ex/elsewhere.md' };
  assert.equal(LIB.validateExceptionRecord(root, wrongTask).ok, false);
  // 篡改补偿任务文件绑定字段
  const taskAbs = path.join(root, taskRel);
  const taskRaw = fs.readFileSync(taskAbs, 'utf8');
  fs.writeFileSync(taskAbs, taskRaw.replace(/^exception_id:.*$/m, 'exception_id: ' + `EX-${THIS_YEAR}-999`));
  assert.equal(LIB.validateExceptionRecord(root, rec).ok, false);
  fs.writeFileSync(taskAbs, taskRaw);

  // 旧格式编号拒绝
  assert.equal(LIB.isExceptionUsable(root, 'EX-20261225-aaaa').ok, false);
  assert.equal(LIB.isExceptionValid(ctx, 'EX-20261225-aaaa', false).ok, false);

  // create 缺少显式 --id/--task-code/--created-at 或使用不一致参数/重复 id 必须失败且不写无效记录
  r = F.runCli(root, ['exception', 'create', '--file', doc.rel, '--actor', 'licon', '--expires', expires, '--compensating-review', comp, '--reason', 'x', '--signature', sig, '--json']);
  assert.equal(r.code, 2);
  assert.equal(r.json.rule_id, 'GATE-ARGS-UNKNOWN');
  const wrongIdSig = F.runCli(root, ['exception', 'create', '--file', doc.rel, '--actor', 'licon', '--expires', expires,
    '--compensating-review', comp, '--reason', '生产阻断缺陷紧急放行', '--id', `EX-${THIS_YEAR}-102`,
    '--task-code', 'TASK-EX-02-01', '--created-at', payloadRes.json.created_at, '--signature', sig, '--json']);
  assert.equal(wrongIdSig.code, 1);
  assert.equal(wrongIdSig.json.rule_id, 'EXCEPTION-SIGNATURE-INVALID');
  assert.equal(fs.existsSync(path.join(root, '.sdlc/exceptions', `EX-${THIS_YEAR}-102.json`)), false, '签名不一致不得落盘记录');
  // 重复 id 失败（已存在）
  r = F.runCli(root, ['exception-payload', '--file', doc.rel, '--actor', 'licon', '--expires', expires,
    '--compensating-review', comp, '--reason', '重复', '--id', id, '--task-code', 'TASK-EX-02-01',
    '--created-at', payloadRes.json.created_at, '--json']);
  assert.equal(r.code, 0);
  const dupSig = signPayload('licon', r.json.payload);
  r = F.runCli(root, ['exception', 'create', '--file', doc.rel, '--actor', 'licon', '--expires', expires,
    '--compensating-review', comp, '--reason', '重复', '--id', id, '--task-code', 'TASK-EX-02-01',
    '--created-at', payloadRes.json.created_at, '--signature', dupSig, '--json']);
  assert.equal(r.code, 1);
  assert.equal(r.json.rule_id, 'EXCEPTION-INVALID');

  // 自动分配扫描已有记录按年递增（创建 payload 不落盘，仅验证分配）
  r = F.runCli(root, ['exception-payload', '--file', doc.rel, '--actor', 'licon', '--expires', expires,
    '--compensating-review', comp, '--reason', '自动编号', '--json']);
  assert.equal(r.code, 0, JSON.stringify(r.json));
  assert.equal(r.json.exception_id, `EX-${THIS_YEAR}-102`, `自动编号应按年递增，实际=${r.json.exception_id}`);
  assert.match(r.json.compensating_task_code, /^TASK-EX-\d{2}-\d{2}$/);

  // strict 模式禁用未签名 legacy docs/00-governance/exceptions.md：即使行字段完整也不得通过 isExceptionValid
  const legacyRowHeader = ['| 例外编号 | 关联文档 | 例外内容 | 状态 | 到期日 | 批准人 | 登记人 | allow_effective |', '|---|---|---|---|---|---|---|---|'];
  const futureDate = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  const legacyFileName = 'docs/00-governance/exceptions.md';
  F.writeFileEnsured(path.join(root, legacyFileName), [
    '# 例外登记', '', ...legacyRowHeader,
    `| EX-${THIS_YEAR}-777 | ${doc.rel} | 历史登记 | 有效 | ${futureDate} | 李聪 | 李聪 | true |`, '',
  ].join('\n'));
  const strictLegacyCtx = LIB.buildRepoContext({ repoRoot: root });
  assert.equal(LIB.isExceptionValid(strictLegacyCtx, `EX-${THIS_YEAR}-777`, true).ok, false, 'strict 模式不得接受 legacy exceptions.md 行');
  assert.equal(LIB.isExceptionValid(strictLegacyCtx, 'EX-20261225-aaaa', true).ok, false);
  // strict 写入伪造 legacy 行后，exec scope 必须把该受保护文件改写拦截
  const unsignedTaskRel = 'docs/tasks/auth-task-09-10-protected-legacy-ex.md';
  F.writeFileEnsured(path.join(root, unsignedTaskRel), [
    '---', 'code: TASK-AUTH-09-10', 'status: effective', 'template_version: v2.1', 'author: 李聪', 'title: 保护 legacy 例外文件',
    '所属特性: 紧急例外补偿评审（无关联特性）', '所属模块: 紧急例外补偿评审（无关联模块）',
    'write_scope:', '  - "src/allowed/**"', 'doc_scope:', '  - "docs/tasks/**"',
    'allowed_commands:', '  - npm test', 'denied_actions:', '  - production-deploy',
    'environment: local-dev-container', 'blocked_by: []',
    '---', '', '# 保护 legacy 例外文件', '',
    '## 5. 实现约束（A 编写）', '',
    '<!-- table:write-scope -->', '', '| 允许写入路径（glob） | 说明 |', '| --- | --- |', '| src/allowed/** | 测试写域 |', '',
  ].join('\n'));
  const legacyProtectedFindings = LIB.runScopeGateRules(LIB.buildRepoContext({ repoRoot: root }), {
    taskCode: 'TASK-AUTH-09-10', changedFiles: [legacyFileName],
  });
  assert.ok(legacyProtectedFindings.some(f => f.rule_id === 'EXEC-SCOPE-GATE' && f.message.includes(legacyFileName) && /禁改区|受保护/.test(f.message)),
    `strict 改写 docs/00-governance/exceptions.md 必须被 exec scope 拦截：${JSON.stringify(legacyProtectedFindings)}`);

  // legacy 模式（显式 strict:false + strict_reason）：仅接受字段严格合法的 legacy 行
  const legacyModeRoot = F.initKitSandbox({ prefix: 'sdlc-r2-ex-legacymd-' });
  const legacyMd = 'docs/00-governance/exceptions.md';
  const writeLegacyMd = (rows) => F.writeFileEnsured(path.join(legacyModeRoot, legacyMd), ['# 例外登记', '', ...legacyRowHeader, ...rows, ''].join('\n'));
  const validRow = `| EX-${THIS_YEAR}-777 | ${doc.rel} | 历史登记 | 有效 | ${futureDate} | 李聪 | 王芳 | true |`;
  writeLegacyMd([validRow]);
  const legacyModeCtx = () => LIB.buildRepoContext({ repoRoot: legacyModeRoot });
  assert.equal(LIB.isExceptionValid(legacyModeCtx(), `EX-${THIS_YEAR}-777`, true).ok, true, 'legacy 合法行应通过');
  // 缺批准人列/空值、占位、角色码、非法日历日期、非有效状态、allow_effective 非真均拒绝
  const badLegacyRows = [
    ['缺少批准人与登记人', `| EX-${THIS_YEAR}-778 | ${doc.rel} | 缺列 | 有效 | ${futureDate} | | | true |`],
    ['占位批准人', `| EX-${THIS_YEAR}-779 | ${doc.rel} | 占位 | 有效 | ${futureDate} | <姓名> | 王芳 | true |`],
    ['角色码登记人', `| EX-${THIS_YEAR}-780 | ${doc.rel} | 角色码 | 有效 | ${futureDate} | 李聪 | R10 | true |`],
    ['非法日历日期', `| EX-${THIS_YEAR}-781 | ${doc.rel} | 假日期 | 有效 | 9999-99-99 | 李聪 | 王芳 | true |`],
    ['不存在的日历日期', `| EX-${THIS_YEAR}-782 | ${doc.rel} | 假日期2 | 有效 | 2027-02-30 | 李聪 | 王芳 | true |`],
    ['待确认状态', `| EX-${THIS_YEAR}-783 | ${doc.rel} | 待确认 | 待确认 | ${futureDate} | 李聪 | 王芳 | true |`],
    ['已关闭状态', `| EX-${THIS_YEAR}-784 | ${doc.rel} | 已关闭 | 已关闭 | ${futureDate} | 李聪 | 王芳 | true |`],
    ['closed 状态', `| EX-${THIS_YEAR}-785 | ${doc.rel} | closed | closed | ${futureDate} | 李聪 | 王芳 | true |`],
  ];
  for (const [label, row] of badLegacyRows) {
    writeLegacyMd([row]);
    const id = row.match(/EX-\d{4}-\d{3}/)[0];
    assert.equal(LIB.isExceptionValid(legacyModeCtx(), id, true).ok, false, `legacy 行 ${label} 必须拒绝`);
  }
  writeLegacyMd([validRow.replace('| true |', '| yes |')]);
  assert.equal(LIB.isExceptionValid(legacyModeCtx(), `EX-${THIS_YEAR}-777`, true).ok, false, 'legacy 行 allow_effective 必须为 true/TRUE/是');
  writeLegacyMd([validRow]);
  assert.equal(LIB.isExceptionValid(legacyModeCtx(), `EX-${THIS_YEAR}-777`, false).ok, true);

  // 非严格/无 actors 环境：不再允许无签名创建（所有模式均要求登记 human R10 + 公钥 + 有效签名）
  const legacyRoot = F.initKitSandbox({ prefix: 'sdlc-r2-ex-legacy-' });
  const legacyDoc = F.writeDoc(legacyRoot, 'PRD');
  r = F.runCli(legacyRoot, ['exception-payload', '--file', legacyDoc.rel, '--actor', 'licon', '--expires', expires,
    '--compensating-review', comp, '--reason', 'legacy 拒绝', '--json']);
  assert.equal(r.code, 1, '非严格/无 actors 不得生成可登记例外载荷');
  r = F.runCli(legacyRoot, ['exception', 'create', '--file', legacyDoc.rel, '--actor', 'licon', '--expires', expires,
    '--compensating-review', comp, '--reason', 'legacy 拒绝', '--id', `EX-${THIS_YEAR}-201`,
    '--task-code', 'TASK-EX-02-01', '--created-at', new Date().toISOString(), '--signature', 'AAAA', '--json']);
  assert.equal(r.code, 1);
  assert.equal(fs.existsSync(path.join(legacyRoot, '.sdlc/exceptions')), false, '失败不得落盘任何无效例外记录');
});

test('R2-EXCEPTION-COMPENSATION-ONLY: 仅合法登记补偿 TASK 豁免 draft 目标 effective；普通 TASK 写相同 exception_id 不得豁免', () => {
  const root = strictRepo('sdlc-r2-comp-');
  const doc = F.writeDoc(root, 'PRD');
  const expires = new Date(Date.now() + 2 * 86400000).toISOString();
  const comp = new Date(Date.now() + 3 * 86400000).toISOString();
  const id = `EX-${THIS_YEAR}-301`;
  const taskCode = 'TASK-EX-03-01';
  const createdAt = new Date().toISOString();
  let r = F.runCli(root, [
    'exception-payload', '--file', doc.rel, '--actor', 'licon', '--expires', expires,
    '--compensating-review', comp, '--reason', '补偿任务绑定校验', '--id', id, '--task-code', taskCode, '--created-at', createdAt, '--json',
  ]);
  assert.equal(r.code, 0, JSON.stringify(r.json));
  const sig = signPayload('licon', r.json.payload);
  r = F.runCli(root, [
    'exception', 'create', '--file', doc.rel, '--actor', 'licon', '--expires', expires,
    '--compensating-review', comp, '--reason', '补偿任务绑定校验', '--id', id, '--task-code', taskCode, '--created-at', createdAt,
    '--signature', sig, '--json',
  ]);
  assert.equal(r.code, 0, JSON.stringify(r.json));
  const taskRel = r.json.compensating_task_path;
  const recRel = r.json.record_path;
  assert.equal(taskRel, 'docs/tasks/ex/ex-task-03-01-compensating-review.md');

  // 合法自动生成的补偿 TASK 对 draft 目标仍通过 docpack verify/build
  r = F.runCli(root, ['docpack', 'verify', '--path', taskRel, '--json']);
  assert.equal(r.code, 0, `合法补偿 TASK verify 应通过：${JSON.stringify(r.json?.findings)}`);
  r = F.runCli(root, ['docpack', 'build', '--path', taskRel, '--json']);
  assert.equal(r.code, 0, JSON.stringify(r.json));
  r = F.runCli(root, ['docpack', 'verify', '--path', taskRel, '--json']);
  assert.equal(r.code, 0, JSON.stringify(r.json?.findings));

  // 伪造普通 TASK：仅 frontmatter 写相同 exception_id 并引用 draft target
  const rawRef = (doc.raw.match(/^code:\s*(.+)$/m) || [])[1]?.trim() || doc.rel;
  const makeForgedTask = (code, rel, extra) => {
    let raw = F.renderDoc('TASK').raw;
    raw = F.setFrontmatterField(raw, 'code', code);
    raw = F.setFrontmatterField(raw, 'exception_id', id);
    raw = F.mutateTableCell(raw, 'task-refs', 0, '引用的文档', rawRef);
    raw = F.mutateTableCell(raw, 'task-refs', 0, '定位', doc.rel);
    raw = F.mutateTableCell(raw, 'task-refs', 0, '需读章节', '全文');
    raw = F.mutateTableCell(raw, 'task-refs', 0, '校验值', '—');
    F.writeFileEnsured(path.join(root, rel), raw);
    const built = F.runCli(root, ['docpack', 'build', '--path', rel, '--allow-draft-upstream', '--json']);
    assert.equal(built.code, 0, `伪造 TASK 预生成切片失败（${extra}）：${JSON.stringify(built.json)}`);
    const ver = F.runCli(root, ['docpack', 'verify', '--path', rel, '--json']);
    assert.equal(ver.code, 1, `普通 TASK 不得豁免 draft 目标（${extra}）`);
    assert.ok((ver.json?.findings || []).some(f => f.rule_id === 'TASK-UPSTREAM-NOT-EFFECTIVE' && String(f.message).includes(rawRef)),
      `伪造 TASK 应报 TASK-UPSTREAM-NOT-EFFECTIVE（${extra}）：${JSON.stringify(ver.json?.findings)}`);
  };
  // 路径与 code 均不匹配登记补偿任务
  makeForgedTask('TASK-AUTH-07-01', 'docs/tasks/auth-task-07-01-forged-draft.md', '普通 TASK 路径/code');
  // 即便 code 伪装成登记补偿任务编号，路径不匹配也不得豁免
  makeForgedTask(taskCode, 'docs/tasks/auth-task-07-02-forged-code.md', '仅 code 匹配');

  // 例外记录本身被篡改（验签失败）时，即使是登记的补偿任务也不得豁免 draft 目标
  const recAbs = path.join(root, recRel);
  const recRaw = fs.readFileSync(recAbs, 'utf8');
  const recObj = JSON.parse(recRaw);
  fs.writeFileSync(recAbs, JSON.stringify({ ...recObj, reason: '记录被篡改' }, null, 2));
  r = F.runCli(root, ['docpack', 'verify', '--path', taskRel, '--json']);
  assert.equal(r.code, 1, '例外记录验签失败时不得继续豁免');
  assert.ok((r.json?.findings || []).some(f => f.rule_id === 'TASK-UPSTREAM-NOT-EFFECTIVE'), JSON.stringify(r.json?.findings));
  fs.writeFileSync(recAbs, recRaw);
  r = F.runCli(root, ['docpack', 'verify', '--path', taskRel, '--json']);
  assert.equal(r.code, 0, JSON.stringify(r.json?.findings));
});

test('R2-G5-FORGERY: G5 DELIVERY 校验 state/result/request/prompt/card 完整哈希链，伪造 state/README 卡/篡改均失败', () => {
  const root = strictRepo('sdlc-r2-g5-');
  const delivery = F.writeDoc(root, 'DELIVERY');
  let r = F.runCli(root, ['context', 'build', '--skill', 'sdlc-implement', '--role', 'R6', '--actor', 'r6human', '--output', 'delivery', '--json']);
  assert.equal(r.code, 0, r.json?.message || r.stdout.slice(-500));
  const lease = r.json.lease.run_id;
  r = F.runCli(root, ['review-self', '--file', delivery.rel, '--role', 'R6', '--actor', 'r6human', '--json']);
  assert.equal(r.code, 0, r.json?.message || JSON.stringify(r.json));
  r = F.runCli(root, ['review-prepare', '--file', delivery.rel, '--skill', 'sdlc-implement', '--role', 'R6', '--actor', 'r6human', '--run', lease, '--json']);
  assert.equal(r.code, 3, r.json?.message);
  const req = JSON.parse(fs.readFileSync(path.join(root, r.json.state.request_path), 'utf8'));
  const report = path.join(root, 'r2-delivery-report.json');
  fs.writeFileSync(report, JSON.stringify(makeCriticResult(req, delivery.rel)));
  r = F.runCli(root, ['review-submit', '--file', delivery.rel, '--report', report, '--role', 'R10', '--actor', 'wangfang', '--json']);
  assert.equal(r.code, 0, r.json?.message || JSON.stringify(r.json));
  assert.equal(r.json.computedOutcome, 'accept');
  assert.match(String(r.json.message), /DELIVERY 非签发型|review-card/);
  let rs = F.runCli(root, ['review-status', '--file', delivery.rel, '--json']);
  assert.equal(rs.json.next_action, 'generate_review_card');
  r = F.runCli(root, ['review-card', '--file', delivery.rel, '--json']);
  assert.equal(r.code, 0, r.json?.message || JSON.stringify(r.json));
  assert.match(String(r.json.card_sha256 || ''), /^[0-9a-f]{64}$/);
  // 生成终审卡后尚无人类签名：非签发型不得直接进入 MR 合并，必须先由非作者人类离线签名
  rs = F.runCli(root, ['review-status', '--file', delivery.rel, '--json']);
  assert.equal(rs.json.next_action, 'sign_review_card', '终审卡未签名时应指引 sign_review_card');
  assert.equal(rs.json.message.includes('human_sign_or_reject'), false);
  assert.equal(rs.json.human_signature_valid, false);
  const g5BeforeSign = LIB.stageCheck({ repoRoot: root, phase: 'G5', task: 'TASK-AUTH-02-01' });
  assert.ok(g5BeforeSign.findings.some(f => f.rule_id === 'FLOW-PHASE-GATE' && /G5 的 DELIVERY/.test(String(f.message))),
    'G5 DELIVERY 在终审卡未签名时必须报缺口');

  // 人类终审卡签名（仅非签发型）：payload + 非作者人类离线签名 + sign 回写
  const signDate = '2026-12-24';
  let p = F.runCli(root, ['review-card-payload', '--file', delivery.rel, '--signer', 'wangfang', '--role', 'R10', '--date', signDate, '--json']);
  assert.equal(p.code, 0, p.json?.message || JSON.stringify(p.json));
  assert.match(String(p.json.payload), /^SDLC-REVIEW-CARD-v1\n/);
  assert.equal(p.json.payload_sha256, crypto.createHash('sha256').update(p.json.payload, 'utf8').digest('hex'));
  assert.equal(p.json.result_sha256, sha256File(path.join(root, p.json.result_path || `.sdlc/reviews/${path.basename(delivery.rel, '.md')}/result-r1.json`)));
  const cardSig = signPayload('wangfang', p.json.payload);
  r = F.runCli(root, ['review-card-sign', '--file', delivery.rel, '--signer', 'wangfang', '--role', 'R10', '--date', signDate, '--signature', cardSig, '--json']);
  assert.equal(r.code, 0, r.json?.message || JSON.stringify(r.json));
  assert.equal(r.json.human_signature.signer_id, 'wangfang');
  assert.equal(r.json.status_changed, false, 'DELIVERY 签名不改 status');
  rs = F.runCli(root, ['review-status', '--file', delivery.rel, '--json']);
  assert.equal(rs.json.next_action, 'human_mr_review_and_merge');
  assert.equal(rs.json.human_signature_valid, true);
  assert.equal(rs.json.message.includes('human_sign_or_reject'), false);

  assert.equal(LIB.validateOrchestratedState({
    repoRoot: root, targetRel: delivery.rel, targetType: 'DELIVERY', docCode: null,
    currentHash: '', allowedStatuses: ['awaiting_human_review'], requireCard: true, requireHumanCardSignature: true,
  }).ok, false, '空 currentHash 不得通过评审链校验');

  const reviewsDir = path.join(root, '.sdlc/reviews');
  const keyDir = path.join(reviewsDir, fs.readdirSync(reviewsDir).find(d => fs.existsSync(path.join(reviewsDir, d, 'state.json'))));
  const statePath = path.join(keyDir, 'state.json');
  const cardPath = path.join(keyDir, 'review-card.md');
  const resultPath = path.join(keyDir, 'result-r1.json');
  const stateRaw = fs.readFileSync(statePath, 'utf8');
  const cardRaw = fs.readFileSync(cardPath, 'utf8');
  const resultRaw = fs.readFileSync(resultPath, 'utf8');
  const stateObj = JSON.parse(stateRaw);
  const cardHash = sha256File(cardPath);
  const docHash = stateObj.card_target_hash;
  const g5HasDeliveryFinding = () => LIB.stageCheck({ repoRoot: root, phase: 'G5', task: 'TASK-AUTH-02-01' })
    .findings.some(f => f.rule_id === 'FLOW-PHASE-GATE' && /G5 的 DELIVERY/.test(String(f.message)));
  assert.equal(g5HasDeliveryFinding(), false, '合法 DELIVERY 签名终审卡链不应报 G5 DELIVERY 缺口');
  const checkOk = LIB.validateOrchestratedState({
    repoRoot: root, targetRel: delivery.rel, targetType: 'DELIVERY', docCode: null,
    currentHash: docHash, allowedStatuses: ['awaiting_human_review'], requireCard: true,
    requireHumanCardSignature: true, docAuthor: '李聪',
  });
  assert.equal(checkOk.ok, true, JSON.stringify(checkOk));

  // 0) 无人类签名（自洽但未签名的链）必须被 G5 / requireHumanCardSignature 拒绝
  const unsignedState = { ...stateObj };
  delete unsignedState.human_signature;
  fs.writeFileSync(statePath, JSON.stringify(unsignedState, null, 2));
  assert.equal(g5HasDeliveryFinding(), true, '缺少 human_signature 的自洽链必须被 G5 拒绝');
  assert.equal(LIB.validateOrchestratedState({
    repoRoot: root, targetRel: delivery.rel, targetType: 'DELIVERY', docCode: null,
    currentHash: docHash, allowedStatuses: ['awaiting_human_review'], requireCard: true,
    requireHumanCardSignature: true, docAuthor: '李聪',
  }).ok, false);
  fs.writeFileSync(statePath, stateRaw);

  // 1) 伪造 state + 指向仓库 README（不在评审目录/非 review-card.md）
  const readmeCard = path.join(root, 'README.md');
  fs.writeFileSync(readmeCard, '# forged card\n');
  fs.writeFileSync(statePath, JSON.stringify({
    ...stateObj, card_path: 'README.md', card_sha256: sha256File(readmeCard), card_target_hash: docHash,
  }, null, 2));
  assert.equal(g5HasDeliveryFinding(), true, '伪造 state/README 卡必须被 G5 拒绝');
  fs.writeFileSync(statePath, stateRaw);

  // 2) 篡改 review-card.md 内容（哈希不匹配且另行签名也无法复用旧签名）
  fs.writeFileSync(cardPath, cardRaw + '\n篡改追加\n');
  assert.equal(g5HasDeliveryFinding(), true, '篡改人类终审卡必须被 G5 拒绝');
  fs.writeFileSync(cardPath, cardRaw);

  // 3) 篡改 result-r1.json computed_outcome / 非语义字段（result_sha256 绑定）
  fs.writeFileSync(resultPath, JSON.stringify({ ...JSON.parse(resultRaw), computed_outcome: 'needs_revision' }, null, 2));
  assert.equal(g5HasDeliveryFinding(), true, '伪造 result computed_outcome 必须被 G5 拒绝');
  fs.writeFileSync(resultPath, resultRaw);
  fs.writeFileSync(resultPath, JSON.stringify({ ...JSON.parse(resultRaw), recorded_at: '2099-01-01T00:00:00.000Z' }, null, 2));
  assert.equal(g5HasDeliveryFinding(), true, '替换 result 文件（即使字段仍 accept）必须因 result_sha256 绑定失败');
  assert.ok(String(LIB.validateOrchestratedState({
    repoRoot: root, targetRel: delivery.rel, targetType: 'DELIVERY', docCode: null,
    currentHash: docHash, allowedStatuses: ['awaiting_human_review'], requireCard: true,
    requireHumanCardSignature: true, docAuthor: '李聪',
  }).message || '').match(/payload_sha256|人类终审卡/));
  fs.writeFileSync(resultPath, resultRaw);

  // 4) 篡改 state.accepted.target_hash
  const stale = JSON.parse(stateRaw);
  stale.accepted.target_hash = '0'.repeat(64);
  fs.writeFileSync(statePath, JSON.stringify(stale, null, 2));
  assert.equal(g5HasDeliveryFinding(), true, 'state.accepted 目标哈希不匹配必须被 G5 拒绝');
  fs.writeFileSync(statePath, stateRaw);

  // 5) 篡改 prompt 文件内容（prompt_sha256 不匹配）
  const promptPath = path.join(keyDir, 'prompt-r1.md');
  const promptRaw = fs.readFileSync(promptPath, 'utf8');
  fs.writeFileSync(promptPath, promptRaw + '\n篡改 prompt\n');
  assert.equal(g5HasDeliveryFinding(), true, '篡改 prompt 文件必须被 G5 拒绝');
  fs.writeFileSync(promptPath, promptRaw);

  // 6) 伪造签名（用另一把人类私钥签名同一载荷）/ 替换签名材料
  const forgedSigState = JSON.parse(stateRaw);
  forgedSigState.human_signature.signature = signPayload('licon', p.json.payload);
  fs.writeFileSync(statePath, JSON.stringify(forgedSigState, null, 2));
  assert.equal(g5HasDeliveryFinding(), true, '非签字人私钥伪造签名必须被 G5 拒绝');
  assert.equal(LIB.validateOrchestratedState({
    repoRoot: root, targetRel: delivery.rel, targetType: 'DELIVERY', docCode: null,
    currentHash: docHash, allowedStatuses: ['awaiting_human_review'], requireCard: true,
    requireHumanCardSignature: true, docAuthor: '李聪',
  }).rule_id, 'APPROVAL-SIGNATURE-INVALID');
  fs.writeFileSync(statePath, stateRaw);

  // 7) 替换签字人身份（换成作者李聪，即使签名/载荷重算也不得通过非作者校验）
  const authorSigned = { ...JSON.parse(stateRaw) };
  authorSigned.human_signature.signer_id = 'licon';
  authorSigned.human_signature.signer_name = '李聪';
  fs.writeFileSync(statePath, JSON.stringify(authorSigned, null, 2));
  assert.equal(g5HasDeliveryFinding(), true, '作者自签终审卡必须被 G5 拒绝');
  fs.writeFileSync(statePath, stateRaw);

  // 恢复后 G5 不报 DELIVERY 缺口
  assert.equal(g5HasDeliveryFinding(), false, '恢复合法链后 G5 应通过 DELIVERY 检查');
  assert.equal(cardHash, sha256File(cardPath), '签名不得改变 card_sha256/卡文件');
});

test('R2-REVIEW-STATES: review-self 失败写 self_review_failed；非签发类型 review-status 不引导 approve；approve 拒绝非签发类型', () => {
  const root = strictRepo('sdlc-r2-states-');
  const doc = F.writeDoc(root, 'PRD');
  const abs = path.join(root, doc.rel);
  const original = fs.readFileSync(abs, 'utf8');
  fs.writeFileSync(abs, F.setFrontmatterField(original, 'status', 'bad-status'));
  let r = F.runCli(root, ['review-self', '--file', doc.rel, '--role', 'R1', '--actor', 'licon', '--json']);
  assert.equal(r.code, 1, `自检应失败：${JSON.stringify(r.json)}`);
  assert.equal(r.json.rule_id, 'REVIEW-SELF-FAILED');
  const st1 = JSON.parse(fs.readFileSync(path.join(root, '.sdlc/reviews/PRD-100/state.json'), 'utf8'));
  assert.equal(st1.status, 'self_review_failed', '自检失败不得写 self_reviewed');
  let rs = F.runCli(root, ['review-status', '--file', doc.rel, '--json']);
  assert.equal(rs.json.next_action, 'revise_then_review_self');
  fs.writeFileSync(abs, original);
  r = F.runCli(root, ['review-self', '--file', doc.rel, '--role', 'R1', '--actor', 'licon', '--json']);
  assert.equal(r.code, 0, r.json?.message || JSON.stringify(r.json));
  const st2 = JSON.parse(fs.readFileSync(path.join(root, '.sdlc/reviews/PRD-100/state.json'), 'utf8'));
  assert.equal(st2.status, 'self_reviewed');
  rs = F.runCli(root, ['review-status', '--file', doc.rel, '--json']);
  assert.equal(rs.json.next_action, 'prepare_independent_review');

  // 非签发类型状态映射（真实解析文档类型/key）
  const tc = F.writeDoc(root, 'TC');
  const bug = F.writeDoc(root, 'BUG');
  const cr = F.writeDoc(root, 'CR');
  const writeState = (key, docPath, targetType, status) => {
    F.writeFileEnsured(path.join(root, '.sdlc/reviews', key, 'state.json'), JSON.stringify({ target: docPath, target_type: targetType, status, rounds: [], current_round: 0, accepted: null }, null, 2));
  };
  const tcKey = path.basename(tc.rel, '.md');
  writeState(tcKey, tc.rel, 'TC', 'independent_review_passed');
  rs = F.runCli(root, ['review-status', '--file', tc.rel, '--json']);
  assert.equal(rs.json.next_action, 'generate_review_card', 'TC accept 后先要求生成人类终审卡（不引导 approve）');
  assert.equal(/approve|sign_or_reject|human_final/.test(rs.json.next_action), false);
  writeState(tcKey, tc.rel, 'TC', 'awaiting_human_review');
  rs = F.runCli(root, ['review-status', '--file', tc.rel, '--json']);
  assert.equal(rs.json.next_action, 'sign_review_card', 'TC 终审卡无有效人类签名时应指引 sign_review_card');
  assert.equal(rs.json.human_signature_valid, false);

  const bugKey = path.basename(bug.rel, '.md');
  writeState(bugKey, bug.rel, 'BUG', 'independent_review_passed');
  rs = F.runCli(root, ['review-status', '--file', bug.rel, '--json']);
  assert.equal(rs.json.next_action, 'generate_review_card');
  assert.equal(/approve|sign_or_reject|human_final/.test(rs.json.next_action), false);
  writeState(bugKey, bug.rel, 'BUG', 'awaiting_human_review');
  rs = F.runCli(root, ['review-status', '--file', bug.rel, '--json']);
  assert.equal(rs.json.next_action, 'sign_review_card');

  const crCodeMatch = fs.readFileSync(path.join(root, cr.rel), 'utf8').match(/^code:\s*(\S+)/m);
  const crKey = crCodeMatch ? crCodeMatch[1] : path.basename(cr.rel, '.md');
  writeState(crKey, cr.rel, 'CR', 'independent_review_passed');
  rs = F.runCli(root, ['review-status', '--file', cr.rel, '--json']);
  assert.equal(rs.json.next_action, 'generate_review_card', 'CR accept 后应先要求生成终审卡');
  assert.equal(/approve|sign_or_reject|human_final/.test(rs.json.next_action), false);
  writeState(crKey, cr.rel, 'CR', 'awaiting_human_review');
  rs = F.runCli(root, ['review-status', '--file', cr.rel, '--json']);
  assert.equal(rs.json.next_action, 'sign_review_card');

  // approve 仍拒绝所有非签发类型
  for (const [rel, label] of [[tc.rel, 'TC'], [bug.rel, 'BUG'], [cr.rel, 'CR'], [F.writeDoc(root, 'DELIVERY').rel, 'DELIVERY']]) {
    const ap = F.runCli(root, ['approve', '--file', rel, '--signer', 'wangfang', '--role', 'R10', '--json']);
    assert.equal(ap.code, 1, `${label} 不得被 approve 签发`);
    assert.equal(/不走 review-pack|非签|approve/.test(String(ap.json?.message || '')), true, `${label} 拒绝文案应说明非签发型：${ap.json?.message}`);
  }
});

test('R2-TC-POLICY: TASK 引用 reviewed TC 的 docpack build/verify 通过；draft/in_review 失败；G3 effectiveDocs 只接受 reviewed/locked', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-r2-tcpack-' });
  const tcRel = 'docs/testing/auth/auth-test-cases.md';
  const tcDraft = F.renderDoc('TC');
  const tcReviewed = F.setFrontmatterField(tcDraft.raw, 'status', 'reviewed');
  F.writeFileEnsured(path.join(root, tcRel), tcReviewed);
  // TASK §2 通过文件名 + 定位路径引用无 code 的 TC 文档
  let taskRaw = F.renderDoc('TASK').raw;
  taskRaw = F.mutateTableCell(taskRaw, 'task-refs', 0, '引用的文档', 'auth-test-cases.md');
  taskRaw = F.mutateTableCell(taskRaw, 'task-refs', 0, '定位', tcRel);
  taskRaw = F.mutateTableCell(taskRaw, 'task-refs', 0, '需读章节', '全文');
  taskRaw = F.mutateTableCell(taskRaw, 'task-refs', 0, '校验值', '—');
  const taskRel = 'docs/tasks/auth-task-02-01-freeze.md';
  F.writeFileEnsured(path.join(root, taskRel), taskRaw);
  let r = F.runCli(root, ['docpack', 'build', '--path', taskRel, '--json']);
  assert.equal(r.code, 0, `引用 reviewed TC 的 TASK docpack build 失败：${JSON.stringify(r.json)}`);
  r = F.runCli(root, ['docpack', 'verify', '--path', taskRel, '--json']);
  assert.equal(r.code, 0, `引用 reviewed TC 的 TASK docpack verify 失败：${JSON.stringify(r.json?.findings)}`);
  const tcAbs = path.join(root, tcRel);
  for (const badStatus of ['draft', 'in_review']) {
    fs.writeFileSync(tcAbs, F.setFrontmatterField(tcDraft.raw, 'status', badStatus));
    r = F.runCli(root, ['docpack', 'verify', '--path', taskRel, '--json']);
    assert.equal(r.code, 1, `引用 ${badStatus} TC 必须失败`);
    assert.ok((r.json?.findings || []).some(f => f.rule_id === 'TASK-UPSTREAM-NOT-EFFECTIVE' && f.message.includes('TC')), JSON.stringify(r.json?.findings));
  }
  fs.writeFileSync(tcAbs, F.setFrontmatterField(tcDraft.raw, 'status', 'locked'));
  r = F.runCli(root, ['docpack', 'verify', '--path', taskRel, '--json']);
  assert.equal(r.code, 0, 'locked TC 兼容通过');
  fs.writeFileSync(tcAbs, tcReviewed);
  r = F.runCli(root, ['docpack', 'verify', '--path', taskRel, '--json']);
  assert.equal(r.code, 0);

  // G3 effectiveDocs：TC 仅 reviewed（兼容 locked），不接受 in_review/draft
  const g3Root = F.initKitSandbox({ prefix: 'sdlc-r2-g3tc-' });
  const g3TcRel = F.SAMPLE_PLACEMENT.TC.relPath;
  const g3TcRaw = F.renderDoc('TC').raw;
  const g3HasTcFinding = () => LIB.stageCheck({ repoRoot: g3Root, phase: 'G3' }).findings.some(f => /阶段 G3 要求 TC/.test(String(f.message)));
  for (const [status, expectedFail] of [['draft', true], ['in_review', true], ['reviewed', false], ['locked', false]]) {
    F.writeFileEnsured(path.join(g3Root, g3TcRel), F.setFrontmatterField(g3TcRaw, 'status', status));
    assert.equal(g3HasTcFinding(), expectedFail, `G3 TC status=${status} 期望 ${expectedFail ? '失败' : '通过'}`);
  }
});

test('R2-CLI-JUNIT: 值参数缺值 fail-closed exit 2；lint --junit + --commit 触发 provenance；合法 XML/commit/ci 通过', () => {
  const base = F.getUnitBase();
  const dir = F.trackDir(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-r2-junit-')));
  const sha = 'abcdef1234567890abcdef1234567890abcdef12';
  const writeXml = (name, content) => { const p = path.join(dir, name); fs.writeFileSync(p, content, 'utf8'); return p; };
  const lint = (args) => F.runCli(base.root, ['lint', '--path', base.rels.PRD, ...args, '--json']);
  let r = lint(['--junit']);
  assert.equal(r.code, 2, JSON.stringify(r.json));
  assert.equal(r.json?.rule_id, 'GATE-ARGS-UNKNOWN');
  assert.match(String(r.json?.message), /--junit/);
  r = lint(['--commit']);
  assert.equal(r.code, 2, JSON.stringify(r.json));
  assert.equal(r.json?.rule_id, 'GATE-ARGS-UNKNOWN');
  assert.match(String(r.json?.message), /--commit/);

  const passXml = writeXml('pass.xml', `<testsuites><testsuite name="S" commit="${sha}" ci="true"><testcase classname="c" name="t"/></testsuite></testsuites>`);
  const noCi = writeXml('noci.xml', `<testsuites><testsuite name="S" commit="${sha}"><testcase classname="c" name="t"/></testsuite></testsuites>`);
  r = lint(['--junit', passXml, '--commit', sha]);
  assert.equal(r.code, 0, `合法 XML+commit+ci 应通过：${JSON.stringify(r.json?.findings)}`);
  r = lint(['--junit', noCi, '--commit', sha]);
  assert.equal(r.code, 1, '仅传 --commit 且缺 ci 不得静默通过');
  assert.ok((r.json?.findings || []).some(f => f.rule_id === 'TRACE-JUNIT-UNATTESTED'), JSON.stringify(r.json?.findings));
  r = lint(['--junit', passXml, '--commit', '0'.repeat(40)]);
  assert.equal(r.code, 1, '仅传 --commit 且 commit 不匹配不得静默通过');
  assert.ok((r.json?.findings || []).some(f => f.rule_id === 'TRACE-EVIDENCE-COMMIT-MISMATCH'), JSON.stringify(r.json?.findings));
});

test('R2-CONSTITUTION: 合法原则含（例：/ <IE11> 不误杀；模板指引/占位/空/注释拒绝', () => {
  const root = F.initKitSandbox({ prefix: 'sdlc-r2-constit-' });
  const constitAbs = path.join(root, '.sdlc/constitution.yaml');
  const valid = [
    'project: 支付核心重构项目',
    'principles:',
    '  - 数据安全：敏感字段必须加密存储（例：手机号、身份证号）。',
    '  - 接口必须兼容 <IE11> 浏览器。',
    '',
  ].join('\n');
  fs.writeFileSync(constitAbs, valid);
  let res = LIB.validateConstitution(root);
  assert.equal(res.ok, true, `合法宪法被误杀：${res.message}`);

  fs.writeFileSync(constitAbs, 'project: 真实项目\nprinciples:\n  - 人类负责关键评审与签发，Agent 不得签发。\n');
  assert.equal(LIB.validateConstitution(root).ok, true);

  const tpl = fs.readFileSync(path.join(F.KIT_ROOT, 'docs/00-governance/governance-seeds/constitution.yaml.template'), 'utf8');
  fs.writeFileSync(constitAbs, tpl);
  assert.equal(LIB.validateConstitution(root).ok, false, '原样模板必须拒绝');

  for (const bad of [
    '# only comment\n',
    'project: 替换为项目名\nprinciples:\n  - 真实项目红线\n',
    'project: 真实项目\nprinciples: []\n',
    'project: 真实项目\nprinciples:\n  - <项目名>\n',
    'project: 真实项目\nprinciples:\n  - TODO\n',
    'project: 真实项目\nprinciples:\n  - 请填写本项目实际红线\n',
    'project: 真实项目\nprinciples:\n  - 按本项目实际要求填写（例：等保）\n',
  ]) {
    fs.writeFileSync(constitAbs, bad);
    assert.equal(LIB.validateConstitution(root).ok, false, `非法宪法未被拒：${JSON.stringify(bad)}`);
  }
});

test('R2-HELP-CONTRACT: CLI help 使用 awaiting_human_review；review 契约包含 self_review_failed；exception 契约 requiredFields 对齐', () => {
  const r = spawnSync(process.execPath, [path.join(REPO, 'tools/gate/dist/sdlc-gate.cjs'), '--help'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes('awaiting_human_review'), 'help 必须输出 awaiting_human_review');
  assert.equal(r.stdout.includes('await_human_review'), false, 'help 不得残留 await_human_review 拼写');
  const review = JSON.parse(fs.readFileSync(path.join(REPO, 'contracts/review/review.json'), 'utf8'));
  assert.ok(review.states.includes('awaiting_human_review'));
  assert.ok(review.states.includes('self_review_failed'));
  const status = JSON.parse(fs.readFileSync(path.join(REPO, 'contracts/conventions/status-machines.json'), 'utf8'));
  const req = new Set(status.exception.requiredFields);
  for (const k of ['schema_version', 'exception_id', 'target', 'file_sha256', 'compensating_task', 'compensating_task_code', 'compensating_task_sha256', 'emergency_type', 'reason', 'granted_by', 'granted_by_id', 'granted_role', 'created_at', 'expires_at', 'compensating_review_by', 'allow_effective', 'status', 'signature']) {
    assert.ok(req.has(k), `status-machines exception.requiredFields 缺少 ${k}`);
  }
  assert.ok(r.stdout.includes('review-card-payload'), 'help 必须列出 review-card-payload');
  assert.ok(r.stdout.includes('review-card-sign'), 'help 必须列出 review-card-sign');
  assert.ok(r.stdout.includes('SDLC-REVIEW-CARD-v1'), 'help 必须说明 SDLC-REVIEW-CARD-v1 载荷');
  for (const k of ['id', 'kind', 'name', 'roles', 'skills', 'signer_for', 'public_key', 'active']) {
    assert.ok(status.actor.fields.includes(k), `actor.fields 缺少 ${k}`);
  }
});
