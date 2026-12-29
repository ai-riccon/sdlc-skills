# 试点业务简述与人工决策（Human Brief）

试点仓库：`D:\Development\sdlc-pilot`（个人书签管理，单服务，本地 loopback 单用户）。本文是 Leader（模拟人类产品/业务负责人）提供给各 Agent 会话的业务输入与决策口径；实现细节由对应 sdlc-skills 技能按上游契约决定。

## 1. 业务目标与范围

- 目标：让个人用户在本地浏览器保存书签（URL、标题、可选标签）、按标签筛选、逻辑删除书签；数据持久化在本地 SQLite，服务仅监听 loopback，不接入登录/多租户。
- 范围内：PRD-100、MOD-BOOKMARK、FEAT-BOOKMARK-01（书签收藏、标签筛选与删除）；后端 HTTP API + SQLite 持久化；静态 Web 页面。
- 范围外：用户注册/登录与权限系统、跨设备同步、第三方 URL 抓取、导入导出、多标签、多用户。
- 技术基线（人类已确认）：Node.js 26 ESM，不使用第三方 npm 依赖；`node:http` 提供服务，`node:sqlite`（`DatabaseSync`）持久化，静态资源由同服务提供；测试用 `node:test` + 内置 JUnit reporter；目标端口默认 `3000`（可用 `PORT` 覆盖），DB 路径默认 `data/bookmarks.db`（可用 `BOOKMARK_DB_PATH` 覆盖，测试用 `:memory:`）。

## 2. 功能与接口决策

- 书签字段：`id`（服务端生成正整数主键）、`url`（必填，仅 `http://` 或 `https://`，最长 2048 字符）、`title`（必填，1–200 字符，去除首尾空白后非空）、`tag`（可选，0–50 字符，去除首尾空白；空串视为未设置）、`createdAt`、`updatedAt`（服务端生成 ISO-8601 字符串）。
- 标签筛选：`GET /v1/bookmarks?tag=<tag>&pageNum=1&pageSize=20`；按 `tag` 精确匹配（若提供且非空）；默认 `pageNum=1`、`pageSize=20`，最大 `pageSize=200`；按 `id` 降序返回。
- 接口（全部统一信封 `{ code, message, data, traceId }`，成功 `code=0` `message="success"`）：
  - `GET /v1/bookmarks`：分页列表，`data` 含 `items[]`、`total`、`pageNum`、`pageSize`。
  - `POST /v1/bookmarks`：创建书签；要求请求头 `Idempotency-Key`（仅请求头）；同一键同参数重放返回与首次相同 HTTP 状态码/响应体与 `Idempotent-Replay: true`；同键不同参数返回 HTTP 409 + `code=100006`；重复 URL（未删除记录内）返回 HTTP 409 + `code=100005`；参数非法返回 HTTP 400 + `code=100001`。
  - `DELETE /v1/bookmarks/{id}`：逻辑删除；要求 `Idempotency-Key`；不存在或已删除返回 HTTP 404 + `code=100004`；成功返回 HTTP 200 + `code=0` + `data: { id }`；幂等重放返回首次结果与 `Idempotent-Replay: true`。
  - `GET /v1/health`：健康检查（无需幂等键），返回 `{ code: 0, message: "success", data: { status: "ok" }, traceId }`。
- 错误码只用标准通用码：`0`、`100001`（参数非法 400）、`100004`（不存在 404）、`100005`（冲突 409）、`100006`（幂等键参数不一致 409）、`100500`（内部错误 500）；`traceId` 每个请求生成/透传（请求头 `X-Trace-Id` 可传入，否则服务端生成；响应 JSON 回传同值）。
- 数据库：单表 `bookmark`（禁止 `t_`/`tb_` 前缀）：`id` 主键、`url`、`title`、`tag`、`is_deleted`（TINYINT UNSIGNED NOT NULL DEFAULT 0）、`delete_token`（BIGINT UNSIGNED NOT NULL DEFAULT 0）、`created_at`、`updated_at`；逻辑删除采用 A-delete-token：删除写 `is_deleted=1`、`delete_token=id`；唯一索引 `UNIQUE(url, delete_token)` 保证未删除 URL 唯一且删除后可重建；同时保留索引支持按 `tag` 查询。SQLite DDL 使用等价类型/约束，字段名保持一致。
- 页面（`/` 静态页面）：标题“书签管理”；顶部标签筛选输入与清除按钮；新增书签表单（URL、标题、标签）与提交；列表展示标题、URL、标签、删除按钮；删除需页面内确认；覆盖 UIUX 10 种状态（无权限/只读/禁用等不适用状态必须写明不适用理由，例如本地单用户应用无权限系统）；文案中文；长标题/超长列表/失败重试有明确表现。实现为 `src/public/index.html`、`app.js`、`style.css`（可含 `src/public/` 内其他文件）。

