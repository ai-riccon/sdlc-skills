---
name: sdlc-to-tasks
description: 把需求/设计拆成原子 TASK：定义 write_scope、§2 需读章节并用 docpack 生成上游切片生成区。拆任务、构建或刷新任务包时触发；不编码。
version: "4.1.0"
---

# 任务包拆解与生成区构建（TASK）

> pack 4.1.0 / kit 4.1.0 / 模板 v4.0；契约 `contracts/`；门禁 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：从 FEAT/TD/API/DB 拆解 TASK；运行 docpack build/refresh/verify；维护与任务包同目录的 task-list.md。
- 不触发：直接写代码（用 sdlc-implement / sdlc-test-driven-development）；手改生成区或改上游验收标准。
- 任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：FEAT/MOD/PRD 与必要的 TD/API/DB/UIUX 文档（含 FEAT AC 范围）。
- 交付物：TASK 任务包与同目录 TASKLIST 活清单 task-list.md（含执行顺序与并行调度）。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - TASK：`docs/00-governance/templates/task-pack-template.md`（`docs/tasks/`；编号 `TASK-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{2}`；必填：所属特性、所属模块）
  - TASKLIST：`docs/00-governance/templates/task-list-template.md`（`docs/tasks/`；必填：无）
- **必读规范（先实际读取 `docs/standards/<名>-standard.md`）**：按 `docs/standards/AGENTS.md` 任务类型映射只读适用规范与章节（不整篇加载），安全/测试/交付证据等核心强制条款不得跳过，缺失或未读适用章节即停（missing/unread applicable sections -> stop）。候选规范：requirements-design、technical-design、testing、document-knowledge-management；契约入口 `contracts/`。

**任务包硬约束**：
- H2 与模板一致；禁手改 `SDLC:GENERATED` 生成区；`write_scope` 双声明一致非空；旧 TASK 不改写。
- §2 引用区仅允许 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX 上游（禁止引用 TC/TP/TR/BUG/DELIVERY/RELEASE/ITER 等下游文档；测试口径取自 FEAT 的 FR/AC，不嵌入可变测试结果；TRACE-DIRECTION 清零）；声明版本/需读章节/校验值，章节填具体号/最小范围，禁 全文。
- 新 TASK 必须在 frontmatter 填 `covers_ac`（FEAT AC 编号数组，与 task-list 映射一致）；默认 `slice_focus: focused` 时 `docpack build`/`refresh` 按任务范围（`covers_ac` 及任务正文推导 AC/FR/规则/接口/表/页面）生成 §3 compact 语义投影：仅保留实现必需的 AC/FR/规则/契约/约束并去重去噪，头部输出来源清单与 generatedBytes/contextCoverage/contextBytesBySource，软预算 64KB，超限须收窄需读范围或拆分任务且不得删必需上下文；`docpack verify` 后 `TASK-CONTEXT-INCOMPLETE` 与 `TASK-SLICE-SET-MATCH` 清零，不伪造校验值；存量 TASK 无 `slice_focus` 保持原全量切片兼容，旧 focused 任务须 refresh。
- TASK 是可独立实现/测试/验证的垂直切片，通常只覆盖一个微服务/部署单元/模块 write_scope；跨微服务拆每服务 TASK，用 blocked_by/集成验证衔接；不塞多特性/端/服务；每 TASK 在 task-list 映射 AC。
- 目录按 docs/README.md 子文件夹策略：TASK/DELIVERY 放 tasks/域[服务]（小型可平铺根）；任务清单与任务包同目录（平铺根 docs/tasks/task-list.md，域目录同目录 task-list.md；多任务目录/上千任务用根总览+各目录明细分片）；归档镜像原路径。
- 维护同目录 task-list.md（TASKLIST）：§2 task-order 执行顺序与并行调度（同序可并行、依赖取自 blocked_by、可并行列同号其他任务、调度说明供调度 Agent，链接相对同目录）、§3 进度、§4 有效 AC 行（共享 AC 列全部 TASK）、§5 任务索引 TASK→AC→FR→FEAT→MOD；无遗漏/幽灵编号，TASKLIST-CONSISTENCY 清零；总览根四张明细表为空且用 task-list-index 列分片，明细分片在对应任务目录（同 FEAT AC 同分片）。
- 先核对上游开放问题全部关闭，遇未决停下直接向用户提问澄清并回填结论/状态，不得带未关闭开放问题继续。
- 任务计划与并行：TASK §4 须写明编码前创建 `.sdlc/plans/<TASK编号>.json`（task-plan/v1，模板 `docs/00-governance/plans/task-plan-template.json`）并写 `.sdlc/active-task.json`、计划经人类确认；同执行顺序并行任务的 write_scope/doc_scope 须互不重叠（后续 TASKLIST-CONSISTENCY 校验）；`.sdlc/active-task.json` 与 G5 git diff 证据为单工作区单例：同工作区多个可并行 TASK 必须串行（每个验收提交后再下一个）或各用独立 git worktree/会话与独立 active-task/plan/JUnit，禁止同工作区并发修改共享 task-list；task-order 可并行仅指依赖/写域允许，不要求同目录并发。
- **上游缺口处理**：上游章节/接口项缺口或矛盾须先按 sdlc-change-request 发起 CR 并加载对应上游 skill 修订、过上游门禁与独立 Critic 后重新 docpack build/refresh；不得改上游迁就任务包。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「G1/G2 文档齐备且 `stage-check --phase G2` 通过、TD/API/DB 就绪、上游开放问题全部关闭」、上游 stage-check 通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS）、模板/契约/规范齐备；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；补齐后解锁：G3 TASK/TASKLIST+TP/TC 完成并 `stage-check --phase G3` 通过，解锁 G4/G5 sdlc-implement（默认加载 sdlc-test-driven-development）与 sdlc-test-execution。

