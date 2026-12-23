# <项目> 研发仓库

**负责人**：___（代码所有者，见 `docs/00-governance/ownership-matrix.md`）
**仓库用途**：承载项目代码与研发文档（需求 → 任务包 → 代码 → 测试 → 发布），文档默认放在 `docs/`。
**本地启动**：___（环境依赖、构建、启动、测试命令；代码入库后补充）

本仓库同时承载代码与研发文档。文档默认放在 `docs/` 内，与代码同版本管理；确需放到飞书等外部平台的文档，在 `docs/README.md` §3 登记，通过 MCP 读写，仓库不保存正文副本。

## 先读什么

| 你是 | 从哪里开始 |
|---|---|
| Agent | `AGENTS.md` → `docs/standards/AGENTS.md` → 任务包 §2 引用区 |
| 研发 | `docs/README.md`（文档索引与目录结构） |
| 需求负责人 | `docs/requirements/`：L1 需求总纲 → L2 模块需求文档 → L3 特性卡 |
| 项目负责人 | `docs/00-governance/`（所有权矩阵、单一事实源规则、追溯矩阵、模板） |

文档层级：**L1 需求总纲 → L2 模块需求文档 → L3 特性卡 → L4 任务包**。任务包是最小开发单位，也是 Agent 的唯一上下文入口。

## 目录

| 路径 | 内容 |
|---|---|
| `AGENTS.md` | Agent 入口（读取顺序、上下文边界、禁止事项） |
| `docs/README.md` | 文档索引、编号规则、状态、门禁 |
| `docs/standards/` | 规范副本（17 份规范 + AGENTS.md 索引，整体替换升级） |
| `docs/00-governance/` | 治理文件、21 份模板、7 个脚本、变更请求、审计/评审 |
| `docs/requirements/` | 需求总纲、模块需求文档、特性卡 |
| `docs/design/<域>/` | 技术方案、ADR、接口与契约、数据库设计、UI/UX |
| `docs/tasks/<域>/<特性>/` | 任务包、交付说明 |
| `docs/testing/<域>/` | 测试计划、用例集、测试报告、缺陷登记 |
| `docs/project/` | 迭代计划、发布计划与记录 |
| `docs/operations/` | 值班手册、故障复盘、安全事件 |
| `docs/examples/` | 任务包填写示例 |
| `sdlc-skills/` | 团队角色技能包（安装、完整手册见 `sdlc-skills/README.md`） |

## 校验脚本

```powershell
# 文档模板、头部字段、状态、评审/确认格式、模板章节、占位符、FEAT FR↔AC、API 关联接口项与契约配套检查（扫描含 reviews/）
pwsh docs/00-governance/scripts/doc-lint.ps1

# 需求侧零技术内容检查（PRD / MOD / FEAT）
pwsh docs/00-governance/scripts/check-req-layering.ps1

# 任务包引用区校验 / 生成区构建 / 上游变更后刷新
pwsh docs/00-governance/scripts/docpack.ps1 verify  docs/tasks/<域>/<特性>/<任务包>.md
pwsh docs/00-governance/scripts/docpack.ps1 build   docs/tasks/<域>/<特性>/<任务包>.md
pwsh docs/00-governance/scripts/docpack.ps1 refresh docs/tasks/<域>/<特性>/<任务包>.md

# 双向追溯预检（需求→设计→任务→测试→发布→事件；反向可回查；输出结构与 §2 覆盖完成度）
pwsh docs/00-governance/scripts/check-traceability.ps1 -Strict
pwsh docs/00-governance/scripts/check-traceability.ps1 -Strict -RequireComplete

# 从特性卡 §7 单边“依赖特性”生成反向依赖索引
pwsh docs/00-governance/scripts/build-dependency-index.ps1

# 规范库与规范源目录比对（-Apply 整体覆盖）
pwsh docs/00-governance/scripts/sync-standards.ps1 -Source <规范源目录>
pwsh docs/00-governance/scripts/sync-standards.ps1 -Source <规范源目录> -Apply
```

## 规范升级

`docs/standards/` 是技能包 kit 快照的整体副本（17 份规范 + AGENTS.md 索引）。升级时用 `install-kit.ps1 -Action upgrade` 整体替换，不零散改正文；替换后检查 `AGENTS.md`、模板中的章节引用是否仍成立。

## SDLC 全流程与 sdlc-skills 技能使用

