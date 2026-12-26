---
name: sdlc-to-release
description: 编写发布计划（RELEASE）与迭代计划（ITER），核对上游 TR 结论、回滚预案与上线检查。当用户要求制定发布计划、迭代计划或上线检查说明时触发。
version: "4.0.0"
---

# 发布计划与上线检查（RELEASE / ITER）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：编写 RELEASE 发布计划；上线前核对测试报告结论、范围与回滚预案；编写 ITER 迭代计划。
- 不触发：编写测试报告（用 sdlc-test-execution）；编写运维手册（用 sdlc-to-operations）。
- 触发者：任何人或 Agent 在需要时直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：TR 测试报告、特性/任务包/模块信息与迭代范围。
- 交付物：RELEASE 发布计划与 ITER 迭代计划。
- 模板入口（`docs/00-governance/templates/` 下由 Codegen 生成，禁止手改）：
  - RELEASE：`docs/00-governance/templates/release-plan-template.md`（落位 `docs/project/`；文件名 `^[a-z0-9.-]+-release-plan\.md$`；编号 `v\d+\.\d+(\.\d+)?`；必填：版本号）
  - ITER：`docs/00-governance/templates/iteration-plan-template.md`（落位 `docs/project/`；文件名 `^[a-z0-9.-]+-iteration-plan\.md$`；编号 `ITER-[A-Za-z0-9-]+`；必填：迭代编号）
- 契约与规范入口：`contracts/docs/types.json`、`contracts/docs/section-specs.json`、`contracts/conventions/id-patterns.json`、`contracts/api/contract.json`、`contracts/db/database.json`、`contracts/uiux/states.json`、`contracts/security/p0-overrides.json`、`contracts/security/secrets.json`、`contracts/grilling/questions.json`、`docs/standards/`（按领域）。

**发布硬约束**：
- RELEASE 版本号符合 `v\d+\.\d+(\.\d+)?`；发布范围表列出特性、模块、测试报告与任务包，TR 结论须为通过且范围无未验证项。
- 发布步骤、灰度或特性开关、配置与数据库变更、回滚触发条件与步骤、发布前后验证点必须具体可执行。
- 发布前检查列出真实门禁命令与退出码；不可逆 DDL 写明前向修复策略。
- ITER 记录目标、范围与优先级、工作量、排期、风险、完成标准与收尾事实。

## 3. 工作方式

1. 人类只负责触发本 skill、提供业务信息与确认决策；本 skill 直接使用 `node` / `pwsh` 执行脚本与门禁，自动化完成检查与修复循环。
2. 编写或修改前先核对上游文档、模板与契约；禁止编造编号、引用、测试结果或证据；不明确处向用户确认或记入开放问题。
3. 产出或修改后运行正确性门禁（按需选择命令，均记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <RELEASE/ITER 路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G7
```

- 自动独立 Critic：对交付物或代码变更派生只读、全新上下文的 Critic 子会话，只审查正确性（内容、一致性、可测性、可追溯、安全、测试证据与代码缺陷）；按 findings 修复全部阻断问题并复检。Critic 不修改文件，由本 skill 自动触发并直接读取结论，无需用户额外操作。
- 质量优先：门禁或 Critic 报错必须定位修复；不得通过修改门禁、契约、模板生成物、删除失败测试或伪造证据使检查通过。

## 4. 交付与自检

- 交付内容：改动文件与摘要、执行过的命令及退出码、证据路径与证据等级（实测 / 静态核验 / 未验证）、遗留问题与下一步。
- 未实际执行的检查不得写为通过；不得宣称流程性签发或流程已完成；模板与契约的生成物不得手改。
- 全部阻断问题修复并复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
