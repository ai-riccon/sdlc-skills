# 仓库维护与测试指南（v4.1.0）

> 读完能做什么：按目录找到源码/生成物/kit/测试，按正确顺序运行构建、测试与零漂移验证，并按扩展清单新增规则、模板、技能或 kit 资产。

## 1. 仓库布局

| 路径 | 内容 |
|---|---|
| `contracts/` | 单一事实源：`meta.json`、`docs/{types,section-specs,matrix}.json`、`conventions/`、`api/`、`db/`、`uiux/`、`security/`、`grilling/`、`readability/`、`review/`、`workflow/phases.json`、`rules.json` |
| `tools/codegen/` | Codegen：`tools/codegen/generate.mjs`、`tools/codegen/check-consistency.mjs` 与 `tools/codegen/lib/*.mjs`（模板、SKILL、契约一致性） |
| `tools/gate/` | 门禁 TypeScript 源码 `tools/gate/src/`（含 `evidence.ts`、`report.ts`、`review.ts`、`review-policy.ts` 与规则模块）、构建脚本 `tools/gate/scripts/build.mjs`、测试 `tools/gate/test/`、打包 `tools/gate/package.json` |
| `sdlc-install/` | 项目 kit `sdlc-install/assets/kit/`（含 `.opencode` guard/权限 seed、`.sdlc/guard-policy.json`、`.sdlc/review-policy.json`、`docs/00-governance/plans/`、`docs/00-governance/seed/`、`CLAUDE.md`/`REVIEW.md`、`sdlc-install/assets/kit/.github/workflows/sdlc-gate.yml`）、`sdlc-install/assets/kit-policy.json`、安装脚本 `sdlc-install/scripts/install-kit.ps1` |
| `sdlc-*/` | 17 个技能的 `sdlc-*/SKILL.md`（生成物，含按需规范章节映射；`sdlc-triage` 为入口研判与调度技能） |
| `scripts/` | 开发验证脚本：`scripts/verify-all.mjs`、`scripts/verify-kit.ps1`、`scripts/test-pack.ps1`、`scripts/check-docs.mjs`、`scripts/check-rule-registry.mjs`、`scripts/verify-dist-src.mjs`、`scripts/verify-supply-chain.mjs`、`scripts/sync-kit-contracts.mjs` |
| `docs/` | 人类文档：用户指南、架构、维护；文档地图在 `docs/README.md` |
| `install.ps1` | 技能包安装器（17 个 `sdlc-*` 技能 → 技能目录） |
| `adapters/`、`examples/`、`evals/` | 宿主接入说明（`adapters/opencode/` 为 hooks 首选、`adapters/ci/` 为 GitLab 示例）、0→1 端到端示例、行为评测 harness（`evals/run-evals.mjs`、8 个语料与 seeded-kit，见 `evals/README.md`） |

## 2. 构建链

```text
contracts/ ──tools/codegen/generate.mjs──► kit 模板 + templates/README.md + sdlc-*/SKILL.md + manifest/kit-policy 版本
tools/gate/src/** ──tools/gate/scripts/build.mjs──► tools/gate/dist/sdlc-gate.cjs + src.sha256
                                                  └──► sdlc-install/assets/kit/docs/00-governance/scripts/sdlc-gate.cjs
contracts/ ──scripts/sync-kit-contracts.mjs──► sdlc-install/assets/kit/contracts/**（只读镜像一致）
```

```powershell
cd tools/gate
npm ci
npm run typecheck
npm run build
cd ../..
node tools/codegen/generate.mjs
node tools/codegen/generate.mjs --check
node tools/codegen/check-consistency.mjs
node scripts/sync-kit-contracts.mjs --check
```

- `tools/gate/dist/` 与 `node_modules/` 不入库；kit 内 `sdlc-gate.cjs` 与 kit `contracts/` 镜像入库。
- 版本号只在 `contracts/meta.json` 修改，其余位置由 Codegen/构建/校验保持一致。
- 修改 `tools/gate/src/**` 后必须运行 `node tools/gate/scripts/build.mjs`，产物与 `src.sha256` 一并更新；不得只改 `.cjs` bundle。

## 3. 测试布局与运行

行为导向测试位于 `tools/gate/test/`（Node 内置 `node:test`，不依赖外部网络或付费 LLM）：

