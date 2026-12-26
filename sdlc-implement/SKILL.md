---
name: sdlc-implement
description: 按就绪 TASK 执行代码实现、遵循 write_scope 约束、运行测试并绑定 JUnit 证据，编写交付说明（DELIVERY）。当用户要求按任务开发、实现功能或交付变更时触发。
version: "4.0.0"
---

# 按任务包编码实现（sdlc-implement）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：按 TASK 编码实现功能；编码后核对改动范围、运行测试与记录证据；编写 DELIVERY 交付说明。
- 不触发：擅改 PRD/FEAT 业务口径（走 sdlc-change-request）；手改任务生成区或绕过门禁。
- 触发者：任何人或 Agent 在需要时直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：TASK（docpack 校验通过）与上游 FEAT/TD/API/DB 切片、现有代码库。
- 交付物：生产代码、自动化测试、JUnit 证据与 DELIVERY 交付说明。
- 模板入口（`docs/00-governance/templates/` 下由 Codegen 生成，禁止手改）：
  - DELIVERY：`docs/00-governance/templates/delivery-note-template.md`（落位 `docs/tasks/`；文件名 `^[a-z0-9-]*delivery[a-z0-9-]*\.md$|^[a-z0-9-]*交付说明[a-z0-9-]*\.md$`；必填：任务包、提交范围）
- 契约与规范入口：`contracts/docs/types.json`、`contracts/docs/section-specs.json`、`contracts/conventions/id-patterns.json`、`contracts/api/contract.json`、`contracts/db/database.json`、`contracts/uiux/states.json`、`contracts/security/p0-overrides.json`、`contracts/security/secrets.json`、`contracts/grilling/questions.json`、`docs/standards/`（按领域）。

**实现硬约束**：
- 必须由请求指定 TASK 编号或路径；未指定时只读列出候选并请用户指定，禁止自动选默认开工。
- 实现前运行 `docpack verify --task <TASK编号>`；只在 `write_scope` 允许路径改动，超出范围先更新任务包或提交变更申请。
- TDD 内联执行 sdlc-test-driven-development：先失败测试后最小实现，测试绑定 AC，真实 JUnit XML 归档到 `.sdlc/evidence/`。
- DELIVERY 按模板记录改动摘要、逐章自检结果（真实命令与退出码）、偏差与处理、遗留清单、验证记录与 Agent 参与情况；不得改写门禁或模板。

## 3. 工作方式

1. 人类只负责触发本 skill、提供业务信息与确认决策；本 skill 直接使用 `node` / `pwsh` 执行脚本与门禁，自动化完成检查与修复循环。
2. 编写或修改前先核对上游文档、模板与契约；禁止编造编号、引用、测试结果或证据；不明确处向用户确认或记入开放问题。
3. 产出或修改后运行正确性门禁（按需选择命令，均记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <DELIVERY 路径> --junit .sdlc/evidence/junit.xml
node docs/00-governance/scripts/sdlc-gate.cjs trace --junit .sdlc/evidence/junit.xml
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G5 --task <TASK编号>
```

- 自动独立 Critic：对交付物或代码变更派生只读、全新上下文的 Critic 子会话，只审查正确性（内容、一致性、可测性、可追溯、安全、测试证据与代码缺陷）；按 findings 修复全部阻断问题并复检。Critic 不修改文件，由本 skill 自动触发并直接读取结论，无需用户额外操作。
- 质量优先：门禁或 Critic 报错必须定位修复；不得通过修改门禁、契约、模板生成物、删除失败测试或伪造证据使检查通过。

## 4. 交付与自检

- 交付内容：改动文件与摘要、执行过的命令及退出码、证据路径与证据等级（实测 / 静态核验 / 未验证）、遗留问题与下一步。
- 未实际执行的检查不得写为通过；不得宣称流程性签发或流程已完成；模板与契约的生成物不得手改。
- 全部阻断问题修复并复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
