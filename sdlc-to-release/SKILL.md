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
- 触发者：任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：TR 测试报告、特性/任务包/模块信息与迭代范围。
- 交付物：RELEASE 发布计划与 ITER 迭代计划。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - RELEASE：`docs/00-governance/templates/release-plan-template.md`（`docs/project/`；编号 `v\d+\.\d+(\.\d+)?`；必填：版本号）
  - ITER：`docs/00-governance/templates/iteration-plan-template.md`（`docs/project/`；编号 `ITER-[A-Za-z0-9-]+`；必填：迭代编号）
- **必读规范（先实际读取 `docs/standards/<名>-standard.md`；缺失或未读即停）**：release-management、iteration-management、testing、operations-observability、secure-development、requirements-design、version-control；契约入口 `contracts/`。

**发布硬约束**：
- RELEASE 版本号符合 `v\d+\.\d+(\.\d+)?`；发布范围表列出特性、模块、测试报告与任务包，TR 结论须为通过且范围无未验证项。
- 发布步骤、灰度或特性开关、配置与数据库变更、回滚触发条件与步骤、发布前后验证点必须具体可执行。
- 发布前检查列出真实门禁命令与退出码；不可逆 DDL 写明前向修复策略。
- ITER 记录目标、范围与优先级、工作量、排期、风险、完成标准与收尾事实。
- **上游缺口处理**：TR/FEAT/TASK 缺口或未验证项不得写成通过；须先按 sdlc-change-request 澄清/修订上游并过其门禁与独立 Critic 后再更新 RELEASE/ITER。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「G6 TR 通过且 `stage-check --phase G6` 通过、FEAT/TASK/JUnit 证据齐备、开放问题关闭」、上游 stage-check 通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS；未关闭须停下向用户提问澄清回填，不得带未关闭问题继续或交付）、模板/契约/规范齐备；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；补齐后提示已解锁：G7 RELEASE/ITER 完成并 `stage-check --phase G7` 通过，解锁 sdlc-to-operations（RUNBOOK/INCIDENT/SECURITY）与 G8 sdlc-governance 复盘。

1. 人类触发；本 skill 用 `node`/`pwsh` 执行脚本、门禁与修复循环。
2. 禁编造编号、引用、测试结果或证据；不明确处向用户确认并回填开放问题，未关闭不交付。
3. 产出或修改后运行门禁与独立 Critic（记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <RELEASE/ITER 路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G7
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <交付物路径> --json
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <交付物路径> --report <critic-report.json>
```

- 自动独立 Critic：`review pack --file <交付物> --json` 取材料，交只读新上下文子会话按 `contracts/review/review.json` 出 `critic-report/v1`，`review submit --file <交付物> --report <critic-report.json>` 校验并记入 `.sdlc/reviews/<hash16>.json`；初始/复检/级联每轮均须新建 Critic 子会话，不得复用上一轮会话上下文。
- 预算（每周期）：1 轮全量（一次列全阻断）+ ≤1 次复检（`review pack --recheck`）；修复引入新阻断可级联 1 次（总≤3）；无效提交不计，通过/新版本/CR 重置；超限仍阻断须停上报、禁写通过；`stage-check` 核对本阶段交付物 `.sdlc/reviews` 通过记录（缺/过期/阻断即阻断；TASKLIST 活文档除外）。
- 文档简洁：只写本层决策/契约/可验证内容，不复述上游全文与重复表格，不加无消费者章节。
- trace 指引：维护 `docs/00-governance/traceability-matrix.md`：17 项按阶段填「是/不适用」+证据（未到阶段填不适用+依据），主表/证据行完整；G1–G4 仅缺 TC/JUnit 的 `TRACE-COVERAGE-JUNIT` 可 exit 1，其余 trace 清零；G5 起 TC↔AC↔JUnit 清零。
- 质量优先：门禁或 Critic 报错须修复；不得改门禁、契约、模板生成物、删失败测试或伪造证据。

## 4. 交付与自检

- 交付：改动摘要、已执行命令与退出码、证据与等级（实测/静态核验/未验证）、遗留问题与下一步。
- 未执行的检查不得写为通过；模板与契约生成物不得手改。
- 全部阻断修复复检通过后再结束；超限或无法完成时如实报告阻断与所需信息。