| 文件 | 覆盖 |
|---|---|
| `tools/gate/test/cli.test.mjs` | `version`/`--version`/`--help`、9 组保留命令、`review --files` 互斥/参数校验、`report` 只读输出、已删命令与未知/缺值参数 fail-closed（exit 2 `GATE-ARGS-UNKNOWN`）、空项目/缺路径/未识别文档环境错误 |
| `tools/gate/test/archive.test.mjs` | `archive` 受控归档正例（字节原样移动/删除源/输出字段）与负例（缺参、源缺失、重复归档、已有目标拒绝覆盖、非法日期、越界路径） |
| `tools/gate/test/lint-rules.test.mjs` | 干净 22 类文档正例；模板指引/占位零容忍、章节/表锚点/模板版本/必填字段、ID 一致性/格式/唯一、AC 可测与模糊词、可读性、需求分层、API/DB、安全扫描、TASK 写域、类型未识别、受管文档多层嵌套目录分类、人类可读文本模式 |
| `tools/gate/test/docpack-trace-review.test.mjs` | docpack build/verify/refresh、上游变更、手改生成区、过滤参数持久化、缺失上游、`slice_focus: focused` compact 语义投影（按 `covers_ac`/任务范围保留相关 AC/FR/规则/API/DB/UIUX/TD 上下文并排除无关项与去噪、紧凑来源清单、`TASK-CONTEXT-INCOMPLETE` 覆盖正负例、64KB 体积统计、无字段存量保持全量兼容）；trace 矩阵 17 项/覆盖/JUnit 正负例、孤立特性/状态/图谱；review pack/submit 单文档 minor 通过、blocker/major 阻断、schema/哈希过期/verdict 自洽、`--recheck`、周期 `attempts` 与无效提交不计数、旧记录兼容；`--files` 批量 `bundle_hash`/`targets[]`/`critic-report-bundle/v1` 校验、逐目标写记录与阻断负例 |
| `tools/gate/test/context-compaction.test.mjs` | 任务上下文编译器 compact focused：`covers_ac` 任务范围解析/回退/非法负例、PRD/MOD/FEAT/TD/ADR/API/DB/UIUX 语义投影与去重去噪、UI-only consumer API/前端 TD 投影、完整覆盖校验与 `TASK-CONTEXT-INCOMPLETE` 负例、紧凑来源清单/手改与上游漂移/§2 校验值、legacy 兼容与 `slice_filter`、64KB 软预算及体积缩减断言 |
| `tools/gate/test/evidence-plan.test.mjs` | `task-plan/v1` 校验、`delivery-evidence/v1` git/declared 证据收集与哈希稳定性（含验收提交/后续提交后 G5 仍通过、提交后篡改仍判 `G5-EVIDENCE-STALE`）、DELIVERY 审查 evidence 绑定与旧记录拒绝；G5 `G5-EVIDENCE-STALE`、`TASK-SCOPE-DIFF`（越界/受保护路径）、`TASK-PLAN-MISSING`、`TASK-PLAN-MISMATCH`（DELIVERY §3 偏差登记）正负例 |
| `tools/gate/test/report.test.mjs` | `report` 只读聚合：审查通过率/attempts/finding 维度、TASK 体积、DELIVERY 证据与计划覆盖、文档计数、可选 `.sdlc/evals/summary.json`（`eval-report/v1`）与空仓/环境错误，确认不写文件 |
| `tools/gate/test/stage-e2e.test.mjs` | 单人 + 多 Agent 同模式 G0–G8 全流程（22 类文档含 TASKLIST、docpack、JUnit、Critic、证据/计划、无角色/签批配置/字段）；各阶段缺交付物、文档错误、缺/坏 JUnit、G1–G8 阶段交付物缺/阻断/过期 Critic 记录（TASKLIST 活文档豁免）、G3 缺 TASKLIST、G5 任务未完成/证据计划不一致、G6 AC 未测试通过等负例 |
| `tools/gate/test/open-questions.test.mjs` | `STAGE-OPEN-QUESTIONS`：G1/G2 未关闭开放问题 exit 1、关闭/不适用后通过、REVIEW 待确认项不误判、G0 有文档同样扫描 |
| `tools/gate/test/lineage-tasklist.test.mjs` | `LINEAGE-ARCHIVE-TRACE`（PRD/MOD/FEAT 等替代版本正例与归档/CR/版本/change-map 负例、旧 TASK 归档切片解析）与 `TASKLIST-CONSISTENCY`（含同目录、task-order 执行顺序/依赖/并行/缺行/占位负例、同执行顺序任务 `write_scope`/`doc_scope` 重叠负例、共享 AC 多任务、开发/测试事实、进度计数与双向索引）及 G3/G5/G6 阻断 |
| `tools/gate/test/sharding.test.mjs` | 大规模项目分片：TASKLIST 根总览 + 与任务包同目录的明细分片（多 FEAT/多 TASK）正例与漏列/幽灵/计数/跨分片重复/漏覆盖/缺进度/错用总览/多清单无总览根负例，G3/G5/G6 聚合；追溯矩阵根 17 项 + `traceability/` 分片索引与主表聚合正例及索引漏列/幽灵/计数/FEAT 重复/漏覆盖/检查项缺失负例 |
| `tools/gate/test/direction-impact.test.mjs` | 自上而下门禁：`CR-IMPACT-SYNC` 无变更文档不误报、FEAT/TD 替代/新增文档与 `change-impact` 覆盖全部关联文档正例，缺表/缺列/漏依赖/假已同步/依据占位/幽灵文档/非 TASKLIST 活文档更新/新增误用/变更传递链/ Git 基线实际修改与“核对无需修改”冲突/旧 CR 后续替代版本继承来源不追溯重算负例；`change impact --file <CR>` 自动列出变更文档、关联文档与缺失行；`BASELINE-IMMUTABLE` Git 基线原地修改拦截、TC 执行结果/证据原地更新允许（其它基线文档仍拦截）与替代版本+原样归档正例；`TRACE-DIRECTION` 干净项目/TC→TP/同级 FEAT 正例与 TASK §2 引用 TC/TP/TR/BUG/DELIVERY/RELEASE/非受管路径（lint+docpack）、API/MOD/DELIVERY 下游引用、CR/REVIEW/TASKLIST 豁免用例 |
| `tools/gate/test/opencode-guard.test.mjs` | 模拟 OpenCode V2 `execute.before`/`create.before`/`evaluate` 与 V1 `server()` 兜底：受保护路径、敏感文件、TASK §3 生成区、active-task 写域与 bugfix 既有测试保护、危险/常规 shell、`.sdlc/guard-policy.json` 扩展与 fail-safe、`.opencode/opencode.json` 权限规则、插件零第三方依赖、`install-kit.ps1 -Action init` 带入 seed 且保留已有配置 |
| `tools/gate/test/evals-harness.test.mjs` | `evals/run-evals.mjs --self-test`、语料 schema/场景覆盖/seeded-kit 校验、CLI 参数 fail-closed、fake agent 阈值/超时/报告、自检不写仓库 |
| `tools/gate/test/integrity.test.mjs` | v4.1 证据可信度与可见化：缺作者会话/缺 `critic_session`（`REVIEW-SESSION-MISSING`）、Critic 与作者同会话（`REVIEW-SESSION-NOT-ISOLATED`）、`standards_checked` 规范文件不存在/条款无法命中/空数组（`REVIEW-STANDARDS-EVIDENCE-INVALID`）、DELIVERY 缺复跑或 `exit_code≠0`（`REVIEW-VERIFICATION-RUNS-MISSING`）、记录哈希链写入与改写后 `stage-check` 报 `REVIEW-RECORD-TAMPERED`、策略关闭时旧式报告可通过与非法策略回退默认继续强制、`junitMetadata=required` 的 `EVIDENCE-JUNIT-META` 正负例（含未来时间戳）、无 Git 与基线不可解析时的 `notChecked`/`degraded`、G0 kit 漂移与托管文件缺失、replace 文件 CRLF/LF 换行差异不误报（内容篡改仍阻断） |
| `tools/gate/test/source-health.test.mjs` | `tools/gate/src` 无旧流程模块/术语、契约 v4 最小形态（规则 53 条，含 `TASK-CONTEXT-INCOMPLETE` 与 v4.1 证据可信度 7 条）、kit 卫生（仅 `sdlc-gate.cjs`、无旧模板/规范残留）、受管文档子文件夹 `pathMatchers` 契约、kit 文档/规范/AGENTS（托管块 ≤6144B，含 compact 上下文/`covers_ac`/64KB 口径）/技能/模板分片与目录策略同步、16 SKILL 新约束（按需规范映射/grilling/TDD/plan-first/guard/定稿归档/任务上下文/任务清单/拆分粒度/目录与分片策略）、CLAUDE/REVIEW seed 体积与内容、已删旧脚本/评测资产不存在、新 evals harness 存在 |
| `tools/gate/test/helpers/sandbox.mjs` | 共享夹具：临时目录真实 `install-kit.ps1 -Action init`（含 OpenCode/plans/seed 等 seed）、按 v4 模板渲染 22 类干净文档（含已完成状态 TASKLIST 与通过 TC 证据）、OpenAPI、追溯矩阵、JUnit、Critic 报告、证据/计划夹具、克隆沙箱与清理 |

