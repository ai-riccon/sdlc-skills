---
name: sdlc-grilling
description: 对用户高压追问澄清需求与设计口径，逼出可验证结论；也是需求/设计类技能强制加载的澄清前置。当需求模糊、口径不一、边界或异常不清或用户要求 grilling 时触发；不直接起草正式规格文档。
version: "4.0.0"
---

# 对抗式需求访谈（Grilling）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：需求/设计口径含糊，边界、异常、并发、权限或失败分支不清；被 sdlc-to-requirements/tech-design/api/database/uiux 强制加载作澄清前置；用户明确要求 grilling / 对抗式追问 / 挑战假设。
- 不触发：直接编写正式 PRD/MOD/FEAT 或设计文档（澄清后交 sdlc-to-* 落盘）；编写代码或执行测试（用 sdlc-implement / sdlc-test-driven-development）。
- 触发者：任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：用户原始诉求、草稿或上游文档；上游开放问题表与 `.sdlc/grilling/` 已有记录；待澄清的边界、异常、并发与验收口径。
- 交付物：访谈结论、用户答复记录与可验证口径（可落盘 `.sdlc/grilling/<date>-*.md|json`）；回填开放问题结论/状态；不直接产出受管业务文档。
- 模板入口：本 skill 不直接产出受管文档；涉及受管文档时使用对应领域技能的模板。
- 契约与规范入口：`contracts/`（docs/types.json、docs/section-specs.json、conventions/、api/、db/、uiux/、security/、grilling/、review/）与 `docs/standards/`（按领域）。

**访谈约束**：
- 被需求/设计类技能强制加载的澄清器：直接向用户提问，一次聚焦阻塞问题并给推荐答案；记录用户答复并回填开放问题结论/状态（已关闭/已解决/已确认/不适用）；不直接写业务受管文档（澄清记录可落盘）。
- 按 frontier 分轮提问：每轮只问前置已定且当前可答的问题，编号列出并给推荐答案；回答后再推下一轮，依赖未决项留到后续轮。
- 访谈顺序：目标与成功指标 → 范围与非目标 → 业务规则与状态分支 → 并发/重复提交/失败补偿 → 留痕与安全 → 验收口径。
- 可查事实先自行从文件、环境或工具核对，不向用户索要；商业或业务决策由用户确认；答不上来的记未决项，不编造阈值或结论。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「用户原始诉求/草稿/上游文档与待澄清事项（无需上游 stage-check）」齐备、上游 stage-check（适用时）通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS；遇未关闭须停下向用户提问澄清并回填，不得带未关闭问题继续或交付）、模板/契约/规范齐备；不满足即立即停止，不写/不改任何交付物，列出缺失项与需补充信息；上游补齐后提示已解锁：澄清结论落盘 `.sdlc/grilling/` 后解锁 sdlc-to-requirements 与设计类技能（sdlc-to-tech-design/api/database/uiux）；未决项继续澄清。

1. 人类负责触发与业务决策；本 skill 用 `node`/`pwsh` 执行脚本、门禁与修复循环。
2. 禁编造编号、引用、测试结果或证据；不明确处向用户确认并回填开放问题，未关闭不得交付。
3. 产出或修改后运行门禁与独立 Critic（记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <交付物路径> --json
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <交付物路径> --report <critic-report.json>
```

- 门禁说明：访谈本身不走文档门禁；本技能无受管交付物时不执行 review，结论写入受管文档后由对应技能执行 lint 与 review pack/submit 留证。
- 自动独立 Critic（单轮）：`review pack --file <交付物> --json` 取 target_hash/6 维度/内容，交只读新上下文 Critic 子会话按 `contracts/review/review.json` 输出 `critic-report/v1` JSON（findings 含 severity/summary/evidence/suggestion，只报正确性），再 `review submit --file <交付物> --report <critic-report.json>` 校验并记录 `.sdlc/reviews/<hash16>.json`。
- 阻断（blocker/major）须修复后重新 pack+submit（可做 1 次针对性复检）；无阻断直接通过；每个交付物最多 1 轮独立 Critic（+至多 1 次复检）；G5 `stage-check` 需 DELIVERY 的 `.sdlc/reviews` 通过记录，文档类交付物同流程留证。
- 质量优先：门禁或 Critic 报错须修复；不得改门禁、契约、模板生成物、删失败测试或伪造证据。

## 4. 交付与自检

- 交付：改动摘要、已执行命令与退出码、证据路径与等级（实测/静态核验/未验证）、遗留问题与下一步。
- 未执行的检查不得写为通过；不得宣称流程已完成；模板与契约生成物不得手改。
- 全部阻断问题修复复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
