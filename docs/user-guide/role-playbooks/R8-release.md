# R8 发布负责人角色手册

> **谁该读**：R8 本人，以及参与发布 Go/No-Go 的 R7、R9、R10。
> **读完能做什么**：起草 RELEASE 与 CR、准备发布记录与回滚证据、主持 G7 发布门。
> **下一步**：命令细节见 [cli-reference.md](../cli-reference.md)；评审与签发边界见 [adoption-boundaries.md](../adoption-boundaries.md) §6。

## 可启动 skill

本角色只允许启动下列技能；清单由 `contracts/roles/permissions.json` 派生，禁止手改。

`sdlc-to-release`、`sdlc-grilling`、`sdlc-change-request`。

## 可起草与签发

结论：R8 起草 ITER、RELEASE、CR，只签发 RELEASE；ITER 只能由 R10 签发。

| 动作 | 范围 |
|---|---|
| 可起草 | ITER、RELEASE、CR |
| 可签发 | RELEASE |
| 评审范围 | ITER、RELEASE、RUNBOOK、TP、TR |

## 最短启动路径

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-release --role R8 --actor <actor> --output release
# ITER 文档仍由 R8 起草，但签发只能由 R10 完成
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-release --role R8 --actor <actor> --output iter
node docs/00-governance/scripts/sdlc-gate.cjs review-self --file <RELEASE 路径> --role R8 --actor <actor>
```

## 发布记录必须包含

- 提交哈希、制品 digest、回滚演练结果与监控链接。
- 安全与合规检查结论。
- 依赖与配置变更清单、变更窗口与审批人。

## 关键门禁

| 阶段门 | 主持 | 参加 | 要求 |
|---|---|---|---|
| G7 发布 Go/No-Go | R8 | R9、R10 | 发布范围、回滚方案、监控与合规证据齐备 |
| G8 发布后治理 | R10 | R8、R9 | 发布后 24 小时内完成复盘与记录 |

## 关键约束与常见错误

- rollout、rollback、monitoring 三个章节必须完整，缺失会被 lint 阻断。
- 口径以 `contracts/release/` 与 `sdlc-gate lint` 的 `rule_id` 为准。
- 不得签发 ITER；不得代替 R9 编写运维操作记录。
- 独立评审通过后由非作者人类 `approve`，Agent 不得代签。

## 参考

- 命令、参数与退出码：[cli-reference.md](../cli-reference.md)
- 评审、签发、strict 与 legacy 边界：[adoption-boundaries.md](../adoption-boundaries.md) §6
- 发布契约：`contracts/release/`
