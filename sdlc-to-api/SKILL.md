---
name: sdlc-to-api
description: 编写统一信封/幂等/六位错误码的 API 文档与 OpenAPI 3.1：Markdown 与 YAML 一致、camelCase、接口项在 TD 登记。写接口时触发；不写需求与表结构。
version: "4.1.0"
---

# 接口契约编写（API 与 OpenAPI）

> pack 4.1.0 / kit 4.1.0 / 模板 v4.0；契约 `contracts/`；门禁 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：新建或修订 API 文档与 `.openapi.yaml`；定义请求/响应、错误码、分页与幂等语义；把 TD 接口项落成 OpenAPI 契约。
- 不触发：写业务需求或 AC（用 sdlc-to-requirements）；写建表 DDL（用 sdlc-to-database）。
- 任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：FEAT/TD（`关联接口项` 必须来自 if-registry）与安全约束。
- 交付物：API 文档（api-doc-template.md）与同目录 OpenAPI 3.1 契约文件。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - API：`docs/00-governance/templates/api-doc-template.md`（`docs/design/`；编号 `API-[A-Z][A-Z0-9]{1,15}-\d{3}`；必填：关联接口项、所属技术方案）
- **必读规范（先实际读取 `docs/standards/<名>-standard.md`）**：按 `docs/standards/AGENTS.md` 任务类型映射只读适用规范与章节（不整篇加载），核心强制条款不得跳过，缺失或未读适用章节即停。候选规范：api-design、technical-design、secure-development；契约入口 `contracts/`。

**接口硬约束**：
- 外层信封：`code`(integer)、`message`(string)、`data`(object|null)、`traceId`(string)；成功 `code=0`，业务错误码符合 `^(0|[1-9]\d{5})$`，`data` 可为 null；禁用别名 `trace_id`、`requestId`、`x-request-id`。
- 路径符合 `^/v\d+(/[a-z0-9-]+|/\{[a-zA-Z][a-zA-Z0-9]*\})+$`，字段命名 `camelCase`；禁止 `/api/v1` 双前缀与 snake_case 字段；分页用 `pageNum`/`pageSize`。
- 幂等：POST/PUT/PATCH/DELETE 非豁免路径在 OpenAPI 声明 `Idempotency-Key`（header，required: true）与 2xx `Idempotent-Replay`；同键同参返回首次状态码与响应体并带 `Idempotent-Replay: true`；HTTP 409 仅表示冲突，不表示幂等重放成功；豁免关键字：login、logout、captcha、refresh-token、callback。
- 文档与 `.openapi.yaml` 的方法/路径/operationId/错误码一致；金额以最小货币单位整数传递。
- 已定稿并提交的 API 文档不得原地改写：无冲突新增只建新文档/新编号且原文档不变；冲突或已实现变更走 `sdlc-change-request` 产出替代版本（新文件名；原文档与 OpenAPI 用 `archive` 命令原样归档 docs/.archive/YYYYMMDD/原相对路径；change-map 变更标注表），`LINEAGE-ARCHIVE-TRACE` 清零。
- 目录按 docs/README.md 子文件夹策略落位 docs/design/<domain>/[<service>/] 与 TD 同目录，`.openapi.yaml` 同目录；归档镜像原路径。
- **上游缺口处理**：FEAT/TD/DB 契约缺口须先按 sdlc-change-request 发起 CR 并加载对应上游 skill（sdlc-to-requirements/sdlc-to-tech-design/sdlc-to-database）修订、过上游门禁与独立 Critic 后再写 API；不得直接改上游或只在本层补造契约。

## 3. 工作方式

**上游/上下文门禁**：核对「G1 FEAT 与 G2 TD/ADR（`stage-check --phase G2` 前置通过、接口项已登记）、开放问题关闭、sdlc-grilling 澄清完成」、stage-check 通过、开放问题关闭（STAGE-OPEN-QUESTIONS）、模板/契约/规范齐备；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；解锁：API 完成且 `stage-check --phase G2` 通过，解锁 sdlc-to-uiux（字段/错误码）、sdlc-to-testing 与 sdlc-to-tasks。

**强制澄清前置（grilling）**：先调用 skill 工具加载并真实执行 `sdlc-grilling`，向用户提问并记录答复落盘 `.sdlc/grilling/`，回填开放问题结论/状态（已关闭/已解决/已确认/不适用）后方可写文档；未答复前禁写文档，未关闭开放问题不得交付或进入下一阶段。

人类触发后本 skill 用 `node`/`pwsh` 自动执行脚本、门禁与修复循环；禁编造编号/引用/测试结果/证据，不明确处向用户确认并回填开放问题；产出/修改后运行门禁与独立 Critic（记退出码）：

```pwsh
$GATE = "docs/00-governance/scripts/sdlc-gate.cjs"
node $GATE lint --path <API 文档路径> --openapi <对应 .openapi.yaml>
node $GATE trace --repo-root .
node $GATE stage-check --phase G2
node $GATE archive --file <原文档或 OpenAPI 路径> --date YYYYMMDD
```

- 命令块为 PowerShell 7；bash 下把首行 `$GATE` 改为 `GATE`。
- Critic：`review pack --file <交付物> --json`（批量 `--files` 出 `critic-report-bundle/v1`）取材料；`--author-session` pack 仅标注、submit 强制；交只读新子会话按 `contracts/review/review.json` 出 `critic-report/v1`/bundle（含 `critic_session`/`standards_checked`，DELIVERY 加 `verification_runs`，可含 `coverage`），prompt 用仓库相对路径、报告写 `.sdlc/review-packs/`；`review submit` 记入 `.sdlc/reviews/<hash16>.json`（`coverage` 写入并计哈希链）；每轮新建会话，不得复用上一轮会话上下文。
- 预算（每周期）：1 轮全量 + ≤1 次复检（`review pack --recheck`）；修复引入新阻断可级联 1 次（总≤3）；无效提交不计，通过/新版本/CR 重置；超限停报、禁写通过；`stage-check` 核对本阶段交付物 `.sdlc/reviews` 通过记录（缺/过期/阻断即阻断；TASKLIST 活文档除外）。
- 文档简洁：只写本层决策/契约/可验证内容，不复述上游/重复表。
- trace：维护 `docs/00-governance/traceability-matrix.md` 17 项按阶段填「是/不适用」+证据（未到填不适用+依据），主表/证据行完整；G1–G4 仅缺 TC/JUnit 的 `TRACE-COVERAGE-JUNIT` 可 exit 1，其余清零；G5 起 TC↔AC↔JUnit 清零。
- 质量优先：门禁或 Critic 报错须修复；不得改门禁/契约/模板、删失败测试或伪造证据。

## 4. 交付与自检

- 交付：改动摘要、命令/退出码、证据与等级（实测/静态核验/未验证）、遗留与下一步；阻断修复复检通过后结束；超限或无法完成如实报告；未执行不得写通过；生成物不得手改。
