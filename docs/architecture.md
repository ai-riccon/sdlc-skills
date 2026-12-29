# 架构与扩展指南（v4.0）

> 读完能做什么：理解 v4 的单一事实源、门禁、技能与自动独立 Critic 如何协作，并知道如何新增文档类型、规则、技能与模板。

## 1. 目标与原则

- **单一模式**：不分档、无最小团队与角色配置；一个人或多人搭配任意数量 Agent 均可完成 0→1 交付。
- **交付物不删减**：保留 22 类文档模板（原 21 类交付物不删减 + 新增 TASKLIST 活清单）与 G0–G8 阶段产出要求；大型/多微服务项目可按业务域拆多个需求/设计/任务文档，编号全库唯一并由追溯矩阵与任务清单统一覆盖。
- **结果正确性门禁**：只检查内容、结构、一致性、可测性、可追溯性、API/DB/UIUX 规范、安全与测试证据，不检查角色/签批等流程合规；`stage-check` 核对本阶段交付物当前哈希的独立 Critic 通过记录，作为交付质量证据（TASKLIST 活文档除外）。
- **轻量自动独立 Critic**：技能自动派生只读新上下文审查正确性（初始/复检/级联每轮均新建 Critic 子会话，不得复用上一轮上下文）；无签名、终审卡、人工派发或轮次状态机；自动审查默认每审查周期 1 轮全量 + 至多 1 次阻断复检（原阻断全关但修复引入新阻断可级联 1 次，单周期≤3 次），超限仍阻断须停止上报，不得写通过（细则见 `contracts/review/review.json` 的 `reviewBudget`）。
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
                                                contracts mirror, gate, manifest, .sdlc/constitution.yaml)
sdlc-*/SKILL.md ──► agent triggers skill ──► gate commands (lint/docpack/trace/stage-check/review)
                                              └──► auto independent Critic (read-only fresh context)
