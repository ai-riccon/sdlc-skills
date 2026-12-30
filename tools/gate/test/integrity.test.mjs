import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  AUTHOR_SESSION_ID, CRITIC_SESSION_ID, JUNIT_REL, TEST_STANDARD_REL, cleanupTemp, cloneProject,
  createCleanProject, findingsOf, integrityFields, makeCriticReport, packReview, readText, removeFile,
  runGate, submitReport, writeJunit, writeText,
} from './helpers/sandbox.mjs';

const POLICY_REL = '.sdlc/review-policy.json';

let base;
before(() => { base = createCleanProject({ prefix: 'sdlc-integrity-base-' }); });
after(() => { if (base) cleanupTemp(base.root); });

function submitRaw(root, rel, report, name, extraArgs = [], env = undefined) {
  const reportRel = `.sdlc/evidence/${name}`;
  writeText(root, reportRel, JSON.stringify(report, null, 2) + '\n');
  return runGate(root, ['review', 'submit', '--file', rel, '--report', path.join(root, reportRel), ...extraArgs], { env });
}

function writePolicy(root, policy) {
  writeText(root, POLICY_REL, JSON.stringify(policy, null, 2) + '\n');
}

test('review submit：缺作者会话标识或缺 critic_session 均被拒绝（REVIEW-SESSION-MISSING）', () => {
  const p = cloneProject(base);
  const pack = packReview(p.root, p.docs.PRD);
  assert.equal(pack.code, 0, pack.out);

  const noIntegrity = submitRaw(p.root, p.docs.PRD, makeCriticReport(pack.json, { omitIntegrity: true }), 'no-session.json', ['--author-session', AUTHOR_SESSION_ID]);
  assert.equal(noIntegrity.code, 1, noIntegrity.out);
  assert.ok(findingsOf(noIntegrity, 'REVIEW-SESSION-MISSING').length >= 1, noIntegrity.out);

  const noAuthor = submitRaw(p.root, p.docs.PRD, makeCriticReport(pack.json), 'no-author.json', [], { SDLC_AUTHOR_SESSION: '' });
  assert.equal(noAuthor.code, 1, noAuthor.out);
  assert.ok(findingsOf(noAuthor, 'REVIEW-SESSION-MISSING').some((f) => /作者会话/.test(f.message)), noAuthor.out);
});

test('review submit：Critic 会话与作者会话相同被拒绝（REVIEW-SESSION-NOT-ISOLATED）', () => {
  const p = cloneProject(base);
  const pack = packReview(p.root, p.docs.PRD);
  const report = makeCriticReport(pack.json);
  report.critic_session = { session_id: AUTHOR_SESSION_ID, isolated: true };
  const res = submitRaw(p.root, p.docs.PRD, report, 'same-session.json', ['--author-session', AUTHOR_SESSION_ID]);
  assert.equal(res.code, 1, res.out);
  assert.ok(findingsOf(res, 'REVIEW-SESSION-NOT-ISOLATED').length >= 1, res.out);
});

test('review submit：standards_checked 引用不存在的规范或无法命中的条款被拒绝（REVIEW-STANDARDS-EVIDENCE-INVALID）', () => {
  const p = cloneProject(base);
  const pack = packReview(p.root, p.docs.PRD);

  const missingFile = makeCriticReport(pack.json);
  missingFile.standards_checked = [{ standard: 'docs/standards/not-exist-standard.md', clause: '第 1 章', verdict: 'compliant', evidence: 'x' }];
  const r1 = submitRaw(p.root, p.docs.PRD, missingFile, 'std-missing.json', ['--author-session', AUTHOR_SESSION_ID]);
  assert.equal(r1.code, 1, r1.out);
  assert.ok(findingsOf(r1, 'REVIEW-STANDARDS-EVIDENCE-INVALID').some((f) => /不存在/.test(f.message)), r1.out);

  const badClause = makeCriticReport(pack.json);
  badClause.standards_checked = [{ standard: TEST_STANDARD_REL, clause: '第 99 章 不存在的条款', verdict: 'compliant', evidence: 'x' }];
  const r2 = submitRaw(p.root, p.docs.PRD, badClause, 'std-clause.json', ['--author-session', AUTHOR_SESSION_ID]);
  assert.equal(r2.code, 1, r2.out);
  assert.ok(findingsOf(r2, 'REVIEW-STANDARDS-EVIDENCE-INVALID').some((f) => /无法命中/.test(f.message)), r2.out);

  const empty = makeCriticReport(pack.json);
  empty.standards_checked = [];
  const r3 = submitRaw(p.root, p.docs.PRD, empty, 'std-empty.json', ['--author-session', AUTHOR_SESSION_ID]);
  assert.equal(r3.code, 1, r3.out);
  assert.ok(findingsOf(r3, 'REVIEW-STANDARDS-EVIDENCE-INVALID').length >= 1, r3.out);
});

