# 快速开始（v4.1.0）

> 读完能做什么：装好技能包与项目 kit，触发 `sdlc-*` 技能从 0 走到交付，并理解门禁与自动独立 Critic 的用法。

## 1. 环境与安装

前提：Node.js ≥ 20、PowerShell 7+（`pwsh`）、Git。安装前不需要任何角色、团队或密钥配置。

```powershell
# 1) 安装 16 个技能到 ~/.agents/skills（-Target 可改目录；-Check 只读校验；-Force 备份覆盖）
pwsh -NoProfile -File install.ps1 -Force
pwsh -NoProfile -File install.ps1 -Check

# 2) 初始化项目 kit（创建模板/规范/契约副本/门禁、kit-manifest.json 与 .sdlc/constitution.yaml）
pwsh -NoProfile -File sdlc-install/scripts/install-kit.ps1 -Action init -ProjectRoot <项目目录>

# 3) 可在项目目录核对版本与 G0 基座
Push-Location <项目目录>
node docs/00-governance/scripts/sdlc-gate.cjs version --json
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G0
Pop-Location
```

- `install-kit.ps1` 支持 `-Action init|check|upgrade`、`-BackupConflicts` 与 `-Json`。
- init 同时带入 seed：OpenCode guard 插件与权限规则（`.opencode/plugins/sdlc-guard.js`、`.opencode/opencode.json`）、`.sdlc/guard-policy.json`、审查策略 seed（`.sdlc/review-policy.json`）、计划/维护 seed（`docs/00-governance/plans/`、`docs/00-governance/seed/`）、`CLAUDE.md`、`REVIEW.md` 与 CI seed（kit 内 `sdlc-install/assets/kit/.github/workflows/sdlc-gate.yml`、GitLab 示例 `adapters/ci/gitlab-sdlc-gate.example.yml`）；seed 首次安装后归项目所有，升级保留本地并补齐缺失文件，已有 `.opencode/opencode.json` 不覆盖（需人工合并权限规则）。
- 详细语义与退出码见 [cli-reference.md](cli-reference.md) §10。
- 不需要创建人员名单、角色、公钥、审计锚点或引擎配置文件；`.sdlc/constitution.yaml` 是唯一项目级基线。
- 不同 Agent 工具的接入见 [adapters/README.md](../../adapters/README.md)；执行期 guard 以 OpenCode 为首选接入，接入与实测步骤见 [adapters/opencode/README.md](../../adapters/opencode/README.md)；接入层只影响技能发现与护栏，不改变工作流。

## 2. 人类怎么用：只触发 skill

人类负责触发技能、提供业务信息与决策；脚本、门禁、测试与修复循环由技能 / Agent 自动执行。无需手工运行修改命令或配置授权。

| 阶段 | 触发技能 | 典型输入 | 主要产出 |
|---|---|---|---|
| G0 初始化 | `sdlc-install` | 项目根、升级诉求 | kit、`.sdlc/constitution.yaml` |
| 需求澄清（可选） | `sdlc-grilling` | 模糊想法、边界问题 | 澄清结论与问题清单 |
| G1 需求 | `sdlc-to-requirements` | 业务目标与场景 | PRD、MOD、FEAT |
| G2 设计 | `sdlc-to-tech-design` / `sdlc-to-api` / `sdlc-to-database` / `sdlc-to-uiux` | 上游需求 | TD、ADR、API+OpenAPI、DB、UIUX |
| G3 任务与测试设计 | `sdlc-to-tasks` / `sdlc-to-testing` | 上游设计 | TASK、TASKLIST（与任务包同目录的 task-list.md 活清单，含执行顺序与并行调度）、TP、TC |
| G4–G5 实现 | `sdlc-implement`（内联 TDD，或 `sdlc-test-driven-development`） | TASK（`covers_ac` 与 §3 compact 上下文）、AC、契约 | 经确认的任务计划 `.sdlc/plans/<TASK>.json`、代码、测试、DELIVERY、JUnit、证据哈希、任务清单开发状态更新 |
| G6 测试执行 | `sdlc-test-execution` | 可测构建、TP/TC | TR、BUG、回归记录、任务清单测试状态更新 |
| G7 发布与运维 | `sdlc-to-release` / `sdlc-to-operations` | TR、部署架构 | RELEASE（含可执行回滚与演练证据）、ITER、RUNBOOK、INCIDENT、SECURITY、triage 承接口径 |
| G8 复盘与改进 | `sdlc-governance` | 上线结果与证据 | 追溯核对、复盘与改进项、只读 `report` 观测 |
| 全程变更 | `sdlc-change-request` | 上游矛盾或变更诉求 | CR 与修订跟踪；小修复走快车道（仍保留 TDD、Critic、门禁与基线保护） |

