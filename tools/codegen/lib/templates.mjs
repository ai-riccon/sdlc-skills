// Contract-driven generator for the 22 v4.0 document templates (原 21 类交付物 + TASKLIST 活清单).
// Every heading, table anchor, column, required field, enum value and sample ID is derived from contracts/.
// Templates use result-correctness fields only, no angle-bracket placeholders, no old branch prefixes,
// and every shipped example row is designed to pass correctness lint without manual patching.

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
  TASKLIST: { relPath: 'docs/tasks/task-list.md', title: '任务开发与测试清单' },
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
  REVIEW: { relPath: 'docs/00-governance/reviews/review-20261223-001-prd-100.md', code: 'REVIEW-20261223-001', title: '账户需求总纲独立审查报告' },
};

const REQUIRED_FIELD_VALUES = {
  所属总纲: 'PRD-100',
  所属模块: 'MOD-AUTH',
  所属特性: 'FEAT-AUTH-01',
  关联技术方案: 'TD-AUTH-001',
  对应需求: 'FEAT-AUTH-01',
  关联接口项: 'IF-AUTH-01',
  所属技术方案: 'TD-AUTH-001',
  对应特性: 'FEAT-AUTH-01',
  任务包: 'TASK-AUTH-02-01',
  提交范围: 'src/main/java/auth/CardFreezeHandler.java',
  被测版本: 'v1.0.0',
  特性: 'FEAT-AUTH-01',
  适用域: '账户域',
  迭代编号: 'ITER-2026-01',
  版本号: 'v1.0.0',
  故障编号: 'INC-20261223-01',
  事件编号: 'SEC-20261223-01',
  目标文档: 'PRD-100',
  目标章节: '5. 全局业务规则',
  提出时间: '2026-12-23',
};

const CHANGE_TABLE = '| 版本 | 日期 | 修改人 | 变更说明 |\n| --- | --- | --- | --- |\n| v0.1 | 2026-12-23 | 李聪 | 初始起草 |';

const CHANGE_MAP_NOTE = [
  '<!-- table:change-map -->',
  '',
  '| 编号/对象 | 原归属版本 | 变更类型 | 原编号/对象 | 说明 |',
  '| --- | --- | --- | --- | --- |',
].join('\n');

