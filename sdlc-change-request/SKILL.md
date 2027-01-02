---
name: sdlc-change-request
description: 发起与处置变更申请单（CR），记录问题、影响、建议与处理结论，保持变更目标与验证证据可追溯。当用户要求提出变更、修订受管文档或记录变更处置时触发。
version: "4.1.0"
---

# 变更申请与处置（CR）

> pack 4.1.0 / kit 4.1.0 / 模板 v4.0；契约 `contracts/`；门禁 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：对受管文档提出变更；记录问题/影响/建议与结论；改上游先记变更范围。
- 不触发：直接改目标文档不记变更（纯笔误除外）；写普通任务包（sdlc-to-tasks）。
- 任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：目标文档、变更依据与影响范围。
- 交付物：CR 变更申请单。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - CR：`docs/00-governance/templates/change-request-template.md`（`docs/00-governance/changes/`；编号 `CR-\d{8}-\d{3}`；必填：目标文档、目标章节、提出时间）
- **必读规范（先实际读取 `docs/standards/<名>-standard.md`）**：按 `docs/standards/AGENTS.md` 任务类型映射只读适用规范与章节（不整篇加载），核心强制条款不得跳过，缺失或未读适用章节即停。候选规范：requirements-design、document-knowledge-management、version-control、technical-design、api-design、mysql-database-design、ui-ux-design、testing、secure-development；契约入口 `contracts/`。

**变更硬约束**：
- CR 编号 `CR-\d{8}-\d{3}`、文件名 `cr-YYYYMMDD-NNN-*.md`；必填目标文档/章节/提出时间；正文保持模板 4 节只写本层事实：§1 问题、§2 change-impact（先 `{gate} change impact --file <CR>` 自动计算变更/关联文档与缺失行，再登记关系与处置及依据证据）、§3 方案取舍、§4 结论/遗留项；归档/替代/frontmatter/change-map/证据由门禁自动校验，不重复抄写。
- 自上而下：下游发现上游矛盾/缺口先 CR 修订上游过上游门禁，再同步下游/同级；禁反向改写上游。范围不清/开放问题未关闭先加载 `sdlc-grilling` 澄清（未答复前不写正式文档）；定稿基线不得原地改写（矩阵/task-list 活文档与 G6 TC 结果/证据回填除外，测试设计变更仍须 CR），原地改写由 `BASELINE-IMMUTABLE` 阻断。补审缺 Critic 文档只读留证；revise 须按 CR 替代版本，不得借补审原地改基线。
- 新增（不冲突）只建新文档/新编号（写 `变更来源:CR-...`），原文档不动、旧清单为基线快照无需回写；经 CR、矩阵与 task-list 纳入追溯（新 FEAT 声明 所属模块/所属总纲，新 MOD 声明 所属总纲）；替代（冲突/已实现）新建新文件名（保留编号段与 code，不覆盖原路径），原文档用 `archive` 命令原样归档 `docs/.archive/YYYYMMDD/原相对路径`（不得直接写归档目录，命令见命令块）。
- 替代文档 frontmatter 必含 version（异于原版本）、原文档版本、变更来源（≥1 CR）、替代文档；变更记录放 change-map 变更标注表（编号/对象、原归属版本、变更类型 沿用/新增/修改/废止、原编号/对象），旧定义逐项注去向；PRD/MOD/FEAT 同适用。
- 处置：旧 TASK 不改不删（归档旧切片）；新建 TASK 承接新版并 docpack build；同步矩阵与 task-list（新增/修改 AC 行重置 未开始/未测试）；重跑门禁与 Critic；`change impact --file <CR>` 核对全部关联文档已评估，`CR-IMPACT-SYNC` 按 Git 基线实际 diff 核对处置（核对无需修改/不适用却被实际修改即报错）；`LINEAGE-ARCHIVE-TRACE`、`TASKLIST-CONSISTENCY`、`CR-IMPACT-SYNC`、`BASELINE-IMMUTABLE`、`TRACE-DIRECTION` 清零。
- 同主题未处理 CR 复用或说明；无需变更写依据并关闭；仅写 CR 不实施不算完成。CR 首次落盘按实际登记 change-impact（待替代目标可处置=不适用并写后续计划），替代版本落盘后须在同一 CR 更新实际处置并重跑 change impact；CR 闭环前不得单独提交基线，已提交 CR 不原地改写，由新 CR 承接。旧 CR 保持历史快照，可由后续 CR 引用/关闭遗留项；旧 CR 不因后续替代版本继承 `变更来源` 被追溯重算（`CR-IMPACT-SYNC` 以最新 CR 为准，旧 CR 由 `BASELINE-IMMUTABLE` 锁定）。
- 目录按 `docs/README.md` 子文件夹策略（域/服务/模块分组，小型兼容；任务清单与任务包同目录、多任务根总览+明细分片；矩阵根固定；归档镜像）。
- 小修复快车道：无规格变化的小 BUG/事故修复按 BUG/CR 记录 + 失败复现测试 + diff 评审 + DELIVERY 走精简链路（不重走全量上游文档），仍须 TDD、独立 Critic、门禁与 BASELINE-IMMUTABLE；规格/接口/表结构变化不走快车道。
- **上游缺口处理**：修订上游须加载对应领域 skill（sdlc-to-requirements/sdlc-to-tech-design/sdlc-to-api/sdlc-to-database/sdlc-to-uiux）执行并过其门禁与独立 Critic；两者均须独立 Critic 通过记录，不得只写 CR 或由下游代写上游；CR 必须评估全部关联文档影响（change impact --file CR 自动计算，CR-IMPACT-SYNC 按基线实际 diff 校验）。

