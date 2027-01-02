# sdlc-skills 文档地图

本页只做索引与事实源登记，不重复正文。
命令与退出码（当前 9 组命令）以 [cli-reference.md](user-guide/cli-reference.md) 为准；架构与扩展以 [architecture.md](architecture.md) 为准。

## 阅读入口

| 目标 | 入口 |
|---|---|
| 第一次安装并跑通 0→1 | [README.md](../README.md) · [quickstart.md](user-guide/quickstart.md) |
| 查命令、参数、退出码、rule_id（53 条规则） | [cli-reference.md](user-guide/cli-reference.md) |
| 查 review pack/submit 的报告 Schema、预算、证据可信度 | [review-reference.md](user-guide/review-reference.md) |
| 判断是否适合本项目、推广前置条件与风险 | [adoption-boundaries.md](user-guide/adoption-boundaries.md) |
| 查真实试点证据与结论边界 | [pilot-evidence-archive.md](user-guide/pilot-evidence-archive.md) |
| 从 v3 升级到 v4 / 从 v4.0 升级到 v4.1 | [v3-to-v4.md](migration/v3-to-v4.md) · [v4.0-to-v4.1.md](migration/v4.0-to-v4.1.md) |
| 理解目标架构与扩展方式 | [architecture.md](architecture.md) |
| 维护、构建、测试与零漂移检查 | [maintainers.md](maintainers.md) · [CONTRIBUTING.md](../CONTRIBUTING.md) |
| 接入 OpenCode guard 与其他 Agent 宿主 | [adapters/README.md](../adapters/README.md) · [adapters/opencode/README.md](../adapters/opencode/README.md) |
| 跑通单人 + 多 Agent 0→1 示例 | [examples/0to1-demo/README.md](../examples/0to1-demo/README.md) |
| 运行 Agent 行为评测 harness（evals） | [evals/README.md](../evals/README.md) |
| 版本历史 | [CHANGELOG.md](../CHANGELOG.md) |

## 文档地图

| 文档 | 类型 | 唯一事实源 |
|---|---|---|
| `docs/README.md` | 文档地图与索引 | 本文件 |
| `docs/user-guide/quickstart.md` | 操作指南 | `docs/user-guide/cli-reference.md` |
| `docs/user-guide/cli-reference.md` | 命令参考 | `tools/gate/src/cli.ts` |
| `docs/user-guide/review-reference.md` | review pack/submit 展开参考（Schema、记录、预算、证据可信度） | `tools/gate/src/review.ts`、`tools/gate/src/review-policy.ts` 与 `contracts/review/review.json` |
| `docs/user-guide/adoption-boundaries.md` | 适用边界、推广前置条件与主要风险 | 本文件与 [pilot-evidence-archive.md](user-guide/pilot-evidence-archive.md) |
| `docs/user-guide/pilot-evidence-archive.md` | 真实试点证据归档与结论边界 | `docs/plans/2026-12-29-pilot-log.md` 等原始记录 |
| `docs/plans/` | 过程记录（2026-12-29 真实试点原始记录：brief / protocol / log / GOALS；非活动文档，不参与 `check-docs`，不随版本更新） | 各文件自身（历史快照） |
| `docs/migration/v3-to-v4.md` | v3 → v4 不兼容升级说明 | [CHANGELOG.md](../CHANGELOG.md) |
| `docs/migration/v4.0-to-v4.1.md` | v4.0 → v4.1 升级说明与影响范围 | [CHANGELOG.md](../CHANGELOG.md) |
| `docs/architecture.md` | 架构与扩展指南 | `contracts/` 与 `tools/` |
| `docs/maintainers.md` | 维护与测试指南 | `scripts/` 与 `tools/` |
| `adapters/README.md` | Agent 工具接入与 Critic 接入说明 | `tools/gate/src/cli.ts` 与 `manifest.yaml` |
| `adapters/opencode/README.md` | OpenCode guard hooks 与权限 seed 接入（首选 hooks 接入） | `sdlc-install/assets/kit/.opencode/plugins/sdlc-guard.js` 与 `sdlc-install/assets/kit/.opencode/opencode.json` |
| `examples/0to1-demo/README.md` | 端到端 0→1 示例说明 | `examples/0to1-demo/run-demo.mjs` |
| `evals/README.md` | Agent 行为评测 harness 说明（自检与外部 Agent 运行协议） | `evals/run-evals.mjs`、`evals/corpus/` 与 `scripts/verify-all.mjs` |

## 事实源约定