`sdlc-skills/` 是团队各角色使用的技能包（当前技能包 v1.3.0、kit 1.2.0）：14 个 `sdlc-*` 技能 + 预装 `grilling`、`test-driven-development`，共 16 个。安装、完整逐技能说明、常见场景与 kit 维护见 `sdlc-skills/README.md`。**Agent 自动起草并填齐可推导内容与执行证据，成员只做关键判断、评审签字与本人状态变更；代码与文档均遵守“变更自上而下、下游不反改上游”，Agent 不替成员评审，不把文档状态改为“已生效/已废弃”。**

```powershell
# 安装 / 升级 / 检查
pwsh sdlc-skills/install.ps1
pwsh sdlc-skills/install.ps1 -Force
pwsh sdlc-skills/install.ps1 -Check

# 项目 kit 初始化 / 检查 / 升级
pwsh sdlc-skills/sdlc-install/scripts/install-kit.ps1 -Action init    -ProjectRoot <项目根>
pwsh sdlc-skills/sdlc-install/scripts/install-kit.ps1 -Action check   -ProjectRoot <项目根>
pwsh sdlc-skills/sdlc-install/scripts/install-kit.ps1 -Action upgrade -ProjectRoot <项目根>
```

### 全流程速查：阶段、角色、技能、输入、输出

| 阶段 | 执行角色 | 技能 | 主要输入 | 主要输出 | 关键门禁 |
|---|---|---|---|---|---|
| 0 初始化/升级 | R10 项目负责人 | `sdlc-install` | 项目根、kit 策略、升级决定 | `AGENTS.md`、`README.md`、docs 骨架、规范/模板/脚本、`kit-manifest.json` | `install-kit check`；`seed` 冲突由 Agent 生成差异与建议合并稿、R10 确认签字 |
| 1 需求 | R1 需求负责人 | `sdlc-to-requirements`（强制 `grilling`） | 用户意图、现有 PRD/MOD/FEAT、状态/审批证据 | PRD、MOD、FEAT 草稿；拆分粒度与阶段结论；评审清单 | `check-req-layering`、`doc-lint`；人工评审后生效 |
| 2 技术方案/架构 | R2 技术负责人 | `sdlc-to-tech-design`（强制 `grilling`） | 已生效 MOD、FEAT、AC、约束 | TD（16 节，含 §6 表清单、§7 接口清单）、ADR 提议、评审清单 | 澄清摘要确认；Agent 起草对比/建议与 ADR，架构决策由决策人确认签字；`doc-lint` |
| 3 接口设计 | R3 接口提供方 | `sdlc-to-api`（强制 `grilling`） | 已生效 TD §7、FEAT/AC、兼容要求 | 接口文档（头部关联 `IF-`，§1 建 `IF → API + operationId` 映射）+ `.openapi.yaml` 契约、评审清单 | 接口项属于 TD §7；文档与契约同 MR；`doc-lint -Strict` |
| 4 数据库设计 | R4 数据设计负责人 | `sdlc-to-database`（强制 `grilling`） | 已生效 TD §6 基线、数据与迁移/回滚要求 | DB 设计（§1 引用 TD §6 基线并记录逐表五项细化/差异；字段/类型/索引/迁移/回滚）、评审清单 | 表范围与数据主权属于 TD §6，越界须先 CR 修订 TD/ADR；表结构变更按第 15 章评审；不执行生产库 |
| 5 UI/UX 设计 | R5 设计人员 | `sdlc-to-uiux`（强制 `grilling`） | 已生效 MOD、FEAT/AC、TD 约束 | UIUX 设计稿与标注、评审清单 | 头部含 MOD+FEAT；共享页面列全 FEAT；`doc-lint` |
| 6 任务包 | R6 开发负责人 | `sdlc-to-tasks`（强制 `grilling`） | 已生效 PRD/MOD/FEAT/TD/API/DB/UIUX、R10 迭代计划 | L4 任务包（A 编写区 / B 引用区 / C 生成区；Agent 起草、R6 确认）、评审清单 | 引用全部生效；`docpack build` 后 `verify`；无阻塞 CR |
| 7 实现与自检 | R6 / 开发者 | `sdlc-implement` + `test-driven-development` | 明确指定的已生效任务包、`docpack verify`、代码库、编码规范 | 测试与代码（RED→GREEN→REFACTOR）、自检报告、交付说明、MR | 先 verify，范围确定后加载 TDD；交付说明过 `doc-lint`；人工评审 |
| 8 测试设计 | R7 测试人员 | `sdlc-to-testing`（强制 `grilling`） | 已生效 FEAT（全部 AC）、设计、任务包 | TP 测试计划、TC 测试用例集、评审清单 | `doc-lint`；只做设计，不写 TR/BUG |
| 9 测试执行 | R7 测试人员 | `sdlc-test-execution` | 明确测试范围/结果任务、已生效 TP/TC、版本/环境/准入、真实执行记录 | 执行记录、TR 测试报告、BUG 登记与回归记录 | Agent 自动归集真实事实、统计与字段并预填准出建议草稿；不关闭缺陷、不定级/改级、不做准入准出决定；R7 复核签字、R10 决定 |
| 10 发布 | R8 发布负责人 | `sdlc-to-release` | 版本号、发布范围、已生效 TR、交付说明、DB 迁移/回滚 | 发布计划与记录（§1–§10） | 发布前六项逐项给证据；§1/§7 引用 TR；不执行发布 |
| 11 运维与事件 | R9 运维与安全 | `sdlc-to-operations` | 事实/日志/时间线、关联发布版本、涉及 FEAT/TASK | 值班手册、故障复盘 INC、安全事件 SEC | 时间线带来源、脱敏、不追责；改进项交 R10 入矩阵 §4 |
| 持续治理 | R10 项目负责人 | `sdlc-governance` | 各角色事实、追溯矩阵、评审记录、排期决定 | 追溯矩阵、设计决策记录、评审报告（`reviews/`）、迭代计划、外部平台登记 | 事实归集不改状态列；`check-traceability -Strict`（发布前 `-RequireComplete`）；`doc-lint -Strict`；变更自上而下 |
| 横切变更 | 任一角色 | `sdlc-change-request` | 目标文档、变更内容/理由/影响 | CR 记录、处置结论 | 不直接改目标文档；未结清阻塞下游；争议升级 R10 |

