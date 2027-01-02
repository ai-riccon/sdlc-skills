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

G3 由两个独立主技能会话完成（推荐先 `sdlc-to-testing` 产出 TP/TC，再由 `sdlc-to-tasks` 产出 TASK 与同目录 task-list.md 并映射 TC）：任一技能不得加载另一技能或代写其交付物；完整 `stage-check --phase G3` 需两者齐备后通过，单个技能会话遇到另一技能交付物缺失时只报告待补项，不得扩展范围；前端 TASK 必须保留 UIUX 上游引用，不得删除引用规避 `TASK-CONTEXT-INCOMPLETE` 或预算告警。

### 2.1 标准 Prompt 示例（规范）

以下结构、硬约束与各技能示例是触发 `sdlc-*` 技能的**标准规范（normative）**：每个代码块即一条可直接复制的 Prompt，把 `<...>` 替换为真实业务事实、编号或路径后发送；示例中的固定约束不得删减，只能按场景追加。交付默认包含「自动运行适用门禁与独立 Critic（无受管交付物的技能不执行 review），回报真实退出码、证据与遗留项；未执行不得写为通过」。

```text
使用 <sdlc-技能名> 技能：<目标>。
输入：<上游编号/路径、TASK 编号、业务事实或待澄清点>。
约束：<范围与边界；强制前置；不改门禁/契约/模板/生成区、不越 write_scope、不伪造证据>。
交付：<按模板产出的文档/代码/证据>；自动运行适用门禁与独立 Critic，回报真实退出码、证据与遗留项。
```

**规范要求**：

- 必须写出准确的 `sdlc-*` 技能名，一次只触发一个主技能；不得只描述任务让 Agent 猜测路由。
- 输入必须给真实编号/路径或业务事实；信息不足用 `<...>` 占位并由技能先提问澄清或停在上游门禁，禁止编造编号、引用、测试结果或证据。
- 固定约束不得弱化或要求绕过：不改 `docs/00-governance/templates/`、`docs/00-governance/scripts/sdlc-gate.cjs`、`contracts/`、TASK §3 生成区，不伪造或手改审查记录与 JUnit 证据，不跳过失败测试。
- 强制前置不得省略：需求/设计类技能先执行 `sdlc-grilling` 并等待人类答复；`sdlc-implement` 必须指定 TASK 编号或路径，先 `docpack verify`，编码前给出 `.sdlc/plans/<TASK>.json` 由人类确认并加载 `sdlc-test-driven-development`。
- 已定稿文档变更、上游缺口或跨层修改走 `sdlc-change-request`，不得让下游代写上游；技能发现越界或缺口时会停下并列出需补充项。
- 人类只提供业务信息与决策（答复澄清、确认计划、提供发布/事件事实）；脚本、门禁、测试、修复与 Critic 循环由技能自动执行。

**`sdlc-install`（G0 初始化）**

```text
使用 sdlc-install 技能：<init/upgrade/check> 项目 kit（目标项目 <项目目录>，技能包 <技能包目录>）。
输入：<既有 kit 配置、升级或校验诉求>。
约束与交付：保留项目活文档与已有 seed，不手改模板/门禁；执行适用安装脚本、kit 一致性校验与 stage-check --phase G0，回报真实退出码、kit 版本与缺失项。
```

**`sdlc-grilling`（可选 · 需求澄清）**

```text
使用 sdlc-grilling 技能：澄清「<需求或设计主题>」的口径。
输入：<原始诉求/草稿/上游文档编号与路径>；待澄清：<边界、异常、并发、权限、验收口径>。
约束与交付：按 frontier 分轮提问并给推荐答案，每轮等我答复后再继续，不得自问自答或代我决策；可查事实先自查，不写正式受管文档；答复落盘 .sdlc/grilling/ 并回填开放问题结论/状态。
```

**`sdlc-to-requirements`（G1 需求）**

```text
使用 sdlc-to-requirements 技能：为「<业务域/产品线>」编写 PRD/MOD/FEAT。
输入：<业务目标、角色与场景>；已有 grilling 结论路径（如有）：.sdlc/grilling/<文件>。
约束与交付：先执行 sdlc-grilling 并等我答复；只写需求层（不写接口/表结构），不改已定稿基线；产出 PRD/MOD/FEAT 并通过 G1 门禁与独立 Critic。
```

**`sdlc-to-tech-design`（G2 设计）**

