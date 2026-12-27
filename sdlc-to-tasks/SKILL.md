---
name: sdlc-to-tasks
description: 把需求/设计拆成原子 TASK：定义 write_scope、§2 需读章节并用 docpack 生成上游切片生成区。拆任务、构建或刷新任务包时触发；不编码。
version: "4.0.0"
---

# 任务包拆解与生成区构建（TASK）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：从 FEAT/TD/API/DB 拆解 TASK；运行 docpack build / refresh / verify；定义 write_scope、依赖与完成判据。
- 不触发：直接写生产代码（用 sdlc-implement / sdlc-test-driven-development）；手改生成区或修改上游验收标准。
- 触发者：任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：FEAT/MOD/PRD 与必要的 TD/API/DB 文档。
- 交付物：TASK 任务包（引用区 + docpack 生成区 + 开发任务清单 + 自测要求）。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - TASK：`docs/00-governance/templates/task-pack-template.md`（`docs/tasks/`；`^[a-z0-9][a-z0-9-]*task-[a-z0-9-]+\.md$`；编号 `TASK-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{2}`；必填：所属特性、所属模块）
- 契约与规范入口：`contracts/`（docs/types.json、docs/section-specs.json、conventions/、api/、db/、uiux/、security/、grilling/、review/）与 `docs/standards/`（按领域）。

**任务包硬约束**：
- H2 标题与顺序匹配模板；禁止手改 `SDLC:GENERATED` 生成区；`write_scope` 双声明一致且非空。
- §2 引用区声明上游文档、版本、需读章节与校验值；需读章节必须填具体章节号（如 `§4, §7`）或最小必要范围，只引用本任务真正需要的上游章节，禁止对长文档填 `全文` 或大范围切片。
- `docpack build`/`refresh` 生成并检查切片，文档体积异常（如数百 KB）须及时收窄需读章节；`docpack verify` 确认切片新鲜一致。
- `blocked_by` 列出必须先完成的 TASK 编号（空数组可立即开工）；任务拆成可独立验证的垂直切片。
- 验收标准、自测要求与完成判据可核对；先核对上游开放问题全部关闭，遇未决停下直接向用户提问澄清并回填结论/状态，不得带未关闭开放问题继续；不伪造校验值或引用。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「G1/G2 文档齐备且 `stage-check --phase G2` 通过、TD/API/DB 就绪、上游开放问题全部关闭」齐备、上游 stage-check（适用时）通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS；遇未关闭须停下向用户提问澄清并回填，不得带未关闭问题继续或交付）、模板/契约/规范齐备；不满足即立即停止，不写/不改任何交付物，列出缺失项与需补充信息；上游补齐后提示已解锁：G3 TASK+TP/TC 完成并 `stage-check --phase G3` 通过，解锁 G4/G5 sdlc-implement（默认加载 sdlc-test-driven-development）与 sdlc-test-execution。

1. 人类负责触发与业务决策；本 skill 用 `node`/`pwsh` 执行脚本、门禁与修复循环。
2. 禁编造编号、引用、测试结果或证据；不明确处向用户确认并回填开放问题，未关闭不得交付。
3. 产出或修改后运行门禁与独立 Critic（记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs docpack build --path <TASK 路径>
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --path <TASK 路径>
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TASK 路径>
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G3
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
