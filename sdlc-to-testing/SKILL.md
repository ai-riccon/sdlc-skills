---
name: sdlc-to-testing
description: 编写测试计划（TP）与测试用例（TC），把用例精确绑定 FR/AC 与接口项，覆盖正向、边界、异常与权限场景。当用户要求写测试计划或用例时触发。
version: "4.1.0"
---

# 测试计划与用例设计（TP / TC）

> pack 4.1.0 / kit 4.1.0 / 模板 v4.0；契约 `contracts/`；门禁 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：编写 TP / TC 测试设计文档；为 AC 设计正向、边界、异常与权限用例；制定准入准出与测试数据准备方案。
- 不触发：执行测试并产出报告（用 sdlc-test-execution）；降低需求 AC 标准以迁就实现；拆解 TASK/TASKLIST（用 sdlc-to-tasks，独立主技能会话）。
- 任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：FEAT（FR/AC）与 TD/API/DB 契约（可按任务 §3 compact 上下文定位相关契约）。
- 交付物：TP 测试计划与 TC 测试用例集。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - TP：`docs/00-governance/templates/test-plan-template.md`（`docs/testing/`；编号 `TP-[A-Z][A-Z0-9]{1,15}-\d{3}`；必填：对应需求、被测版本）
  - TC：`docs/00-governance/templates/test-case-template.md`（`docs/testing/`；必填：特性、被测版本）
- **必读规范（先实际读取 `docs/standards/<名>-standard.md`）**：按 `docs/standards/AGENTS.md` 任务类型映射只读适用规范与章节（不整篇加载），核心强制条款不得跳过，缺失或未读适用章节即停。候选规范：testing、secure-development、java-backend-coding、frontend-coding；契约入口 `contracts/`。

**测试设计硬约束**：
- 编号符合契约（TP / TC）；TC 表「用例编号」「关联验收标准」由机器解析追溯，引用 AC 必须真实存在。
- 每条核心 AC 有用例覆盖，包含正常流、边界（阈值 ±1、空/超长）、无权限与并发冲突场景。
- 预期结果写具体状态、结果码或字段值，禁止模糊词（“正常”、“正确”、“符合预期”、“无异常”、“运行良好”、“友好提示”）；测试数据不得含真实个人信息或真实密钥样式。
- 未覆盖项如实说明原因与风险；先核对上游开放问题全部关闭，遇未决停下直接向用户提问澄清并回填结论/状态，不得带未关闭开放问题继续；测试环境、数据准备与证据路径可复现执行；运行 JUnit 前确保 `.sdlc/evidence` 目录存在，证据按 TASK 独立命名 `.sdlc/evidence/<TASK>-junit.xml` 并写入计划 `verification[].evidence`。
- 目录按 docs/README.md 子文件夹策略：TP/TC/TR/BUG 放 docs/testing/<domain>/[<service>/]（单域小型 testing/<domain>/），按 FEAT 拆 TC、按版本出 TR；归档镜像原路径。
- G3 双技能边界：本 skill 仅产出 TP/TC，禁止加载 sdlc-to-tasks 或代写 TASK/TASKLIST；G3 门禁缺 TASK/TASKLIST 仅如实报告为待补项（由独立 sdlc-to-tasks 会话补齐），不得扩展本会话。
- **上游缺口处理**：FEAT/AC 或 TD/API/DB 口径缺口须先按 sdlc-change-request 发起 CR 并由对应上游 skill 修订、过上游门禁与独立 Critic 后再写 TP/TC；不得降低 AC 标准或直接改上游。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「G1 FEAT/AC 与 G2 TD/API/DB 齐备且 `stage-check --phase G2` 通过、上游开放问题全部关闭」、上游 stage-check 通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS）、模板/契约/规范齐备；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；补齐后解锁：本 skill 的 TP/TC 与独立 sdlc-to-tasks 的 TASK/TASKLIST 均完成并 `stage-check --phase G3` 通过，解锁 sdlc-implement（TDD 绑定 AC）与 sdlc-test-execution。

人类触发后由本 skill 用 `node`/`pwsh` 自动执行脚本、门禁与修复循环；禁编造编号、引用、测试结果或证据，不明确处向用户确认回填开放问题；产出/修改后运行门禁与独立 Critic（记录真实退出码）：

```pwsh
$GATE = "docs/00-governance/scripts/sdlc-gate.cjs"
node $GATE lint --path <TP/TC 路径>
node $GATE trace --repo-root .
```

- 命令块为 PowerShell 7；bash 下把首行 `$GATE` 改为 `GATE`。
- Critic：`review pack --file <交付物> --json`（批量 `--files` 出 `critic-report-bundle/v1`）取材料；`--author-session <作者会话>` pack 仅标注、submit 强制；交只读新子会话按 `contracts/review/review.json` 出 `critic-report/v1` 或 bundle（含 `critic_session`/`standards_checked`，DELIVERY 加 `verification_runs`，可含 `coverage`），prompt 用完整仓库相对路径、报告写 `.sdlc/review-packs/`；`review submit` 记入 `.sdlc/reviews/<hash16>.json`（`coverage` 一并写入并计哈希链）；每轮新建子会话，不得复用上一轮会话上下文。
- 预算（每周期）：1 轮全量 + ≤1 次复检（`review pack --recheck`）；修复引入新阻断可级联 1 次（总≤3）；无效提交不计，通过/新版本/CR 重置；超限停上报、禁写通过；`stage-check` 核对本阶段交付物 `.sdlc/reviews` 通过记录（缺/过期/阻断即阻断；TASKLIST 活文档除外）。
- 文档简洁：只写本层决策/契约/可验证内容，不复述上游/重复表。
- trace：维护 `docs/00-governance/traceability-matrix.md` 17 项按阶段填「是/不适用」+证据（未到阶段填不适用+依据），主表/证据行完整；G1–G4 仅缺 TC/JUnit 的 `TRACE-COVERAGE-JUNIT` 可 exit 1，其余清零；G5 起 TC↔AC↔JUnit 清零。
- 质量优先：门禁或 Critic 报错须修复；不得改门禁/契约/模板、删失败测试或伪造证据。

## 4. 交付与自检

- 交付：改动摘要、命令与退出码、证据与等级（实测/静态核验/未验证）、遗留与下一步；阻断修复复检通过后结束，超限或无法完成如实报告；未执行不得写为通过；生成物不得手改。
