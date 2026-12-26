---
name: sdlc-to-tech-design
description: 把需求转成技术方案（TD：边界、领域/数据模型、接口项登记、非功能与安全）及 ADR。写技术方案、系统设计或架构决策时触发。
version: "4.0.0"
---

# 技术方案与 ADR 编写（TD / ADR）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：编写或修订 TD 技术方案；重大选型编写 ADR；为 API/DB/UIUX/TASK 提供上游设计。
- 不触发：写 OpenAPI YAML 细节（用 sdlc-to-api）；写完整建表设计（用 sdlc-to-database）；拆任务（用 sdlc-to-tasks）。
- 触发者：任何人或 Agent 在需要时直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：PRD/MOD/FEAT 与相关约束；`对应需求` 指向真实需求编号。
- 交付物：TD（技术方案）与 ADR（架构决策记录）。
- 模板入口（`docs/00-governance/templates/` 下由 Codegen 生成，禁止手改）：
  - TD：`docs/00-governance/templates/technical-design-template.md`（落位 `docs/design/`；文件名 `^[a-z0-9]+-td-\d{3}-[a-z0-9-]+\.md$`；编号 `TD-[A-Z][A-Z0-9]{1,15}-\d{3}`；必填：对应需求）
  - ADR：`docs/00-governance/templates/adr-template.md`（落位 `docs/design/`；文件名 `^[a-z0-9]+-adr-\d{4}-[a-z0-9-]+\.md$`；编号 `ADR-\d{4}`；必填：所属模块、关联技术方案）
- 契约与规范入口：`contracts/docs/types.json`、`contracts/docs/section-specs.json`、`contracts/conventions/id-patterns.json`、`contracts/api/contract.json`、`contracts/db/database.json`、`contracts/uiux/states.json`、`contracts/security/p0-overrides.json`、`contracts/security/secrets.json`、`contracts/grilling/questions.json`、`docs/standards/`（按领域）。

**设计硬约束**：
- 接口清单 `if-registry`：TD 第 7 章登记 `IF-` 接口项；下游 API 的 `关联接口项` 只能引用已登记项。
- 需求追溯 `trace-map`：每条业务规则可定位到需求编号与关键验收标准，不引用不存在的编号。
- 开放问题如实保留，正文不得把未决项写成既定事实；安全、资金、数据与凭据红线不得被静默降级。
- ADR 记录背景、可选方案、选定方案、被否决原因、影响约束与后续动作；决策理由与替代方案可核对。

## 3. 工作方式

1. 人类只负责触发本 skill、提供业务信息与确认决策；本 skill 直接使用 `node` / `pwsh` 执行脚本与门禁，自动化完成检查与修复循环。
2. 编写或修改前先核对上游文档、模板与契约；禁止编造编号、引用、测试结果或证据；不明确处向用户确认或记入开放问题。
3. 产出或修改后运行正确性门禁（按需选择命令，均记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TD/ADR 路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G2
```

- 自动独立 Critic：对交付物或代码变更派生只读、全新上下文的 Critic 子会话，只审查正确性（内容、一致性、可测性、可追溯、安全、测试证据与代码缺陷）；按 findings 修复全部阻断问题并复检。Critic 不修改文件，由本 skill 自动触发并直接读取结论，无需用户额外操作。
- 质量优先：门禁或 Critic 报错必须定位修复；不得通过修改门禁、契约、模板生成物、删除失败测试或伪造证据使检查通过。

## 4. 交付与自检

- 交付内容：改动文件与摘要、执行过的命令及退出码、证据路径与证据等级（实测 / 静态核验 / 未验证）、遗留问题与下一步。
- 未实际执行的检查不得写为通过；不得宣称流程性签发或流程已完成；模板与契约的生成物不得手改。
- 全部阻断问题修复并复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
