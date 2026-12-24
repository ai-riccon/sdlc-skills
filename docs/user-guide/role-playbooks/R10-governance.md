# R10 治理负责人角色手册

## 可启动 skill
`sdlc-governance`、`sdlc-install`、`sdlc-grilling`、`sdlc-change-request`。

## 职责
- 维护角色权限契约与 `.sdlc/actors.yaml`、`runners.yaml`、`config.yaml`；审批 R10 紧急例外并自动生成补偿评审 TASK。
- 主持 G0/G8 治理评审与发布 Go/No-Go 决策；确认人类可读性试点与返工基线。
- 签批紧急例外使用人类私钥：`exception-payload` → 离线签名 → `exception create --signature ...`；≤7 天、到期必须补偿评审，Agent 环境调用被 `EXCEPTION-AGENT-FORBIDDEN` 拒绝。

## 关键命令

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs exception-payload --file docs/change-requests/cr-xxx.md --actor licon --expires 2026-12-31 --compensating-review TASK-COMP-01 --reason "P0 线上阻断"
node docs/00-governance/scripts/sdlc-gate.cjs exception create --file docs/change-requests/cr-xxx.md --actor licon --expires 2026-12-31 --compensating-review TASK-COMP-01 --reason "P0 线上阻断" --signature <sig>
node docs/00-governance/scripts/sdlc-gate.cjs audit verify
node docs/00-governance/scripts/sdlc-gate.cjs metrics --write
node docs/00-governance/scripts/sdlc-gate.cjs reflow
```

## 边界
- R10 不得代替 R1–R9 起草并签发其负责文档以绕过作者/签者分离。
- 返工 1/100 仅当 `claimedRework100xSupported=true`（冻结 measured 基线、Wilson 上限达标、样本功效、盲审一致）才可对外宣称。