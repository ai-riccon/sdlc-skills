# R4 数据库设计负责人角色手册

> **谁该读**：R4 本人，以及依赖数据模型的 R2、R3、R6。
> **读完能做什么**：启动 DB 文档、避开金额与逻辑删除的常见违规、知道签发由谁做。
> **下一步**：命令细节见 [cli-reference.md](../cli-reference.md)；评审与签发边界见 [adoption-boundaries.md](../adoption-boundaries.md) §6。

## 可启动 skill

本角色只允许启动下列技能；清单由 `contracts/roles/permissions.json` 派生，禁止手改。

`sdlc-to-database`、`sdlc-grilling`、`sdlc-change-request`。

## 可起草与签发

结论：R4 起草并可签发 DB；评审范围限于架构、接口与数据文档。

| 动作 | 范围 |
|---|---|
| 可起草 | DB、CR |
| 可签发 | DB（按契约 `signer_for`） |
| 评审范围 | TD、ADR、API、DB |

## 最短启动路径

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-database --role R4 --actor <actor> --output db --feature FEAT-XXX
node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/design/<DB 路径>.md
```

## 关键约束与常见错误

- 金额与货币默认用最小货币单位 `BIGINT`（分）建模；改用 `DECIMAL` 必须按 ADR 记录理由并获 R2 或 R4 批准。
- 相关规则为 `DB-MONEY` 类规则；违反会被 lint 阻断。
- 不可变式数据、逻辑删除、唯一索引、并发与事务边界按 `contracts/db/` 与 `mysql-database-design-standard.md` 执行。
- 禁止使用已废弃表前缀；禁止用裸 `is_deleted` 做逻辑删除唯一索引。
- 由 R4 以 DB 租约起草；独立评审后由授权角色（R4 或 R2）的非作者人类 `approve`，Agent 不得代签。

## 参考

- 命令、参数与退出码：[cli-reference.md](../cli-reference.md)
- 评审、签发、strict 与 legacy 边界：[adoption-boundaries.md](../adoption-boundaries.md) §6
- 数据契约与规范：`contracts/db/`、`mysql-database-design-standard.md`
