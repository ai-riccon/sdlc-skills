---
name: sdlc-test-driven-development
description: 编码阶段按“先写失败测试(红)→最小实现(绿)→重构”推进，用例绑定 AC 并产出真实 JUnit XML 证据。当用户要求写代码、修 BUG、按任务包实现或 TDD 时触发；不写需求/设计文档。
version: "4.0.0"
---

# 测试驱动开发（TDD）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：已有就绪 TASK 任务包，需要实现代码；修复 BUG 前先写复现失败测试；用户明确要求 TDD。
- 不触发：编写需求或设计文档（用 sdlc-to-requirements 等）；拆解任务包（用 sdlc-to-tasks）。
- 触发者：任何人或 Agent 在需要时直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：通过 docpack verify 的 TASK 任务包、上游切片与现有测试框架/构建命令。
- 交付物：生产代码、自动化测试与真实 JUnit XML 证据（不直接产出受管文档）。
- 模板入口：本 skill 不直接产出受管文档；涉及受管文档时使用对应领域技能的模板。
- 契约与规范入口：`contracts/docs/types.json`、`contracts/docs/section-specs.json`、`contracts/conventions/id-patterns.json`、`contracts/api/contract.json`、`contracts/db/database.json`、`contracts/uiux/states.json`、`contracts/security/p0-overrides.json`、`contracts/security/secrets.json`、`contracts/grilling/questions.json`、`docs/standards/`（按领域）。

**TDD 约束**：
- 铁律：无失败测试不写生产代码。先写最小失败测试并实跑确认因缺功能失败（红）→ 最小实现至全绿 → 重构保持全绿。
- 测试名或注解绑定 AC（如 `@Tag("AC-AUTH-01-01")`）；断言真实验证行为而非只测 mock；不得删除失败测试或改期望迎合实现。
- 只在任务 write_scope 允许路径内改动；超范围先更新任务包或提交变更申请；不得改门禁脚本或模板。
- 测试断言禁止模糊词（“正常”、“正确”、“符合预期”、“无异常”、“运行良好”、“友好提示”），预期写具体状态值、结果码或字段变化；仅以真实执行结果与 JUnit XML 作为证据。

## 3. 工作方式

1. 人类只负责触发本 skill、提供业务信息与确认决策；本 skill 直接使用 `node` / `pwsh` 执行脚本与门禁，自动化完成检查与修复循环。
2. 编写或修改前先核对上游文档、模板与契约；禁止编造编号、引用、测试结果或证据；不明确处向用户确认或记入开放问题。
3. 产出或修改后运行正确性门禁（按需选择命令，均记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs trace --junit .sdlc/evidence/junit.xml
```

- 自动独立 Critic：对交付物或代码变更派生只读、全新上下文的 Critic 子会话，只审查正确性（内容、一致性、可测性、可追溯、安全、测试证据与代码缺陷）；按 findings 修复全部阻断问题并复检。Critic 不修改文件，由本 skill 自动触发并直接读取结论，无需用户额外操作。
- 质量优先：门禁或 Critic 报错必须定位修复；不得通过修改门禁、契约、模板生成物、删除失败测试或伪造证据使检查通过。

## 4. 交付与自检

- 交付内容：改动文件与摘要、执行过的命令及退出码、证据路径与证据等级（实测 / 静态核验 / 未验证）、遗留问题与下一步。
- 未实际执行的检查不得写为通过；不得宣称流程性签发或流程已完成；模板与契约的生成物不得手改。
- 全部阻断问题修复并复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
