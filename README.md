# sdlc-skills（v4.1.0）

面向结果正确性的轻量 SDLC 技能包：一个人或多人、搭配任意数量 Agent，按同一模式完成从需求到上线运维的交付。单一模式，不分档；无最小团队、角色分工或签批强制。

## 快速入口

| 我想… | 先读 |
|---|---|
| 不知道当前问题该走哪个 `sdlc-*` 流程 | 触发 `sdlc-triage`（先核实事实与研判，再按确认路线调度新会话执行与验收） |
| 5 分钟安装并跑通 0→1 | [docs/user-guide/quickstart.md](docs/user-guide/quickstart.md) |
| 查命令、参数、退出码与常见 rule_id | [docs/user-guide/cli-reference.md](docs/user-guide/cli-reference.md) · [docs/user-guide/review-reference.md](docs/user-guide/review-reference.md) |
| 判断是否适合本项目、推广前置条件与风险 | [docs/user-guide/adoption-boundaries.md](docs/user-guide/adoption-boundaries.md) |
| 查真实试点证据与结论边界 | [docs/user-guide/pilot-evidence-archive.md](docs/user-guide/pilot-evidence-archive.md) |
| 从 v3 / v4.0 升级 | [docs/migration/v3-to-v4.md](docs/migration/v3-to-v4.md) · [docs/migration/v4.0-to-v4.1.md](docs/migration/v4.0-to-v4.1.md) |
| 理解目标架构与扩展方式 | [docs/architecture.md](docs/architecture.md) |
| 接入 OpenCode guard 与其他宿主 | [adapters/README.md](adapters/README.md) · [adapters/opencode/README.md](adapters/opencode/README.md) |
| 运行 Agent 行为评测 harness | [evals/README.md](evals/README.md) |
| 维护、构建、测试与零漂移检查 | [CONTRIBUTING.md](CONTRIBUTING.md) · [docs/maintainers.md](docs/maintainers.md) |
| 看版本变更记录 | [CHANGELOG.md](CHANGELOG.md) |
| 查文档地图 | [docs/README.md](docs/README.md) |

## 30 秒安装

```powershell
pwsh -NoProfile -File install.ps1 -Force
pwsh -NoProfile -File sdlc-install/scripts/install-kit.ps1 -Action init -ProjectRoot <你的项目>
Push-Location <你的项目>
node docs/00-governance/scripts/sdlc-gate.cjs version --json
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G0
Pop-Location
```

- `install.ps1`：安装 17 个 `sdlc-` 技能到 `~/.agents/skills`（`-Target` 可改目录，`-Check` 只读校验，`-Force` 备份覆盖）。
- `install-kit.ps1`：支持 `-Action init|check|upgrade` 与 `-Json`；初始化模板、规范、契约副本、门禁与 `.sdlc/constitution.yaml` 基线，并带入 seed：OpenCode guard 插件（`sdlc-install/assets/kit/.opencode/plugins/sdlc-guard.js`）与权限规则（`sdlc-install/assets/kit/.opencode/opencode.json`）、`.sdlc/guard-policy.json`、计划/维护 seed（`docs/00-governance/plans/`、`docs/00-governance/seed/`）、CI seed（`sdlc-install/assets/kit/.github/workflows/sdlc-gate.yml`）、`.gitattributes`（受管与文档文本统一 LF）、`CLAUDE.md` 与 `REVIEW.md`。seed 首次安装后归项目所有，升级保留本地并按需补齐缺失文件。
- 无需配置人员名单、角色、公钥或任何流程审批项。

## 核心设计

