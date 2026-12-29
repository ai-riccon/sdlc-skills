---
name: sdlc-to-tasks
description: 把需求/设计拆成原子 TASK：定义 write_scope、§2 需读章节并用 docpack 生成上游切片生成区。拆任务、构建或刷新任务包时触发；不编码。
version: "4.0.0"
---

# 任务包拆解与生成区构建（TASK）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：从 FEAT/TD/API/DB 拆解 TASK；运行 docpack build/refresh/verify；维护与任务包同目录的 task-list.md。
- 不触发：直接写代码（用 sdlc-implement / sdlc-test-driven-development）；手改生成区或改上游验收标准。
- 触发者：任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：FEAT/MOD/PRD 与必要的 TD/API/DB 文档。
- 交付物：TASK 任务包与同目录 TASKLIST 活清单 task-list.md（含执行顺序与并行调度）。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - TASK：`docs/00-governance/templates/task-pack-template.md`（`docs/tasks/`；编号 `TASK-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{2}`；必填：所属特性、所属模块）
  - TASKLIST：`docs/00-governance/templates/task-list-template.md`（`docs/tasks/`；必填：无）
- **必读规范（先实际读取 `docs/standards/<名>-standard.md`；缺失或未读即停）**：requirements-design、technical-design、testing、document-knowledge-management；契约入口 `contracts/`。

**任务包硬约束**：
- H2 与模板一致；禁手改 `SDLC:GENERATED` 生成区；`write_scope` 双声明一致非空；旧 TASK 不改写。
- §2 引用区仅允许 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX 上游（禁止引用 TC/TP/TR/BUG/DELIVERY/RELEASE/ITER 等下游文档；测试口径取自 FEAT 的 FR/AC，不嵌入可变测试结果；TRACE-DIRECTION 清零）；声明上游版本/需读章节/校验值，章节填具体号/最小范围，禁 全文。
- 新 TASK 模板默认 frontmatter `slice_focus: focused`：`docpack build`/`refresh` 按任务范围（所属特性/模块、AC/FR、任务正文页面/接口路径/操作与表名）聚焦裁剪 UIUX/API/DB 无关条目，保留通用规则、任务关联内容与跨模块约束并输出 generatedBytes；生成区超过 200KB 须收窄需读章节/拆分任务，不得为减体积丢弃任务必需上下文；存量 TASK 无 `slice_focus` 保持原全量切片兼容旧基线，重出任务包须设置 `slice_focus: focused`；`docpack verify` 确认切片新鲜；不伪造校验值。
- 一个 TASK 是可独立实现/测试/验证的垂直切片，通常只覆盖一个微服务/部署单元/模块 write_scope；跨微服务拆每服务 TASK，用 blocked_by/集成验证衔接；不塞多特性/端/服务；每 TASK 在 task-list 映射 AC。
- 目录按 docs/README.md 子文件夹策略：TASK/DELIVERY 放 tasks/域[服务]（小型可平铺根）；任务清单与任务包同目录（平铺根用 docs/tasks/task-list.md，域目录用同目录 task-list.md；多任务目录/上千任务用根总览+各目录明细分片）；归档镜像原路径。
- 维护同目录 task-list.md（TASKLIST）：§2 task-order 执行顺序与并行调度（同执行顺序可并行、依赖取自 TASK blocked_by、可并行任务列同号其他任务、调度说明人类可读供开发调度 Agent，任务包链接相对同目录）、§3 进度、§4 有效 AC 行（共享 AC 列全部 TASK）、§5 任务索引 TASK→AC→FR→FEAT→MOD；无遗漏/幽灵编号，TASKLIST-CONSISTENCY 清零；总览根四张明细表为空且用 task-list-index 列分片，明细分片在对应任务目录（明细，同 FEAT AC 同分片）。
- 先核对上游开放问题全部关闭，遇未决停下直接向用户提问澄清并回填结论/状态，不得带未关闭开放问题继续。
- **上游缺口处理**：上游章节/接口项缺口或矛盾须先按 sdlc-change-request 发起 CR 并加载对应上游 skill 修订、过上游门禁与独立 Critic 后重新 docpack build/refresh；不得改上游迁就任务包。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「G1/G2 文档齐备且 `stage-check --phase G2` 通过、TD/API/DB 就绪、上游开放问题全部关闭」、上游 stage-check 通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS；未关闭须停下向用户提问澄清回填，不得带未关闭问题继续或交付）、模板/契约/规范齐备；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；补齐后提示已解锁：G3 TASK/TASKLIST+TP/TC 完成并 `stage-check --phase G3` 通过，解锁 G4/G5 sdlc-implement（默认加载 sdlc-test-driven-development）与 sdlc-test-execution。

1. 人类触发；本 skill 用 `node`/`pwsh` 执行脚本、门禁与修复循环。
2. 禁编造编号、引用、测试结果或证据；不明确处向用户确认并回填开放问题，未关闭不交付。
3. 产出或修改后运行门禁与独立 Critic（记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs docpack build --path <TASK 路径>
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --path <TASK 路径>
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TASK 或 task-list 路径>
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G3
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
