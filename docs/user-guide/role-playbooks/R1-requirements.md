# R1 需求负责人角色手册

> **谁该读**：R1 本人，以及要与需求交接的 R2–R10。
> **读完能做什么**：知道可启动的技能、可起草与签发的文档、怎么启动第一份 PRD、被拒时看什么。
> **下一步**：命令细节见 [cli-reference.md](../cli-reference.md)；评审与签发边界见 [adoption-boundaries.md](../adoption-boundaries.md) §6。

## 可启动 skill

本角色只允许启动下列技能；清单由 `contracts/roles/permissions.json` 派生，禁止手改。

`sdlc-to-requirements`、`sdlc-grilling`、`sdlc-change-request`。

## 可起草与签发

结论：R1 是需求侧作者；UIUX 只能签发，不能起草。

| 动作 | 范围 |
|---|---|
| 可起草 | PRD、MOD、FEAT、CR |
| 可签发 | PRD、MOD、FEAT、UIUX |
| 评审范围 | PRD、MOD、FEAT、TD、ADR、API、DB、UIUX、TASK、TP、TR、RELEASE |

## 最短启动路径

```powershell
# --output 传受管文档类型（prd/mod/feat），不是文件路径；新项目先 PRD → MOD → FEAT
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-requirements --role R1 --actor <actor> --output prd
# 仅当仓库已存在该 FEAT 时才传 --feature 聚焦上下文
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-requirements --role R1 --actor <actor> --output feat --feature FEAT-XXX
```

## 关键约束与常见错误

- 需求必须有结论先行的决策摘要、可测 AC 与开放问题表；模板套话、模糊词、空节由 lint 阻断。
- G1 需求门（`G1-Review`）冻结需求与范围；后续变更走 `sdlc-change-request` 的 CR 流程，并由提出方确认。
- 交付后顺序固定：`review-self` 自检 → `review-prepare` 独立评审 → 按 findings 整改 → 非作者人类 `approve`。
- 默认 `prompt_only` 时 `review-prepare` 返回 exit 3，必须停下由人类在新会话派发 Critic。
- R1 不得启动 `sdlc-implement`、`sdlc-to-release` 等非授权技能，越权返回 `ROLE-UNAUTHORIZED-SKILL`。
- Agent 环境不得 `approve`、不得改 `effective` 文档或受保护路径，返回 `APPROVAL-AGENT-FORBIDDEN` 或 `ROLE-*`。
- 作者不得独立评审或签发自己的稿件；签发人必须是 `actors.yaml` 登记的另一名真人。

## 参考

- 命令、参数与退出码：[cli-reference.md](../cli-reference.md)
- 评审、签发、strict 与 legacy 边界：[adoption-boundaries.md](../adoption-boundaries.md) §6
- 角色权限唯一事实源：`contracts/roles/permissions.json`
