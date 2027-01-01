import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  DEFAULT_TASK, cleanupTemp, cloneProject, createCleanProject, findingsOf, makeCriticReport,
  mutateDoc, packReview, readText, removeFile, replaceOnce, runGate, submitReport, writeJunit, writeText,
} from './helpers/sandbox.mjs';

let base;
before(() => { base = createCleanProject({ prefix: 'sdlc-dtr-base-' }); });
after(() => { if (base) cleanupTemp(base.root); });

// ---------------------------------------------------------------- docpack

test('docpack build → verify 通过，生成区切片与校验值落盘（focused 紧凑投影）', () => {
  const p = cloneProject(base);
  const build = runGate(p.root, ['docpack', 'build', '--task', DEFAULT_TASK]);
  assert.equal(build.code, 0, build.out);
  assert.equal(build.json.tasks[0].ok, true);
  assert.equal(build.json.tasks[0].sliceCount, 1);
  assert.ok(build.json.tasks[0].contextCoverage, build.out);
  assert.equal(build.json.tasks[0].contextCoverage.complete, true, build.out);
  assert.ok(build.json.tasks[0].contextBytesBySource['MOD-AUTH'] > 0, build.out);

  const verify = runGate(p.root, ['docpack', 'verify', '--task', DEFAULT_TASK]);
  assert.equal(verify.code, 0, verify.out);
  assert.equal(verify.json.ok, true);
  assert.equal(verify.json.findings.length, 0);
  assert.ok(verify.json.tasks[0].contextCoverage, verify.out);
  assert.ok(verify.json.tasks[0].contextBytesBySource['MOD-AUTH'] > 0, verify.out);

  const raw = readText(p.root, p.docs.TASK);
  assert.match(raw, /<!-- SDLC:GENERATED:BEGIN -->/);
  assert.match(raw, /^ctx: §7$/m);
  assert.match(raw, /<!-- ctx:manifest/);
  assert.match(raw, /doc=MOD-AUTH path=docs\/requirements\/auth\/auth-mod\.md v=v1\.0 decl=7 sections=7[, ]/);
  assert.match(raw, /doc_hash=[0-9a-f]{16}/);
  assert.match(raw, /<!-- ctx:MOD-AUTH -->/);
  assert.match(raw, /\|BR-AUTH-01-01\|/);
  assert.match(raw, /<!-- ctx:end -->/);
  assert.match(raw, /\| MOD-AUTH \| 上游模块需求文档 \| docs\/requirements\/auth\/auth-mod\.md \| v1\.0 \| §7 \| [0-9a-f]{12} \|/);
  assert.doesNotMatch(raw, /<!-- ctx:begin code="MOD-AUTH"/);
});

test('上游变更后 verify 拒绝（TASK-SLICE-SET-MATCH），refresh 后恢复通过', () => {
  const p = cloneProject(base);
  mutateDoc(p.root, p.docs.MOD, (s) => s.replace('持卡人完成实名核验且卡片当前状态为正常', '持卡人完成实名核验且卡片当前状态为正常（已更新）'));

  const stale = runGate(p.root, ['docpack', 'verify', '--task', DEFAULT_TASK]);
  assert.equal(stale.code, 1, stale.out);
  const sf = findingsOf(stale, 'TASK-SLICE-SET-MATCH');
  assert.ok(sf.length >= 1, stale.out);
  assert.ok(sf.some((f) => /slice_sha256 已变化/.test(f.message) || /可能被手改/.test(f.message) || /doc_hash 已变化/.test(f.message)), stale.out);

  const refreshed = runGate(p.root, ['docpack', 'refresh', '--task', DEFAULT_TASK]);
  assert.equal(refreshed.code, 0, refreshed.out);
  assert.match(readText(p.root, p.docs.TASK), /持卡人完成实名核验且卡片当前状态为正常（已更新）/);

  const ok = runGate(p.root, ['docpack', 'verify', '--task', DEFAULT_TASK]);
  assert.equal(ok.code, 0, ok.out);
  assert.equal(ok.json.findings.length, 0);
});

test('手改 TASK §3 生成区内容被 verify 拒绝', () => {
  const p = cloneProject(base);
  const raw = readText(p.root, p.docs.TASK);
  const b = raw.indexOf('<!-- ctx:MOD-AUTH -->');
  const e = raw.indexOf('<!-- ctx:end -->', b);
  const block = raw.slice(b, e);
  assert.ok(block.includes('BR-AUTH-01-01'));
  writeText(p.root, p.docs.TASK, raw.slice(0, b) + block.replace('BR-AUTH-01-01', 'BR-AUTH-01-99') + raw.slice(e));

  const res = runGate(p.root, ['docpack', 'verify', '--task', DEFAULT_TASK]);
  assert.equal(res.code, 1, res.out);
  const findings = findingsOf(res, 'TASK-SLICE-SET-MATCH');
  assert.ok(findings.some((f) => /可能被手改/.test(f.message)), res.out);
  assert.ok(findingsOf(res, 'TASK-CONTEXT-INCOMPLETE').length >= 1, res.out);
});

