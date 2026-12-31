# 架构与扩展指南（v4.1.0）

> 读完能做什么：理解 v4 的单一事实源、门禁、技能与自动独立 Critic 如何协作，并知道如何新增文档类型、规则、技能与模板。

## 1. 目标与原则

- **单一模式**：不分档、无最小团队与角色配置；一个人或多人搭配任意数量 Agent 均可完成 0→1 交付。
- **交付物不删减**：保留 22 类文档模板（原 21 类交付物不删减 + 新增 TASKLIST 活清单）与 G0–G8 阶段产出要求；大型/多微服务项目可按业务域拆多个需求/设计/任务文档，编号全库唯一并由追溯矩阵与任务清单统一覆盖。
- **结果正确性门禁**：只检查内容、结构、一致性、可测性、可追溯性、API/DB/UIUX 规范、安全与测试证据，不检查角色/签批等流程合规；`stage-check` 核对本阶段交付物当前哈希的独立 Critic 通过记录，作为交付质量证据（TASKLIST 活文档除外）；G5 额外绑定交付证据与实现计划。
- **轻量自动独立 Critic**：技能自动派生只读新上下文审查正确性（初始/复检/级联每轮均新建子会话，不得复用上一轮）；无签名、终审卡、人工派发或轮次状态机；默认每周期 1 轮全量 + 至多 1 次阻断复检（修复引入新阻断可级联 1 次，单周期≤3 次），超限仍阻断须停止上报，不得写通过（细则见 `contracts/review/review.json` 的 `reviewBudget`）；支持 `review pack|submit --files` 批量审查与逐文档写记录。
- **Plan-first 与执行期护栏**：实现前用 `.sdlc/plans/<TASK>.json`（`task-plan/v1`）固定文件清单、步骤、风险/回滚与验证命令并经人类确认；OpenCode guard 在工具执行前阻断受保护路径、敏感读取、TASK §3 生成区篡改、越界写、bugfix 既有测试修改与危险 shell。
- **证据绑定**：G5 审查记录绑定 `delivery-evidence/v1` 规范化哈希（代码 diff/JUnit/计划），`stage-check --phase G5 --task` 校验证据新鲜度、写域、受保护路径与计划一致性。
- **持续评测**：`evals/` 以零依赖 harness 与语料任务回归 Agent 行为配置，`--self-test` 纳入全量验证。
- **人类只触发 skill**：人类提供业务信息与决策；所有脚本、门禁、修复循环由 skill / Agent 执行。
- **零漂移**：契约 → Codegen → 模板/技能/kit 单向生成，禁止手改生成物。

## 2. 总体架构

```text
contracts/  (single source of truth: docs types, section specs, matrix, id patterns,
             api/db/uiux/security, workflow phases, rules, review schema, meta)
   │
   ├── tools/codegen/generate.mjs ──► kit docs/00-governance/templates/*.md (22)
   │                                  kit docs/00-governance/templates/README.md
   │                                  sdlc-*/SKILL.md (16)
   │                                  manifest.yaml / kit-policy.json version sync
   │
   └── tools/gate/src/*.ts ──► tools/gate/scripts/build.mjs
                                └──► single-file bundle sdlc-gate.cjs
                                     └──► sdlc-install/assets/kit/docs/00-governance/scripts/sdlc-gate.cjs
sdlc-install/assets/kit/ + install-kit.ps1 ──► target project (templates, standards,
                                                contracts mirror, gate, manifest, .sdlc/constitution.yaml,
                                                seeds: .opencode guard/permissions, .sdlc/guard-policy.json,
                                                plans/seed templates, CLAUDE.md/REVIEW.md, CI workflow)
evals/run-evals.mjs + evals/corpus/*.json ──► behavior self-test / external agent eval (verify-all --full)
sdlc-*/SKILL.md ──► agent triggers skill ──► plan (.sdlc/plans/<TASK>.json) + active-task
                                              ├──► OpenCode guard hooks (execute.before / create.before / evaluate)
                                              ├──► gate commands (lint/docpack/trace/stage-check/review/change/report)
                                              └──► auto independent Critic (read-only fresh context; single or --files bundle)
```

## 3. 单一事实源与生成链

