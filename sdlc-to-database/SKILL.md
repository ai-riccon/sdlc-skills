---
name: sdlc-to-database
description: 按 MySQL 契约编写数据库设计（表名、字段精度、索引、逻辑删除 delete_token 方案与回滚）。当用户要求设计表结构、数据字典、DDL 或索引时触发。
version: "4.0.0"
---

# 数据库设计编写（DB）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：新建或修订 DB 数据库设计文档；设计表、字段类型精度、索引与唯一约束；给出迁移回滚与保留策略。
- 不触发：写 HTTP 接口契约（用 sdlc-to-api）；写业务 AC（用 sdlc-to-requirements）。
- 触发者：任何人或 Agent 在需要时直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：TD 数据模型与 FEAT 数据需求；`所属技术方案` 指向真实 TD。
- 交付物：DB 数据库设计文档（含表结构、字段、索引、回滚与保留策略）。
- 模板入口（`docs/00-governance/templates/` 下由 Codegen 生成，禁止手改）：
  - DB：`docs/00-governance/templates/db-design-template.md`（落位 `docs/design/`；文件名 `^[a-z0-9]+-db-\d{3}-[a-z0-9-]+\.md$`；编号 `DB-[A-Z][A-Z0-9]{1,15}-\d{3}`；必填：所属技术方案）
- 契约与规范入口：`contracts/docs/types.json`、`contracts/docs/section-specs.json`、`contracts/conventions/id-patterns.json`、`contracts/api/contract.json`、`contracts/db/database.json`、`contracts/uiux/states.json`、`contracts/security/p0-overrides.json`、`contracts/security/secrets.json`、`contracts/grilling/questions.json`、`docs/standards/`（按领域）。

**数据库硬约束**：
- 表名匹配 `^[a-z][a-z0-9_]{1,62}$`，禁止前缀 `t_`、`tb_`；字段命名 snake_case。
- 逻辑删除：`is_deleted TINYINT UNSIGNED NOT NULL DEFAULT 0` + `delete_token BIGINT UNSIGNED NOT NULL DEFAULT 0`（未删除恒 0，删除写入主键或全局唯一值）；业务唯一索引包含 `delete_token`。
- 金额默认 `BIGINT` 存最小货币单位整数并配三位大写币种字段，禁止 FLOAT/DOUBLE；确需 DECIMAL 须在 ADR 记录精度与舍入依据。
- 时间字段注明时区；字段类型/索引/保留期限/回滚步骤一致；不得写入真实凭据或个人敏感数据。

## 3. 工作方式

1. 人类只负责触发本 skill、提供业务信息与确认决策；本 skill 直接使用 `node` / `pwsh` 执行脚本与门禁，自动化完成检查与修复循环。
2. 编写或修改前先核对上游文档、模板与契约；禁止编造编号、引用、测试结果或证据；不明确处向用户确认或记入开放问题。
3. 产出或修改后运行正确性门禁（按需选择命令，均记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <DB 文档路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G2
```

- 自动独立 Critic：对交付物或代码变更派生只读、全新上下文的 Critic 子会话，只审查正确性（内容、一致性、可测性、可追溯、安全、测试证据与代码缺陷）；按 findings 修复全部阻断问题并复检。Critic 不修改文件，由本 skill 自动触发并直接读取结论，无需用户额外操作。
- 质量优先：门禁或 Critic 报错必须定位修复；不得通过修改门禁、契约、模板生成物、删除失败测试或伪造证据使检查通过。

## 4. 交付与自检

- 交付内容：改动文件与摘要、执行过的命令及退出码、证据路径与证据等级（实测 / 静态核验 / 未验证）、遗留问题与下一步。
- 未实际执行的检查不得写为通过；不得宣称流程性签发或流程已完成；模板与契约的生成物不得手改。
- 全部阻断问题修复并复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