说明：没有 TASK 任务包不得开始编码；纯后端/批处理不建 UIUX，不改表不建 DB，无接口变更不建 API，无架构取舍不写 ADR。

## 3. 产出 22 类文档

- 模板位于 `docs/00-governance/templates/`（22 份：原 21 类交付物不删减 + 新增 TASKLIST 活清单，由 Codegen 生成，禁止手改）；索引见 `templates/README.md`。
- 落位目录与文件名规则见项目内 `docs/README.md` 的「22 类交付物入口（原 21 类不删减 + 新增 TASKLIST 活清单）」与「受管文档子文件夹划分策略」：需求/设计/任务/测试按业务域/服务/模块子目录分组（单域小型项目兼容 PRD 根、tasks 根等现有布局）；任务清单 `task-list.md` 与任务包同目录（平铺根为 `docs/tasks/task-list.md`；多任务目录根总览+各目录明细分片）、追溯矩阵固定根单例；`project/`、`operations/` 项目级平铺；归档镜像原相对路径；文件名与编号规则不变。
- TASK 任务包声明上游引用后，由 `sdlc-to-tasks` 填 frontmatter `covers_ac`（FEAT AC 编号数组，与 task-list 映射一致）并自动执行 `docpack build` 生成 §3 compact 上下文：`slice_focus: focused` 按任务范围对 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX 做语义投影，仅保留实现必需的 AC/FR/规则/契约/约束并去重去噪（头部来源清单与紧凑标记，输出 generatedBytes/contextCoverage/contextBytesBySource）；软预算 64KB，超限须收窄需读范围或拆分任务且不得删必需上下文；`TASK-CONTEXT-INCOMPLETE` 与 `TASK-SLICE-SET-MATCH` 清零后 `docpack verify` 确认切片新鲜；存量 TASK 无 `slice_focus` 保持全量切片兼容，旧 focused 任务须 `docpack refresh` 重建；禁止手改生成区。`sdlc-to-tasks` 同时在任务包同目录初始化 `task-list.md`：第 2 节 `task-order` 给出执行顺序、依赖、可并行任务与人类可读调度说明供调度 Agent，第 3 节进度总览，第 4 节全部有效 AC 开发/测试状态，第 5 节自下而上任务索引。同执行顺序的并行任务 `write_scope` 与 `doc_scope` 必须互不重叠（write/write、doc/doc、交叉均由 `TASKLIST-CONSISTENCY` 拒绝）；并行调度可用隔离 worktree/目录约定（见 `adapters/README.md`），不得让并行 Agent 写同一文件。
- Plan-first 与执行期护栏：实现前从 `docs/00-governance/plans/task-plan-template.json` 复制为 `.sdlc/plans/<TASK>.json`（`task-plan/v1`：files/steps/risks/verification，`bugfix` 可列 `new_test_files`）并经人类确认；`sdlc-implement` 开始任务写 `.sdlc/active-task.json`，完成/失败后清理。OpenCode seed 插件 `.opencode/plugins/sdlc-guard.js`（V2 hooks 主路径 + V1 `server()` 兜底）配合 `.opencode/opencode.json` 权限规则与 `.sdlc/guard-policy.json` 阻断受保护路径、敏感文件读取、TASK §3 生成区篡改、越界写、bugfix 既有测试修改与危险 shell；无 active-task 时仅执行全局护栏。
- 维护与发布 seed：`docs/00-governance/seed/intent-template.md`（需求意向入口）、`scan-triage-template.md`（周期扫描/分流闭环与外部工单 source of truth 映射）不新增受管文档；CR 小修复可走快车道（精简链路但不跳过失败复现测试、diff 评审、门禁、`BASELINE-IMMUTABLE` 与 Critic）；RELEASE 回滚方案须含可执行回滚命令、最近演练日期/环境与证据路径、回滚后验证点；INCIDENT 改进项须写明承接类型与编号（CR/FEAT/BUG/规范条款/TC/评测用例）与验证状态。
- 大规模项目分片：存在多个任务目录或上千任务时，根 `docs/tasks/task-list.md` 用 `清单模式: 总览` + §3 `task-list-index` 索引（task-order/task-progress/task-checklist/task-index 为空表），各任务目录维护与任务包同目录的明细分片（`清单模式: 明细`，`task-list.md` 或 `task-list-<scope>.md`，同一 FEAT 全部 AC 必须在同一分片），G5 `--task`/G6 聚合全部明细分片；追溯矩阵 17 项检查固定根 `docs/00-governance/traceability-matrix.md`，大项目主表可拆至 `docs/00-governance/traceability/<domain>/[<service>/]traceability-matrix.md` 或 `traceability-<scope>.md` 并在根填写 `traceability-index`；ITER/RELEASE、INCIDENT/SECURITY、CR/REVIEW 可按年份/迭代/发布分组，RUNBOOK 保持根单例 `ops-runbook.md`，BUG 可按周期 `<period>-bugs.md` 拆分，`error-codes.yaml` 项目级单文件不拆分（详见项目内 `docs/README.md`「大规模项目分片与归档策略」）。
- 定稿变更：已通过阶段门禁并提交的受管文档/任务包不得原地改写（`BASELINE-IMMUTABLE` 按 Git 基线自动检测原地修改、删除/移走未原样归档）；无冲突新增只建新文档/新编号（旧 PRD/MOD 清单为基线快照，无需回写，新文档写 `变更来源: CR-...` 并通过 CR、追溯矩阵与任务清单纳入追溯）；冲突或已实现变更用 `sdlc-change-request` 新建替代版本（新文件名保留编号段、原文档原样归档到 `docs/.archive/YYYYMMDD/原相对路径`、新文档标注 `version`/`原文档版本`/`变更来源`/`替代文档` 与 `change-map` 变更标注表），不反向修改上游迁就下游。变更须自上而下且 CR 为轻量历史快照：下游发现上游矛盾/缺口须先 CR 修订上游并关闭上游门禁，再同步下游/同级；CR §2 `change-impact` 必须评估全部关联文档（先运行 `change impact --file <CR>` 自动计算实际变更文档、全部被引用关联文档与缺失行，再逐项登记处置与依据），`CR-IMPACT-SYNC` 校验覆盖、处置与 Git 基线实际 diff 自洽（核对无需修改/不适用与实际改写冲突即报错），旧 CR 不因后续替代版本继承变更来源被追溯重算；已提交但缺 Critic 的存量文档只读补审留证，revise 须走 CR 替代版本；TASK §2 只引用 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX 上游（禁止 TC/TP/TR/BUG/DELIVERY/RELEASE/ITER 等下游测试/发布/记录文档，测试口径取自 FEAT 的 FR/AC，测试执行不得刷新 TASK 迁就 TC 变更）；其他文档仅校验显式上游声明字段与指定关系表，普通目录/对照/证据表格引用不误判，`TRACE-DIRECTION` 清零。
- 拆分粒度：中大型/多微服务项目可按业务域拆多个 PRD/MOD/FEAT/TD/API/DB/UIUX/TASK 文档；PRD 按业务域/产品线、MOD 按业务能力/限界上下文且只归一个 PRD、FEAT 只属一个 MOD（建议 ≤15–20 条 AC）、TASK 是垂直切片且通常只覆盖一个微服务/部署单元/模块的 `write_scope`；编号全库唯一，由追溯矩阵与任务清单统一覆盖。