```text
使用 sdlc-to-tech-design 技能：基于 <PRD/MOD/FEAT 编号与路径> 编写 TD 与必要 ADR。
输入：<上游需求与架构/部署约束>。
约束与交付：先执行 sdlc-grilling 并等我答复；接口项在 TD §7 登记；不写 OpenAPI 细节、建表或任务拆解，不改上游；产出 TD/ADR 并通过 G2 门禁与独立 Critic。
```

**`sdlc-to-api`（G2 设计）**

```text
使用 sdlc-to-api 技能：为 <FEAT/TD 编号与路径> 编写 API 与 OpenAPI 3.1。
输入：<FEAT AC、TD 已登记接口项（如 IF-AUTH-01）、安全与幂等约束>。
约束与交付：先执行 sdlc-grilling 并等我答复；遵守统一信封/六位错误码/camelCase/幂等契约，Markdown 与同目录 .openapi.yaml 一致；不写需求或表结构，不改上游；产出 API 文档与 .openapi.yaml 并通过 G2 门禁与独立 Critic。
```

**`sdlc-to-database`（G2 设计）**

```text
使用 sdlc-to-database 技能：为 <TD/FEAT 编号与路径> 编写数据库设计 DB。
输入：<TD 数据模型、FEAT 数据需求、数据量与保留/迁移约束>。
约束与交付：先执行 sdlc-grilling 并等我答复；遵守 MySQL 契约（表名/字段精度/索引/delete_token 逻辑删除/金额整数/时区）并含回滚与保留策略；不写接口或业务 AC，不改上游；产出 DB 文档并通过 G2 门禁与独立 Critic。
```

**`sdlc-to-uiux`（G2 设计）**

```text
使用 sdlc-to-uiux 技能：为 <FEAT 与 API 编号与路径> 编写 UIUX 交互规格。
输入：<FEAT AC、API 字段与错误码、页面范围>。
约束与交付：先执行 sdlc-grilling 并等我答复；补齐 10 种界面状态列（不适用写明原因），文案与字段映射和上游一致；不生成海报插画、不写接口或表结构，不改上游；产出 UIUX 文档并通过 G2 门禁与独立 Critic。
```

**`sdlc-to-tasks`（G3 任务与测试设计）**

```text
使用 sdlc-to-tasks 技能：把 <PRD/MOD/FEAT/AC 与 TD/API/DB/UIUX 编号与路径> 拆为 TASK 并维护同目录 task-list.md。
输入：<上游文档、AC 范围、并行与交付约束；按需引用已产出的 TP/TC 映射至任务清单>。
约束与交付：填写 covers_ac 与功能端到端 write_scope（同一功能/同一 FEAT 的前端、后端、迁移与测试放同一 TASK，不得按技术层或前端/后端拆 TASK；仅跨独立部署单元/微服务按服务拆）；§2 需读章节取最小范围（支持 §N.M），超 64KB 先收窄再拆分；执行 docpack build/verify 清零 TASK-CONTEXT-INCOMPLETE/TASK-SLICE-SET-MATCH，并行任务 write_scope/doc_scope 不重叠；write_scope 须覆盖 §4 每步及共享集成点（路由/布局/导航/状态/请求模块/构建与证据输出配置），跨 TASK 交接写明承接 TASK 编号/衔接点并在承接 TASK §4/§7 落项，JUnit/证据路径与构建配置一致；不编码、不改上游/旧 TASK；前端 TASK 必须保留 UIUX 引用；不得加载 sdlc-to-testing 或代写 TP/TC，缺 TP/TC 如实报告为 G3 待补项；产出 TASK 与 task-list.md 并通过 TASK/TASKLIST 门禁与独立 Critic（完整 G3 门禁需与独立 sdlc-to-testing 会话的 TP/TC 一并通过）。
```

**`sdlc-to-testing`（G3 任务与测试设计）**

```text
使用 sdlc-to-testing 技能：为 <FEAT 编号与路径列表、被测版本> 编写 TP 与 TC。
输入：<FEAT FR/AC、TD/API/DB 契约、测试环境与数据约束>。
约束与交付：覆盖正向/边界/异常/权限，预期写具体状态或字段值、禁模糊词，不降 AC 标准、不改上游；不得加载 sdlc-to-tasks 或代写 TASK/TASKLIST，缺 TASK/TASKLIST 如实报告为 G3 待补项；产出 TP/TC 并通过 TP/TC 门禁与独立 Critic（完整 G3 门禁需与独立 sdlc-to-tasks 会话的 TASK/TASKLIST 一并通过）。
```

**`sdlc-implement`（G4–G5 实现）**