const SECTION_PROSE = {
  PRD: {
    '1. 项目背景与目标': '企业福利卡账户需要统一的挂失冻结能力，目标是阻断异常卡片继续消费并保留完整审计记录。',
    '2. 范围': '本期覆盖持卡人主动挂失、客服代客冻结与解冻申请处理；跨行清算对账不在本期范围。',
    '3. 用户角色与业务场景': '持卡人在移动端发起挂失；客服人员在工单核验通过后协助冻结；审计人员按授权范围查询冻结记录。',
    '4. 业务术语表': '冻结：卡片暂时停止消费与转账能力的业务状态；解冻：经复核后恢复卡片正常业务受理资格的动作。',
    '5. 全局业务规则': '全局业务规则约束所有账户类模块的统一口径；规则变更须同步更新受影响的模块与特性文档并重新通过一致性检查。',
    '6. 模块清单': '需求总纲按业务职责划分模块边界，各模块主归属唯一且不得跨模块重复定义同一规则。',
    '7. 端到端主干流程': '持卡人提交挂失申请，客服核验身份与账户状态，系统完成状态变更并通知持卡人，全程留痕可追溯。',
    '8. 业务侧的总体要求': '涉及资金与卡状态的变更须先校验权限与账户当前状态，关键操作保留操作人、时间与原因记录。',
    '9. 验收与发布总体要求': '发布前核心业务流程须完成正向、边界与越权场景验证，开放问题须全部闭环或明确记录影响与处理结论。',
    '10. 依赖与假设': '依赖统一身份认证与既有卡账户主数据；假设上游客户资料在业务办理时段内可读且一致。',
    '11. 开放问题': '当前无未闭环开放问题；新增待决策事项须登记问题、影响、期限与状态。',
    变更记录: CHANGE_TABLE,
  },
  MOD: {
    '2. 需求来源与依据': '本模块需求来源于 PRD-100 第 5 节全局业务规则，适用边界与不在本期范围的说明见第 4 节。',
    '附录：业务侧验收核对要点': '验收核对聚焦需求可测、边界完整与术语一致：每条 FR 有 AC 对应，每条业务规则有正例与反例。',
    变更记录: CHANGE_TABLE,
  },
  FEAT: {
    '7. 依赖关系': '特性内部依赖模块公共认证上下文；跨特性依赖须声明方向与变更影响，不得形成环状依赖。',
    '8. 开放问题': '当前无未闭环开放问题；新增问题须登记影响、期限与状态。',
    变更记录: CHANGE_TABLE,
  },
  TD: {
    '附录：设计核对清单': '设计核对：接口项均在 §7 登记、每个数据表有唯一业务键与逻辑删除方案、开放问题如实列出。',
    变更记录: CHANGE_TABLE,
  },
  TASKLIST: {
    '1. 使用说明': '本文件是项目任务开发与测试状态的唯一活文档，随开发与测试进度更新，不替代已定稿设计或任务包。开发状态取值为 未开始、开发中、开发完成、阻塞、不适用；测试状态取值为 未测试、测试中、测试通过、测试失败、阻塞、不适用。状态更新必须基于真实交付物、测试用例结果与测试证据；追溯链固定为 TASK→AC→FR→FEAT→MOD，由第 5 节任务执行索引自下而上反查。任务清单与任务包放在同一目录：任务包平铺 docs/tasks 时使用 docs/tasks/task-list.md；任务包在 docs/tasks/业务域目录（可再按服务分层）时在该目录维护 task-list.md；存在多个任务目录或上千任务时，根 docs/tasks/task-list.md 使用 清单模式: 总览 + 第 3 节 task-list-index 列出全部明细分片（清单模式: 明细，同一 FEAT 的全部 AC 同分片）。开发人员以第 2 节作为调度入口，按执行顺序与并行组调度 Agent。',
    '2. 任务执行顺序与并行调度': '按任务依赖给出人类可读的执行顺序与并行调度表：先读本表，再按 执行顺序 从小到大调度；同号任务互不依赖，可并行调度多个 Agent；依赖任务列与 TASK frontmatter blocked_by 一致，无依赖写「无」；可并行任务列列出同号其他全部任务包，单独顺序写「无」；调度说明写清启动条件与并行建议。每个活动任务包恰好一行，执行顺序从 1 开始连续编号且依赖任务位于更小执行顺序；任务包列可写同目录任务包链接，任务清单须与任务包同目录。',
    '3. 进度总览': '按活动特性汇总需求与测试进度：FR 数与 AC 总数等于该特性当前有效数量，开发完成 AC 数只统计开发状态为开发完成的清单行，测试通过 AC 数只统计测试状态为测试通过的清单行；特性状态取值为 未开始、开发中、待测试、测试中、已完成、阻塞；最近更新填写 YYYY-MM-DD 日期。',
    '4. 需求开发与测试清单': '逐条列出全部活动特性的全部有效验收标准，不得遗漏或重复；开发任务列填写覆盖该 AC 的全部 TASK 编号，测试用例列填写关联的 TC 编号，开发状态与测试状态须与真实交付说明、测试用例结果及证据一致，已完成或通过的行必须填写非占位证据。',
    '5. 任务执行索引（自下而上）': '按任务包反查其覆盖的 AC、FR、特性与模块；覆盖 AC 与第 4 节开发任务列双向一致，对应 FR、对应特性、对应模块集合必须由覆盖 AC 推导得出；交付说明/提交与证据在已开发完成时填写真实路径或标识。',
    '6. 遗漏与差异': '记录当前清单与活动需求、任务包、交付说明或测试证据之间的遗漏与差异；无遗漏时写「无」，存在差异时逐项列出编号、原因、影响与处理结论。',
    变更记录: CHANGE_TABLE,
  },
  TASK: {
    '1. 任务说明': '本任务包交付卡片冻结能力的实现与自测，按第 2 节声明的上游引用、frontmatter 中的 `covers_ac`（本任务覆盖的 FEAT 验收标准）与 write_scope/doc_scope/allowed_commands/denied_actions/environment 执行；一个 TASK 是按功能端到端可独立实现、测试与验证的垂直切片：同一功能/同一 FEAT 的后端、前端、数据库迁移与测试放在同一 TASK（同一服务/部署单元 write_scope 同时声明前后端路径），不得按技术层或前端/后端拆成多个 TASK；仅跨独立部署单元/微服务才按服务拆每服务一个 TASK 并用 blocked_by 与集成验证任务衔接；单 TASK 超 64KB 或过大先收窄需读章节，仍超限按同一 FEAT 内聚 AC 子集拆且每片仍端到端、AC 不重叠；平台基座可单独前置；超出范围须记录偏差并更新任务包引用。',
    '2. 引用区（上游引用与章节声明）': '引用区声明上游文档与需读章节，用于追溯校验与缺信息时追读；`slice_focus: focused` 时 §3 由 docpack 按任务范围（frontmatter `covers_ac` 与任务正文）做语义投影，仅保留实现必需的 AC/FR/规则/契约/约束并去重去噪，不是逐字复制上游全文；§2 需读章节是投影的硬上界（支持具体小数子章节，如 `2.3、4.2`），未声明章节不会进入投影，应填任务最少必要章节（禁止用全文/宽范围声明规避收窄）；提交实现前须确认上游切片已由 docpack build 刷新且校验值一致。',
    '3. 生成区（工具写入，禁止手改）': '生成区由 `docpack build` 写入上游上下文投影与校验值，禁止手工修改；`slice_focus: focused` 为任务范围驱动的紧凑语义投影（头部来源清单，覆盖任务相关 AC/FR/规则/接口/表/页面/约束，并受 §2 需读章节硬上界约束），软预算 64KB，超限须收窄需读章节（可精确到 §N.M 子节）或拆分任务；上游变更后重新执行 docpack refresh。',
    '4. 开发任务清单': '1. 核对 frontmatter `covers_ac`（来自 FEAT AC，与 task-list 映射一致）与任务范围，阅读 §3 紧凑上下文并核对验收标准；缺信息按 §2 引用追读或 docpack refresh，不得臆测。\n2. 编码前按 `docs/00-governance/plans/README.md` 创建/确认 `.sdlc/plans/` 下按任务编号命名的计划文件（task-plan/v1，模板 `docs/00-governance/plans/task-plan-template.json`：文件清单、步骤、风险与回滚、验证命令及期望结果；`verification[].evidence` 声明本任务独立 JUnit 文件，如 `.sdlc/evidence/TASK-AUTH-02-01-junit.xml`，运行 JUnit 前创建 `.sdlc/evidence` 目录），经人类确认并写 `.sdlc/active-task.json`；编码/交付完成或失败后清理。\n3. 核对每步涉及的全部文件与共享集成点（路由、布局、导航、状态/请求模块、构建与证据输出配置等）均在 write_scope 内；确需后续 TASK 承接时写明承接 TASK 编号/衔接点，承接 TASK §4 步骤/§7 风险必须落项，禁止口头遗留或仅交付时登记。\n4. 测试/证据输出路径须与构建配置一致：在 write_scope 允许路径内实现冻结校验与状态迁移并产出任务独立 JUnit；计划外文件登记 DELIVERY §3 偏差。\n5. 补充正向、越权与重复提交自测用例并保留执行证据。',
    '5. 实现约束': 'write_scope 声明本任务允许写入的路径 glob，并与实现约束表逐项一致；一个任务通常对应同一功能/同一 FEAT 的端到端写入边界，同一服务/部署单元内可同时包含后端与前端目录，禁止按技术层或前端/后端拆成多个 TASK，仅跨独立服务/部署单元时按服务拆分；同仓库多模块且同交付边界时在本节写明边界；不得越界修改其他服务、生成区（§3）、门禁脚本或契约；受保护路径（契约/模板/脚本/证据与审查记录）及修复模式既有测试由执行期 guard 保护，不得绕过。',
    '6. 自测要求': '覆盖合法持卡人冻结、无权限冻结、重复冻结三种场景；每条断言给出具体状态值或结果码，禁止仅断言不抛错。\n- 模块依赖规则自动化测试（ArchUnit / Spring Modulith 等）须实际执行并在本节记录执行命令、退出码与报告路径，未执行不得写通过。',
    '7. 依赖与风险': '依赖上游规则切片校验值保持一致；上游切片更新后必须先执行 docpack refresh 再继续开发。跨 TASK 承接的共享集成点、构建/证据输出配置或接口接线须登记承接 TASK 编号与衔接点，并在承接 TASK §4/§7 落项与验收；未落项不得开工或交付。',
    '8. 完成判据（只读）': '写域内编译与自测通过、全部 AC 有用例映射、`TASK-CONTEXT-INCOMPLETE` 清零、sdlc-gate 门禁零 error，由正确性门禁与独立 Critic 判定是否达标（本节不手写通过结论）。',
    '9. 开放问题': '当前无未闭环开放问题；新增问题须登记影响、期限与状态。',
    变更记录: CHANGE_TABLE,
  },
  DELIVERY: {
    '1. 改动摘要': '总结改动模块、关键文件与对应任务包条目。',
    '2. 逐章自检结果': '逐条列出核对项（含适用编码/安全规范强制条款）、执行命令、退出码与结论（未执行写未验证）。',
    '3. 偏差与处理': '无偏差写「无」；存在偏差时逐项记录偏差项、原因、影响与处理验证证据，并登记相对 .sdlc/plans 计划文件清单的计划外文件。构建/证据输出配置属其他 TASK 写域时，登记基于真实 Surefire/JUnit 报告聚合任务独立证据的偏差与聚合口径，不得虚构用例或结果。',
    '4. 遗留清单': '列出未完成的验证、遗留缺陷或后续任务及其影响。',
    '5. 验证记录': '列出测试/构建/门禁命令、退出码、证据路径与证据等级（实测/静态核验/未验证）；绑定真实 JUnit XML、代码证据哈希与独立 Critic 审查记录（见 REVIEW.md 与 review pack/submit 记录）；每 TASK 使用独立 JUnit 文件（如 `.sdlc/evidence/TASK-AUTH-02-01-junit.xml`，运行前创建 `.sdlc/evidence` 目录）且须在计划 `verification[].evidence` 声明。',
    '6. Agent 参与情况': '说明 Agent 参与范围、人工/自动生成内容与已执行的复核方式。',
    变更记录: CHANGE_TABLE,
  },
  TC: {
    变更记录: CHANGE_TABLE,
  },
  TR: {
    变更记录: CHANGE_TABLE,
  },
  BUG: {
    '3. 缺陷分析': '按根因阶段（需求/设计/契约/任务包/实现/测试/运维）、逃逸的上游文档或任务、本应拦截的检查项与改进动作记录分析；未确认时标记「待分析」，不得臆测。',
    变更记录: CHANGE_TABLE,
  },
  CR: {
    '1. 问题': '说明目标文档/章节中存在的具体问题、触发场景与可核对依据。',
    '2. 影响': '必须评估全部关联文档：先运行 `sdlc-gate change impact --file 本CR路径` 自动得到目标/实际变更文档、全部被引用关联文档与缺失/无效行，再在 change-impact 表逐项登记关系、处置与依据；CR-IMPACT-SYNC 同时按 Git 基线实际 diff 校验（核对无需修改/不适用 与实际改写冲突即报错）。',
    '3. 建议': '简述替代/新增方案与取舍；替代版本的新文件名、原文档归档、frontmatter（version/原文档版本/变更来源/替代文档）与 change-map 由 LINEAGE-ARCHIVE-TRACE / BASELINE-IMMUTABLE 自动校验，无需在 CR 重复抄写。',
    '4. 处置': '处置结论：已实施或无变更（依据：门禁退出码、`.sdlc/reviews/` 审查记录、归档/替代链路自动校验）。遗留项无则写「无」。',
    变更记录: CHANGE_TABLE,
  },
  INCIDENT: {
    '5. 改进项': '逐项列出改进项、承接对象类型与编号（CR/FEAT/BUG/规范条款/TC/评测用例）及验证状态；未验证项如实标注，不得写通过。',
    '6. 需沉淀的知识': '写明需沉淀知识及其落地去向：规范条款/项目记忆（CLAUDE.md）/规则/评测用例，并给出验证状态或证据路径。',
    变更记录: CHANGE_TABLE,
  },
  RELEASE: {
    '6. 回滚方案': '写明回滚触发条件、可执行回滚命令、回滚步骤与数据恢复、最近演练日期/环境/证据路径及回滚后验证点；未演练须如实标注。',
    变更记录: CHANGE_TABLE,
  },
  REVIEW: {
    '1. 审查结论': '给出仅基于证据的审查结论（通过/需修改/阻塞）与阻断级问题数量。',
    '2. 检查证据': '逐项列出执行的命令、退出码、检查范围与关键证据路径。',
    '3. 发现与处置': '按严重级别列出问题、定位（文件:行或章节）、修复建议与复检结果。',
    '4. 未覆盖项与残余风险': '列出未覆盖范围、原因、影响与建议的后续动作。',
    '5. 门禁核对': '列出 lint、docpack、trace、stage-check 的命令、退出码与结论。',
    '6. 待确认项': '列出需要补充信息或决策的问题及影响；无则写「无」。',
    变更记录: CHANGE_TABLE,
  },
  TP: {
    '9. 测试工具与自动化策略': '说明自动化框架、测试数据工具与证据输出路径，确保命令可复现执行。',
    变更记录: CHANGE_TABLE,
  },
};

