# R8 发布负责人角色手册

## 可启动 skill
`sdlc-to-release`、`sdlc-grilling`、`sdlc-change-request`。

## 可起草/签发
RELEASE、CR；RELEASE 可由 R8 或 R10 非作者签发（双签为组织可选，非机器强制）；评审范围 TP、TR、RELEASE、RUNBOOK、ITER。

## 典型启动与门禁

```powershell
# R8 仅可生成 RELEASE 输出；ITER 由 R10 使用 --output iter 生成
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-release --role R8 --actor <actor> --output release
node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/project/<RELEASE 路径>.md
node docs/00-governance/scripts/sdlc-gate.cjs pre-release
```

## 关键约束
- G7 发布门（`G7-Review 发布 Go/No-Go`）要求：已生效且准出通过的 TR、无未结清阻塞 CR、G6 handoff 有效；R8 主持、R10 决策、R9 确认生产变更/安全。
- 未通过测试准出或安全/发布证据缺失时不得放行；发布计划必须包含灰度/回滚/监控与责任人。
- 由 R8 以 RELEASE 租约起草；独立评审后由非作者授权人类（R8 或 R10）`approve`（双签为组织可选，非机器强制）；Agent 不得代签、不得代替人类做 Go/No-Go 决策。
