---
name: sdlc-to-requirements
description: 按契约编写/修订 PRD、MOD、FEAT，不越技术层、FR/AC 可测可追溯；写需求、拆模块或验收标准时触发，不写接口与表结构。
version: "4.0.0"
---

# 需求三件套编写（PRD / MOD / FEAT）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：新建或修订 PRD、MOD、FEAT；补充 GBR/BR/FR/AC 与权限矩阵；把 sdlc-grilling 澄清结论落成需求。
- 不触发：写接口契约（用 sdlc-to-api）；写表结构/索引（用 sdlc-to-database）；拆任务（用 sdlc-to-tasks）。
- 触发者：任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：业务诉求、访谈结论与上游需求（PRD→MOD→FEAT）。
- 交付物：PRD（总纲）、MOD（模块需求）、FEAT（特性卡）。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - PRD：`docs/00-governance/templates/requirement-outline-template.md`（`docs/requirements/`；`^prd-\d{3}-[a-z0-9-]+\.md$`；编号 `PRD-\d{3}`；必填：无额外必填字段）
  - MOD：`docs/00-governance/templates/module-requirement-template.md`（`docs/requirements/`；`^[a-z0-9-]+-mod\.md$`；编号 `MOD-[A-Z][A-Z0-9]{1,15}`；必填：所属总纲）
  - FEAT：`docs/00-governance/templates/feature-card-template.md`（`docs/requirements/`；`^[a-z0-9]+-feat-\d{2}-[a-z0-9-]+\.md$`；编号 `FEAT-[A-Z][A-Z0-9]{1,15}-\d{2}`；必填：所属模块）
- 契约与规范入口：`contracts/`（docs/types.json、docs/section-specs.json、conventions/、api/、db/、uiux/、security/、grilling/、review/）与 `docs/standards/`（按领域）。

**需求硬约束**：
- 编号与文件名符合 `contracts/conventions/id-patterns.json` 且编号域一致（如 `prd-100-auth.md`↔`PRD-100`）
- AC 可测：前提/操作/预期具体可观测；预期禁模糊词（“正常”、“正确”、“符合预期”、“无异常”、“运行良好”、“友好提示”）；`对应 FR` 引用已定义 FR，每条 FR 至少 1 条 AC。
- H2 与模板一致；禁占位符、全 `—` 假行与指引句残留；开放问题须经 sdlc-grilling 澄清回填结论/状态，未关闭不得交付。
- 需求层禁技术实现细节（SQL/接口/缓存/字段/超时/类名/表名/选型，见 `contracts/conventions/req-layering.json`）；术语与权限矩阵一致。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「G0 `stage-check` 通过、sdlc-grilling 澄清记录与 PRD→MOD→FEAT 编号」齐备、上游 stage-check（适用时）通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS；遇未关闭须停下向用户提问澄清并回填，不得带未关闭问题继续或交付）、模板/契约/规范齐备；不满足即立即停止，不写/不改任何交付物，列出缺失项与需补充信息；上游补齐后提示已解锁：G1 完成且 `stage-check --phase G1` 通过，解锁 G2 sdlc-to-tech-design/api/database/uiux 与 G3 testing/tasks。

**强制澄清前置（grilling）**：开始必须先调用 skill 工具加载并真实执行 `sdlc-grilling`（非只读参考），以交互提问或停下直接问用户；记录答复、落盘 `.sdlc/grilling/<date>-*.md|json` 并回填开放问题结论/状态（已关闭/已解决/已确认/不适用）后才能写/改正式文档；未答复前禁写文档，未关闭开放问题不得交付或进入下一阶段。可复用既有记录，仍有未决须重问。

1. 人类负责触发与业务决策；本 skill 用 `node`/`pwsh` 执行脚本、门禁与修复循环。
2. 禁编造编号、引用、测试结果或证据；不明确处向用户确认并回填开放问题，未关闭不得交付。
3. 产出或修改后运行门禁与独立 Critic（记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <PRD/MOD/FEAT 路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G1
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
