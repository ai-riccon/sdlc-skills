// Contract-driven generator for the 21 v2.0 document templates.
// Every heading, table anchor, column, required field, summary line, enum value and sample ID is derived from contracts/.
// Templates contain NO angle-bracket placeholders, NO double underscores, NO deprecated branch prefixes,
// and every shipped example row is designed to pass `sdlc-gate lint` without manual patching.

const EXTRA_DERIVED_LABELS = new Set(['评审/确认', '状态', '文档状态', '评审模式', '评审结论', '模板版本', '版本']);

function yamlScalar(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return JSON.stringify(v);
  if (typeof v === 'object') return JSON.stringify(v);
  const s = String(v);
  if (s === '' || /[:#\[\]{}&*!|>'"%@`,]|^\s|\s$|^[-?]/.test(s)) return JSON.stringify(s);
  return s;
}

export function renderFrontmatterYaml(fm) {
  const lines = ['---'];
  for (const [k, v] of Object.entries(fm)) {
    if (v === undefined) continue;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      lines.push(`${k}:`);
      for (const [ck, cv] of Object.entries(v)) {
        lines.push(`  ${ck}: ${yamlScalar(cv)}`);
      }
    } else if (Array.isArray(v)) {
      if (v.length === 0) lines.push(`${k}: []`);
      else {
        lines.push(`${k}:`);
        for (const item of v) lines.push(`  - ${yamlScalar(item)}`);
      }
    } else {
      lines.push(`${k}: ${yamlScalar(v)}`);
    }
  }
  lines.push('---');
  return lines.join('\n');
}

export function computeExpectedSummary(spec, typeKey, fm, statusToZh) {
  const out = [];
  if (!spec.noCode && spec.codeLabel && fm.code != null && fm.code !== '') {
    out.push({ key: spec.codeLabel, value: String(fm.code) });
  } else if (spec.codeUsesField) {
    const v = fm.code ?? fm[spec.codeUsesField];
    if (v != null && v !== '') out.push({ key: spec.codeLabel || spec.codeUsesField, value: String(v) });
  }
  if (spec.statusLabel) {
    const st = fm.status != null ? String(fm.status) : '';
    out.push({ key: spec.statusLabel, value: statusToZh[st] || st || 'draft' });
  }
  if (spec.versionLabel && fm.version != null) out.push({ key: spec.versionLabel, value: String(fm.version) });
  if (spec.hasReview) out.push({ key: '评审/确认', value: '待评审' });
  if (typeKey !== 'CR') {
    out.push({ key: '评审模式', value: typeKey === 'REVIEW' ? String(fm.review_mode || '') : String(fm.review?.mode || fm.review_mode || 'unreviewed') });
  }
  if (typeKey === 'REVIEW') out.push({ key: '评审结论', value: String(fm.review_decision || '待评审') });
  if (fm.updated_at != null && typeKey !== 'CR' && typeKey !== 'DELIVERY') out.push({ key: '更新时间', value: String(fm.updated_at) });
  if (fm.template_version != null) out.push({ key: '模板版本', value: String(fm.template_version) });
  if (typeKey === 'TR') out.push({ key: '准出结论', value: '待评审' });
  return out;
}

function renderMarkdownTable(columns, rows, anchor) {
  const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  const lines = [];
  if (anchor) lines.push(`<!-- table:${anchor} -->`, '');
  lines.push('| ' + columns.map(esc).join(' | ') + ' |');
  lines.push('| ' + columns.map(() => '---').join(' | ') + ' |');
  for (const r of rows) lines.push('| ' + r.map(esc).join(' | ') + ' |');
  return lines.join('\n');
}

// Explicit clean sample placement (relative path inside a governed root, frontmatter code).
export const SAMPLE_PLACEMENT = {
  PRD: { relPath: 'docs/requirements/prd-100-auth.md', code: 'PRD-100', title: '账户权限需求总纲' },
  MOD: { relPath: 'docs/requirements/auth/auth-mod.md', code: 'MOD-AUTH', title: '账户认证模块需求' },
  FEAT: { relPath: 'docs/requirements/auth/auth-feat-01-login.md', code: 'FEAT-AUTH-01', title: '账户登录与冻结特性' },
  TD: { relPath: 'docs/design/auth/auth-td-001-design.md', code: 'TD-AUTH-001', title: '账户认证技术方案' },
  ADR: { relPath: 'docs/design/auth/auth-adr-0001-monolith.md', code: 'ADR-0001', title: '账户模块单体边界决策' },
  API: { relPath: 'docs/design/auth/auth-api-001-card.md', code: 'API-AUTH-001', title: '卡片冻结接口文档' },
  DB: { relPath: 'docs/design/auth/auth-db-001-card.md', code: 'DB-AUTH-001', title: '卡片与账户表结构设计' },
  UIUX: { relPath: 'docs/design/auth/auth-uiux-001-login.md', code: 'UIUX-AUTH-001', title: '账户登录界面交互规范' },
  TASK: { relPath: 'docs/tasks/auth-task-02-01-freeze.md', code: 'TASK-AUTH-02-01', title: '卡片冻结接口实现任务包' },
  DELIVERY: { relPath: 'docs/tasks/auth-delivery.md', title: '账户模块交付说明' },
  TP: { relPath: 'docs/testing/auth/auth-tp-001-plan.md', code: 'TP-AUTH-001', title: '账户模块测试计划' },
  TC: { relPath: 'docs/testing/auth/auth-test-cases.md', title: '账户模块测试用例集' },
  TR: { relPath: 'docs/testing/auth/auth-tr-v1.0.0.md', code: 'TR-AUTH-v1.0.0', title: '账户模块 v1.0.0 测试报告' },
  BUG: { relPath: 'docs/testing/auth/auth-bugs.md', title: '账户模块缺陷登记' },
  ITER: { relPath: 'docs/project/2026-iter-01-iteration-plan.md', code: 'ITER-2026-01', title: '2026 第一期迭代计划' },
  RELEASE: { relPath: 'docs/project/v1-0-0-release-plan.md', code: 'v1.0.0', title: 'v1.0.0 版本发布计划' },
  RUNBOOK: { relPath: 'docs/operations/ops-runbook.md', title: '生产运维手册' },
  INCIDENT: { relPath: 'docs/operations/20261223-inc-01.md', code: 'INC-20261223-01', title: '账户服务不可用故障复盘' },
  SECURITY: { relPath: 'docs/operations/20261223-sec-01.md', code: 'SEC-20261223-01', title: '越权访问安全事件处置记录' },
  CR: { relPath: 'docs/00-governance/changes/cr-20261223-001.md', code: 'CR-20261223-001', title: '账户冻结规则变更申请' },
  REVIEW: { relPath: 'docs/00-governance/reviews/review-20261223-001-prd-100.md', code: 'REVIEW-20261223-001', title: '账户需求总纲评审报告' },
};

const REQUIRED_FIELD_VALUES = {
  '需求负责人': '李聪',
  '所属总纲': 'PRD-100',
  '所属模块': 'MOD-AUTH',
  '所属特性': 'FEAT-AUTH-01',
  '关联技术方案': 'TD-AUTH-001',
  '决策人': '王芳',
  '对应需求': 'FEAT-AUTH-01',
  '技术负责人': '王芳',
  '关联接口项': 'IF-AUTH-01',
  '所属技术方案': 'TD-AUTH-001',
  '对应特性': 'FEAT-AUTH-01',
  '任务包': 'TASK-AUTH-02-01',
  '分支': 'feat/auth/TASK-AUTH-02-01',
  '提交范围': 'src/main/java/auth/CardFreezeHandler.java',
  '被测版本': 'v1.0.0',
  '特性': 'FEAT-AUTH-01',
  '适用域': '账户域',
  '迭代编号': 'ITER-2026-01',
  '版本号': 'v1.0.0',
  '发布负责人': '赵敏',
  '运维人员': '赵敏',
  '故障编号': 'INC-20261223-01',
  '复盘负责人': '王芳',
  '事件编号': 'SEC-20261223-01',
  '安全负责人': '王芳',
  '目标文档': 'PRD-100',
  '目标章节': '5. 全局业务规则',
  '提出方（角色/姓名）': '李聪',
  '提出时间': '2026-12-23',
  '期望处置期限': '2026-12-30',
  '评审日期': '2026-12-23',
  '评审类型': '需求评审',
  '评审范围': 'PRD-100 全文及关联业务规则',
  '评审依据': '需求规范与规则清单版本 2.0.0',
  '评审人': '孙敏',
  '目标文档编号': 'PRD-100',
};

const SECTION_PROSE = {
  PRD: {
    '1. 项目背景与目标': '企业福利卡账户需要统一的挂失冻结能力，目标是阻断异常卡片继续消费并保留完整审计记录。',
    '2. 范围': '本期覆盖持卡人主动挂失、客服代客冻结与解冻申请审批；跨行清算对账不在本期范围。',
    '3. 用户角色与业务场景': '持卡人在移动端发起挂失；客服人员在工单核验通过后协助冻结；审计人员按授权范围查询冻结记录。',
    '4. 业务术语表': '冻结：卡片暂时停止消费与转账能力的业务状态；解冻：经复核后恢复卡片正常业务受理资格的动作。',
    '5. 全局业务规则': '全局业务规则约束所有账户类模块的统一口径，变更须经评审签发后生效。',
    '6. 模块清单': '需求总纲按业务职责划分模块边界，各模块主归属唯一且不得跨模块重复定义同一规则。',
    '7. 端到端主干流程': '持卡人提交挂失申请，客服核验身份与账户状态，系统完成状态变更并通知持卡人，全程留痕可追溯。',
    '8. 业务侧的总体要求': '涉及资金与卡状态的变更须先校验权限与账户当前状态，关键操作保留操作人、时间与原因记录。',
    '9. 验收与发布总体要求': '发布前核心业务流程须完成正向、边界与越权场景验证，开放问题须全部闭环或有有效例外。',
    '10. 依赖与假设': '依赖统一身份认证与既有卡账户主数据；假设上游客户资料在业务办理时段内可读且一致。',
    '11. 开放问题': '当前无未闭环开放问题；新增待决策事项须登记责任人、决策期限与状态。',
    '变更记录': '| 版本 | 日期 | 修改人 | 变更说明 |\n| --- | --- | --- | --- |\n| v0.1 | 2026-12-23 | 李聪 | 初始起草模板 |',
    '例外登记': '无生效中的例外登记。例外须使用 EX 编号并关联审批记录。',
  },
  FEAT: {
    '7. 依赖关系': '特性内部依赖模块公共认证上下文；跨特性依赖须声明方向与变更影响，不得形成环状依赖。',
    '8. 开放问题': '当前无未闭环开放问题。',
    '变更记录': '| 版本 | 日期 | 修改人 | 变更说明 |\n| --- | --- | --- | --- |\n| v0.1 | 2026-12-23 | 李聪 | 初始起草模板 |',
    '例外登记': '无生效中的例外登记。',
  },
  TASK: {
    '1. 任务说明（A 编写）': '本任务包交付卡片冻结能力的实现与自测，严格按第 2 节声明的上游切片开展工作；执行约束以 frontmatter 的 write_scope/doc_scope/allowed_commands/denied_actions/environment 为准，超出范围须先提 CR。',
    '2. 引用区（B，Agent 起草、机器校验，R6 确认）': '引用区由起草人声明上游文档与需读章节，初始状态可处于 draft；提交实现前须确认上游切片有效并完成生成区刷新。',
    '4. 开发任务清单（A 编写）': '1. 阅读生成区上游切片并核对验收标准。\n2. 在 write-scope 允许路径内实现冻结校验与状态迁移。\n3. 补充正向、越权与重复提交自测用例并保留执行证据。',
    '6. 自测要求（A 编写）': '覆盖合法持卡人冻结、无权限冻结、重复冻结三种场景；每条断言给出具体状态值或结果码，禁止仅断言不抛错。\n- 模块依赖规则自动化测试（ArchUnit / Spring Modulith 等）须实际执行并在本节记录执行命令、退出码与报告路径，未执行不得写通过（模块依赖规则自动化测试通过是完成门禁的必要证据）。',
    '7. 依赖与风险': '依赖上游规则切片哈希保持一致；上游切片更新后必须先执行 docpack refresh 再继续开发。',
    '8. 完成判据（只读，不写结论）': '写域内编译与自测通过、全部 AC 有用例映射、sdlc-gate 门禁零 error，由评审与门禁判定是否达标（本节不手写通过结论）。',
    '9. 开放问题（A 编写）': '当前无未闭环开放问题。',
    '变更记录': '| 版本 | 日期 | 修改人 | 变更说明 |\n| --- | --- | --- | --- |\n| v0.1 | 2026-12-23 | 李聪 | 初始任务包草稿 |',
  },
};

const DEFAULT_PROSE = {
  change: '| 版本 | 日期 | 修改人 | 变更说明 |\n| --- | --- | --- | --- |\n| v0.1 | 2026-12-23 | 李聪 | 初始起草 |',
  exception: '无生效中的例外登记。若需偏离非 P0 规则，须登记 EX 例外编号、批准人与有效期。',
  open: '当前无未闭环开放问题；新增问题须明确决策人与期限。',
  generic: '本节按上游有效契约填写具体、可核验的业务或设计事实，禁止使用模糊形容词或留空占位。',
};

// 仅作无显式样例行时的通用非空兜底（禁止跨表共享“类型/结果/编号/状态”等冲突映射）
function sampleCell(header, ctx, rowIdx, typeKey) {
  const { uiux } = ctx;
  const h = String(header || '').replace(/[（(].*$/, '').trim();
  if (h === '优先级') return 'P0';
  if (h === '可空') return '否';
  if (h === '序号') return String(rowIdx + 1);
  if (uiux.states.includes(header) || uiux.states.includes(h)) return `展示“${h}”对应文案与可点击区域说明`;
  return `按契约核定的${h || '内容'}口径`;
}

function buildDefaultRowsByAnchor(ctx) {
  const api = ctx.api;
  const codeForbidden = api.errorCode.standardCodes.find((c) => c.symbol === 'COMMON_FORBIDDEN').code;
  const codeInvalid = api.errorCode.standardCodes.find((c) => c.symbol === 'COMMON_INVALID_PARAM').code;
  const uiuxRow = ['账户登录与挂失页', ...ctx.uiux.states.map((st) => `展示“${st}”对应文案与可点击区域说明`)];
  return {
    'rule-list': null, // 依类型区分（PRD=GBR / MOD=BR），在 customTableRows 处理
    'module-list': [
      ['MOD-AUTH', '账户认证模块', '负责账户身份核验、登录凭证签发与账户状态查询', 'P0'],
    ],
    'role-matrix': [
      ['安全管理员', '密码策略配置', '全部机构', '可配置密码长度上下限与历史密码校验次数'],
      ['普通用户', '修改本人密码', '本人账户', '须先通过原密码哈希校验'],
      ['系统管理员', '查询账户状态', '本机构管辖账户', '只读查询，不可修改安全策略参数'],
    ],
    'fr-list': [
      ['FR-AUTH-01-01', '系统应支持持卡人挂失后冻结其名下卡片消费权限', 'P0'],
    ],
    'acceptance': [
      ['AC-AUTH-01-01', 'FR-AUTH-01-01', '持卡人已登录且名下存在状态为正常的卡片', '提交该卡片挂失冻结申请并完成身份核验', `返回业务结果码 0，卡片状态字段值变为 FROZEN，再次消费请求被拒绝并返回错误码 ${codeForbidden}`, '正向'],
    ],
    'dependency': [],
    'open-questions': [],
    'trace-map': [
      ['FEAT-AUTH-01', 'BR-AUTH-01-01', '账户认证模块冻结服务', 'AC-AUTH-01-01'],
    ],
    'if-registry': [
      ['IF-AUTH-01', '卡片挂失冻结接口项', '账户认证模块', '移动端网关'],
    ],
    'api-overview': [
      ['API-AUTH-001-01', 'IF-AUTH-01', 'POST', '/v1/cards/freeze', 'freezeCard', '持卡人挂失后冻结卡片消费权限', '草稿'],
    ],
    'api-response': [
      ['code', 'integer', '否', `业务结果码：0 表示成功，非 0 为六位整数错误码（如 ${codeInvalid}）`],
      ['message', 'string', '否', '结果说明，成功时为 success'],
      ['data', 'object|null', '是', '业务数据载荷，失败或无数据时为 null'],
      ['traceId', 'string', '否', '链路追踪标识，与请求头 X-Trace-Id 关联'],
    ],
    'db-tables': [
      ['card_freeze_record', '记录持卡人挂失冻结流水与操作留痕'],
    ],
    'db-indexes': [
      ['uk_card_freeze_record_card', 'card_freeze_record', 'card_no, delete_token', '唯一索引'],
    ],
    'uiux-states': [uiuxRow],
    'task-refs': [
      ['MOD-AUTH', '上游模块需求文档', 'docs/requirements/auth/auth-mod.md', 'v1.0', 'effective', '§7', '—'],
    ],
    'write-scope': [
      ['src/main/java/auth/**', '账户冻结与解冻领域逻辑实现代码'],
      ['src/test/java/auth/**', '账户冻结单元测试与集成测试代码'],
    ],
    'test-cases': [
      ['TC-AUTH-01-001', '卡片挂失冻结后消费被拒绝', '正向', 'P0', 'AC-AUTH-01-01', '未执行', 'com.riccon.auth.CardFreezeServiceTest#freezeRejectsConsumption', '—'],
    ],
    'bug-list': [],
    'release-scope': [
      ['FEAT-AUTH-01', 'MOD-AUTH', 'TR-AUTH-v1.0.0', 'TASK-AUTH-02-01'],
    ],
  };
}

function customTableRows(typeKey, ts, ctx, opts) {
  const dbTableName = opts.dbTableName || 'card_freeze_record';
  const defaults = buildDefaultRowsByAnchor(ctx);
  let base;
  if (ts.anchor === 'rule-list') {
    base = typeKey === 'PRD'
      ? [['GBR-01', '持卡人完成实名核验且卡片当前状态为正常', '卡片消费权限立即中止并生成挂失记录', 'MOD-AUTH', '实名持卡人挂失本人卡片后消费请求被拒绝', '非本人未通过核验时提交挂失被拦截且原状态不变']]
      : [['BR-AUTH-01-01', '持卡人完成实名核验且卡片当前状态为正常', '卡片消费权限立即中止并生成挂失记录', '规则值按整数记录；时区 UTC+8', '实名持卡人挂失本人卡片后消费请求被拒绝', '非本人未通过核验时提交挂失被拦截且原状态不变']];
  } else if (ts.anchor === 'db-indexes') {
    base = [[`uk_${dbTableName}_card`, dbTableName, 'card_no, delete_token', '唯一索引']];
  } else {
    base = defaults[ts.anchor] || [];
  }
  const rows = base.map(r => r.slice());
  while (rows.length < (ts.minRows || 0)) {
    rows.push(ts.columns.map((c) => sampleCell(c, ctx, rows.length, typeKey)));
  }
  return rows.map(r => ts.columns.map((c, i) => r[i] ?? sampleCell(c, ctx, i, typeKey)));
}

function buildFrontmatter(typeKey, spec, placement, ctx, fmOverrides) {
  const fm = {};
  if (!spec.noCode || spec.codeUsesField) {
    fm.code = placement.code;
  }
  if (spec.statusLabel) fm.status = 'draft';
  if (spec.versionLabel) fm.version = 'v0.1';
  fm.template_version = ctx.meta.templateVersion;
  fm.author = '李聪';
  fm.title = placement.title;
  for (const k of Object.keys(spec.requiredFields || {})) {
    let val = REQUIRED_FIELD_VALUES[k] || '李聪';
    if (k === '分支') val = ctx.status.branchExample;
    fm[k] = val;
    if (spec.codeUsesField === k) fm.code = placement.code;
  }
  if (spec.requireWriteScope) {
    fm.write_scope = ['src/main/java/auth/**', 'src/test/java/auth/**'];
  }
  if (typeKey === 'TASK') {
    // 执行约束：写域边界、文档写域、允许命令、禁止动作、执行环境（由 exec preflight / exec command 强制）。
    fm.doc_scope = ['docs/tasks/**'];
    fm.allowed_commands = ['npm test', 'node --test', 'mvn -q test', 'gradle test'];
    fm.denied_actions = ['production-deploy', 'credential-access', 'force-push', 'protected-path', 'db-destructive'];
    fm.environment = 'local-dev-container';
    // 垂直切片依赖边：blocked_by 列出必须先完成实现的兄弟 TASK 编号；空数组表示可立即开工。
    fm.blocked_by = [];
  }
  if (typeKey === 'REVIEW') {
    fm.review_mode = 'independent';
    fm.review_decision = '待评审';
    fm.reviewer_kind = 'subagent';
    fm.review_round = 1;
  }
  if (typeKey === 'CR') {
    fm['结论'] = ctx.status.cr.initialConclusion;
    fm['提出方确认'] = ctx.status.cr.initialConfirm;
    fm['优先级'] = 'P1';
  }
  if (typeKey === 'CR' || typeKey === 'BUG') {
    fm.root_cause_stage = ctx.typesDoc.escapeAttribution.pendingValue;
    fm.escaped_upstream_doc = ctx.typesDoc.escapeAttribution.pendingValue;
    fm.should_gate_have_caught = ctx.typesDoc.escapeAttribution.pendingValue;
  }
  if (fmOverrides) Object.assign(fm, fmOverrides);
  return fm;
}

export function renderTemplateMarkdown(typeKey, contractsBundle, opts = {}) {
  const ctx = { ...contractsBundle };
  const spec = ctx.types[typeKey];
  const placement = { ...SAMPLE_PLACEMENT[typeKey], ...(opts.placementOverrides || {}) };
  const fm = buildFrontmatter(typeKey, spec, placement, ctx, opts.fmOverrides);

  const lines = [renderFrontmatterYaml(fm), ''];
  const h1 = typeKey === 'ADR' ? `# ${placement.code} ${placement.title}` : `# ${placement.title}`;
  lines.push(h1, '');

  const summary = computeExpectedSummary(spec, typeKey, fm, ctx.status.statusToZh);
  for (const item of summary) lines.push(`**${item.key}**：${item.value}`);
  if (summary.length) lines.push('');

  if (typeKey === 'TASK') {
    lines.push(ctx.meta.templateVersion === 'v2.0' ? '<!-- SDLC:DOC-NOTE:TASK 模板初始无引用声明时为空；运行 docpack build 自动生成切片快照 -->' : '');
  }

  const typeSpec = ctx.sectionSpecs?.types?.[typeKey];
  const summarySpec = typeSpec?.sections?.[spec.h2[0]];
  if (summarySpec && !['REVIEW', 'TC', 'BUG'].includes(typeKey)) {
    lines.push('**决策摘要**：结论=待评审；范围=按本文档第 2 节；状态=draft；最大风险/未决项=见开放问题表；建议=待独立评审。', '');
  }
  for (const sec of spec.h2) {
    lines.push(`## ${sec}`, '');
    const secSpec = typeSpec?.sections?.[sec];
    if (secSpec) {
      lines.push(`<!-- section-spec purpose="${secSpec.purpose.replace(/"/g, '&quot;')}" required="${secSpec.required_fields.join('、').replace(/"/g, '&quot;')}" good="${secSpec.good_example.replace(/"/g, '&quot;')}" bad="${secSpec.bad_example.replace(/"/g, '&quot;')}" -->`);
    }
    const secProseMap = { ...(SECTION_PROSE[typeKey] || {}), ...(opts.proseOverrides || {}) };
    if (typeKey === 'CR' && /结论|审批|状态|评审|确认|处置|4\./.test(sec)) {
      lines.push(renderMarkdownTable(['项', '内容'], [
        ['结论', String(fm['结论'] || ctx.status.cr.initialConclusion)],
        ['提出方确认', String(fm['提出方确认'] || ctx.status.cr.initialConfirm)],
        ['处置说明', '按当前处置结论记录影响面分析、迁移方案与提出方确认结论'],
      ], null), '');
      continue;
    }
    if (typeKey === 'DELIVERY' && /说明|概览|摘要|信息|1\./.test(sec) && !spec.tables.some(t => t.section === sec)) {
      // render after tables below if any
    }

    const secTables = spec.tables.filter(t => t.section === sec);
    const secTitle = sec.replace(/^\d+\.\s*/, '');
    // 模板默认输出「填写指引」（作者必须替换；v3.0.0 起 DOC-FILLER-ZERO 会识别该句式）。
    // 测试夹具/示例可传 fillGuidance=true 渲染为已填写的示例正文，保证干净基线仍为 0 findings。
    const guidanceProse = secSpec
      ? `本节填写「${secTitle}」的确定事实；必填：${secSpec.required_fields.slice(0, 5).join('、')}。`
      : `本节填写「${secTitle}」的确定事实与证据。`;
    const filledProse = secSpec
      ? `本节给出「${secTitle}」的确定事实与可核对证据：已按契约填写 ${secSpec.required_fields.slice(0, 5).join('、')}，编号、路径与引用均可追溯（示例数据）。`
      : `本节给出「${secTitle}」的确定事实与可核对证据，编号、路径与引用均可追溯（示例数据）。`;
    const inferred = opts.fillGuidance ? filledProse : guidanceProse;
    const prose = secProseMap[sec]
      || (sec.includes('变更记录') || sec.includes('修订记录') ? DEFAULT_PROSE.change
        : sec.includes('例外登记') ? DEFAULT_PROSE.exception
          : /开放问题/.test(sec) ? DEFAULT_PROSE.open
            : inferred);
    lines.push(prose, '');

    for (const ts of secTables) {
      let columns = [...ts.columns];
      if (ts.stateColumnsFromUiux || ts.kind === 'uiux-states') {
        for (const st of ctx.uiux.states) if (!columns.includes(st)) columns.push(st);
      }
      const defaultCols = [...ts.columns];
      let rows = opts.tableRowsOverrides && Object.prototype.hasOwnProperty.call(opts.tableRowsOverrides, ts.anchor)
        ? opts.tableRowsOverrides[ts.anchor].map(r => defaultCols.map((c, i) => r[i] ?? sampleCell(c, ctx, i, typeKey)))
        : customTableRows(typeKey, ts, ctx, opts);
      if (opts.extraRows && opts.extraRows[ts.anchor]) {
        for (const er of opts.extraRows[ts.anchor]) {
          rows.push(defaultCols.map((c, i) => er[i] ?? sampleCell(c, ctx, rows.length, typeKey)));
        }
      }
      if (ts.stateColumnsFromUiux || ts.kind === 'uiux-states') {
        rows = rows.map(r => columns.map((c, i) => r[i] ?? (ctx.uiux.states.includes(c) ? `展示“${c}”对应文案与可点击区域说明` : sampleCell(c, ctx, i, typeKey))));
      }
      void defaultCols;
      lines.push(renderMarkdownTable(columns, rows, ts.anchor), '');
    }

    if (typeKey === 'API' && sec === '1. 接口总览') {
      lines.push('契约文件绑定表：', '');
      lines.push(renderMarkdownTable(['文件', '说明'], [[opts.openapiFileName || 'auth-api-001-card.openapi.yaml', '与本文档同目录的 OpenAPI 3.1 契约文件']], null), '');
      lines.push('错误码登记表：', '');
      const errCols = ['错误码', '含义', 'HTTP 状态'];
      const errRows = ctx.api.errorCode.standardCodes
        .filter(c => [0, 100001, 100003, 100005].includes(c.code))
        .map(c => [String(c.code), c.meaning, String(c.httpStatus)]);
      lines.push(renderMarkdownTable(errCols, errRows, null), '');
    }

    if (typeKey === 'DB' && /表清单/.test(sec)) {
      const tn = opts.dbTableName || 'card_freeze_record';
      lines.push(`### ${tn} 表结构`, '', '```sql', `CREATE TABLE ${tn} (`, '  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT \'主键\',', '  card_no VARCHAR(32) NOT NULL COMMENT \'卡片编号\',', '  reason VARCHAR(128) NOT NULL DEFAULT \'\' COMMENT \'冻结原因\',', '  is_deleted TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT \'逻辑删除标志\',', '  delete_token BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT \'删除令牌\',', '  PRIMARY KEY (id),', `  UNIQUE KEY uk_${tn}_card (card_no, delete_token)`, `) COMMENT='${tn}记录表';`, '```', '');
    }
    if (typeKey === 'REVIEW') {
      // Provide clean §3 findings and §5 gate check tables ONLY when non-empty decision is later set via review-submit.
      // Template ships review_decision=待评审 so no fake gate-pass evidence is pre-filled.
    }
  }

  // Task template: place clean initial generated region (empty references generate '无' ctx when rebuilt by docpack).
  let text = lines.filter(l => l !== '' || true).join('\n').replace(/\n{3,}/g, '\n\n');
  if (typeKey === 'TASK') {
    // TASK template §3 必须包含标准生成区标记，未引用上游前可由 docpack build 刷新填充
    text = text.replace(/<!-- SDLC:DOC-NOTE:[^>]*-->\n?/, '');
    if (!text.includes('<!-- SDLC:GENERATED:BEGIN -->')) {
      const parts = text.split('## 4. 开发任务清单（A 编写）');
      text = parts[0] + '### 机器生成切片快照\n\n<!-- SDLC:GENERATED:BEGIN -->\nctx: 无\n<!-- SDLC:GENERATED:END -->\n\n## 4. 开发任务清单（A 编写）' + (parts[1] || '');
    }
  }
  void EXTRA_DERIVED_LABELS;
  return text.trim() + '\n';
}

export function renderTemplatesReadme(contractsBundle) {
  const { types, meta } = contractsBundle;
  const rows = Object.entries(types).map(([k, s]) => [
    k,
    s.template,
    meta.templateVersion,
    SAMPLE_PLACEMENT[k].relPath,
    Object.keys(s.requiredFields || {}).join('、') || '（无额外必填字段）',
  ]);
  return [
    '# SDLC 2.0 模板目录说明',
    '',
    `> 本目录 21 份 Markdown 模板与 openapi-skeleton.yaml 全部由 tools/codegen/generate.mjs 依据 contracts/ 自动生成，模板版本 ${meta.templateVersion}，包版本 ${meta.packVersion}。禁止手工修改生成片段；调整契约请改 contracts/ 后重新运行 Codegen。`,
    '',
    '## 使用规则',
    '',
    '1. 按目标文档类型复制对应模板到示例落位路径列所示的规范目录与文件名，替换示例编号、业务内容与 `code`，保持文件名与编号一致。',
    '2. 模板示例行已满足 sdlc-gate 静态检查；填写正文时不得保留模糊词（如“正常、正确、符合预期、无异常、运行良好、友好提示”作为 AC 预期结果），不得使用尖括号占位符。',
    '3. TASK 任务包在声明上游引用后必须执行 `sdlc-gate docpack build` 生成 §3 切片快照，再运行 `lint` 校验。',
    '4. REVIEW 评审报告必须通过 `sdlc-gate review-pack` → 隔离 Critic → `review-submit` 生成，不得手工伪造评审结论或报告哈希。',
    '5. CR 与 BUG 关闭前必须补齐逃逸归因三字段（root_cause_stage、escaped_upstream_doc、should_gate_have_caught）及门禁回流改进项。',
    '6. 前端接口对接使用同目录 `api-boundary-schema.template.ts`（openapi-typescript 生成类型 + zod 边界校验模板），禁止全局 snake_case/camelCase Map 转换。',
    '',
    '## 模板索引',
    '',
    renderMarkdownTable(['类型', '模板文件', '模板版本', '示例落位路径（含文件名规则）', '必填扩展字段'], rows, null),
    '',
  ].join('\n');
}
