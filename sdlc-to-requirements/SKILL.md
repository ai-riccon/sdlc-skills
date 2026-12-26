---
name: sdlc-to-requirements
description: 按契约编写/修订 PRD、MOD、FEAT，保证不越技术层、FR/AC 可测可追溯。写需求、拆模块或写验收标准时触发；不写接口与表结构。
version: "4.0.0"
---

# 需求三件套编写（PRD / MOD / FEAT）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：新建或修订 PRD、MOD、FEAT；补充 GBR/BR/FR/AC、业务规则与权限矩阵；把 sdlc-grilling 澄清结论落成正式需求。
- 不触发：写接口契约（用 sdlc-to-api）；写表结构/索引（用 sdlc-to-database）；拆开发任务（用 sdlc-to-tasks）。
- 触发者：任何人或 Agent 在需要时直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：业务诉求、访谈结论与上游需求文档（PRD → MOD → FEAT）。
- 交付物：PRD（需求总纲）、MOD（模块需求）、FEAT（特性卡）。
- 模板入口（`docs/00-governance/templates/` 下由 Codegen 生成，禁止手改）：
  - PRD：`docs/00-governance/templates/requirement-outline-template.md`（落位 `docs/requirements/`；文件名 `^prd-\d{3}-[a-z0-9-]+\.md$`；编号 `PRD-\d{3}`；必填：无额外必填字段）
  - MOD：`docs/00-governance/templates/module-requirement-template.md`（落位 `docs/requirements/`；文件名 `^[a-z0-9-]+-mod\.md$`；编号 `MOD-[A-Z][A-Z0-9]{1,15}`；必填：所属总纲）
  - FEAT：`docs/00-governance/templates/feature-card-template.md`（落位 `docs/requirements/`；文件名 `^[a-z0-9]+-feat-\d{2}-[a-z0-9-]+\.md$`；编号 `FEAT-[A-Z][A-Z0-9]{1,15}-\d{2}`；必填：所属模块）
- 契约与规范入口：`contracts/docs/types.json`、`contracts/docs/section-specs.json`、`contracts/conventions/id-patterns.json`、`contracts/api/contract.json`、`contracts/db/database.json`、`contracts/uiux/states.json`、`contracts/security/p0-overrides.json`、`contracts/security/secrets.json`、`contracts/grilling/questions.json`、`docs/standards/`（按领域）。

**需求硬约束**：
- 编号与文件名符合 `contracts/conventions/id-patterns.json` 且编号域一致（如 `prd-100-auth.md` ↔ `PRD-100`）。
- AC 可测：前提、操作、预期具体可观测；预期禁止模糊词（“正常”、“正确”、“符合预期”、“无异常”、“运行良好”、“友好提示”）；`对应 FR` 引用已定义 FR，每条 FR 至少 1 条 AC。
- H2 标题与顺序与模板一致；禁止占位符、全 `—` 假行与模板指引句残留；开放问题如实保留。
- 需求层禁止技术实现细节（SQL DDL/DML 语句、REST 接口路径/方法绑定、缓存 Key / Redis 键设计、物理字段类型/长度定义、超时毫秒/秒参数设定、代码类名后缀（Service/Controller/Mapper/Repository）、物理数据库表名（t_xxx 命名）、技术协议/中间件/性能指标实现选型词）；业务术语与权限矩阵全文一致并可核对。

## 3. 工作方式

1. 人类只负责触发本 skill、提供业务信息与确认决策；本 skill 直接使用 `node` / `pwsh` 执行脚本与门禁，自动化完成检查与修复循环。
2. 编写或修改前先核对上游文档、模板与契约；禁止编造编号、引用、测试结果或证据；不明确处向用户确认或记入开放问题。
3. 产出或修改后运行正确性门禁（按需选择命令，均记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <PRD/MOD/FEAT 路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G1
```

- 自动独立 Critic：对交付物或代码变更派生只读、全新上下文的 Critic 子会话，只审查正确性（内容、一致性、可测性、可追溯、安全、测试证据与代码缺陷）；按 findings 修复全部阻断问题并复检。Critic 不修改文件，由本 skill 自动触发并直接读取结论，无需用户额外操作。
- 质量优先：门禁或 Critic 报错必须定位修复；不得通过修改门禁、契约、模板生成物、删除失败测试或伪造证据使检查通过。

## 4. 交付与自检

- 交付内容：改动文件与摘要、执行过的命令及退出码、证据路径与证据等级（实测 / 静态核验 / 未验证）、遗留问题与下一步。
- 未实际执行的检查不得写为通过；不得宣称流程性签发或流程已完成；模板与契约的生成物不得手改。
- 全部阻断问题修复并复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
