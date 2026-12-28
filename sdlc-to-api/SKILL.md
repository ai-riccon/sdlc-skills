---
name: sdlc-to-api
description: 编写统一信封/幂等/六位错误码的 API 文档与 OpenAPI 3.1：Markdown 与 YAML 一致、camelCase、接口项在 TD 登记。写接口时触发；不写需求与表结构。
version: "4.0.0"
---

# 接口契约编写（API 与 OpenAPI）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：新建或修订 API 文档与 `.openapi.yaml`；定义请求/响应、错误码、分页与幂等语义；把 TD 接口项落成 OpenAPI 契约。
- 不触发：写业务需求或 AC（用 sdlc-to-requirements）；写建表 DDL（用 sdlc-to-database）。
- 触发者：任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：FEAT/TD（`关联接口项` 必须来自 if-registry）与安全约束。
- 交付物：API 文档（api-doc-template.md）与同目录 OpenAPI 3.1 契约文件。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - API：`docs/00-governance/templates/api-doc-template.md`（`docs/design/`；编号 `API-[A-Z][A-Z0-9]{1,15}-\d{3}`；必填：关联接口项、所属技术方案）
- **必读规范（先实际读取 `docs/standards/<名>-standard.md`；缺失或未读即停）**：api-design、technical-design、secure-development；契约入口 `contracts/`。

**接口硬约束**：
- 外层信封：`code`(integer)、`message`(string)、`data`(object|null)、`traceId`(string)；成功 `code=0`，业务错误码符合 `^(0|[1-9]\d{5})$`，`data` 可为 null；禁用别名 `trace_id`、`requestId`、`x-request-id`。
- 路径符合 `^/v\d+(/[a-z0-9-]+|/\{[a-zA-Z][a-zA-Z0-9]*\})+$`，字段命名 `camelCase`；禁止 `/api/v1` 双前缀与 snake_case 字段；分页用 `pageNum`/`pageSize`。
- 幂等：POST/PUT/PATCH/DELETE 非豁免路径在 OpenAPI 声明 `Idempotency-Key`（header，required: true）与 2xx `Idempotent-Replay`；同键同参返回首次状态码与响应体并带 `Idempotent-Replay: true`；HTTP 409 仅表示冲突，不表示幂等重放成功；豁免关键字：login、logout、captcha、refresh-token、callback。
- 文档与 `.openapi.yaml` 的方法/路径/operationId/错误码一致；金额以最小货币单位整数传递。
- 已定稿并提交的 API 文档不得原地改写：无冲突新增只建新文档/新编号且原文档不变；冲突或已实现变更走 `sdlc-change-request` 产出替代版本（新文件名+原文档归档 docs/.archive/YYYYMMDD/原相对路径+change-map 变更标注表），`LINEAGE-ARCHIVE-TRACE` 清零。
- 目录按 docs/README.md 子文件夹策略落位 docs/design/<domain>/[<service>/] 与 TD 同目录，`.openapi.yaml` 同目录；归档镜像原路径。
- **上游缺口处理**：FEAT/TD/DB 契约缺口须先按 sdlc-change-request 发起 CR 并加载对应上游 skill（sdlc-to-requirements/sdlc-to-tech-design/sdlc-to-database）修订、过上游门禁与独立 Critic 后再写 API；不得直接改上游或只在本层补造契约。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「G1 FEAT 与 G2 TD/ADR（`stage-check --phase G2` 前置通过、接口项已登记）、开放问题关闭、sdlc-grilling 澄清完成」、上游 stage-check 通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS；未关闭须停下向用户提问澄清回填，不得带未关闭问题继续或交付）、模板/契约/规范齐备；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；补齐后提示已解锁：API 完成且 `stage-check --phase G2` 通过，解锁 sdlc-to-uiux（字段/错误码）、sdlc-to-testing 与 sdlc-to-tasks。

**强制澄清前置（grilling）**：先调用 skill 工具加载并真实执行 `sdlc-grilling`，向用户提问并记录答复，落盘 `.sdlc/grilling/`，回填开放问题结论/状态（已关闭/已解决/已确认/不适用）后方可写文档；未答复前禁写文档，未关闭开放问题不得交付或进入下一阶段。

1. 人类触发；本 skill 用 `node`/`pwsh` 执行脚本、门禁与修复循环。
2. 禁编造编号、引用、测试结果或证据；不明确处向用户确认并回填开放问题，未关闭不交付。
3. 产出或修改后运行门禁与独立 Critic（记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <API 文档路径> --openapi <对应 .openapi.yaml>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G2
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
