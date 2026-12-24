/**
 * L1 契约与模板测试（契约单一源 → 模板/OpenAPI/JSON Schema/前端边界 TS/上下文指标 零漂移且互洽）
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import {
  REPO_ROOT, KIT_ROOT, LIB, contracts, renderTemplateMarkdown, SAMPLE_PLACEMENT,
  initKitSandbox, writeDoc, writeFileEnsured, readText, trackDir, runCli, runOnBase, getUnitBase, runReviewAndApprove, cleanMatrixRaw, mustReplace,
} from './helpers/fixtures.mjs';

const gateRequire = createRequire(path.join(REPO_ROOT, 'tools', 'gate', 'package.json'));
const Ajv = gateRequire('ajv');
const yaml = gateRequire('yaml');

test('L1-01 21 类模板逐类独立落位：lint 0 findings 且默认行编号/类型语义自洽', () => {
  const c = contracts();
  for (const type of Object.keys(c.types)) {
    const sb = initKitSandbox({ prefix: `l1-tpl-${type.toLowerCase()}-` });
    let w = null;
    if (type === 'TASK') {
      writeDoc(sb, 'MOD');
      const mr = runReviewAndApprove(sb, SAMPLE_PLACEMENT.MOD.relPath);
      assert.ok(mr.ok, `TASK 单测上游 MOD 签发失败: ${JSON.stringify(mr.appRes || mr.subRes).slice(0, 400)}`);
      w = writeDoc(sb, 'TASK');
      const dp = runCli(sb, ['docpack', 'build', '--path', w.rel]);
      assert.equal(dp.code, 0, `TASK docpack build 失败: ${dp.stdout}`);
    } else {
      w = writeDoc(sb, type);
      if (type === 'API') {
        writeDoc(sb, 'TD');
        fs.copyFileSync(path.join(sb, 'docs/00-governance/templates/openapi-skeleton.yaml'), path.join(sb, 'docs/design/auth/auth-api-001-card.openapi.yaml'));
      }
    }
    const res = LIB.runGate({ repoRoot: sb, command: 'lint', skipKitLock: true });
    assert.equal(res.findings.length, 0, `${type} 独立落位 lint 应 0 findings，实际:\n${res.findings.map((f) => `${f.rule_id} ${f.file}: ${f.message}`).join('\n')}`);
    if (type === 'FEAT') {
      const ctx = LIB.buildRepoContext({ repoRoot: sb });
      const acDefs = Array.from(ctx.rowDefs.values()).flat().filter((o) => o.kind === 'AC');
      assert.ok(acDefs.some((o) => o.id === 'AC-AUTH-01-01'), 'FEAT 默认 acceptance 表必须定义真实的 AC 编号（回归：禁止把 FR 编号写进 AC 编号列）');
      const acRow = ctx.docs.find((d) => d.type === 'FEAT').tables.find((t) => t.anchor === 'acceptance').rows[0];
      const tHeaders = ctx.docs.find((d) => d.type === 'FEAT').tables.find((t) => t.anchor === 'acceptance').headers;
      assert.equal(acRow.cells[tHeaders.indexOf('类型')], '正向', 'FEAT AC 类型列默认应为业务类型而非 DB 唯一索引');
    }
  }
});

test('L1-02 21 类模板全类型组合链：docpack build + lint + 图引用 trace 全部 0 error', () => {
  const sb = initKitSandbox({ prefix: 'l1-all21-' });
  const c = contracts();
  writeDoc(sb, 'PRD');
  writeDoc(sb, 'MOD');
  for (const k of ['PRD', 'MOD']) {
    const r = runReviewAndApprove(sb, SAMPLE_PLACEMENT[k].relPath);
    assert.ok(r.ok, `${k} 基线签发失败: ${JSON.stringify(r.appRes || r.subRes).slice(0, 500)}`);
  }
  writeDoc(sb, 'TASK');
  const dp = runCli(sb, ['docpack', 'build', '--path', SAMPLE_PLACEMENT.TASK.relPath]);
  assert.equal(dp.code, 0, `docpack build 应成功: ${dp.stdout}`);

  for (const type of Object.keys(c.types)) {
    if (['PRD', 'MOD', 'TASK'].includes(type)) continue;
    writeDoc(sb, type);
  }
  fs.copyFileSync(path.join(sb, 'docs/00-governance/templates/openapi-skeleton.yaml'), path.join(sb, 'docs/design/auth/auth-api-001-card.openapi.yaml'));
  writeFileEnsured(path.join(sb, 'docs/00-governance/traceability-matrix.md'), cleanMatrixRaw());

  const lintAfter = LIB.runGate({ repoRoot: sb, command: 'lint', skipKitLock: true });
  assert.equal(lintAfter.findings.length, 0, `组合链 docpack 后 lint 应 0 findings:\n${lintAfter.findings.map((f) => `${f.rule_id} ${f.file}: ${f.message}`).join('\n')}`);

  const traceGraph = LIB.runGate({
    repoRoot: sb, command: 'trace', skipKitLock: true,
    rules: ['TRACE-GRAPH-FIELDS-ONLY', 'TRACE-ORPHAN-MATRIX', 'TRACE-TR-RELEASE-STATE', 'TRACE-COVERAGE-ALL-ITEMS'],
  });
  assert.equal(traceGraph.findings.filter((f) => f.severity === 'error').length, 0, `组合链 trace 图/矩阵/检查项应 0 error:\n${traceGraph.findings.map((f) => `${f.rule_id} ${f.file}: ${f.message}`).join('\n')}`);

  // 签发边界与 TASK 签发防回归：requiresApprovalSignature=true 恰好 16 类，TASK 可全链 approve；其余 5 类入口拒绝且目标字节零变化
  const signableTypes = Object.keys(c.types).filter((t) => c.types[t].requiresApprovalSignature !== false).sort();
  assert.deepEqual(signableTypes, ['ADR', 'API', 'DB', 'FEAT', 'INCIDENT', 'ITER', 'MOD', 'PRD', 'RELEASE', 'RUNBOOK', 'SECURITY', 'TASK', 'TD', 'TP', 'TR', 'UIUX'], 'requiresApprovalSignature=true 必须恰好为 16 类文档');
  const taskSign = runReviewAndApprove(sb, SAMPLE_PLACEMENT.TASK.relPath);
  assert.ok(taskSign.ok, `TASK 必须能通过 review-pack -> review-submit -> approve 生效：${JSON.stringify(taskSign.appRes || taskSign.subRes || taskSign).slice(0, 500)}`);
  assert.match(readText(path.join(sb, SAMPLE_PLACEMENT.TASK.relPath)), /^status:\s*effective\s*$/m, 'TASK 签发后 frontmatter status 必须为 effective');
  const reviewsDir = path.join(sb, 'docs', '00-governance', 'reviews');
  const reviewFiles = fs.readdirSync(reviewsDir).filter((f) => f.endsWith('.md'));
  assert.ok(reviewFiles.length > 0, '前置评审应已生成至少一份 REVIEW 报告');
  const nonSigDocs = [
    { type: 'CR', rel: SAMPLE_PLACEMENT.CR.relPath },
    { type: 'DELIVERY', rel: SAMPLE_PLACEMENT.DELIVERY.relPath },
    { type: 'TC', rel: SAMPLE_PLACEMENT.TC.relPath },
    { type: 'BUG', rel: SAMPLE_PLACEMENT.BUG.relPath },
    { type: 'REVIEW', rel: path.posix.join('docs', '00-governance', 'reviews', reviewFiles[0]) },
  ];
  for (const item of nonSigDocs) {
    const abs = path.join(sb, item.rel);
    const before = fs.readFileSync(abs);
    const rp = runCli(sb, ['review-pack', '--file', item.rel]);
    assert.equal(rp.code, 1, `${item.type} review-pack 必须 exit 1 拒绝`);
    assert.match(String(rp.stdout) + String(rp.stderr), /不走 review-pack|requiresApprovalSignature=false/, `${item.type} review-pack 拒绝原因须明确说明不走 approve 链`);
    const sub = runCli(sb, ['review-submit', '--file', item.rel, '--report', 'nonexistent-critic.json']);
    assert.equal(sub.code, 1, `${item.type} review-submit 必须 exit 1 拒绝`);
    const ap = runCli(sb, ['approve', '--file', item.rel, '--signer', '王芳']);
    assert.equal(ap.code, 1, `${item.type} approve 必须 exit 1 拒绝`);
    assert.ok(fs.readFileSync(abs).equals(before), `${item.type} 被拒后目标文件字节必须完全未变（禁止污染 frontmatter）`);
  }
  void c;
});

test('L1-03 OpenAPI 骨架 3.1 契约校验通过，路径/幂等头/包络字段与契约一致', () => {
  const c = contracts();
  const skelPath = path.join(KIT_ROOT, 'docs/00-governance/templates/openapi-skeleton.yaml');
  const doc = yaml.parse(readText(skelPath));
  const errs = LIB.validateOpenApi31(doc);
  assert.deepEqual(errs, [], `openapi-skeleton 校验错误: ${errs.join('; ')}`);

  const pathRe = new RegExp(c.api.pathPattern);
  const opIds = new Set();
  for (const [p, item] of Object.entries(doc.paths || {})) {
    assert.ok(pathRe.test(p), `路径 ${p} 不符合契约 pathPattern`);
    for (const [method, op] of Object.entries(item)) {
      if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue;
      assert.ok(op.operationId && !opIds.has(op.operationId), `operationId 必须存在且唯一: ${op.operationId}`);
      opIds.add(op.operationId);
      if (c.api.idempotency.appliesToMethods.includes(method.toUpperCase())) {
        const params = op.parameters || [];
        const hasKey = params.some((pr) => (pr.name || (pr.$ref && '')) === c.api.idempotency.headerName && pr.in === 'header');
        const exempt = c.api.idempotency.exemptPathKeywords.some((kw) => p.toLowerCase().includes(kw));
        if (!exempt) assert.ok(hasKey, `${method.toUpperCase()} ${p} 必须声明 header 参数 ${c.api.idempotency.headerName}`);
      }
    }
  }
  // Verify inline canonical envelope schemas on all responses (skeleton inlines 4-field envelope per response)
  const responseSchemas = [];
  for (const item of Object.values(doc.paths || {})) {
    for (const [method, op] of Object.entries(item)) {
      if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue;
      for (const resp of Object.values(op.responses || {})) {
        const s = resp?.content?.['application/json']?.schema;
        if (s) responseSchemas.push(s);
      }
    }
  }
  assert.ok(responseSchemas.length >= 3, 'skeleton 各接口响应须内联声明响应 Schema');
  for (const s of responseSchemas) {
    assert.deepEqual([...s.required].sort(), ['code', 'data', 'message', 'traceId'].sort(), '响应包络 required 必须恰为 code/message/data/traceId');
    assert.equal(s.properties.code.type, 'integer', '包络 code 必须为 integer');
    assert.equal(s.properties.traceId.type, 'string', '包络 traceId 必须为 string');
    assert.equal(s.properties.trace_id, undefined, '禁止 trace_id 别名');
  }
});

test('L1-04 API 模板响应字段表导出 JSON Schema，与示例响应互洽（Ajv 校验）', () => {
  const base = getUnitBase();
  const ctx = LIB.buildRepoContext({ repoRoot: base.root });
  const apiDoc = ctx.docs.find((d) => d.type === 'API');
  const tbl = apiDoc.tables.find((t) => t.anchor === 'api-response');
  const rows = tbl.rows.map((r) => Object.fromEntries(tbl.headers.map((h, i) => [h, (r.cells[i] || '').trim()])));
  assert.deepEqual(rows.map((r) => r['字段']), ['code', 'message', 'data', 'traceId'], 'api-response 默认表必须逐字声明 4 个包络字段');

  const typeMap = { integer: 'integer', string: 'string', 'object|null': ['object', 'null'] };
  const properties = {};
  const required = [];
  for (const r of rows) {
    properties[r['字段']] = { type: typeMap[r['类型']] || 'string' };
    if (r['可空'] === '否') required.push(r['字段']);
  }
  const schema = { type: 'object', properties, required, additionalProperties: false };
  const ajv = new Ajv({ allErrors: true, strict: false });
  const validate = ajv.compile(schema);

  const good = { code: 0, message: 'success', data: { cardNo: 'C001', status: 'FROZEN' }, traceId: 'tr-20261223-001' };
  assert.equal(validate(good), true, `合法响应应通过: ${JSON.stringify(validate.errors)}`);
  const failBiz = { code: 100001, message: '参数错误', data: null, traceId: 'tr-20261223-002' };
  assert.equal(validate(failBiz), true, 'data=null + 六位错误码应满足字段表可空声明');
  assert.equal(validate({ code: '0', message: 'ok', data: {}, traceId: 't1' }), false, 'code 为字符串 "0" 必须被 JSON Schema 拒绝');
  assert.equal(validate({ code: 0, message: 'ok', data: {} }), false, '缺 traceId 必须被 JSON Schema 拒绝');
  assert.equal(validate({ code: 0, message: 'ok', data: {}, trace_id: 'legacy' }), false, 'snake_case trace_id 替代 traceId 必须被拒绝');
});

test('L1-05 前端 Zod 边界模板经 esbuild + tsc --strict 实测：类型与运行时同时正确', () => {
  const tsDir = fs.mkdtempSync(path.join(REPO_ROOT, 'tools', 'gate', '.tmp-l1-zod-'));
  try {
    const templateSrc = path.join(KIT_ROOT, 'docs/00-governance/templates/api-boundary-schema.template.ts');
    fs.copyFileSync(templateSrc, path.join(tsDir, 'boundary.ts'));
    const consumerTs = [
      "import { z } from 'zod';",
      "import { createEnvelopeSchema, unwrapEnvelope, SdlcApiError, SDLC_STANDARD_CODES, ENVELOPE_FIELDS } from './boundary';",
      'const payload = z.object({ cardNo: z.string(), status: z.enum(["NORMAL", "FROZEN"]) });',
      'export const envSchema = createEnvelopeSchema(payload);',
      'export function consume(raw: unknown, httpStatus?: number) {',
      '  const d = unwrapEnvelope(envSchema, raw, httpStatus);',
      '  // tsc --strict 类型验证：d 非空分支必须是 payload 形状而非 envelope',
      '  if (d !== null) { const check: string = d.cardNo; const st: "NORMAL" | "FROZEN" = d.status; return { cardNo: check, st }; }',
      '  return null;',
      '}',
      'export { SdlcApiError, SDLC_STANDARD_CODES, ENVELOPE_FIELDS };',
      '',
    ].join('\n');
    const consumerPath = path.join(tsDir, 'consumer.ts');
    fs.writeFileSync(consumerPath, consumerTs, 'utf8');

    const tscJs = path.join(REPO_ROOT, 'tools', 'gate', 'node_modules', 'typescript', 'bin', 'tsc');
    const tc = spawnSync(process.execPath, [tscJs, '--noEmit', '--strict', '--skipLibCheck', '--target', 'es2022', '--module', 'commonjs', '--moduleResolution', 'node', '--esModuleInterop', consumerPath], {
      encoding: 'utf8', cwd: path.join(REPO_ROOT, 'tools', 'gate'),
    });
    assert.equal(tc.status, 0, `消费者 TS 代码在 strict 下应类型检查通过（返回类型与 data 推断一致）:\n${tc.stdout}\n${tc.stderr}\n${tc.error || ''}`);

    const esbuild = gateRequire('esbuild');
    const outCjs = path.join(tsDir, 'consumer.cjs');
    esbuild.buildSync({ entryPoints: [consumerPath], bundle: true, platform: 'node', format: 'cjs', outfile: outCjs, absWorkingDir: path.join(REPO_ROOT, 'tools', 'gate') });
    const m = gateRequire(outCjs);

    const okRaw = { code: 0, message: 'success', data: { cardNo: 'C001', status: 'FROZEN' }, traceId: 'tr-001' };
    assert.deepEqual(m.consume(okRaw), { cardNo: 'C001', st: 'FROZEN' });
    assert.deepEqual(m.consume({ ...okRaw, data: null }), null);

    // code 为字符串 "0" → Zod 拒绝
    assert.throws(() => m.consume({ ...okRaw, code: '0' }), (err) => err && err.name === 'ZodError');
    // 缺 traceId → Zod 拒绝
    assert.throws(() => m.consume({ code: 0, message: 'success', data: { cardNo: 'C', status: 'NORMAL' } }), (err) => err && err.name === 'ZodError');
    // trace_id 别名不能替代 traceId
    assert.throws(() => m.consume({ code: 0, message: 'success', data: { cardNo: 'C', status: 'NORMAL' }, trace_id: 'tr-9' }), (err) => err && err.name === 'ZodError');
    // code !== 0 → SdlcApiError 且保留 traceId / code / httpStatus
    assert.throws(() => m.consume({ code: 100001, message: '参数错误', data: null, traceId: 'tr-err-9' }), (err) => {
      assert.ok(err instanceof m.SdlcApiError);
      assert.equal(err.code, 100001);
      assert.equal(err.traceId, 'tr-err-9');
      assert.equal(err.httpStatus, 400);
      return true;
    });
    assert.equal(m.ENVELOPE_FIELDS.trace, 'traceId');
    assert.equal(m.SDLC_STANDARD_CODES[100006].httpStatus, 409);
  } finally {
    fs.rmSync(tsDir, { recursive: true, force: true });
  }
});

test('L1-06 Codegen --check 零漂移；临时副本篡改被检出；契约一致性审计器可抓规范正文矛盾', async () => {
  const realCheck = spawnSync(process.execPath, [path.join(REPO_ROOT, 'tools/codegen/generate.mjs'), '--check'], { encoding: 'utf8', cwd: REPO_ROOT });
  assert.equal(realCheck.status, 0, `仓库 --check 必须零漂移:\n${realCheck.stdout}\n${realCheck.stderr}`);

  // Build a self-contained mirror in temp dir and tamper a generated artifact
  const mirror = fs.mkdtempSync(path.join(os.tmpdir(), 'codegen-mirror-'));
  trackDir(mirror);
  fs.cpSync(path.join(REPO_ROOT, 'contracts'), path.join(mirror, 'contracts'), { recursive: true });
  fs.cpSync(path.join(REPO_ROOT, 'tools/codegen'), path.join(mirror, 'tools/codegen'), { recursive: true });
  fs.cpSync(path.join(REPO_ROOT, 'sdlc-install'), path.join(mirror, 'sdlc-install'), { recursive: true });
  fs.copyFileSync(path.join(REPO_ROOT, 'manifest.yaml'), path.join(mirror, 'manifest.yaml'));
  for (const relOpt of ['AGENTS.md', 'docs']) {
    const src = path.join(REPO_ROOT, relOpt);
    if (fs.existsSync(src)) fs.cpSync(src, path.join(mirror, relOpt), { recursive: true });
  }
  const manifest = readText(path.join(REPO_ROOT, 'manifest.yaml'));
  let skillCount = 0;
  for (const m of manifest.matchAll(/-\s+(sdlc-[a-z0-9-]+)\s*$/gm)) {
    fs.cpSync(path.join(REPO_ROOT, m[1]), path.join(mirror, m[1]), { recursive: true });
    skillCount++;
  }
  assert.equal(skillCount, 16, '镜像复制应覆盖全部 16 个技能目录');
  const genPath = path.join(mirror, 'tools/codegen/generate.mjs');
  const c0 = spawnSync(process.execPath, [genPath, '--check'], { encoding: 'utf8', cwd: mirror });
  assert.equal(c0.status, 0, `镜像副本初始 --check 应通过:\n${c0.stdout}\n${c0.stderr}`);

  const victim = path.join(mirror, 'sdlc-install/assets/kit/docs/00-governance/templates', contracts().types.API.template);
  fs.writeFileSync(victim, readText(victim) + '\n<!-- tampered -->', 'utf8');
  const c1 = spawnSync(process.execPath, [genPath, '--check'], { encoding: 'utf8', cwd: mirror });
  assert.equal(c1.status, 1, '篡改任一模板生成物后 --check 必须 exit 1');

  const ccMod = await import(pathToFileURL(path.join(REPO_ROOT, 'tools/codegen/lib/contract-consistency.mjs')).href);
  const cleanViol = ccMod.collectContractConsistencyViolations(REPO_ROOT, contracts(), new Map());
  assert.deepEqual(cleanViol, [], `当前生成内容契约一致性审计应 0 违规: ${JSON.stringify(cleanViol)}`);

  const poisonedApi = mustReplace(
    readText(path.join(KIT_ROOT, 'docs/standards/api-design-standard.md')),
    '\n## 第 1 章 总则',
    '\n字段命名统一使用小写下划线 snake_case（如 card_no、user_id），分页参数使用 page 与 page_size。\n\n## 第 1 章 总则',
  );
  assert.notEqual(poisonedApi, readText(path.join(KIT_ROOT, 'docs/standards/api-design-standard.md')));
  const badViol = ccMod.collectContractConsistencyViolations(REPO_ROOT, contracts(), new Map([
    ['sdlc-install/assets/kit/docs/standards/api-design-standard.md', poisonedApi],
  ]));
  assert.ok(badViol.length > 0, '故意注入下划线命名/分页冲突句时必须被一致性审计器检出（防审计器形同虚设）');
});

test('L1-07 16 技能上下文装配：P0 覆盖 100%，13 个规则加载型 SDLC 技能规则上下文压降 ≥60%（实测 84%+）', () => {
  const base = getUnitBase();
  const skills = JSON.parse(readText(path.join(REPO_ROOT, 'contracts/cards.generated.json'))).skillBaselines
    ? Object.keys(JSON.parse(readText(path.join(REPO_ROOT, 'contracts/cards.generated.json'))).skillBaselines)
    : [];
  assert.equal(skills.length, 16, '契约技能清单必须恰好 16 个技能');
  const ratios = {};
  const p0s = {};
  for (const skill of skills) {
    const r = LIB.buildContext({
      repoRoot: base.root,
      skill,
      feature: skill === 'sdlc-grilling' || skill === 'sdlc-test-driven-development' ? undefined : 'FEAT-AUTH-01',
      task: ['sdlc-implement', 'sdlc-test-execution'].includes(skill) ? 'TASK-AUTH-02-01' : undefined,
    });
    assert.ok(r.ok, `${skill} context build 应成功`);
    assert.ok(fs.statSync(path.join(REPO_ROOT, skill, 'SKILL.md')).size < 6144, `${skill}/SKILL.md 磁盘字节必须 <6144`);
    assert.equal(r.cards.p0Coverage, 1, `${skill} P0 规则卡片覆盖率必须 100%`);
    assert.equal(r.cards.p0Injected, r.cards.p0Total, `${skill} P0 注入数须等于 P0 总数`);
    ratios[skill] = r.tokens.vsPreRefactorRuleContextReductionPct;
    p0s[skill] = `${r.cards.p0Injected}/${r.cards.p0Total}`;
    if (skill === 'sdlc-grilling' || skill === 'sdlc-test-driven-development') {
      const legacyName = skill === 'sdlc-grilling' ? 'grilling' : 'test-driven-development';
      const legacyRun = LIB.buildContext({ repoRoot: base.root, skill: legacyName });
      assert.equal(legacyRun.ok, true);
      assert.equal(legacyRun.skill, skill);
      assert.equal(legacyRun.markdown, r.markdown, '旧技能别名 ' + legacyName + ' 装配上下文应与规范名完全一致');
    }
  }
  // sdlc-grilling 是非规格规则加载型访谈技能（旧基线仅 414 token 纯访谈提示词，原名 grilling），单独披露不混入规格技能压降均值
  const ruleConsumingSdls = skills.filter((s) => !['sdlc-grilling', 'sdlc-test-driven-development', 'sdlc-install'].includes(s));
  assert.equal(ruleConsumingSdls.length, 13);
  for (const s of ruleConsumingSdls) {
    assert.ok(ratios[s] >= 60, `${s} 规则上下文压降 ${ratios[s]}% 应 ≥60%`);
  }
  assert.ok(ratios['sdlc-install'] >= 60, `sdlc-install 规则上下文压降 ${ratios['sdlc-install']}% 应 ≥60%`);
  process.stdout.write(`\n[context-metrics] 13个SDLC规格技能规则压降范围=${Math.min(...ruleConsumingSdls.map((s) => ratios[s]))}%..${Math.max(...ruleConsumingSdls.map((s) => ratios[s]))}%；TDD=${ratios['sdlc-test-driven-development']}%；sdlc-grilling（非规格规则技能，旧基线414 token）=${ratios['sdlc-grilling']}%；16/16 P0覆盖=100%\n`);
  void runOnBase;
  void trackDir;
});
