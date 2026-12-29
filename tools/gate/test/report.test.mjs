import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  DEFAULT_TASK, cleanupTemp, cloneProject, createCleanProject, listFilesRecursive, makeTempDir,
  mutateDoc, runGate, sha256File, writeText,
} from './helpers/sandbox.mjs';

let base;
before(() => { base = createCleanProject({ prefix: 'sdlc-report-base-' }); });
after(() => { if (base) cleanupTemp(base.root); });

function snapshotTree(root) {
  const map = {};
  for (const rel of listFilesRecursive(root)) map[rel] = sha256File(path.join(root, rel));
  return map;
}

test('report 空项目：只读、exit 0、各聚合为 0 且不创建任何文件', () => {
  const root = makeTempDir('sdlc-report-empty-');
  const beforeFiles = listFilesRecursive(root);
  const res = runGate(root, ['report', '--json']);
  assert.equal(res.code, 0, res.out);
  assert.ok(res.json, res.out);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.exitCode, 0);
  assert.equal(res.json.command, 'report');
  assert.equal(res.json.readOnly, true);
  assert.equal(res.json.reviews.total, 0);
  assert.equal(res.json.reviews.passed, 0);
  assert.equal(res.json.reviews.blocking, 0);
  assert.equal(res.json.reviews.invalidCount, 0);
  assert.equal(res.json.reviews.totalAttempts, 0);
  assert.deepEqual(res.json.reviews.attemptsHistogram, { '1': 0, '2': 0, '3+': 0 });
  assert.equal(res.json.tasks.available, true);
  assert.equal(res.json.tasks.count, 0);
  assert.equal(res.json.tasks.averageGeneratedBytes, 0);
  assert.equal(res.json.deliveries.count, 0);
  assert.equal(res.json.documents.total, 0);
  assert.equal(res.json.evals.available, false);
  assert.equal(res.json.summary.reviews.total, 0);
  assert.equal(res.json.summary.documents.total, 0);
  assert.deepEqual(listFilesRecursive(root), beforeFiles);
});