| 来源 | 生成物/用途 | 生成器 |
|---|---|---|
| `contracts/docs/types.json`、`section-specs.json` | 22 份文档模板（原 21 类 + TASKLIST）、模板索引、SKILL 模板入口 | `tools/codegen/generate.mjs` |
| `tools/codegen/lib/skills-md.mjs` | 16 份 `SKILL.md` | `tools/codegen/generate.mjs` |
| `contracts/meta.json` | `manifest.yaml` 与 `kit-policy.json` 版本号、`templateVersion` | `tools/codegen/generate.mjs` |
| `tools/gate/src/**` | 自包含 `sdlc-gate.cjs`（dist 与 kit 同步） | `tools/gate/scripts/build.mjs` |
| `sdlc-install/assets/kit/**` + `kit-policy.json` | 项目 kit 安装/检查/升级；`.opencode` guard/权限、`.sdlc/guard-policy.json`、`docs/00-governance/plans/`、`docs/00-governance/seed/`、`CLAUDE.md`/`REVIEW.md` 与 CI seed 作为项目 seed | `sdlc-install/scripts/install-kit.ps1` |
| `contracts/rules.json`、`contracts/review/review.json` | 规则注册表（53 条：ID、严重级别、说明，含 `TASK-CONTEXT-INCOMPLETE`）与 Critic 契约（单文档/批量报告 schema、预算、维度） | 人工维护 + `scripts/check-rule-registry.mjs` 校验 |
| `evals/run-evals.mjs` + `evals/corpus/*.json` + `evals/seeds/seeded-kit/` | 行为评测 harness、8 个语料任务与种子夹具；报告仅显式 `--out` 写入 | 人工维护 + `--self-test` / `evals-harness.test.mjs` |

规则：任何口径只改 `contracts/` 或 `tools/` 源码；不得手改模板、`SKILL.md`、kit 内 bundle 或契约副本。

## 4. 门禁模块（`sdlc-gate`）

| 模块 | 命令 | 职责 |
|---|---|---|
| 版本 | `version [--json]` | 输出 pack / kit / 模板版本 |
| 内容规则 | `lint` | 模板结构、编号唯一、占位零容忍、AC 可测、需求分层、API/DB 契约、安全扫描、上游新鲜度；`LINEAGE-ARCHIVE-TRACE` 校验替代/归档/`change-map` 标注，`BASELINE-IMMUTABLE` 按 Git 基线 diff 校验已提交基线文档原地改写（仅 TASKLIST/矩阵活文档与 TC 执行结果/证据回填豁免）与归档原文一致性，`TASKLIST-CONSISTENCY` 校验 `task-list.md`（同目录；含 task-order 顺序/并行/依赖、状态/计数/双向索引与总览+明细分片，拒绝同序任务 `write_scope`/`doc_scope` 重叠）；`CR-IMPACT-SYNC` 校验 CR 全部关联文档影响评估覆盖、显式声明行与 Git 基线实际 diff 自洽（不追溯旧 CR 的后续替代版本）；`TRACE-DIRECTION` 校验结构化引用方向（TASK §2 仅允许上游需求/设计文档，禁止下游/执行/记录文档作上游依赖）；规则共 53 条 |
| 切片 | `docpack build\|refresh\|verify` | TASK §2 引用与 §3 生成区一致性；`slice_focus: focused`（新模板默认，frontmatter `covers_ac`）按任务范围对 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX 做语义投影（仅实现必需内容、去重去噪、紧凑标记 + 头部来源清单，输出 `contextCoverage`/`contextBytesBySource`），软预算 64KB（>64KB `sizeWarning` 提示收窄/拆分），`TASK-CONTEXT-INCOMPLETE` 校验覆盖；无 `slice_focus` 存量保持全量兼容，旧 focused 需 refresh；活动文档未命中时回退归档原路径（旧 TASK 解析归档旧版本切片） |
| 追溯 | `trace` | 矩阵、覆盖检查、引用有效性（CR 目标文档允许活动或归档编号）与 JUnit 证据；同时暴露 `LINEAGE-ARCHIVE-TRACE`、`BASELINE-IMMUTABLE`、`TASKLIST-CONSISTENCY`、`CR-IMPACT-SYNC` 与 `TRACE-DIRECTION` |
| 变更辅助 | `change impact --file <CR>` | 自动计算 CR 目标文档、实际变更文档、引用变更文档的全部活动下游/同级关联文档与 `change-impact` 缺失评估行，输出待评估清单；减少手工检索，不替代语义判断 |
| 阶段 | `stage-check --phase G0..G8` | 阶段产出完整性与正确性核对；`STAGE-OPEN-QUESTIONS` 阻断所有阶段未关闭开放问题；G1–G8 按阶段核对交付物当前哈希的 `.sdlc/reviews` 通过记录（TASKLIST 活文档除外），缺失/过期/阻断即阻断；G3/G5/G6 要求 TASKLIST 存在并 lint（G5 `--task` 在分片校验任务交付与索引引用，G6 聚合全部分片校验有效 AC 开发完成且测试通过/不适用）；G5 `--task` 另校验 `delivery-evidence/v1` 哈希新鲜度（`G5-EVIDENCE-STALE`）、写域/受保护路径（`TASK-SCOPE-DIFF`）、计划合法存在（`TASK-PLAN-MISSING`）与偏差登记（`TASK-PLAN-MISMATCH`） |
| 审查 | `review pack\|submit --file` / `--files` | 自动独立 Critic 的只读评审/复检材料与结果校验（含当前周期 `attempts` 历史）；批量模式 `critic-report-bundle/v1`（`bundle_hash`、`targets[]`）按目标写入 `.sdlc/reviews/<hash16>.json`；DELIVERY 绑定 `evidence_hash` 并保存 `evidence`/`provenance` |
| 观测 | `report [--repo-root <dir>] [--json]` | 只读聚合审查通过率/轮次/finding 分布、TASK 生成区体积、DELIVERY 证据与计划覆盖、受管文档计数与可选 `.sdlc/evals/summary.json`；不写文件、不新增规则或阻断 |

