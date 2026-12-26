---
name: sdlc-grilling
description: 在需求模糊、口径不一、边界与异常不清时对用户进行高压追问澄清，逼出可验证业务口径。当用户说“帮我想清楚需求/拷问方案/把需求问透”时触发；不直接起草正式规格文档。
version: "4.0.0"
---

# 对抗式需求访谈（Grilling）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：需求口径含糊，边界、异常、并发或权限不清；编写 PRD/MOD/FEAT 前的需求预澄清；用户明确要求 grilling / 对抗式追问 / 挑战假设。
- 不触发：直接按明确需求编写 PRD/MOD/FEAT（用 sdlc-to-requirements）；编写代码或执行测试（用 sdlc-implement / sdlc-test-driven-development）。
- 触发者：任何人或 Agent 在需要时直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：用户原始诉求、草稿或上游文档；需要澄清的边界、异常、并发与验收口径。
- 交付物：访谈结论与可验证口径（不直接产出受管文档）；未决事项清单（可落入需求文档开放问题表）。
- 模板入口：本 skill 不直接产出受管文档；涉及受管文档时使用对应领域技能的模板。
- 契约与规范入口：`contracts/docs/types.json`、`contracts/docs/section-specs.json`、`contracts/conventions/id-patterns.json`、`contracts/api/contract.json`、`contracts/db/database.json`、`contracts/uiux/states.json`、`contracts/security/p0-overrides.json`、`contracts/security/secrets.json`、`contracts/grilling/questions.json`、`docs/standards/`（按领域）。

**访谈约束**：
- 按 frontier 分轮提问：每轮只问前置已定且当前可答的问题，编号列出并给推荐答案；回答后再推下一轮，依赖未决项留到后续轮。
- 访谈顺序：目标与成功指标 → 范围与非目标 → 业务规则与状态分支 → 并发/重复提交/失败补偿 → 留痕与安全 → 验收口径。
- 可查事实先自行从文件、环境或工具核对，不向用户索要；商业或业务决策由用户确认；答不上来的记未决项，不编造阈值或结论。

## 3. 工作方式

1. 人类只负责触发本 skill、提供业务信息与确认决策；本 skill 直接使用 `node` / `pwsh` 执行脚本与门禁，自动化完成检查与修复循环。
2. 编写或修改前先核对上游文档、模板与契约；禁止编造编号、引用、测试结果或证据；不明确处向用户确认或记入开放问题。
3. 产出或修改后由对应技能运行正确性门禁（lint / docpack / trace / stage-check）；本 skill 记录实际执行情况。
- 门禁说明：访谈本身不走文档门禁；结论写入受管文档后由对应技能执行 lint 与正确性校验。
- 自动独立 Critic：对交付物或代码变更派生只读、全新上下文的 Critic 子会话，只审查正确性（内容、一致性、可测性、可追溯、安全、测试证据与代码缺陷）；按 findings 修复全部阻断问题并复检。Critic 不修改文件，由本 skill 自动触发并直接读取结论，无需用户额外操作。
- 质量优先：门禁或 Critic 报错必须定位修复；不得通过修改门禁、契约、模板生成物、删除失败测试或伪造证据使检查通过。

## 4. 交付与自检

- 交付内容：改动文件与摘要、执行过的命令及退出码、证据路径与证据等级（实测 / 静态核验 / 未验证）、遗留问题与下一步。
- 未实际执行的检查不得写为通过；不得宣称流程性签发或流程已完成；模板与契约的生成物不得手改。
- 全部阻断问题修复并复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