人类触发后由本 skill 用 `node`/`pwsh` 自动执行脚本、门禁与修复循环；禁编造编号、引用、测试结果或证据，不明确处向用户确认回填开放问题；产出/修改后运行门禁与独立 Critic（记录真实退出码）：

```pwsh
$GATE = "docs/00-governance/scripts/sdlc-gate.cjs"
node $GATE docpack build --path <TASK 路径>
node $GATE docpack verify --path <TASK 路径>
node $GATE lint --path <TASK 或 task-list 路径>
node $GATE stage-check --phase G3
```

- 命令块为 PowerShell 7；bash 下把首行 `$GATE` 改为 `GATE`。
- Critic：`review pack --file <交付物> --json`（批量 `--files` 出 `critic-report-bundle/v1`）取材料；`--author-session <作者会话>` pack 仅标注、submit 强制；交只读新子会话按 `contracts/review/review.json` 出 `critic-report/v1` 或 bundle（含 `critic_session`/`standards_checked`，DELIVERY 加 `verification_runs`），prompt 用完整仓库相对路径、报告写 `.sdlc/review-packs/`；`review submit` 记入 `.sdlc/reviews/<hash16>.json`；每轮新建子会话，不得复用上一轮会话上下文。
- 预算（每周期）：1 轮全量 + ≤1 次复检（`review pack --recheck`）；修复引入新阻断可级联 1 次（总≤3）；无效提交不计，通过/新版本/CR 重置；超限停上报、禁写通过；`stage-check` 核对本阶段交付物 `.sdlc/reviews` 通过记录（缺/过期/阻断即阻断；TASKLIST 活文档除外）。
- 文档简洁：只写本层决策/契约/可验证内容，不复述上游/重复表。
- trace：维护 `docs/00-governance/traceability-matrix.md` 17 项按阶段填「是/不适用」+证据（未到阶段填不适用+依据），主表/证据行完整；G1–G4 仅缺 TC/JUnit 的 `TRACE-COVERAGE-JUNIT` 可 exit 1，其余清零；G5 起 TC↔AC↔JUnit 清零。
- 质量优先：门禁或 Critic 报错须修复；不得改门禁/契约/模板、删失败测试或伪造证据。

## 4. 交付与自检

- 交付：改动摘要、命令与退出码、证据与等级（实测/静态核验/未验证）、遗留与下一步；阻断修复复检通过后结束，超限或无法完成如实报告；未执行不得写为通过；生成物不得手改。