- 契约与模板单一事实源是 `contracts/`；生成物（22 份模板：原 21 类交付物不删减 + 新增 TASKLIST 活清单、17 份 `SKILL.md`、版本元数据）由 `tools/codegen/` 生成，禁止手改；17 个技能按 `docs/standards/AGENTS.md` 映射只读适用规范与章节（缺失或未读适用章节即停）。不知道问题该走哪个流程时先触发 `sdlc-triage`（只读研判、确认后调度、监控验收）。
- 门禁唯一实现是 `tools/gate/src/`（含 `evidence.ts`、`report.ts`、`review.ts` 批量 bundle、`archive.ts` 受控归档与阶段规则），构建为单文件 `docs/00-governance/scripts/sdlc-gate.cjs` 并同步进 kit；规则注册表 `contracts/rules.json` 当前 53 条，CLI 为 9 组命令（`version`/`lint`/`docpack`/`trace`/`stage-check`/`review`/`change impact`/`archive`/`report`）。
- 项目 kit 的唯一事实源是 `sdlc-install/assets/kit/`，策略清单是 `sdlc-install/assets/kit-policy.json`；kit 附带 seed：OpenCode guard 插件与权限规则（`sdlc-install/assets/kit/.opencode/plugins/sdlc-guard.js`、`sdlc-install/assets/kit/.opencode/opencode.json`）、`.sdlc/guard-policy.json`、计划与维护 seed（`docs/00-governance/plans/`、`docs/00-governance/seed/`）、CI seed（`sdlc-install/assets/kit/.github/workflows/sdlc-gate.yml`）与 `CLAUDE.md`/`REVIEW.md`。seed 首次安装后归项目所有，升级不覆盖已有内容、补齐缺失文件；`AGENTS.md` 为 managed 块，`traceability-matrix.md` 为 living。
- 证据与计划事实源：`delivery-evidence/v1`、`task-plan/v1` 分别由 `tools/gate/src/evidence.ts` 收集/校验；G5 `stage-check --task` 绑定代码 diff、JUnit 与计划哈希，规则 `G5-EVIDENCE-STALE`/`TASK-SCOPE-DIFF`/`TASK-PLAN-MISSING`/`TASK-PLAN-MISMATCH`。审查契约（单文档 `critic-report/v1`、批量 `critic-report-bundle/v1`、预算）见 `contracts/review/review.json`。
- 任务上下文事实源：新 TASK frontmatter `covers_ac`（FEAT AC 数组/逗号/区间，与 task-list 映射一致）；`slice_focus: focused` 时 docpack 按任务范围（`covers_ac` 优先，回退 task-list/正文/所属 FEAT，无法确定维度保守回退全部）对 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX 做语义投影生成 §3 compact 上下文（仅实现必需内容、去重去噪、紧凑区块标记 + 头部来源清单），生成区/JSON 输出 `contextCoverage`/`contextBytesBySource`；软预算 64KB（`sizeWarning` 提示收窄或拆分，不得删必需上下文）；规则 `TASK-CONTEXT-INCOMPLETE`（P0/error/exit 1）校验任务范围 AC/FR/规则/端点/表/页面覆盖与 `covers_ac` 合法性；无 `slice_focus` 存量 TASK 保持全量切片兼容，旧 focused 任务须 `docpack refresh` 重建。
- 行为评测事实源是 `evals/run-evals.mjs` 与 `evals/corpus/`（8 个语料任务 + seeded-kit）；`node evals/run-evals.mjs --self-test` 已纳入 `scripts/verify-all.mjs --full` 的 `evals-self-test` 步骤；报告不默认写入仓库（仅 `--out <path>`）。
- 拆分与定稿变更口径：大型/多微服务项目按业务域拆多个 PRD/MOD/FEAT/TD/API/DB/UIUX/TASK（编号全库唯一，由追溯矩阵与任务清单（与任务包同目录）统一覆盖）；受管文档子文件夹划分策略见 kit [docs/README.md](../sdlc-install/assets/kit/docs/README.md)「受管文档子文件夹划分策略」与「大规模项目分片与归档策略」（需求/设计/任务/测试按域/服务/模块子目录；任务清单与任务包同目录，多任务目录根 `清单模式: 总览` + §3 `task-list-index` + 各目录明细分片，追溯矩阵根入口固定；矩阵主表可拆 `traceability/` 分片 + 根 `traceability-index`；`project/`/`operations/`/CR/REVIEW 可按年份/迭代/发布分组，RUNBOOK 根单例、BUG 可周期拆分、`error-codes.yaml` 不拆分，归档镜像原相对路径，单域小型兼容现有布局）；已定稿文档的清单为基线快照，新增模式无需回写旧 PRD/MOD，冲突变更按替代版本新文件名+归档原文档到 `docs/.archive/YYYYMMDD/原相对路径`+`change-map` 变更标注表处理；定稿基线不得原地改写（`BASELINE-IMMUTABLE` 按 Git 基线阻断）；变更自上而下且 CR 为轻量历史快照：下游发现上游矛盾/缺口先 CR 修订上游并关闭上游门禁再同步下游/同级，CR §2 `change-impact` 必须评估全部关联文档（先 `change impact --file <CR>` 自动计算变更文档、全部被引用关联文档与缺失行，再逐项登记关系/处置/依据；`CR-IMPACT-SYNC` 校验覆盖与 Git 基线实际 diff 自洽，不追溯旧 CR 的后续替代版本）；已提交但缺 Critic 的存量文档只读补审留证，revise 须走 CR 替代版本；TASK §2 仅引用上游需求/设计文档（禁止 TC/TP/TR/BUG/DELIVERY/RELEASE/ITER 等下游文档，测试口径取自 FEAT FR/AC），其他文档仅校验显式上游声明字段与指定关系表、普通目录/对照/证据表格引用不误判，`TRACE-DIRECTION` 清零。
- 命令参数与退出码只写在 `cli-reference.md`（review 展开细节在 `review-reference.md`）；其它文档只写最短示例并链接本页。