- Gate 按领域拆分为内容规则、docpack、trace、review、evidence、report、阶段检查与 CLI。
- 输出统一含 `ok`、`exitCode`、`findings`（`rule_id`/`severity`/`file`/`line`/`message`）。
- 退出码：`0` 通过；`1` 规则/审查阻断；`2` 环境、参数或版本锁错误；`report` 成功 exit 0（只读、不阻断）、环境错误 exit 2。
- 上下文质量保障：focused 投影保留任务范围全部实现必需 AC/FR/规则/端点/表/页面/约束，`TASK-CONTEXT-INCOMPLETE` 校验覆盖（非法或不存在的 `covers_ac` 亦报错）；超 64KB 须收窄范围或拆分任务，不得删必需上下文；无 `slice_focus` 存量 TASK 保持全量切片兼容，旧 focused 任务须 `docpack refresh`。该保障与 G5 证据绑定（代码/JUnit/计划哈希与 Critic）并行，不替代真实执行证据。

### 4.1 计划与 G5 证据绑定

- `task-plan/v1`：`.sdlc/plans/<TASK>.json` 必填 `schema_version`/`task`/`mode`（`feature`|`bugfix`）/`files`/`steps`/`risks`/`verification`，可选 `new_test_files`；`files` 与 `new_test_files` 须被 TASK `write_scope` 覆盖（文档/证据/任务清单除外）且路径合法；实现前由人类确认，审查后修改计划会使 `evidence_hash` 失效。`sdlc-implement` 开始任务写 `.sdlc/active-task.json`（`task` + 可选 `plan`），完成/失败清理。
- `delivery-evidence/v1`：`review pack` 对 DELIVERY 自动收集证据；Git 仓库取基线 commit（`origin/main`/`main`/`origin/master`/`master`，可用 `SDLC_BASE_REF` 覆盖）到工作区/未跟踪文件的 `changed_files` 与代码/JUnit 文件哈希，非 Git 回退 `mode: "declared"`（DELIVERY `提交范围` + 计划 `files`/`new_test_files` + 证据文件哈希）；含 `plan_path`/`plan_hash`/`plan_files` 与规范化 JSON 的 `evidence_hash`（`sha256:` 前缀）。`review submit` 校验 `report.evidence_hash` 并把 `evidence`/`evidence_hash`/`provenance`（pack/kit/template 版本、安装的 gate bundle sha256、Node 版本、时间戳）写入 `.sdlc/reviews/<hash16>.json`。
- G5 校验（`stage-check --phase G5 --task <TASK>`）：`G5-EVIDENCE-STALE`（记录缺 `evidence_hash` 或与当前证据不一致，旧记录须重新 pack/submit）；`TASK-SCOPE-DIFF`（改动文件超出 TASK `write_scope`/`doc_scope`、触碰 kit 受保护路径或非法路径；允许 `.sdlc/evidence/`、`.sdlc/plans/`、`.sdlc/reviews/`）；`TASK-PLAN-MISSING`（计划缺失/解析失败/结构或路径非法）；`TASK-PLAN-MISMATCH`（实际改动代码文件不在计划 `files`/`new_test_files` 内且未在 DELIVERY §3 偏差与处理中登记）。
- 批量 Critic：`review pack --files <doc1,doc2,...>` 输出 `mode: "bundle"`、`bundle_hash`（按 target 排序的 `{target,target_hash}` 规范化 sha256）、`targets[]`（含内容与标题，DELIVERY 附证据/哈希）与 `critic-report-bundle/v1` 报告模板；`review submit --files ... --report <bundle-report.json>` 校验 `bundle_hash`、`targets[].target_hash`、`evidence_hashes`（可选）、finding 的 `target` 归属与 schema，按目标写入单文档记录（附 `bundle_hash`/`bundle_size`/`bundle_targets`），有阻断 exit 1；复检仍用单文档 `--recheck`。

