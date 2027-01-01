---
name: sdlc-to-tasks
description: 把需求/设计拆成原子 TASK：定义 write_scope、§2 需读章节并用 docpack 生成上游切片生成区。拆任务、构建或刷新任务包时触发；不编码。
version: "4.1.0"
---

# 任务包拆解与生成区构建（TASK）

> pack 4.1.0 / kit 4.1.0 / 模板 v4.0；契约 `contracts/`；门禁 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：从 FEAT/TD/API/DB 拆解 TASK；运行 docpack build/refresh/verify；维护与任务包同目录的 task-list.md。
- 不触发：直接写代码（用 sdlc-implement / sdlc-test-driven-development）；手改生成区或改上游验收标准；编写 TP/TC（用 sdlc-to-testing）。
- 任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：FEAT/MOD/PRD 与必要的 TD/API/DB/UIUX 文档（含 FEAT AC 范围）。
- 交付物：TASK 任务包与同目录 TASKLIST 活清单 task-list.md（含执行顺序与并行调度）。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - TASK：`docs/00-governance/templates/task-pack-template.md`（`docs/tasks/`；编号 `TASK-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{2}`；必填：所属特性、所属模块）
  - TASKLIST：`docs/00-governance/templates/task-list-template.md`（`docs/tasks/`；必填：无）
- **必读规范（先实际读取 `docs/standards/<名>-standard.md`）**：按 `docs/standards/AGENTS.md` 任务类型映射只读适用规范与章节（不整篇加载），核心强制条款不得跳过，缺失或未读适用章节即停。候选规范：requirements-design、technical-design、testing、document-knowledge-management；契约入口 `contracts/`。

**任务包硬约束**：
- H2 与模板一致；禁手改 `SDLC:GENERATED`；`write_scope` 双声明一致非空；旧 TASK 不改写。
- §2 仅允许 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX 上游（禁止引用 TC/TP/TR/BUG/DELIVERY/RELEASE/ITER；测试口径取自 FEAT 的 FR/AC，不嵌入测试结果；TRACE-DIRECTION 清零）；声明版本/需读章节/校验值，章节填具体号/最小范围（支持 §N.M），禁全文。
- 新 TASK 的 covers_ac 为 FEAT AC 数组并与 task-list 一致；focused 时 docpack build/refresh 生成 §3 compact 投影（按需投影去噪，头部清单与 generatedBytes/contextCoverage/contextBytesBySource），软预算 64KB，超限收窄或拆分；verify 后 TASK-CONTEXT-INCOMPLETE 与 TASK-SLICE-SET-MATCH 清零，不伪造校验值；无 slice_focus 存量兼容全量。
- 写域自洽：write_scope 须与 §4 步骤/验收自洽，覆盖全部文件及共享集成点（路由、布局、导航、状态/请求模块、构建与证据输出配置）；确需他 TASK 承接时当前 TASK 引用承接 TASK 编号/衔接点，承接 TASK §4 步骤/§7 风险落项，禁口头遗留或仅 DELIVERY 登记；JUnit/证据路径须与构建配置一致并写明产出/聚合口径。
- TASK 拆分粒度：按可独立交付/端到端验证的垂直切片拆分；同一功能/同一 FEAT 的前端、后端、数据库迁移与测试必须在同一 TASK（同一服务/部署单元 write_scope 同含前后端），禁止按技术层或前端/后端拆 TASK；仅跨独立部署单元/微服务按服务拆并用 blocked_by/集成验证衔接；超 64KB/过大先收窄需读章节，仍超限按同 FEAT 内聚 AC 子集拆且每片端到端、AC 不重叠；平台基座可前置；allowed_commands/write_scope 匹配技术栈，禁照搬他端命令。
- 目录按 docs/README.md 子文件夹策略：TASK/DELIVERY 放 tasks/域[服务]；任务清单与任务包同目录（平铺根 docs/tasks/task-list.md；多任务根总览+各目录明细分片）；归档原路径。
- 维护同目录 task-list.md（TASKLIST）：§2 task-order（同序可并行、依赖取 blocked_by、可并行列同号、调度说明、相对链接）、§3 进度、§4 有效 AC 行（共享 AC 列全部 TASK）、§5 任务索引 TASK→AC→FR→FEAT→MOD；无遗漏/幽灵，TASKLIST-CONSISTENCY 清零；总览根四表空并用 task-list-index 分片。
- 先核对上游开放问题全部关闭；未决停下直接向用户提问澄清并回填结论/状态，不得带未关闭开放问题继续。
- 任务计划与并行：TASK §4 写明编码前创建 `.sdlc/plans/<TASK编号>.json`（模板 `docs/00-governance/plans/task-plan-template.json`）并写 `.sdlc/active-task.json`、计划经人类确认；同序并行任务 write_scope/doc_scope 互不重叠；`.sdlc/active-task.json` 与 G5 diff 证据为单工作区单例：同工作区并行 TASK 须串行或各用独立 git worktree/会话与独立 active-task/plan/JUnit，禁止同工作区并发修改共享 task-list；task-order 可并行仅指依赖/写域允许，不要求同目录并发。
- G3 双技能边界：仅产出 TASK/TASKLIST，禁止加载 sdlc-to-testing 或代写 TP/TC；缺 TP/TC 仅报告待补项，不扩展本会话；前端 TASK 必须保留 UIUX 引用，不得删上游引用或降覆盖规避门禁/预算告警，遇缺陷停报。
- **上游缺口处理**：上游章节/接口项缺口或矛盾须先按 sdlc-change-request 发起 CR 并加载对应上游 skill 修订、过上游门禁与独立 Critic 后重新 docpack build/refresh；不得改上游迁就。

