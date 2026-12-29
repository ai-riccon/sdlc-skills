# 试点项目验证协议（D:\Development\sdlc-pilot）

## 1. 试点目标与业务域

- 项目：`bookmark-pilot`（个人书签管理，单服务，Node.js ESM + 内置 `node:http`/`node:sqlite`，无第三方依赖，便于真实执行 TDD、JUnit、启动与冒烟）。
- 业务范围：用户创建书签（URL、标题、标签）、按标签筛选、逻辑删除书签、简单静态 Web 页面（加载/空/异常状态）。
- 独立 git 仓库，主分支 `main`；每个被验收的阶段/任务提交一次，作为 `BASELINE-IMMUTABLE` 与回滚锚点。
- kit 安装来源：`D:\Development\sdlc-skills\sdlc-install\scripts\install-kit.ps1`（本轮优化后的版本）。

## 2. 角色与调度规则

- **Leader（我）**：完全模拟人类负责人：提出业务需求、回答 grilling 问题、决定方案取舍、给试点项目创建**新的子会话**执行技能任务、在每阶段独立运行门禁并验收。不代写业务文档/代码（除非修复 sdlc-skills 缺陷）。
- **作者会话**：每个技能/阶段新建 subagent 会话，提示其加载并执行对应 `sdlc-*/SKILL.md`，只做该任务；作者负责调用门禁、产出文档/代码、等待 Critic 报告后修复并 `review submit`。
- **Critic 会话**：全新只读 subagent 会话，不得与作者共享上下文；读取 `review pack` 材料，按 `contracts/review/review.json` 输出 `critic-report.json`（可批量 stage 文档）；检查正确性并给证据。
- **验收与回滚**：Leader 在每任务后用独立 shell 核对：
  - 产出文件与模板/规范一致；
  - `lint`、`docpack verify`、`trace`、`stage-check --phase Gx [--task]`、`review` 记录真实退出码；
  - 抽查内容/代码/测试真实性（不只看退出码）；
  - 不通过：`git -C D:\Development\sdlc-pilot reset --hard <上一验收commit>` + 清理未跟踪状态（记录到日志），判断是 `sdlc-skills` 缺陷还是会话执行偏差：
    - sdlc-skills 缺陷 → 派 subagent 修复 sdlc-skills、lead 验收通过后重新安装/升级 kit，用**新会话**重跑该任务；
    - 会话偏差 → 用新会话重跑同任务。
- **评审单元**：阶段交付物优先使用新 `review pack --files` 批量审查（Critic 一次看整套文档提升跨文档一致性），复检按单文档 `--recheck`；G5 DELIVERY 必须走 evidence/plan 绑定。
- **提交纪律**：作者会话在 G5 审查通过并由 Leader 验收前不得 git commit（否则同分支 `HEAD` 基线可能使 evidence 看不到改动）；每个阶段/任务仅在 Leader 验收通过后由 Leader 提交到 `main` 作为回滚锚点。

## 3. 阶段与技能会话清单

| 阶段 | 会话/技能 | 预期产出 | 验收要点 |
|---|---|---|---|
| G0 | `sdlc-install` | kit（含 `.opencode/plugins/sdlc-guard.js`、`.opencode/opencode.json`、`CLAUDE.md`、`REVIEW.md`、计划/seed 模板）、`.sdlc/constitution.yaml`、git 初始提交 | `stage-check --phase G0` exit 0；kit check 一致；OpenCode 插件可加载 |
| G1 | `sdlc-grilling` → `sdlc-to-requirements` | PRD-100、MOD-BOOKMARK、FEAT-BOOKMARK-01（AC ≤ 15）；grilling 落盘 `.sdlc/grilling/` | 开放问题关闭；lint 0 error；G1 batch Critic pass；`stage-check G1` exit 0 |
| G2 | `sdlc-to-tech-design` / `sdlc-to-api` / `sdlc-to-database` / `sdlc-to-uiux` | TD-BOOKMARK-001、ADR-0001、API-BOOKMARK-001 + openapi、DB-BOOKMARK-001、UIUX-BOOKMARK-001 | API↔OpenAPI↔TD 接口项一致；DB 逻辑删除规范；UIUX 10 状态；G2 Critic；`stage-check G2` exit 0 |
| G3 | `sdlc-to-testing` / `sdlc-to-tasks` | TP-BOOKMARK-001、TC（多 TC 绑定 AC）、TASK-BOOKMARK-01-01（后端）、TASK-BOOKMARK-01-02（前端，可并行且写域不重叠）、同目录 `docs/tasks/task-list.md`（task-order、task-progress、task-checklist、task-index） | `docpack build/verify`；TASKLIST lint/一致性；G3 Critic；`stage-check G3` exit 0 |
| G4 | 就绪检查（`sdlc-implement` 前置） | 任务计划 `.sdlc/plans/*.json`、`stage-check G4 --task` | G4 exit 0；写域/计划校验 |
| G5-01 | `sdlc-implement`（加载 `sdlc-test-driven-development`） | TDD 红/绿证据、后端代码、测试、JUnit、DELIVERY-01-01、计划/active-task、TASKLIST 更新 | `stage-check G5 --task TASK-BOOKMARK-01-01` exit 0；代码/测试/证据真实；Critic pass |
| G5-02 | `sdlc-implement`（新会话，前端任务） | 前端静态页面/JS、测试、JUnit、DELIVERY-01-02、TASKLIST 更新 | 同上 `--task TASK-BOOKMARK-01-02` |
| G6 | `sdlc-test-execution` | TR-BOOKMARK-v1.0.0（全量 JUnit、回归记录；如发现真实缺陷登记 BUG 并修复） | `trace --junit`；G6 Critic；`stage-check G6` exit 0 |
| G7 | `sdlc-to-release` / `sdlc-to-operations` | ITER、RELEASE（含回滚演练证据）、RUNBOOK；真实执行测试/启动/回滚演练脚本 | G7 Critic；`stage-check G7` exit 0；回滚演练记录可核对 |
| G8 | `sdlc-governance` + `sdlc-change-request`（实际变更） | REVIEW-20261229-001、维护闭环/CR（按试点中发现的真实口径缺口发起并实施）、追溯矩阵收口 | `trace`；G8 Critic；`stage-check G8` exit 0 |
| 健康检查 | guard/report/evals | 用试点验证 `.opencode` guard 实际阻断测试（如尝试越界/敏感读取被拦截）、`report` 输出、`evals --self-test` | 结果记录在日志 |

## 4. 失败与缺陷记录

- 试点日志：`docs/plans/2026-12-29-pilot-log.md`（由 lead 维护），逐会话记录：会话 goal、初始/最终状态、独立验收命令与退出码、失败现象、回滚点、根因归类（sdlc-skills 缺陷/执行偏差）、修复 commit、重跑结果。
- 发现 sdlc-skills 缺陷后先在该日志登记，再派 subagent 修复；修复须跑对应测试并由 lead 验收，不累积到最后。