test('review submit：DELIVERY 缺抽样复跑或复跑未通过被拒绝（REVIEW-VERIFICATION-RUNS-MISSING）', () => {
  const p = cloneProject(base);
  const pack = packReview(p.root, p.docs.DELIVERY);
  assert.equal(pack.code, 0, pack.out);

  const noRuns = makeCriticReport(pack.json, { docType: 'DELIVERY' });
  delete noRuns.verification_runs;
  const r1 = submitRaw(p.root, p.docs.DELIVERY, noRuns, 'runs-missing.json', ['--author-session', AUTHOR_SESSION_ID]);
  assert.equal(r1.code, 1, r1.out);
  assert.ok(findingsOf(r1, 'REVIEW-VERIFICATION-RUNS-MISSING').length >= 1, r1.out);

  const failedRun = makeCriticReport(pack.json, { docType: 'DELIVERY' });
  failedRun.verification_runs = [{ command: 'node --test', exit_code: 1, summary: '复跑失败' }];
  const r2 = submitRaw(p.root, p.docs.DELIVERY, failedRun, 'runs-failed.json', ['--author-session', AUTHOR_SESSION_ID]);
  assert.equal(r2.code, 1, r2.out);
  assert.ok(findingsOf(r2, 'REVIEW-VERIFICATION-RUNS-MISSING').some((f) => /exit_code/.test(f.message)), r2.out);
});

test('审查记录写入哈希链；手工改写记录后 stage-check 报 REVIEW-RECORD-TAMPERED', () => {
  const p = cloneProject(base);
  const pack = packReview(p.root, p.docs.PRD);
  const submit = submitReport(p.root, p.docs.PRD, makeCriticReport(pack.json), 'chain-pass.json');
  assert.equal(submit.code, 0, submit.out);
  const stored = JSON.parse(readText(p.root, submit.json.result_path));
  assert.ok(typeof stored.record_hash === 'string' && stored.record_hash.startsWith('sha256:'), '记录必须带 record_hash');
  assert.equal(stored.session.critic_session, CRITIC_SESSION_ID);
  assert.equal(stored.session.isolated, true);
  assert.equal(stored.standards_checked.length, 1);
  assert.equal(stored.review_policy.sessionIsolation, 'enforce');

  const tampered = { ...stored, finding_count: 99 };
  writeText(p.root, submit.json.result_path, JSON.stringify(tampered, null, 2) + '\n');
  const stage = runGate(p.root, ['stage-check', '--phase', 'G1']);
  assert.equal(stage.code, 1, stage.out);
  assert.ok(findingsOf(stage, 'REVIEW-RECORD-TAMPERED').length >= 1, stage.out);
});

test('项目策略关闭强制项时旧式报告仍可提交；策略文件非法时回退默认并继续强制', () => {
  const p = cloneProject(base);
  writePolicy(p.root, {
    schema_version: 1,
    sessionIsolation: 'off',
    requireStandardsEvidence: false,
    requireVerificationRuns: false,
    requireManualReview: false,
    junitMetadata: 'advisory',
  });
  const pack = packReview(p.root, p.docs.DELIVERY);
  const legacy = submitRaw(p.root, p.docs.DELIVERY, makeCriticReport(pack.json, { omitIntegrity: true }), 'legacy-pass.json', ['--author-session', AUTHOR_SESSION_ID]);
  assert.equal(legacy.code, 0, legacy.out);

  const q = cloneProject(base);
  writeText(q.root, POLICY_REL, '{ not-json');
  const pack2 = packReview(q.root, q.docs.PRD);
  assert.equal(pack2.code, 0, pack2.out);
  assert.ok(Array.isArray(pack2.json.review_policy.warnings) && pack2.json.review_policy.warnings.length >= 1, '非法策略必须产生 warnings');
  const strict = submitRaw(q.root, q.docs.PRD, makeCriticReport(pack2.json, { omitIntegrity: true }), 'strict-fallback.json', ['--author-session', AUTHOR_SESSION_ID]);
  assert.equal(strict.code, 1, strict.out);
  assert.ok(findingsOf(strict, 'REVIEW-SESSION-MISSING').length >= 1, strict.out);
});

test('junitMetadata=required 时缺执行时间/CI 链接报 EVIDENCE-JUNIT-META；补齐后清零', () => {
  const p = cloneProject(base);
  writePolicy(p.root, {
    schema_version: 1,
    sessionIsolation: 'off',
    requireStandardsEvidence: false,
    requireVerificationRuns: false,
    requireManualReview: false,
    junitMetadata: 'required',
  });
  const missing = runGate(p.root, ['lint', '--junit', JUNIT_REL]);
  assert.ok(findingsOf(missing, 'EVIDENCE-JUNIT-META').length >= 2, missing.out);

  const now = new Date().toISOString();
  writeJunit(p.root, `<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="auth" tests="1" failures="0" errors="0" skipped="0" timestamp="${now}">
  <properties>
    <property name="sdlc.executed_at" value="${now}"/>
    <property name="sdlc.ci_run_url" value="https://ci.example.com/runs/1"/>
  </properties>
  <testcase classname="com.riccon.auth.CardFreezeServiceTest" name="freezeRejectsConsumption" time="0.01"/>
</testsuite>
`);
  const ok = runGate(p.root, ['lint', '--junit', JUNIT_REL]);
  assert.equal(findingsOf(ok, 'EVIDENCE-JUNIT-META').length, 0, ok.out);

  const future = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  writeJunit(p.root, `<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="auth" tests="1" failures="0" errors="0" skipped="0" timestamp="${future}">
  <properties>
    <property name="sdlc.ci_run_url" value="https://ci.example.com/runs/1"/>
  </properties>
  <testcase classname="com.riccon.auth.CardFreezeServiceTest" name="freezeRejectsConsumption" time="0.01"/>
</testsuite>
`);
  const bad = runGate(p.root, ['lint', '--junit', JUNIT_REL]);
  assert.ok(findingsOf(bad, 'EVIDENCE-JUNIT-META').some((f) => /未来时间戳/.test(f.message)), bad.out);
});