test('docpack 过滤参数持久化与校验：不一致或 clear 不匹配返回 TASK-SLICE-SET-MATCH', () => {
  const p = cloneProject(base);
  const built = runGate(p.root, ['docpack', 'build', '--task', DEFAULT_TASK, '--filter-ac', 'AC-AUTH-01-01']);
  assert.equal(built.code, 0, built.out);
  assert.match(readText(p.root, p.docs.TASK), /slice_filter:/);

  const same = runGate(p.root, ['docpack', 'verify', '--task', DEFAULT_TASK, '--filter-ac', 'AC-AUTH-01-01']);
  assert.equal(same.code, 0, same.out);

  const mismatch = runGate(p.root, ['docpack', 'verify', '--task', DEFAULT_TASK, '--filter-ac', 'AC-AUTH-01-02']);
  assert.equal(mismatch.code, 1, mismatch.out);
  assert.ok(findingsOf(mismatch, 'TASK-SLICE-SET-MATCH').some((f) => /过滤参数与任务包持久化/.test(f.message)), mismatch.out);

  const clear = runGate(p.root, ['docpack', 'verify', '--task', DEFAULT_TASK, '--clear-filter']);
  assert.equal(clear.code, 1, clear.out);
  assert.ok(findingsOf(clear, 'TASK-SLICE-SET-MATCH').some((f) => /校验参数=null/.test(f.message)), clear.out);

  const cleared = runGate(p.root, ['docpack', 'build', '--task', DEFAULT_TASK, '--clear-filter']);
  assert.equal(cleared.code, 0, cleared.out);
  assert.doesNotMatch(readText(p.root, p.docs.TASK), /slice_filter:/);
  assert.equal(runGate(p.root, ['docpack', 'verify', '--task', DEFAULT_TASK]).code, 0);
});

test('docpack 自动聚焦切片：保留任务相关页面/接口/表与通用规则，裁剪无关条目并输出体积统计', () => {
  const p = cloneProject(base, 'sdlc-docpack-focus-');
  const taskRel = p.docs.TASK;
  const apiRel = p.docs.API;
  const dbRel = p.docs.DB;
  const uiuxRel = p.docs.UIUX;

  mutateDoc(p.root, taskRel, (raw) => raw.replace(
    /(\| MOD-AUTH \| 上游模块需求文档 \|[^\n]*\n)/,
    `$1${[
      `| API-AUTH-001 | 接口文档 | ${apiRel} | v1.0 | §1、§2 | — |`,
      `| DB-AUTH-001 | 数据库设计 | ${dbRel} | v1.0 | §2 | — |`,
      `| UIUX-AUTH-001 | 界面交互规范 | ${uiuxRel} | v1.0 | §2、§4 | — |`,
    ].join('\n')}\n`,
  ));
  replaceOnce(p.root, taskRel, '## 5. 实现约束',
    '实现 `POST /v1/cards/freeze`（API-AUTH-001-01），读写 `card_freeze_record`，页面 P-01（FEAT-AUTH-01）。\n\n## 5. 实现约束');

  replaceOnce(p.root, apiRel, '## 3. 消息契约', [
    '#### API-AUTH-001-01 卡片冻结',
    '',
    '- 接口项：IF-AUTH-01；方法/路径：`POST /v1/cards/freeze`；operationId：`freezeCard`。',
    '- 成功响应：`data` 类型为 `CardFreezeResult`。',
    '',
    '#### CardFreezeResult',
    '',
    '| 字段 | 类型 | 可空 | 说明 |',
    '| --- | --- | --- | --- |',
    '| cardNo | string | 否 | 卡片编号 |',
    '',
    '#### API-AUTH-001-99 无关接口',
    '',
    '- 接口项：IF-AUTH-99；方法/路径：`GET /v1/unrelated`；operationId：`unrelated`。',
    '- 成功响应：无关接口上下文。',
    '',
    '## 3. 消息契约',
  ].join('\n'));

  replaceOnce(p.root, dbRel,
    '| card_freeze_record | 记录持卡人挂失冻结流水与操作留痕 |',
    [
      '| card_freeze_record | 记录持卡人挂失冻结流水与操作留痕（MOD-AUTH，数据级别：内部） |',
      '| unrelated_table | 无关业务表（MOD-OTHER，数据级别：内部） |',
    ].join('\n'));
  replaceOnce(p.root, dbRel, '## 3. 字段定义', [
    '### unrelated_table 表结构',
    '',
    '```sql',
    'CREATE TABLE unrelated_table (id BIGINT UNSIGNED NOT NULL);',
    '```',
    '',
    '## 3. 字段定义',
  ].join('\n'));

  replaceOnce(p.root, uiuxRel, '## 3. 视觉稿', [
    '| 页面 | 场景 | 关联需求 | 说明 |',
    '| --- | --- | --- | --- |',
    '| P-01 登录页 | 登录 | FEAT-AUTH-01 | 任务相关交互与反馈 |',
    '| P-99 其他页 | 其他 | FEAT-OTHER-01 | 无关页面交互 |',
    '',
    '## 3. 视觉稿',
  ].join('\n'));

  const built = runGate(p.root, ['docpack', 'build', '--task', DEFAULT_TASK]);
  assert.equal(built.code, 0, built.out);
  assert.ok(built.json.tasks[0].generatedBytes > 0, built.out);
  assert.equal(built.json.tasks[0].sizeWarning, null, built.out);
  const raw = readText(p.root, taskRel);
  assert.match(raw, /API-AUTH-001-01 卡片冻结/, raw);
  assert.match(raw, /CardFreezeResult/, raw);
  assert.doesNotMatch(raw, /API-AUTH-001-99/, raw);
  assert.match(raw, /P-01 登录页/, raw);
  assert.doesNotMatch(raw, /P-99 其他页/, raw);
  assert.match(raw, /card_freeze_record 表结构/, raw);
  assert.doesNotMatch(raw, /unrelated_table/, raw);
  assert.match(raw, /紧凑投影/, raw);
  assert.match(raw, /<!-- ctx:manifest/);
  assert.equal(built.json.tasks[0].contextCoverage.complete, true, built.out);
  assert.ok(built.json.tasks[0].contextCoverage.included.rules.includes('BR-AUTH-01-01'), built.out);
  assert.ok(built.json.tasks[0].contextCoverage.included.endpoints.includes('API-AUTH-001-01'), built.out);
  assert.ok(built.json.tasks[0].contextCoverage.included.tables.includes('card_freeze_record'), built.out);
  assert.ok(built.json.tasks[0].contextCoverage.included.pages.includes('P-01'), built.out);

  const verify = runGate(p.root, ['docpack', 'verify', '--task', DEFAULT_TASK]);
  assert.equal(verify.code, 0, verify.out);
  assert.ok(verify.json.tasks[0].generatedKB > 0, verify.out);
  assert.ok(verify.json.tasks[0].contextCoverage.complete, verify.out);

  // 存量 TASK 无 slice_focus 字段保持原全量切片，避免破坏既有已提交基线
  const legacy = cloneProject(p, 'sdlc-docpack-focus-legacy-');
  mutateDoc(legacy.root, taskRel, (raw) => raw.replace(/^slice_focus:.*\n/m, ''));
  const legacyBuild = runGate(legacy.root, ['docpack', 'build', '--task', DEFAULT_TASK]);
  assert.equal(legacyBuild.code, 0, legacyBuild.out);
  const legacyRaw = readText(legacy.root, taskRel);
  assert.doesNotMatch(legacyRaw, /紧凑投影/, legacyRaw);
  assert.match(legacyRaw, /<!-- ctx:begin code="MOD-AUTH" section="7"/, legacyRaw);
  assert.match(legacyRaw, /API-AUTH-001-99/, legacyRaw);
  assert.ok(legacyBuild.json.tasks[0].generatedBytes > built.json.tasks[0].generatedBytes, legacyBuild.out);
  const legacyVerify = runGate(legacy.root, ['docpack', 'verify', '--task', DEFAULT_TASK]);
  assert.equal(legacyVerify.code, 0, legacyVerify.out);
});

