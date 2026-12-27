---
name: sdlc-change-request
description: 发起与处置变更申请单（CR），记录问题、影响、建议与处理结论，保持变更目标与验证证据可追溯。当用户要求提出变更、修订受管文档或记录变更处置时触发。
version: "4.0.0"
---

# 变更申请与处置（CR）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：对受管文档提出正式变更；记录问题、影响面、建议方案与处理结论；上游文档修改前先记录变更范围。
- 不触发：直接修改目标文档而不记录变更（除纯笔误外先走 CR）；编写普通开发任务包（用 sdlc-to-tasks）。
- 触发者：任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：被变更文档（`目标文档`、`目标章节`）与变更依据、影响范围。
- 交付物：CR 变更申请单（问题、影响、建议、处置与验证证据）。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - CR：`docs/00-governance/templates/change-request-template.md`（`docs/00-governance/changes/`；`^cr-\d{8}-\d{3}.*\.md$`；编号 `CR-\d{8}-\d{3}`；必填：目标文档、目标章节、提出时间）
- 契约与规范入口：`contracts/`（docs/types.json、docs/section-specs.json、conventions/、api/、db/、uiux/、security/、grilling/、review/）与 `docs/standards/`（按领域）。

**变更硬约束**：
- CR 编号符合 `CR-\d{8}-\d{3}`，文件名符合 `cr-YYYYMMDD-NNN-*.md`；frontmatter 必填 `目标文档`、`目标章节`、`提出时间`。
- 正文记录具体问题与可核对依据、受影响文档/章节及不同步影响、建议方案与取舍、处置方案/验证证据/处理结论。
- 处置完成后同步修改目标文档并检查交叉引用与上下游一致性，运行正确性门禁；只写 CR 未修改目标文档不得记为已实施。
- 同一目标已有未处理的同主题 CR 时复用或说明；目标无需变更时写明依据并关闭。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「目标文档现行版本、变更依据/影响面与受影响下游文档清单（相关上游阶段已通过）」齐备、上游 stage-check（适用时）通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS；遇未关闭须停下向用户提问澄清并回填，不得带未关闭问题继续或交付）、模板/契约/规范齐备；不满足即立即停止，不写/不改任何交付物，列出缺失项与需补充信息；上游补齐后提示已解锁：CR 处置、同步目标文档并重跑门禁后，解锁对应阶段重跑（需求→sdlc-to-requirements；代码修复→sdlc-implement 并按 sdlc-test-driven-development 执行）。

1. 人类负责触发与业务决策；本 skill 用 `node`/`pwsh` 执行脚本、门禁与修复循环。
2. 禁编造编号、引用、测试结果或证据；不明确处向用户确认并回填开放问题，未关闭不得交付。
3. 产出或修改后运行门禁与独立 Critic（记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <CR 路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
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