## 术语

| 术语 | 说明 |
|---|---|
| kit | 安装到业务项目的交付基座：模板、规范、契约副本、门禁脚本与追溯矩阵 |
| 门禁（`sdlc-gate`） | 确定性 CLI：检查文档与交付结果正确性 |
| 自动独立 Critic | 技能自动派生的只读、全新上下文审查子会话，只审查正确性 |
| 受管文档 | 按 `contracts/docs/types.json` 纳管的 22 类文档（原 21 类交付物 + TASKLIST 活清单）；已定稿文档被替代时原样归档到 `docs/.archive/YYYYMMDD/原相对路径`，新替代版本用 `change-map` 变更标注表 |
| G0–G8 | 阶段编号：初始化、需求、设计、任务、实现、测试、发布、运维、复盘 |
| docpack | 任务包上游上下文生成与校验机制：focused 为任务范围驱动的 compact 语义投影（按 `covers_ac` 等裁剪/去重/去噪，64KB 软预算，`TASK-CONTEXT-INCOMPLETE` 校验覆盖），无 `slice_focus` 存量保持全量切片 |
| compact 任务上下文 | `slice_focus: focused` 按任务范围语义投影生成的 §3 紧凑上下文（头部来源清单、去重去噪、只保留实现必需 AC/FR/规则/契约/约束；`contextCoverage`/`contextBytesBySource` 输出覆盖与来源体积） |
| covers_ac | TASK frontmatter 声明的覆盖验收标准编号数组（支持逗号/区间；用于 focused 投影范围与 `TASK-CONTEXT-INCOMPLETE` 覆盖校验，须与 task-list 映射一致） |
| JUnit 证据 | 归档到 `.sdlc/evidence/*.xml` 的真实测试结果 |
| task-plan（`task-plan/v1`） | 编码前经人类确认的 `.sdlc/plans/<TASK>.json` 文件级实现计划（files/steps/risks/verification，可含 `new_test_files`） |
| delivery evidence（`delivery-evidence/v1`） | G5 DELIVERY 审查绑定的交付证据（git/declared 模式、代码/JUnit/计划哈希与 `evidence_hash`、`provenance`） |
| OpenCode guard | kit seed `.opencode/plugins/sdlc-guard.js` + `.opencode/opencode.json` 权限规则 + `.sdlc/guard-policy.json`：执行期阻断受保护路径/敏感文件/越界写/bugfix 既有测试/危险 shell |
| Critic bundle | `review pack\|submit --files` 批量审查：`critic-report-bundle/v1`、`bundle_hash`、`targets[]`，逐文档写入 `.sdlc/reviews/<hash16>.json` |
| evals | `evals/` 行为评测 harness：`--self-test` 无模型自检、`--agent-cmd` 外部 Agent 语料回归、阈值门禁与报告 |
| report | 只读结果观测命令：聚合审查/通过率/轮次/finding 分布、TASK 生成区体积、DELIVERY 证据与计划覆盖、文档计数与可选 evals 摘要 |
