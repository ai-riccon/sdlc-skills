---
name: sdlc-to-requirements
description: 按契约编写/修订 PRD、MOD、FEAT，不越技术层、FR/AC 可测可追溯；写需求、拆模块或验收标准时触发，不写接口与表结构。
version: "4.0.0"
---

# 需求三件套编写（PRD / MOD / FEAT）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：新建/修订 PRD/MOD/FEAT；补 GBR/BR/FR/AC/权限；落盘 grilling 结论。
- 不触发：接口（sdlc-to-api）；表结构（sdlc-to-database）；拆任务（sdlc-to-tasks）。
- 触发者：任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：业务诉求、澄清结论与上游需求。
- 交付物：PRD/MOD/FEAT。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - PRD：`docs/00-governance/templates/requirement-outline-template.md`（`docs/requirements/`；编号 `PRD-\d{3}`；必填：无）
  - MOD：`docs/00-governance/templates/module-requirement-template.md`（`docs/requirements/`；编号 `MOD-[A-Z][A-Z0-9]{1,15}`；必填：所属总纲）
  - FEAT：`docs/00-governance/templates/feature-card-template.md`（`docs/requirements/`；编号 `FEAT-[A-Z][A-Z0-9]{1,15}-\d{2}`；必填：所属模块）
- **必读规范（先实际读取 `docs/standards/<名>-standard.md`；缺失或未读即停）**：requirements-design、document-knowledge-management；契约入口 `contracts/`。

**需求约束**：
- 编号/文件名/目录符合 id-patterns 与 docs/README.md 子文件夹策略（域/模块分组，小型可平铺；归档镜像），域一致（prd-100-auth.md↔PRD-100）。
- AC 可测：前提/操作/预期可观测，禁模糊词（types.json fuzzyWords）；`对应 FR` 引用已定义 FR，每条 FR≥1 条 AC。
- 模板一致；禁占位符/假行/指引句；开放问题经 grilling 回填，未关闭不交付。
- 需求层禁技术细节（SQL/接口/字段等，见 req-layering.json）；术语/权限一致。
- PRD/MOD/FEAT 定稿不得原地改写：无冲突新增只建新文档/新编号（旧 PRD/MOD 清单为基线快照无需回写；新文档写 `变更来源: CR-...` 经 CR/矩阵/task-list 纳入追溯，新 FEAT 声明 所属模块/所属总纲，新 MOD 声明 所属总纲）；冲突走 `sdlc-change-request` 出替代版本（新文件名保留编号段+原文档归档 docs/.archive/YYYYMMDD/原相对路径+change-map 变更标注表），同等适用，`LINEAGE-ARCHIVE-TRACE` 清零。
- 拆分：PRD 按业务域/产品线拆多个（不按技术层/微服务拆），各含范围/模块清单/全局规则；MOD 按限界上下文拆且只归一个 PRD（所属总纲）；微服务为部署单元，由 TD/ADR 映射 1..N 个 MOD，不按 Controller/Service/DAO 拆；FEAT 只属一个 MOD、可独立验收（约 ≤15–20 条 AC，不跨端/服务）；规则只写一次，依赖写表；编号唯一由矩阵/task-list 覆盖。
- **上游缺口处理**：既有需求基线矛盾/缺口须改已定稿 PRD/MOD/FEAT 时：先按 sdlc-change-request 发起 CR，再新建替代/新增文档并过门禁与独立 Critic；不得原地改写。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「G0 stage-check 通过、grilling 记录与需求编号」、上游 stage-check 通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS；未关闭须停下向用户提问澄清回填，不得带未关闭问题继续或交付）、模板/契约/规范齐备；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；补齐后提示已解锁：G1 完成且 G1 stage-check 通过，解锁 G2/G3。

**强制澄清前置（grilling）**：先调用 skill 工具加载并真实执行 `sdlc-grilling`，向用户提问并记录答复，落盘 `.sdlc/grilling/`，回填开放问题结论/状态（已关闭/已解决/已确认/不适用）后方可写文档；未答复前禁写文档，未关闭开放问题不得交付或进入下一阶段。

1. 人类触发；本 skill 用 `node`/`pwsh` 执行脚本、门禁与修复循环。
2. 禁编造编号、引用、测试结果或证据；不明确处向用户确认并回填开放问题，未关闭不交付。
3. 产出或修改后运行门禁与独立 Critic（记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <需求路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G1
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <交付物路径> --json
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <交付物路径> --report <critic-report.json>
```

- 自动独立 Critic：`review pack --file <交付物> --json` 取材料，交只读新上下文子会话按 `contracts/review/review.json` 出 `critic-report/v1`，`review submit --file <交付物> --report <critic-report.json>` 校验并记入 `.sdlc/reviews/<hash16>.json`；初始/复检/级联每轮均须新建 Critic 子会话，不得复用上一轮会话上下文。
- 预算（每周期）：1 轮全量（一次列全阻断）+ ≤1 次复检（`review pack --recheck`）；修复引入新阻断可级联 1 次（总≤3）；无效提交不计，通过/新版本/CR 重置；超限仍阻断须停上报、禁写通过；`stage-check` 核对本阶段交付物 `.sdlc/reviews` 通过记录（缺/过期/阻断即阻断；TASKLIST 活文档除外）。
- 文档简洁：只写本层决策/契约/可验证内容，不复述上游全文与重复表格，不加无消费者章节。
- trace 指引：维护 `docs/00-governance/traceability-matrix.md`：17 项按阶段填「是/不适用」+证据（未到阶段填不适用+依据），主表/证据行完整；G1–G4 仅缺 TC/JUnit 的 `TRACE-COVERAGE-JUNIT` 可 exit 1，其余 trace 清零；G5 起 TC↔AC↔JUnit 清零。
- 质量优先：门禁或 Critic 报错须修复；不得改门禁、契约、模板生成物、删失败测试或伪造证据。

## 4. 交付与自检

- 交付：改动摘要、已执行命令与退出码、证据与等级（实测/静态核验/未验证）、遗留问题与下一步。
- 未执行的检查不得写为通过；模板与契约生成物不得手改。
- 全部阻断修复复检通过后再结束；超限或无法完成时如实报告阻断与所需信息。