**多迭代口径**：需求侧不写迭代编号/版本/排期，迭代归属只由 R10 迭代计划维护；可独立验收的迭代能力拆多个 FEAT；内部里程碑保持一个 FEAT、拆多个任务包跨迭代；任务包完成不等于 FEAT 验收，全部 AC 完成且 R1 验收后才将矩阵状态改为“已验收”；同一 FEAT 分批验收暂不支持，先拆 FEAT，确无法拆分需 R10 批准的受控例外。

**双向追溯链**：`PRD → MOD → FEAT → TD/UIUX/ADR → API/DB → TASK → 代码提交 → TC → TR → BUG → RELEASE → INC/SEC（矩阵 §4）`，由 `traceability-matrix.md` 与 `check-traceability.ps1` 维护。

### 各技能使用说明与示例

- **`sdlc-install`**（R10）：输入项目根与操作类型；输出项目 kit 与 `kit-manifest.json`。
  示例：`用 sdlc-install 对 C:\work\prepaid-card 执行初始化；若存在同名不同内容文件先列冲突清单并停止，完成后运行 install-kit.ps1 -Action check。`
- **`sdlc-governance`**（R10）：输入各角色事实、矩阵与迭代决定；输出矩阵事实更新、评审报告、设计决策记录、迭代计划、外部平台登记。
  示例：`用 sdlc-governance 归集 TASK-CARD-01-01、TR-CARD-v1.1 与 v1.0 发布事实，更新追溯矩阵并运行 check-traceability -Strict；状态列只给建议，由我确认。`
- **`sdlc-to-requirements`**（R1）：输入需求/变更、现有 PRD/MOD/FEAT 与阶段证据；输出 L1/L2/L3 草稿、拆分与阶段结论、评审清单，并运行 `check-req-layering`、`doc-lint`。
  示例：`用 sdlc-to-requirements 为 MOD-CARD 新增“退款申请”；FEAT-CARD-01 开发中未验收，先判定拆新 FEAT 还是变更，加载 grilling 澄清规则与 AC，再生成草稿，不写迭代号或技术实现。`
- **`sdlc-to-tech-design`**（R2）：输入已生效 MOD/FEAT/AC 与约束；输出 TD、ADR 提议、评审清单。
  示例：`用 sdlc-to-tech-design 为 FEAT-CARD-01 编写 TD-CARD-001，先加载 grilling 澄清事务边界与幂等；架构决策另起草 ADR（保持“提议”），等我确认后再落正文。`
