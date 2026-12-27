---
name: sdlc-test-driven-development
description: 可被 sdlc-implement 默认加载执行的编码铁律：先写失败测试(红)→最小实现(绿)→重构，用例绑定 AC 并产出真实 JUnit XML 证据。写代码、修 BUG、按任务包实现或 TDD 时触发；不写需求/设计文档。
version: "4.0.0"
---

# 测试驱动开发（TDD）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：已有就绪 TASK 任务包，需要实现代码；修复 BUG 前先写复现失败测试；sdlc-implement 编码前强制加载执行或用户要求 TDD。
- 不触发：编写需求或设计文档（用 sdlc-to-requirements 等）；拆解任务包（用 sdlc-to-tasks）。
- 触发者：任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：通过 docpack verify 的 TASK 任务包、上游切片、现有测试框架/构建命令与绑定 AC 的验收口径。
- 交付物：生产代码、自动化测试、红/绿执行证据与真实 JUnit XML 证据（不直接产出受管文档）。
- 模板入口：本 skill 不直接产出受管文档；涉及受管文档时使用对应领域技能的模板。
- 契约与规范入口：`contracts/`（docs/types.json、docs/section-specs.json、conventions/、api/、db/、uiux/、security/、grilling/、review/）与 `docs/standards/`（按领域）。

**TDD 约束**：
- 可被 sdlc-implement 默认加载执行；开始编码前必须调用 skill 工具加载本技能并真实按本规则执行，不得只在文字中声明 TDD。
- 铁律：无失败测试不写生产代码。先写最小失败测试并实跑确认因缺功能失败（红）→ 最小实现至全绿（绿）→ 重构保持全绿；保留红/绿执行证据与 JUnit XML。
- 测试名或注解绑定 AC（如 `@Tag("AC-AUTH-01-01")`）；断言真实验证行为而非只测 mock；不得删除失败测试或改期望迎合实现。
- 只在任务 write_scope 允许路径内改动；超范围先更新任务包或提交变更申请；不得改门禁脚本或模板。
- 测试断言禁止模糊词（“正常”、“正确”、“符合预期”、“无异常”、“运行良好”、“友好提示”），预期写具体状态值、结果码或字段变化；仅以真实执行结果与 JUnit XML 作为证据。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「通过 `docpack verify` 的就绪 TASK、上游切片与现有测试/构建命令（G3/G4 已通过）」齐备、上游 stage-check（适用时）通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS；遇未关闭须停下向用户提问澄清并回填，不得带未关闭问题继续或交付）、模板/契约/规范齐备；不满足即立即停止，不写/不改任何交付物，列出缺失项与需补充信息；上游补齐后提示已解锁：红/绿证据与 JUnit 归档后解锁 sdlc-implement 完成 DELIVERY（G5）与 sdlc-test-execution 的 TR（G6）。

1. 人类负责触发与业务决策；本 skill 用 `node`/`pwsh` 执行脚本、门禁与修复循环。
2. 禁编造编号、引用、测试结果或证据；不明确处向用户确认并回填开放问题，未关闭不得交付。
3. 产出或修改后运行门禁与独立 Critic（记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs trace --junit .sdlc/evidence/junit.xml
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <交付物路径> --json
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <交付物路径> --report <critic-report.json>
```

- 门禁说明：本技能不直接产出受管文档；代码与测试证据随 sdlc-implement 的 DELIVERY 走 lint 与 review pack/submit 留证。
- 自动独立 Critic（单轮）：`review pack --file <交付物> --json` 取 target_hash/6 维度/内容，交只读新上下文 Critic 子会话按 `contracts/review/review.json` 输出 `critic-report/v1` JSON（findings 含 severity/summary/evidence/suggestion，只报正确性），再 `review submit --file <交付物> --report <critic-report.json>` 校验并记录 `.sdlc/reviews/<hash16>.json`。
- 阻断（blocker/major）须修复后重新 pack+submit（可做 1 次针对性复检）；无阻断直接通过；每个交付物最多 1 轮独立 Critic（+至多 1 次复检）；G5 `stage-check` 需 DELIVERY 的 `.sdlc/reviews` 通过记录，文档类交付物同流程留证。
- trace 指引：维护 `docs/00-governance/traceability-matrix.md`（17 项为「是/不适用」有依据、主表/证据行完整；可委派 sdlc-governance）；G1–G4 无 JUnit/TC 时 `TRACE-COVERAGE-JUNIT` exit 1 属预期，G5 起 TC↔AC↔JUnit 必须清零。
- 质量优先：门禁或 Critic 报错须修复；不得改门禁、契约、模板生成物、删失败测试或伪造证据。

## 4. 交付与自检

- 交付：改动摘要、已执行命令与退出码、证据路径与等级（实测/静态核验/未验证）、遗留问题与下一步。
- 未执行的检查不得写为通过；不得宣称流程已完成；模板与契约生成物不得手改。
- 全部阻断问题修复复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
