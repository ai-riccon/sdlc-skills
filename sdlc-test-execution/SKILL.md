---
name: sdlc-test-execution
description: 按 TC 执行测试并产出 TR 与 BUG，用真实 JUnit XML 绑定 AC，记录缺陷根因分析与回归结果。当用户要求执行测试、出测试报告或登记缺陷时触发。
version: "4.0.0"
---

# 测试执行与缺陷登记（TR / BUG）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：按 TC 执行测试并编写 TR / 登记 BUG；用 JUnit XML 核验 AC 覆盖与准出建议；记录缺陷根因分析与回归验证。
- 不触发：未运行测试或无 JUnit 就写通过；在未授权或生产环境执行写操作测试。
- 触发者：任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：TP、TC、JUnit XML 报告与被测实现。
- 交付物：TR 测试报告与 BUG 缺陷登记。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - TR：`docs/00-governance/templates/test-report-template.md`（`docs/testing/`；编号 `TR-[A-Z][A-Z0-9]{1,15}-v\d+\.\d+(\.\d+)?`；必填：被测版本）
  - BUG：`docs/00-governance/templates/bug-registry-template.md`（`docs/testing/`；必填：适用域）
- **必读规范（先实际读取 `docs/standards/<名>-standard.md`；缺失或未读即停）**：testing、secure-development、document-knowledge-management；契约入口 `contracts/`。

**测试执行硬约束**：
- 只记录真实执行结果；无真实 JUnit XML 与退出码不得写通过；缺陷与遗留风险如实保留。
- `trace --junit <XML>` 核验 AC 绑定、passed 且无 failure/error；失败用例关联缺陷或明确环境/数据原因。
- TR 记录被测版本、执行范围、环境、统计、缺陷与覆盖情况；准出建议与证据一致。
- BUG 记录缺陷编号、严重级别、关联需求或用例、复现步骤、根因阶段分析、修复与回归验证；根因未确认时标记「待分析」。
- 执行后更新 TC 结果/证据与 docs/tasks/task-list.md 对应 AC 行 测试状态=测试通过/测试失败、证据与进度总览；大项目任务清单为根总览+明细分片时聚合/更新包含对应 AC 的明细分片（总览根保持空明细表）；仅真实通过才写测试通过，否则如实标测试失败/阻塞；G6 要求全部有效 AC 开发完成/测试通过或不适用且 TASKLIST-CONSISTENCY 清零。
- 目录按 docs/README.md 子文件夹策略：TR/BUG 放 docs/testing/<domain>/[<service>/]（单域小型兼容现布局），归档镜像原路径。
- 测试执行只允许更新 TC 结果/证据、TR/BUG、docs/tasks/task-list.md 测试状态与矩阵等活文档；不得修改/刷新 TASK 或其它上游文档（不得用 docpack refresh 回改 TASK 迁就 TC 变更）；发现 TASK 切片引用下游测试文档或失效，报告 TRACE-DIRECTION 缺陷而非刷新上游。
- **上游缺口处理**：发现 TC/AC/上游口径矛盾须登记 BUG 或按 sdlc-change-request 发起 CR，由对应上游 skill 修订过门禁与独立 Critic；不得直接改上游或刷新 TASK。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「G3 TP/TC、G5 实现/DELIVERY/JUnit 与独立 Critic 通过（`stage-check --phase G5` 通过）、开放问题关闭」、上游 stage-check 通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS；未关闭须停下向用户提问澄清回填，不得带未关闭问题继续或交付）、模板/契约/规范齐备；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；补齐后提示已解锁：G6 TR/BUG 完成并 `stage-check --phase G6` 通过，解锁 G7 sdlc-to-release 与 sdlc-to-operations。

1. 人类触发；本 skill 用 `node`/`pwsh` 执行脚本、门禁与修复循环。
2. 禁编造编号、引用、测试结果或证据；不明确处向用户确认并回填开放问题，未关闭不交付。
3. 产出或修改后运行门禁与独立 Critic（记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TR 或 BUG 路径> --junit .sdlc/evidence/junit.xml
node docs/00-governance/scripts/sdlc-gate.cjs trace --junit .sdlc/evidence/junit.xml
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G6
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