## 4. 结果正确性门禁与自动独立 Critic

结论：每个技能在产出或修改后自动运行对应门禁并记录真实退出码；退出码 `0` 通过、`1` 规则或审查阻断、`2` 环境/参数错误。

| 阶段 | 自动执行的命令（示例） | 通过标准 |
|---|---|---|
| G0 | `stage-check --phase G0` | kit 基座与 `.sdlc/constitution.yaml` 完整 |
| G1 | `lint --path <PRD/MOD/FEAT>`、`stage-check --phase G1` | 0 error，需求无技术细节，AC 可测；结构化引用方向合法（`TRACE-DIRECTION`）；PRD/MOD/FEAT 均有当前哈希 Critic 通过记录 |
| G2 | `lint --path <TD/ADR/API/DB/UIUX>`、`stage-check --phase G2` | 模板/契约一致，API 与 OpenAPI 匹配，引用方向合法（`TRACE-DIRECTION`）；本阶段产出的 TD/ADR/API/DB/UIUX 均有当前哈希 Critic 通过记录 |
| G3 | `docpack build/verify --task <TASK>`、`lint --path <与任务包同目录的 task-list.md>`、`trace`、`stage-check --phase G3` | 切片新鲜、引用与编号一致（TASK §2 仅引用上游需求/设计，`TRACE-DIRECTION` 清零）；`covers_ac` 与任务范围覆盖齐全（`TASK-CONTEXT-INCOMPLETE`/`TASK-SLICE-SET-MATCH` 清零，生成区 ≤64KB）；`task-list.md` 存在且 `TASKLIST-CONSISTENCY` 清零（含同目录、task-order 执行顺序/并行/依赖顺序、并行任务写域不重叠）；TP/TC/TASK 均有当前哈希 Critic 通过记录（TASKLIST 活文档除外） |
| G4 | `docpack verify --task <TASK>`；经确认的 `.sdlc/plans/<TASK>.json` | TASK 就绪（`covers_ac` 与 §3 compact 上下文校验通过）、计划与验证命令明确可开工 |
| G5 | `lint --path <DELIVERY> --junit .sdlc/evidence/*.xml`、`trace --junit`、`stage-check --phase G5 --task <TASK>` | 代码/测试/DELIVERY/JUnit/Critic 齐全；`--task` 校验计划合法（`TASK-PLAN-MISSING`）、计划外改动已在 DELIVERY §3 登记（`TASK-PLAN-MISMATCH`）、改动在 `write_scope`/`doc_scope` 且不触碰受保护路径（`TASK-SCOPE-DIFF`）、`evidence_hash` 与当前代码/JUnit/计划一致（`G5-EVIDENCE-STALE`）；任务清单更新任务索引与已交付 AC 状态；上游变更须 `CR-IMPACT-SYNC` 清零 |
| G6 | `trace --junit <xml>`、`stage-check --phase G6` | TR、BUG（如有缺陷）、全量 JUnit、回归记录齐全；全部有效 AC 开发完成且测试通过/不适用；`TASKLIST-CONSISTENCY` 清零 |
| G7 | `lint`、`trace`、`stage-check --phase G7` | RELEASE/ITER/RUNBOOK 齐全 |
| G8 | `trace`、`stage-check --phase G8` | REVIEW 复盘/审查记录、上线验证与改进项齐全 |

