# R6 开发实现负责人角色手册

> **谁该读**：R6 本人，以及要与任务包和交付交接的 R2、R7、R10。
> **读完能做什么**：起草并评审 TASK、开工、实现并交付 DELIVERY、被门禁拦下时知道怎么查。
> **下一步**：命令细节见 [cli-reference.md](../cli-reference.md)；评审与签发边界见 [adoption-boundaries.md](../adoption-boundaries.md) §6。

## 可启动 skill

本角色只允许启动下列技能；清单由 `contracts/roles/permissions.json` 派生，禁止手改。

`sdlc-to-tasks`、`sdlc-implement`、`sdlc-test-driven-development`、`sdlc-grilling`、`sdlc-change-request`。

## 可起草与签发

结论：R6 起草 TASK 与 DELIVERY，只签发 TASK；DELIVERY 走人类终审卡，不走 `approve`。

| 动作 | 范围 |
|---|---|
| 可起草 | TASK、DELIVERY、CR |
| 可签发 | TASK |
| 评审范围 | TD、ADR、API、DB、UIUX、TASK、DELIVERY、TP、TC、TR、BUG |

## 1. 任务包（TASK）：`sdlc-to-tasks` 租约

```powershell
# 新建 TASK 用 --feature 或省略；--task 只用于修订已有 TASK
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-tasks --role R6 --actor <actor> --output task --feature <FEAT 编号>
# 先按模板起草并保存 TASK（文件名契约如 docs/tasks/auth-task-02-01-freeze.md，code: TASK-AUTH-02-01）
node docs/00-governance/scripts/sdlc-gate.cjs docpack build --path <TASK 路径>
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --path <TASK 路径>
node docs/00-governance/scripts/sdlc-gate.cjs review-self --file <TASK 路径> --role R6 --actor <actor>
node docs/00-governance/scripts/sdlc-gate.cjs review-prepare --file <TASK 路径> --skill sdlc-to-tasks --role R6 --actor <actor> --run <TASK_RUN_ID>
```

docpack 与上游的硬约束：

- 引用（路径型、code 型、定位、link）须全部指向同一 `ctx.docs` 受治理文档；不匹配、非受治理、伪造编号或未 `reviewed` 的 TC 都 fail-closed。
- 上游一般须 `effective`；TC 须 `reviewed` 或 `locked`（严格模式要人类签名链，永不 `effective`）。
- 仅精确匹配的例外补偿 TASK 对其 target 豁免；BUG 等非签发类型按契约状态。
- TC 编号为空或 `—` 时按编号回退；显式定位不匹配仍然拒绝。

## 2. 开工门禁：`sdlc-implement` 租约

```powershell
git checkout -b feat/auth/TASK-AUTH-02-01
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-implement --role R6 --actor <actor> --task TASK-AUTH-02-01 --output delivery
node docs/00-governance/scripts/sdlc-gate.cjs exec preflight --task TASK-AUTH-02-01 --run <IMPL_RUN_ID> --role R6 --actor <actor> --branch feat/auth/TASK-AUTH-02-01
```

实现租约与评审 TASK 的 `sdlc-to-tasks` 租约必须分开；不得用 DELIVERY 租约评审 TASK。

## 3. 交付：converge、证据、终审卡、阶段门

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs converge --file <TASK 路径>
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <DELIVERY 路径> --junit .sdlc/evidence/junit.xml --commit <sha> --require-provenance --require-ci
node docs/00-governance/scripts/sdlc-gate.cjs trace --junit .sdlc/evidence/junit.xml --commit <sha> --require-provenance --require-ci
node docs/00-governance/scripts/sdlc-gate.cjs review-self --file <DELIVERY 路径> --role R6 --actor <actor>
node docs/00-governance/scripts/sdlc-gate.cjs review-prepare --file <DELIVERY 路径> --skill sdlc-implement --role R6 --actor <actor> --run <IMPL_RUN_ID>
node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <DELIVERY 路径> --report critic-result.json --role <评审角色> --actor <评审派发人>
node docs/00-governance/scripts/sdlc-gate.cjs review-card --file <DELIVERY 路径>
node docs/00-governance/scripts/sdlc-gate.cjs context complete --run <IMPL_RUN_ID> --artifact .sdlc/evidence/junit.xml
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G5 --task TASK-AUTH-02-01
```

- `converge` 报 `CONVERGE-GAPS-OPEN` 时按缺口修复并复跑至 `CONVERGE-CLEAN`；勾选 checkbox 不算完成证据。
- JUnit 必须归档到 `.sdlc/evidence/*.xml`，`stage-check G5/G6` 只扫描该目录；解析规则见 [cli-reference.md](../cli-reference.md) §4。
- DELIVERY 是非签发类型，不走 `approve`，`review-pack` 与 `approve` 会被工具拒绝。
- 必须走编排评审链，并由非作者人类签终审卡（`review-card-payload` → 离线签名 → `review-card-sign`），随 MR 与 CI 合入。
- `stage-check G5` 在 strict 与 legacy 都校验评审链、验签通过的人类终审卡、已完成 R6 租约与 `.sdlc/evidence/*.xml` JUnit。

## 4. 边界与常见错误

- 只修改 TASK `write_scope` 内的文件；受保护路径（`.sdlc/*.yaml`、`contracts/**`、治理脚本、规范与模板、`docs/00-governance/exceptions.md`）禁止修改。
- 路径按 Git `-z` 原始字节判定，不 trim、不去引号，匹配大小写不敏感；不能用空白、控制字符或大小写变体绕过检查。
- `--files` 只按逗号拆分、不 trim，且不能遮蔽其他越界或受保护改动；非 git 环境即使传 `--files` 或 `--base` 也拒绝。
- 同一 TASK 或同一 rule 连续失败 3 次触发 `EXEC-RETRY-LIMIT`；须由 R2、R6 或 R10 决策新 TASK 或 CR 后 `retry resolve`。
- 需签发文档（如 TASK）独立评审通过后仍需非作者人类 `approve`；Agent 不得自行签批。

## 参考

- 命令、参数与退出码：[cli-reference.md](../cli-reference.md)
- 评审、签发、strict 与 legacy 边界：[adoption-boundaries.md](../adoption-boundaries.md) §6
- 角色权限唯一事实源：`contracts/roles/permissions.json`
