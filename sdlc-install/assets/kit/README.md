# 项目研发仓库

本仓库使用 **sdlc-skills kit v4.1.0**（模板契约 `v4.0`）承载研发文档与结果正确性门禁。一个人或多人、搭配任意数量 Agent 均可按同一模式完成 0→1 交付；人类只触发 skill、提供业务信息与决策，所有脚本由 skill / Agent 执行。

## 先做什么

| 步骤 | 操作 | 说明 |
|---|---|---|
| 1 | 提供业务想法或变更诉求 | 直接触发对应 `sdlc-*` skill，无需先配置团队、角色或密钥 |
| 2 | 按阶段触发技能 | 需求/设计前强制 `sdlc-grilling` 澄清 → `sdlc-to-requirements` → `sdlc-to-tech-design` / `sdlc-to-api` / `sdlc-to-database` / `sdlc-to-uiux` → `sdlc-to-tasks` → `sdlc-to-testing` → `sdlc-implement`（编码前强制加载 `sdlc-test-driven-development`）→ `sdlc-test-execution` → `sdlc-to-release` / `sdlc-to-operations`；变更走 `sdlc-change-request`，全局核对走 `sdlc-governance`，安装升级走 `sdlc-install` |
| 3 | 运行结果门禁 | 每个 skill 自动运行 `lint` / `docpack` / `trace` / `stage-check`，并自动派生只读独立 Critic 审查/复检（默认每周期 1 轮全量 + 至多 1 次阻断复检，级联例外与超限上报见 `AGENTS.md`） |
| 4 | 交付 | 在 Critic 预算内阻断问题全部修复并复检通过后交付；超限仍阻断须停止上报，不得写通过；未执行的检查如实标注未验证 |

## 交付物与模板

22 类受管文档模板位于 `docs/00-governance/templates/`（原 21 类交付物不删减 + 新增 TASKLIST 活清单；由 `tools/codegen/generate.mjs` 依据 `contracts/` 生成，禁止手改），文档默认落位 `docs/`。文档清单、路径模式、目录布局与「受管文档子文件夹划分策略」见 `docs/README.md`：需求/设计/任务/测试按业务域/服务/模块子目录分组（单域小型项目兼容 PRD 根、tasks 根等现有布局），任务清单 `task-list.md` 与任务包同目录（平铺根用 `docs/tasks/task-list.md`；多任务目录根总览+各目录明细分片），追溯矩阵固定根单例，`docs/project/`、`docs/operations/` 项目级平铺，归档镜像原相对路径；规范库位于 `docs/standards/`（`docs/standards/AGENTS.md` 为按任务类型选读的索引）。

G0–G8 阶段产出与必需交付物保留：G0 kit 基座与 `.sdlc/constitution.yaml`，G1 PRD/MOD/FEAT，G2 TD/ADR（按需 API/DB/UIUX），G3 TP/TC/TASK/TASKLIST，G4 TASK 就绪核对，G5 代码/测试/DELIVERY/JUnit/Critic 结果（含同目录任务清单 task-list.md 开发状态更新），G6 TR/BUG（零缺陷可不建）/全量 JUnit 与回归记录（含全部有效 AC 测试通过/不适用），G7 RELEASE/ITER/RUNBOOK（按需 SECURITY），G8 REVIEW 复盘记录/上线验证/改进项（按需 INCIDENT/CR）。