测试原则：每个保留规则至少正例（不误报）+ 反例（命中精确 `rule_id` 与分支消息）；负例不得只看退出码；不得伪造 JUnit、审查结果或通过状态。夹具在系统临时目录运行并自动清理，不触碰真实 `~/.agents/skills` 或外部项目。

```powershell
# 类型检查与完整行为测试（测试数以实际输出为准，当前全量 157 项）
cd tools/gate
npx tsc --noEmit
node --test --test-concurrency=1 test/*.test.mjs
npm test
cd ../..

# 一键验证
node scripts/verify-all.mjs             # 静态：codegen --check、check-consistency、check-docs、check-rule-registry、
                                        # sync-kit-contracts --check、verify-dist-src、verify-supply-chain、verify-kit
node scripts/verify-all.mjs --full      # 静态 + typecheck + 行为测试 + 0to1-demo + evals-self-test
node scripts/verify-all.mjs --release   # --full + test-pack.ps1

# 独立入口
pwsh -NoProfile -File scripts/verify-kit.ps1
pwsh -NoProfile -File scripts/test-pack.ps1      # 安装器/kit init/check/upgrade/UTF-8/旧资产缺失黑盒回归
node examples/0to1-demo/run-demo.mjs             # 单人 + 多 Agent 0→1 端到端示例（含负例拦截）
node evals/run-evals.mjs --self-test             # 零模型行为评测 harness 自检
node --test tools/gate/test/opencode-guard.test.mjs  # OpenCode guard 插件/权限 seed/kit init 黑盒
node scripts/check-docs.mjs
node scripts/verify-supply-chain.mjs
```

