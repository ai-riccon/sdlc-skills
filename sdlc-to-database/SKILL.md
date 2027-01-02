---
name: sdlc-to-database
description: 按 MySQL 契约编写数据库设计（表名、字段精度、索引、逻辑删除 delete_token 方案与回滚）。当用户要求设计表结构、数据字典、DDL 或索引时触发。
version: "4.1.0"
---

# 数据库设计编写（DB）

> pack 4.1.0 / kit 4.1.0 / 模板 v4.0；契约 `contracts/`；门禁 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：新建或修订 DB 数据库设计文档；设计表、字段类型精度、索引与唯一约束；给出迁移回滚与保留策略。
- 不触发：写 HTTP 接口契约（用 sdlc-to-api）；写业务 AC（用 sdlc-to-requirements）。
- 任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：TD 数据模型与 FEAT 数据需求；`所属技术方案` 指向真实 TD。
- 交付物：DB 数据库设计文档（含表结构、字段、索引、回滚与保留策略）。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - DB：`docs/00-governance/templates/db-design-template.md`（`docs/design/`；编号 `DB-[A-Z][A-Z0-9]{1,15}-\d{3}`；必填：所属技术方案）
- **必读规范（先实际读取 `docs/standards/<名>-standard.md`）**：按 `docs/standards/AGENTS.md` 任务类型映射只读适用规范与章节（不整篇加载），核心强制条款不得跳过，缺失或未读适用章节即停。候选规范：mysql-database-design、technical-design、secure-development；契约入口 `contracts/`。

**数据库硬约束**：
- 表名匹配 `^[a-z][a-z0-9_]{1,62}$`，禁止前缀 `t_`、`tb_`；字段命名 snake_case。
- 逻辑删除：`is_deleted TINYINT UNSIGNED NOT NULL DEFAULT 0` + `delete_token BIGINT UNSIGNED NOT NULL DEFAULT 0`（未删除恒 0，删除写入主键或全局唯一值）；业务唯一索引包含 `delete_token`。
- 金额默认 `BIGINT` 存最小货币单位整数并配三位大写币种字段，禁止 FLOAT/DOUBLE；确需 DECIMAL 须在 ADR 记录精度与舍入依据。
- 时间字段注明时区；字段类型/索引/保留期限/回滚步骤一致；不得写入真实凭据或个人敏感数据。
- 已定稿并提交的 DB 文档不得原地改写：无冲突新增只建新文档/新编号且原文档不变；冲突或已实现变更走 `sdlc-change-request` 产出替代版本（新文件名；原文档用 `archive` 命令原样归档 docs/.archive/YYYYMMDD/原相对路径；change-map 变更标注表），`LINEAGE-ARCHIVE-TRACE` 清零。
- 目录按 docs/README.md 子文件夹策略落位 docs/design/<domain>/[<service>/]（每服务独立 DB 不混放），归档镜像原路径。
- **上游缺口处理**：TD 数据模型/FEAT 数据需求缺口须先按 sdlc-change-request 发起 CR 并加载对应上游 skill（sdlc-to-requirements/sdlc-to-tech-design）修订、过上游门禁与独立 Critic 后再写 DB；不得直接改上游文档。

## 3. 工作方式

**上游/上下文门禁**：核对「G1 需求与 G2 TD 数据模型（`stage-check --phase G2` 前置通过）、开放问题关闭、sdlc-grilling 澄清完成」、stage-check 通过、开放问题关闭（STAGE-OPEN-QUESTIONS）、模板/契约/规范齐备；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；解锁：DB 设计完成并 `stage-check --phase G2` 通过，解锁 sdlc-to-tasks（数据任务）、sdlc-to-testing 与 sdlc-implement（切片）。

**强制澄清前置（grilling）**：先调用 skill 工具加载并真实执行 `sdlc-grilling`，向用户提问并记录答复落盘 `.sdlc/grilling/`，回填开放问题结论/状态（已关闭/已解决/已确认/不适用）后方可写文档；未答复前禁写文档，未关闭开放问题不得交付或进入下一阶段。

人类触发后本 skill 用 `node`/`pwsh` 自动执行脚本、门禁与修复循环；禁编造编号/引用/测试结果/证据，不明确处向用户确认并回填开放问题；产出/修改后运行门禁与独立 Critic（记退出码）：

```pwsh
$GATE = "docs/00-governance/scripts/sdlc-gate.cjs"
node $GATE lint --path <DB 文档路径>
node $GATE trace --repo-root .
node $GATE stage-check --phase G2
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
