---
name: sdlc-to-release
description: 编写发布计划（RELEASE）与迭代计划（ITER），核对上游 TR 结论、回滚预案与上线检查。当用户要求制定发布计划、迭代计划或上线检查说明时触发。
version: "4.1.0"
---

# 发布计划与上线检查（RELEASE / ITER）

> pack 4.1.0 / kit 4.1.0 / 模板 v4.0；契约 `contracts/`；门禁 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：编写 RELEASE 发布计划；上线前核对测试报告结论、范围与回滚预案；编写 ITER 迭代计划。
- 不触发：编写测试报告（用 sdlc-test-execution）；编写运维手册（用 sdlc-to-operations）。
- 任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：TR 测试报告、特性/任务包/模块信息与迭代范围。
- 交付物：RELEASE 发布计划与 ITER 迭代计划。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - RELEASE：`docs/00-governance/templates/release-plan-template.md`（`docs/project/`；编号 `v\d+\.\d+(\.\d+)?`；必填：版本号）
  - ITER：`docs/00-governance/templates/iteration-plan-template.md`（`docs/project/`；编号 `ITER-[A-Za-z0-9-]+`；必填：迭代编号）
- **必读规范（先实际读取 `docs/standards/<名>-standard.md`）**：按 `docs/standards/AGENTS.md` 任务类型映射只读适用规范与章节（不整篇加载），安全/测试/交付证据等核心强制条款不得跳过，缺失或未读适用章节即停（missing/unread applicable sections -> stop）。候选规范：release-management、iteration-management、testing、operations-observability、secure-development、requirements-design、version-control；契约入口 `contracts/`。

**发布硬约束**：
- RELEASE 版本号符合 `v\d+\.\d+(\.\d+)?`；发布范围表列出特性、模块、测试报告与任务包，TR 结论须为通过且范围无未验证项。
- 发布步骤、灰度或特性开关、配置与数据库变更、回滚触发条件与步骤、发布前后验证点必须具体可执行；RELEASE §6 回滚方案须含可执行回滚命令、最近演练日期/环境与证据路径。
- 发布前检查列出真实门禁命令与退出码；不可逆 DDL 写明前向修复策略。
- ITER 记录目标、范围与优先级、工作量、排期、风险、完成标准与收尾事实。
- **上游缺口处理**：TR/FEAT/TASK 缺口或未验证项不得写成通过；须先按 sdlc-change-request 澄清/修订上游并过其门禁与独立 Critic 后再更新 RELEASE/ITER。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「G6 TR 通过且 `stage-check --phase G6` 通过、FEAT/TASK/JUnit 证据齐备、开放问题关闭」、上游 stage-check 通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS）、模板/契约/规范齐备；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；补齐后解锁：G7 RELEASE/ITER 完成并 `stage-check --phase G7` 通过，解锁 sdlc-to-operations（RUNBOOK/INCIDENT/SECURITY）与 G8 sdlc-governance 复盘。

人类触发后由本 skill 用 `node`/`pwsh` 自动执行脚本、门禁与修复循环；禁编造编号、引用、测试结果或证据，不明确处向用户确认回填开放问题；产出/修改后运行门禁与独立 Critic（记录真实退出码）：

```pwsh
$GATE = "docs/00-governance/scripts/sdlc-gate.cjs"
node $GATE lint --path <RELEASE/ITER 路径>
node $GATE trace --repo-root .
node $GATE stage-check --phase G7
```

- 命令块为 PowerShell 7；bash 下把首行 `$GATE` 改为 `GATE`。
- Critic：`review pack --file <交付物> --json`（批量 `--files` 出 `critic-report-bundle/v1`）取材料；`--author-session <作者会话>` pack 仅标注、submit 强制；交只读新子会话按 `contracts/review/review.json` 出 `critic-report/v1` 或 bundle（含 `critic_session`/`standards_checked`，DELIVERY 加 `verification_runs`），prompt 用完整仓库相对路径、报告写 `.sdlc/review-packs/`；`review submit` 记入 `.sdlc/reviews/<hash16>.json`；每轮新建子会话，不得复用上一轮会话上下文。
- 预算（每周期）：1 轮全量 + ≤1 次复检（`review pack --recheck`）；修复引入新阻断可级联 1 次（总≤3）；无效提交不计，通过/新版本/CR 重置；超限停上报、禁写通过；`stage-check` 核对本阶段交付物 `.sdlc/reviews` 通过记录（缺/过期/阻断即阻断；TASKLIST 活文档除外）。
- 文档简洁：只写本层决策/契约/可验证内容，不复述上游/重复表。
- trace：维护 `docs/00-governance/traceability-matrix.md` 17 项按阶段填「是/不适用」+证据（未到阶段填不适用+依据），主表/证据行完整；G1–G4 仅缺 TC/JUnit 的 `TRACE-COVERAGE-JUNIT` 可 exit 1，其余清零；G5 起 TC↔AC↔JUnit 清零。
- 质量优先：门禁或 Critic 报错须修复；不得改门禁/契约/模板、删失败测试或伪造证据。

## 4. 交付与自检

- 交付：改动摘要、命令与退出码、证据与等级（实测/静态核验/未验证）、遗留与下一步；阻断修复复检通过后结束，超限或无法完成如实报告；未执行不得写为通过；生成物不得手改。