test('缺失上游引用与未知 TASK 被拒绝（TASK-UPSTREAM-MISSING / GATE-ENV-NO-DOCS）', () => {
  const p = cloneProject(base);
  mutateDoc(p.root, p.docs.TASK, (s) => s.replace(/^\| MOD-AUTH \|/m, '| MOD-NOPE |'));

  const build = runGate(p.root, ['docpack', 'build', '--task', DEFAULT_TASK]);
  assert.equal(build.code, 1, build.out);
  assert.ok(findingsOf(build, 'TASK-UPSTREAM-MISSING').some((f) => /MOD-NOPE 在受治理文档中不存在/.test(f.message)), build.out);

  const verify = runGate(p.root, ['docpack', 'verify', '--task', DEFAULT_TASK]);
  assert.equal(verify.code, 1, verify.out);
  assert.ok(findingsOf(verify, 'TASK-UPSTREAM-MISSING').some((f) => /任务包上游引用\/切片解析失败/.test(f.message)), verify.out);

  const none = runGate(base.root, ['docpack', 'build', '--task', 'TASK-NOPE-99-99']);
  assert.equal(none.code, 2, none.out);
  assert.equal(none.json.findings[0].rule_id, 'GATE-ENV-NO-DOCS');
});

// ---------------------------------------------------------------- trace

test('trace 正例：矩阵 17 项齐全、追溯有效、JUnit 真实通过', () => {
  const withJunit = runGate(base.root, ['trace', '--junit', '.sdlc/evidence/junit.xml']);
  assert.equal(withJunit.code, 0, withJunit.out);
  assert.equal(withJunit.json.findings.length, 0);

  const matrixOnly = runGate(base.root, ['trace']);
  assert.equal(matrixOnly.code, 0, matrixOnly.out);
});

