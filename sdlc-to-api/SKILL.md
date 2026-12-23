---
name: sdlc-to-api
description: 编写符合统一信封、幂等与六位错误码契约的 API 文档与 OpenAPI 3.1 文件，保证 Markdown 表与 YAML 一致、字段 camelCase、接口项已在 TD 登记。当用户要求设计接口或写 OpenAPI 时触发。
version: "2.0.0"
---

# 接口契约编写（API 与 OpenAPI）

> 契约生成（pack 2.0.0 / kit 2.0.0 / 模板 v2.0），硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：
  - 新建/修订 API 文档与 `.openapi.yaml`
  - 定义请求/响应、错误码、分页与幂等
  - 把 TD 接口项落成 OpenAPI
- 不触发：
  - 写业务需求/AC（用 sdlc-to-requirements）
  - 写建表 DDL（用 sdlc-to-database）

## 2. 角色与上下游职责边界

| 维度 | 边界约定 |
|---|---|
| 主责 | 定义 REST API Markdown + OpenAPI 3.1 契约与消息契约 |
| 上游（只读） | 已生效 FEAT 与 TD（`接口项编号` 来自 TD if-registry） |
| 下游接收 | sdlc-implement 后端实现、前端联调与契约测试 |
| 权限红线 | 禁改响应信封字段/类型；禁把 Idempotency-Key 放 body；禁文档与 YAML 方法/路径/operationId 不一致 |
| 状态纪律 | 只写 `draft`/`in_review`；禁手写 `effective`，禁代填评审或签发人。 |

## 3. 上下文装配（唯一入口）

在目标项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-api --feature <FEAT编号>
```

- 运行 `context build` 获取幂等重放语义、接口业务语义 P0 规则与上游切片。
- OpenAPI 文件落位 `docs/design/**/*.openapi.yaml`，门禁自动扫描该目录契约文件。
- 执行前门禁：先读 `docs/standards/AGENTS.md` 与 `agent-collaboration-guideline.md` 明确适用规范；意图、上下文边界或规则冲突不清时停止并上报，不自行豁免。
- P0 上下文覆盖 100%（P0 语义卡全注入，机器 P0 给索引由门禁拦截）；非 P0 按技能相关性打分与预算（默认 1200 token，`--max-tokens` 可调）裁剪，省略 ID 见 `omittedNonP0Ids`。

## 4. 产出契约与模板入口

模板位于 `docs/00-governance/templates/`（Codegen 生成，禁手改生成块）：

| 类型 | 模板文件 | 文件名正则 | 落位目录 | 必填字段 |
|---|---|---|---|---|
| API | api-doc-template.md | `^[a-z0-9]+-api-\d{3}-[a-z0-9-]+\.md$` | docs/design/ | 关联接口项、所属技术方案 |

**硬约束要点**：
- 信封字段：`code`(integer)、`message`(string)、`data`(object|null)、`traceId`(string)；`code` 为 integer（成功 0，业务错为六位整数，正则 `^(0|[1-9]\d{5})$`）；`data` 必须是 `object|null`。
- 路径：对外 REST 路径必须以 /v<版本号>/ 开头（如 /v1/cards/{cardNo}/freeze），资源名使用小写复数名词，禁止 /api/v1 双重前缀。（正则 `^/v\d+(/[a-z0-9-]+|/\{[a-zA-Z][a-zA-Z0-9]*\})+$`）；字段命名 `camelCase`。
- 幂等：POST/PUT/PATCH/DELETE 非豁免路径须在 OpenAPI 声明 header `Idempotency-Key`（`required: true`）和 2xx 响应头 `Idempotent-Replay`；同键同参返回首次状态码/响应体并带 `Idempotent-Replay: true`，同键异参报幂等参数不一致码；HTTP 409 仅用于并发/状态冲突，严禁表示幂等重放成功。豁免词：login、logout、captcha、refresh-token、callback。
- 一致性（`API-CONTRACT-MATCH` / `API-IF-IN-TD`）：API 文档「文件」列指向 `.openapi.yaml`（如 `docs/design/auth/auth-api-001-card.openapi.yaml`），表内方法+路径+operationId 与 YAML 一致；错误码列只能是 `0` 或已注册六位整数；`接口项编号` 同时写入 `关联接口项` 字段。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <API 文档路径> --openapi <对应 .openapi.yaml>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
```

- **退出码**：0=通过；1=违规（按 `rule_id` 修复）；2=环境/参数错（0 文档、未初始化 kit、未知参数、Node<20）；3=需后续动作（升级未迁移、基线被篡改）。
- **版本锁**：`lint` 校验 `kit-manifest.json` 与门禁版本一致，不一致报 `INSTALL-VERSION-LOCK`（exit 2），须先升级 kit。
- **规范符合性 review（必须执行）**：逐项核对适用规范，证据等级：实测/推断/猜测（未执行不得写通过）。
- **改动清单与漂移检查（必须执行）**：输出与交接须列出新增/修改/删除文件清单，核对改动落实且无漂移、引用与 Git 状态一致。

隔离 Critic 评审与真人签发（唯一合法生效链）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs review-pack --file <文档路径> --mode independent --reviewer <独立模型标识>
# 未参与起草的独立 Critic 只读评审包（不含作者自辩段）输出 critic-result.json
node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <文档路径> --report <critic-result.json>
node docs/00-governance/scripts/sdlc-gate.cjs approve --file <文档路径> --signer <.sdlc/owners.yaml登记的姓名或id>
```

- Critic JSON `verdict` 仅 `pass`/`fail`/`unknown` 且须带合法 `rule_id`；`review-submit` 由脚本重算结论（任一 P0 fail、任一 unknown 或无有效已批准例外的 P1 fail → 「不通过」；仅带有效已批准例外的 P1 fail → 「有条件通过」；全 pass → 「通过」），不信模型自报 verdict_summary。Rubric：SEM-FR-AC-SUFFICIENCY、SEM-AC-SCOPE-NO-CREEP、SEM-BR-CONSISTENCY-MATRIX、SEM-OPEN-ISSUE-HONESTY、SEM-API-MEANING、SEM-FEAT-DEP-DIRECTION（另加角色规则 SEM-ROLE-REGISTRY）。
- 禁止作者 `self-review` 冒充 `independent`；`approve` 七步校验真人白名单（非角色代码、非作者本人）、门禁 0 error、独立报告与正文哈希绑定后写入 `approval`。
- 生效后改动正文即报 `GATE-EFFECTIVE-TAMPERED`；直接上游实质变更触发下游 `UPSTREAM-STALE`，须走 CR/重评重签。
