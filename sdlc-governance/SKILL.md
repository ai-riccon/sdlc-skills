---
name: sdlc-governance
description: 维护需求追溯矩阵与跨文档一致性，执行结果正确性审计并复核独立 Critic 发现（不代写业务规格内容）。当用户要求检查追溯矩阵、排查孤立或错误引用、核对文档与交付结果一致性时触发。
version: "4.0.0"
---

# SDLC 治理与结果审计（sdlc-governance）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：全库追溯矩阵与双向检查、孤立或幽灵编号排查；跨文档一致性核对与交付证据审计；整理独立审查发现与复检结论（REVIEW）。
- 不触发：代写某份 PRD/API/DB 正文（交对应领域技能）；修代码或执行测试（交实现/测试技能）。
- 触发者：任何人或 Agent 在需要时直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：全库受管文档、追溯矩阵 `docs/00-governance/traceability-matrix.md`、门禁与测试证据。
- 交付物：追溯矩阵更新与一致性/结果审计报告；独立审查报告（REVIEW 模板）如实记录发现与复检结果。
- 模板入口（`docs/00-governance/templates/` 下由 Codegen 生成，禁止手改）：
  - REVIEW：`docs/00-governance/templates/review-report-template.md`（落位 `docs/00-governance/reviews/`；文件名 `^([a-z0-9-]*review[a-z0-9-]*|\d{4}-\d{2}-\d{2}-.+)\.md$`；编号 `REVIEW-\d{8}-\d{3}`；必填：目标文档）
- 契约与规范入口：`contracts/docs/types.json`、`contracts/docs/section-specs.json`、`contracts/conventions/id-patterns.json`、`contracts/api/contract.json`、`contracts/db/database.json`、`contracts/uiux/states.json`、`contracts/security/p0-overrides.json`、`contracts/security/secrets.json`、`contracts/grilling/questions.json`、`docs/standards/`（按领域）。

**治理约束**：
- 追溯只认 frontmatter 与受管表格中的编号/字段关系，正文备注提及编号不算追溯证据。
- 追溯矩阵固定 16 列（末列「证据」）、锚点 `traceability-main`，17 项双向检查结论只能填「是 / 不适用」并写明核验依据。
- 一致性核对：编号、章节、接口项、测试用例、测试报告、发布计划与缺陷相互引用有效，无孤立或幽灵编号；规范与契约值一致。
- 结果审计：lint / docpack / trace / stage-check 证据必须来自真实执行与当前版本，未执行不得视为通过；发现阻断问题须修复并复检。

## 3. 工作方式

1. 人类负责触发本 skill、提供业务信息与确认决策；本 skill 直接用 `node` / `pwsh` 执行脚本、门禁与修复循环。
2. 编写或修改前核对上游、模板与契约；禁止编造编号、引用、测试结果或证据；不明确处向用户确认或记入开放问题。
3. 产出或修改后运行正确性门禁与独立 Critic 命令（按需选择，均记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G8
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <交付物路径> --json
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <交付物路径> --report <critic-report.json>
```

- 自动独立 Critic（单轮）：用 `review pack --file <交付物路径> --json` 取 target_hash/6 维度/内容，交只读、新上下文 Critic 子会话按 `contracts/review/review.json` 输出 `critic-report/v1` JSON（findings 含 severity/summary/evidence/suggestion），只报正确性问题，不逐字挑剔；再 `review submit --file <交付物路径> --report <critic-report.json>` 校验并记录 `.sdlc/reviews/<hash16>.json`。
- 阻断（blocker/major）必须修复，修复后重新 pack+submit 验证（可对原 findings 做 1 次针对性复检）；无阻断直接通过；每个交付物最多 1 轮独立 Critic（+至多 1 次复检），禁止无上限新开轮次；G5 `stage-check` 需 DELIVERY 的 `.sdlc/reviews` 通过记录，文档类交付物同样走该流程留证。
- 文档简洁聚焦：只写本层决策/契约/可验证内容，不复述上游全文与重复表格，不添加无消费者章节（保留模板必需章节与全部交付物要求）。
- trace 指引：维护追溯矩阵 17 项结论为「是/不适用」并有依据、主表/证据行完整，按阶段解释：G1–G4 尚无 JUnit（或早期无 TC）时 `TRACE-COVERAGE-JUNIT` 覆盖项 exit 1 属预期，如实报告不阻断；G5 起 TC↔AC↔JUnit 映射必须清零。
- 质量优先：门禁或 Critic 报错必须修复；不得修改门禁、契约、模板生成物、删除失败测试或伪造证据。

## 4. 交付与自检

- 交付内容：改动与摘要、已执行命令及退出码、证据路径与证据等级（实测 / 静态核验 / 未验证）、遗留问题与下一步。
- 未实际执行的检查不得写为通过；不得宣称流程性签发或流程已完成；模板与契约生成物不得手改。
- 全部阻断问题修复并复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