### 4.2 执行期护栏（OpenCode 优先）

- kit seed `.opencode/plugins/sdlc-guard.js`：零第三方依赖，V2 主路径 `ctx.tool.hook("execute.before")`、`ctx.shell.hook("create.before")`、`ctx.permission.hook("evaluate")`（可用时置 `effect="deny"` + `message`），同一默认导出保留 V1 `server()` → `tool.execute.before` 兜底；违规 `throw new Error` 并把原因与修复方法反馈给模型。
- 默认策略：写拒绝受保护路径（`docs/00-governance/templates/`、`docs/00-governance/scripts/`、`contracts/`、`.sdlc/reviews/`、`.sdlc/evidence/`、`docs/.archive/`）；拒绝敏感文件读写（`.env*` 除 `.env.example`、`secrets/**`、证书/密钥文件等）；拒绝改动 TASK §3 `SDLC:GENERATED` 生成区；有 `.sdlc/active-task.json` 时按计划 `files`/`new_test_files`、TASK `write_scope`/`doc_scope` 与受控 `.sdlc` 目录限制写入（运行期拒绝改写 active-task）；`mode=bugfix` 拒绝修改既有测试文件、仅允许计划 `new_test_files` 中尚不存在的文件；拒绝危险 shell（强推/硬重置/清理、`rm -rf /`、`DROP DATABASE/TABLE`、敏感读取与受保护路径写入等）。无 active-task 时只执行全局护栏。
- `.sdlc/guard-policy.json`：`enabled`、`extraDenyPaths`、`extraDenyShell`、`allowedExternalWriteRoots` 扩展策略；缺失/非法 JSON 回退默认策略保持开启（fail-safe）；`enabled:false` 仅用于紧急排障。`.opencode/opencode.json` 权限 seed 以有序 `permissions` 规则作第二道防线（已有配置升级保留，需人工合并）。Claude Code hooks 为后续可选适配。详见 [adapters/opencode/README.md](../adapters/opencode/README.md)。
- 阶段产出定义在 `contracts/workflow/phases.json`；文档结构与领域约束在 `contracts/docs/*.json` 与领域契约。
- 阶段门禁统一执行 `STAGE-OPEN-QUESTIONS`：任一受治理文档的开放问题表存在未关闭行（状态非明确关闭值或结论为空/待定/占位）即 error exit 1，G0（有文档时）至 G8 均阻断；须先经 `sdlc-grilling` 向用户澄清并回填结论/状态。
- 定稿变更与归档：`docs/.archive/**/*.md` 在 `doc-model` 中单独加载为 `archivedDocs`（不进入活动索引/矩阵/评审），按去掉归档日期前缀后的原相对路径分类；已定稿 PRD/MOD 的模块清单、功能需求清单/验收标准索引视为该版本基线快照，新增模式（不冲突）新建 MOD/FEAT/TD/API/DB/UIUX/TASK 无需回写旧 PRD/MOD（新文档以 `变更来源: CR-...`、CR 新增文档清单、追溯矩阵与任务清单纳入整体追溯，新 FEAT 声明 `所属模块`/`所属总纲`，新 MOD 声明 `所属总纲`）；与既有范围/规则/归属/已实现行为冲突时对受影响 PRD/MOD/FEAT 同等按替代版本处理，新替代文档 frontmatter 含 `version`/`原文档版本`/`变更来源`/`替代文档` 并在变更记录章节放 `change-map` 表；活文档仅 `docs/00-governance/traceability-matrix.md` 与任务清单 `task-list.md`（与任务包同目录；多任务目录含根总览与各目录明细分片）；G6 测试执行可原地回填 TC 结果/证据与执行统计（测试设计变更仍须 CR）。
- 自上而下与 CR 影响同步：下游不得反向改写上游；上游矛盾/缺口须先按 `sdlc-change-request` 发起 CR 并加载对应领域技能修订上游，过上游门禁与独立 Critic 后再同步下游/同级，不得由下游 skill 代写上游。CR 为轻量历史快照：§2 `change-impact` 必须评估全部关联文档；`change impact --file <CR>` 自动按活动文档结构化引用（frontmatter 字段、关系/追溯/任务/测试/发布表、TASK §2 task-refs、同级 FEAT 依赖与归档旧定义映射）计算目标/实际变更/关联文档与缺失评估行；`CR-IMPACT-SYNC` 校验全部关联文档覆盖、变更来源/处置与 Git 基线实际 diff 自洽（`核对无需修改/不适用` 与真实修改冲突即报错），旧 CR 不因后续替代版本继承 `变更来源` 被追溯重算；`BASELINE-IMMUTABLE` 校验已提交基线文档不得原地改写（仅 TASKLIST/矩阵活文档与 TC 执行结果/证据回填豁免）、删除/移走须原样归档且归档内容与基线一致；旧 CR 保持历史快照，后续 CR 可引用/关闭遗留项；已提交但缺 Critic 的存量文档只读补审留证，revise 须走 CR 替代版本。`TRACE-DIRECTION` 校验结构化引用方向：TASK §2 task-refs 仅允许 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX（禁止 TP/TC/TR/BUG/DELIVERY/RELEASE/ITER 等，测试口径引用 FEAT FR/AC，`docpack build/refresh/verify` 同样拒绝反向引用）；其他类型仅校验显式上游声明字段与指定关系表（TD trace-map、FEAT dependency、TC 关联验收标准、BUG 关联需求或用例、RELEASE release-scope），普通目录/对照/证据表格引用不误判；测试执行不得刷新 TASK 迁就 TC 变更；CR/REVIEW/TASKLIST 豁免。
- 拆分粒度：PRD 按业务域/产品线拆分；MOD 按业务能力/限界上下文且只归一个 PRD；FEAT 是可独立验收切片且只属一个 MOD（约 ≤15–20 条 AC、不跨端）；微服务为部署单元，由 TD/ADR 映射 1..N 个 MOD，每服务数据主权不共享表、可有独立 TD/API/DB/ADR；TASK 按功能端到端切片：同一 FEAT 的前后端、迁移与测试同 TASK（同服务 `write_scope` 含前后端，禁按层/端拆）；仅跨独立服务按服务拆并用 `blocked_by` 衔接；超 64KB 先收窄，再按同 FEAT 内聚 AC 子集拆且每片端到端。
- 受管文档子文件夹划分（kit `docs/README.md`）：`docs/requirements/<domain>/[<module>/]`（单域小型 PRD 可在 requirements 根，MOD/FEAT 在域[模块]目录）、`docs/design/<domain>/[<service>/]`（每服务独立 TD/API+OpenAPI/DB/ADR）、`docs/tasks/<domain>/[<service>/]`（小型可平铺根）、`docs/testing/<domain>/[<service>/]`；任务清单 `task-list.md` 与任务包同目录（平铺根 `docs/tasks/task-list.md`；多任务目录根总览+各目录明细分片），追溯矩阵 `docs/00-governance/traceability-matrix.md` 固定根入口；归档镜像 `docs/.archive/<YYYYMMDD>/<原相对路径>`。`contracts/docs/types.json` 的 `pathMatchers` 允许 requirements/design/testing 多级嵌套，`roots`、文件名与编号推导不变；单域小型兼容现有布局，不强制搬迁存量文档。
- 大规模项目分片与归档（kit `docs/README.md`「大规模项目分片与归档策略」）：任务清单明细须与任务包同目录（平铺根 `docs/tasks/task-list.md`，域目录 `docs/tasks/<domain>/[<service>/]task-list.md` 或 `task-list-<scope>.md`，`清单模式: 明细`，第 2 节 task-order 与 blocked_by 一致）；多任务目录/上千任务时根 `docs/tasks/task-list.md` 用 `清单模式: 总览`（四张明细表空）+ §3 `task-list-index` + 各目录明细分片（同一 FEAT 全部 AC 同分片；规则校验同目录、跨分片重复/漏覆盖，G5 `--task` 与 G6 聚合全部明细分片）。追溯矩阵 17 项检查固定根 `docs/00-governance/traceability-matrix.md`，大项目主表可拆至 `docs/00-governance/traceability/<domain>/[<service>/]traceability-matrix.md` 或 `traceability-<scope>.md`（`doc-model` 加载为 `matrixShards`，不进入 22 类文档 lint/rowDefs），根填 `traceability-index`，`trace` 聚合校验 FEAT 恰好一次覆盖与行号。`docs/project/`（ITER/RELEASE）支持年份/版本子目录，`INCIDENT/SECURITY/CR/REVIEW` 支持分组，BUG 支持 `<period>-bugs.md` 周期拆分，RUNBOOK 保持根单例 `ops-runbook.md`，`error-codes.yaml` 单文件不拆分。
- 技能默认前置：需求/设计类技能强制加载并真实执行 `sdlc-grilling` 后才写正式文档；`sdlc-implement` 编码前强制调用 skill 工具加载并真实执行 `sdlc-test-driven-development`；每个技能 `SKILL.md` 列出分阶段必读规范（`docs/standards/<名>-standard.md`，如 implement/TDD 的 `java-backend-coding`、`frontend-coding`、`secure-development`、`testing`），开始前必须实际读取，缺失或未读即停；DELIVERY 逐章自检须含适用编码/安全规范强制条款、偏差与遗留；独立 Critic 必须实际读取适用规范、引用条款核对，未核对不得 pass；所有技能执行上游/上下文门禁，上游不足即停并提示需补充项，补齐后提示已解锁本技能及下游；领域技能遇上游矛盾/缺口须先按 `sdlc-change-request` 发 CR 并加载对应上游领域技能修订、过其门禁与独立 Critic 后再同步本层。