- `scripts/test-pack.ps1` 在临时目录黑盒执行：verify-kit、全仓 `.ps1` 语法解析、dist↔kit 一致性、`install.ps1 -Target/-Force/-Check` 与安装记录/UTF-8、`install-kit.ps1 init -Json`/重复 init/冲突预检与备份/check 漂移/upgrade 修复与 living/seed/managed 保留、CRLF 工作区不误报与 CRLF kit 源规范化落盘 LF、bundle version 与已删命令 fail-closed、旧脚本/旧 kit 文件不存在。
- `examples/0to1-demo/run-demo.mjs` 真实调用已构建 bundle 与 `install-kit.ps1`，不修改仓库文件，结束自动清理临时目录。
- `evals/run-evals.mjs --self-test` 无模型自检语料/harness/报告；`evals/corpus/` 当前 8 个语料任务 + `evals/seeds/seeded-kit/`，真实外部 Agent 用 `--agent-cmd`；`--out` 才写报告，默认不落仓库。

## 4. 扩展清单

### 4.1 新增文档类型

1. 在 `contracts/docs/types.json` 增加类型（template、roots、filePattern、requiredFields、h2、tables 等）；在 `contracts/docs/section-specs.json` 增加逐节规范。
2. 如有编号，更新 `contracts/conventions/id-patterns.json`；涉及追溯矩阵则更新 `contracts/docs/matrix.json`。
3. 在 `tools/codegen/lib/templates.mjs` 补充示例落位/正文（不得含流程字段与术语）。
4. 运行 `node tools/codegen/generate.mjs`、`node tools/codegen/generate.mjs --check` 与 `node tools/codegen/check-consistency.mjs`。
5. 按需补充规则行为测试与 `docs/README.md` / kit `docs/README.md` 说明；类型数（当前 22：原 21 类交付物不删减 + 新增 TASKLIST 活清单）与技能数（当前 16）由校验脚本约束。`docs/requirements`、`docs/design`、`docs/tasks`、`docs/testing` 的 `pathMatchers` 需保持支持域/服务/模块多层嵌套（任务清单与任务包同目录；多任务目录根总览+明细分片、矩阵分片由 doc-model 加载、`project/` 支持年份/版本子目录、`operations/`/CR/REVIEW 支持分组、RUNBOOK 根单例），调整目录匹配或分片规则时同步 kit `docs/README.md`、规范与 `lint-rules`/`source-health`/`sharding` 测试。

