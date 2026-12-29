---
name: sdlc-to-operations
description: 编写运行手册（RUNBOOK）、故障复盘（INCIDENT）与安全事件记录（SECURITY），保证应急步骤可执行、最小权限与凭据零泄漏。当用户要求写运维手册、故障复盘或安全事件文档时触发。
version: "4.1.0"
---

# 运维与安全运营文档（RUNBOOK / INCIDENT / SECURITY）

> pack 4.1.0 / kit 4.1.0 / 模板 v4.0；契约 `contracts/`；门禁 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：编写 RUNBOOK 值班规程与应急预案；编写 INCIDENT 故障复盘与改进项；编写 SECURITY 安全事件处置与合规记录。
- 不触发：编写发布计划（用 sdlc-to-release）；登记软件缺陷（用 sdlc-test-execution）。
- 任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：RELEASE 发布方案、TD 非功能与安全设计、运维与事件事实。
- 交付物：RUNBOOK 运维手册、INCIDENT 故障复盘与 SECURITY 安全事件记录。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - RUNBOOK：`docs/00-governance/templates/ops-runbook-template.md`（`docs/operations/`；固定 code `RUNBOOK-OPS`；必填：无）
  - INCIDENT：`docs/00-governance/templates/incident-review-template.md`（`docs/operations/`；编号 `INC-\d{8}-\d{2}`；必填：故障编号）
  - SECURITY：`docs/00-governance/templates/security-incident-template.md`（`docs/operations/`；编号 `SEC-\d{8}-\d{2}`；必填：事件编号）
- **必读规范（先实际读取 `docs/standards/<名>-standard.md`）**：按 `docs/standards/AGENTS.md` 任务类型映射只读适用规范与章节（不整篇加载），安全/测试/交付证据等核心强制条款不得跳过，缺失或未读适用章节即停（missing/unread applicable sections -> stop）。候选规范：operations-observability、secure-development、release-management、document-knowledge-management；契约入口 `contracts/`。

**运维与安全硬约束**：
- RUNBOOK 包含系统概览、环境、值班与告警处置、常用操作、故障处理流程和外部依赖；命令可执行，危险操作有回滚与确认步骤。
- INCIDENT 记录影响、时间线、根因、处置过程、改进项与需沉淀知识；改进项须写承接类型/编号（CR/FEAT/BUG/规范条款/TC/评测用例）与验证状态；需沉淀知识写明落到规范/项目记忆/规则/评测用例。
- SECURITY 记录事件概述、时间线、根因与影响范围、处置、改进项与合规记录；证据与结论可核对。
- 凭据零泄漏：不写生产密码、Token、私钥或完整连接串；使用环境变量或明确占位说明，遵循最小权限。
- 周期扫描/triage 记录参考 `docs/00-governance/seed/scan-triage-template.md`（非受管文档）。
- **上游缺口处理**：上游发布/设计缺口须按 sdlc-change-request 修订上游并过门禁与独立 Critic；本 skill 只记录真实执行与验证事实，不得自行改上游或伪造证据。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「G7 RELEASE/ITER 与 G2 TD 非功能/安全设计齐备（G6/G7 校验通过）、开放问题关闭」、上游 stage-check 通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS）、模板/契约/规范齐备；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；补齐后解锁：RUNBOOK/INCIDENT/SECURITY 完成并 `stage-check --phase G7` 通过，解锁上线执行与 G8 sdlc-governance 复盘/改进。

人类触发后由本 skill 用 `node`/`pwsh` 自动执行脚本、门禁与修复循环；禁编造编号、引用、测试结果或证据，不明确处向用户确认回填开放问题；产出/修改后运行门禁与独立 Critic（记录真实退出码）：

```pwsh
$GATE = "docs/00-governance/scripts/sdlc-gate.cjs"
node $GATE lint --path <RUNBOOK/INCIDENT/SECURITY 路径>
node $GATE stage-check --phase G8
```

- 命令块为 PowerShell 7；bash 下把首行 `$GATE` 改为 `GATE`。
- Critic：`review pack --file <交付物> --json`（批量 `--files` 出 `critic-report-bundle/v1`）取材料；`--author-session <作者会话>` pack 仅标注、submit 强制；交只读新子会话按 `contracts/review/review.json` 出 `critic-report/v1` 或 bundle（含 `critic_session`/`standards_checked`，DELIVERY 加 `verification_runs`），prompt 用完整仓库相对路径、报告写 `.sdlc/review-packs/`；`review submit` 记入 `.sdlc/reviews/<hash16>.json`；每轮新建子会话，不得复用上一轮会话上下文。
- 预算（每周期）：1 轮全量 + ≤1 次复检（`review pack --recheck`）；修复引入新阻断可级联 1 次（总≤3）；无效提交不计，通过/新版本/CR 重置；超限停上报、禁写通过；`stage-check` 核对本阶段交付物 `.sdlc/reviews` 通过记录（缺/过期/阻断即阻断；TASKLIST 活文档除外）。
- 文档简洁：只写本层决策/契约/可验证内容，不复述上游/重复表。
- 质量优先：门禁或 Critic 报错须修复；不得改门禁/契约/模板、删失败测试或伪造证据。

## 4. 交付与自检

- 交付：改动摘要、命令与退出码、证据与等级（实测/静态核验/未验证）、遗留与下一步；阻断修复复检通过后结束，超限或无法完成如实报告；未执行不得写为通过；生成物不得手改。