```text
使用 sdlc-implement 技能：实现 <TASK 编号或路径>。
输入：<TASK 编号/路径、仓库现状、构建与测试命令>；write_scope 以任务包为准。
约束与交付：先 docpack verify；编码前给出 .sdlc/plans/<TASK>.json 并经我确认；加载并执行 sdlc-test-driven-development（红→绿→重构）；只改 write_scope 内文件，越界或上游缺口先停下走 CR；优先在写域内测试配置产出任务独立 JUnit，构建配置属其他 TASK 写域时不得越界，可基于真实 Surefire/JUnit 报告聚合 .sdlc/evidence/<TASK>-junit.xml 并在 DELIVERY §3 登记偏差，不得虚构用例/结果，未执行不得写通过；产出代码/测试、.sdlc/evidence/<TASK>-junit.xml、DELIVERY 与 task-list 更新，并通过 G5 门禁与独立 Critic。
```

**`sdlc-test-driven-development`（G4–G5 实现）**

```text
使用 sdlc-test-driven-development 技能：按 <TASK 编号> 的 AC <AC 编号> 执行 TDD 实现或修复。
输入：<TASK §3 上下文与 §2 引用、AC 验收口径、现有测试框架与构建命令>。
约束与交付：无失败测试不写生产代码（先红→绿→重构），断言绑定 AC 且禁模糊词，保留红/绿证据，只在 write_scope 内改动，不改既有失败测试；产出代码、测试与真实 JUnit XML。
```

**`sdlc-test-execution`（G6 测试执行）**

```text
使用 sdlc-test-execution 技能：按 <TP/TC 编号与路径> 执行测试，编写 TR 并登记 BUG。
输入：<可测构建/版本、TC 范围、对应 TASK 的 JUnit XML 路径与测试退出码>。
约束与交付：只记录真实执行结果，无 JUnit/退出码不得写通过，失败如实登记 BUG 或说明环境原因；仅更新 TC 结果/证据、TR/BUG 与 task-list 测试状态，不修改/刷新 TASK 或上游；产出 TR/BUG/回归记录并通过 G6 门禁与独立 Critic。
```

**`sdlc-to-release`（G7 发布与运维）**

```text
使用 sdlc-to-release 技能：为版本 <vX.Y.Z> 编写 RELEASE 与 ITER。
输入：<TR 编号与路径、发布范围 FEAT/TASK、部署架构、回滚演练日期/环境/证据路径>。
约束与交付：TR 结论须通过且范围无未验证项，回滚方案含可执行命令/最近演练/回滚后验证点；不写测试报告或运维手册，不改上游；产出 RELEASE/ITER 并通过 G7 门禁与独立 Critic。
```

**`sdlc-to-operations`（G7 发布与运维）**

```text
使用 sdlc-to-operations 技能：编写或更新 <RUNBOOK/INCIDENT/SECURITY 编号与范围>。
输入：<RELEASE 与 TD 非功能/安全设计、事件/故障/安全事实与时间线>。
约束与交付：命令可执行且危险操作有回滚/确认，INCIDENT 改进项写承接类型/编号与验证状态，凭据零泄漏；本技能只记录真实事实、不改上游；产出对应受管文档并通过适用阶段门禁与独立 Critic。
```

**`sdlc-governance`（G8 复盘与改进）**

```text
使用 sdlc-governance 技能：对 <范围/阶段> 做追溯核对、一致性审计并编写 REVIEW。
输入：<受管文档集合、追溯矩阵、task-list.md、门禁与 JUnit 证据、上线结果与遗留项>。
约束与交付：追溯只认 frontmatter 与受管表格，17 项检查填「是/不适用」+依据，report --json 只读观测；审计 task-list 与 CR 影响（CR-IMPACT-SYNC/TRACE-DIRECTION 清零）；不代写业务规格、不修代码/执行测试，上游缺口只登记并提请 CR；更新矩阵与产出 REVIEW 并通过 G8 门禁与独立 Critic。
```

**`sdlc-change-request`（全程变更）**

```text
使用 sdlc-change-request 技能：针对 <变更诉求/缺陷> 发起并处置 CR。
输入：<目标文档/章节、变更依据、影响范围；是否小修复快车道>。
约束与交付：新建 CR 后先运行 change impact --file <CR> --json 并补齐 §2 change-impact 至 complete=true；定稿基线不得原地改写，冲突走替代版本（原文档原样归档，frontmatter 写 version/原文档版本/变更来源/替代文档）与 change-map，上游缺口先修订上游过门禁与 Critic 再同步下游；小修复快车道仍须失败复现测试、diff 评审、门禁、BASELINE-IMMUTABLE 与 Critic；产出 CR 与相关修订并通过受影响阶段门禁与独立 Critic。
```