test('report 干净项目：聚合审查/TASK 体积/DELIVERY 证据与计划/文档计数，且只读不改文件', () => {
  const before = snapshotTree(base.root);
  const res = runGate(base.root, ['report', '--json']);
  assert.equal(res.code, 0, res.out);
  const j = res.json;
  assert.ok(j, res.out);
  assert.equal(j.ok, true);
  assert.equal(j.exitCode, 0);
  assert.equal(j.command, 'report');
  assert.equal(j.readOnly, true);
  assert.equal(j.reviews.total, 21);
  assert.equal(j.reviews.passed, 21);
  assert.equal(j.reviews.blocking, 0);
  assert.equal(j.reviews.invalidCount, 0);
  assert.equal(j.reviews.totalAttempts, 21);
  assert.deepEqual(j.reviews.attemptsHistogram, { '1': 21, '2': 0, '3+': 0 });
  assert.equal(j.reviews.passRate, 1);
  assert.equal(j.reviews.firstPassRate, 1);
  assert.equal(j.reviews.withEvidenceHash, 1);
  assert.equal(j.reviews.bundleHashRecords, 0);
  assert.equal(j.reviews.totalFindings, 0);
  assert.deepEqual(j.reviews.findingsByDimension, {});
  assert.deepEqual(j.reviews.findingsBySeverity, {});

  assert.equal(j.tasks.available, true);
  assert.equal(j.tasks.count, 1);
  assert.equal(j.tasks.over64KB, 0);
  assert.equal(j.tasks.over200KB, 0);
  const task = j.tasks.perTask[0];
  assert.equal(task.code, DEFAULT_TASK);
  assert.equal(task.file, base.docs.TASK);
  assert.ok(task.generatedBytes > 0, res.out);
  assert.ok(task.totalBytes >= task.generatedBytes, res.out);
  assert.equal(task.sizeWarning, null);
  assert.equal(j.tasks.maxGeneratedBytes, task.generatedBytes);
  assert.equal(j.tasks.averageGeneratedBytes, task.generatedBytes);
  assert.equal(task.coverageComplete, true, res.out);
  assert.ok(task.contextBytesBySource && task.contextBytesBySource['MOD-AUTH'] > 0, res.out);
  assert.equal(task.maxSourceCode, 'MOD-AUTH', res.out);
  assert.ok(task.maxSourceKB > 0, res.out);

  assert.equal(j.deliveries.count, 1);
  assert.equal(j.deliveries.reviewedPassed, 1);
  assert.equal(j.deliveries.withEvidenceHash, 1);
  assert.equal(j.deliveries.withPlan, 1);
  const delivery = j.deliveries.perDelivery[0];
  assert.equal(delivery.task, DEFAULT_TASK);
  assert.equal(delivery.reviewedPassed, true);
  assert.equal(delivery.hasEvidenceHash, true);
  assert.equal(delivery.planExists, true);
  assert.ok(delivery.reviewFile && delivery.reviewFile.startsWith('.sdlc/reviews/'), res.out);
  assert.ok(delivery.reviewFile.endsWith('.json'), res.out);

  assert.equal(j.documents.total, 22);
  assert.equal(j.documents.byType.TASK, 1);
  assert.equal(j.documents.byType.TASKLIST, 1);
  assert.equal(j.documents.byType.DELIVERY, 1);
  assert.equal(j.documents.byType.CR, 1);
  assert.equal(j.documents.byType.TR, 1);
  assert.equal(j.documents.byType.BUG, 1);
  assert.equal(j.documents.cr, 1);
  assert.equal(j.documents.tr, 1);
  assert.equal(j.documents.bug, 1);
  assert.equal(j.evals.available, false);
  assert.equal(j.summary.reviews.total, 21);
  assert.equal(j.summary.tasks.count, 1);
  assert.equal(j.summary.deliveries.reviewedPassed, 1);
  assert.equal(j.summary.documents.total, 22);
  assert.deepEqual(snapshotTree(base.root), before);
});