test('TRACE-COVERAGE-JUNIT：failure/error/skipped、空文件、无 testcase、伪 testcase 均被拒绝', () => {
  const cases = [
    {
      name: 'failure-error-skipped',
      xml: `<?xml version="1.0"?><testsuite name="auth"><testcase classname="com.riccon.auth.CardFreezeServiceTest" name="freezeRejectsConsumption"><failure message="boom"/></testcase><testcase name="e"><error/></testcase><testcase name="s"><skipped/></testcase></testsuite>`,
      expect: /包含 failure\/error\/skipped 标签/,
      extra: /结果为失败\/错误\/跳过/,
    },
    { name: 'empty', xml: '', expect: /JUnit 文件为空/ },
    { name: 'no-testcase', xml: `<?xml version="1.0"?><testsuite name="auth"></testsuite>`, expect: /XML 中无 testcase/ },
    { name: 'malformed', xml: `<testsuite><testcase name="x"></testsuite>`, expect: /JUnit XML 校验失败/ },
    {
      name: 'fake-testcase',
      xml: `<?xml version="1.0"?><testsuite name="auth"><testcase classname="com.riccon.auth.CardFreezeServiceTest" name="otherTest"/></testsuite>`,
      expect: /在 JUnit 证据中不存在（未实际执行或标识伪造）/,
    },
  ];
  for (const c of cases) {
    const p = cloneProject(base);
    writeJunit(p.root, c.xml);
    const res = runGate(p.root, ['trace', '--junit', '.sdlc/evidence/junit.xml']);
    assert.equal(res.code, 1, `${c.name}: ${res.out}`);
    const fs = findingsOf(res, 'TRACE-COVERAGE-JUNIT');
    assert.ok(fs.some((f) => c.expect.test(f.message)), `${c.name} 未命中 ${c.expect}：${res.out}`);
    if (c.extra) assert.ok(fs.some((f) => c.extra.test(f.message)), `${c.name} 缺少次级提示：${res.out}`);
  }
});

test('TRACE-COVERAGE-JUNIT：TC 缺失 AC 关联与孤立 AC', () => {
  const p = cloneProject(base);
  replaceOnce(p.root, p.docs.TC, '| AC-AUTH-01-01 |', '| — |');
  const res = runGate(p.root, ['trace', '--junit', '.sdlc/evidence/junit.xml']);
  assert.equal(res.code, 1, res.out);
  const fs = findingsOf(res, 'TRACE-COVERAGE-JUNIT');
  assert.ok(fs.some((f) => /未在“关联验收标准”列填写任何合法 AC 编号/.test(f.message)), res.out);
  assert.ok(fs.some((f) => /AC-AUTH-01-01 未被任何测试用例/.test(f.message)), res.out);
});

test('TRACE-COVERAGE-ALL-ITEMS：矩阵 17 项结论缺失/非法均被拒绝', () => {
  const invalid = cloneProject(base);
  mutateDoc(invalid.root, 'docs/00-governance/traceability-matrix.md', (s) => s.replace('| 按追溯主表与受管文档证据核对 | 是 |', '| 按追溯主表与受管文档证据核对 | 待填 |'));
  const r1 = runGate(invalid.root, ['trace']);
  assert.equal(r1.code, 1, r1.out);
  assert.ok(findingsOf(r1, 'TRACE-COVERAGE-ALL-ITEMS').some((f) => /结论必须为 是\/不适用，实际=待填/.test(f.message)), r1.out);

  const missing = cloneProject(base);
  mutateDoc(missing.root, 'docs/00-governance/traceability-matrix.md', (s) => s.split('\n').filter((l) => !l.includes('每个需求总纲模块都在对应模块需求文档头部登记')).join('\n'));
  const r2 = runGate(missing.root, ['trace']);
  assert.equal(r2.code, 1, r2.out);
  assert.ok(findingsOf(r2, 'TRACE-COVERAGE-ALL-ITEMS').some((f) => /缺少契约要求的 2\.1\/2\.2 检查项/.test(f.message)), r2.out);
});

test('TRACE-ORPHAN-MATRIX / TRACE-TR-RELEASE-STATE / TRACE-GRAPH-FIELDS-ONLY', () => {
  const orphan = cloneProject(base);
  mutateDoc(orphan.root, 'docs/00-governance/traceability-matrix.md', (s) => s.split('\n').filter((l) => !l.startsWith('| MOD-AUTH | FEAT-AUTH-01 |')).join('\n'));
  const r1 = runGate(orphan.root, ['trace']);
  assert.equal(r1.code, 1, r1.out);
  assert.ok(findingsOf(r1, 'TRACE-ORPHAN-MATRIX').some((f) => /属于孤立特性/.test(f.message)), r1.out);

  const state = cloneProject(base);
  mutateDoc(state.root, 'docs/00-governance/traceability-matrix.md', (s) => s.replace('| TR-AUTH-v1.0.0 | — | v1.0.0 | 已上线 |', '| — | — | — | 待测试 |'));
  const r2 = runGate(state.root, ['trace']);
  assert.equal(r2.code, 1, r2.out);
  assert.ok(findingsOf(r2, 'TRACE-TR-RELEASE-STATE').some((f) => /状态为“待测试”，但“测试报告”列未匹配到任何 TR 文档/.test(f.message)), r2.out);

  const graph = cloneProject(base);
  replaceOnce(graph.root, graph.docs.DELIVERY, '任务包: TASK-AUTH-02-01', '任务包: TASK-NOPE-99-99');
  const r3 = runGate(graph.root, ['trace']);
  assert.equal(r3.code, 1, r3.out);
  assert.ok(findingsOf(r3, 'TRACE-GRAPH-FIELDS-ONLY').some((f) => /引用的上游编号 TASK-NOPE-99-99 不存在/.test(f.message)), r3.out);
});