- **`sdlc-to-api`**（R3）：输入已生效 TD §7 与接口项、FEAT/AC；输出接口文档（头部关联 `IF-`，§1 建 `IF → API + operationId` 映射）与同名 OpenAPI 契约、评审清单。
  示例：`用 sdlc-to-api 根据 TD-CARD-001 §7 的 IF-CARD-01 编写 POST /v1/cards/orders 的 API-CARD-001 与 OpenAPI 契约；先澄清错误码、幂等与兼容策略，若 TD §7 未列该接口项则停止走 CR。`
- **`sdlc-to-database`**（R4）：输入已生效 TD §6 基线、数据与迁移/回滚要求；输出 DB 设计（§1 引用基线并记录逐表五项细化/差异）、迁移与回滚说明、评审清单。
  示例：`用 sdlc-to-database 根据 TD-CARD-001 §6 基线为 t_card_order 编写 DB-CARD-001，在已批准表内细化字段/索引并记录差异；新增/删除表或突破基线先走 CR，不要连接或执行生产数据库。`
- **`sdlc-to-uiux`**（R5）：输入已生效 MOD/FEAT/AC、TD 约束；输出 UIUX 设计稿与标注、评审清单。
  示例：`用 sdlc-to-uiux 为 FEAT-CARD-01 购卡确认页编写 UIUX-CARD-001，头部写明 MOD-CARD 与 FEAT-CARD-01；先澄清状态、异常文案与令牌，共享页面在 §1 列全覆盖 FEAT。`
- **`sdlc-to-tasks`**（R6）：输入已生效上游文档与 R10 迭代计划；输出 L4 任务包（A 编写区 / B 引用区 / C 生成区，Agent 起草、R6 确认）与评审清单。
  示例：`用 sdlc-to-tasks 为 FEAT-CARD-01 拆分 TASK-CARD-01-01，只含下单校验、幂等与持久化；先加载 grilling 澄清边界，起草 A 编写区并自动填写 B 引用区，运行 docpack build 与 verify，待确认项汇总给我签字确认；不要写交付说明。`
- **`sdlc-implement`**（R6/开发者）：输入明确指定的已生效任务包与通过 verify 的上下文；输出测试与代码、自检报告、交付说明、MR。
  示例：`用 sdlc-implement 按 TASK-CARD-01-01 实现并修复 BUG-CARD-001；先确认任务包生效并 docpack verify，范围确定后加载 test-driven-development，按 RED→GREEN→REFACTOR 实现，自检后生成交付说明并运行 doc-lint。`
- **`sdlc-to-testing`**（R7）：输入已生效 FEAT（全部 AC）与设计/任务包；输出 TP 测试计划、TC 用例集、评审清单。
  示例：`用 sdlc-to-testing 为 FEAT-CARD-01 编写 TP-CARD-001 与 TC-CARD-01-001，先加载 grilling 澄清环境、数据与边界，确保 AC-CARD-01-01/02 全覆盖；只做测试设计，不执行、不写 TR/BUG。`
- **`sdlc-test-execution`**（R7）：输入明确测试范围或结果任务、已生效 TP/TC、版本/环境/准入、真实执行记录；输出执行记录、TR、BUG 登记与回归记录。
  示例：`用 sdlc-test-execution 对 FEAT-CARD-01 v1.1 回归执行 TP-CARD-001/TC-CARD-01-001；先核对版本、环境与准入，记录真实结果，失败登记 BUG 并更新回归记录，出 TR-CARD-v1.1；不要关闭缺陷、改级别或做准出决定。`
- **`sdlc-to-release`**（R8）：输入版本号、发布范围、已生效 TR、交付与迁移/回滚证据；输出发布计划与记录（§1–§10）。
  示例：`用 sdlc-to-release 为 v1.0 编写发布计划与记录，范围 FEAT-CARD-01，引用 TR-CARD-v1.1、TASK-CARD-01-01 交付说明与 DB-CARD-001 迁移/回滚；发布前六项逐项给证据，不要执行发布。`
- **`sdlc-to-operations`**（R9）：输入真实事实、日志/时间线、关联发布版本与 FEAT/TASK；输出值班手册、INC 复盘或 SEC 事件。
  示例：`用 sdlc-to-operations 根据日志和时间线编写 INC-20261222-01，关联 v1.0、FEAT-CARD-01、TASK-CARD-01-01；时间线标来源、脱敏、不追责，改进项列明交 R10 入矩阵 §4。`