## 5. 技能与自动独立 Critic

- 交付主线技能（全部 `sdlc-` 前缀）：
  - `sdlc-grilling`、`sdlc-to-requirements`、`sdlc-to-tech-design`、`sdlc-to-api`、`sdlc-to-database`、`sdlc-to-uiux`
  - `sdlc-to-tasks`、`sdlc-implement`、`sdlc-test-driven-development`、`sdlc-to-testing`、`sdlc-test-execution`
  - `sdlc-to-release`、`sdlc-to-operations`
- 支撑技能：`sdlc-change-request`、`sdlc-governance`、`sdlc-install`。

每个技能的固定工作方式（由 Codegen 注入 `SKILL.md`）：

1. 人类触发 skill，提供业务信息、上游文档与决策。
2. 技能按 `docs/standards/AGENTS.md` 映射只读适用规范与章节（不整篇加载；缺失或未读适用章节即停），读取模板/契约，起草或修改文档与代码，并运行对应 gate 命令记录真实退出码。
   - 实现类任务先写 `.sdlc/plans/<TASK>.json` 并经人类确认，开始实现写 `.sdlc/active-task.json`、结束清理；上下文经济另由精简 kit `AGENTS.md` 托管块、`CLAUDE.md`（项目入口与常见错误 seed）和 `REVIEW.md`（PR 审查策略 seed）支撑；模板仅补章节指引，不改 H2 与必填表列。