## 3. 工作方式

**上游/上下文门禁**：核对「目标文档现行版本、变更依据与下游清单（上游已通过）」、stage-check 通过、开放问题关闭（STAGE-OPEN-QUESTIONS）、模板/契约/规范齐备；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；解锁：处置并重跑门禁后解锁对应阶段（需求→sdlc-to-requirements；代码修复→sdlc-implement+TDD）。

人类触发后本 skill 用 `node`/`pwsh` 自动执行脚本、门禁与修复循环；禁编造编号/引用/测试结果/证据，不明确处向用户确认并回填开放问题；产出/修改后运行门禁与独立 Critic（记退出码）：

```pwsh
$GATE = "docs/00-governance/scripts/sdlc-gate.cjs"
node $GATE change impact --file <CR 路径> --json
node $GATE lint --path <CR 路径>
node $GATE trace --repo-root .
node $GATE archive --file <原文档路径> --date YYYYMMDD
```

- 命令块为 PowerShell 7；bash 下把首行 `$GATE` 改为 `GATE`。
- Critic：`review pack --file <交付物> --json`（批量 `--files` 出 `critic-report-bundle/v1`）取材料；`--author-session` pack 仅标注、submit 强制；交只读新子会话按 `contracts/review/review.json` 出 `critic-report/v1`/bundle（含 `critic_session`/`standards_checked`，DELIVERY 加 `verification_runs`，可含 `coverage`），prompt 用仓库相对路径、报告写 `.sdlc/review-packs/`；`review submit` 记入 `.sdlc/reviews/<hash16>.json`（`coverage` 写入并计哈希链）；每轮新建会话，不得复用上一轮会话上下文。
- 预算（每周期）：1 轮全量 + ≤1 次复检（`review pack --recheck`）；修复引入新阻断可级联 1 次（总≤3）；无效提交不计，通过/新版本/CR 重置；超限停报、禁写通过；`stage-check` 核对本阶段交付物 `.sdlc/reviews` 通过记录（缺/过期/阻断即阻断；TASKLIST 活文档除外）。
- 文档简洁：只写本层决策/契约/可验证内容，不复述上游/重复表。
- trace：维护 `docs/00-governance/traceability-matrix.md` 17 项按阶段填「是/不适用」+证据（未到填不适用+依据），主表/证据行完整；G1–G4 仅缺 TC/JUnit 的 `TRACE-COVERAGE-JUNIT` 可 exit 1，其余清零；G5 起 TC↔AC↔JUnit 清零。
- 质量优先：门禁或 Critic 报错须修复；不得改门禁/契约/模板、删失败测试或伪造证据。

## 4. 交付与自检

- 交付：改动摘要、命令/退出码、证据与等级（实测/静态核验/未验证）、遗留与下一步；阻断修复复检通过后结束；超限或无法完成如实报告；未执行不得写通过；生成物不得手改。
