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

1. 人类只负责触发本 skill、提供业务信息与确认决策；本 skill 直接使用 `node` / `pwsh` 执行脚本与门禁，自动化完成检查与修复循环。
2. 编写或修改前先核对上游文档、模板与契约；禁止编造编号、引用、测试结果或证据；不明确处向用户确认或记入开放问题。
3. 产出或修改后运行正确性门禁（按需选择命令，均记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <API 文档路径> --openapi <对应 .openapi.yaml>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G2
```

- 自动独立 Critic：对交付物或代码变更派生只读、全新上下文的 Critic 子会话，只审查正确性（内容、一致性、可测性、可追溯、安全、测试证据与代码缺陷）；按 findings 修复全部阻断问题并复检。Critic 不修改文件，由本 skill 自动触发并直接读取结论，无需用户额外操作。
- 质量优先：门禁或 Critic 报错必须定位修复；不得通过修改门禁、契约、模板生成物、删除失败测试或伪造证据使检查通过。

## 4. 交付与自检

- 交付内容：改动文件与摘要、执行过的命令及退出码、证据路径与证据等级（实测 / 静态核验 / 未验证）、遗留问题与下一步。
- 未实际执行的检查不得写为通过；不得宣称流程性签发或流程已完成；模板与契约的生成物不得手改。
- 全部阻断问题修复并复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
