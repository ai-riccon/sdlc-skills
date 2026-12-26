---
name: sdlc-to-uiux
description: 编写界面信息架构、交互/视觉标注、文案清单与 10 种界面状态规格。写 UI 规格、交互说明或状态稿清单时触发；不生成海报图片。
version: "4.0.0"
---

# UI/UX 设计规格编写（UIUX）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：编写 UIUX 设计规格；补齐加载/空态/异常/无权限/长文本等 10 种状态；定义界面文案与字段展示映射。
- 不触发：生成海报或插画（用图像生成工具）；写接口路径或表结构（用 sdlc-to-api / sdlc-to-database）。
- 触发者：任何人或 Agent 在需要时直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：FEAT（`对应需求`、`对应特性`）与 API 字段/错误码契约。
- 交付物：UIUX 界面交互规范（含结构、标注、文案与状态表）。
- 模板入口（`docs/00-governance/templates/` 下由 Codegen 生成，禁止手改）：
  - UIUX：`docs/00-governance/templates/uiux-spec-template.md`（落位 `docs/design/`；文件名 `^[a-z0-9]+-uiux-\d{3}-[a-z0-9-]+\.md$`；编号 `UIUX-[A-Z][A-Z0-9]{1,15}-\d{3}`；必填：对应需求、对应特性）
- 契约与规范入口：`contracts/docs/types.json`、`contracts/docs/section-specs.json`、`contracts/conventions/id-patterns.json`、`contracts/api/contract.json`、`contracts/db/database.json`、`contracts/uiux/states.json`、`contracts/security/p0-overrides.json`、`contracts/security/secrets.json`、`contracts/grilling/questions.json`、`docs/standards/`（按领域）。

**UI/UX 硬约束**：
- 强制 10 状态列：初始加载、加载中、空数据、部分数据、加载失败、无权限、只读、禁用、长文本、超长列表；不适用时写明具体原因，不得删列或改列名。
- 交互、文案与上游 FEAT、API 字段及错误码语义一致；显示字段与 camelCase 契约有明确映射。
- 异常文案不暴露堆栈或 SQL；卡号、手机号等敏感展示写明掩码规则。
- 可访问性标注、设计令牌变更与切图资源可核对。

## 3. 工作方式

1. 人类只负责触发本 skill、提供业务信息与确认决策；本 skill 直接使用 `node` / `pwsh` 执行脚本与门禁，自动化完成检查与修复循环。
2. 编写或修改前先核对上游文档、模板与契约；禁止编造编号、引用、测试结果或证据；不明确处向用户确认或记入开放问题。
3. 产出或修改后运行正确性门禁（按需选择命令，均记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <UIUX 文档路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G2
```

- 自动独立 Critic：对交付物或代码变更派生只读、全新上下文的 Critic 子会话，只审查正确性（内容、一致性、可测性、可追溯、安全、测试证据与代码缺陷）；按 findings 修复全部阻断问题并复检。Critic 不修改文件，由本 skill 自动触发并直接读取结论，无需用户额外操作。
- 质量优先：门禁或 Critic 报错必须定位修复；不得通过修改门禁、契约、模板生成物、删除失败测试或伪造证据使检查通过。

## 4. 交付与自检

- 交付内容：改动文件与摘要、执行过的命令及退出码、证据路径与证据等级（实测 / 静态核验 / 未验证）、遗留问题与下一步。
- 未实际执行的检查不得写为通过；不得宣称流程性签发或流程已完成；模板与契约的生成物不得手改。
- 全部阻断问题修复并复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