已定稿并提交的受管文档/任务包是定稿基线，不得原地改写：已定稿 PRD/MOD 的模块清单、功能需求清单/验收标准索引视为该版本基线快照，新增模式（不冲突）新建 MOD/FEAT/TD/API/DB/UIUX/TASK 时无需回写旧 PRD/MOD，新文档以 `变更来源: CR-...`、CR 新增文档清单、追溯矩阵与任务清单纳入整体追溯（新 FEAT 声明所属模块/所属总纲，新 MOD 声明所属总纲）；无冲突新增只建新文档/新编号；冲突或已实现变更改走 `sdlc-change-request` 新建替代版本（新文件名保留编号段，原文档原样归档到 `docs/.archive/YYYYMMDD/原相对路径`，新文档用 `change-map` 变更标注表逐项说明沿用/新增/修改/废止，PRD/MOD/FEAT 同等适用）；下游发现上游缺口须先按 `sdlc-change-request` 发起 CR 并加载对应领域 skill 修订上游，过上游门禁与独立 Critic 后再同步下游，不得由下游代写上游。`BASELINE-IMMUTABLE` 按 Git 基线与工作区/分支 diff 校验原地修改与归档原文一致；CR 为轻量历史快照：`change-impact` 必须评估全部关联文档（先运行 `change impact --file <CR>` 自动计算全部被引用关联文档与缺失行，再逐项登记处置与依据），`CR-IMPACT-SYNC` 自动校验覆盖、处置与基线实际 diff（核对无需修改/不适用 与实际改写冲突即报错），不追溯旧 CR 的后续替代版本；已提交但缺 Critic 的存量文档只读补审留证，revise 须走 CR 替代版本，不得以补审为名原地修改基线。活文档为 `docs/00-governance/traceability-matrix.md`（含 `traceability/` 分片）与任务清单 `task-list.md`（与任务包同目录；含执行顺序/并行调度、全部有效 AC 开发/测试状态与自下而上任务索引；多任务目录含根总览与各目录明细分片），可随进度更新；大型/多微服务项目可按业务域拆多个 PRD/MOD/FEAT/TD/API/DB/UIUX/TASK 文档并由追溯矩阵与任务清单统一覆盖。规模较大时按 `docs/README.md`「大规模项目分片与归档策略」启用：多任务目录/上千任务时任务清单用根 `清单模式: 总览`（四张明细表为空）+ §3 `task-list-index` + 各任务目录与任务包同目录的明细分片（`清单模式: 明细`，同一 FEAT 全部 AC 同分片），追溯矩阵 17 项检查固定根、主表可拆至 `docs/00-governance/traceability/**` 并在根填写 `traceability-index`；`project/`、`operations/`、CR/REVIEW 可按年份/迭代/发布分组，RUNBOOK 保持根单例 `ops-runbook.md`，BUG 可按周期 `<period>-bugs.md` 拆分，`error-codes.yaml` 不拆分。

## 正确性门禁