## 3. 工作方式

**上游/上下文门禁**：核对「G1/G2 文档齐备且 `stage-check --phase G2` 通过、TD/API/DB/UIUX 就绪、上游开放问题全部关闭」、stage-check 通过、开放问题关闭（STAGE-OPEN-QUESTIONS）、模板/契约/规范齐备；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；解锁：本 skill 的 TASK/TASKLIST 与独立 sdlc-to-testing 的 TP/TC 均完成并 `stage-check --phase G3` 通过，解锁 G4/G5 sdlc-implement（含 TDD）与 sdlc-test-execution。

人类触发后本 skill 用 `node`/`pwsh` 自动执行脚本、门禁与修复循环；禁编造编号/引用/测试结果/证据，不明确处向用户确认并回填开放问题；产出/修改后运行门禁与独立 Critic（记退出码）：

```pwsh
$GATE = "docs/00-governance/scripts/sdlc-gate.cjs"
node $GATE docpack build --path <TASK 路径>
node $GATE docpack verify --path <TASK 路径>
node $GATE lint --path <TASK 或 task-list 路径>
```

- 命令块为 PowerShell 7；bash 下把首行 `$GATE` 改为 `GATE`。
- Critic：`review pack --file <交付物> --json`（批量 `--files` 出 `critic-report-bundle/v1`）取材料；`--author-session` pack 仅标注、submit 强制；交只读新子会话按 `contracts/review/review.json` 出 `critic-report/v1`/bundle（含 `critic_session`/`standards_checked`，DELIVERY 加 `verification_runs`，可含 `coverage`），prompt 用仓库相对路径、报告写 `.sdlc/review-packs/`；`review submit` 记入 `.sdlc/reviews/<hash16>.json`（`coverage` 写入并计哈希链）；每轮新建会话，不得复用上一轮会话上下文。
- 预算（每周期）：1 轮全量 + ≤1 次复检（`review pack --recheck`）；修复引入新阻断可级联 1 次（总≤3）；无效提交不计，通过/新版本/CR 重置；超限停报、禁写通过；`stage-check` 核对本阶段交付物 `.sdlc/reviews` 通过记录（缺/过期/阻断即阻断；TASKLIST 活文档除外）。
- 文档简洁：只写本层决策/契约/可验证内容，不复述上游/重复表。
- trace：维护 `docs/00-governance/traceability-matrix.md` 17 项按阶段填「是/不适用」+证据（未到填不适用+依据），主表/证据行完整；G1–G4 仅缺 TC/JUnit 的 `TRACE-COVERAGE-JUNIT` 可 exit 1，其余清零；G5 起 TC↔AC↔JUnit 清零。
- 质量优先：门禁或 Critic 报错须修复；不得改门禁/契约/模板、删失败测试或伪造证据。

## 4. 交付与自检

- 交付：改动摘要、命令/退出码、证据与等级（实测/静态核验/未验证）、遗留与下一步；阻断修复复检通过后结束；超限或无法完成如实报告；未执行不得写通过；生成物不得手改。
