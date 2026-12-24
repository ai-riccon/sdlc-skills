# R1 需求负责人角色手册

## 可启动 skill
`sdlc-to-requirements`、`sdlc-grilling`、`sdlc-change-request`。不得启动 `sdlc-implement`、`sdlc-to-release` 等其他角色 skill。

## 可起草/签发
PRD、MOD、FEAT、UIUX；评审范围 PRD/MOD/FEAT/UIUX/TASK/TP/TR。作者不得独立评审或签发自己的稿件。

## 典型启动

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-requirements --role R1 --actor <actor> --feature FEAT-XXX --output docs/requirements/feat-xxx.md
```

## 关键门禁
- 需求必须有结论先行决策摘要、可测 AC、开放问题表；模板套话/模糊词/空节由 lint 阻断。
- G1/G2 评审节点：需求与范围冻结；变更走 `sdlc-change-request` CR 流程并由提出方确认。
- 交付后 `review-self` 自检 → `review-prepare` 独立评审 → 按 findings 整改 → 人类终审 `approve`。

## 禁止动作
Agent 环境不得 `approve`/sign/改 effective 文档/改受保护路径；越权返回 `ROLE-*` 或 `APPROVAL-AGENT-FORBIDDEN`。