// ---------------------------------------------------------------- review

test('review pack：输出 target_hash、6 个审查维度与 critic-report/v1 模板', () => {
  const p = cloneProject(base);
  const res = packReview(p.root, p.docs.DELIVERY);
  assert.equal(res.code, 0, res.out);
  const j = res.json;
  assert.equal(j.target, p.docs.DELIVERY);
  assert.match(j.target_hash, /^sha256:[0-9a-f]{64}$/);
  assert.equal(j.target_hash, 'sha256:' + crypto.createHash('sha256').update(
    readText(p.root, p.docs.DELIVERY).replace(/\r\n?/g, '\n').normalize('NFC')
      .split('\n').map((l) => l.replace(/[ \t]+$/g, '')).join('\n').replace(/\n*$/g, '') + '\n',
    'utf8',
  ).digest('hex'));
  assert.equal(j.doc_type, 'DELIVERY');
  assert.equal(j.title, '账户模块交付说明');
  assert.deepEqual(j.dimensions.map((d) => d.id), [
    'spec-correctness', 'consistency-traceability', 'api-db-uiux',
    'implementation-correctness', 'tests-evidence', 'security-readability',
  ]);
  assert.deepEqual(j.severities, ['blocker', 'major', 'minor']);
  assert.deepEqual(j.blocking_severities, ['blocker', 'major']);
  assert.equal(j.report_template.schema_version, 'critic-report/v1');
  assert.ok(j.target_content.includes('## 1. 改动摘要'));
  assert.ok(Array.isArray(j.instructions) && j.instructions.length > 0);

  const missing = runGate(p.root, ['review', 'pack', '--file', 'docs/tasks/not-found.md']);
  assert.equal(missing.code, 2, missing.out);
  assert.equal(missing.json.rule_id, 'GATE-ENV-NO-DOCS');
  writeText(p.root, 'docs/requirements/unrecognized.md', '# 无类型\n\n正文。\n');
  const unrecognized = runGate(p.root, ['review', 'pack', '--file', 'docs/requirements/unrecognized.md']);
  assert.equal(unrecognized.code, 2, unrecognized.out);
  assert.equal(unrecognized.json.rule_id, 'GATE-ENV-UNRECOGNIZED');
});

test('review submit：minor-only 通过并写入 critic-result/v1 记录', () => {
  const p = cloneProject(base);
  const pack = packReview(p.root, p.docs.DELIVERY);
  assert.equal(pack.code, 0, pack.out);
  const report = makeCriticReport(pack.json, {
    findings: [{
      severity: 'minor', dimension: 'spec-correctness', location: '§1',
      summary: '措辞可优化', evidence: 'docs/tasks/auth-delivery.md §1', suggestion: '补充一句验证范围说明',
    }],
  });
  const res = submitReport(p.root, p.docs.DELIVERY, report, 'minor-report.json');
  assert.equal(res.code, 0, res.out);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.verdict, 'pass');
  assert.equal(res.json.blocking_count, 0);
  assert.equal(res.json.finding_count, 1);
  assert.match(res.json.result_path, /^\.sdlc\/reviews\/[0-9a-f]{16}\.json$/);
  const stored = JSON.parse(readText(p.root, res.json.result_path));
  assert.equal(stored.schema_version, 'critic-result/v1');
  assert.equal(stored.target, p.docs.DELIVERY);
  assert.equal(stored.target_hash, pack.json.target_hash);
  assert.equal(stored.verdict, 'pass');
  assert.equal(stored.blocking_count, 0);
  assert.equal(stored.finding_count, 1);
  assert.equal(stored.findings[0].severity, 'minor');
  assert.equal(runGate(p.root, ['stage-check', '--phase', 'G5']).code, 0);
});

test('review submit：报告 coverage 写入审查记录并纳入哈希链，覆盖证据可持久复核', () => {
  const p = cloneProject(base);
  const pack = packReview(p.root, p.docs.DELIVERY);
  assert.equal(pack.code, 0, pack.out);
  const coverage = {
    dimensions: [{ id: 'spec-correctness', verdict: 'checked', basis: '逐节核对 TASK §1-§9' }],
    not_covered: [
      { id: 'runtime-behavior', status: 'not-covered', why: '运行时行为实现后由测试验证' },
      { id: 'business-semantics', status: 'covered', why: '对照上游 FEAT 核对' },
    ],
  };
  const report = makeCriticReport(pack.json, { findings: [] });
  report.coverage = coverage;
  const res = submitReport(p.root, p.docs.DELIVERY, report, 'coverage-report.json');
  assert.equal(res.code, 0, res.out);
  const stored = JSON.parse(readText(p.root, res.json.result_path));
  assert.deepEqual(stored.coverage, coverage);
  // 覆盖字段纳入 record_hash：篡改 coverage 会触发记录完整性校验失败
  const tampered = JSON.parse(readText(p.root, res.json.result_path));
  tampered.coverage.not_covered[0].status = 'covered';
  writeText(p.root, res.json.result_path, JSON.stringify(tampered, null, 2) + '\n');
  const stage = runGate(p.root, ['stage-check', '--phase', 'G5']);
  assert.equal(stage.code, 1, stage.out);
  assert.ok(findingsOf(stage, 'REVIEW-RECORD-TAMPERED').length >= 1, stage.out);
  // 不含 coverage 的报告仍可提交（向后兼容）
  const q = cloneProject(base);
  const pack2 = packReview(q.root, q.docs.DELIVERY);
  const res2 = submitReport(q.root, q.docs.DELIVERY, makeCriticReport(pack2.json), 'no-coverage-report.json');
  assert.equal(res2.code, 0, res2.out);
  const stored2 = JSON.parse(readText(q.root, res2.json.result_path));
  assert.equal(Object.prototype.hasOwnProperty.call(stored2, 'coverage'), false);
});