- **单一模式**：交付物不删减，22 类文档模板（原 21 类交付物不删减 + 新增 TASKLIST 活清单）与 G0–G8 阶段产出完整保留；大型/多微服务项目可按业务域拆多个 PRD/MOD/FEAT/TD/API/DB/UIUX/TASK 文档并由追溯矩阵与任务清单统一覆盖；受管文档按域/服务/模块子文件夹组织（`docs/requirements`、`docs/design`、`docs/tasks`、`docs/testing`），任务清单 `task-list.md` 与任务包同目录（平铺根为 `docs/tasks/task-list.md`，多任务目录根总览+各目录明细分片；清单第 2 节给出执行顺序与并行调度供调度 Agent）、追溯矩阵固定根入口（追溯矩阵大项目可启用分片，见 kit `docs/README.md`「大规模项目分片与归档策略」），`docs/project`/`docs/operations` 项目级分组，归档镜像原相对路径；单域小型项目兼容现有布局。
- **人类只触发 skill**：人类提供业务信息与决策；所有脚本、门禁与修复循环由 skill / Agent 自动执行。不确定该用哪个 `sdlc-*` 流程时先触发 `sdlc-triage`：先只读核实项目事实并按需 `sdlc-grilling` 澄清，经用户确认后转为调度者创建独立子会话派发、监控、只读验收并交付；不支持子会话派发的宿主降级为输出可复制 Prompt 的手动模式。
- **门禁只查结果正确性**：内容完整性、编号与引用一致、AC 可测、追溯与切片新鲜、API/DB/UIUX 规范、安全扫描、JUnit 证据；共 53 条规则。`LINEAGE-ARCHIVE-TRACE` 校验定稿变更/归档/变更标注表；`TASKLIST-CONSISTENCY` 校验与任务包同目录的任务清单 `task-list.md`（执行顺序/并行/依赖顺序、状态与证据），并拒绝同执行顺序任务的 `write_scope`/`doc_scope` 重叠（write/write、doc/doc、交叉）；`TASK-CONTEXT-INCOMPLETE` 校验 focused 任务生成区覆盖任务范围全部 AC/FR/规则/端点/表/页面；`stage-check` 按阶段核对本阶段交付物（TASKLIST 活文档除外）的 `.sdlc/reviews` 独立 Critic 通过记录，缺失/过期/阻断即 exit 1；G0 kit 漂移对文本按 LF 规范化字节校验 `kitSha256`，不因跨机 CRLF/LF 检出误报。`report --repo-root . [--json]` 只读聚合审查通过率/轮次/finding 分布、TASK 生成区体积、DELIVERY 证据与计划覆盖、受管文档计数与可选 `.sdlc/evals/summary.json`，不写文件、不阻断。
- **紧凑任务上下文（compact focused context）**：新 TASK frontmatter 填 `covers_ac`（FEAT AC 编号数组，与 task-list 映射一致）；`slice_focus: focused` 时 docpack 按任务范围对 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX 做语义投影（仅保留相关 AC/FR/规则/契约/约束，去重去噪，紧凑区块标记 + 头部来源清单），输出 `contextCoverage`/`contextBytesBySource`；生成区软预算 64KB（`sizeWarning` 提示收窄需求范围或拆分任务，不得删必需上下文）。无 `slice_focus` 的存量 TASK 保持全量切片兼容；`slice_focus: focused` 语义升级为 compact 上下文，旧 focused 任务须 `docpack refresh` 重建。
- **Plan-first 与执行期护栏**：实现前先写 `.sdlc/plans/<TASK>.json`（`task-plan/v1`：文件清单、步骤、风险/回滚、验证命令，`bugfix` 可列 `new_test_files`）并经人类确认；`sdlc-implement` 开始任务时写 `.sdlc/active-task.json` 并在结束清理。OpenCode 为 hooks 首选接入：kit seed `.opencode/plugins/sdlc-guard.js`（V2 `execute.before`/`create.before`/`evaluate` + V1 `server()` 兜底、零第三方依赖）配合 `.opencode/opencode.json` 权限规则与 `.sdlc/guard-policy.json` 扩展策略，阻断受保护路径、敏感文件读取、TASK §3 生成区篡改、active-task 越界写、bugfix 既有测试修改与危险 shell；Claude Code hooks 作为后续可选适配。
- **G5 证据绑定**：DELIVERY 审查绑定 `delivery-evidence/v1`（git/declared 模式：代码 diff 文件哈希、JUnit 哈希、计划哈希与规范化 `evidence_hash`）；`review submit` 校验并保存 `evidence`/`evidence_hash`/`provenance`。`stage-check --phase G5 --task <TASK>` 校验证据未过期（`G5-EVIDENCE-STALE`）、改动文件在 `write_scope`/`doc_scope` 且不触碰受保护路径（`TASK-SCOPE-DIFF`）、计划存在合法（`TASK-PLAN-MISSING`）、计划外改动已在 DELIVERY §3 登记偏差（`TASK-PLAN-MISMATCH`）。旧 G5 审查记录缺少 `evidence_hash` 须重新 `review pack`/`submit`。
- **定稿基线**：已通过阶段门禁并提交的受管文档/任务包不得原地改写；无冲突新增只建新文档/新编号，冲突或已实现变更走 CR 替代版本（新文件名+归档原文档到 `docs/.archive/YYYYMMDD/原相对路径`+`change-map` 变更标注表）；下游发现上游缺口须先 CR 并加载对应领域 skill 修订上游、过其门禁与独立 Critic 后再同步下游，不得由下游代写上游。
- **轻量自动独立 Critic**：技能自动派生只读、全新上下文的 Critic 子会话审查交付物与代码，只找正确性问题；默认每审查周期 1 轮全量 + 至多 1 次阻断复检（修复引入新阻断可级联 1 次，单周期≤3 次），超限仍阻断须停止上报、不得写通过；无签名、卡片、人工派发或轮次状态机。`review pack|submit` 支持单文档 `--file` 与批量 `--files <doc1,doc2,...>`：批量输出 `critic-report-bundle/v1`（`bundle_hash`、`targets[]`），逐文档写 `.sdlc/reviews/<hash16>.json`；复检仍按单文档 `--recheck`。v4.1 起 `review submit` 校验**证据可信度**：Critic 会话隔离（`--author-session` / `SDLC_AUTHOR_SESSION`）、规范条款引用可在仓库内命中、DELIVERY 抽样复跑 `exit_code=0`、记录哈希链（`record_hash`/`prev_record_hash`），策略由项目 `.sdlc/review-policy.json` 控制（默认强制会话/规范/复跑，`junitMetadata=advisory`），校验失败 exit 1 且不写记录。
- **上下文经济**：17 个 `SKILL.md` 不强制整份读取规范，按 `docs/standards/AGENTS.md` 映射只读适用规范与章节（缺失或未读适用章节即停）；kit `AGENTS.md` 托管块压缩至约 6KB；新增 `CLAUDE.md`/`REVIEW.md` seed；TASK/DELIVERY/INCIDENT/RELEASE 模板仅补章节指引不改 H2 与必填表（TASK 增 `covers_ac` 与 focused compact 上下文说明）；`sdlc-to-tasks` 构建校验 `TASK-CONTEXT-INCOMPLETE`/`TASK-SLICE-SET-MATCH` 清零，`sdlc-implement` 默认只读 §3 compact 上下文、缺信息按 §2 追读；CR 小修复快车道、ops 扫描/triage 与发布回滚演练口径同步。
- **行为评测 harness**：`evals/run-evals.mjs`（零第三方依赖）含 8 个语料任务与 seeded-kit；`--self-test` 无模型自检（`verify-all --full` 已纳入 `evals-self-test` 步骤），`--agent-cmd` 可接外部 Agent，事故/缺陷复盘沉淀为 eval 任务。
- **轻量 kit**：保留模板、17 份工程规范、契约副本、自包含门禁 `sdlc-gate.cjs`、追溯矩阵与任务清单基线，并附带 OpenCode guard/权限、plans/seed、CLAUDE/REVIEW 与 CI seed。