### 4.2 新增或修改规则

1. 在 `tools/gate/src/rules/` 对应模块（如 `lineage.ts` 的 `LINEAGE-ARCHIVE-TRACE`、`baseline.ts` 的 `BASELINE-IMMUTABLE`、`tasklist.ts` 的 `TASKLIST-CONSISTENCY`、`cr-impact.ts` 的 `CR-IMPACT-SYNC`、`direction.ts` 的 `TRACE-DIRECTION`、`open-questions.ts` 的阶段级 `STAGE-OPEN-QUESTIONS`）或 `tools/gate/src/evidence.ts`/`stage.ts`（G5 证据绑定规则 `G5-EVIDENCE-STALE`/`TASK-SCOPE-DIFF`/`TASK-PLAN-MISSING`/`TASK-PLAN-MISMATCH`、docpack 上下文覆盖 `TASK-CONTEXT-INCOMPLETE`）实现规则；在 `contracts/rules.json` 注册 `id`、`severity`、`tier`、`exitCode`、`title`（当前 53 条：P0 43 / P1 10，以注册表实际数量为准）。
2. 在 `tools/gate/test/` 添加正反例（覆盖具体分支消息与 `rule_id`）；不得加入仅检查角色/审批/流程的规则。
3. 重新构建 bundle（`node tools/gate/scripts/build.mjs`）并同步 kit；运行 `node scripts/check-rule-registry.mjs` 与测试。
4. 如属常用规则，更新 `docs/user-guide/cli-reference.md` 的常见 `rule_id`。
5. 证据/计划类规则变更须同步 `contracts/review/review.json`、`docs/00-governance/plans/` seed 说明与 `evidence-plan.test.mjs` 正负例；任务上下文投影/覆盖规则变更须同步 `templates.mjs`（`covers_ac`/focused 紧凑语义）、`skills-md.mjs`（`sdlc-to-tasks`/`sdlc-implement`）、`AGENTS.md`/README/架构/CLI 文档与 docpack 覆盖正负例。

### 4.3 新增或修改技能

1. 更新 `manifest.yaml` 的 `skills:` 列表（`sdlc-` 前缀）；当前 Codegen 校验 17 个技能，新增/删除时同步调整 `tools/codegen/generate.mjs` 与相关校验脚本。
2. 在 `tools/codegen/lib/skills-md.mjs` 更新技能文案、输入/产出与门禁命令（`sdlc-to-tasks` 必须填 `covers_ac` 并清零 `TASK-CONTEXT-INCOMPLETE`/`TASK-SLICE-SET-MATCH`；`sdlc-implement` 默认只读 §3 compact 上下文、缺信息按 §2 追读或 refresh；64KB 软预算超限收窄/拆分且不得删必需上下文）；禁止手改 `sdlc-*/SKILL.md`。
3. 运行 `node tools/codegen/generate.mjs` 与 `--check`；确认每个 `SKILL.md` < 8192 字节并通过一致性检查。

### 4.4 新增或修改 kit 文件

