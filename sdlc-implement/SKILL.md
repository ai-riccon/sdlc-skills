---
name: sdlc-implement
description: 按就绪 TASK 执行代码实现、遵循 write_scope 约束、运行测试并绑定 JUnit 证据，编写交付说明（DELIVERY）。当用户要求按任务开发、实现功能或交付变更时触发。
version: "4.1.0"
---

# 按任务包编码实现（sdlc-implement）

> pack 4.1.0 / kit 4.1.0 / 模板 v4.0；契约 `contracts/`；门禁 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：按 TASK 编码实现功能；编码后核对改动范围、运行测试与记录证据；编写 DELIVERY 交付说明。
- 不触发：擅改 PRD/FEAT 业务口径（走 sdlc-change-request）；手改任务生成区或绕过门禁。
- 任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：TASK（docpack 校验通过；§3 compact 任务上下文与 §2 引用）、现有代码库。
- 交付物：生产代码、自动化测试、JUnit 证据与 DELIVERY 交付说明。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - DELIVERY：`docs/00-governance/templates/delivery-note-template.md`（`docs/tasks/`；必填：任务包、提交范围）
- **必读规范（先实际读取 `docs/standards/<名>-standard.md`）**：按 `docs/standards/AGENTS.md` 任务类型映射只读适用规范与章节（不整篇加载），核心强制条款不得跳过，缺失或未读适用章节即停。候选规范：java-backend-coding、frontend-coding、secure-development、testing；契约入口 `contracts/`。

**实现硬约束**：
- 必须由请求指定 TASK 编号或路径；未指定时只读列出候选并请用户指定，禁止自动选默认开工。
- 实现前运行 `docpack verify --task <TASK编号>`（`TASK-CONTEXT-INCOMPLETE` 清零）并核对 frontmatter `covers_ac`；默认只读 §3 compact 生成区，缺信息按 §2 引用定位追读或 refresh，不得凭记忆补写；生成区超 64KB 须收窄或拆分，不得删必需上下文；只在 `write_scope` 允许路径改动，超出范围先更新任务包或提交变更申请。
- 计划先行（plan-first）：编码前按 `docs/00-governance/plans/README.md` 创建/确认 `.sdlc/plans/<TASK>.json`（task-plan/v1，模板 `docs/00-governance/plans/task-plan-template.json`，含文件/步骤/风险/验证），计划须人类确认；写 `.sdlc/active-task.json`（task/plan 路径），完成或失败后清理；计划文件须在 write_scope 内，计划外文件在 DELIVERY §3 登记偏差。
- 执行期护栏：OpenCode guard 等宿主插件保护受保护路径、`.sdlc/reviews`、`.sdlc/evidence`、TASK §3 生成区与越界写（bugfix 模式保护既有测试），不得绕过；宿主未启用时仍按同等约束自律。
- 【强制 TDD】开始编码前必须调用 skill 工具加载 `sdlc-test-driven-development` 并真实按其执行（先写失败测试→最小实现→重构，保留红/绿证据与 JUnit），禁止只在文字中写“内联 TDD”而不加载；`sdlc-change-request` 触发的修复同样先写失败复现测试；测试绑定 AC，真实 JUnit XML 归档 `.sdlc/evidence/`。
- 证据文件：运行 JUnit 前确保 `.sdlc/evidence` 目录存在；每个 TASK 使用独立文件 `.sdlc/evidence/<TASK>-junit.xml` 并写入计划 `verification[].evidence`（G5 只绑定计划声明 XML，防多任务失效）。
- 证据生成：优先在计划/写域内测试配置产出独立 JUnit；构建配置属其他 TASK 写域时不得越界修改，可基于真实测试执行产生的 Surefire/JUnit 报告聚合为 `.sdlc/evidence/<TASK>-junit.xml` 并在 DELIVERY §3 明确登记偏差；聚合仅限真实用例/结果，不得虚构/改写，未执行不得写通过。
- 单工作区约束：`.sdlc/active-task.json` 与 G5 git diff 证据为单工作区单例；同工作区多并行 TASK 须串行（每个验收提交后再下一个）或各用独立 git worktree/会话与独立 active-task/plan/JUnit，禁止同工作区并发修改共享 task-list；task-order 可并行仅指依赖/写域允许，不要求同目录并发。
- DELIVERY 按模板记录改动摘要/逐章自检（含适用编码/安全规范强制条款核对及真实命令与退出码）/偏差与处理/遗留清单/验证记录与 Agent 参与情况；§5 绑定 `.sdlc/evidence` JUnit XML、代码 diff 证据哈希与独立 Critic 记录（见 `REVIEW.md`）；不得改写门禁或模板。
- G5 完成后更新同目录 task-list.md（多任务更新含该 TASK 明细分片，总览根空明细表）：本任务覆盖 AC 行若为关联最后未交付任务则标 开发状态=开发完成，否则开发中；同步任务索引交付说明/提交/证据与进度计数；不得伪造；TASKLIST-CONSISTENCY 与 stage-check --phase G5 --task <TASK编号> 必须通过。
- 下游不改上游；上游变更经 CR 替代版本与 change-impact 登记同步下游/同级，CR-IMPACT-SYNC、BASELINE-IMMUTABLE 与 TRACE-DIRECTION 清零；不重写旧 TASK。
- **上游缺口处理**：发现上游/TASK 口径缺口须先按 sdlc-change-request 发起 CR 并由对应上游 skill 修订/重出任务包，过门禁与独立 Critic 后再继续；不得直接改上游、旧 TASK 或越 write_scope。