## v4.1.0 变更（2026-12-29）

- **证据可信度**（规则 46 → 53，新增 7 条；相对 `pack-v4.0.0` 标签为 40 → 53）：`REVIEW-SESSION-MISSING`、`REVIEW-SESSION-NOT-ISOLATED`、`REVIEW-STANDARDS-EVIDENCE-INVALID`、`REVIEW-VERIFICATION-RUNS-MISSING`、`REVIEW-MANUAL-MISSING`、`REVIEW-RECORD-TAMPERED`（P0）与 `EVIDENCE-JUNIT-META`（P1）；项目策略 `.sdlc/review-policy.json`（kit seed，升级不覆盖）；`report` 新增 integrity 统计。
- **CI 门禁**：kit GitHub Actions seed 与 GitLab 示例增加 G0（含 kit 漂移）、`SDLC_BASE_REF` 与 DELIVERY 变更解析任务包后执行 `stage-check --phase G5 --task <TASK>`。
- **生成文案**：17 个 `SKILL.md` 命令块改为 PowerShell 7 兼容；前置条件区分「无上游/需澄清/需门禁」；无受管交付物的技能不再注入 `review pack/submit`。
- **基线降级可见化**：无 Git 或基线不可解析时不再静默跳过，`notChecked` 显式标注并提示 `SDLC_BASE_REF`。
- **发布治理**：pack/kit `4.1.0`（模板仍 `v4.0`）；试点证据恢复入仓；新增适用边界与升级说明文档。存量审查记录在默认策略下会被拦截，过渡办法见 [docs/migration/v4.0-to-v4.1.md](docs/migration/v4.0-to-v4.1.md)。

## v4.0.0 破坏性变更

- 单一模式：不设分档、最小团队、角色权限、签批/终审卡/签名、交接与租约、例外/审计、试点与推广等流程机制；不再生成角色、执行器或审计配置及状态目录。
- 结果正确性门禁在 `pack-v4.0.0` 标签保留 `version`、`lint`、`docpack`、`trace`、`stage-check`、`review` 6 组命令，其余流程命令已删除、调用返回 exit 2；`change impact` 与 `report` 由标签之后的提交引入并随 v4.1.0 发布，未发布新增受控归档 `archive`（当前共 9 组，见「保留的 gate 命令」）。v4.1.0 起 `change impact --file <CR>` 自动计算 CR 实际变更文档与全部被引用关联文档/缺失影响评估行，`BASELINE-IMMUTABLE` 与 `CR-IMPACT-SYNC` 自动校验基线原地改写、归档原文一致性、关联文档覆盖与基线实际 diff 自洽，不引入人工审批。
- `v4.1.0`（2026-12-29）在 v4.0.0 基础上补齐执行期护栏、证据绑定、任务上下文编译器与证据可信度（规则 40→53、命令 6→8 组；`pack-v4.0.0` 标签实测 40 条规则 / 6 组命令；模板与 22 类受管文档不变；无 `slice_focus` 的存量 TASK 保持全量切片兼容，`slice_focus: focused` 升级为 compact 语义投影且旧 focused 任务需 `docpack refresh`；单文档 `review` 兼容）；新增 G5 证据绑定与 Critic 证据可信度要求，旧 DELIVERY 审查记录缺 `evidence_hash` 或缺会话/规范条款/复跑证据需重审，kit seed 升级策略见 [CHANGELOG.md](CHANGELOG.md)。
- 版本升级为 `4.0.0` / 模板 `v4.0`；保留 22 类文档模板（原 21 类交付物不删减 + 新增 TASKLIST 活清单）与 G0–G8 阶段产出，模板与技能清除流程字段。
- 不提供旧版迁移、兼容层或自动状态迁移工具；v4 为不兼容重构版本。