1. 生成物通过 Codegen 产出；静态资产（`sdlc-install/assets/kit/docs/standards/`、模板辅助文件等）直接在 `sdlc-install/assets/kit/` 维护。
2. 更新 `sdlc-install/assets/kit-policy.json`（`replacePrefixes`、`livingFiles`、`managedBlockFiles`），不引用已删除文件；未列入策略的文件均按 seed 处理（首次安装归项目、升级保留已有、补齐缺失），新增 seed 如 `.opencode/plugins/sdlc-guard.js`、`.opencode/opencode.json`、`.sdlc/guard-policy.json`、`.sdlc/review-policy.json`、`docs/00-governance/plans/`、`docs/00-governance/seed/`、`.gitattributes`、`CLAUDE.md`、`REVIEW.md`、`sdlc-install/assets/kit/.github/workflows/sdlc-gate.yml` 须在 `install-kit.ps1 init` 后验证落位与“已有配置不覆盖”。
3. 如模板/契约变化，通过 `node scripts/sync-kit-contracts.mjs` 同步 `sdlc-install/assets/kit/contracts/`（18 个镜像文件须与 `contracts/` 一致，`--check` 零漂移），并由 `tools/gate/scripts/build.mjs` 同步 bundle。
4. 修改 `sdlc-install/assets/kit/AGENTS.md` 托管块须保持 `version="4.1.0"` 与 `PROJECT:CUSTOM` 标记、托管块 ≤6144B UTF-8（`source-health.test.mjs` 校验），并同步 compact 任务上下文/`covers_ac`/`TASK-CONTEXT-INCOMPLETE`/64KB 口径；kit `README.md` 与 `docs/README.md` 同步；修改 `.opencode/plugins/sdlc-guard.js` 后运行 `opencode-guard.test.mjs` 并确认零第三方依赖。
5. 运行 `pwsh -NoProfile -File scripts/verify-kit.ps1`、`node tools/codegen/generate.mjs --check`、`node scripts/verify-all.mjs --full`。

### 4.5 plans/evals 维护约定

1. 计划 seed：`docs/00-governance/plans/README.md` 与 `task-plan-template.json` 为 kit seed（非受管文档）；`task-plan/v1` 字段变化须同步 `tools/gate/src/evidence.ts`、`contracts/review/review.json`、G5 测试与 `docs/architecture.md`/`cli-reference.md`；保持无 `slice_focus` 存量 TASK 全量切片兼容，`slice_focus: focused` 为任务范围 compact 语义投影（变更须同步上下文覆盖规则/测试/模板技能文档），不新增受管文档类型。
2. 评测语料：`evals/corpus/`（`task-NN-<slug>.json`）与 `evals/run-evals.mjs` 检查器配套维护；新增/修改后运行 `node evals/run-evals.mjs --self-test` 与 `node --test tools/gate/test/evals-harness.test.mjs`；`verify-all --full` 固定执行 `evals-self-test`。
3. 事故驱动：INCIDENT 复盘/试点缺陷的改进项写入新语料或强化检查器，并在 `tests-evidence`/`CLAUDE.md` 常见错误区沉淀；不得向仓库提交默认评测报告（仅显式 `--out`）。

### 4.6 证据可信度与可见化（v4.1）扩展约定

1. 策略加载：`tools/gate/src/review-policy.ts`（`loadReviewPolicy`/`defaultReviewPolicy`/`policySnapshot`）读取项目 `.sdlc/review-policy.json`（`REVIEW_POLICY_REL`，kit seed，升级不覆盖）；字段级 fail-safe（非法/缺失字段回退默认并写 `warnings`，不静默放行），默认 `sessionIsolation=enforce`、`requireStandardsEvidence=true`、`requireVerificationRuns=true`、`requireManualReview=false`、`junitMetadata=advisory`。新增策略字段须同步默认策略、`policySnapshot` 输出、kit seed、`review submit` 校验、`report` 统计、`docs/user-guide/review-reference.md` 与 `review`/`source-health` 测试。
2. 会话隔离与证据校验：`validateCriticIntegrity`（`tools/gate/src/review.ts`）仅在 `review submit`（单文档与批量）调用，校验 `author_session`/`critic_session`/`isolated`、`standards_checked[]` 规范文件与条款可命中、DELIVERY `verification_runs[]`（`exit_code=0`）与策略要求时的 `manual_review`；`review pack` 只输出 `author_session`/`review_policy`/`integrityInstructions`，不校验、不阻断。新增校验项必须落在 submit 侧并补 `REVIEW-*` 规则与负例测试。
3. 记录哈希链与完整性：审查记录写入 `record_hash`（覆盖除自身外整条记录）与 `prev_record_hash`；`inspectStoredReview` 在 `stage-check` 侧复算，手工改写记录报 `REVIEW-RECORD-TAMPERED`（须重新 `review pack`/`submit`）。改动记录字段须同步哈希覆盖范围与 `review`/`stage-check` 测试。
4. 可见化与降级：`report` 只读聚合（含证据完整性统计与证据缺失覆盖率）；基线保护在无 `.git`、无 HEAD 或基线不可解析时不静默跳过，而在 `notChecked` 显式标注「基线保护未执行/已降级」（`SDLC_BASE_REF` 可覆盖基线）；`EVIDENCE-JUNIT-META`（P1）仅在 `junitMetadata=required` 时阻断。扩展可见化字段须同步 `docs/user-guide/cli-reference.md` §9 与 `report` 测试。
5. G0 与 CI：kit GitHub Actions seed 与 `adapters/ci/gitlab-sdlc-gate.example.yml` 在 G0 校验 kit 漂移；DELIVERY 变更须先解析任务包再执行 `stage-check --phase G5 --task`。改动 kit 受管/seed 文件后须跑 `pwsh -NoProfile -File scripts/verify-kit.ps1` 与 `pwsh -NoProfile -File scripts/test-pack.ps1`。