test('review submit：blocker/major 阻断 finding 被拒绝（REVIEW-BLOCKING-FINDINGS），G5 也拒绝阻断结果', () => {
  const p = cloneProject(base);
  const pack = packReview(p.root, p.docs.DELIVERY);
  assert.equal(pack.code, 0, pack.out);
  const report = makeCriticReport(pack.json, {
    findings: [
      { severity: 'blocker', summary: '交付说明编造验证结果', evidence: '§5 声明通过但缺少证据', suggestion: '补充真实 JUnit 证据与命令退出码' },
      { severity: 'major', summary: '缺少偏差记录', evidence: '§3 留空', suggestion: '如实记录偏差与处理' },
    ],
  });
  const res = submitReport(p.root, p.docs.DELIVERY, report, 'blocking-report.json');
  assert.equal(res.code, 1, res.out);
  assert.equal(res.json.ok, false);
  assert.equal(res.json.rule_id, 'REVIEW-BLOCKING-FINDINGS');
  assert.equal(res.json.findings[0].rule_id, 'REVIEW-BLOCKING-FINDINGS');
  assert.equal(res.json.blocking_count, 2);
  assert.equal(res.json.verdict, 'revise');
  assert.ok(res.json.result_path);
  const stored = JSON.parse(readText(p.root, res.json.result_path));
  assert.equal(stored.blocking_count, 2);
  assert.equal(stored.verdict, 'revise');

  const g5 = runGate(p.root, ['stage-check', '--phase', 'G5']);
  assert.equal(g5.code, 1, g5.out);
  assert.ok(findingsOf(g5, 'REVIEW-BLOCKING-FINDINGS').some((f) => /包含 2 个阻断 finding/.test(f.message)), g5.out);
});

test('review submit：schema、维度、verdict 自洽与过期 target_hash 均拒绝（REVIEW-SCHEMA-INVALID）', () => {
  const p = cloneProject(base);
  const pack = packReview(p.root, p.docs.DELIVERY);
  assert.equal(pack.code, 0, pack.out);

  const cases = [
    {
      name: 'verdict-mismatch',
      report: makeCriticReport(pack.json, { verdict: 'pass', findings: [{ severity: 'major', summary: 'x', evidence: 'y', suggestion: 'z' }] }),
      expect: /verdict=pass 与 findings 不一致/,
    },
    {
      name: 'schema-version',
      report: { ...makeCriticReport(pack.json), schema_version: 'critic-report/v0' },
      expect: /schema_version 必须为 critic-report\/v1/,
    },
    {
      name: 'missing-field',
      report: makeCriticReport(pack.json, { findings: [{ severity: 'minor', evidence: 'y', suggestion: 'z' }] }),
      expect: /findings\[0\]\.summary 缺失或为空/,
    },
    {
      name: 'bad-dimension',
      report: makeCriticReport(pack.json, { findings: [{ severity: 'minor', summary: 'x', evidence: 'y', suggestion: 'z', dimension: 'nope' }] }),
      expect: /dimension 非法/,
    },
    {
      name: 'stale-hash',
      report: makeCriticReport(pack.json, { targetHash: 'sha256:' + '0'.repeat(64) }),
      expect: /target_hash 与当前文档内容不一致/,
    },
    {
      name: 'findings-not-array',
      report: { ...makeCriticReport(pack.json), findings: {} },
      expect: /findings 必须为数组/,
    },
  ];
  for (const c of cases) {
    const res = submitReport(p.root, p.docs.DELIVERY, c.report, `${c.name}.json`);
    assert.equal(res.code, 1, `${c.name}: ${res.out}`);
    assert.equal(res.json.rule_id, 'REVIEW-SCHEMA-INVALID', `${c.name}: ${res.out}`);
    assert.ok(findingsOf(res, 'REVIEW-SCHEMA-INVALID').some((f) => c.expect.test(f.message)), `${c.name}: ${res.out}`);
  }
});

