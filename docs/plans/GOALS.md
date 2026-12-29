# Goals — AI-native SDLC 优化

状态图例：Pending / In Progress / Blocked / Accepted。

| Goal | 目标 | 负责人/会话 | 验收标准 | 状态 |
|---|---|---|---|---|
| G1 | G5 证据绑定（代码 diff/计划/JUnit/哈希）、write_scope/protected-path/plan 校验、批量 Critic、新规则登记 | subagent gate-evidence | 正负例测试通过；G5 夹具真实生成 evidence；`review --files` 写入每文档记录；build/tests 绿 | Accepted |
| G2 | OpenCode guard 插件（`.opencode/plugins/sdlc-guard.js`）+ `.opencode/opencode.json` 权限 seed + 适配文档 + kit seed（intent/scan-triage/CI） | subagent guard-opencode | 模拟 OpenCode V2 hook 正负例通过；kit init 带入 seed；adapters 文档完整；不引入审批/角色 | Accepted |
| G3 | 规范按需章节加载、kit AGENTS 精简、CLAUDE.md/REVIEW.md 模板、skill/template 文案同步 | subagent context-codegen | 16 SKILL <8192B；codegen --check 零漂移；source-health 适配；AGENTS 显著缩短 | Accepted |
| G4 | Evals harness + 任务语料 + self-test + 外部 Agent 运行协议 | subagent evals | `node evals/run-evals.mjs --self-test` 通过；verify-all 纳入；文档同步 | Accepted |
| G5 | Gate CLI 集成（report 命令）、TASKLIST 并行写域重叠校验、测试同步 | subagent gate-integration | 8 组命令帮助/测试/文档一致；重叠负例拦截；report JSON 可核对 | Accepted |
| G6 | 全仓文档/契约/模板/kit 同步与整体回归 | subagent docs-integration + lead | generate --check、sync-kit-contracts、verify-all --full、test-pack.ps1 全绿 | Accepted |
| G7 | 试点项目全流程真实执行、逐阶段验收、缺陷回滚修复、新会话重跑 | lead + pilot session subagents | 试点 G0–G8 全绿；每阶段 Critic/门禁证据真实；修复迭代记录完整 | Accepted |
| G-C | 任务上下文编译器（根因解决 TASK 体积过大）：任务范围语义投影、去重去噪、紧凑 manifest、覆盖校验 `TASK-CONTEXT-INCOMPLETE`、软预算 64KB、模板/技能/文档同步、试点 TASK 重新生成与质量复验 | subagent context-compiler + codegen + lead | 试点 TASK 生成区较当前 128–135KB 显著下降（目标单任务总文件 ≤~60KB），任务 AC/FR/规则/API/DB/UIUX/TD 关键上下文完整；新增覆盖规则与兼容测试通过；全量回归通过；试点 Critic 复核上下文充分且后续 G5 实现交付成功 | Accepted（生成区 56.1/63.4KB <64KB 达成；总文件 73.9/83.1KB，受 TASK 正文 17–18KB 影响未达 ≤~60KB，作为已知边界如实登记） |
| G8 | 最终交付：本地安装一致、试点证据汇总、诚实交付说明 | lead | install -Check、试点证据、无未修复缺陷、工作区提交/状态清晰 | Accepted |

## 验收记录

| 日期 | Goal | 结果 | 证据 |
|---|---|---|---|
| 2026-12-29 | G3 | 通过 | `generate.mjs --check` 零漂移；source-health 8/8；verify-kit 通过；SKILL 最大 7924B；AGENTS 托管块 6078B；新增 CLAUDE.md 2551B / REVIEW.md 3140B；模板仅补章节指引未改 H2/表 |
| 2026-12-29 | G4 | 通过 | `node evals/run-evals.mjs --self-test` 23/23；`evals-harness.test.mjs` 3/3；8 个语料任务 + seeded-kit；verify-all --full 已纳入 `evals-self-test`；未写仓库评测报告 |
| 2026-12-29 | G1 | 通过 | evidence-plan 13/13、stage-e2e 7/7、docpack-trace-review 19/19；0to1-demo 26/26；rule registry 45/45；codegen 零漂移；新增规则 `G5-EVIDENCE-STALE`/`TASK-SCOPE-DIFF`/`TASK-PLAN-MISSING`/`TASK-PLAN-MISMATCH`；DELIVERY 记录 evidence/provenance；`review --files` 可用 |
| 2026-12-29 | G2 | 通过 | opencode-guard 12/12；install-kit init 带入 `.opencode` 插件/权限、`.sdlc/guard-policy.json`、plans/seed/CI 模板；OpenCode v2.6.7 `plugin list` 可列出 `sdlc.guard local`；adapters/opencode 文档完整；未引入审批/角色；同步 contracts 后 verify-kit 通过 |
| 2026-12-29 | G5 | 通过 | 全量 tools/gate 测试 130/130；`report` 只读聚合命令可用（8 组命令）；TASKLIST 并行写域重叠正负例通过；`generate --check`、rule registry 45/45、0to1-demo 26/26 通过；发现 bundle_hash 未入单文档记录已转 G1 follow-up（已补修并验证 17/17） |
| 2026-12-29 | G6 | 通过 | G6 docs subagent 同步 11 份人类文档/kit seed；lead 全量 `verify-all --full` **12/12 通过（130/130 tests，0to1-demo 26/26，evals self-test 23/23）**；`test-pack.ps1` 12/12 通过；`git diff --check` 通过 |
| 2026-12-29 | G-C | 通过（带边界） | 任务上下文编译器落地 `586fe0e` + `45d09f8`；pilot TASK 生成区 131,101/138,705B → **57,475/64,895B（-56.2%/-53.2%，均 <64KB，无 sizeWarning，coverage complete=true，契约锚点 309/447）**；G3 Critic 复核 0 findings；G5 两任务实现/测试/证据真实通过；总文件 75,682/85,051B（约 73.9/83.1KB）未达 ≤~60KB（差额为 TASK 正文 17–18KB，已登记边界） |
| 2026-12-29 | G7 | 通过 | 试点 D:\Development\sdlc-pilot 完成 G0–G8：G1-G8 全部 stage-check exit 0（G5 两任务分别 0；G8 最终 0）；`lint --repo-root .` 0、`trace --junit junit-full.xml` 0、`docpack verify` 两 TASK 0、`node --test` 76/76；G6 真实浏览器走查 12 项+12 截图、G7 真实备份/回滚演练 exit 0（sha256 `b942d43a…9b83`，restore 恢复哈希一致）、G8 annotated tag `v1.0.0`@`46fd021` 与上线冒烟 exit 0；最终提交 `6832db3`；试点/工具缺陷全部修复并写入 pilot-log（含 G5 证据跨提交稳定 `e975355`、G6 TC 回填基线例外 `500cd46` 等） |
| 2026-12-29 | G8 | 通过 | `install.ps1 -Force` 后 `install.ps1 -Check` 16 技能一致；`verify-all --full` 12/12（146/146 tests，0to1-demo 26/26，evals self-test 23/23）；`test-pack.ps1` 12/12；check-docs 0 阻断；git diff --check 0；最终交付说明见 pilot-log 与响应（未 push，由用户决定） |
