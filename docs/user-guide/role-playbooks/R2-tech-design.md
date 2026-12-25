# R2 技术方案与架构负责人角色手册

> **谁该读**：R2 本人，以及要提交或评审架构与契约的 R1、R3–R10。
> **读完能做什么**：启动 TD 或 ADR、通过 lint 与独立评审、知道哪些文档只能由别人起草。
> **下一步**：命令细节见 [cli-reference.md](../cli-reference.md)；评审与签发边界见 [adoption-boundaries.md](../adoption-boundaries.md) §6。

## 可启动 skill

本角色只允许启动下列技能；清单由 `contracts/roles/permissions.json` 派生，禁止手改。

`sdlc-to-tech-design`、`sdlc-grilling`、`sdlc-change-request`。

## 可起草与签发

结论：R2 起草 TD、ADR、CR，并按契约 `signer_for` 签发跨域文档；跨域内容仍由对应角色起草。

| 动作 | 范围 |
|---|---|
| 可起草 | TD、ADR、CR |
| 可签发 | TD、ADR、API、DB、TASK（按契约 `signer_for`） |
| 评审范围 | PRD、MOD、FEAT、TD、ADR、API、DB、UIUX、TASK、TP、TR、RELEASE |

## 最短启动路径

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-tech-design --role R2 --actor <actor> --output td --feature FEAT-XXX
node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/design/<TD 或 ADR>.md
# 默认 prompt_only 时 review-prepare 返回 exit 3，须停下交人类新会话派发 Critic
node docs/00-governance/scripts/sdlc-gate.cjs review-self --file docs/design/<TD 或 ADR>.md --role R2 --actor <actor>
node docs/00-governance/scripts/sdlc-gate.cjs review-prepare --file docs/design/<TD 或 ADR>.md --skill sdlc-to-tech-design --role R2 --actor <actor> --run <RUN_ID>
```

## 关键约束与常见错误

- G2 架构与契约门（`G2-Review`）要求 TD 与 ADR 对齐已生效的 PRD、MOD、FEAT。
- 跨域文档（API、DB、UIUX）由对应角色起草，R2 或 R10 只能作为非作者签发人。
- ADR 状态机与 TD 章节由模板与 lint 校验；证据以 `contracts/` 与引擎实际 `rule_id` 为准。
- 上游变化后必须刷新下游 docpack 并重新评审，否则报 `REVIEW-RESULT-STALE` 或 `UPSTREAM-STALE`。
- 不得代替 R1 签发需求，不得自签自批；Agent 环境签批一律 `APPROVAL-AGENT-FORBIDDEN`。

## 参考

- 命令、参数与退出码：[cli-reference.md](../cli-reference.md)
- 评审、签发、strict 与 legacy 边界：[adoption-boundaries.md](../adoption-boundaries.md) §6
- 角色权限唯一事实源：`contracts/roles/permissions.json`
