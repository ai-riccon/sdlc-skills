# R9 运维与安全负责人角色手册

## 可启动 skill
`sdlc-to-operations`、`sdlc-grilling`、`sdlc-change-request`。

## 可起草/签发
RUNBOOK、INCIDENT、SECURITY、CR；签发 RUNBOOK、INCIDENT、SECURITY；评审范围 TD、ADR、RELEASE、RUNBOOK、INCIDENT、SECURITY。

## 典型启动与门禁

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-operations --role R9 --actor <actor> --output runbook
node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/operations/<RUNBOOK 路径>.md
node docs/00-governance/scripts/sdlc-gate.cjs lint --rules SEC-CRED-SCAN,SEC-MCP-ISOLATION
```

## 关键约束
- 值班手册、事故复盘与安全设计需可执行、可回溯（命令/阈值/回滚/告警负责人）；凭据扫描（`SEC-CRED-SCAN`）与外部 MCP 隔离（`SEC-MCP-ISOLATION`）必须 0 error。
- 生产变更/发布由 R9 确认；事故与安全事件按状态机与逃逸归因门禁登记，关闭须有补偿/回流证据（48h SLA）。
- 由 R9 以对应输出租约起草；独立评审后由非作者授权人类（R9/R10）`approve`；Agent 不得代签或绕过生产变更审批。
