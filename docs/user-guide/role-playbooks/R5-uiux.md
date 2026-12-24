# R5 UI/UX 设计负责人角色手册

## 可启动 skill
`sdlc-to-uiux`、`sdlc-grilling`、`sdlc-change-request`。

## 可起草/签发
UIUX、CR；签发 UIUX（按契约 `signer_for`）；评审范围 FEAT、UIUX、API、TP。

## 典型启动与门禁

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-uiux --role R5 --actor <actor> --output uiux --feature FEAT-XXX
node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/design/<UIUX 路径>.md
```

## 关键约束
- 设计基线参考内置 `sdlc-to-uiux/references/design-guidance.md`，页面需覆盖契约要求的 10 个界面状态与文案映射；禁删改状态列名，不适用须写具体原因而非留空/全 `—`。
- 交互、可访问性与令牌口径以 `contracts/uiux/` 与 `ui-ux-design-standard.md` 为准；禁私造上游未定义角色或业务规则。
- 由 R5 以 UIUX 租约起草；独立评审后由授权角色（R5/R1）非作者人类 `approve`，Agent 不得代签。
