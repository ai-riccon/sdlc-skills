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
- 触发者：任何人或 Agent 在需要时直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：FEAT/MOD/PRD 与必要的 TD/API/DB 文档。
- 交付物：TASK 任务包（引用区 + docpack 生成区 + 开发任务清单 + 自测要求）。
- 模板入口（`docs/00-governance/templates/` 下由 Codegen 生成，禁止手改）：
  - TASK：`docs/00-governance/templates/task-pack-template.md`（落位 `docs/tasks/`；文件名 `^[a-z0-9][a-z0-9-]*task-[a-z0-9-]+\.md$`；编号 `TASK-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{2}`；必填：所属特性、所属模块）
- 契约与规范入口：`contracts/docs/types.json`、`contracts/docs/section-specs.json`、`contracts/conventions/id-patterns.json`、`contracts/api/contract.json`、`contracts/db/database.json`、`contracts/uiux/states.json`、`contracts/security/p0-overrides.json`、`contracts/security/secrets.json`、`contracts/grilling/questions.json`、`docs/standards/`（按领域）。

**任务包硬约束**：
- H2 标题与顺序匹配模板；禁止手改 `SDLC:GENERATED` 生成区；`write_scope` 双声明一致且非空。
- §2 引用区声明上游文档、版本、需读章节与校验值；需读章节必须填具体章节号（如 `§4, §7`）或最小必要范围，只引用本任务真正需要的上游章节，禁止对长文档填 `全文` 或大范围切片。
- `docpack build`/`refresh` 生成并检查切片，文档体积异常（如数百 KB）须及时收窄需读章节；`docpack verify` 确认切片新鲜一致。
- `blocked_by` 列出必须先完成的 TASK 编号（空数组可立即开工）；任务拆成可独立验证的垂直切片。
- 验收标准、自测要求与完成判据可核对；未决事项写入开放问题，不伪造校验值或引用。

## 3. 工作方式

1. 人类负责触发本 skill、提供业务信息与确认决策；本 skill 直接用 `node` / `pwsh` 执行脚本、门禁与修复循环。
2. 编写或修改前核对上游、模板与契约；禁止编造编号、引用、测试结果或证据；不明确处向用户确认或记入开放问题。
3. 产出或修改后运行正确性门禁与独立 Critic 命令（按需选择，均记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs docpack build --path <TASK 路径>
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --path <TASK 路径>
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TASK 路径>
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G3
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <交付物路径> --json
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <交付物路径> --report <critic-report.json>
```

- 自动独立 Critic（单轮）：用 `review pack --file <交付物路径> --json` 取 target_hash/6 维度/内容，交只读、新上下文 Critic 子会话按 `contracts/review/review.json` 输出 `critic-report/v1` JSON（findings 含 severity/summary/evidence/suggestion），只报正确性问题，不逐字挑剔；再 `review submit --file <交付物路径> --report <critic-report.json>` 校验并记录 `.sdlc/reviews/<hash16>.json`。
- 阻断（blocker/major）必须修复，修复后重新 pack+submit 验证（可对原 findings 做 1 次针对性复检）；无阻断直接通过；每个交付物最多 1 轮独立 Critic（+至多 1 次复检），禁止无上限新开轮次；G5 `stage-check` 需 DELIVERY 的 `.sdlc/reviews` 通过记录，文档类交付物同样走该流程留证。
- 文档简洁聚焦：只写本层决策/契约/可验证内容，不复述上游全文与重复表格，不添加无消费者章节（保留模板必需章节与全部交付物要求）。
- trace 指引：维护 `docs/00-governance/traceability-matrix.md`（17 项结论为「是/不适用」并有依据、主表/证据行完整；可委派 sdlc-governance），按阶段解释：G1–G4 尚无 JUnit（或早期无 TC）时 `TRACE-COVERAGE-JUNIT` 覆盖项 exit 1 属预期，如实报告不阻断；G5 起 TC↔AC↔JUnit 映射必须清零。
- 质量优先：门禁或 Critic 报错必须修复；不得修改门禁、契约、模板生成物、删除失败测试或伪造证据。

## 4. 交付与自检

- 交付内容：改动与摘要、已执行命令及退出码、证据路径与证据等级（实测 / 静态核验 / 未验证）、遗留问题与下一步。
- 未实际执行的检查不得写为通过；不得宣称流程性签发或流程已完成；模板与契约生成物不得手改。
- 全部阻断问题修复并复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
