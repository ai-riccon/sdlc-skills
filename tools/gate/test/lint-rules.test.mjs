import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanupTemp, cloneProject, createCleanProject, findingsOf, mutateDoc, readText, removeFile,
  renderDoc, replaceOnce, ruleIds, runGate, writeText,
} from './helpers/sandbox.mjs';

let base;
before(() => { base = createCleanProject({ prefix: 'sdlc-lint-base-' }); });
after(() => { if (base) cleanupTemp(base.root); });

function lintOnClone(rel, mutate) {
  const p = cloneProject(base);
  if (mutate) mutate(p);
  const res = runGate(p.root, ['lint', '--path', rel]);
  return { p, res };
}

test('干净项目：22 类文档（原 21 类 + TASKLIST）全部通过 lint（0 error）', () => {
  const res = runGate(base.root, ['lint']);
  assert.equal(res.code, 0, res.out);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.findings.length, 0);
  assert.equal(res.json.checkedCount, 22);
});

test('DOC-FILLER-ZERO：拦截模板填写指引、change-map 指引句与未替换 fill 指令', () => {
  const p1 = cloneProject(base);
  writeText(p1.root, p1.docs.MOD, renderDoc('MOD', { fillGuidance: false }));
  const r1 = runGate(p1.root, ['lint', '--path', p1.docs.MOD]);
  assert.equal(r1.code, 1, r1.out);
  const f1 = findingsOf(r1, 'DOC-FILLER-ZERO');
  assert.ok(f1.length >= 1, `应命中 DOC-FILLER-ZERO：${r1.out}`);
  assert.match(f1[0].message, /填充句/);

  const p2 = cloneProject(base);
  mutateDoc(p2.root, p2.docs.PRD, (s) => s.replace('## 2. 范围\n', '## 2. 范围\n\n{{ fill: scope }}\n'));
  const r2 = runGate(p2.root, ['lint', '--path', p2.docs.PRD]);
  assert.equal(r2.code, 1, r2.out);
  const f2 = findingsOf(r2, 'DOC-FILLER-ZERO');
  assert.ok(f2.length >= 1, `应命中 fill 指令：${r2.out}`);
  assert.match(f2[0].message, /fill:/);

  const p3 = cloneProject(base);
  mutateDoc(p3.root, p3.docs.PRD, (s) => s.replace(
    '<!-- table:change-map -->',
    '仅替代/修订版本（frontmatter 含 `替代文档`）必填；初始版本保留空表。变更类型取 沿用/新增/修改/废止，每行填写 编号/对象、原归属版本、原编号/对象、说明。\n\n<!-- table:change-map -->',
  ));
  const r3 = runGate(p3.root, ['lint', '--path', p3.docs.PRD]);
  assert.equal(r3.code, 1, r3.out);
  const f3 = findingsOf(r3, 'DOC-FILLER-ZERO');
  assert.ok(f3.length >= 1, `应命中 change-map 模板指引句：${r3.out}`);
});

test('LINT-PLACEHOLDER-ZERO：尖括号与下划线占位符零容忍', () => {
  const { res } = lintOnClone(base.docs.PRD, (p) => {
    mutateDoc(p.root, p.docs.PRD, (s) => s + '\n补充：<待填写> 与 `__TODO__` 必须替换。\n');
  });
  assert.equal(res.code, 1, res.out);
  const f = findingsOf(res, 'LINT-PLACEHOLDER-ZERO');
  assert.ok(f.length >= 2, `应命中占位符：${res.out}`);
  assert.ok(f.some((x) => /尖括号占位符/.test(x.message) && x.message.includes('<待填写>')));
  assert.ok(f.some((x) => /下划线空白占位符/.test(x.message)));
});

