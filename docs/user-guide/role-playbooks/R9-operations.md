# R9 运维负责人角色手册

> **谁该读**：R9 本人，以及参与发布后治理的 R8、R10。
> **读完能做什么**：起草 RUNBOOK、INCIDENT、SECURITY 与 CR，完成监控、演练与事故复盘。
> **下一步**：命令细节见 [cli-reference.md](../cli-reference.md)；评审与签发边界见 [adoption-boundaries.md](../adoption-boundaries.md) §6。

## 可启动 skill

本角色只允许启动下列技能；清单由 `contracts/roles/permissions.json` 派生，禁止手改。

`sdlc-to-operations`、`sdlc-grilling`、`sdlc-change-request`。

## 可起草与签发

结论：R9 起草运维与事故文档，签发 RUNBOOK 与 INCIDENT；ITER 与 RELEASE 不由 R9 签发。

| 动作 | 范围 |
|---|---|
| 可起草 | RUNBOOK、INCIDENT、SECURITY、CR |
| 可签发 | RUNBOOK、INCIDENT |
| 评审范围 | ITER、RELEASE、RUNBOOK、INCIDENT、SECURITY |

## 最短启动路径

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-operations --role R9 --actor <actor> --output runbook
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-operations --role R9 --actor <actor> --output incident
node docs/00-governance/scripts/sdlc-gate.cjs review-self --file <RUNBOOK 路径> --role R9 --actor <actor>
```

## 运维文档必须包含

- 监控指标与告警阈值、值班与升级路径。
- 恢复步骤与回滚方式，演练记录。
- 变更记录与配置漂移说明。
- INCIDENT 需要时间线与复盘结论。

## 关键门禁

- G8 发布后治理在发布后 24 小时内完成；SLA 与 SLO 证据由 R9 提供。

## 关键约束与常见错误

- 恢复步骤必须可回滚；缺 rollback 或 escalation 章节会被 lint 阻断。
- 不得签发 ITER 或 RELEASE。
- INCIDENT 需由 R9 或 R10 的非作者人类签发；Agent 不得代签。

## 参考

- 命令、参数与退出码：[cli-reference.md](../cli-reference.md)
- 评审、签发、strict 与 legacy 边界：[adoption-boundaries.md](../adoption-boundaries.md) §6
- 角色权限唯一事实源：`contracts/roles/permissions.json`
