---
name: sdlc-implement
description: 按就绪 TASK 执行代码实现、遵循 write_scope 约束、运行测试并绑定 JUnit 证据，编写交付说明（DELIVERY）。当用户要求按任务开发、实现功能或交付变更时触发。
version: "4.0.0"
---

# 按任务包编码实现（sdlc-implement）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：按 TASK 编码实现功能；编码后核对改动范围、运行测试与记录证据；编写 DELIVERY 交付说明。
- 不触发：擅改 PRD/FEAT 业务口径（走 sdlc-change-request）；手改任务生成区或绕过门禁。
- 触发者：任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：TASK（docpack 校验通过）与上游 FEAT/TD/API/DB 切片、现有代码库。
- 交付物：生产代码、自动化测试、JUnit 证据与 DELIVERY 交付说明。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - DELIVERY：`docs/00-governance/templates/delivery-note-template.md`（`docs/tasks/`；`^[a-z0-9-]*delivery[a-z0-9-]*\.md$|^[a-z0-9-]*交付说明[a-z0-9-]*\.md$`；必填：任务包、提交范围）
- 契约与规范入口：`contracts/`（docs/types.json、docs/section-specs.json、conventions/、api/、db/、uiux/、security/、grilling/、review/）与 `docs/standards/`（按领域）。

**实现硬约束**：
- 必须由请求指定 TASK 编号或路径；未指定时只读列出候选并请用户指定，禁止自动选默认开工。
- 实现前运行 `docpack verify --task <TASK编号>`；只在 `write_scope` 允许路径改动，超出范围先更新任务包或提交变更申请。
- 【强制 TDD】开始编码前必须调用 skill 工具加载 `sdlc-test-driven-development` 并真实按其执行（先写失败测试→最小实现→重构，保留红/绿证据与 JUnit），禁止只在文字中写“内联 TDD”而不加载；`sdlc-change-request` 触发的修复同样先写失败复现测试；测试绑定 AC，真实 JUnit XML 归档 `.sdlc/evidence/`。
- DELIVERY 按模板记录改动摘要、逐章自检结果（真实命令与退出码）、偏差与处理、遗留清单、验证记录与 Agent 参与情况；不得改写门禁或模板。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「`stage-check --phase G3`/G4 通过、`docpack verify` 通过、TASK 已由请求指定、上游开放问题关闭」齐备、上游 stage-check（适用时）通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS；遇未关闭须停下向用户提问澄清并回填，不得带未关闭问题继续或交付）、模板/契约/规范齐备；不满足即立即停止，不写/不改任何交付物，列出缺失项与需补充信息；上游补齐后提示已解锁：G5 交付、JUnit 与独立 Critic 通过并 `stage-check --phase G5` 通过，解锁 G6 sdlc-test-execution 与 G7 sdlc-to-release。

1. 人类负责触发与业务决策；本 skill 用 `node`/`pwsh` 执行脚本、门禁与修复循环。
2. 禁编造编号、引用、测试结果或证据；不明确处向用户确认并回填开放问题，未关闭不得交付。
3. 产出或修改后运行门禁与独立 Critic（记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <DELIVERY 路径> --junit .sdlc/evidence/junit.xml
node docs/00-governance/scripts/sdlc-gate.cjs trace --junit .sdlc/evidence/junit.xml
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G5 --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <交付物路径> --json
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <交付物路径> --report <critic-report.json>
```

- 自动独立 Critic（单轮）：`review pack --file <交付物> --json` 取 target_hash/6 维度/内容，交只读新上下文 Critic 子会话按 `contracts/review/review.json` 输出 `critic-report/v1` JSON（findings 含 severity/summary/evidence/suggestion，只报正确性），再 `review submit --file <交付物> --report <critic-report.json>` 校验并记录 `.sdlc/reviews/<hash16>.json`。
- 阻断（blocker/major）须修复后重新 pack+submit（可做 1 次针对性复检）；无阻断直接通过；每个交付物最多 1 轮独立 Critic（+至多 1 次复检）；G5 `stage-check` 需 DELIVERY 的 `.sdlc/reviews` 通过记录，文档类交付物同流程留证。
- 文档简洁：只写本层决策/契约/可验证内容，不复述上游全文与重复表格，不加无消费者章节（保留模板必需章节与交付物）。
- trace 指引：维护 `docs/00-governance/traceability-matrix.md`（17 项为「是/不适用」有依据、主表/证据行完整；可委派 sdlc-governance）；G1–G4 无 JUnit/TC 时 `TRACE-COVERAGE-JUNIT` exit 1 属预期，G5 起 TC↔AC↔JUnit 必须清零。
- 质量优先：门禁或 Critic 报错须修复；不得改门禁、契约、模板生成物、删失败测试或伪造证据。

## 4. 交付与自检

- 交付：改动摘要、已执行命令与退出码、证据路径与等级（实测/静态核验/未验证）、遗留问题与下一步。
- 未执行的检查不得写为通过；不得宣称流程已完成；模板与契约生成物不得手改。
- 全部阻断问题修复复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
