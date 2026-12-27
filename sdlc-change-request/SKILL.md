---
name: sdlc-change-request
description: 发起与处置变更申请单（CR），记录问题、影响、建议与处理结论，保持变更目标与验证证据可追溯。当用户要求提出变更、修订受管文档或记录变更处置时触发。
version: "4.0.0"
---

# 变更申请与处置（CR）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：对受管文档提出变更；记录问题/影响/建议与处理结论；改上游前先记变更范围。
- 不触发：直接改目标文档不记变更（纯笔误除外）；写普通任务包（sdlc-to-tasks）。
- 触发者：任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：目标文档/章节、变更依据与影响范围。
- 交付物：CR 变更申请单。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - CR：`docs/00-governance/templates/change-request-template.md`（`docs/00-governance/changes/`；编号 `CR-\d{8}-\d{3}`；必填：目标文档、目标章节、提出时间）
- 契约与规范入口：`contracts/`（类型/section-specs/编号/API/DB/UIUX/安全/grilling/review）与 `docs/standards/`。

**变更硬约束**：
- CR 编号符合 `CR-\d{8}-\d{3}`，文件名 `cr-YYYYMMDD-NNN-*.md`；必填 目标文档/目标章节/提出时间；处置表含 变更类型/处置方案/新增文档/归档文档/验证证据/处理结论。
- 决策/范围不清或有未关闭开放问题：先调用 skill 工具加载并真实执行 `sdlc-grilling` 向用户澄清关闭开放问题（未答复前不写正式文档）。通过门禁并提交的受管文档/任务包为定稿基线，不得原地改写；仅 traceability-matrix.md、docs/tasks/task-list.md 可随进度更新。
- 新增（不冲突）只建新文档/新编号（可写 变更来源: CR-...），原文档不动、旧 PRD/MOD 清单为基线快照无需回写；新文档经 CR 新增文档清单、追溯矩阵与 task-list 纳入追溯（新 FEAT 声明 所属模块/所属总纲、新 MOD 声明 所属总纲）；替代（冲突/已实现变更）新建新文件名（保留原编号段使 code 与文件名一致，不覆盖原路径），原文档原样归档 docs/.archive/YYYYMMDD/原相对路径。
- 替代文档 frontmatter 必含 version（不同于原文档版本）、原文档版本、变更来源（至少 1 个活动 CR 编号）、替代文档；变更记录章节放 change-map 变更标注表（编号/对象、原归属版本、变更类型 沿用/新增/修改/废止、原编号/对象、说明），每个结构化定义（GBR/BR/FR/AC/IF/API_ITEM/DB 表名）须标注且旧定义不得无说明消失；PRD/MOD/FEAT 等均适用。
- 处置：旧 TASK 不改不删（原定位解析归档旧版）；新/变更范围新建 TASK 并 docpack build；同步 traceability-matrix.md 与 docs/tasks/task-list.md（新增/修改 AC 行重置 未开始/未测试+新任务关联）；重跑受影响阶段 lint/trace/stage-check（G1/G2/G3/G5/G6）与新增/修订文档 Critic；LINEAGE-ARCHIVE-TRACE、TASKLIST-CONSISTENCY 清零。
- 同主题未处理 CR 复用或说明；无需变更写明依据并关闭；仅写 CR 不更新文档不算已实施。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「目标文档现行版本、变更依据与下游清单（上游已通过）」齐备、上游 stage-check 通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS；遇未关闭须停下向用户提问澄清回填，不得带未关闭问题继续或交付）、模板/契约/规范齐备；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；补齐后提示已解锁：处置并重跑门禁后解锁对应阶段（需求→sdlc-to-requirements；代码修复→sdlc-implement 并按 TDD 执行）。

1. 人类触发与决策；本 skill 用 `node`/`pwsh` 执行脚本、门禁与修复循环。
2. 禁编造编号、引用、测试结果或证据；不明确处向用户确认并回填开放问题，未关闭不得交付。
3. 产出或修改后运行门禁与独立 Critic（记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <CR 路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <交付物路径> --json
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <交付物路径> --report <critic-report.json>
```

- 自动独立 Critic（单轮）：`review pack --file <交付物> --json` 取 target_hash/6 维度/内容，交只读新上下文子会话按 `contracts/review/review.json` 出 `critic-report/v1` JSON（findings 四字段齐全），`review submit --file <交付物> --report <critic-report.json>` 校验并记入 `.sdlc/reviews/<hash16>.json`。
- 阻断（blocker/major）修复后重 pack+submit（可 1 次复检）；每个交付物最多 1 轮 Critic（+1 次复检）；G5 `stage-check` 需 DELIVERY 的 `.sdlc/reviews` 通过记录。
- 文档简洁：只写本层决策/契约/可验证内容，不复述上游全文与重复表格，不加无消费者章节。
- trace 指引：维护 `docs/00-governance/traceability-matrix.md`（17 项为「是/不适用」有依据、主表/证据行完整；可委派 sdlc-governance）；G1–G4 无 JUnit/TC 时 `TRACE-COVERAGE-JUNIT` exit 1 属预期，G5 起 TC↔AC↔JUnit 必须清零。
- 质量优先：门禁或 Critic 报错须修复；不得改门禁、契约、模板生成物、删失败测试或伪造证据。

## 4. 交付与自检

- 交付：改动摘要、已执行命令与退出码、证据路径与等级（实测/静态核验/未验证）、遗留问题与下一步。
- 未执行的检查不得写为通过；不得宣称流程已完成；模板与契约生成物不得手改。
- 全部阻断问题修复复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