- **`sdlc-change-request`**（任一角色）：输入目标文档、变更内容/理由/影响；输出 CR 记录与处置结论。
  示例：`用 sdlc-change-request 由 R3 向 TD-CARD-001 §7 提出新增“取消下单”接口，写清理由与影响；不要直接改 TD，等 R2 给处置结论。`
- **`grilling`**（预装）：设计类技能强制加载的澄清方法；输入已有文档与待澄清问题，输出基于项目事实的问题与确认摘要。
  示例：`先用 grilling 澄清哪些是硬约束、哪些可从项目文件推断、哪些必须由我确认；给出推理依据，等我确认摘要后再写文档。`
- **`test-driven-development`**（预装）：`sdlc-implement` 在范围确定后强制加载；输入任务包 AC 与实现范围，输出 RED→GREEN→REFACTOR 的测试、代码与运行证据。
  示例：`范围已确定，加载 test-driven-development：先为 AC-CARD-01-02 写失败测试并确认 RED，再最小实现到 GREEN，最后重构并跑全量测试；不要先写实现再补测试。`

### 共同门禁（所有技能）

1. **意图与范围**：不明确先只读项目，能唯一推断则给出依据并请用户确认；无法推断或冲突立即停止，不带着不明确执行。
2. **冲突检查**：核对目标存在性、状态、上游生效情况、角色归属与内容矛盾；冲突停止说明。
3. **上下文充分**：不足先读项目文件；仍不足或上游未生效立即停止澄清，不编造。
4. **单一事实源**：只写本角色文档；他人文档走 CR；任务包 §2/§3 只由 `docpack.ps1` 维护。
5. **先澄清后写**：设计类技能加载 `grilling`，确认摘要后才写正文。
6. **评审与分工**：Agent 自动起草并预填可推导内容、自检与评审要点；成员只做关键判断、复核确认、签字（本人填写“评审/确认”，格式为 `待评审` 或 `<姓名> <YYYY-MM-DD> <通过|有条件通过|不通过>`）并改状态，Agent 不代签、不代改状态；评审报告用 `review-report-template.md`，无独立评审须标 `self-review（未独立评审）`。
7. **实现与测试执行专项**：`sdlc-implement` 必须明确已生效任务包且 verify 通过；`sdlc-test-execution` 必须明确范围/结果任务且 TP/TC 已生效，不关闭缺陷、不改级别优先级、不做准入准出决定。
8. **外部平台**：默认仓库 `docs/`；外部平台先在 `docs/README.md` §3 登记，经 MCP 读写，仓库不保存正文副本；MCP 在首次登记外部文档时接入。
9. **改动清单与漂移检查**：每次任务完成列出全部新增/修改/删除文件，核对文档、脚本、版本号、测试、引用与 Git 工作区/远端一致；存在漂移须如实说明并处理（《Agent 协作与使用规约》5.5）。
10. **上下游单向变更**：下游不得反向修改所依赖的上游；上游缺口/越界走变更请求，上游修订并生效后再刷新下游；上游不提前绑定下游编号、路径或待补链接（5.6）。
11. **验证证据与完成门禁**：结论必须附实际命令/检查项、退出码或结果、文件/章节与证据等级（实测/推断/猜测）；未执行/未覆盖不得写成通过；新增校验须配可失败的负向用例（5.7）。

### 演练结论与过度设计提示（2026-12-22，历史记录）

- 演练性质说明：该次为**文档与脚本级模拟演练**，没有逐个真实调用 16 个 Agent skill，验证的是模板产物、脚本门禁与流程数据能否跑通；各 skill 的真实触发、澄清问答、停止条件与输入输出按需另行逐项实测。
- 临时项目完整的流程级数据演练覆盖：kit 初始化、PRD/MOD/两 FEAT、TD/ADR/API/DB/UIUX、任务包与 `docpack`、TDD 实现（先 RED 后 GREEN）、TP/TC、首轮 TR + BUG、回归 TR、发布、事件复盘、CR 与双向追溯；该次历史结果不代替升级后在当前 kit 上重新运行 `doc-lint -Strict`（必要时加 `-RequireComplete`）与 `check-traceability -Strict` 的实测结论。
- **过度设计提示**：单个小特性全流程约产生 19 份文档 + 1 份契约，设计类环节均要求澄清，流程偏重。建议按需裁剪：纯后端不做 UIUX、不改表不做 DB、不改接口不做 API、无架构决策不做 ADR；不涉及的领域不建空文档，但已触发领域的评审、自检与追溯不能跳过。完整手册见 `sdlc-skills/README.md`。