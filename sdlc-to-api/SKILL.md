---
name: sdlc-to-api
description: 编写统一信封/幂等/六位错误码的 API 文档与 OpenAPI 3.1：Markdown 与 YAML 一致、camelCase、接口项在 TD 登记。写接口时触发；不写需求/DDL。
version: "2.1.3"
---

# 接口契约编写（API 与 OpenAPI）

> 契约生成 pack 2.1.3/kit 2.1.3/模板 v2.1；硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：新建/修订 API 文档与 `.openapi.yaml`；定义请求/响应、错误码、分页与幂等；把 TD 接口项落成 OpenAPI。
- 不触发：写业务需求/AC（用 sdlc-to-requirements）；写建表 DDL（用 sdlc-to-database）。

## 2. 角色与上下游职责边界

- 主责：定义 REST API + OpenAPI 3.1 与消息契约
- 启动授权：仅 R3 可在新会话执行本技能；角色权限唯一事实源为 `contracts/roles/permissions.json`，越权由 `context build` 拒绝并零写盘。
- 上游：已生效 FEAT/TD（`接口项编号` 来自 if-registry）
- 下游：后端实现/前端联调/契约测试（sdlc-implement）
- 红线：禁改信封字段/类型、Idempotency-Key 放 body、文档与 YAML 不一致
- 状态：只写 `draft`（`in_review` 由 `review-submit` 写入）；禁手写 `effective`、代签、改头部摘要行。

## 3. 上下文装配（唯一入口）

项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-api --role R3 --feature <FEAT编号>
```

- `context build` 获取接口 P0 与上游；OpenAPI 落位 `docs/design/**/*.openapi.yaml` 自动扫描。
- **必读 references**：`references/domain-guide.md`、`references/grilling-questions.md`（先读相关章节）。
- P0 全注入；非 P0 按相关性在 1200 token 内裁剪（`--max-tokens` 调，省略见 `omittedNonP0Ids`）。

**执行前门禁（任一不通过仅报阻断原因与待澄清问题，不写文件）**：
- **意图范围**：操作/目标/范围不明先只读排查，唯一可推断时列依据并**请用户确认后才写**；多候选或无法推断即停；**不明确不写文件**。
- **冲突阶段**：核对编号/路径/状态/归属与上游生效；已生效目标先判阶段（开发前/开发中/验收后），矛盾即停，不默认开发前；下游不改上游，变更走 CR。
- **规范上下文**：先读 `docs/standards/AGENTS.md` 与必读 `references/`，确认初始化并核对上游；不足或上游未生效即停列缺口，**禁编造/推测**。
- **澄清前置（内联）**：按 sdlc-grilling 与 `references/grilling-questions.md` 分轮澄清给推荐结论，确认后写；无需先启动 sdlc-grilling，未决项记开放问题。

## 4. 产出契约与模板入口

模板在 `docs/00-governance/templates/`（Codegen 生成，禁手改）：

- API：`api-doc-template.md`（`^[a-z0-9]+-api-\d{3}-[a-z0-9-]+\.md$`；docs/design/；必填：关联接口项、所属技术方案）

**硬约束要点**：
- 信封：`code`(integer)、`message`(string)、`data`(object|null)、`traceId`(string)；成功 code=0，业务错六位（`^(0|[1-9]\d{5})$`）；`data` 为 `object|null`。
- 路径：REST 路径须以 `/v<版本号>/` 开头（如 `/v1/cards/{cardNo}/freeze`），资源用小写复数名词，禁 `/api/v1` 双前缀；字段 `camelCase`。
- 幂等：POST/PUT/PATCH/DELETE 非豁免路径 OpenAPI 声明 `Idempotency-Key`（header `required: true`）与 2xx `Idempotent-Replay`；同键同参返回首次状态码/体且 `Idempotent-Replay: true`，同键异参报幂等参数不一致码；HTTP 409 仅用于并发/状态冲突，严禁表示幂等重放成功。豁免：login、logout、captcha、refresh-token、callback。
- 一致性（`API-CONTRACT-MATCH`/`API-IF-IN-TD`）：「文件」指向 `.openapi.yaml`，方法+路径+operationId 与 YAML 一致；错误码列仅 `0` 或已注册六位；`接口项编号` 须 TD 登记且写入 `关联接口项`。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <API 文档路径> --openapi <对应 .openapi.yaml>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
```

- **退出码**：0 通过；1 规则违规；2 环境/参数/版本锁（`INSTALL-VERSION-LOCK` 升 kit）或未知参数；3 待后续动作（迁移确认等）。
- **执行后自检与规范 review（必做）**：跑完门禁，记录命令/退出码/证据等级（实测/推断/猜测）；对照开工前规范条款、模板与 `references/` 清单逐项判定「符合/不适用/存在例外」+条款号+证据；「必须」不符先修正，否则例外登记并停交接；未执行禁写通过。
- **改动清单与漂移检查（必做）**：列出新增/修改/删除文件及摘要，核对已落实、位置正确、无冲突/重复/遗漏，文档/脚本/版本/测试/引用一致；涉 Git/发布核对工作区/提交/远端；漂移如实说明并处理，未处理列待处理并停交接，**不得称已完成**。
- **交付**：状态动作、改动清单与漂移结论、自检退出码、评审要点、待确认项、下一步（独立评审→真人 `approve`）；不得改 `effective`/代签/改评审结论。

隔离评审、整改与真人签发闭环见 §6（仅 API 走 approve，其他类型拒绝且零写盘）。

## 6. 独立评审

1. `review-self --file <路径> --role <角色>`：自检（不替代独立评审）。
2. `review-prepare --file <路径> --skill <技能> --role <角色>`：runner 隔离可验证才自动派发新会话子 Agent，否则停下交人类按 `review-prompt.md` 派发。
3. `review-submit --file <路径> --report <结果> --role <角色>`：不通过按 findings 整改重评，3 轮 `REVIEW-ROUND-LIMIT` 升级 R2/R10；目标变更 `REVIEW-RESULT-STALE`。
4. accept 后 `review-card` 生成终审卡，非作者且具签发角色的人类 `approve`（高风险加核验/双签）。
