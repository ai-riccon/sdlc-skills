# R6 开发实现负责人角色手册

## 可启动 skill
`sdlc-to-tasks`、`sdlc-implement`、`sdlc-test-driven-development`、`sdlc-grilling`、`sdlc-change-request`。

## 可起草/签发
TASK、DELIVERY、CR；签发 TASK；评审范围 TD/ADR/API/DB/UIUX/TASK/DELIVERY/TP/TC/TR/BUG。

## 实现前门禁

```powershell
# TASK 起草与评审使用 sdlc-to-tasks 租约；实现使用 sdlc-implement 租约（输出 DELIVERY），二者不可混用
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-tasks --role R6 --actor <actor> --output task --task TASK-XXX
node docs/00-governance/scripts/sdlc-gate.cjs docpack build --task TASK-XXX
node docs/00-governance/scripts/sdlc-gate.cjs review-self --file docs/tasks/TASK-XXX.md --role R6 --actor <actor>
node docs/00-governance/scripts/sdlc-gate.cjs review-prepare --file docs/tasks/TASK-XXX.md --skill sdlc-to-tasks --role R6 --actor <actor> --run <TASK_RUN_ID>
# TASK 生效后切分支并开工
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-implement --role R6 --actor <actor> --task TASK-XXX --output delivery
node docs/00-governance/scripts/sdlc-gate.cjs exec preflight --task TASK-XXX --run <IMPL_RUN_ID> --role R6 --actor <actor> --branch feat/<域>/TASK-XXX
```

## 完成后

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs converge --file docs/tasks/TASK-XXX.md
# 按缺口修复并复跑至 CONVERGE-CLEAN；checkbox 不是完成证据
node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/tasks/<DELIVERY>.md --junit <JUnit XML>
# DELIVERY 随代码走 MR + CI 人工评审合入；不得对 DELIVERY 调 review-submit/approve（工具拒绝）
```

- 连续 3 次同 TASK/rule 失败触发 `EXEC-RETRY-LIMIT`，停止重试并由 R2/R6/R10 决策新 TASK/CR 后 `retry resolve`。
- 只修改 TASK `write_scope` 内文件；受保护路径（`.sdlc/*.yaml`、`contracts/**`、治理脚本、standards/templates）禁止修改。
- TASK 独立评审通过后仍需非作者人类 `approve` 生效；Agent 不得自行签批。
