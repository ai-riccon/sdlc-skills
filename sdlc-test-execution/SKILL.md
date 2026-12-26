---
name: sdlc-test-execution
description: 按 TC 执行测试并产出 TR 与 BUG，用真实 JUnit XML 绑定 AC，记录缺陷根因分析与回归结果。当用户要求执行测试、出测试报告或登记缺陷时触发。
version: "4.0.0"
---

# 测试执行与缺陷登记（TR / BUG）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：按 TC 执行测试并编写 TR / 登记 BUG；用 JUnit XML 核验 AC 覆盖与准出建议；记录缺陷根因分析与回归验证。
- 不触发：未运行测试或无 JUnit 就写通过；在未授权或生产环境执行写操作测试。
- 触发者：任何人或 Agent 在需要时直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：TP、TC、JUnit XML 报告与被测实现。
- 交付物：TR 测试报告与 BUG 缺陷登记。
- 模板入口（`docs/00-governance/templates/` 下由 Codegen 生成，禁止手改）：
  - TR：`docs/00-governance/templates/test-report-template.md`（落位 `docs/testing/`；文件名 `^[a-z0-9]+-tr-.+\.md$`；编号 `TR-[A-Z][A-Z0-9]{1,15}-v\d+\.\d+(\.\d+)?`；必填：被测版本）
  - BUG：`docs/00-governance/templates/bug-registry-template.md`（落位 `docs/testing/`；文件名 `^[a-z0-9-]+bugs\.md$|^[a-z0-9-]+bug-[a-z0-9-]+\.md$`；必填：适用域）
- 契约与规范入口：`contracts/docs/types.json`、`contracts/docs/section-specs.json`、`contracts/conventions/id-patterns.json`、`contracts/api/contract.json`、`contracts/db/database.json`、`contracts/uiux/states.json`、`contracts/security/p0-overrides.json`、`contracts/security/secrets.json`、`contracts/grilling/questions.json`、`docs/standards/`（按领域）。

**测试执行硬约束**：
- 只记录真实执行结果；无真实 JUnit XML 与退出码不得写通过；缺陷与遗留风险如实保留。
- `trace --junit <XML>` 核验 AC 绑定、passed 且无 failure/error；失败用例关联缺陷或明确环境/数据原因。
- TR 记录被测版本、执行范围、环境、统计、缺陷与覆盖情况；准出建议与证据一致。
- BUG 记录缺陷编号、严重级别、关联需求或用例、复现步骤、根因阶段分析、修复与回归验证；根因未确认时标记「待分析」。

## 3. 工作方式

1. 人类负责触发本 skill、提供业务信息与确认决策；本 skill 直接用 `node` / `pwsh` 执行脚本、门禁与修复循环。
2. 编写或修改前核对上游、模板与契约；禁止编造编号、引用、测试结果或证据；不明确处向用户确认或记入开放问题。
3. 产出或修改后运行正确性门禁与独立 Critic 命令（按需选择，均记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TR 或 BUG 路径> --junit .sdlc/evidence/junit.xml
node docs/00-governance/scripts/sdlc-gate.cjs trace --junit .sdlc/evidence/junit.xml
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G6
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
