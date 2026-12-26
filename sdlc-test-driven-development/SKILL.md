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

1. 人类负责触发本 skill、提供业务信息与确认决策；本 skill 直接用 `node` / `pwsh` 执行脚本、门禁与修复循环。
2. 编写或修改前核对上游、模板与契约；禁止编造编号、引用、测试结果或证据；不明确处向用户确认或记入开放问题。
3. 产出或修改后运行正确性门禁与独立 Critic 命令（按需选择，均记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs trace --junit .sdlc/evidence/junit.xml
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <交付物路径> --json
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <交付物路径> --report <critic-report.json>
```

- 门禁说明：本技能不直接产出受管文档；代码与测试证据随 sdlc-implement 的 DELIVERY 走 lint 与 review pack/submit 留证。
- 自动独立 Critic（单轮）：用 `review pack --file <交付物路径> --json` 取 target_hash/6 维度/内容，交只读、新上下文 Critic 子会话按 `contracts/review/review.json` 输出 `critic-report/v1` JSON（findings 含 severity/summary/evidence/suggestion），只报正确性问题，不逐字挑剔；再 `review submit --file <交付物路径> --report <critic-report.json>` 校验并记录 `.sdlc/reviews/<hash16>.json`。
- 阻断（blocker/major）必须修复，修复后重新 pack+submit 验证（可对原 findings 做 1 次针对性复检）；无阻断直接通过；每个交付物最多 1 轮独立 Critic（+至多 1 次复检），禁止无上限新开轮次；G5 `stage-check` 需 DELIVERY 的 `.sdlc/reviews` 通过记录，文档类交付物同样走该流程留证。
- trace 指引：维护 `docs/00-governance/traceability-matrix.md`（17 项结论为「是/不适用」并有依据、主表/证据行完整；可委派 sdlc-governance），按阶段解释：G1–G4 尚无 JUnit（或早期无 TC）时 `TRACE-COVERAGE-JUNIT` 覆盖项 exit 1 属预期，如实报告不阻断；G5 起 TC↔AC↔JUnit 映射必须清零。
- 质量优先：门禁或 Critic 报错必须修复；不得修改门禁、契约、模板生成物、删除失败测试或伪造证据。

## 4. 交付与自检

- 交付内容：改动与摘要、已执行命令及退出码、证据路径与证据等级（实测 / 静态核验 / 未验证）、遗留问题与下一步。
- 未实际执行的检查不得写为通过；不得宣称流程性签发或流程已完成；模板与契约生成物不得手改。
- 全部阻断问题修复并复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
