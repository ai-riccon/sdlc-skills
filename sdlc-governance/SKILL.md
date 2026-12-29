---
name: sdlc-governance
description: 维护需求追溯矩阵与跨文档一致性，执行结果正确性审计并复核独立 Critic 发现（不代写业务规格内容）。当用户要求检查追溯矩阵、排查孤立或错误引用、核对文档与交付结果一致性时触发。
version: "4.1.0"
---

# SDLC 治理与结果审计（sdlc-governance）

> pack 4.1.0 / kit 4.1.0 / 模板 v4.0；契约 `contracts/`；门禁 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：全库追溯矩阵与双向检查、孤立或幽灵编号排查；跨文档一致性核对与交付证据审计；整理独立审查发现与复检结论（REVIEW）。
- 不触发：代写某份 PRD/API/DB 正文（交对应领域技能）；修代码或执行测试（交实现/测试技能）。
- 任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：全库受管文档、追溯矩阵 `docs/00-governance/traceability-matrix.md`、任务清单 task-list.md（与任务包同目录；多任务目录为根总览+各目录明细分片）、门禁与测试证据。
- 交付物：追溯矩阵更新与一致性/结果审计报告（含任务清单一致性核对）；独立审查报告（REVIEW 模板）如实记录发现与复检结果。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - REVIEW：`docs/00-governance/templates/review-report-template.md`（`docs/00-governance/reviews/`；编号 `REVIEW-\d{8}-\d{3}`；必填：目标文档）
- **必读规范（先实际读取 `docs/standards/<名>-standard.md`）**：按 `docs/standards/AGENTS.md` 任务类型映射只读适用规范与章节（不整篇加载），安全/测试/交付证据等核心强制条款不得跳过，缺失或未读适用章节即停（missing/unread applicable sections -> stop）。候选规范：document-knowledge-management、requirements-design、technical-design、testing、release-management、version-control；契约入口 `contracts/`。

**治理约束**：
- 追溯只认 frontmatter 与受管表格中的编号/字段关系，正文备注提及编号不算追溯证据。
- 追溯矩阵固定 16 列（末列「证据」）、锚点 `traceability-main`，17 项双向检查结论只能填「是 / 不适用」并写明核验依据。
- 一致性核对：编号、章节、接口项、测试用例、测试报告、发布计划与缺陷相互引用有效，无孤立或幽灵编号；规范与契约值一致。
- 结果审计：lint / docpack / trace / stage-check 证据必须来自真实执行与当前版本，未执行不得视为通过；发现阻断问题须修复并复检。
- 审计并维护任务清单 task-list.md（与任务包同目录；多任务目录为根总览+各目录明细分片）：第 2 节 task-order 执行顺序/并行调度（同号可并行、依赖与 TASK blocked_by 一致、可并行任务与调度说明人类可读）、有效 AC/状态与 DELIVERY/TC/TR 证据一致、自下而上索引一致；总览索引计数与分片一致；追溯矩阵按根 17 项检查+根分片索引+各分片主表核查 FEAT 恰好一次覆盖；审计 CR-IMPACT-SYNC（可用 change impact --file <CR>）与 TRACE-DIRECTION；TASKLIST-CONSISTENCY、LINEAGE-ARCHIVE-TRACE、CR-IMPACT-SYNC、BASELINE-IMMUTABLE、TRACE-DIRECTION 清零。
- 结果观测：可运行 `node docs/00-governance/scripts/sdlc-gate.cjs report [--json]` 只读查看审查通过率/轮次、finding 分布、TASK 体积与证据覆盖；观测不新增门禁、不写文件。
- **上游缺口处理**：审计发现上游矛盾/缺口只记录问题并提请 sdlc-change-request 由对应领域 skill 修订，不直接改业务规格文档。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「受审阶段受管文档、`traceability-matrix.md`、真实门禁与 JUnit 证据（G1–G7 产物；G8 需 TR/RELEASE）」、上游 stage-check 通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS）、模板/契约/规范齐备；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；补齐后解锁：矩阵与审计/REVIEW 通过后解锁 G8 复盘收尾、发布前核对与下一迭代 CR 变更。

人类触发后由本 skill 用 `node`/`pwsh` 自动执行脚本、门禁与修复循环；禁编造编号、引用、测试结果或证据，不明确处向用户确认回填开放问题；产出/修改后运行门禁与独立 Critic（记录真实退出码）：

```pwsh
$GATE = "docs/00-governance/scripts/sdlc-gate.cjs"
node $GATE lint --repo-root .
node $GATE trace --repo-root .
node $GATE stage-check --phase G8
node $GATE report [--json]
```

- 命令块为 PowerShell 7；bash 下把首行 `$GATE` 改为 `GATE`。
- Critic：`review pack --file <交付物> --json`（批量 `--files` 出 `critic-report-bundle/v1`）取材料；`--author-session <作者会话>` pack 仅标注、submit 强制；交只读新子会话按 `contracts/review/review.json` 出 `critic-report/v1` 或 bundle（含 `critic_session`/`standards_checked`，DELIVERY 加 `verification_runs`），prompt 用完整仓库相对路径、报告写 `.sdlc/review-packs/`；`review submit` 记入 `.sdlc/reviews/<hash16>.json`；每轮新建子会话，不得复用上一轮会话上下文。
- 预算（每周期）：1 轮全量 + ≤1 次复检（`review pack --recheck`）；修复引入新阻断可级联 1 次（总≤3）；无效提交不计，通过/新版本/CR 重置；超限停上报、禁写通过；`stage-check` 核对本阶段交付物 `.sdlc/reviews` 通过记录（缺/过期/阻断即阻断；TASKLIST 活文档除外）。
- 文档简洁：只写本层决策/契约/可验证内容，不复述上游/重复表。
- trace：维护追溯矩阵 17 项按阶段填「是/不适用」+证据、主表/证据行完整；G1–G4 仅缺 TC/JUnit 的 `TRACE-COVERAGE-JUNIT` 可 exit 1，其余清零；G5 起 TC↔AC↔JUnit 清零。
- 质量优先：门禁或 Critic 报错须修复；不得改门禁/契约/模板、删失败测试或伪造证据。

## 4. 交付与自检

- 交付：改动摘要、命令与退出码、证据与等级（实测/静态核验/未验证）、遗留与下一步；阻断修复复检通过后结束，超限或无法完成如实报告；未执行不得写为通过；生成物不得手改。