## 保留的 gate 命令（9 组）

统一入口：`node docs/00-governance/scripts/sdlc-gate.cjs`。

| 命令 | 用途 |
|---|---|
| `version [--json]` | 输出 pack / kit / 模板版本（`--version --json` 为等价别名） |
| `lint [--path <文档>...] [--repo-root <dir>] [--json]` | 文档结构、契约、安全、需求分层与 53 条规则检查 |
| `docpack build\|refresh\|verify --path <TASK> \| --task <TASK编号>` | 任务包 compact 语义投影上下文生成与校验（`covers_ac`/`TASK-CONTEXT-INCOMPLETE`/64KB 软预算） |
| `trace --repo-root <dir> \| --junit <xml> [--json]` | 追溯矩阵、覆盖与测试证据校验 |
| `stage-check --phase G0..G8 [--task <TASK编号>]` | 阶段产出完整性与正确性核对；G5 `--task` 校验证据哈希/写域/计划/偏差 |
| `review pack\|submit --file <文档> ...` / `--files <doc1,doc2,...> ...` | 单文档评审/复检与批量 Critic（`critic-report-bundle/v1`、`bundle_hash`、`targets[]`）；校验并记录 `evidence_hash`/`provenance`/周期 `attempts`，批量逐文档写入 `.sdlc/reviews/<hash16>.json` |
| `change impact --file <CR> [--json]` | 自动计算 CR 实际变更文档、全部被引用关联文档与 `change-impact` 缺失评估行，输出待评估清单 |
| `archive --file <文档> [--date YYYYMMDD]` | 受控归档：把 `docs/` 下原文档原样移动到 `docs/.archive/YYYYMMDD/原相对路径`（不覆盖已有归档；guard 下替代版本流程使用） |
| `report [--repo-root <dir>] [--json]` | 只读结果观测：审查通过率/轮次/finding 分布、TASK 生成区体积、DELIVERY 证据与计划覆盖、文档计数与可选 evals 摘要 |

其余流程化命令已全部删除，调用返回 exit 2。
详见 [cli-reference.md](docs/user-guide/cli-reference.md)。

## 目录

| 路径 | 内容 |
|---|---|
| `contracts/` | 单一事实源：文档类型/章节规范/编号、API/DB/UIUX/安全、阶段产出、规则注册（53 条）与审查契约（单文档/批量） |
| `tools/codegen/` | 由契约生成 22 份模板（原 21 类 + TASKLIST）、17 份 `SKILL.md` 与 kit 版本元数据 |
| `tools/gate/` | 门禁 TypeScript 源码（含 `evidence.ts`/`report.ts` 与规则模块）、构建脚本与测试 |
| `sdlc-install/` | 项目 kit 快照（含 `.opencode` guard/权限 seed、`.sdlc/guard-policy.json`、plans/seed 模板、CI seed、`CLAUDE.md`/`REVIEW.md`、`sdlc-install/assets/kit/.github/workflows/sdlc-gate.yml`）、`kit-policy.json` 与 `install-kit.ps1` |
| `sdlc-*/` | 17 个技能（按 `docs/standards/AGENTS.md` 映射只读适用规范与章节） |
| `scripts/` | 开发验证与一致性脚本（verify-all、verify-kit、test-pack、check-docs 等） |
| `evals/` | Agent 行为评测 harness：`evals/run-evals.mjs`、8 个语料任务 `evals/corpus/`、seeded-kit 与 `evals/README.md` |
| `adapters/` | 宿主接入说明：OpenCode guard 接入 `adapters/opencode/README.md`、GitLab CI 示例 `adapters/ci/gitlab-sdlc-gate.example.yml` 与 `adapters/README.md` |
| `docs/` | 用户指南、架构、维护文档与试点原始记录（`docs/plans/`，过程记录，非活动文档） |
