# R2 技术方案/架构负责人角色手册

## 可启动 skill
`sdlc-to-tech-design`、`sdlc-grilling`、`sdlc-change-request`。

## 可起草/签发
TD、ADR、CR；签发 TD、ADR、API、DB、TASK（按契约 `signer_for`）；评审范围 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX/TASK/TP/TR/RELEASE。

## 典型启动与门禁

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-tech-design --role R2 --actor <actor> --output td --feature FEAT-XXX
node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/design/<TD 或 ADR>.md
# 独立评审闭环（默认 prompt_only 返回 exit 3 时须停下交人类新会话派发）
node docs/00-governance/scripts/sdlc-gate.cjs review-self --file docs/design/<TD 或 ADR>.md --role R2 --actor <actor>
node docs/00-governance/scripts/sdlc-gate.cjs review-prepare --file docs/design/<TD 或 ADR>.md --skill sdlc-to-tech-design --role R2 --actor <actor> --run <RUN_ID>
```

## 关键约束
- 架构评审节点（`G2-Review 架构与契约门`）：TD/ADR 需与已生效 PRD/MOD/FEAT 对齐；跨域（API/DB/UIUX）由对应角色起草、R2/R10 等授权角色非作者签发。证据以 `contracts/` 与引擎实际 rule_id 为准。
- ADR 状态机与 TD 章节由模板与 lint 校验；上游变化后须刷新下游 docpack 并重评（`REVIEW-RESULT-STALE`/`UPSTREAM-STALE`）。
- 不得代替 R1 签发需求、不得自签自批；Agent 环境拒绝签批（`APPROVAL-AGENT-FORBIDDEN`）。