const DEFAULT_PROSE = {
  change: CHANGE_TABLE,
  open: '当前无未闭环开放问题；新增问题须明确影响、期限与状态。',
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
      ['MOD-AUTH', '账户认证模块', '负责账户身份核验、登录凭证颁发与账户状态查询', 'P0'],
    ],
    'role-matrix': [
      ['安全管理员', '密码策略配置', '全部机构', '可配置密码长度上下限与历史密码校验次数'],
      ['普通用户', '修改本人密码', '本人账户', '须先通过原密码哈希校验'],
      ['系统管理员', '查询账户状态', '本机构管辖账户', '只读查询，不可修改安全策略参数'],
    ],
    'fr-list': [
      ['FR-AUTH-01-01', '系统应支持持卡人挂失后冻结其名下卡片消费权限', 'P0'],
    ],
    acceptance: [
      ['AC-AUTH-01-01', 'FR-AUTH-01-01', '持卡人已登录且名下存在状态为正常的卡片', '提交该卡片挂失冻结申请并完成身份核验', `返回业务结果码 0，卡片状态字段值变为 FROZEN，再次消费请求被拒绝并返回错误码 ${codeForbidden}`, '正向'],
    ],
    dependency: [],
    'open-questions': [],
    'trace-map': [
      ['FEAT-AUTH-01', 'BR-AUTH-01-01', '账户认证模块冻结服务', 'AC-AUTH-01-01'],
    ],
    'if-registry': [
      ['IF-AUTH-01', '卡片挂失冻结接口项', '账户认证模块', '移动端网关'],
    ],
    'api-overview': [
      ['API-AUTH-001-01', 'IF-AUTH-01', 'POST', '/v1/cards/freeze', 'freezeCard', '持卡人挂失后冻结卡片消费权限', '设计中'],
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
    'task-order': [
      ['1', '[TASK-AUTH-02-01](auth-task-02-01-freeze.md)', '无', '无', '无前置依赖；可直接调度单个 Agent 完成任务包实现、自测与门禁验证'],
    ],
    'task-progress': [
      ['MOD-AUTH', 'FEAT-AUTH-01', '1', '1', '0', '0', '未开始', '2026-12-23'],
    ],
    'task-checklist': [
      ['MOD-AUTH', 'FEAT-AUTH-01', 'FR-AUTH-01-01', 'AC-AUTH-01-01', 'TASK-AUTH-02-01', '未开始', 'TC-AUTH-01-001', '未测试', '—'],
    ],
    'task-index': [
      ['TASK-AUTH-02-01', 'docs/tasks/auth-delivery.md', 'AC-AUTH-01-01', 'FR-AUTH-01-01', 'FEAT-AUTH-01', 'MOD-AUTH', '—'],
    ],
    'task-refs': [
      ['MOD-AUTH', '上游模块需求文档', 'docs/requirements/auth/auth-mod.md', 'v1.0', '§7', '—'],
    ],
    'write-scope': [
      ['src/main/java/auth/**', '账户冻结与解冻领域逻辑实现代码'],
      ['src/test/java/auth/**', '账户冻结单元测试与集成测试代码'],
    ],
    'test-cases': [
      ['TC-AUTH-01-001', '卡片挂失冻结后消费被拒绝', '正向', 'P0', 'AC-AUTH-01-01', '未执行', 'com.riccon.auth.CardFreezeServiceTest#freezeRejectsConsumption', '—'],
    ],
    'bug-list': [],
    'change-impact': [
      ['PRD-100', '本CR修订', '已同步', '替代版本保留原编号段、原文档归档、frontmatter 变更来源: CR-20261223-001 与 change-map；lint/trace 退出码 0'],
      ['MOD-AUTH', '下游', '核对无需修改', '核验 MOD-AUTH 所属总纲 PRD-100 与规则编号未变更、引用一致；lint/trace 退出码 0'],
    ],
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
  fm.template_version = ctx.meta.templateVersion;
  fm.version = 'v1.0';
  fm.title = placement.title;
  if (typeKey === 'TASKLIST') fm['清单模式'] = '明细';
  for (const k of Object.keys(spec.requiredFields || {})) {
    if (!(k in REQUIRED_FIELD_VALUES)) throw new Error(`模板必填字段缺少示例值：${typeKey}.${k}`);
    fm[k] = REQUIRED_FIELD_VALUES[k];
    if (spec.codeUsesField === k) fm.code = placement.code;
  }
  if (spec.requireWriteScope) {
    fm.write_scope = ['src/main/java/auth/**', 'src/test/java/auth/**'];
  }
  if (typeKey === 'TASK') {
    fm.doc_scope = ['docs/tasks/**'];
    fm.allowed_commands = ['npm test', 'node --test', 'mvn -q test', 'gradle test'];
    fm.denied_actions = ['production-deploy', 'credential-access', 'force-push', 'protected-path', 'db-destructive'];
    fm.environment = 'local-dev-container';
    fm.blocked_by = [];
    fm.covers_ac = ['AC-AUTH-01-01'];
    fm.slice_focus = 'focused';
  }
  if (typeKey === 'CR') {
    fm['优先级'] = 'P1';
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

  const typeSpec = ctx.sectionSpecs?.types?.[typeKey];
  for (const sec of spec.h2) {
    lines.push(`## ${sec}`, '');
    const secSpec = typeSpec?.sections?.[sec];
    if (secSpec) {
      lines.push(`<!-- section-spec purpose="${secSpec.purpose.replace(/"/g, '&quot;')}" required="${secSpec.required_fields.join('、').replace(/"/g, '&quot;')}" good="${secSpec.good_example.replace(/"/g, '&quot;')}" bad="${secSpec.bad_example.replace(/"/g, '&quot;')}" -->`);
    }
    const secProseMap = { ...(SECTION_PROSE[typeKey] || {}), ...(opts.proseOverrides || {}) };
    const secTables = spec.tables.filter(t => t.section === sec);
    const secTitle = sec.replace(/^\d+\.\s*/, '');
    // 模板默认输出「填写指引」（作者必须替换；DOC-FILLER-ZERO 会识别该句式）。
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
        : /开放问题/.test(sec) ? DEFAULT_PROSE.open
          : inferred);
    lines.push(prose, '');
    if (/变更记录|修订记录/.test(sec) && typeKey !== 'CR') {
      lines.push(CHANGE_MAP_NOTE, '');
    }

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
  }

  let text = lines.join('\n').replace(/\n{3,}/g, '\n\n');
  if (typeKey === 'TASK') {
    if (!text.includes('<!-- SDLC:GENERATED:BEGIN -->')) {
      const parts = text.split('## 4. 开发任务清单');
      text = parts[0] + '### 机器生成切片快照\n\n<!-- SDLC:GENERATED:BEGIN -->\nctx: 无\n<!-- SDLC:GENERATED:END -->\n\n## 4. 开发任务清单' + (parts[1] || '');
    }
  }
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
    `# SDLC ${meta.templateVersion} 文档模板索引`,
    '',
    `> 本目录 22 份 Markdown 模板与模板索引由 tools/codegen/generate.mjs 依据 contracts/ 自动生成，模板版本 ${meta.templateVersion}，包版本 ${meta.packVersion}；原 21 类交付物不删减，新增 TASKLIST 活清单模板。禁止手工修改生成物；调整契约请改 contracts/ 后重新运行 Codegen。`,
    '',
    '## 使用规则',
    '',
    '1. 按示例落位路径列所示的规范目录与文件名复制模板，替换示例编号、业务内容与 `code`，保持文件名与编号一致；受管文档子文件夹划分（域/服务/模块分层、任务清单与任务包同目录、追溯矩阵根单例、归档镜像原相对路径、单域小型兼容）以项目内 `docs/README.md` 为准。',
    '2. 保持 H2 章节标题与顺序与模板一致；frontmatter 保留 `code`（适用类型）、`version`、`title`、`template_version` 与领域关联字段，不添加流程性字段。',
    '3. 示例表格行已满足正确性静态检查；填写正文时不得保留模糊词（如“正常、正确、符合预期、无异常、运行良好、友好提示”作为 AC 预期结果）或尖括号占位符。',
    '4. TASK 任务包在声明上游引用后必须执行 `sdlc-gate docpack build` 生成 §3 上下文并运行 `lint` 校验；新模板 frontmatter 填 `covers_ac`（FEAT AC 编号数组，与 task-list 映射一致）并默认 `slice_focus: focused`，docpack 按任务范围做紧凑语义投影：仅保留任务相关 AC/FR/规则/接口/表/页面/约束并去重去噪，同时以 §2 需读章节为硬上界（支持 `§4.2` 等小数子章节，未声明章节不进入投影）；头部输出来源清单，输出 generatedBytes/contextCoverage/contextBytesBySource；生成区软预算 64KB，超限须收窄需读章节或拆分任务，不得删必需上下文；`TASK-CONTEXT-INCOMPLETE` 与 `TASK-SLICE-SET-MATCH` 须清零；存量 TASK 无 `slice_focus` 字段时保持原全量切片兼容，旧 `slice_focus: focused` 任务须 `docpack refresh` 重建紧凑上下文。',
    '5. 文档与代码的正确性由 `lint`、`docpack`、`trace`、`stage-check` 与独立 Critic 审查校验；模板只定义交付物结构、领域字段与示例数据。',
    '6. 变更记录章节的 `<!-- table:change-map -->` 表：初始版本保留空表；仅替代/修订版本（frontmatter 含 `替代文档`）填写，变更类型取 沿用/新增/修改/废止，每行填写 编号/对象、原归属版本、原编号/对象、说明。已定稿并提交的受管文档不得原地改写：无冲突新增只建新文档/新编号且原文档不变；冲突或已实现变更须新建新文件名（保留编号段使 code 与文件名编号一致，不覆盖原路径），将原文档原样归档到 docs/.archive/ 下 YYYYMMDD 日期目录的原相对路径，并在新文档 frontmatter 标注 `version`、`原文档版本`、`变更来源`、`替代文档`，在 change-map 表逐项标注新旧结构化定义（由 LINEAGE-ARCHIVE-TRACE 校验）。',
    '7. TASKLIST 活文档须与任务包同目录（任务包平铺 docs/tasks 时用 docs/tasks/task-list.md；任务包在 docs/tasks/业务域目录（可再按服务分层）时用同目录 task-list.md）；内容包括任务执行顺序与并行调度（同执行顺序可并行、依赖取自 blocked_by）、进度总览、全部有效 AC 开发/测试状态与任务执行索引，开发与测试完成后及时更新；`TASKLIST-CONSISTENCY` 校验一致性，G3/G5/G6 要求存在且一致；多任务目录/上千任务按项目 `docs/README.md`「大规模项目分片与归档策略」使用根 `清单模式: 总览` + `task-list-index` 并列明细分片（同一 FEAT 全部 AC 同分片）。',
    '8. CR 的 §2 影响 使用 `change impact --file CR路径` 自动计算本 CR 实际变更文档与全部被引用关联文档，并在 `change-impact` 表逐项登记 关系（本CR修订/下游/同级/新增）与处置（已同步/新增/活文档更新/核对无需修改/不适用）及依据验证证据；`CR-IMPACT-SYNC` 校验全部关联文档覆盖、处置与 Git 基线实际 diff 自洽（核对无需修改/不适用 与实际改写冲突即报错；旧 CR 不因后续替代版本继承 `变更来源` 被追溯重算），`BASELINE-IMMUTABLE` 校验原地改写与归档原文一致。',
    '',
    '## 模板索引',
    '',
    renderMarkdownTable(['类型', '模板文件', '模板版本', '示例落位路径（含文件名规则）', '必填扩展字段'], rows, null),
    '',
  ].join('\n');
}