## 3. 产出 22 类文档

- 模板位于 `docs/00-governance/templates/`（22 份：原 21 类交付物不删减 + 新增 TASKLIST 活清单，由 Codegen 生成，禁止手改）；索引见 `templates/README.md`。
- 落位目录与文件名规则见项目内 `docs/README.md` 的「22 类交付物入口（原 21 类不删减 + 新增 TASKLIST 活清单）」与「受管文档子文件夹划分策略」：需求/设计/任务/测试按业务域/服务/模块子目录分组（单域小型项目兼容 PRD 根、tasks 根等现有布局）；任务清单 `task-list.md` 与任务包同目录（平铺根为 `docs/tasks/task-list.md`；多任务目录根总览+各目录明细分片）、追溯矩阵固定根单例；`project/`、`operations/` 项目级平铺；归档镜像原相对路径；文件名与编号规则不变。
- TASK 任务包声明上游引用后，由 `sdlc-to-tasks` 填 frontmatter `covers_ac`（FEAT AC 编号数组，与 task-list 映射一致）并自动执行 `docpack build` 生成 §3 compact 上下文：`slice_focus: focused` 按任务范围对上游做语义投影并去重去噪（保留实现必需 AC/FR/规则/契约/约束；头部来源清单与紧凑标记，输出 generatedBytes/contextCoverage/contextBytesBySource）；§2 需读章节是投影硬上界（含 `§N.M` 如 `2.3、4.2`），未声明章节不会进入投影；软预算 64KB，超限须收窄需读章节或拆分任务且不得删必需上下文；`TASK-CONTEXT-INCOMPLETE` 与 `TASK-SLICE-SET-MATCH` 清零后 `docpack verify` 确认切片新鲜；存量 TASK 无 `slice_focus` 保持全量切片兼容，旧 focused 任务须 `docpack refresh` 重建；禁止手改生成区。`sdlc-to-tasks` 同时在任务包同目录初始化 `task-list.md`：§2 `task-order` 执行顺序/依赖/可并行任务/调度说明，§3 进度，§4 AC 状态，§5 任务索引。同执行顺序的并行任务 `write_scope` 与 `doc_scope` 必须互不重叠（由 `TASKLIST-CONSISTENCY` 校验）；并行调度可用隔离 worktree/目录约定（见 `adapters/README.md`），不得让并行 Agent 写同一文件。
- Plan-first 与执行期护栏：实现前从 `docs/00-governance/plans/task-plan-template.json` 复制为 `.sdlc/plans/<TASK>.json`（`task-plan/v1`：files/steps/risks/verification，`bugfix` 可列 `new_test_files`）并经人类确认；`sdlc-implement` 开始任务写 `.sdlc/active-task.json`，完成/失败后清理。OpenCode seed 插件 `.opencode/plugins/sdlc-guard.js`（V2 hooks 主路径 + V1 `server()` 兜底）配合 `.opencode/opencode.json` 权限规则与 `.sdlc/guard-policy.json` 阻断受保护路径、敏感文件读取、TASK §3 生成区篡改、越界写、bugfix 既有测试修改与危险 shell；无 active-task 时仅执行全局护栏。
- 维护与发布 seed：`docs/00-governance/seed/intent-template.md`（需求意向入口）、`scan-triage-template.md`（周期扫描/分流闭环与外部工单 source of truth 映射）不新增受管文档；CR 小修复可走快车道（精简链路但不跳过失败复现测试、diff 评审、门禁、`BASELINE-IMMUTABLE` 与 Critic）；RELEASE 回滚方案须含可执行回滚命令、最近演练日期/环境与证据路径、回滚后验证点；INCIDENT 改进项须写明承接类型与编号（CR/FEAT/BUG/规范条款/TC/评测用例）与验证状态。
- 大规模项目分片：存在多个任务目录或上千任务时，根 `docs/tasks/task-list.md` 用 `清单模式: 总览` + §3 `task-list-index` 索引（task-order/task-progress/task-checklist/task-index 为空表），各任务目录维护与任务包同目录的明细分片（`清单模式: 明细`，`task-list.md` 或 `task-list-<scope>.md`，同一 FEAT 全部 AC 必须在同一分片），G5 `--task`/G6 聚合全部明细分片；追溯矩阵 17 项检查固定根 `docs/00-governance/traceability-matrix.md`，大项目主表可拆至 `docs/00-governance/traceability/<domain>/[<service>/]traceability-matrix.md` 或 `traceability-<scope>.md` 并在根填写 `traceability-index`；ITER/RELEASE、INCIDENT/SECURITY、CR/REVIEW 可按年份/迭代/发布分组，RUNBOOK 保持根单例 `ops-runbook.md`，BUG 可按周期 `<period>-bugs.md` 拆分，`error-codes.yaml` 项目级单文件不拆分（详见项目内 `docs/README.md`「大规模项目分片与归档策略」）。
- 定稿变更：已通过阶段门禁并提交的受管文档/任务包不得原地改写（`BASELINE-IMMUTABLE` 按 Git 基线检测原地修改/未原样归档删除）；无冲突新增只建新文档/新编号（旧清单为基线快照无需回写，新文档写 `变更来源: CR-...` 并纳入 CR/矩阵/task-list 追溯）；冲突或已实现变更用 `sdlc-change-request` 新建替代版本（新文件名保留编号段、原文档原样归档到 `docs/.archive/YYYYMMDD/原相对路径`、新文档标注 `version`/`原文档版本`/`变更来源`/`替代文档` 与 `change-map` 变更标注表），不反向修改上游迁就下游。变更须自上而下且 CR 为轻量历史快照：下游发现上游矛盾/缺口须先 CR 修订上游并关闭上游门禁，再同步下游/同级；CR §2 `change-impact` 必须评估全部关联文档（先 `change impact --file <CR>` 算实际变更/关联文档与缺失行，再登记处置与依据），`CR-IMPACT-SYNC` 校验覆盖、处置与 Git 基线实际 diff 自洽（核对无需修改/不适用与实际改写冲突即报错），旧 CR 不因后续替代版本继承变更来源被追溯重算；已提交但缺 Critic 的存量文档只读补审留证，revise 须走 CR 替代版本；TASK §2 只引用 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX 上游（禁止 TC/TP/TR/BUG/DELIVERY/RELEASE/ITER 等下游，测试口径取 FEAT FR/AC，测试执行不得刷新 TASK）；其他文档仅校验显式上游声明字段与指定关系表，普通目录/对照/证据表格引用不误判，`TRACE-DIRECTION` 清零。
- 拆分粒度：中大型/多微服务项目可按业务域拆多个 PRD/MOD/FEAT/TD/API/DB/UIUX/TASK 文档；PRD 按业务域/产品线、MOD 按业务能力/限界上下文且只归一个 PRD、FEAT 只属一个 MOD（建议 ≤15–20 条 AC）；**TASK 按功能端到端垂直切片拆分：同一功能/同一 FEAT 的前端、后端、数据库迁移与测试必须放在同一 TASK（同一服务/部署单元 `write_scope` 同时声明前后端路径，`allowed_commands` 匹配各自技术栈），不得按技术层或前端/后端拆成多个 TASK；仅跨独立部署单元/微服务才按服务拆并用 `blocked_by`/集成验证衔接；单 TASK 超 64KB 或过大先收窄 §2 需读章节，仍超限按同一 FEAT 内聚 AC 子集拆且每片仍端到端、AC 不重叠；平台基座可单独前置**；编号全库唯一，由追溯矩阵与任务清单统一覆盖。