test('目标修改后旧审查结果失效：G5 报 REVIEW-RESULT-STALE，旧报告提交报 REVIEW-SCHEMA-INVALID', () => {
  const p = cloneProject(base);
  const oldPack = packReview(p.root, p.docs.DELIVERY);
  assert.equal(oldPack.code, 0, oldPack.out);
  mutateDoc(p.root, p.docs.DELIVERY, (s) => s.replace('总结改动模块', '总结改动模块（已更新）'));

  const g5 = runGate(p.root, ['stage-check', '--phase', 'G5']);
  assert.equal(g5.code, 1, g5.out);
  assert.ok(findingsOf(g5, 'REVIEW-RESULT-STALE').some((f) => /Critic 审查结果已过期/.test(f.message)), g5.out);

  const newPack = packReview(p.root, p.docs.DELIVERY);
  assert.notEqual(newPack.json.target_hash, oldPack.json.target_hash);
  const oldReport = makeCriticReport(oldPack.json);
  const submit = submitReport(p.root, p.docs.DELIVERY, oldReport, 'old-report.json');
  assert.equal(submit.code, 1, submit.out);
  assert.equal(submit.json.rule_id, 'REVIEW-SCHEMA-INVALID');
  assert.ok(findingsOf(submit, 'REVIEW-SCHEMA-INVALID').some((f) => /target_hash 与当前文档内容不一致/.test(f.message)), submit.out);
});

test('review pack：输出 review_budget 与 initial 模式；--recheck 需既有阻断记录并回传上一轮阻断 findings', () => {
  const p = cloneProject(base);
  const pack = packReview(p.root, p.docs.DELIVERY);
  assert.equal(pack.code, 0, pack.out);
  assert.equal(pack.json.mode, 'initial');
  assert.equal(pack.json.review_budget.initialRounds, 1);
  assert.equal(pack.json.review_budget.blockingRechecks, 1);
  assert.equal(pack.json.review_budget.cascadeRechecks, 1);
  assert.equal(pack.json.review_budget.maxCriticCallsPerCycle, 3);
  assert.ok(pack.json.instructions.some((s) => s.includes('一次列全全部 blocker/major findings')), pack.out);

  // base 的既有记录为 pass，无可复检阻断 findings
  const noBlocking = runGate(p.root, ['review', 'pack', '--file', p.docs.DELIVERY, '--recheck', '--json']);
  assert.equal(noBlocking.code, 2, noBlocking.out);
  assert.equal(noBlocking.json.rule_id, 'GATE-ENV-NO-DOCS');
  assert.match(noBlocking.json.message, /复检需要上一轮存在阻断 findings/);

  const blocked = submitReport(p.root, p.docs.DELIVERY, makeCriticReport(pack.json, {
    findings: [
      { severity: 'blocker', summary: '缺少真实证据', evidence: '§5 声明通过但无 JUnit', suggestion: '补充真实证据' },
      { severity: 'major', summary: '遗漏偏差记录', evidence: '§3 留空', suggestion: '补充偏差与处理' },
      { severity: 'minor', summary: '措辞可优化', evidence: '§1', suggestion: '调整措辞' },
    ],
  }), 'recheck-blocked.json');
  assert.equal(blocked.code, 1, blocked.out);
  assert.equal(blocked.json.attempt, 1);
  const storedBlocked = JSON.parse(readText(p.root, blocked.json.result_path));
  assert.equal(storedBlocked.attempts.length, 1);
  assert.equal(storedBlocked.attempts[0].verdict, 'revise');
  assert.equal(storedBlocked.attempts[0].blocking_count, 2);
  assert.equal(storedBlocked.attempts[0].finding_count, 3);

  mutateDoc(p.root, p.docs.DELIVERY, (s) => s.replace('总结改动模块', '总结改动模块（已修订）'));
  const recheck = runGate(p.root, ['review', 'pack', '--file', p.docs.DELIVERY, '--recheck', '--json']);
  assert.equal(recheck.code, 0, recheck.out);
  assert.equal(recheck.json.mode, 'recheck');
  assert.equal(recheck.json.previous_findings.length, 2);
  assert.ok(recheck.json.previous_findings.every((f) => f.severity === 'blocker' || f.severity === 'major'));
  assert.ok(recheck.json.previous_target_hash && recheck.json.previous_target_hash !== recheck.json.target_hash);
  assert.ok(recheck.json.instructions.some((s) => s.includes('复检模式')), recheck.out);

  // --recheck 仅用于 review pack
  const wrongAction = runGate(p.root, ['review', 'submit', '--file', p.docs.DELIVERY, '--recheck', '--json']);
  assert.equal(wrongAction.code, 2, wrongAction.out);
  assert.equal(wrongAction.json.rule_id, 'GATE-ARGS-UNKNOWN');

  // 无既有记录
  removeFile(p.root, '.sdlc/reviews');
  const missing = runGate(p.root, ['review', 'pack', '--file', p.docs.DELIVERY, '--recheck', '--json']);
  assert.equal(missing.code, 2, missing.out);
  assert.match(missing.json.message, /复检需要既有审查记录/);
});

