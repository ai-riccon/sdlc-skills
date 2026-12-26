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
- 触发者：任何人或 Agent 在需要时直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：FEAT/TD（`关联接口项` 必须来自 if-registry）与安全约束。
- 交付物：API 文档（api-doc-template.md）与同目录 OpenAPI 3.1 契约文件。
- 模板入口（`docs/00-governance/templates/` 下由 Codegen 生成，禁止手改）：
  - API：`docs/00-governance/templates/api-doc-template.md`（落位 `docs/design/`；文件名 `^[a-z0-9]+-api-\d{3}-[a-z0-9-]+\.md$`；编号 `API-[A-Z][A-Z0-9]{1,15}-\d{3}`；必填：关联接口项、所属技术方案）
- 契约与规范入口：`contracts/docs/types.json`、`contracts/docs/section-specs.json`、`contracts/conventions/id-patterns.json`、`contracts/api/contract.json`、`contracts/db/database.json`、`contracts/uiux/states.json`、`contracts/security/p0-overrides.json`、`contracts/security/secrets.json`、`contracts/grilling/questions.json`、`docs/standards/`（按领域）。

**接口硬约束**：
- 外层信封：`code`(integer)、`message`(string)、`data`(object|null)、`traceId`(string)；成功 `code=0`，业务错误码符合 `^(0|[1-9]\d{5})$`，`data` 可为 null；禁用别名 `trace_id`、`requestId`、`x-request-id`。
- 路径符合 `^/v\d+(/[a-z0-9-]+|/\{[a-zA-Z][a-zA-Z0-9]*\})+$`，字段命名 `camelCase`；禁止 `/api/v1` 双前缀与 snake_case 字段；分页用 `pageNum`/`pageSize`。
- 幂等：POST/PUT/PATCH/DELETE 非豁免路径在 OpenAPI 声明 `Idempotency-Key`（header，required: true）与 2xx `Idempotent-Replay`；同键同参返回首次状态码与响应体并带 `Idempotent-Replay: true`；HTTP 409 仅表示冲突，不表示幂等重放成功；豁免关键字：login、logout、captcha、refresh-token、callback。
- 文档与 `.openapi.yaml` 的方法/路径/operationId/错误码一致；金额以最小货币单位整数传递。

## 3. 工作方式

1. 人类负责触发本 skill、提供业务信息与确认决策；本 skill 直接用 `node` / `pwsh` 执行脚本、门禁与修复循环。
2. 编写或修改前核对上游、模板与契约；禁止编造编号、引用、测试结果或证据；不明确处向用户确认或记入开放问题。
3. 产出或修改后运行正确性门禁与独立 Critic 命令（按需选择，均记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <API 文档路径> --openapi <对应 .openapi.yaml>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G2
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <交付物路径> --json
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <交付物路径> --report <critic-report.json>
```

- 自动独立 Critic（单轮）：用 `review pack --file <交付物路径> --json` 取 target_hash/6 维度/内容，交只读、新上下文 Critic 子会话按 `contracts/review/review.json` 输出 `critic-report/v1` JSON（findings 含 severity/summary/evidence/suggestion），只报正确性问题，不逐字挑剔；再 `review submit --file <交付物路径> --report <critic-report.json>` 校验并记录 `.sdlc/reviews/<hash16>.json`。
- 阻断（blocker/major）必须修复，修复后重新 pack+submit 验证（可对原 findings 做 1 次针对性复检）；无阻断直接通过；每个交付物最多 1 轮独立 Critic（+至多 1 次复检），禁止无上限新开轮次；G5 `stage-check` 需 DELIVERY 的 `.sdlc/reviews` 通过记录，文档类交付物同样走该流程留证。
- 文档简洁聚焦：只写本层决策/契约/可验证内容，不复述上游全文与重复表格，不添加无消费者章节（保留模板必需章节与全部交付物要求）。
- trace 指引：维护 `docs/00-governance/traceability-matrix.md`（17 项结论为「是/不适用」并有依据、主表/证据行完整；可委派 sdlc-governance），按阶段解释：G1–G4 尚无 JUnit（或早期无 TC）时 `TRACE-COVERAGE-JUNIT` 覆盖项 exit 1 属预期，如实报告不阻断；G5 起 TC↔AC↔JUnit 映射必须清零。
- 质量优先：门禁或 Critic 报错必须修复；不得修改门禁、契约、模板生成物、删除失败测试或伪造证据。

## 4. 交付与自检

- 交付内容：改动与摘要、已执行命令及退出码、证据路径与证据等级（实测 / 静态核验 / 未验证）、遗留问题与下一步。
- 未实际执行的检查不得写为通过；不得宣称流程性签发或流程已完成；模板与契约生成物不得手改。
- 全部阻断问题修复并复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
