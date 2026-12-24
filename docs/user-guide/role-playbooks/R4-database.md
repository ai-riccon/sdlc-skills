# R4 数据库设计负责人角色手册

## 可启动 skill
`sdlc-to-database`、`sdlc-grilling`、`sdlc-change-request`。

## 可起草/签发
DB、CR；签发 DB（按契约 `signer_for`）；评审范围 TD、ADR、API、DB。

## 典型启动与门禁

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-database --role R4 --actor <actor> --output db --feature FEAT-XXX
node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/design/<DB 路径>.md
```

## 关键约束
- 金额/货币默认以最小货币单位 `BIGINT` 建模（分）；使用 `DECIMAL` 必须按 ADR 记录理由并获 R2/R4 批准（`DB-MONEY` 类规则）。
- 不可变式数据与逻辑删除、唯一索引、并发/事务边界遵循 `contracts/db/` 与 `mysql-database-design-standard.md`；禁使用已废弃表前缀或裸 `is_deleted` 逻辑删除唯一索引。
- 由 R4 以 DB 租约起草；独立评审后由授权角色（R4/R2）非作者人类 `approve`，Agent 不得代签。
