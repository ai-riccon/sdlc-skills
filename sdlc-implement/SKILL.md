---
name: sdlc-implement
description: 按就绪 TASK 执行代码实现、遵循 write_scope 约束、运行测试并绑定 JUnit 证据，编写交付说明（DELIVERY）。当用户要求按任务开发、实现功能或交付变更时触发。
version: "4.0.0"
---

# 按任务包编码实现（sdlc-implement）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：按 TASK 编码实现功能；编码后核对改动范围、运行测试与记录证据；编写 DELIVERY 交付说明。
- 不触发：擅改 PRD/FEAT 业务口径（走 sdlc-change-request）；手改任务生成区或绕过门禁。
- 触发者：任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：TASK（docpack 校验通过）与上游 FEAT/TD/API/DB 切片、现有代码库。
- 交付物：生产代码、自动化测试、JUnit 证据与 DELIVERY 交付说明。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - DELIVERY：`docs/00-governance/templates/delivery-note-template.md`（`docs/tasks/`；必填：任务包、提交范围）
- **必读规范（先实际读取 `docs/standards/<名>-standard.md`；缺失或未读即停）**：java-backend-coding、frontend-coding、secure-development、testing；契约入口 `contracts/`。

**实现硬约束**：
- 必须由请求指定 TASK 编号或路径；未指定时只读列出候选并请用户指定，禁止自动选默认开工。
- 实现前运行 `docpack verify --task <TASK编号>`；只在 `write_scope` 允许路径改动，超出范围先更新任务包或提交变更申请。
- 【强制 TDD】开始编码前必须调用 skill 工具加载 `sdlc-test-driven-development` 并真实按其执行（先写失败测试→最小实现→重构，保留红/绿证据与 JUnit），禁止只在文字中写“内联 TDD”而不加载；`sdlc-change-request` 触发的修复同样先写失败复现测试；测试绑定 AC，真实 JUnit XML 归档 `.sdlc/evidence/`。
- DELIVERY 按模板记录改动摘要、逐章自检结果（含适用编码/安全规范强制条款核对及真实命令与退出码）、偏差与处理、遗留清单、验证记录与 Agent 参与情况；不得改写门禁或模板。
- G5 完成后更新 docs/tasks/task-list.md：本任务覆盖 AC 行若本任务是该 AC 关联的最后一个未交付任务则标 开发状态=开发完成，否则标 开发中；同步任务索引交付说明/提交与证据、进度总览计数；大项目任务清单为根总览+明细分片时在包含该 TASK 的明细分片更新；不得伪造；TASKLIST-CONSISTENCY 与 stage-check --phase G5 --task <TASK编号> 必须通过。
- 下游不改上游；上游变更经 CR 替代版本与 change-impact 登记同步下游/同级，CR-IMPACT-SYNC、BASELINE-IMMUTABLE 与 TRACE-DIRECTION 清零；不重写旧 TASK。
- **上游缺口处理**：发现上游/TASK 口径缺口须先按 sdlc-change-request 发起 CR 并由对应上游 skill 修订/重出任务包，过门禁与独立 Critic 后再继续；不得直接改上游、旧 TASK 或越 write_scope。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「`stage-check --phase G3`/G4 通过、`docpack verify` 通过、TASK 已由请求指定、上游开放问题关闭」、上游 stage-check 通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS；未关闭须停下向用户提问澄清回填，不得带未关闭问题继续或交付）、模板/契约/规范齐备；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；补齐后提示已解锁：G5 交付、JUnit 与独立 Critic 通过并 `stage-check --phase G5` 通过，解锁 G6 sdlc-test-execution 与 G7 sdlc-to-release。

1. 人类触发；本 skill 用 `node`/`pwsh` 执行脚本、门禁与修复循环。
2. 禁编造编号、引用、测试结果或证据；不明确处向用户确认并回填开放问题，未关闭不交付。
3. 产出或修改后运行门禁与独立 Critic（记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <DELIVERY 路径> --junit .sdlc/evidence/junit.xml
node docs/00-governance/scripts/sdlc-gate.cjs trace --junit .sdlc/evidence/junit.xml
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G5 --task <TASK编号>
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
