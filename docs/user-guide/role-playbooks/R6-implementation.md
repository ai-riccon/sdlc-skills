# R6 开发实现负责人角色手册

## 可启动 skill
`sdlc-to-tasks`、`sdlc-implement`、`sdlc-test-driven-development`、`sdlc-grilling`、`sdlc-change-request`。

## 可起草/签发
TASK、DELIVERY、CR；签发 TASK；评审范围 TD/ADR/API/DB/UIUX/TASK/DELIVERY/TP/TC/TR/BUG。

## 实现前门禁

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G5 --task TASK-XXX
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task TASK-XXX
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-implement --role R6 --actor <actor> --task TASK-XXX
node docs/00-governance/scripts/sdlc-gate.cjs exec preflight --task TASK-XXX --role R6 --actor <actor> --run <RUN-ID>
```

## 完成后

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs converge --file docs/tasks/TASK-XXX.md
# 按缺口修复并复跑至 CONVERGE-CLEAN；checkbox 不是完成证据
node docs/00-governance/scripts/sdlc-gate.cjs review-self --file docs/tasks/TASK-XXX.md --result self.json
node docs/00-governance/scripts/sdlc-gate.cjs review-prepare --file docs/tasks/TASK-XXX.md
```

- 连续 3 次同 TASK/rule 失败触发 `EXEC-RETRY-LIMIT`，停止重试并由 R2/R6/R10 决策新 TASK/CR 后 `retry resolve`。
- 只修改 TASK `write_scope` 内文件；受保护路径（`.sdlc/*.yaml`、`contracts/**`、治理脚本、standards/templates）禁止修改。
- 独立评审通过后仍需人类终审 `approve`；Agent 不得自行签批。