test('review submit：attempts 记录当前周期有效提交，无效提交不计数，pass 后新提交开启新周期', () => {
  const p = cloneProject(base);
  const pack1 = packReview(p.root, p.docs.DELIVERY);
  assert.equal(pack1.code, 0, pack1.out);

  // base 上次为 pass，新提交开启新周期
  const r1 = submitReport(p.root, p.docs.DELIVERY, makeCriticReport(pack1.json, {
    findings: [{ severity: 'major', summary: '阻断问题', evidence: '§1', suggestion: '修复' }],
  }), 'attempt-1.json');
  assert.equal(r1.code, 1, r1.out);
  assert.equal(r1.json.attempt, 1);
  const s1 = JSON.parse(readText(p.root, r1.json.result_path));
  assert.equal(s1.attempts.length, 1);
  assert.equal(s1.attempts[0].verdict, 'revise');

  // 无效提交（过期哈希）被拒绝且不改写记录/不计数
  const invalid = makeCriticReport(pack1.json, { findings: [] });
  invalid.target_hash = 'sha256:' + '0'.repeat(64);
  const ri = submitReport(p.root, p.docs.DELIVERY, invalid, 'attempt-invalid.json');
  assert.equal(ri.code, 1, ri.out);
  assert.equal(ri.json.rule_id, 'REVIEW-SCHEMA-INVALID');
  const sAfterInvalid = JSON.parse(readText(p.root, r1.json.result_path));
  assert.equal(sAfterInvalid.attempts.length, 1);

  // 同周期复检仍阻断：计第 2 次
  mutateDoc(p.root, p.docs.DELIVERY, (s) => s.replace('总结改动模块', '总结改动模块（复检）'));
  const pack2 = packReview(p.root, p.docs.DELIVERY);
  const r2 = submitReport(p.root, p.docs.DELIVERY, makeCriticReport(pack2.json, {
    findings: [{ severity: 'blocker', summary: '原问题未关闭', evidence: '§1', suggestion: '修复' }],
  }), 'attempt-2.json');
  assert.equal(r2.code, 1, r2.out);
  assert.equal(r2.json.attempt, 2);
  const s2 = JSON.parse(readText(p.root, r2.json.result_path));
  assert.equal(s2.attempts.length, 2);
  assert.equal(s2.attempts[1].target_hash, pack2.json.target_hash);

  // 修复后通过：计第 3 次（同周期仍未 pass 过）
  mutateDoc(p.root, p.docs.DELIVERY, (s) => s.replace('总结改动模块（复检）', '总结改动模块（已完成）'));
  const pack3 = packReview(p.root, p.docs.DELIVERY);
  const r3 = submitReport(p.root, p.docs.DELIVERY, makeCriticReport(pack3.json, {
    findings: [{ severity: 'minor', summary: '小问题', evidence: '§1', suggestion: '优化' }],
  }), 'attempt-3.json');
  assert.equal(r3.code, 0, r3.out);
  assert.equal(r3.json.attempt, 3);
  const s3 = JSON.parse(readText(p.root, r3.json.result_path));
  assert.equal(s3.attempts.length, 3);
  assert.equal(s3.attempts[2].verdict, 'pass');

  // pass 之后的新提交开启新周期，attempts 重置
  const pack4 = packReview(p.root, p.docs.DELIVERY);
  const r4 = submitReport(p.root, p.docs.DELIVERY, makeCriticReport(pack4.json, {
    findings: [{ severity: 'major', summary: '新版本问题', evidence: '§1', suggestion: '修复' }],
  }), 'attempt-4.json');
  assert.equal(r4.code, 1, r4.out);
  assert.equal(r4.json.attempt, 1);
  const s4 = JSON.parse(readText(p.root, r4.json.result_path));
  assert.equal(s4.attempts.length, 1);
  assert.equal(s4.attempts[0].target_hash, pack4.json.target_hash);
});

test('review submit：兼容旧版无 attempts 的阻断记录并计为当前周期第 1 次', () => {
  const p = cloneProject(base);
  const pack1 = packReview(p.root, p.docs.DELIVERY);
  const r1 = submitReport(p.root, p.docs.DELIVERY, makeCriticReport(pack1.json, {
    findings: [{ severity: 'major', summary: '旧记录阻断', evidence: '§1', suggestion: '修复' }],
  }), 'legacy-1.json');
  assert.equal(r1.code, 1, r1.out);
  // 模拟旧版本记录：删除 attempts
  const old = JSON.parse(readText(p.root, r1.json.result_path));
  delete old.attempts;
  writeText(p.root, r1.json.result_path, JSON.stringify(old, null, 2) + '\n');

  mutateDoc(p.root, p.docs.DELIVERY, (s) => s.replace('总结改动模块', '总结改动模块（兼容）'));
  const pack2 = packReview(p.root, p.docs.DELIVERY);
  const r2 = submitReport(p.root, p.docs.DELIVERY, makeCriticReport(pack2.json, {
    findings: [{ severity: 'major', summary: '仍阻断', evidence: '§1', suggestion: '修复' }],
  }), 'legacy-2.json');
  assert.equal(r2.code, 1, r2.out);
  assert.equal(r2.json.attempt, 2);
  const stored = JSON.parse(readText(p.root, r2.json.result_path));
  assert.equal(stored.attempts.length, 2);
});
