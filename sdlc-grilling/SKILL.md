---
name: sdlc-grilling
description: 对用户高压追问澄清需求与设计口径，逼出可验证结论；也是需求/设计类技能强制加载的澄清前置。当需求模糊、口径不一、边界或异常不清或用户要求 grilling 时触发；不直接起草正式规格文档。
version: "4.0.0"
---

# 对抗式需求访谈（Grilling）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约 `contracts/`；门禁 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：需求/设计口径含糊，边界、异常、并发、权限或失败分支不清；被 sdlc-to-requirements/tech-design/api/database/uiux 强制加载作澄清前置；用户明确要求 grilling / 对抗式追问 / 挑战假设。
- 不触发：直接编写正式 PRD/MOD/FEAT 或设计文档（澄清后交 sdlc-to-* 落盘）；编写代码或执行测试（用 sdlc-implement / sdlc-test-driven-development）。
- 任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：用户原始诉求、草稿或上游文档；上游开放问题表与 `.sdlc/grilling/` 已有记录；待澄清的边界、异常、并发与验收口径。
- 交付物：访谈结论、用户答复记录与可验证口径（可落盘 `.sdlc/grilling/<date>-*.md|json`）；回填开放问题结论/状态；不直接产出受管业务文档。
- 模板入口：本 skill 不直接产出受管文档；涉及受管文档时使用对应领域技能的模板。
- **必读规范（先实际读取 `docs/standards/<名>-standard.md`）**：按 `docs/standards/AGENTS.md` 任务类型映射只读适用规范与章节（不整篇加载），安全/测试/交付证据等核心强制条款不得跳过，缺失或未读适用章节即停（missing/unread applicable sections -> stop）。候选规范：requirements-design；契约入口 `contracts/`。

**访谈约束**：
- 被需求/设计类技能强制加载的澄清器：直接向用户提问，一次聚焦阻塞问题并给推荐答案；记录用户答复并回填开放问题结论/状态（已关闭/已解决/已确认/不适用）；不直接写业务受管文档（澄清记录可落盘）。
- 按 frontier 分轮提问：每轮只问前置已定且当前可答的问题，编号列出并给推荐答案；回答后再推下一轮，依赖未决项留到后续轮。
- 访谈顺序：目标与成功指标 → 范围与非目标 → 业务规则与状态分支 → 并发/重复提交/失败补偿 → 留痕与安全 → 验收口径。
- 可查事实先自行从文件、环境或工具核对，不向用户索要；商业或业务决策由用户确认；答不上来的记未决项，不编造阈值或结论。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「用户原始诉求/草稿/上游文档与待澄清事项（无需上游 stage-check）」、上游 stage-check 通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS；未关闭须停下向用户提问回填，不得带未关闭问题继续/交付）、模板/契约/规范齐备；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；补齐后解锁：澄清结论落盘 `.sdlc/grilling/` 后解锁 sdlc-to-requirements 与设计类技能（sdlc-to-tech-design/api/database/uiux）；未决项继续澄清。

人类触发后由本 skill 用 `node`/`pwsh` 自动执行脚本、门禁与修复循环；禁编造编号、引用、测试结果或证据，不明确处向用户确认回填开放问题；产出/修改后运行门禁与独立 Critic（记录真实退出码）：

```bash
GATE="node docs/00-governance/scripts/sdlc-gate.cjs"
$GATE review pack --file <交付物路径> --json
$GATE review submit --file <交付物路径> --report <critic-report.json>
```

- 门禁说明：访谈本身不走文档门禁；本技能无受管交付物时不执行 review，结论写入受管文档后由对应技能执行 lint 与 review pack/submit 留证。
- Critic：`review pack --file <交付物> --json` 取材料，交只读新上下文 Critic 子会话按 `contracts/review/review.json` 出 `critic-report/v1`，`review submit` 记入 `.sdlc/reviews/<hash16>.json`；每轮新建子会话，不得复用上一轮会话上下文。
- 预算（每周期）：1 轮全量 + ≤1 次复检（`review pack --recheck`）；修复引入新阻断可级联 1 次（总≤3）；无效提交不计，通过/新版本/CR 重置；超限停上报、禁写通过；`stage-check` 核对本阶段交付物 `.sdlc/reviews` 通过记录（缺/过期/阻断即阻断；TASKLIST 活文档除外）。
- 质量优先：门禁或 Critic 报错须修复；不得改门禁、契约、模板生成物、删失败测试或伪造证据。

## 4. 交付与自检

- 交付：改动摘要、命令与退出码、证据与等级（实测/静态核验/未验证）、遗留与下一步；阻断全部修复复检通过后再结束，超限或无法完成如实报告；未执行不得写为通过；模板与契约生成物不得手改。
