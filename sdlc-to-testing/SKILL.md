---
name: sdlc-to-testing
description: 编写测试计划（TP）与测试用例（TC），把用例精确绑定 FR/AC 与接口项，覆盖正向、边界、异常与权限场景。当用户要求写测试计划或用例时触发。
version: "4.0.0"
---

# 测试计划与用例设计（TP / TC）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：编写 TP / TC 测试设计文档；为 AC 设计正向、边界、异常与权限用例；制定准入准出与测试数据准备方案。
- 不触发：执行测试并产出报告（用 sdlc-test-execution）；降低需求 AC 标准以迁就实现。
- 触发者：任何人或 Agent 在需要时直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：FEAT（FR/AC）与 TD/API/DB 契约。
- 交付物：TP 测试计划与 TC 测试用例集。
- 模板入口（`docs/00-governance/templates/` 下由 Codegen 生成，禁止手改）：
  - TP：`docs/00-governance/templates/test-plan-template.md`（落位 `docs/testing/`；文件名 `^[a-z0-9]+-tp-\d{3}-[a-z0-9-]+\.md$`；编号 `TP-[A-Z][A-Z0-9]{1,15}-\d{3}`；必填：对应需求、被测版本）
  - TC：`docs/00-governance/templates/test-case-template.md`（落位 `docs/testing/`；文件名 `^[a-z0-9-]+test-cases\.md$|^[a-z0-9-]+tc-\d+.*\.md$|^[a-z0-9]+-tc-[a-z0-9-]+\.md$`；必填：特性、被测版本）
- 契约与规范入口：`contracts/docs/types.json`、`contracts/docs/section-specs.json`、`contracts/conventions/id-patterns.json`、`contracts/api/contract.json`、`contracts/db/database.json`、`contracts/uiux/states.json`、`contracts/security/p0-overrides.json`、`contracts/security/secrets.json`、`contracts/grilling/questions.json`、`docs/standards/`（按领域）。

**测试设计硬约束**：
- 编号符合契约（TP / TC）；TC 表「用例编号」「关联验收标准」由机器解析追溯，引用 AC 必须真实存在。
- 每条核心 AC 有用例覆盖，包含正常流、边界（阈值 ±1、空/超长）、无权限与并发冲突场景。
- 预期结果写具体状态、结果码或字段值，禁止模糊词（“正常”、“正确”、“符合预期”、“无异常”、“运行良好”、“友好提示”）；测试数据不得含真实个人信息或真实密钥样式。
- 未覆盖项如实说明原因与风险；测试环境、数据准备与证据路径可复现执行。

## 3. 工作方式

1. 人类负责触发本 skill、提供业务信息与确认决策；本 skill 直接用 `node` / `pwsh` 执行脚本、门禁与修复循环。
2. 编写或修改前核对上游、模板与契约；禁止编造编号、引用、测试结果或证据；不明确处向用户确认或记入开放问题。
3. 产出或修改后运行正确性门禁与独立 Critic 命令（按需选择，均记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TP/TC 路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G3
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <交付物路径> --json
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <交付物路径> --report <critic-report.json>
```

- 自动独立 Critic（单轮）：用 `review pack --file <交付物路径> --json` 取 target_hash/6 维度/内容，交只读、新上下文 Critic 子会话按 `contracts/review/review.json` 输出 `critic-report/v1` JSON（findings 含 severity/summary/evidence/suggestion），只报正确性问题，不逐字挑剔；再 `review submit --file <交付物路径> --report <critic-report.json>` 校验并记录 `.sdlc/reviews/<hash16>.json`。
- 阻断（blocker/major）必须修复，修复后重新 pack+submit 验证（可对原 findings 做 1 次针对性复检）；无阻断直接通过；每个交付物最多 1 轮独立 Critic（+至多 1 次复检），禁止无上限新开轮次；G5 `stage-check` 需 DELIVERY 的 `.sdlc/reviews` 通过记录，文档类交付物同样走该流程留证。
- 文档简洁聚焦：只写本层决策/契约/可验证内容，不复述上游全文与重复表格，不添加无消费者章节（保留模板必需章节与全部交付物要求）。
- trace 指引：维护 `docs/00-governance/traceability-matrix.md`（17 项结论为「是/不适用」并有依据、主表/证据行完整；可委派 sdlc-governance），按阶段解释：G1–G4 尚无 JUnit（或早期无 TC）时 `TRACE-COVERAGE-JUNIT` 覆盖项 exit 1 属预期，如实报告不阻断；G5 起 TC↔AC↔JUnit 映射必须清零。
- 质量优先：门禁或 Critic 报错必须修复；不得修改门禁、契约、模板生成物、删除失败测试或伪造证据。

## 4. 交付与自检

- 交付内容：改动与摘要、已执行命令及退出码、证据路径与证据等级（实测 / 静态核验 / 未验证）、遗留问题与下一步。
- 未实际执行的检查不得写为通过；不得宣称流程性签发或流程已完成；模板与契约生成物不得手改。
- 全部阻断问题修复并复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
