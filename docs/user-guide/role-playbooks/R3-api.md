# R3 API 契约负责人角色手册

## 可启动 skill
`sdlc-to-api`、`sdlc-grilling`、`sdlc-change-request`。

## 可起草/签发
API、CR；签发 API（按契约 `signer_for`）；评审范围 TD、ADR、API、DB。

## 典型启动与门禁

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-api --role R3 --actor <actor> --output api --feature FEAT-XXX
node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/design/<API 路径>.md
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <openapi.yaml>
```

## 关键约束
- API 契约需同时满足 Markdown 规范与 OpenAPI 3.1 骨架的一致性门禁（`API-OPENAPI-PARSE`、`API-CONTRACT-MATCH`、`API-IF-IN-TD`）。
- 遵守响应信封、错误码整数、分页/幂等参数与 `Idempotency-Key` 位置等 `contracts/api/` 约束；禁改信封字段类型或把幂等键放 body。
- 由 R3 以对应 API 租约起草；独立评审后由具备签发角色（R3/R2）的非作者人类 `approve`，Agent 不得代签。