## 4. 结果正确性门禁与自动独立 Critic

结论：每个技能在产出或修改后自动运行对应门禁并记录真实退出码；退出码 `0` 通过、`1` 规则或审查阻断、`2` 环境/参数错误。

| 阶段 | 自动执行的命令（示例） | 通过标准 |
|---|---|---|
| G0 | `stage-check --phase G0` | kit 基座与 `.sdlc/constitution.yaml` 完整 |
| G1 | `lint --path <PRD/MOD/FEAT>`、`stage-check --phase G1` | 0 error，需求无技术细节，AC 可测；结构化引用方向合法（`TRACE-DIRECTION`）；PRD/MOD/FEAT 均有当前哈希 Critic 通过记录 |
| G2 | `lint --path <TD/ADR/API/DB/UIUX>`、`stage-check --phase G2` | 模板/契约一致，API 与 OpenAPI 匹配，引用方向合法（`TRACE-DIRECTION`）；本阶段产出的 TD/ADR/API/DB/UIUX 均有当前哈希 Critic 通过记录 |
| G3 | `docpack build/verify --task <TASK>`、`lint --path <与任务包同目录的 task-list.md>`、`trace`、`stage-check --phase G3` | 切片新鲜、引用与编号一致（TASK §2 仅引用上游需求/设计，`TRACE-DIRECTION` 清零）；`covers_ac` 与任务范围覆盖齐全（`TASK-CONTEXT-INCOMPLETE`/`TASK-SLICE-SET-MATCH` 清零，生成区 ≤64KB）；`task-list.md` 存在且 `TASKLIST-CONSISTENCY` 清零（含同目录、task-order 执行顺序/并行/依赖顺序、并行任务写域不重叠）；TP/TC/TASK 均有当前哈希 Critic 通过记录（TASKLIST 活文档除外） |
| G4 | `docpack verify --task <TASK>`；经确认的 `.sdlc/plans/<TASK>.json` | TASK 就绪（`covers_ac` 与 §3 compact 上下文校验通过）、计划与验证命令明确可开工 |
| G5 | `lint --path <DELIVERY> --junit .sdlc/evidence/*.xml`、`trace --junit`、`stage-check --phase G5 --task <TASK>` | 代码/测试/DELIVERY/JUnit/Critic 齐全；`--task` 校验计划合法（`TASK-PLAN-MISSING`）、计划外改动已在 DELIVERY §3 登记（`TASK-PLAN-MISMATCH`）、改动在 `write_scope`/`doc_scope` 且不触碰受保护路径（`TASK-SCOPE-DIFF`）、`evidence_hash` 与当前代码/JUnit/计划一致（`G5-EVIDENCE-STALE`；Git 模式前序任务共享代码文件被后续 pass 审查记录证据快照覆盖视为已继承，计划/JUnit 变化仍 stale）；任务清单更新任务索引与已交付 AC 状态；上游变更须 `CR-IMPACT-SYNC` 清零 |
| G6 | `trace --junit <xml>`、`stage-check --phase G6` | TR、BUG（如有缺陷）、全量 JUnit、回归记录齐全；全部有效 AC 开发完成且测试通过/不适用；`TASKLIST-CONSISTENCY` 清零 |
| G7 | `lint`、`trace`、`stage-check --phase G7` | RELEASE/ITER/RUNBOOK 齐全 |
| G8 | `trace`、`stage-check --phase G8` | REVIEW 复盘/审查记录、上线验证与改进项齐全 |

