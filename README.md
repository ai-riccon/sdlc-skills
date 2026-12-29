# sdlc-skills（v4.0.0）

面向结果正确性的轻量 SDLC 技能包：一个人或多人、搭配任意数量 Agent，按同一模式完成从需求到上线运维的交付。单一模式，不分档；无最小团队、角色分工或签批强制。

## 快速入口

| 我想… | 先读 |
|---|---|
| 5 分钟安装并跑通 0→1 | [docs/user-guide/quickstart.md](docs/user-guide/quickstart.md) |
| 查命令、参数、退出码与常见 rule_id | [docs/user-guide/cli-reference.md](docs/user-guide/cli-reference.md) |
| 理解目标架构与扩展方式 | [docs/architecture.md](docs/architecture.md) |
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

- `install.ps1`：安装 16 个 `sdlc-` 技能到 `~/.agents/skills`（`-Target` 可改目录，`-Check` 只读校验，`-Force` 备份覆盖）。
- `install-kit.ps1`：支持 `-Action init|check|upgrade` 与 `-Json`；初始化模板、规范、契约副本、门禁与 `.sdlc/constitution.yaml` 基线。
- 无需配置人员名单、角色、公钥或任何流程审批项。

## 核心设计

- **单一模式**：交付物不删减，22 类文档模板（原 21 类交付物不删减 + 新增 TASKLIST 活清单）与 G0–G8 阶段产出完整保留；大型/多微服务项目可按业务域拆多个 PRD/MOD/FEAT/TD/API/DB/UIUX/TASK 文档并由追溯矩阵与任务清单统一覆盖；受管文档按域/服务/模块子文件夹组织（`docs/requirements`、`docs/design`、`docs/tasks`、`docs/testing`），任务清单 `task-list.md` 与任务包同目录（平铺根为 `docs/tasks/task-list.md`，多任务目录根总览+各目录明细分片；清单第 2 节给出执行顺序与并行调度供调度 Agent）、追溯矩阵固定根入口（追溯矩阵大项目可启用分片，见 kit `docs/README.md`「大规模项目分片与归档策略」），`docs/project`/`docs/operations` 项目级分组，归档镜像原相对路径；单域小型项目兼容现有布局。
- **人类只触发 skill**：人类提供业务信息与决策；所有脚本、门禁与修复循环由 skill / Agent 自动执行。
- **门禁只查结果正确性**：内容完整性、编号与引用一致、AC 可测、追溯与切片新鲜、API/DB/UIUX 规范、安全扫描、JUnit 证据；新增 `LINEAGE-ARCHIVE-TRACE` 校验定稿变更/归档/变更标注表，`TASKLIST-CONSISTENCY` 校验与任务包同目录的任务清单 `task-list.md`（含执行顺序/并行/依赖顺序与开发/测试状态）；`stage-check` 按阶段核对本阶段交付物（TASKLIST 活文档除外）的 `.sdlc/reviews` 独立 Critic 通过记录，缺失/过期/阻断即 exit 1。
- **定稿基线**：已通过阶段门禁并提交的受管文档/任务包不得原地改写；无冲突新增只建新文档/新编号，冲突或已实现变更走 CR 替代版本（新文件名+归档原文档到 `docs/.archive/YYYYMMDD/原相对路径`+`change-map` 变更标注表）；下游发现上游缺口须先 CR 并加载对应领域 skill 修订上游、过其门禁与独立 Critic 后再同步下游，不得由下游代写上游。
- **轻量自动独立 Critic**：技能自动派生只读、全新上下文的 Critic 子会话审查交付物与代码，只找正确性问题；默认每审查周期 1 轮全量 + 至多 1 次阻断复检（修复引入新阻断可级联 1 次，单周期≤3 次），超限仍阻断须停止上报、不得写通过；无签名、卡片、人工派发或轮次状态机。
- **轻量 kit**：只保留模板、17 份工程规范、契约副本、自包含门禁 `sdlc-gate.cjs`、追溯矩阵与任务清单基线。

## v4.0.0 破坏性变更

- 单一模式：不设分档、最小团队、角色权限、签批/终审卡/签名、交接与租约、例外/审计、试点与推广等流程机制；不再生成角色、执行器或审计配置及状态目录。
- 结果正确性门禁保留 `version`、`lint`、`docpack`、`trace`、`stage-check`、`review`、`change impact` 7 组命令；其余流程命令已删除，调用返回 exit 2。`change impact --file <CR>` 自动计算 CR 实际变更文档与全部被引用关联文档/缺失影响评估行，尽量减少手工检索；`BASELINE-IMMUTABLE` 与 `CR-IMPACT-SYNC` 自动校验基线原地改写、归档原文一致性、关联文档覆盖与基线实际 diff 自洽，不引入人工审批。
- 版本升级为 `4.0.0` / 模板 `v4.0`；保留 22 类文档模板（原 21 类交付物不删减 + 新增 TASKLIST 活清单）与 G0–G8 阶段产出，模板与技能清除流程字段。
- 不提供旧版迁移、兼容层或自动状态迁移工具；v4 为不兼容重构版本。

## 保留的 gate 命令

统一入口：`node docs/00-governance/scripts/sdlc-gate.cjs`。

| 命令 | 用途 |
|---|---|
| `version [--json]` | 输出 pack / kit / 模板版本（`--version --json` 为等价别名） |
| `lint [--path <文档>...] [--repo-root <dir>] [--json]` | 文档结构、契约、安全与需求分层检查 |
| `docpack build\|refresh\|verify --path <TASK> \| --task <TASK编号>` | 任务包上游切片生成与校验 |
| `trace --repo-root <dir> \| --junit <xml> [--json]` | 追溯矩阵、覆盖与测试证据校验 |
| `stage-check --phase G0..G8 [--task <TASK编号>]` | 阶段产出完整性与正确性核对 |
| `review pack --file <文档> [--recheck]` / `review submit --file <文档> --report <critic-report.json>` | 自动独立 Critic 评审/复检材料与结果校验（记录周期 `attempts` 历史） |
| `change impact --file <CR> [--json]` | 自动计算 CR 实际变更文档、全部被引用关联文档与 `change-impact` 缺失评估行，输出待评估清单 |

其余流程化命令已全部删除，调用返回 exit 2。
详见 [cli-reference.md](docs/user-guide/cli-reference.md)。

## 目录

| 路径 | 内容 |
|---|---|
| `contracts/` | 单一事实源：文档类型/章节规范/编号、API/DB/UIUX/安全、阶段产出与规则注册 |
| `tools/codegen/` | 由契约生成 22 份模板（原 21 类 + TASKLIST）、16 份 `SKILL.md` 与 kit 版本元数据 |
| `tools/gate/` | 门禁 TypeScript 源码、构建脚本与测试 |
| `sdlc-install/` | 项目 kit 快照、`kit-policy.json` 与 `install-kit.ps1` |
| `sdlc-*/` | 16 个技能 |
| `scripts/` | 开发验证与一致性脚本（verify-all、verify-kit、test-pack、check-docs 等） |
| `docs/` | 用户指南、架构与维护文档 |