结果观测与行为评测：

- `node docs/00-governance/scripts/sdlc-gate.cjs report --repo-root . --json`：只读聚合审查通过率/轮次/finding 分布、TASK 生成区体积（64KB 软预算计数）、DELIVERY 证据与计划覆盖、受管文档计数与可选 `.sdlc/evals/summary.json`；不写文件、不阻断（exit 0；环境错误 exit 2）。
- `node evals/run-evals.mjs --self-test`：零模型自检 harness（`verify-all --full` 已含 `evals-self-test`）；`--agent-cmd` 可接外部 Agent 跑 8 个语料任务（见 [evals/README.md](../../evals/README.md)）。

自动独立 Critic 流程（技能内自动完成，人类无需派发或签名）：

1. 技能先运行适用机器门禁至零 error，再调用 `review pack --file <文档>` 生成只读审查材料（当前快照与检查项；DELIVERY 另含 `delivery_evidence` 与 `evidence_hash`；v4.1 起材料含 `review_policy` 快照与完整性字段模板/指令，建议同时传 `--author-session <作者会话>` 或设置 `SDLC_AUTHOR_SESSION`）。
2. 技能派生只读、全新上下文的 Critic 子会话，只审查结果正确性（内容、一致性、可测性、可追溯、安全、测试证据、代码缺陷）；首轮须一次列全全部阻断 findings；变更集可批量 `review pack --files <doc1,doc2,...>`（`critic-report-bundle/v1`、`bundle_hash`、`targets[]`）。
3. Critic 输出 `critic-report.json`（含 target/target_hash/verdict/findings；DELIVERY 另含 `evidence_hash`；v4.1 起另须含 `critic_session`、`standards_checked[]` 与 DELIVERY 的 `verification_runs[]`）；技能调用 `review submit --author-session <作者会话>`（或环境变量 `SDLC_AUTHOR_SESSION`）校验并记录（含当前周期 `attempts` 历史、`provenance`；批量用 `review submit --files ... --report <bundle-report.json>` 逐文档写入）；证据可信度校验失败即 exit 1 且不写审查记录。
4. 阻断级 findings 全部修复并重跑门禁后，用 `review pack --file <文档> --recheck` 取上一轮阻断 findings 复检；每审查周期默认 1 轮全量 + 至多 1 次阻断复检，修复引入新阻断可级联 1 次（单周期≤3 次）；无效提交不计数，通过/新版本/CR 重置周期；超限仍阻断须停止并如实上报，不得写通过。未实际执行的检查不得写为通过。
5. 修改已审查文档会改变 `target_hash`，修改代码/JUnit/计划会改变 G5 `evidence_hash`，均使旧记录失效：须重新 `review pack` + Critic + `review submit`；`stage-check` G1–G8 会按阶段核对本阶段交付物的 `.sdlc/reviews` 通过记录（缺失/过期/阻断即阻断，TASKLIST 活文档除外），G5 另校验证据哈希、写域与计划一致性。