结果观测与行为评测：

- `node docs/00-governance/scripts/sdlc-gate.cjs report --repo-root . --json`：只读聚合审查通过率/轮次/finding 分布、TASK 生成区体积（64KB 软预算计数）、DELIVERY 证据与计划覆盖、受管文档计数与可选 `.sdlc/evals/summary.json`；不写文件、不阻断（exit 0；环境错误 exit 2）。
- `node evals/run-evals.mjs --self-test`：零模型自检 harness（`verify-all --full` 已含 `evals-self-test`）；`--agent-cmd` 可接外部 Agent 跑 8 个语料任务（见 [evals/README.md](../../evals/README.md)）。

自动独立 Critic 流程（技能内自动完成，人类无需派发或签名）：

1. 技能先运行适用机器门禁至零 error，再调用 `review pack --file <文档>` 生成只读审查材料（当前快照与检查项；DELIVERY 另含 `delivery_evidence` 与 `evidence_hash`；v4.1 起材料含 `review_policy` 快照与完整性字段模板/指令，建议同时传 `--author-session <作者会话>` 或设置 `SDLC_AUTHOR_SESSION`）。
2. 技能派生只读、全新上下文的 Critic 子会话，只审查结果正确性（内容、一致性、可测性、可追溯、安全、测试证据、代码缺陷）；首轮须一次列全全部阻断 findings；变更集可批量 `review pack --files <doc1,doc2,...>`（`critic-report-bundle/v1`、`bundle_hash`、`targets[]`）。
3. Critic 输出 `critic-report.json`（含 target/target_hash/verdict/findings；DELIVERY 另含 `evidence_hash`；v4.1 起另须含 `critic_session`、`standards_checked[]` 与 DELIVERY 的 `verification_runs[]`；建议附 `coverage`，`review submit` 会将其写入 `.sdlc/reviews/<hash16>.json` 并纳入哈希链）；技能调用 `review submit --author-session <作者会话>`（或环境变量 `SDLC_AUTHOR_SESSION`）校验并记录（含当前周期 `attempts` 历史、`provenance`；批量用 `review submit --files ... --report <bundle-report.json>` 逐文档写入）；证据可信度校验失败即 exit 1 且不写审查记录。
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
