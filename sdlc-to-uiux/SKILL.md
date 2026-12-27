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
- 触发者：任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：FEAT（`对应需求`、`对应特性`）与 API 字段/错误码契约。
- 交付物：UIUX 界面交互规范（含结构、标注、文案与状态表）。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - UIUX：`docs/00-governance/templates/uiux-spec-template.md`（`docs/design/`；`^[a-z0-9]+-uiux-\d{3}-[a-z0-9-]+\.md$`；编号 `UIUX-[A-Z][A-Z0-9]{1,15}-\d{3}`；必填：对应需求、对应特性）
- 契约与规范入口：`contracts/`（docs/types.json、docs/section-specs.json、conventions/、api/、db/、uiux/、security/、grilling/、review/）与 `docs/standards/`（按领域）。

**UI/UX 硬约束**：
- 强制 10 状态列：初始加载、加载中、空数据、部分数据、加载失败、无权限、只读、禁用、长文本、超长列表；不适用时写明具体原因，不得删列或改列名。
- 交互、文案与上游 FEAT、API 字段及错误码语义一致；显示字段与 camelCase 契约有明确映射。
- 异常文案不暴露堆栈或 SQL；卡号、手机号等敏感展示写明掩码规则。
- 可访问性标注、设计令牌变更与切图资源可核对。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「G1 FEAT 与 G2 TD/API 字段及错误码（G2 前置 `stage-check` 通过）、开放问题关闭、sdlc-grilling 澄清完成」齐备、上游 stage-check（适用时）通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS；遇未关闭须停下向用户提问澄清并回填，不得带未关闭问题继续或交付）、模板/契约/规范齐备；不满足即立即停止，不写/不改任何交付物，列出缺失项与需补充信息；上游补齐后提示已解锁：UIUX 完成并 `stage-check --phase G2` 通过，解锁 sdlc-to-testing（界面用例）与 sdlc-to-tasks。

**强制澄清前置（grilling）**：开始必须先调用 skill 工具加载并真实执行 `sdlc-grilling`（非只读参考），以交互提问或停下直接问用户；记录答复、落盘 `.sdlc/grilling/<date>-*.md|json` 并回填开放问题结论/状态（已关闭/已解决/已确认/不适用）后才能写/改正式文档；未答复前禁写文档，未关闭开放问题不得交付或进入下一阶段。可复用既有记录，仍有未决须重问。

1. 人类负责触发与业务决策；本 skill 用 `node`/`pwsh` 执行脚本、门禁与修复循环。
2. 禁编造编号、引用、测试结果或证据；不明确处向用户确认并回填开放问题，未关闭不得交付。
3. 产出或修改后运行门禁与独立 Critic（记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <UIUX 文档路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G2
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