## 3. 工作方式

**上游/上下文门禁**：核对「`stage-check --phase G3`/G4 通过、`docpack verify` 通过、TASK 已由请求指定、上游开放问题关闭」、stage-check 通过、开放问题关闭（STAGE-OPEN-QUESTIONS）、模板/契约/规范齐备；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；解锁：G5 交付、JUnit 与独立 Critic 通过并 `stage-check --phase G5` 通过，解锁 G6 sdlc-test-execution 与 G7 sdlc-to-release。

人类触发后本 skill 用 `node`/`pwsh` 自动执行脚本、门禁与修复循环；禁编造编号/引用/测试结果/证据，不明确处向用户确认并回填开放问题；产出/修改后运行门禁与独立 Critic（记退出码）：

```pwsh
$GATE = "docs/00-governance/scripts/sdlc-gate.cjs"
node $GATE docpack verify --task <TASK编号>
node $GATE lint --path <DELIVERY 路径> --junit .sdlc/evidence/<TASK>-junit.xml
node $GATE trace --junit .sdlc/evidence/<TASK>-junit.xml
node $GATE stage-check --phase G5 --task <TASK编号>
```

- 命令块为 PowerShell 7；bash 下把首行 `$GATE` 改为 `GATE`。
- Critic：`review pack --file <交付物> --json`（批量 `--files` 出 `critic-report-bundle/v1`）取材料；`--author-session` pack 仅标注、submit 强制；交只读新子会话按 `contracts/review/review.json` 出 `critic-report/v1`/bundle（含 `critic_session`/`standards_checked`，DELIVERY 加 `verification_runs`，可含 `coverage`），prompt 用仓库相对路径、报告写 `.sdlc/review-packs/`；`review submit` 记入 `.sdlc/reviews/<hash16>.json`（`coverage` 写入并计哈希链）；每轮新建会话，不得复用上一轮会话上下文。
- 预算（每周期）：1 轮全量 + ≤1 次复检（`review pack --recheck`）；修复引入新阻断可级联 1 次（总≤3）；无效提交不计，通过/新版本/CR 重置；超限停报、禁写通过；`stage-check` 核对本阶段交付物 `.sdlc/reviews` 通过记录（缺/过期/阻断即阻断；TASKLIST 活文档除外）。
- 文档简洁：只写本层决策/契约/可验证内容，不复述上游/重复表。
- trace：维护 `docs/00-governance/traceability-matrix.md` 17 项按阶段填「是/不适用」+证据（未到填不适用+依据），主表/证据行完整；G1–G4 仅缺 TC/JUnit 的 `TRACE-COVERAGE-JUNIT` 可 exit 1，其余清零；G5 起 TC↔AC↔JUnit 清零。
- 质量优先：门禁或 Critic 报错须修复；不得改门禁/契约/模板、删失败测试或伪造证据。

## 4. 交付与自检

- 交付：改动摘要、命令/退出码、证据与等级（实测/静态核验/未验证）、遗留与下一步；阻断修复复检通过后结束；超限或无法完成如实报告；未执行不得写通过；生成物不得手改。