```

## 3. 单一事实源与生成链

| 来源 | 生成物/用途 | 生成器 |
|---|---|---|
| `contracts/docs/types.json`、`section-specs.json` | 22 份文档模板（原 21 类 + TASKLIST）、模板索引、SKILL 模板入口 | `tools/codegen/generate.mjs` |
| `tools/codegen/lib/skills-md.mjs` | 16 份 `SKILL.md` | `tools/codegen/generate.mjs` |
| `contracts/meta.json` | `manifest.yaml` 与 `kit-policy.json` 版本号、`templateVersion` | `tools/codegen/generate.mjs` |
| `tools/gate/src/**` | 自包含 `sdlc-gate.cjs`（dist 与 kit 同步） | `tools/gate/scripts/build.mjs` |
| `sdlc-install/assets/kit/**` + `kit-policy.json` | 项目 kit 安装/检查/升级 | `sdlc-install/scripts/install-kit.ps1` |
| `contracts/rules.json` | 规则注册表（ID、严重级别、说明） | 人工维护 + `scripts/check-rule-registry.mjs` 校验 |

规则：任何口径只改 `contracts/` 或 `tools/` 源码；不得手改模板、`SKILL.md`、kit 内 bundle 或契约副本。

## 4. 门禁模块（`sdlc-gate`）

| 模块 | 命令 | 职责 |
|---|---|---|
| 版本 | `version [--json]` | 输出 pack / kit / 模板版本 |
| 内容规则 | `lint` | 模板结构、编号唯一、占位零容忍、AC 可测、需求分层、API/DB 契约、安全扫描、上游新鲜度；`LINEAGE-ARCHIVE-TRACE` 校验替代/归档/`change-map` 标注，`BASELINE-IMMUTABLE` 按 Git 基线与工作区/分支 diff 校验已提交基线文档原地改写（仅 TASKLIST/矩阵活文档豁免）与归档原文一致性，`TASKLIST-CONSISTENCY` 校验任务清单 `task-list.md`（与任务包同目录；含 task-order 执行顺序/并行/依赖顺序、状态/计数/双向索引与多任务目录总览+明细分片）；`CR-IMPACT-SYNC` 校验 CR 全部关联文档影响评估覆盖、显式声明行与 Git 基线实际 diff 自洽（不追溯旧 CR 的后续替代版本）；`TRACE-DIRECTION` 校验结构化引用方向（TASK §2 仅允许上游需求/设计文档，禁止下游/执行/记录文档作上游依赖） |
| 切片 | `docpack build\|refresh\|verify` | TASK §2 引用与 §3 生成区切片一致性；TASK 设置 `slice_focus: focused`（新模板默认）时按任务范围聚焦裁剪 UIUX/API/DB 无关页面/接口/表与条目，保留通用规则/任务关联内容/跨模块约束并输出 generatedBytes（>200KB 提示收窄或拆分）；存量 TASK 无该字段保持全量切片兼容旧基线；活动文档未命中时回退归档文档原相对路径（旧 TASK §2 原定位解析归档旧版本切片） |
| 追溯 | `trace` | 矩阵、覆盖检查、引用有效性（CR 目标文档允许活动或归档编号）与 JUnit 证据；同时暴露 `LINEAGE-ARCHIVE-TRACE`、`BASELINE-IMMUTABLE`、`TASKLIST-CONSISTENCY`、`CR-IMPACT-SYNC` 与 `TRACE-DIRECTION` |
| 变更辅助 | `change impact --file <CR>` | 自动计算 CR 目标文档、实际变更文档、引用变更文档的全部活动下游/同级关联文档与 `change-impact` 缺失评估行，输出待评估清单；减少手工检索，不替代语义判断 |
| 阶段 | `stage-check --phase G0..G8` | 阶段产出完整性与正确性核对；`STAGE-OPEN-QUESTIONS` 阻断所有阶段未关闭开放问题；G1–G8 按阶段核对本阶段交付物（G1 PRD/MOD/FEAT；G2 TD/ADR/API/DB/UIUX；G3 TP/TC/TASK；G4 TASK；G5 DELIVERY；G6 TR/BUG；G7 RELEASE/ITER/RUNBOOK/SECURITY；G8 REVIEW/INCIDENT/CR；TASKLIST 活文档除外）的 `.sdlc/reviews` 通过记录，缺失/过期/阻断即阻断；G3/G5/G6 要求 TASKLIST 存在并 lint（G5 `--task` 在任一分片校验该任务交付与任务索引/清单引用，G6 聚合全部明细分片校验全部有效 AC 开发完成且测试通过/不适用） |
| 审查 | `review pack [--recheck]` / `review submit` | 自动独立 Critic 的只读评审/复检材料与结果校验（含当前周期 `attempts` 历史） |

- Gate 按领域拆分为内容规则、docpack、trace、review、阶段检查与 CLI。
- 输出统一含 `ok`、`exitCode`、`findings`（`rule_id`/`severity`/`file`/`line`/`message`）。
- 退出码：`0` 通过；`1` 规则/审查阻断；`2` 环境、参数或版本锁错误。
- 阶段产出定义在 `contracts/workflow/phases.json`；文档结构与领域约束在 `contracts/docs/*.json` 与领域契约。
- 阶段门禁统一执行 `STAGE-OPEN-QUESTIONS`：任一受治理文档的开放问题表存在未关闭行（状态非明确关闭值或结论为空/待定/占位）即 error exit 1，G0（有文档时）至 G8 均阻断；须先经 `sdlc-grilling` 向用户澄清并回填结论/状态。
- 定稿变更与归档：`docs/.archive/**/*.md` 在 `doc-model` 中单独加载为 `archivedDocs`（不进入活动 `docs`/行定义/编号索引/矩阵/评审），按去掉归档日期前缀后的原相对路径分类；已定稿 PRD/MOD 的模块清单、功能需求清单/验收标准索引视为该版本基线快照，新增模式（不冲突）新建 MOD/FEAT/TD/API/DB/UIUX/TASK 无需回写旧 PRD/MOD（新文档以 `变更来源: CR-...`、CR 新增文档清单、追溯矩阵与任务清单纳入整体追溯，新 FEAT 声明 `所属模块`/`所属总纲`，新 MOD 声明 `所属总纲`）；与既有范围/规则/归属/已实现行为冲突时对受影响 PRD/MOD/FEAT 同等按替代版本处理，新替代文档 frontmatter 含 `version`/`原文档版本`/`变更来源`/`替代文档` 并在变更记录章节放 `change-map` 表；活文档仅 `docs/00-governance/traceability-matrix.md` 与任务清单 `task-list.md`（与任务包同目录；多任务目录含根总览与各目录明细分片）。
- 自上而下与 CR 影响同步：下游不得反向改写上游；下游发现上游矛盾/缺口须先按 `sdlc-change-request` 发起 CR，并加载对应领域技能（`sdlc-to-requirements`/`sdlc-to-tech-design`/`sdlc-to-api`/`sdlc-to-database`/`sdlc-to-uiux`）修订上游，过上游门禁与独立 Critic 后再同步下游/同级，不得由下游 skill 直接代写上游。CR 采用轻量历史快照流程：§2 `change-impact` 必须评估全部关联文档（目标/实际变更文档与全部下游/同级引用方）；`change impact --file <CR>` 自动按活动文档结构化引用（frontmatter 字段、关系/追溯/任务/测试/发布表、TASK §2 task-refs；含同级 FEAT 依赖与归档旧定义映射）计算目标文档、实际变更文档、全部被引用关联文档与缺失评估行，供补齐关系/处置/依据；`CR-IMPACT-SYNC` 校验全部关联文档覆盖、变更来源/处置与 Git 基线实际 diff 自洽（`核对无需修改/不适用` 与真实修改冲突即报错），旧 CR 不因后续替代版本继承 `变更来源` 被追溯重算；`BASELINE-IMMUTABLE` 校验已提交基线文档不得原地改写（仅 TASKLIST/矩阵活文档豁免）、删除/移走须原样归档且归档内容与基线一致。旧 CR 保持历史快照，后续 CR 可引用/关闭旧 CR 遗留项；已提交但缺 Critic 的存量文档只读补审留证，revise 须走 CR 替代版本而非原地修复。`TRACE-DIRECTION` 按允许上游类型集合校验引用方向，防止下游/执行/记录文档成为上游依赖或任务切片：TASK §2 task-refs 仅允许 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX（禁止 TP/TC/TR/BUG/DELIVERY/RELEASE/ITER 等，测试口径引用 FEAT FR/AC，`docpack build/refresh/verify` 同样拒绝反向引用）；其他类型仅校验显式上游声明字段（所属总纲/所属模块/对应需求/所属技术方案/关联技术方案/关联接口项/任务包等）与指定关系表（TD trace-map、FEAT dependency、TC test-cases 关联验收标准、BUG bug-list 关联需求或用例、RELEASE release-scope），普通目录/对照/证据表格引用不误判；测试执行不得刷新 TASK 迁就 TC 变更；CR/REVIEW/TASKLIST 豁免。
- 拆分粒度：PRD 按业务域/产品线拆分；MOD 按业务能力/限界上下文且只归一个 PRD（`所属总纲`）；FEAT 是可独立验收切片且只属一个 MOD（建议约 ≤15–20 条 AC、不跨多端/多服务）；微服务为部署单元，由 TD/ADR 映射 1..N 个 MOD，不按技术层拆 MOD；每个可独立部署服务可有独立 TD/API/DB/ADR，每服务数据主权不共享表；TASK 是可独立实现/测试/验证的垂直切片，通常只覆盖一个微服务/部署单元/模块的 `write_scope`，跨服务拆多个 TASK 用 `blocked_by` 与集成验证任务衔接。
- 受管文档子文件夹划分（kit `docs/README.md`）：`docs/requirements/<domain>/[<module>/]`（单域小型 PRD 可在 requirements 根，PRD 可嵌套子产品，MOD/FEAT 在域[模块]目录）、`docs/design/<domain>/[<service>/]`（每服务独立 TD/API+OpenAPI/DB/ADR 分服务目录）、`docs/tasks/<domain>/[<service>/]`（单域单服务小型可平铺根）、`docs/testing/<domain>/[<service>/]`（TP/TC/TR/BUG 按域/服务分组）；任务清单 `task-list.md` 与任务包同目录（平铺根为 `docs/tasks/task-list.md`；多任务目录根总览+各目录明细分片），追溯矩阵 `docs/00-governance/traceability-matrix.md` 固定根入口；归档镜像 `docs/.archive/<YYYYMMDD>/<原相对路径>`（含子目录）。`contracts/docs/types.json` 的 `pathMatchers` 允许 requirements/design/testing 多级嵌套，`roots`、文件名与编号推导不变；单域小型项目兼容现有布局，不强制搬迁存量文档。
- 大规模项目分片与归档（kit `docs/README.md`「大规模项目分片与归档策略」）：任务清单明细须与任务包同目录（平铺根 `docs/tasks/task-list.md`，域目录 `docs/tasks/<domain>/[<service>/]task-list.md` 或 `task-list-<scope>.md`，`清单模式: 明细`，第 2 节 task-order 执行顺序/并行调度与 blocked_by 一致）；多个任务目录/上千任务时根 `docs/tasks/task-list.md` 用 `清单模式: 总览`（task-order/task-progress/task-checklist/task-index 空表）+ §3 `task-list-index` 索引 + 各目录明细分片（同一 FEAT 全部 AC 同分片；规则校验同目录、跨分片重复/漏覆盖，G5 `--task` 与 G6 聚合全部明细分片）。追溯矩阵 17 项检查固定根 `docs/00-governance/traceability-matrix.md`，大项目主表可拆至 `docs/00-governance/traceability/<domain>/[<service>/]traceability-matrix.md` 或 `traceability-<scope>.md`（`doc-model` 单独加载为 `matrixShards`，不进入 22 类文档 lint/rowDefs），根增加 `traceability-index` 索引，`trace` 聚合根+分片校验 FEAT 恰好一次覆盖并指向实际矩阵/分片行号。`docs/project/`（ITER/RELEASE）支持年份/版本可选子目录，`INCIDENT/SECURITY/CR/REVIEW` 支持年份/迭代/发布分组，BUG 支持 `<period>-bugs.md` 周期拆分，RUNBOOK 保持根单例 `ops-runbook.md`，`docs/00-governance/error-codes.yaml` 项目级单文件不拆分。
- 技能默认前置：需求/设计类技能强制加载并真实执行 `sdlc-grilling` 后才写正式文档；`sdlc-implement` 编码前强制调用 skill 工具加载并真实执行 `sdlc-test-driven-development`；每个技能 `SKILL.md` 列出分阶段必读规范（`docs/standards/<名>-standard.md`，如 implement/TDD 的 `java-backend-coding`、`frontend-coding`、`secure-development`、`testing`），开始前必须实际读取，缺失或未读即停；DELIVERY 逐章自检须含适用编码/安全规范强制条款、偏差与遗留；独立 Critic 必须实际读取适用规范、引用条款核对，未核对不得 pass；所有技能执行上游/上下文门禁，上游不足即停止并提示需补充项，上游补齐后提示已解锁本技能及下游操作；领域技能发现上游矛盾/缺口时不得直接改上游或代写，须先按 `sdlc-change-request` 发起 CR 并加载对应上游领域技能修订、过其门禁与独立 Critic 后再同步本层。

## 5. 技能与自动独立 Critic

- 交付主线技能（全部 `sdlc-` 前缀）：
  - `sdlc-grilling`、`sdlc-to-requirements`、`sdlc-to-tech-design`、`sdlc-to-api`、`sdlc-to-database`、`sdlc-to-uiux`
  - `sdlc-to-tasks`、`sdlc-implement`、`sdlc-test-driven-development`、`sdlc-to-testing`、`sdlc-test-execution`
  - `sdlc-to-release`、`sdlc-to-operations`
- 支撑技能：`sdlc-change-request`、`sdlc-governance`、`sdlc-install`。

每个技能的固定工作方式（由 Codegen 注入 `SKILL.md`）：

1. 人类触发 skill，提供业务信息、上游文档与决策。
2. 技能读取模板/规范/契约，起草或修改文档与代码，并运行对应 gate 命令记录真实退出码。
3. 技能先跑适用机器门禁至零 error，再自动调用 `review pack --file <文档>`（复检为 `--recheck`）输出只读审查材料，并派生全新上下文的只读 Critic 子会话（复检/级联同样必须新建子会话，不得复用上一轮）。
   - Critic 只审查正确性并输出 `critic-report.json`（`critic-report/v1`）；首轮一次列全全部 blocker/major findings。
4. 技能调用 `review submit --file <文档> --report <critic-report.json>` 校验并记录到 `.sdlc/reviews/`（含当前周期 `attempts` 历史）。
   - 阻断 findings 修复后重新门禁，并用 `review pack --recheck` 复检；默认每周期 1 轮全量 + 至多 1 次阻断复检，原阻断全关但修复引入新阻断可级联 1 次（单周期≤3 次）；无效提交不计数；预算用尽仍阻断须停止并如实上报，不得写通过。
5. 技能在交付说明或响应中列出改动文件、执行命令与退出码、证据路径、遗留问题与未验证范围。

Critic 最小契约：

- 报告使用 `critic-report/v1`：`schema_version`、`target`、`target_hash`、`verdict`、`findings`。
- finding 含 `severity`（blocker/major/minor）、`summary`、`evidence`、`suggestion`，可附 `dimension` 与 `location`。
- 存在 blocker/major 时 `verdict=revise`；无阻断时为 `pass`。
- Critic 不修改文件，不复用作者自检结论作为通过依据；无签名、卡片、人工派发或轮次状态机；预算计数只记录有效提交历史用于审计，不作放行依据。

## 6. 交付物与阶段产出

- 22 类文档（原 21 类交付物不删减 + 新增 TASKLIST 活清单）：
  - PRD、MOD、FEAT、TD、ADR、API、DB、UIUX、TASKLIST、TASK、DELIVERY、TP、TC。
  - TR、BUG、ITER、RELEASE、RUNBOOK、INCIDENT、SECURITY、CR、REVIEW（合计 22 类）。
- 模板与索引在 kit `docs/00-governance/templates/`（22 份）；任务清单 `task-list.md`（与任务包同目录）为 TASKLIST 活文档，按模板第 2 节列出执行顺序/并行调度（供开发调度 Agent）、第 3 节进度总览、第 4 节全部有效 AC 开发/测试状态与第 5 节自下而上任务索引（TASK→AC→FR→FEAT→MOD）。
- 文档正面字段只保留 `code`（适用类型）、`version`、`title`、`template_version` 与领域关联字段；不含状态机、作者/评审/签发块；替代版本另含 `原文档版本`/`变更来源`/`替代文档` 并在变更记录章节使用 `change-map` 表。
- G0–G8 产出与 `contracts/workflow/phases.json` 一致：
  - G0：kit 与 `.sdlc/constitution.yaml`；G1：PRD/MOD/FEAT；G2：TD/ADR（按需 API/DB/UIUX）。
  - G3：TP/TC/TASK/TASKLIST；G4：TASK 就绪；G5：代码/测试/DELIVERY/JUnit/Critic 结果（TASKLIST 存在且 `--task` 校验交付）。
  - G6：TR/BUG/全量 JUnit/回归记录（TASKLIST 全部有效 AC 开发完成且测试通过/不适用）；G7：RELEASE/ITER/RUNBOOK（按需 SECURITY）。
  - G8：REVIEW 复盘记录/上线验证/改进项（按需 INCIDENT/CR）。
  - G1–G8 `stage-check` 均核对本阶段交付物（TASKLIST 活文档除外）的 `.sdlc/reviews` 独立 Critic 通过记录，缺失/过期/阻断即阻断。
- 研发规范：kit `docs/standards/` 保留 17 份工程规范与 `AGENTS.md` 选读索引，聚焦工程质量与交付要求，去除角色、审批、例外与流程强制表述。

## 7. 已删除机制

v4 彻底删除（不留可选开关）：

- 角色/团队与权限：R1–R10 权限表、角色注册表、公钥/签名、非作者分离、最小团队检查、角色 playbook 与角色技能包。
- 签批与流程编排：文档签批、终审卡、审批载荷/签名、评审轮次状态机、交接单、Run Lease、人工派发 Critic、阶段人工决策节点。
- 例外与审计：例外登记与签名、审计事件链/外部锚点、返工率/度量与基线、试点/推广证据、可读性试点。
- 旧配置与命令：
  - `governance-seeds` 配置模板（成员/执行器/引擎配置）、7 个旧 `.ps1` 包装脚本、`sdlc-context.cjs`。
  - 旧 CLI 命令：`approve`、`review-card*`、`review-self`、`review-prepare`、`context`、`exec` 等。
  - 其余已删除命令清单见 `docs/user-guide/cli-reference.md` §10。
- 仅检查流程合规的规则与流程字段已从 `contracts/` 与模板中移除；v4.0.0 破坏性变更记录见 [CHANGELOG.md](../CHANGELOG.md)。

## 8. 扩展指南

### 8.1 新增/调整文档类型

1. 编辑 `contracts/docs/types.json`（类型键、模板名、roots、filePattern、requiredFields、h2、tables 等）。
   - 在 `contracts/docs/section-specs.json` 补充每节 purpose/required_fields/must_include/validation_rules。
2. 如涉及编号，更新 `contracts/conventions/id-patterns.json`；如涉及追溯矩阵，更新 `contracts/docs/matrix.json`。
3. 运行 `node tools/codegen/generate.mjs` 重新生成模板与模板索引；`tools/codegen/lib/templates.mjs` 中的示例文案/落位按需调整（保持无流程术语）。
4. 运行 `node tools/codegen/generate.mjs --check` 与 `node tools/codegen/check-consistency.mjs` 确认零漂移与结构一致。
   - 调整目录匹配时保持 `docs/requirements`、`docs/design`、`docs/testing` 支持域/服务/模块多层嵌套，任务清单与任务包同目录（多任务目录根总览+明细分片），并同步 kit `docs/README.md`、规范与 `lint-rules`/`source-health`/`sharding` 测试；项目级/类型目录平铺类型保持原契约。

### 8.2 新增/修改规则

1. 在 `tools/gate/src/rules/*.ts` 实现或修改规则逻辑（如 `lineage.ts`、`tasklist.ts`、`cr-impact.ts`、`direction.ts`），并在 `contracts/rules.json` 登记规则 ID、严重级别、说明（当前 41 条）。
   - `scripts/check-rule-registry.mjs` 校验规则注册与引擎发射一致。
2. 补充行为测试（正例不误报、反例命中目标 `rule_id`）；避免恢复仅检查流程合规的规则。
3. 重新构建：`node tools/gate/scripts/build.mjs`（同步更新 kit 内 `sdlc-gate.cjs`）。
4. 运行类型检查与验证脚本（见 `docs/maintainers.md`）。

### 8.3 新增/修改技能

1. 在 `manifest.yaml` 的 `skills:` 下登记技能名（`sdlc-` 前缀）；`tools/codegen/generate.mjs` 当前校验技能数为 16，新增时同步调整 Codegen 与校验脚本。
2. 在 `tools/codegen/lib/skills-md.mjs` 补充技能定义（描述、输入、输出、门禁命令），不要手改 `sdlc-*/SKILL.md`。
3. 运行 `node tools/codegen/generate.mjs` 与 `--check`。

### 8.4 新增/调整 kit 文件

1. 动态生成物（模板、`SKILL.md`、版本元数据）改 `contracts/` 或 Codegen 源码；静态质量资产（规范、模板辅助文件）放在 `sdlc-install/assets/kit/`。
2. 同步更新 `sdlc-install/assets/kit-policy.json` 的 `replacePrefixes`、`livingFiles`、`managedBlockFiles`，确保已删除文件不再出现在策略中。
3. 运行 kit 同步/校验脚本与 `node tools/codegen/generate.mjs --check`。

### 8.5 构建与验证命令

```powershell
node tools/codegen/generate.mjs
node tools/codegen/generate.mjs --check
node tools/codegen/check-consistency.mjs
node tools/gate/scripts/build.mjs
node scripts/verify-all.mjs
pwsh scripts/verify-kit.ps1
```

说明：验证脚本按 v4 行为测试运行；完整维护清单与测试布局见 [maintainers.md](maintainers.md)。