test('基线降级可见化：无 Git 时 lint/stage-check 输出 notChecked；基线引用不可解析时标记 degraded', () => {
  const p = cloneProject(base);
  const lint = runGate(p.root, ['lint']);
  assert.ok(Array.isArray(lint.json.extra.notChecked) && lint.json.extra.notChecked.some((s) => /基线保护未执行/.test(s)), lint.out);
  assert.equal(lint.json.extra.available, false, lint.out);
  const stage = runGate(p.root, ['stage-check', '--phase', 'G1']);
  assert.ok((stage.json.notChecked || []).some((s) => /基线保护未执行/.test(s)), stage.out);

  const g = cloneProject(base);
  const init = spawnSync('git', ['-C', g.root, 'init'], { encoding: 'utf8' });
  assert.equal(init.status, 0, init.stderr);
  spawnSync('git', ['-C', g.root, 'config', 'user.email', 'test@example.com'], { encoding: 'utf8' });
  spawnSync('git', ['-C', g.root, 'config', 'user.name', 'Tester'], { encoding: 'utf8' });
  spawnSync('git', ['-C', g.root, 'add', '-A'], { encoding: 'utf8' });
  const commit = spawnSync('git', ['-C', g.root, 'commit', '-m', 'baseline'], { encoding: 'utf8' });
  assert.equal(commit.status, 0, commit.stderr);
  const degraded = runGate(g.root, ['lint'], { env: { SDLC_BASE_REF: 'refs/heads/definitely-missing' } });
  assert.equal(degraded.json.extra.degraded, true, degraded.out);
  assert.ok((degraded.json.extra.notChecked || []).some((s) => /基线保护已降级/.test(s)), degraded.out);
});

test('G0 kit 漂移：修改或删除 replace 托管文件被拦截', () => {
  const drift = cloneProject(base);
  writeText(drift.root, 'contracts/meta.json', readText(drift.root, 'contracts/meta.json') + '\n');
  const r1 = runGate(drift.root, ['stage-check', '--phase', 'G0']);
  assert.equal(r1.code, 1, r1.out);
  assert.ok(findingsOf(r1, 'STAGE-CHECK-GATE').some((f) => /kit 漂移/.test(f.message)), r1.out);

  const missing = cloneProject(base);
  removeFile(missing.root, 'contracts/meta.json');
  const r2 = runGate(missing.root, ['stage-check', '--phase', 'G0']);
  assert.equal(r2.code, 1, r2.out);
  assert.ok(findingsOf(r2, 'STAGE-CHECK-GATE').some((f) => /kit 托管文件缺失/.test(f.message)), r2.out);

  const clean = runGate(base.root, ['stage-check', '--phase', 'G0']);
  assert.equal(clean.code, 0, clean.out);
  assert.ok((clean.json.evidence || []).some((e) => /kit 漂移校验通过/.test(e)), clean.out);
});

test('G0 kit 漂移：replace 文件 CRLF/LF 换行差异不误报，内容篡改仍拦截', () => {
  const p = cloneProject(base);
  const manifest = JSON.parse(readText(p.root, 'docs/00-governance/kit-manifest.json'));
  const replaceRels = Object.entries(manifest.files)
    .filter(([, entry]) => entry && entry.policy === 'replace')
    .map(([rel]) => rel);
  assert.ok(replaceRels.length >= 60, `replace 条目不足：${replaceRels.length}`);
  for (const rel of replaceRels) {
    const raw = readText(p.root, rel);
    if (raw.includes('\n')) writeText(p.root, rel, raw.replace(/\r?\n/g, '\r\n'));
  }
  const crlf = runGate(p.root, ['stage-check', '--phase', 'G0']);
  assert.equal(crlf.code, 0, crlf.out);
  assert.ok((crlf.json.evidence || []).some((e) => /kit 漂移校验通过/.test(e)), crlf.out);

  const tampered = cloneProject(base);
  writeText(tampered.root, 'contracts/meta.json', readText(tampered.root, 'contracts/meta.json').replace(/\r?\n/g, '\r\n') + '\r\n');
  const bad = runGate(tampered.root, ['stage-check', '--phase', 'G0']);
  assert.equal(bad.code, 1, bad.out);
  assert.ok(findingsOf(bad, 'STAGE-CHECK-GATE').some((f) => /kit 漂移/.test(f.message)), bad.out);
});