统一入口 `node docs/00-governance/scripts/sdlc-gate.cjs`（Node.js ≥ 20）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs version [--json]
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <文档路径>
node docs/00-governance/scripts/sdlc-gate.cjs docpack build|refresh|verify --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root . [--junit <xml>]
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G5 --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <文档> [--recheck] [--author-session <作者会话>]
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <文档> --report <critic-report.json> --author-session <作者会话>
node docs/00-governance/scripts/sdlc-gate.cjs review pack --files <doc1,doc2,...> [--author-session <作者会话>]
node docs/00-governance/scripts/sdlc-gate.cjs review submit --files <doc1,doc2,...> --report <bundle-report.json> --author-session <作者会话>
node docs/00-governance/scripts/sdlc-gate.cjs change impact --file <CR> --json
node docs/00-governance/scripts/sdlc-gate.cjs report --repo-root . --json
```

退出码：`0` 通过，`1` 规则/审查阻断，`2` 环境或参数错误（`report` 只读聚合成功 exit 0，不写文件、不阻断）。JUnit 证据归档到 `.sdlc/evidence/*.xml`。轻量自动独立 Critic 由技能自动触发，只审查结果正确性，不要求人工派发；默认每审查周期 1 轮全量 + 至多 1 次阻断复检（修复引入新阻断可级联 1 次，单周期≤3 次），无效提交不计数，通过/新版本/CR 重置周期，超限仍阻断须停止并如实上报、不得写通过；批量审查使用 `critic-report-bundle/v1`（`bundle_hash`/`targets[]`），按目标写入 `.sdlc/reviews/<hash16>.json`，复检仍用单文档 `--recheck`。`stage-check` 在 G0–G8 全阶段执行开放问题门禁 `STAGE-OPEN-QUESTIONS`：任一受管文档开放问题表存在未关闭行即 exit 1；按阶段核对本阶段交付物（G1 PRD/MOD/FEAT；G2 TD/ADR/API/DB/UIUX；G3 TP/TC/TASK；G4 TASK；G5 DELIVERY；G6 TR/BUG；G7 RELEASE/ITER/RUNBOOK/SECURITY；G8 REVIEW/INCIDENT/CR；TASKLIST 活文档除外）的 `.sdlc/reviews` Critic 通过记录，缺失/过期/阻断即 exit 1；G3/G5/G6 要求任务清单 task-list.md（与任务包同目录；多任务目录含根总览与各目录明细分片）存在且通过 `TASKLIST-CONSISTENCY`（含同目录、task-order 执行顺序/并行/依赖顺序与同执行顺序任务 `write_scope`/`doc_scope` 不重叠校验）；G5 带 `--task` 另校验实现计划 `.sdlc/plans/<TASK>.json`（`task-plan/v1`，否则 `TASK-PLAN-MISSING`）、DELIVERY 审查绑定的 `evidence_hash` 与当前代码/JUnit/计划一致（否则 `G5-EVIDENCE-STALE`，旧无证据记录须重新 `review pack`/`submit`）、改动文件在 `write_scope`/`doc_scope` 且不触碰 kit 受保护路径（否则 `TASK-SCOPE-DIFF`）、计划外代码文件已在 DELIVERY §3 登记偏差（否则 `TASK-PLAN-MISMATCH`）；G6 校验全部有效 AC 开发完成且测试通过/不适用，大项目聚合全部明细分片；`LINEAGE-ARCHIVE-TRACE` 校验替代/归档/变更标注链；`BASELINE-IMMUTABLE` 校验已提交基线文档不得原地改写、归档原文与基线一致；`CR-IMPACT-SYNC` 自动校验 CR 全部关联文档影响评估覆盖、变更来源/处置与 Git 基线实际 diff 自洽（`change impact --file <CR>` 自动计算待评估关联文档与缺失行；不追溯旧 CR 的后续替代版本；下游发现上游矛盾/缺口须先 CR 并加载对应领域 skill 修订上游、过门禁与独立 Critic 后再同步下游/同级）；`TRACE-DIRECTION` 校验结构化引用方向（TASK §2 task-refs 仅允许 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX，禁止 TP/TC/TR/BUG/DELIVERY/RELEASE/ITER 等下游/执行/记录文档，测试执行不得刷新 TASK 迁就 TC 变更）；上游未齐备/未通过门禁时技能必须停止并提示需补充项与解锁下游。

- 证据可信度（v4.1）：`review submit` 须带 `--author-session <id>`（或环境变量 `SDLC_AUTHOR_SESSION`），Critic 报告须含 `critic_session`（`isolated=true` 且与作者会话不同）、`standards_checked[]`（规范文件与条款可在仓库内命中）、DELIVERY 的 `verification_runs[]`（`exit_code=0`），策略要求时另需 `manual_review`；`review pack` 传 `--author-session` 仅在材料中标注作者会话并生成隔离指令，不校验。审查记录写入 `record_hash`/`prev_record_hash` 哈希链，手工改写记录在 `stage-check` 报 `REVIEW-RECORD-TAMPERED`（须重新 `review pack`/`submit`）；策略默认值与 fail-safe 见 `.sdlc/review-policy.json`（seed，升级不覆盖）与 `REVIEW.md`「证据可信度字段（v4.1）」。
- 任务上下文编译器（compact focused context）：新 TASK frontmatter 填 `covers_ac`（FEAT AC 编号数组，与 task-list 映射一致）；`slice_focus: focused` 时 docpack 按任务范围对 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX 做语义投影（仅保留相关 AC/FR/规则/契约/约束，去重去噪，紧凑标记 + 头部来源清单），输出 `generatedBytes`/`contextCoverage`/`contextBytesBySource`，软预算 64KB（`sizeWarning` 提示收窄需读范围或拆分任务，不得删必需上下文），`TASK-CONTEXT-INCOMPLETE` 校验任务范围覆盖（`covers_ac` 非法/上游不存在亦报错）；无 `slice_focus` 的存量 TASK 保持全量切片兼容，旧 `slice_focus: focused` 任务须 `docpack refresh` 重建。`sdlc-to-tasks` 构建后清零 `TASK-CONTEXT-INCOMPLETE`/`TASK-SLICE-SET-MATCH`；`sdlc-implement` 默认只读 §3 compact 上下文，缺信息按 §2 引用追读或 refresh，不得臆测。
- 计划与证据：实现前按 `docs/00-governance/plans/README.md` 与 `docs/00-governance/plans/task-plan-template.json` 创建 `.sdlc/plans/<TASK>.json` 并经人类确认；`sdlc-implement` 写 `.sdlc/active-task.json`、结束清理；`delivery-evidence/v1` 绑定代码 diff/JUnit/计划哈希并随审查记录保存。
- 执行期护栏：`.opencode/plugins/sdlc-guard.js`（replace 托管，随 kit 升级覆盖并备份）的 hooks 阻断受保护路径、敏感文件、TASK §3 生成区、项目外写入、bugfix 既有测试与危险 shell（`read`/`edit` 路径另由 `.opencode/opencode.json` 权限 seed 限制，不配置 shell deny 规则以免 portable scanner 误伤复杂命令）；审查包/报告等临时产物使用 `.sdlc/review-packs/`；`.sdlc/guard-policy.json` 为策略 seed（`allowedExternalWriteRoots` 默认空）；无 active-task 时仅全局护栏。

## 目录

| 路径 | 内容 |
|---|---|
| `AGENTS.md` | Agent 入口；`SDLC-KIT:MANAGED` 托管块由 kit 维护，项目自定义写入 `PROJECT:CUSTOM` |
| `CLAUDE.md` | 项目级 Agent 速记与常见错误沉淀（seed，升级不覆盖） |
| `REVIEW.md` | PR/代码审查策略、Important vs Nit、Do not report 与 severity tally 约定（seed，升级不覆盖） |
| `.gitattributes` | Git 行尾 seed：`* text=auto` 且 `contracts/**`、`docs/**`、`.sdlc/**`、`.opencode/**` 固定 `eol=lf`，避免跨机 CRLF/LF 检出导致 kit 漂移与记录哈希变化；已有配置升级保留本地 |
| `docs/README.md` | 文档目录布局、受管文档子文件夹划分策略、22 类交付物入口（原 21 类 + TASKLIST）与落位规则 |
| `.opencode/plugins/sdlc-guard.js` | OpenCode 执行期 guard 插件（V2 hooks + V1 兜底、零依赖；replace 托管，随 kit 升级覆盖并备份） |
| `.opencode/opencode.json` | OpenCode V2 权限规则 seed（敏感读取/受保护路径编辑；不配置 shell 规则，shell 护栏由插件 hooks 负责）；已有 `opencode.json` 升级保留 |
| `.sdlc/guard-policy.json` | guard 扩展策略 seed（`extraDenyPaths`/`extraDenyShell`/`allowedExternalWriteRoots`，默认开启且禁止外部写；升级不覆盖） |
| `.sdlc/review-policy.json` | 审查策略 seed（`sessionIsolation`/`requireStandardsEvidence`/`requireVerificationRuns`/`requireManualReview`/`junitMetadata`；默认强制会话隔离与规范/复跑证据，升级不覆盖） |
| `.sdlc/plans/`、`docs/00-governance/plans/` | 任务实现计划（`task-plan/v1`）与计划模板/说明（非受管文档） |
| `docs/00-governance/seed/` | 维护改进 seed：intent、scan-triage、外部工单 source of truth 映射（非受管文档） |
| `.github/workflows/sdlc-gate.yml` | GitHub Actions 门禁 seed（另见仓库 `adapters/ci/gitlab-sdlc-gate.example.yml`） |
| `docs/standards/` | 17 份工程规范与 `AGENTS.md` 选读索引（随 kit 替换，不要手改） |
| `docs/00-governance/templates/` | 22 类文档模板与模板索引（生成物，禁止手改） |
| `docs/00-governance/scripts/sdlc-gate.cjs` | 自包含结果正确性门禁（禁止手改） |
| `docs/00-governance/traceability-matrix.md` | 项目追溯矩阵根总览（活文档，升级不覆盖；17 项检查固定在此，大项目可加 `traceability/` 分片与根 `traceability-index`） |
| `docs/00-governance/traceability/` | 可选：大项目追溯矩阵分片（`<domain>/[<service>/]traceability-matrix.md` 或 `traceability-<scope>.md`，随项目文档保留） |
| 任务目录内 `task-list.md` / 根 `docs/tasks/task-list.md` | 任务清单活文档：明细与任务包同目录（含第 2 节 task-order 执行顺序与并行调度）；多任务目录根为 `清单模式: 总览` + `task-list-index` 索引，各目录为明细分片 |
| `docs/.archive/` | 已定稿文档原样归档目录（`YYYYMMDD/原相对路径`，镜像保留所有子目录，不参与活动文档门禁） |
| `docs/00-governance/changes/`、`reviews/` | 变更请求与审查记录落位 |
| `contracts/` | 契约只读副本（随 kit 替换，不要手改） |
| `.sdlc/constitution.yaml` | 项目原则与安全红线基座（由 `sdlc-install` 初始化） |
| `.sdlc/evidence/` | JUnit 与验证证据归档目录 |
| `.sdlc/reviews/` | Critic 审查记录（`critic-result/v1`，含 `evidence`/`evidence_hash`/`provenance` 与周期 `attempts`；门禁生成，禁止手改） |

## 升级与保护

kit 文件策略见 `docs/00-governance/kit-manifest.json`：`replace`（模板/脚本/规范/契约副本/OpenCode guard 插件 `.opencode/plugins/`）随 kit 覆盖并按需备份；`managed`（`AGENTS.md` 托管块）只合并托管块并保留项目自定义；`living`（追溯矩阵）与 `seed`（本 README、`docs/README.md`、`CLAUDE.md`、`REVIEW.md`、`.gitattributes`、`.opencode/opencode.json`、`.sdlc/guard-policy.json`、`.sdlc/review-policy.json`、`docs/00-governance/plans/`、`docs/00-governance/seed/`、`.github/workflows/sdlc-gate.yml` 等）首次安装后归项目所有，升级不覆盖已有内容、自动补齐缺失的新 seed 文件；已有 `.opencode/opencode.json` 保留本地，采用新版 permissions seed 需人工合并；任务清单 `task-list.md`（含根总览与明细分片）与 `docs/.archive/` 属于项目文档，升级不覆盖。

```powershell
pwsh <技能目录>/sdlc-install/scripts/install-kit.ps1 -Action check -ProjectRoot .
pwsh <技能目录>/sdlc-install/scripts/install-kit.ps1 -Action upgrade -ProjectRoot . -BackupConflicts
```