3. 技能先跑适用机器门禁至零 error，再自动调用 `review pack --file <文档>`（复检为 `--recheck`；变更集批量可用 `review pack --files <doc1,doc2,...>`）输出只读审查材料，并派生全新上下文的只读 Critic 子会话（复检/级联同样必须新建子会话，不得复用上一轮）。
   - Critic 只审查正确性并输出 `critic-report.json`（`critic-report/v1`，批量用 `critic-report-bundle/v1`）；首轮一次列全全部 blocker/major findings；DELIVERY 审查必须绑定 `evidence_hash`。
4. 技能调用 `review submit --file <文档> --report <critic-report.json>`（批量 `review submit --files ... --report <bundle-report.json>`）校验并记录到 `.sdlc/reviews/`（含当前周期 `attempts` 历史；DELIVERY 附 `evidence`/`evidence_hash`，记录附 `provenance`，批量逐文档写入并附 `bundle_hash`）。
   - 阻断 findings 修复后重新门禁，并用 `review pack --recheck` 复检；默认每周期 1 轮全量 + 至多 1 次阻断复检，原阻断全关但修复引入新阻断可级联 1 次（单周期≤3 次）；无效提交不计数；预算用尽仍阻断须停止并如实上报，不得写通过。
5. 技能在交付说明或响应中列出改动文件、执行命令与退出码、证据路径、遗留问题与未验证范围。

Critic 最小契约：

- 报告使用 `critic-report/v1`：`schema_version`、`target`、`target_hash`、`verdict`、`findings`；DELIVERY 另需 `evidence_hash`。
- 批量报告使用 `critic-report-bundle/v1`：`schema_version`、`bundle_hash`、`verdict`、`findings`（每条 finding 必填 `target` 且须属于 `targets[]`），可选 `targets` 与 `evidence_hashes`。
- finding 含 `severity`（blocker/major/minor）、`summary`、`evidence`、`suggestion`，可附 `dimension` 与 `location`。
- 存在 blocker/major 时 `verdict=revise`；无阻断时为 `pass`。
- Critic 不修改文件，不复用作者自检结论作为通过依据；无签名、卡片、人工派发或轮次状态机；预算计数只记录有效提交历史用于审计，不作放行依据。
- `report --repo-root . --json` 只读输出审查/证据/计划/TASK 体积与文档统计，不含审批、角色或流程状态机，不写文件、不阻断。

## 6. 交付物与阶段产出

- 22 类文档（原 21 类交付物不删减 + 新增 TASKLIST 活清单）：
  - PRD、MOD、FEAT、TD、ADR、API、DB、UIUX、TASKLIST、TASK、DELIVERY、TP、TC。
  - TR、BUG、ITER、RELEASE、RUNBOOK、INCIDENT、SECURITY、CR、REVIEW（合计 22 类）。
