# R3 API 契约负责人角色手册

> **谁该读**：R3 本人，以及依赖 API 契约的 R2、R4、R5、R6。
> **读完能做什么**：启动 API 文档、通过 Markdown 与 OpenAPI 一致性门禁、知道签发由谁做。
> **下一步**：命令细节见 [cli-reference.md](../cli-reference.md)；评审与签发边界见 [adoption-boundaries.md](../adoption-boundaries.md) §6。

## 可启动 skill

本角色只允许启动下列技能；清单由 `contracts/roles/permissions.json` 派生，禁止手改。

`sdlc-to-api`、`sdlc-grilling`、`sdlc-change-request`。

## 可起草与签发

结论：R3 起草并可签发 API；跨域评审只覆盖架构与数据相关文档。

| 动作 | 范围 |
|---|---|
| 可起草 | API、CR |
| 可签发 | API（按契约 `signer_for`） |
| 评审范围 | TD、ADR、API、DB |

## 最短启动路径

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-api --role R3 --actor <actor> --output api --feature FEAT-XXX
node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/design/<API 路径>.md
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <openapi.yaml>
```

## 关键约束与常见错误

- API 契约必须同时通过 Markdown 规范与 OpenAPI 3.1 骨架的一致性门禁。
- 相关规则：`API-OPENAPI-PARSE`（可解析）、`API-CONTRACT-MATCH`（与 Markdown 一致）、`API-IF-IN-TD`（接口在 TD 中有出处）。
- 响应信封、错误码整数、分页与幂等参数、`Idempotency-Key` 位置按 `contracts/api/` 执行。
- 禁止改信封字段类型，禁止把幂等键放进 body；违反会被 lint 阻断。
- 由 R3 以 API 租约起草；独立评审后由具备签发角色的非作者人类（R3 或 R2）`approve`，Agent 不得代签。

## 参考

- 命令、参数与退出码：[cli-reference.md](../cli-reference.md)
- 评审、签发、strict 与 legacy 边界：[adoption-boundaries.md](../adoption-boundaries.md) §6
- API 契约约束：`contracts/api/`