证据可信度（v4.1）：

- 策略文件 `.sdlc/review-policy.json`（kit seed，升级不覆盖）默认 `sessionIsolation=enforce`、`requireStandardsEvidence=true`、`requireVerificationRuns=true`、`requireManualReview=false`、`junitMetadata=advisory`；字段非法时回退默认并继续强制（fail-safe）。
- 作者会话来自 `--author-session <id>` 或环境变量 `SDLC_AUTHOR_SESSION`；报告须由独立只读 Critic 子会话产出并填写 `critic_session`（`isolated: true` 且与作者会话不同），`standards_checked[]` 须引用仓库内真实规范文件与可命中条款，DELIVERY 须含 `exit_code=0` 的 `verification_runs[]`；字段由 Critic 如实填写，不得由作者代填。
- 相关规则：`REVIEW-SESSION-MISSING`、`REVIEW-SESSION-NOT-ISOLATED`、`REVIEW-STANDARDS-EVIDENCE-INVALID`、`REVIEW-VERIFICATION-RUNS-MISSING`、`REVIEW-MANUAL-MISSING`、`REVIEW-RECORD-TAMPERED`（P0）与 `EVIDENCE-JUNIT-META`（P1）。
- 字段级说明与存量项目过渡办法见 [review-reference.md](review-reference.md) §2 与 [v4.0 → v4.1 升级说明](../migration/v4.0-to-v4.1.md)。

完整命令参数、退出码与常见 `rule_id` 见 [cli-reference.md](cli-reference.md)。

## 5. 常见问题与下一步

- 安装 kit 报 replace 冲突（exit 2）：确认后加 `-BackupConflicts` 重新执行，旧文件备份到 `.sdlc-backup/`。
- 升级 kit：先 `pwsh -NoProfile -File install.ps1 -Force` 更新技能包，再 `install-kit.ps1 -Action upgrade -ProjectRoot <项目>`；升级保留项目活文档 `docs/00-governance/traceability-matrix.md`（含 `traceability/` 分片）、任务清单 `task-list.md`（含根总览与各目录明细分片）、`docs/.archive/` 与已有 seed（含 `CLAUDE.md`/`REVIEW.md`/`.opencode/opencode.json`），并补齐新版缺失的 seed 文件；若旧版已有 `.opencode/opencode.json`，需按 [adapters/opencode/README.md](../../adapters/opencode/README.md) 人工合并权限规则。
- 旧 G5 审查记录缺 `evidence_hash`：`stage-check --phase G5 --task <TASK>` 会报 `G5-EVIDENCE-STALE`，须补齐 `.sdlc/plans/<TASK>.json` 并重新 `review pack --file <DELIVERY>` → 独立 Critic → `review submit`；无 `slice_focus` 的存量 TASK 保持全量切片兼容，`slice_focus: focused` 已升级为 compact 语义投影，旧 focused 任务须补 `covers_ac` 并 `docpack refresh`（`TASK-CONTEXT-INCOMPLETE` 清零）；单文档 `review --file` 流程保持可用。
- 存量审查记录缺 `critic_session` / `standards_checked` / `verification_runs`（含 4.0 时期记录）：默认策略下 `stage-check` 会以 `REVIEW-SESSION-MISSING` / `REVIEW-SESSION-NOT-ISOLATED` / `REVIEW-STANDARDS-EVIDENCE-INVALID` / `REVIEW-VERIFICATION-RUNS-MISSING` 阻断；处理办法为补证据重审（重新 `review pack` → 独立 Critic → `review submit --author-session <id>`）或临时把 `.sdlc/review-policy.json` 的 `sessionIsolation` 设为 `off`、`requireStandardsEvidence` / `requireVerificationRuns` 设为 `false`（`report` 的 integrity 段会如实统计缺失覆盖率），详见 [v4.0 → v4.1 升级说明](../migration/v4.0-to-v4.1.md)。
- 定稿文档需变更：触发 `sdlc-change-request`，按新增（不冲突）或替代版本（新文件名+归档原文档到 `docs/.archive/YYYYMMDD/原相对路径`+`change-map` 变更标注表）处理；CR 写完先运行 `change impact --file <CR> --json` 自动列出全部关联文档与缺失评估行，补齐 `change-impact` 后重跑受影响阶段与 `LINEAGE-ARCHIVE-TRACE`/`BASELINE-IMMUTABLE`/`CR-IMPACT-SYNC`/`TASKLIST-CONSISTENCY`/独立 Critic。
- 需要理解内部结构或扩展规则/模板/技能/evals：见 [architecture.md](../architecture.md) 与 [maintainers.md](../maintainers.md)。