test('report 聚合：阻断/多次尝试/finding 维度与严重度/非法 JSON/子目录忽略/旧记录兼容/evals 摘要', () => {
  const p = cloneProject(base, 'sdlc-report-custom-');
  const root = p.root;
  try {
    writeText(root, '.sdlc/reviews/custom-blocking.json', JSON.stringify({
      schema_version: 'critic-result/v1',
      target: 'docs/requirements/auth/auth-mod.md',
      target_hash: 'sha256:' + 'a'.repeat(64),
      verdict: 'revise',
      blocking_count: 1,
      finding_count: 2,
      findings: [
        { severity: 'major', dimension: 'spec-correctness', location: '§1', summary: 's1', evidence: 'e1', suggestion: 'x' },
        { severity: 'minor', dimension: 'tests-evidence', location: '§2', summary: 's2', evidence: 'e2', suggestion: 'y' },
      ],
      attempts: [
        { target_hash: 'sha256:' + 'a'.repeat(64), verdict: 'revise', blocking_count: 1, finding_count: 2 },
        { target_hash: 'sha256:' + 'a'.repeat(64), verdict: 'revise', blocking_count: 1, finding_count: 1 },
        { target_hash: 'sha256:' + 'a'.repeat(64), verdict: 'revise', blocking_count: 1, finding_count: 2 },
      ],
      bundle_hash: 'sha256:' + 'b'.repeat(64),
      evidence_hash: 'sha256:' + 'c'.repeat(64),
    }, null, 2) + '\n');
    // 旧记录兼容：无 attempts/bundle_hash/evidence_hash 字段，按 1 次尝试计
    writeText(root, '.sdlc/reviews/legacy-pass.json', JSON.stringify({
      schema_version: 'critic-result/v1',
      target: 'docs/requirements/prd-100-auth.md',
      target_hash: 'sha256:' + 'd'.repeat(64),
      verdict: 'pass',
      blocking_count: 0,
      findings: [],
    }, null, 2) + '\n');
    writeText(root, '.sdlc/reviews/broken.json', '{ not-json');
    writeText(root, '.sdlc/reviews/sub/ignored.json', JSON.stringify({
      schema_version: 'critic-result/v1', target: 'docs/ignored.md', verdict: 'pass', blocking_count: 0,
    }));
    writeText(root, '.sdlc/reviews/notes.txt', 'ignored');
    writeText(root, '.sdlc/evals/summary.json', JSON.stringify({
      schema_version: 'eval-report/v1',
      generatedAt: '2026-12-29T00:00:00.000Z',
      passRate: 0.75,
      summary: { total: 4, passed: 3, failed: 1, passRate: 0.75, threshold: 0.8, ok: false },
    }, null, 2) + '\n');

    const before = snapshotTree(root);
    const res = runGate(root, ['report', '--json']);
    assert.equal(res.code, 0, res.out);
    const j = res.json;
    assert.ok(j, res.out);
    assert.equal(j.reviews.total, 23);
    assert.equal(j.reviews.passed, 22);
    assert.equal(j.reviews.blocking, 1);
    assert.equal(j.reviews.invalidCount, 1);
    assert.equal(j.reviews.totalAttempts, 25);
    assert.deepEqual(j.reviews.attemptsHistogram, { '1': 22, '2': 0, '3+': 1 });
    assert.equal(j.reviews.passRate, 22 / 23);
    assert.equal(j.reviews.firstPassRate, 22 / 23);
    assert.equal(j.reviews.totalFindings, 2);
    assert.deepEqual(j.reviews.findingsByDimension, { 'spec-correctness': 1, 'tests-evidence': 1 });
    assert.deepEqual(j.reviews.findingsBySeverity, { major: 1, minor: 1 });
    assert.equal(j.reviews.withEvidenceHash, 2);
    assert.equal(j.reviews.bundleHashRecords, 1);
    assert.equal(j.reviews.uniqueBundleHashes, 1);
    const blockingRecord = j.reviews.records.find((r) => r.file === 'custom-blocking.json');
    assert.ok(blockingRecord, res.out);
    assert.equal(blockingRecord.verdict, 'revise');
    assert.equal(blockingRecord.passed, false);
    assert.equal(blockingRecord.attempts, 3);
    assert.equal(blockingRecord.bundle_hash, 'sha256:' + 'b'.repeat(64));
    assert.equal(blockingRecord.has_evidence_hash, true);
    const legacyRecord = j.reviews.records.find((r) => r.file === 'legacy-pass.json');
    assert.ok(legacyRecord, res.out);
    assert.equal(legacyRecord.attempts, 1);
    assert.equal(legacyRecord.passed, true);
    assert.equal(legacyRecord.bundle_hash, null);
    assert.equal(legacyRecord.has_evidence_hash, false);

    assert.equal(j.deliveries.count, 1);
    assert.equal(j.deliveries.reviewedPassed, 1);
    assert.equal(j.deliveries.withEvidenceHash, 1);
    assert.equal(j.deliveries.withPlan, 1);

    assert.equal(j.evals.available, true);
    assert.equal(j.evals.path, '.sdlc/evals/summary.json');
    assert.equal(j.evals.schema_version, 'eval-report/v1');
    assert.equal(j.evals.passRate, 0.75);
    assert.equal(j.evals.ok, false);
    assert.equal(j.evals.summary.total, 4);
    assert.equal(j.summary.evals.available, true);
    assert.equal(j.summary.evals.passRate, 0.75);
    assert.equal(j.summary.evals.ok, false);
    assert.equal(j.summary.reviews.total, 23);
    assert.deepEqual(snapshotTree(root), before);

    // 非 eval-report/v1 摘要不采信，且不报错
    writeText(root, '.sdlc/evals/summary.json', JSON.stringify({ schema_version: 'v0', passRate: 1 }));
    const invalidEval = runGate(root, ['report', '--json']);
    assert.equal(invalidEval.code, 0, invalidEval.out);
    assert.equal(invalidEval.json.evals.available, false);
    assert.match(String(invalidEval.json.evals.reason || ''), /eval-report\/v1/);
  } finally {
    cleanupTemp(root);
  }
});