## 3. 阶段流程与人工决策

- 日期统一使用 `2026-12-29` 语境；变更记录/样本 ID 按模板规则生成。
- 需求/设计类技能强制加载 `sdlc-grilling`：批准上述决策；未决问题若需要人类回答，向 Leader 返回问题清单，Leader 答复后回填关闭。默认无额外问题；如发现口径缺口必须向 Leader 提出而不是自行补造规则。
- G2 完成后（初始 G2 文档已被 Leader 提交为基线），Leader 将发起 **CR-20261229-001**：要求 UIUX 列表页明确展示“已选标签筛选条件”并支持一键清除，同时在空数据/加载失败状态给出可重试操作说明。由 `sdlc-change-request` + `sdlc-to-uiux` 走替代版本（归档旧 UIUX、新文件保留编号段、change-map、change-impact、Critic），G3 起引用新 UIUX。
- G3 任务拆分：两个可并行任务（同一 FEAT-BOOKMARK-01，同一执行顺序 1，`blocked_by: []`，写域互不重叠）：
  - `TASK-BOOKMARK-01-01` 后端：`src/server/**`、`src/db/**`、`test/server/**`、`scripts/**`；
  - `TASK-BOOKMARK-01-02` 前端：`src/public/**`、`test/public/**`；
  - 所有 AC 必须分配到至少一个 TASK 且 TASKLIST 覆盖；建议按后端/前端职责分配 AC，避免共享 AC 状态歧义；两个 TASK 在 `task-order` 同号并互列可并行任务，写域不重叠；TASKLIST 放在 `docs/tasks/bookmark/task-list.md`（与任务包同目录）。
- G5 实现：作者会话不得在审查/Leader 验收前 `git commit`；先写 `.sdlc/plans/<TASK>.json` 与 `.sdlc/active-task.json`，先写失败测试（红）再最小实现（绿）；测试名包含 AC 编号（如 `AC-BOOKMARK-01-01 ...`）或 TC 自动化标识，用 `node --test --test-reporter=junit --test-reporter-destination=.sdlc/evidence/junit.xml` 生成真实 JUnit；DELIVERY 放同目录 `docs/tasks/bookmark/`；完成后清理 `.sdlc/active-task.json`。后端实现可使用 `src/server/app.mjs`（导出创建 server/处理函数供测试）与 `src/db/`；前端静态文件由后端服务 `GET /`、`/app.js`、`/style.css` 提供。
- G6 `sdlc-test-execution`：运行全部测试（含 `node --test` 生成 JUnit）、写 TR-BOOKMARK-v1.0.0；若真实发现缺陷，登记 BUG 文档并走修复/回归（无缺陷可如实记录零缺陷，不强制 BUG 文档）。
- G7 `sdlc-to-release` + `sdlc-to-operations`：ITER-2026-01、RELEASE v1.0.0、ops-runbook.md；版本 v1.0.0 标签/发布演练：使用 Node 脚本完成启动冒烟（健康检查、创建/列出/删除书签）与回滚演练（备份 DB 文件 → 变更/删除 → 运行回滚脚本恢复 → 校验数据恢复），记录真实命令/退出码/证据路径到 `.sdlc/evidence/` 与 RELEASE §6。
- G8 `sdlc-governance`：写 REVIEW-20261229-001 质量与结果审计报告，更新 `docs/00-governance/traceability-matrix.md` 17 项为是/不适用并填一致证据，完成 G8 门禁；用 `sdlc-governance` 的 `report` 观测结果可作为附录证据。
- 所有阶段交付物需过机器门禁 + 独立全新上下文 Critic（阶段文档用 `review pack --files` 批量审查；G5 DELIVERY 走 evidence/plan 绑定）。Critic 阻断项必须修复并复检，不得跳过。
- Guard 实操验证（可选但应做）：在独立临时测试目录/试点中验证 `.opencode` guard 拒绝受保护写入或危险命令；不要破坏试点基线。可用插件单测/Node 脚本模拟 OpenCode hook 事件验证，记录到试点日志。