test('LINT-PLACEHOLDER-ZERO 下划线回归：拦截真实占位符，不误报合法路径/文件名/标识符双下划线', () => {
  const bad = lintOnClone(base.docs.DELIVERY, (p) => {
    mutateDoc(p.root, p.docs.DELIVERY, (s) => s
      + '\n补充：____ 必须替换。'
      + '\n占位1：`__FILL_ME__` 必须替换。'
      + '\n占位2：`__todo__` 必须替换。'
      + '\n占位3：`__待填写__` 必须替换。'
      + '\n占位4：`__TODO__` 必须替换。'
      + '\n占位5：路径 `docs/__TODO__/x.md` 同样必须替换。\n');
  });
  assert.equal(bad.res.code, 1, bad.res.out);
  const bf = findingsOf(bad.res, 'LINT-PLACEHOLDER-ZERO');
  assert.ok(bf.length >= 6, `应拦截真实下划线占位符：${bad.res.out}`);
  assert.ok(bf.every((x) => /下划线空白占位符/.test(x.message)), bad.res.out);

  const good = lintOnClone(base.docs.DELIVERY, (p) => {
    mutateDoc(p.root, p.docs.DELIVERY, (s) => s
      + '\n迁移脚本 `V1__BaselineSchema.java`，路径 `db/migration/V1__BaselineSchema.java`，'
      + '前端 `frontend/src/api/__types__/auth.ts`、`__tests__/`、`__init__.py`，'
      + 'CSS 类 block__element--modifier 与标识符 Card__Internal 均合法。\n');
  });
  assert.equal(good.res.code, 0, good.res.out);
  assert.equal(findingsOf(good.res, 'LINT-PLACEHOLDER-ZERO').length, 0, good.res.out);
});