test('report 软预算 64KB：生成区超限提示 64KB 与最大来源贡献', () => {
  const p = cloneProject(base, 'sdlc-report-soft64-');
  try {
    const bulkRows = [];
    for (let i = 1; i <= 99; i++) {
      const id = `BR-BULK-01-${String(i).padStart(2, '0')}`;
      bulkRows.push(`| ${id} | 条件-${i}：${'需要完整校验字段与状态值；'.repeat(8)} | 结果-${i}：${'返回结果码 0 或 100001 并保持数据一致；'.repeat(6)} | 公式-${i}：无计算，不涉及时间 | 正例-${i} | 反例-${i} |`);
    }
    mutateDoc(p.root, p.docs.MOD, (s) => s.replace(
      '| BR-AUTH-01-01 | 持卡人完成实名核验且卡片当前状态为正常 | 卡片消费权限立即中止并生成挂失记录 | 规则值按整数记录；时区 UTC+8 | 实名持卡人挂失本人卡片后消费请求被拒绝 | 非本人未通过核验时提交挂失被拦截且原状态不变 |',
      [
        '| BR-AUTH-01-01 | 持卡人完成实名核验且卡片当前状态为正常 | 卡片消费权限立即中止并生成挂失记录 | 规则值按整数记录；时区 UTC+8 | 实名持卡人挂失本人卡片后消费请求被拒绝 | 非本人未通过核验时提交挂失被拦截且原状态不变 |',
        ...bulkRows,
      ].join('\n'),
    ));
    const res = runGate(p.root, ['report', '--json']);
    assert.equal(res.code, 0, res.out);
    const item = res.json.tasks.perTask[0];
    assert.ok(item.generatedBytes > 64 * 1024, res.out);
    assert.match(String(item.sizeWarning || ''), /64KB/, res.out);
    assert.match(String(item.sizeWarning || ''), /最大来源 MOD-AUTH/, res.out);
    assert.equal(item.maxSourceCode, 'MOD-AUTH', res.out);
    assert.equal(res.json.tasks.over64KB, 1, res.out);
    assert.equal(res.json.tasks.over200KB, 1, res.out);
    assert.equal(res.json.summary.tasks.over64KB, 1, res.out);
  } finally {
    cleanupTemp(p.root);
  }
});

test('report 参数与环境错误：非法参数 exit 2 GATE-ARGS-UNKNOWN，缺失项目根目录 exit 2 GATE-ENV-NO-DOCS', () => {
  const empty = makeTempDir('sdlc-report-err-');
  const cases = [
    ['report', '--path', 'docs/x.md', '--json'],
    ['report', '--file', 'docs/x.md', '--json'],
    ['report', 'extra', '--json'],
  ];
  for (const args of cases) {
    const res = runGate(empty, args);
    assert.equal(res.code, 2, `${args.join(' ')} 应 exit 2，实际 ${res.code}: ${res.out}`);
    assert.ok(res.json, `${args.join(' ')} 应输出 JSON：${res.out}`);
    assert.equal(res.json.rule_id, 'GATE-ARGS-UNKNOWN', `${args.join(' ')} rule_id：${res.out}`);
  }
  const missing = path.join(empty, 'does-not-exist');
  const res = runGate(missing, ['report', '--json']);
  assert.equal(res.code, 2, res.out);
  assert.ok(res.json, res.out);
  assert.equal(res.json.rule_id, 'GATE-ENV-NO-DOCS', res.out);
  assert.equal(res.json.exitCode, 2);
  assert.equal(res.json.ok, false);
});