- 模板与索引在 kit `docs/00-governance/templates/`（22 份）；任务清单 `task-list.md`（与任务包同目录）为 TASKLIST 活文档，按模板列出 `task-order` 执行顺序/并行调度、进度总览、全部有效 AC 开发/测试状态与自下而上任务索引（TASK→AC→FR→FEAT→MOD）。
- 文档正面字段只保留 `code`（适用类型）、`version`、`title`、`template_version` 与领域关联字段；不含状态机、作者/评审/签发块；替代版本另含 `原文档版本`/`变更来源`/`替代文档` 并在变更记录章节使用 `change-map` 表。
- G0–G8 产出与 `contracts/workflow/phases.json` 一致：
  - G0：kit 与 `.sdlc/constitution.yaml`；G1：PRD/MOD/FEAT；G2：TD/ADR（按需 API/DB/UIUX）。
  - G3：TP/TC/TASK/TASKLIST；G4：TASK 就绪；G5：代码/测试/DELIVERY/JUnit/Critic 结果（TASKLIST 存在且 `--task` 校验交付、实现计划 `.sdlc/plans/<TASK>.json`、`delivery-evidence/v1` 证据哈希、写域/受保护路径与偏差登记）。
  - G6：TR/BUG/全量 JUnit/回归记录（TASKLIST 全部有效 AC 开发完成且测试通过/不适用）；G7：RELEASE/ITER/RUNBOOK（按需 SECURITY，回滚方案含可执行命令与演练证据）；G8：REVIEW 复盘记录/上线验证/改进项（按需 INCIDENT/CR，改进项承接 CR/FEAT/BUG/规范/TC/评测用例）。
  - G1–G8 `stage-check` 均核对本阶段交付物（TASKLIST 活文档除外）的 `.sdlc/reviews` 独立 Critic 通过记录，缺失/过期/阻断即阻断。
- kit 非受管 seed（不进入 22 类文档校验）：`docs/00-governance/plans/`、`docs/00-governance/seed/`、`CLAUDE.md`、`REVIEW.md`、`.opencode/`、`.sdlc/guard-policy.json`、`sdlc-install/assets/kit/.github/workflows/sdlc-gate.yml`。
- 研发规范：kit `docs/standards/` 保留 17 份工程规范与 `AGENTS.md` 选读索引，聚焦工程质量与交付要求，去除角色、审批、例外与流程强制表述。

## 7. 已删除机制

v4 彻底删除（不留可选开关）：

- 角色/团队与权限：R1–R10 权限表、角色注册表、公钥/签名、非作者分离、最小团队检查、角色 playbook 与角色技能包。
- 签批与流程编排：文档签批、终审卡、审批载荷/签名、评审轮次状态机、交接单、Run Lease、人工派发 Critic、阶段人工决策节点。
- 例外与审计：例外登记与签名、审计事件链/外部锚点、返工率/度量与基线、试点/推广证据、可读性试点。
- 旧配置与命令：
  - `governance-seeds` 配置模板（成员/执行器/引擎配置）、7 个旧 `.ps1` 包装脚本、`sdlc-context.cjs`。
  - 旧 CLI 命令：`approve`、`review-card*`、`review-self`、`review-prepare`、`context`、`exec` 等。
  - 其余已删除命令清单见 `docs/user-guide/cli-reference.md` §11。
- 流程合规类规则与流程字段已从 `contracts/` 与模板中移除；v4.1 证据可信度与可见化机制（策略、记录哈希链、基线降级、G0 kit 漂移）见 [maintainers.md](maintainers.md) §4.6，变更记录见 [CHANGELOG.md](../CHANGELOG.md)。

## 8. 扩展指南

### 8.1 新增/调整文档类型

1. 编辑 `contracts/docs/types.json`（类型键、模板名、roots、filePattern、requiredFields、h2、tables 等）。
   - 在 `contracts/docs/section-specs.json` 补充每节 purpose/required_fields/must_include/validation_rules。
2. 如涉及编号，更新 `contracts/conventions/id-patterns.json`；如涉及追溯矩阵，更新 `contracts/docs/matrix.json`。
3. 运行 `node tools/codegen/generate.mjs` 重新生成模板与模板索引；`tools/codegen/lib/templates.mjs` 中的示例文案/落位按需调整（保持无流程术语；TASK 模板 frontmatter 保持 `covers_ac` 示例与 focused compact 说明，不改 H2/表列）。
4. 运行 `node tools/codegen/generate.mjs --check` 与 `node tools/codegen/check-consistency.mjs` 确认零漂移与结构一致。
   - 调整目录匹配时保持 `docs/requirements`、`docs/design`、`docs/testing` 支持域/服务/模块多层嵌套，任务清单与任务包同目录（多任务目录根总览+明细分片），并同步 kit `docs/README.md`、规范与 `lint-rules`/`source-health`/`sharding` 测试；项目级/类型目录平铺类型保持原契约。

