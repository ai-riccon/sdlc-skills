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
- 触发者：任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：FEAT（FR/AC）与 TD/API/DB 契约。
- 交付物：TP 测试计划与 TC 测试用例集。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - TP：`docs/00-governance/templates/test-plan-template.md`（`docs/testing/`；`^[a-z0-9]+-tp-\d{3}-[a-z0-9-]+\.md$`；编号 `TP-[A-Z][A-Z0-9]{1,15}-\d{3}`；必填：对应需求、被测版本）
  - TC：`docs/00-governance/templates/test-case-template.md`（`docs/testing/`；`^[a-z0-9-]+test-cases\.md$|^[a-z0-9-]+tc-\d+.*\.md$|^[a-z0-9]+-tc-[a-z0-9-]+\.md$`；必填：特性、被测版本）
- 契约与规范入口：`contracts/`（docs/types.json、docs/section-specs.json、conventions/、api/、db/、uiux/、security/、grilling/、review/）与 `docs/standards/`（按领域）。

**测试设计硬约束**：
- 编号符合契约（TP / TC）；TC 表「用例编号」「关联验收标准」由机器解析追溯，引用 AC 必须真实存在。
- 每条核心 AC 有用例覆盖，包含正常流、边界（阈值 ±1、空/超长）、无权限与并发冲突场景。
- 预期结果写具体状态、结果码或字段值，禁止模糊词（“正常”、“正确”、“符合预期”、“无异常”、“运行良好”、“友好提示”）；测试数据不得含真实个人信息或真实密钥样式。
- 未覆盖项如实说明原因与风险；先核对上游开放问题全部关闭，遇未决停下直接向用户提问澄清并回填结论/状态，不得带未关闭开放问题继续；测试环境、数据准备与证据路径可复现执行。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「G1 FEAT/AC 与 G2 TD/API/DB 齐备且 `stage-check --phase G2` 通过、上游开放问题全部关闭」齐备、上游 stage-check（适用时）通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS；遇未关闭须停下向用户提问澄清并回填，不得带未关闭问题继续或交付）、模板/契约/规范齐备；不满足即立即停止，不写/不改任何交付物，列出缺失项与需补充信息；上游补齐后提示已解锁：TP/TC 完成并 `stage-check --phase G3` 通过，解锁 sdlc-implement（TDD 绑定 AC）与 sdlc-test-execution。

1. 人类负责触发与业务决策；本 skill 用 `node`/`pwsh` 执行脚本、门禁与修复循环。
2. 禁编造编号、引用、测试结果或证据；不明确处向用户确认并回填开放问题，未关闭不得交付。
3. 产出或修改后运行门禁与独立 Critic（记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TP/TC 路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G3
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <交付物路径> --json
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <交付物路径> --report <critic-report.json>
```

- 自动独立 Critic（单轮）：`review pack --file <交付物> --json` 取 target_hash/6 维度/内容，交只读新上下文 Critic 子会话按 `contracts/review/review.json` 输出 `critic-report/v1` JSON（findings 含 severity/summary/evidence/suggestion，只报正确性），再 `review submit --file <交付物> --report <critic-report.json>` 校验并记录 `.sdlc/reviews/<hash16>.json`。
- 阻断（blocker/major）须修复后重新 pack+submit（可做 1 次针对性复检）；无阻断直接通过；每个交付物最多 1 轮独立 Critic（+至多 1 次复检）；G5 `stage-check` 需 DELIVERY 的 `.sdlc/reviews` 通过记录，文档类交付物同流程留证。
- 文档简洁：只写本层决策/契约/可验证内容，不复述上游全文与重复表格，不加无消费者章节（保留模板必需章节与交付物）。
- trace 指引：维护 `docs/00-governance/traceability-matrix.md`（17 项为「是/不适用」有依据、主表/证据行完整；可委派 sdlc-governance）；G1–G4 无 JUnit/TC 时 `TRACE-COVERAGE-JUNIT` exit 1 属预期，G5 起 TC↔AC↔JUnit 必须清零。
- 质量优先：门禁或 Critic 报错须修复；不得改门禁、契约、模板生成物、删失败测试或伪造证据。

## 4. 交付与自检

- 交付：改动摘要、已执行命令与退出码、证据路径与等级（实测/静态核验/未验证）、遗留问题与下一步。
- 未执行的检查不得写为通过；不得宣称流程已完成；模板与契约生成物不得手改。
- 全部阻断问题修复复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
