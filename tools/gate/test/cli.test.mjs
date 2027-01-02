import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  REPO_BUNDLE, contracts, findingsOf, makeTempDir, ruleIds, runBundle, runGate, runRepoCli, writeText,
} from './helpers/sandbox.mjs';

const meta = contracts().meta;

test('version / --version 输出契约版本 4.1.0 / v4.0', () => {
  const v = runRepoCli(['version', '--json']);
  assert.equal(v.code, 0, v.out);
  assert.deepEqual(v.json, { packVersion: '4.1.0', kitVersion: '4.1.0', templateVersion: 'v4.0' });
  assert.equal(meta.packVersion, v.json.packVersion);

  const alias = runRepoCli(['--version', '--json']);
  assert.equal(alias.code, 0, alias.out);
  assert.deepEqual(alias.json, v.json);

  const human = runRepoCli(['version']);
  assert.equal(human.code, 0, human.out);
  assert.match(human.stdout, /sdlc-gate 4\.1\.0 \(kit 4\.1\.0, template v4\.0\)/);
});

test('--help 只列出保留的 9 组核心命令，不暴露旧流程命令', () => {
  const res = runBundle(REPO_BUNDLE, ['--help']);
  assert.equal(res.code, 0, res.out);
  for (const cmd of ['version', 'lint', 'docpack', 'trace', 'stage-check', 'review', 'change impact', 'archive --file <文档> [--date YYYYMMDD]', 'report [--repo-root <dir>] [--json]']) {
    assert.ok(res.stdout.includes(cmd), `help 缺少命令 ${cmd}`);
  }
  for (const removed of ['approve', 'approval-payload', 'review-card', 'context', 'handoff', 'runners', 'metrics', 'migrate']) {
    assert.ok(!res.stdout.includes(removed), `help 不应出现已删命令 ${removed}`);
  }
});

test('已删除旧命令统一返回 exit 2 与 GATE-ARGS-UNKNOWN', () => {
  const removed = [
    'approve', 'approval-payload', 'review-card', 'review-card-payload', 'review-card-sign',
    'context', 'handoff', 'runners', 'review-pack', 'review-submit', 'review-prepare',
    'review-self', 'review-status', 'obligations', 'exception', 'audit', 'metrics',
    'rework', 'rework-baseline', 'reflow', 'converge', 'retry', 'exec', 'pre-release',
    'check', 'matrix', 'check-diff', 'inventory', 'dependency-index', 'sync-standards', 'migrate', 'gate',
  ];
  for (const cmd of removed) {
    const res = runRepoCli([cmd, '--json']);
    assert.equal(res.code, 2, `${cmd} 应 exit 2，实际 ${res.code}: ${res.out}`);
    assert.ok(res.json, `${cmd} 应输出 JSON：${res.out}`);
    assert.equal(res.json.rule_id, 'GATE-ARGS-UNKNOWN', `${cmd} rule_id`);
    assert.equal(res.json.exitCode, 2);
    assert.equal(res.json.ok, false);
    assert.match(res.json.message, /未知子命令/);
  }
});

test('未知参数、缺值与非法子动作 fail-closed 返回 exit 2 GATE-ARGS-UNKNOWN', () => {
  const cases = [
    ['lint', '--bogus-flag', '--json'],
    ['lint', '--path', '--json'],
    ['lint', '--path=', '--json'],
    ['lint', 'extra-positional', '--json'],
    ['version', 'extra', '--json'],
    ['version', '--repo-root', '.', '--json'],
    ['stage-check', '--json'],
    ['stage-check', '--phase', 'G9', '--json'],
    ['stage-check', '--phase', 'G0', '--bogus', '--json'],
    ['review', '--json'],
    ['review', 'other', '--json'],
    ['review', 'pack', '--json'],
    ['review', 'submit', '--file', 'docs/x.md', '--json'],
    ['review', 'pack', '--file', 'docs/x.md', '--report', 'r.json', '--json'],
    ['change', '--json'],
    ['change', 'other', '--json'],
    ['change', 'impact', '--json'],
    ['docpack', 'bogus', '--json'],
    ['docpack', 'build', 'extra', '--json'],
    ['trace', 'extra', '--json'],
    ['report', 'extra', '--json'],
    ['report', '--path', 'docs/x.md', '--json'],
    ['report', '--file', 'docs/x.md', '--json'],
    ['report', '--repo-root', '--json'],
  ];
  for (const args of cases) {
    const res = runRepoCli(args);
    assert.equal(res.code, 2, `${args.join(' ')} 应 exit 2，实际 ${res.code}: ${res.out}`);
    assert.ok(res.json, `${args.join(' ')} 应输出 JSON：${res.out}`);
    assert.equal(res.json.rule_id, 'GATE-ARGS-UNKNOWN', `${args.join(' ')} rule_id：${res.out}`);
  }
});

test('report 只读观测：空项目 --json 输出 summary 且 exit 0，human 文本包含聚合摘要', () => {
  const empty = makeTempDir('sdlc-cli-report-');
  const res = runGate(empty, ['report', '--json']);
  assert.equal(res.code, 0, res.out);
  assert.ok(res.json, res.out);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.exitCode, 0);
  assert.equal(res.json.command, 'report');
  assert.equal(res.json.readOnly, true);
  assert.equal(res.json.summary.reviews.total, 0);
  assert.equal(res.json.summary.tasks.count, 0);
  assert.equal(res.json.summary.deliveries.count, 0);
  assert.equal(res.json.summary.documents.total, 0);
  assert.equal(res.json.evals.available, false);

  const human = runGate(empty, ['report'], { json: false });
  assert.equal(human.code, 0, human.out);
  assert.match(human.stdout, /\[sdlc-gate\] report/);
  assert.match(human.stdout, /reviews:/);
  assert.match(human.stdout, /tasks:/);
  assert.match(human.stdout, /deliveries:/);
  assert.match(human.stdout, /documents:/);
});

test('环境与输入错误 fail-closed：空项目、缺失路径、无法归类文档', () => {
  const empty = makeTempDir('sdlc-cli-empty-');
  const lintEmpty = runGate(empty, ['lint']);
  assert.equal(lintEmpty.code, 2, lintEmpty.out);
  assert.equal(lintEmpty.json.findings[0].rule_id, 'GATE-ENV-NO-DOCS');

  const missing = runGate(empty, ['lint', '--path', 'docs/nope.md']);
  assert.equal(missing.code, 2, missing.out);
  assert.equal(missing.json.findings[0].rule_id, 'GATE-ENV-NO-DOCS');

  writeText(empty, 'docs/requirements/unknown-doc.md', '# 未登记类型\n\n正文。\n');
  const unrecognized = runGate(empty, ['lint', '--path', 'docs/requirements/unknown-doc.md']);
  assert.equal(unrecognized.code, 2, unrecognized.out);
  assert.equal(unrecognized.json.findings[0].rule_id, 'GATE-ENV-UNRECOGNIZED');

  const dp = runGate(empty, ['docpack', 'verify']);
  assert.equal(dp.code, 2, dp.out);
  assert.equal(dp.json.findings[0].rule_id, 'GATE-ENV-NO-DOCS');

  const stage = runGate(path.join(empty, 'non-existent-root'), ['stage-check', '--phase', 'G0']);
  assert.equal(stage.code, 2, stage.out);
  assert.equal(stage.json.findings[0].rule_id, 'GATE-ENV-NO-DOCS');
});