### 8.2 新增/修改规则

1. 在 `tools/gate/src/rules/*.ts` 或 `tools/gate/src/evidence.ts`/`stage.ts` 实现或修改规则逻辑（如 `lineage.ts`、`tasklist.ts`、`cr-impact.ts`、`direction.ts`、`evidence.ts` 的 G5 证据/计划/写域校验、`report.ts` 观测、docpack 的 `TASK-CONTEXT-INCOMPLETE` 覆盖校验），并在 `contracts/rules.json` 登记规则 ID、严重级别、说明（当前 53 条：P0 43 / P1 10）。
   - `scripts/check-rule-registry.mjs` 校验规则注册与引擎发射一致。
2. 补充行为测试（正例不误报、反例命中目标 `rule_id`）；上下文投影/覆盖规则变更须同步模板/技能/CLI 文档与覆盖测试；避免恢复仅检查流程合规的规则。
3. 重新构建：`node tools/gate/scripts/build.mjs`（同步更新 kit 内 `sdlc-gate.cjs`）。
4. 运行类型检查与验证脚本（见 `docs/maintainers.md`）。

### 8.3 新增/修改技能

1. 在 `manifest.yaml` 的 `skills:` 下登记技能名（`sdlc-` 前缀）；`tools/codegen/generate.mjs` 当前校验技能数为 16，新增时同步调整 Codegen 与校验脚本。
2. 在 `tools/codegen/lib/skills-md.mjs` 补充技能定义（描述、输入、输出、门禁命令；`sdlc-to-tasks` 填 `covers_ac` 并清零 `TASK-CONTEXT-INCOMPLETE`，`sdlc-implement` 默认只读 §3 compact 上下文、缺信息按 §2 追读），不要手改 `sdlc-*/SKILL.md`。
3. 运行 `node tools/codegen/generate.mjs` 与 `--check`。

### 8.4 新增/调整 kit 文件

1. 动态生成物（模板、`SKILL.md`、版本元数据）改 `contracts/` 或 Codegen 源码；静态质量资产（规范、模板辅助文件）放在 `sdlc-install/assets/kit/`。
2. 同步更新 `sdlc-install/assets/kit-policy.json` 的 `replacePrefixes`、`livingFiles`、`managedBlockFiles`，确保已删除文件不再出现在策略中；未列入 replace/living/managed 的 kit 文件均为 seed（首次安装归项目、升级保留已有、缺失补齐：`.opencode/`、`.sdlc/guard-policy.json`、`docs/00-governance/plans|seed/`、`CLAUDE.md`、`REVIEW.md`、CI seed、kit 内 `README.md`/`docs/README.md`）。
3. 修改 `AGENTS.md` 托管块须保持现有标记与 `PROJECT:CUSTOM` 块，并满足 source-health 的 ≤6144B（UTF-8）上限。
4. 运行 `node scripts/sync-kit-contracts.mjs --check`、`pwsh -NoProfile -File scripts/verify-kit.ps1` 与 `node tools/codegen/generate.mjs --check`。

### 8.5 构建与验证命令

```powershell
node tools/codegen/generate.mjs
node tools/codegen/generate.mjs --check
node tools/codegen/check-consistency.mjs
node tools/gate/scripts/build.mjs
node scripts/sync-kit-contracts.mjs --check
node evals/run-evals.mjs --self-test
node scripts/verify-all.mjs
pwsh scripts/verify-kit.ps1
```

说明：验证脚本按 v4 行为测试运行；`verify-all --full` 含 `evals-self-test`；完整维护清单与测试布局见 [maintainers.md](maintainers.md)。

### 8.6 维护 evals 语料

1. 语料位于 `evals/corpus/`（`task-NN-<slug>.json`，至少 8 个场景类别），检查器与阈值/超时/报告格式由 `evals/run-evals.mjs` 实现；新增或修改后运行 `node evals/run-evals.mjs --self-test` 与 `node --test tools/gate/test/evals-harness.test.mjs`。
2. 真实事故/缺陷复盘（INCIDENT）与试点偏差沉淀为新的或强化的语料任务，按 `evals/README.md` 外部 Agent 协议运行；报告不默认写入仓库（仅显式 `--out <path>`），CI 默认只跑无模型自检。
