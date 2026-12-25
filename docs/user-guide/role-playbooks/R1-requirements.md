# R1 需求负责人角色手册

## 可启动 skill
`sdlc-to-requirements`、`sdlc-grilling`、`sdlc-change-request`。

## 可起草/签发
可起草 PRD、MOD、FEAT、CR；可签发 PRD、MOD、FEAT、UIUX（UIUX 仅签发，不可起草）；评审范围 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX/TASK/TP/TR/RELEASE。

## 典型启动

```powershell
# --output 传受管文档类型（prd/mod/feat），不是文件路径；新项目先 PRD → MOD → FEAT
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-requirements --role R1 --actor <actor> --output prd
# 仅当仓库已存在该 FEAT 时才传 --feature 聚焦上下文
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-requirements --role R1 --actor <actor> --output feat --feature FEAT-XXX
```

## 关键门禁
- 需求必须有结论先行决策摘要、可测 AC、开放问题表；模板套话/模糊词/空节由 lint 阻断。
- G1 需求评审节点（`G1-Review 需求门`）：需求与范围冻结；变更走 `sdlc-change-request` CR 流程并由提出方确认。
- 交付后 `review-self` 自检 → `review-prepare` 独立评审（默认 `prompt_only` 时停下交人类新会话派发）→ 按 findings 整改 → 非作者人类终审 `approve`。

## 禁止动作
Agent 环境不得 `approve`/sign/改 effective 文档/改受保护路径；越权返回 `ROLE-*` 或 `APPROVAL-AGENT-FORBIDDEN`。R1 不得启动 `sdlc-implement`、`sdlc-to-release` 等非授权技能；作者不得独立评审或签发自己的稿件。