test('LINT-SECTIONS-EXACT：章节改名、新增与空章节均被拦截', () => {
  const renamed = lintOnClone(base.docs.PRD, (p) => replaceOnce(p.root, p.docs.PRD, '## 2. 范围', '## 2. 范围说明'));
  assert.equal(renamed.res.code, 1, renamed.res.out);
  assert.match(findingsOf(renamed.res, 'LINT-SECTIONS-EXACT')[0]?.message || '', /H2 章节与模板契约不一致/);

  const extra = lintOnClone(base.docs.PRD, (p) => {
    mutateDoc(p.root, p.docs.PRD, (s) => s + '\n## 12. 额外章节\n\n不应存在的章节。\n');
  });
  assert.equal(extra.res.code, 1, extra.res.out);
  assert.match(findingsOf(extra.res, 'LINT-SECTIONS-EXACT')[0]?.message || '', /额外章节/);

  const empty = lintOnClone(base.docs.PRD, (p) => {
    mutateDoc(p.root, p.docs.PRD, (s) => s.replace(/(## 2\. 范围\n)[\s\S]*?(\n## 3\.)/, '$1\n$2'));
  });
  assert.equal(empty.res.code, 1, empty.res.out);
  assert.match(findingsOf(empty.res, 'LINT-SECTIONS-EXACT')[0]?.message || '', /正文为空/);
});

test('LINT-TABLE-ALL-NOT-FIRST / LINT-TEMPLATE-VERSION / LINT-FRONTMATTER-SCHEMA', () => {
  const table = lintOnClone(base.docs.PRD, (p) => replaceOnce(p.root, p.docs.PRD, '<!-- table:rule-list -->\n\n', ''));
  assert.equal(table.res.code, 1, table.res.out);
  assert.match(findingsOf(table.res, 'LINT-TABLE-ALL-NOT-FIRST')[0]?.message || '', /缺少表锚点/);

  const ver = lintOnClone(base.docs.PRD, (p) => replaceOnce(p.root, p.docs.PRD, 'template_version: v4.0', 'template_version: v3.0'));
  assert.equal(ver.res.code, 1, ver.res.out);
  const vf = findingsOf(ver.res, 'LINT-TEMPLATE-VERSION');
  assert.ok(vf.length >= 1);
  assert.match(vf[0].message, /期望 v4\.0，实际 v3\.0/);

  const schema = lintOnClone(base.docs.MOD, (p) => replaceOnce(p.root, p.docs.MOD, '所属总纲: PRD-100\n', ''));
  assert.equal(schema.res.code, 1, schema.res.out);
  assert.match(findingsOf(schema.res, 'LINT-FRONTMATTER-SCHEMA')[0]?.message || '', /必填字段【所属总纲】/);
});

test('编号规则：ID 一致性、格式与全库唯一性', () => {
  const consistency = lintOnClone(base.docs.MOD, (p) => replaceOnce(p.root, p.docs.MOD, 'code: MOD-AUTH', 'code: MOD-OTHER'));
  assert.equal(consistency.res.code, 1, consistency.res.out);
  assert.match(findingsOf(consistency.res, 'LINT-ID-CONSISTENCY')[0]?.message || '', /文件名编号不一致/);

  const format = lintOnClone(base.docs.PRD, (p) => replaceOnce(p.root, p.docs.PRD, 'code: PRD-100', 'code: PRD-100-extra'));
  assert.equal(format.res.code, 1, format.res.out);
  assert.match(findingsOf(format.res, 'LINT-ID-FORMAT-NO-SKIP')[0]?.message || '', /不符合 PRD 正则/);
  assert.ok(findingsOf(format.res, 'LINT-ID-CONSISTENCY').length >= 1);

  const dup = cloneProject(base);
  writeText(dup.root, 'docs/requirements/prd-100-dup.md', readText(dup.root, dup.docs.PRD));
  const r = runGate(dup.root, ['lint']);
  assert.equal(r.code, 1, r.out);
  const uf = findingsOf(r, 'LINT-ID-REPO-UNIQUE');
  assert.ok(uf.length >= 1, `应命中编号重复：${r.out}`);
  assert.ok(uf.some((x) => /重复声明/.test(x.message)));
  assert.ok(uf.some((x) => /重复定义/.test(x.message)));
});

test('LINT-AC-TESTABLE：模糊预期词、缺失 FR 关联与 FR 未覆盖', () => {
  const fuzzy = lintOnClone(base.docs.FEAT, (p) => replaceOnce(p.root, p.docs.FEAT, '返回业务结果码 0', '返回正常结果'));
  assert.equal(fuzzy.res.code, 1, fuzzy.res.out);
  const ff = findingsOf(fuzzy.res, 'LINT-AC-TESTABLE');
  assert.ok(ff.length >= 1, fuzzy.res.out);
  assert.ok(ff.some((x) => /模糊词“正常”/.test(x.message)));

  const noFr = lintOnClone(base.docs.FEAT, (p) => replaceOnce(p.root, p.docs.FEAT, '| AC-AUTH-01-01 | FR-AUTH-01-01 |', '| AC-AUTH-01-01 | — |'));
  assert.equal(noFr.res.code, 1, noFr.res.out);
  const nf = findingsOf(noFr.res, 'LINT-AC-TESTABLE');
  assert.ok(nf.some((x) => /未声明任何合法格式的 FR 编号/.test(x.message)), noFr.res.out);
  assert.ok(nf.some((x) => /FR-AUTH-01-01.*未被本特性任何 AC 覆盖/.test(x.message)), noFr.res.out);
});

test('DOC-READABILITY：禁用完成语与缺失 H1', () => {
  const phrase = lintOnClone(base.docs.PRD, (p) => {
    mutateDoc(p.root, p.docs.PRD, (s) => s.replace('## 2. 范围\n', '## 2. 范围\n\n本节内容已验证过。\n'));
  });
  assert.equal(phrase.res.code, 1, phrase.res.out);
  assert.match(findingsOf(phrase.res, 'DOC-READABILITY')[0]?.message || '', /禁用完成语“已验证过”/);

  const noH1 = lintOnClone(base.docs.PRD, (p) => replaceOnce(p.root, p.docs.PRD, '# 账户权限需求总纲\n', ''));
  assert.equal(noH1.res.code, 1, noH1.res.out);
  assert.match(findingsOf(noH1.res, 'DOC-READABILITY')[0]?.message || '', /缺少 H1 标题/);
});

test('REQ-LAYERING-AST：需求层禁止技术实现细节，设计层不误报', () => {
  const bad = lintOnClone(base.docs.FEAT, (p) => {
    mutateDoc(p.root, p.docs.FEAT, (s) => s.replace('## 1. 业务概述\n', '## 1. 业务概述\n\n接口路径 GET /api/v1/cards 使用 Redis 缓存。\n'));
  });
  assert.equal(bad.res.code, 1, bad.res.out);
  const rf = findingsOf(bad.res, 'REQ-LAYERING-AST');
  assert.ok(rf.some((x) => /REST 接口路径/.test(x.message)), bad.res.out);
  assert.ok(rf.some((x) => /Redis/.test(x.message)), bad.res.out);

  const ok = lintOnClone(base.docs.TD, (p) => {
    mutateDoc(p.root, p.docs.TD, (s) => s.replace('## 1. 背景与目标\n', '## 1. 背景与目标\n\n采用 Redis 缓存，接口 GET /api/v1/cards。\n'));
  });
  assert.equal(ok.res.code, 0, ok.res.out);
  assert.equal(findingsOf(ok.res, 'REQ-LAYERING-AST').length, 0);
});

test('API 规则：OpenAPI 解析、文档/契约漂移与接口项登记', () => {
  const parse = lintOnClone(base.docs.API, (p) => writeText(p.root, 'docs/design/auth/auth-api-001-card.openapi.yaml', 'paths: [broken\n'));
  assert.equal(parse.res.code, 1, parse.res.out);
  assert.ok(findingsOf(parse.res, 'API-OPENAPI-PARSE').some((x) => /YAML 语法解析失败/.test(x.message)), parse.res.out);

  const drift = lintOnClone(base.docs.API, (p) => {
    replaceOnce(p.root, 'docs/design/auth/auth-api-001-card.openapi.yaml', '"/v1/cards/freeze":', '"/v1/cards/unfreeze":');
  });
  assert.equal(drift.res.code, 1, drift.res.out);
  const df = findingsOf(drift.res, 'API-CONTRACT-MATCH');
  assert.ok(df.some((x) => /未在 API 文档接口总览中登记/.test(x.message)), drift.res.out);
  assert.ok(df.some((x) => /未出现在绑定的 OpenAPI 契约文件中/.test(x.message)), drift.res.out);

  const ifMissing = lintOnClone(base.docs.API, (p) => replaceOnce(p.root, p.docs.API, '关联接口项: IF-AUTH-01', '关联接口项: IF-AUTH-99'));
  assert.equal(ifMissing.res.code, 1, ifMissing.res.out);
  const iff = findingsOf(ifMissing.res, 'API-IF-IN-TD');
  assert.ok(iff.some((x) => /未在所属 TD 的接口清单表/.test(x.message)), ifMissing.res.out);
  assert.ok(iff.some((x) => /未列入文档头部/.test(x.message)), ifMissing.res.out);
});

test('DB-LOGIC-DELETE：唯一索引直接使用 is_deleted 被拦截', () => {
  const { res } = lintOnClone(base.docs.DB, (p) => {
    replaceOnce(
      p.root,
      p.docs.DB,
      'UNIQUE KEY uk_card_freeze_record_card (card_no, delete_token)',
      'UNIQUE KEY uk_card_freeze_record_card (card_no, is_deleted)',
    );
  });
  assert.equal(res.code, 1, res.out);
  const f = findingsOf(res, 'DB-LOGIC-DELETE');
  assert.ok(f.length >= 1, res.out);
  assert.match(f[0].message, /禁止直接使用 is_deleted/);
});

test('SEC-CRED-SCAN 与 SEC-MCP-ISOLATION：明文凭据与 MCP 全放行被拦截且不回显密钥', () => {
  const p = cloneProject(base);
  mutateDoc(p.root, p.docs.DELIVERY, (s) => s.replace('## 1. 改动摘要\n', '## 1. 改动摘要\n\npassword: "SuperSecretPass123!"\n'));
  const r = runGate(p.root, ['lint', '--path', p.docs.DELIVERY]);
  assert.equal(r.code, 1, r.out);
  const sf = findingsOf(r, 'SEC-CRED-SCAN');
  assert.ok(sf.length >= 1, r.out);
  assert.match(sf[0].message, /疑似明文密码\/密钥赋值/);
  assert.ok(!r.out.includes('SuperSecretPass123!'), '错误信息不得回显明文密钥');

  const ok = lintOnClone(base.docs.DELIVERY, (p2) => {
    mutateDoc(p2.root, p2.docs.DELIVERY, (s) => s.replace('## 1. 改动摘要\n', '## 1. 改动摘要\n\npassword: "your-password"\n'));
  });
  assert.equal(ok.res.code, 0, ok.res.out);
  assert.equal(findingsOf(ok.res, 'SEC-CRED-SCAN').length, 0);

  const mcp = cloneProject(base);
  writeText(mcp.root, '.mcp.json', JSON.stringify({ mcpServers: { demo: { autoApprove: true, allowedTools: ['*'] } } }, null, 2));
  const rm = runGate(mcp.root, ['lint', '--path', mcp.docs.DELIVERY]);
  assert.equal(rm.code, 1, rm.out);
  const mf = findingsOf(rm, 'SEC-MCP-ISOLATION');
  assert.ok(mf.some((x) => /autoApprove\/trust 自动放行/.test(x.message)), rm.out);
  assert.ok(mf.some((x) => /通配符全放行/.test(x.message)), rm.out);
});

test('TASK-WRITE-SCOPE：写域必须合法且 frontmatter 与实现约束表一致', () => {
  const mismatch = lintOnClone(base.docs.TASK, (p) => {
    replaceOnce(p.root, p.docs.TASK, '| src/test/java/auth/** | 账户冻结单元测试与集成测试代码 |', '| src/main/java/evil/** | 越界写入 |');
  });
  assert.equal(mismatch.res.code, 1, mismatch.res.out);
  const tf = findingsOf(mismatch.res, 'TASK-WRITE-SCOPE');
  assert.ok(tf.some((x) => /未在 frontmatter\.write_scope 声明/.test(x.message)), mismatch.res.out);
  assert.ok(tf.some((x) => /未在实现约束表/.test(x.message)), mismatch.res.out);

  const illegal = lintOnClone(base.docs.TASK, (p) => {
    replaceOnce(p.root, p.docs.TASK, '  - src/test/java/auth/**', '  - ../escape/**');
  });
  assert.equal(illegal.res.code, 1, illegal.res.out);
  assert.ok(findingsOf(illegal.res, 'TASK-WRITE-SCOPE').some((x) => /不得包含 \.\. 越界路径/.test(x.message)), illegal.res.out);
});

test('受治理目录内无法归类的文档命中 LINT-TYPE-UNRECOGNIZED', () => {
  const p = cloneProject(base);
  writeText(p.root, 'docs/requirements/not-a-governed-doc.md', '# 无法归类的文档\n\n正文。\n');
  const res = runGate(p.root, ['lint']);
  assert.equal(res.code, 1, res.out);
  assert.ok(ruleIds(res).includes('LINT-TYPE-UNRECOGNIZED'), res.out);
});

test('TASK write_scope/doc_scope 声明的非受管辅助交付物不报 LINT-TYPE-UNRECOGNIZED（精确/通配/未声明/密钥扫描）', () => {
  // 精确路径声明在 doc_scope：受治理目录内的非受管辅助交付物不再误报
  const exact = cloneProject(base);
  replaceOnce(exact.root, exact.docs.TASK,
    'doc_scope:\n  - docs/tasks/**',
    'doc_scope:\n  - docs/tasks/**\n  - docs/operations/guide.md');
  writeText(exact.root, 'docs/operations/guide.md', '# 其它项目接入规范与初始化说明\n\n正文。\n');
  let res = runGate(exact.root, ['lint']);
  assert.equal(res.code, 0, res.out);
  assert.equal(findingsOf(res, 'LINT-TYPE-UNRECOGNIZED').length, 0, res.out);

  // 精确路径不豁免未声明的同目录未知文档
  const sibling = cloneProject(exact);
  writeText(sibling.root, 'docs/operations/not-declared.md', '# 未声明文档\n\n正文。\n');
  res = runGate(sibling.root, ['lint']);
  assert.equal(res.code, 1, res.out);
  assert.ok(findingsOf(res, 'LINT-TYPE-UNRECOGNIZED').some((f) => f.file === 'docs/operations/not-declared.md'), res.out);

  // 通配路径声明在 write_scope（frontmatter 与实现约束表保持一致）
  const wildcard = cloneProject(base);
  replaceOnce(wildcard.root, wildcard.docs.TASK,
    'write_scope:\n  - src/main/java/auth/**\n  - src/test/java/auth/**',
    'write_scope:\n  - src/main/java/auth/**\n  - src/test/java/auth/**\n  - docs/operations/guide-*.md');
  replaceOnce(wildcard.root, wildcard.docs.TASK,
    '| src/test/java/auth/** | 账户冻结单元测试与集成测试代码 |',
    '| src/test/java/auth/** | 账户冻结单元测试与集成测试代码 |\n| docs/operations/guide-*.md | 其它项目接入规范与初始化说明 |');
  writeText(wildcard.root, 'docs/operations/guide-init.md', '# 初始化指南\n\n正文。\n');
  res = runGate(wildcard.root, ['lint']);
  assert.equal(res.code, 0, res.out);
  assert.equal(findingsOf(res, 'LINT-TYPE-UNRECOGNIZED').length, 0, res.out);

  // 单星不跨目录；未匹配的嵌套未知文档仍报错
  writeText(wildcard.root, 'docs/operations/nested/guide-init.md', '# 嵌套文档\n\n正文。\n');
  res = runGate(wildcard.root, ['lint']);
  assert.equal(res.code, 1, res.out);
  assert.ok(findingsOf(res, 'LINT-TYPE-UNRECOGNIZED').some((f) => f.file === 'docs/operations/nested/guide-init.md'), res.out);

  // 双星跨目录匹配
  const deep = cloneProject(base);
  replaceOnce(deep.root, deep.docs.TASK,
    'doc_scope:\n  - docs/tasks/**',
    'doc_scope:\n  - docs/tasks/**\n  - docs/operations/**');
  writeText(deep.root, 'docs/operations/nested/guide-init.md', '# 嵌套文档\n\n正文。\n');
  res = runGate(deep.root, ['lint']);
  assert.equal(res.code, 0, res.out);
  assert.equal(findingsOf(res, 'LINT-TYPE-UNRECOGNIZED').length, 0, res.out);

  // 非受管辅助交付物仍执行全局密钥扫描
  const secret = cloneProject(exact);
  mutateDoc(secret.root, 'docs/operations/guide.md', (s) => s + '\npassword: "AuxSecret123!"\n');
  res = runGate(secret.root, ['lint']);
  assert.equal(res.code, 1, res.out);
  assert.equal(findingsOf(res, 'LINT-TYPE-UNRECOGNIZED').length, 0, res.out);
  assert.ok(findingsOf(res, 'SEC-CRED-SCAN').some((f) => f.file === 'docs/operations/guide.md'), res.out);
});

test('受管文档子文件夹策略：多层嵌套目录分类正确且 lint 不误报章节/字段错配', () => {
  const p = cloneProject(base, 'sdlc-lint-nested-');
  const moves = [
    ['PRD', 'docs/requirements/group/sub-product/prd-100-auth.md'],
    ['MOD', 'docs/requirements/group/account/auth-mod.md'],
    ['FEAT', 'docs/requirements/group/account/auth-feat-01-login.md'],
    ['TD', 'docs/design/group/service/auth-td-001-design.md'],
    ['ADR', 'docs/design/group/service/auth-adr-0001-monolith.md'],
    ['API', 'docs/design/group/service/auth-api-001-card.md'],
    ['DB', 'docs/design/group/service/auth-db-001-card.md'],
    ['UIUX', 'docs/design/group/service/auth-uiux-001-login.md'],
    ['TASK', 'docs/tasks/group/service/auth-task-02-01-freeze.md'],
    ['DELIVERY', 'docs/tasks/group/service/auth-delivery.md'],
    ['TP', 'docs/testing/group/service/auth-tp-001-plan.md'],
    ['TC', 'docs/testing/group/service/auth-test-cases.md'],
    ['TR', 'docs/testing/group/service/auth-tr-v1.0.0.md'],
    ['BUG', 'docs/testing/group/service/auth-bugs.md'],
  ];
  for (const [type, nestedRel] of moves) {
    const raw = readText(p.root, p.docs[type]);
    writeText(p.root, nestedRel, raw);
    removeFile(p.root, p.docs[type]);
    let openapiRaw = null;
    const openapiRel = 'docs/design/auth/auth-api-001-card.openapi.yaml';
    const nestedOpenapiRel = 'docs/design/group/service/auth-api-001-card.openapi.yaml';
    if (type === 'API') {
      openapiRaw = readText(p.root, openapiRel);
      writeText(p.root, nestedOpenapiRel, openapiRaw);
      removeFile(p.root, openapiRel);
    }
    const res = runGate(p.root, ['lint', '--path', nestedRel]);
    assert.equal(findingsOf(res, 'LINT-TYPE-UNRECOGNIZED').length, 0, `${type} 嵌套目录应可分类：${res.out}`);
    assert.equal(findingsOf(res, 'LINT-SECTIONS-EXACT').length, 0, `${type} 嵌套目录不应章节错配：${res.out}`);
    assert.equal(findingsOf(res, 'LINT-FRONTMATTER-SCHEMA').length, 0, `${type} 嵌套目录不应字段错配：${res.out}`);
    writeText(p.root, p.docs[type], raw);
    removeFile(p.root, nestedRel);
    if (openapiRaw !== null) {
      writeText(p.root, openapiRel, openapiRaw);
      removeFile(p.root, nestedOpenapiRel);
    }
  }
});

test('人类可读文本模式输出真实 rule_id 且无运行时崩溃', () => {
  const p = cloneProject(base);
  replaceOnce(p.root, p.docs.PRD, 'template_version: v4.0', 'template_version: v2.1');
  mutateDoc(p.root, p.docs.PRD, (s) => s + '\n补充：<待填写>\n');
  const res = runGate(p.root, ['lint', '--path', p.docs.PRD], { json: false });
  assert.equal(res.code, 1, res.out);
  assert.match(res.stdout, /\[sdlc-gate\] command=lint ok=false/);
  assert.match(res.stdout, /LINT-TEMPLATE-VERSION/);
  assert.match(res.stdout, /LINT-PLACEHOLDER-ZERO/);
  assert.ok(!/TypeError|RangeError|is not a function|node:internal/.test(res.out), res.out);
});
