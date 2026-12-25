# R5 UI/UX 设计负责人角色手册

> **谁该读**：R5 本人，以及依赖界面契约的 R1、R2、R6。
> **读完能做什么**：启动 UIUX 文档、满足 10 个界面状态与可访问性要求、知道签发由谁做。
> **下一步**：命令细节见 [cli-reference.md](../cli-reference.md)；评审与签发边界见 [adoption-boundaries.md](../adoption-boundaries.md) §6。

## 可启动 skill

本角色只允许启动下列技能；清单由 `contracts/roles/permissions.json` 派生，禁止手改。

`sdlc-to-uiux`、`sdlc-grilling`、`sdlc-change-request`。

## 可起草与签发

结论：R5 起草并可签发 UIUX；评审范围覆盖需求、界面、接口与测试计划。

| 动作 | 范围 |
|---|---|
| 可起草 | UIUX、CR |
| 可签发 | UIUX（按契约 `signer_for`） |
| 评审范围 | FEAT、UIUX、API、TP |

## 最短启动路径

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-uiux --role R5 --actor <actor> --output uiux --feature FEAT-XXX
node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/design/<UIUX 路径>.md
```

## 关键约束与常见错误

- 设计基线参考内置 `sdlc-to-uiux/references/design-guidance.md`。
- 页面必须覆盖契约要求的 10 个界面状态与文案映射；禁止删改状态列名。
- 不适用的状态必须写具体原因，不能留空或全填 `—`。
- 交互、可访问性与设计令牌口径以 `contracts/uiux/` 与 `ui-ux-design-standard.md` 为准。
- 禁止私造上游未定义的角色或业务规则；上游没有的规则先走 CR。
- 由 R5 以 UIUX 租约起草；独立评审后由授权角色（R5 或 R1）的非作者人类 `approve`，Agent 不得代签。

## 参考

- 命令、参数与退出码：[cli-reference.md](../cli-reference.md)
- 评审、签发、strict 与 legacy 边界：[adoption-boundaries.md](../adoption-boundaries.md) §6
- 界面契约与规范：`contracts/uiux/`、`ui-ux-design-standard.md`
