---
name: sdlc-to-operations
description: 编写运行手册（RUNBOOK）、故障复盘（INCIDENT）与安全事件记录（SECURITY），保证应急步骤可执行、最小权限与凭据零泄漏。当用户要求写运维手册、故障复盘或安全事件文档时触发。
version: "4.0.0"
---

# 运维与安全运营文档（RUNBOOK / INCIDENT / SECURITY）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：编写 RUNBOOK 值班规程与应急预案；编写 INCIDENT 故障复盘与改进项；编写 SECURITY 安全事件处置与合规记录。
- 不触发：编写发布计划（用 sdlc-to-release）；登记软件缺陷（用 sdlc-test-execution）。
- 触发者：任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：RELEASE 发布方案、TD 非功能与安全设计、运维与事件事实。
- 交付物：RUNBOOK 运维手册、INCIDENT 故障复盘与 SECURITY 安全事件记录。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - RUNBOOK：`docs/00-governance/templates/ops-runbook-template.md`（`docs/operations/`；`^ops-runbook\.md$`；固定 code `RUNBOOK-OPS`；必填：无额外必填字段）
  - INCIDENT：`docs/00-governance/templates/incident-review-template.md`（`docs/operations/`；`^[a-z0-9-]*inc-[a-z0-9-]+\.md$|^[a-z0-9]{8}-inc[a-z0-9-]*\.md$|inc-.*\.md$`；编号 `INC-\d{8}-\d{2}`；必填：故障编号）
  - SECURITY：`docs/00-governance/templates/security-incident-template.md`（`docs/operations/`；`^[a-z0-9-]*sec-[a-z0-9-]+\.md$|sec-.*\.md$`；编号 `SEC-\d{8}-\d{2}`；必填：事件编号）
- 契约与规范入口：`contracts/`（docs/types.json、docs/section-specs.json、conventions/、api/、db/、uiux/、security/、grilling/、review/）与 `docs/standards/`（按领域）。

**运维与安全硬约束**：
- RUNBOOK 包含系统概览、环境、值班与告警处置、常用操作、故障处理流程和外部依赖；命令可执行，危险操作有回滚与确认步骤。
- INCIDENT 记录影响、时间线、根因、处置过程、改进项与需沉淀知识；改进项可验证并落到后续动作。
- SECURITY 记录事件概述、时间线、根因与影响范围、处置、改进项与合规记录；证据与结论可核对。
- 凭据零泄漏：不写生产密码、Token、私钥或完整连接串；使用环境变量或明确占位说明，遵循最小权限。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「G7 RELEASE/ITER 与 G2 TD 非功能/安全设计齐备（G6/G7 校验通过）、开放问题关闭」齐备、上游 stage-check（适用时）通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS；遇未关闭须停下向用户提问澄清并回填，不得带未关闭问题继续或交付）、模板/契约/规范齐备；不满足即立即停止，不写/不改任何交付物，列出缺失项与需补充信息；上游补齐后提示已解锁：RUNBOOK/INCIDENT/SECURITY 完成并 `stage-check --phase G7` 通过，解锁上线执行与 G8 sdlc-governance 复盘/改进。

1. 人类负责触发与业务决策；本 skill 用 `node`/`pwsh` 执行脚本、门禁与修复循环。
2. 禁编造编号、引用、测试结果或证据；不明确处向用户确认并回填开放问题，未关闭不得交付。
3. 产出或修改后运行门禁与独立 Critic（记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <RUNBOOK/INCIDENT/SECURITY 路径>
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G8
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <交付物路径> --json
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <交付物路径> --report <critic-report.json>
```

- 自动独立 Critic（单轮）：`review pack --file <交付物> --json` 取 target_hash/6 维度/内容，交只读新上下文 Critic 子会话按 `contracts/review/review.json` 输出 `critic-report/v1` JSON（findings 含 severity/summary/evidence/suggestion，只报正确性），再 `review submit --file <交付物> --report <critic-report.json>` 校验并记录 `.sdlc/reviews/<hash16>.json`。
- 阻断（blocker/major）须修复后重新 pack+submit（可做 1 次针对性复检）；无阻断直接通过；每个交付物最多 1 轮独立 Critic（+至多 1 次复检）；G5 `stage-check` 需 DELIVERY 的 `.sdlc/reviews` 通过记录，文档类交付物同流程留证。
- 文档简洁：只写本层决策/契约/可验证内容，不复述上游全文与重复表格，不加无消费者章节（保留模板必需章节与交付物）。
- 质量优先：门禁或 Critic 报错须修复；不得改门禁、契约、模板生成物、删失败测试或伪造证据。

## 4. 交付与自检

- 交付：改动摘要、已执行命令与退出码、证据路径与等级（实测/静态核验/未验证）、遗留问题与下一步。
- 未执行的检查不得写为通过；不得宣称流程已完成；模板与契约生成物不得手改。
- 全部阻断问题修复复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