## 5. 零漂移检查清单

- `node tools/codegen/generate.mjs --check` exit 0（模板/README/SKILL/版本元数据零漂移）。
- `node tools/codegen/check-consistency.mjs` exit 0（契约结构、模板字段、技能引用、版本一致）。
- `node tools/gate/scripts/build.mjs` 后 `node scripts/verify-dist-src.mjs` 与 `pwsh -NoProfile -File scripts/verify-kit.ps1` 通过（dist ↔ kit ↔ src 一致）。
- `node scripts/sync-kit-contracts.mjs --check` 通过（kit 契约镜像 18 个文件与 `contracts/` 一致）；`node tools/gate/scripts/build.mjs` 后 `pwsh -NoProfile -File scripts/verify-kit.ps1` 通过（含 kit 内 bundle 一致）。
- `node scripts/verify-supply-chain.mjs` 通过（版本、SKILL、bundle、隔离、旧流程残留、CHANGELOG 当前版本段、lockfile、无开发机路径/明文私钥）。
- `node scripts/check-docs.mjs` 阻断 0（活动文档存在、相对链接/仓库路径有效、单文件 ≤32KB；CHANGELOG 单独放宽）。
- 证据与护栏：`node --test tools/gate/test/source-health.test.mjs` 通过（含 AGENTS 托管块 ≤6144B、CLAUDE/REVIEW seed 体积与内容、规则 53 条）；`node --test tools/gate/test/opencode-guard.test.mjs` 通过；`node evals/run-evals.mjs --self-test` 通过且 `evals/` 无新增报告文件；docpack 覆盖/压缩测试验证 `TASK-CONTEXT-INCOMPLETE` 与 64KB 软预算。
- 临时目录黑盒：
  - `install.ps1 -Target <临时目录> -Force` 后 `-Check` exit 0，安装记录 `.sdlc-skills-install.json` 含版本/哈希/来源 commit/branch/dirty 且 UTF-8 无替换字符。
  - `install-kit.ps1 -Action init -ProjectRoot <临时目录> -Json` exit 0 且 stdout 为纯 JSON，并带入 `.opencode` guard/权限、`.sdlc/guard-policy.json`、plans/seed、`CLAUDE.md`/`REVIEW.md` 与 CI seed；重复 init exit 2；`-Action check` exit 0；升级修复 replace 漂移并保留 living/seed/managed 自定义、补齐缺失 seed 且不覆盖已有 `.opencode/opencode.json`。
- `node scripts/verify-all.mjs --full`（含 `evals-self-test`）与 `pwsh -NoProfile -File scripts/test-pack.ps1` 全绿；`git status --porcelain` 无临时文件/生成物漂移。

## 6. 相关文档

- 架构与扩展：[architecture.md](architecture.md)
- 贡献流程：[CONTRIBUTING.md](../CONTRIBUTING.md)
- 命令参考：[cli-reference.md](user-guide/cli-reference.md)
- 宿主接入：[adapters/README.md](../adapters/README.md)
- 验证口径：[evals/README.md](../evals/README.md)
