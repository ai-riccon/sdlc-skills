# sdlc-skills

面向研发团队各角色的 SDLC 技能包：文档编写、按任务包编码实现与自检、按范围执行测试，完全遵循项目 `AGENTS.md`、`docs/standards/`（17 份规范 + AGENTS.md 索引）与 `docs/00-governance/`（所有权矩阵、单一事实源规则、21 份模板、7 个脚本）。**Agent 负责自动起草文档、填齐可推导内容与执行证据，并由脚本自动回填可计算字段；成员只做关键判断、评审确认、签字与本人状态变更。** Agent 不替成员评审，也不把文档状态改为“已生效/已废弃”。

- 技能包版本：v1.3.0
- 项目 kit 版本：v1.2.0
- 许可证：MIT

## 1. 安装与升级

```powershell
# 默认安装到当前用户的 Agent skills 目录：~/.agents/skills
pwsh ./install.ps1

# 安装到项目级目录或其他 Agent 的 skills 目录
pwsh ./install.ps1 -Target <repo>/.agents/skills

# 升级已安装技能（覆盖前自动备份旧目录）
pwsh ./install.ps1 -Force

# 检查是否已安装且为最新
pwsh ./install.ps1 -Check
```

安装后共有 16 个技能：14 个 `sdlc-*` 技能，以及预装的 `grilling`、`test-driven-development`。也可以由 Agent 直接加载仓库内的 `<skill>/SKILL.md`。

初始化或升级项目文档体系由 **R10 项目负责人** 执行 `sdlc-install`，或直接运行：

```powershell
pwsh <skills_dir>/sdlc-install/scripts/install-kit.ps1 -Action init    -ProjectRoot <项目根>
pwsh <skills_dir>/sdlc-install/scripts/install-kit.ps1 -Action check   -ProjectRoot <项目根>
pwsh <skills_dir>/sdlc-install/scripts/install-kit.ps1 -Action upgrade -ProjectRoot <项目根>
```

- `replace`：模板、脚本、规范库随 kit 整体更新，覆盖前备份到 `.sdlc-backup/<时间>/`；
- `seed`：`AGENTS.md`、`README.md`、`docs/README.md`、治理种子等本地未改过才自动更新，改过则保留并列出冲突；Agent 为每个冲突生成差异与建议合并稿，R10 确认签字后合并；
- `living`：`traceability-matrix.md`、`design-decisions.md` 只初始化，永不覆盖；
- 版本与文件哈希记录在 `docs/00-governance/kit-manifest.json`。

## 2. SDLC 全流程速查：阶段、角色、技能、输入、输出

文档层级固定为 **L1 需求总纲（PRD）→ L2 模块需求（MOD）→ L3 特性卡（FEAT）→ L4 任务包（TASK）**；任务包是最小开发单位，也是 Agent 实现任务的唯一上下文入口。全流程由追溯矩阵串联，`check-traceability.ps1` 同时做自上而下与自下而上检查。

| 阶段 | 何时进入 | 执行角色 | 技能 | 主要输入 | 主要输出 | 门禁与人工确认 |
|---|---|---|---|---|---|---|
| 0 初始化/升级 | 新项目、kit 升级 | R10 项目负责人 | `sdlc-install` | 项目根、kit 快照与策略、升级决定 | `AGENTS.md`、`README.md`、`docs/` 骨架、17 份规范 + AGENTS.md 索引、21 份模板、7 个脚本、`kit-manifest.json` | `install-kit.ps1 -Action check`；`seed` 冲突由 Agent 生成差异与建议合并稿、R10 确认签字 |
| 1 需求 | 新需求、既有需求变更 | R1 需求负责人 | `sdlc-to-requirements`（强制 `grilling`） | 用户意图、现有 PRD/MOD/FEAT、状态与审批证据、阶段判定信息 | PRD / MOD / FEAT 草稿、粒度与阶段判定、评审清单 | `check-req-layering.ps1`、`doc-lint.ps1`；R1 评审后本人改状态为“已生效” |
| 2 技术方案/架构 | 上游需求已生效，进入设计 | R2 技术负责人 | `sdlc-to-tech-design`（强制 `grilling`） | 已生效 MOD、FEAT、AC、约束与现状 | TD（16 节，含 §4 架构视图、§6 表清单基线与数据主权、§7 `IF-`/`MSG-` 接口项清单）、ADR（保持“提议”）、评审清单 | 澄清摘要经用户确认；Agent 起草方案对比/建议与 ADR，架构决策由决策人评审选定并签字采纳；`doc-lint.ps1` |
| 3 接口设计 | TD §7 已列接口项 | R3 接口提供方 | `sdlc-to-api`（强制 `grilling`） | 已生效 TD §7、FEAT/AC、现有接口与兼容要求 | 接口文档（头部声明关联接口项 `IF-`，§1 建 `IF → API + operationId` 映射）+ 同名 `.openapi.yaml` 契约、评审清单 | 必须属于生效 TD §7；文档与契约同 MR；`doc-lint.ps1 -Strict` |
| 4 数据库设计 | TD §6 表清单与基线已生效 | R4 数据设计负责人 | `sdlc-to-database`（强制 `grilling`） | 已生效 TD §6 表清单与架构约束基线、数据量/迁移/回滚约束 | DB 设计（§1 引用 TD §6 基线并记录逐表五项细化/差异、字段、索引、迁移与回滚脚本说明）、评审清单 | 表清单与数据主权以 TD §6 为准，新增/删除表或突破基线须先 CR 修订 TD；在已批准表内细化字段/索引属 R4；表结构变更按规范第 15 章评审；不连接、不执行生产库 |
| 5 UI/UX 设计 | 需求/架构已生效，涉及页面或界面变更 | R5 设计人员 | `sdlc-to-uiux`（强制 `grilling` + 内置 `design-guidance`；可选外部 `ui-ux-pro-max`） | 已生效 MOD、FEAT/AC、TD/ADR 约束、现有页面/设计系统、确认后的候选设计基线（可选） | UIUX 设计稿与标注（头部含 MOD + FEAT）、评审清单 | 共享页面在 §1 列全部覆盖 FEAT；候选设计基线经 R5/用户确认后写入 UIUX；禁止 `--persist` 生成第二事实源；页面/令牌变更按版本审批 |
| 6 任务包 | 设计与测试前置文档就绪，且 R10 已排迭代 | R6 开发负责人 | `sdlc-to-tasks`（强制 `grilling`） | 已生效 PRD/MOD/FEAT/TD/API/DB/UIUX、R10 迭代计划、既有任务包 | L4 任务包（A 编写区 / B 引用区 / C 生成区；Agent 起草、R6 确认）、评审清单 | 所有引用“已生效”；Agent 起草 A/B 区，`docpack.ps1 build` 生成并在开工前 `verify` 通过；无阻塞 CR |
| 7 实现与自检 | 任务包已生效且明确指定任务范围 | R6 / 开发者 | `sdlc-implement`；范围确定后强制加载 `test-driven-development` | 已生效任务包、通过的 `docpack verify`、代码库、编码规范、未结清 CR 情况 | 测试与代码（RED→GREEN→REFACTOR）、自检报告、交付说明、MR | 不明确任务包即停止；实现完成自检，交付说明通过 `doc-lint.ps1`；人工代码评审 |
| 8 测试设计 | 特性可测或任务包已拆分，准备测试 | R7 测试人员 | `sdlc-to-testing`（强制 `grilling`） | 已生效 FEAT（全部 AC）、相关设计、任务包、测试规范 | TP 测试计划（按域/版本/迭代）、TC 测试用例集（按特性，覆盖全部 AC）、评审清单 | `doc-lint.ps1`；R7 评审后生效；不执行测试、不产出 TR/BUG |
| 9 测试执行 | 明确指定测试范围或结果任务 | R7 测试人员 | `sdlc-test-execution` | 范围/结果任务、已生效 TP/TC、被测版本、环境与准入核对、真实执行事实/记录 | 执行记录、TR 测试报告、BUG 缺陷登记/回归记录 | Agent 自动归集真实事实与统计、预填准出建议草稿；不判定/改缺陷级别与优先级、不关闭缺陷、不做准入准出决定；R7 复核签字、R10 决定准出；外部缺陷系统走 MCP |
| 10 发布 | TR 已通过且发布前条件具备 | R8 发布负责人 | `sdlc-to-release` | 真实版本号、发布范围、已生效 TR、交付说明、DB 迁移/回滚、发布前检查证据 | 发布计划与记录（§1–§10，§1 引用 TR） | 发布前六项逐项给证据；§7 测试准出引用 TR；热修复/回滚/失败复盘按规范；不执行发布操作 |
| 11 运维与事件 | 需要运行手册、生产故障或安全事件 | R9 运维与安全 | `sdlc-to-operations` | 生产事实、监控/日志/时间线、关联发布版本/发布计划、涉及 FEAT/TASK | 值班手册、故障复盘 INC、安全事件 SEC | 事实与时间线带来源、敏感信息脱敏、不追责；改进项交 R10 登记矩阵 §4 |
| 持续治理 | 全程持续、按需触发 | R10 项目负责人 | `sdlc-governance` | 各角色回传的事实、追溯矩阵、评审记录、排期决定、外部平台登记信息 | 追溯矩阵、设计决策记录、评审报告、迭代计划、`docs/README.md` §3 外部平台登记 | 只做事实归集与格式化，不决定优先级/排期/完成状态；`check-traceability.ps1` |
| 横切变更 | 需要修改他人负责的上游文档 | 任一角色 | `sdlc-change-request` | 目标文档、变更内容/理由/影响分析、既有 CR 状态 | CR 记录（提出方唯一写者）、影响分析与处置记录 | 不直接改目标文档，不替代目标文档审批；未结清阻塞下游；争议升级 R10 裁定 |

### 2.1 多迭代交付口径

- 需求侧（PRD / MOD / FEAT）不写迭代编号、版本或排期；迭代归属只由 R10 在迭代计划中维护。
- 各迭代能独立验收/上线的业务能力 → 同一 MOD 下拆成多个 FEAT。
- 多迭代只是内部开发里程碑、最终统一验收 → 保持一个 FEAT，由 R6 拆多个任务包，R10 排入不同迭代计划。
- 任务包完成或迭代条目完成 **不等于** FEAT 已验收；全部 AC 完成且 R1 验收通过后，矩阵状态才改为“已验收”。
- 同一 FEAT 分批验收/上线当前不支持，先拆 FEAT；确实无法拆分时走受控例外，经 R10 批准并在 FEAT §8 登记 AC 归属与批次方式。

### 2.2 双向追溯链

```text
PRD → MOD → FEAT → TD / UIUX / ADR → API / DB → TASK → 代码提交
     → TC → TR → BUG → RELEASE → INC / SEC（矩阵 §4）
```

`docs/00-governance/traceability-matrix.md` 主表保存特性级追溯；`check-traceability.ps1` 检查：文档引用的编号存在、头部上游字段有效、生效 FEAT 必须登记矩阵、待测试/已验收/已上线 FEAT 有 TC 覆盖全部 AC、已验收/已上线有 TR、已上线有发布计划、任务包/TR/BUG/事件必须登记、事件改进项可追溯。脚本把“引用结构通过”与“矩阵 §2 覆盖完成度”分开输出；发布前用 `-RequireComplete` 要求覆盖项全部为“是/不适用”。

### 2.3 文档与评审硬契约（由脚本校验）

- **上游不预留下游编号/路径**：TD §6 只给表清单、数据主权与架构级约束基线；DB §1 引用基线并记录逐表五项细化/差异，字段/索引在已批准表内由 R4 细化；TD §7 使用稳定 `IF-<域>-<NN>` / `MSG-<域>-<NN>`，API 文档头部声明关联接口项并在 §1 建 `IF → API + operationId` 映射。越界必须先走 CR 修订上游。
- **FEAT 契约**：§6 验收标准表必须含 `对应 FR` 列，每条 FR 至少一条 AC 覆盖，每条 AC 预期结果不得用“正常/正确/符合预期”等模糊表述；§7 只维护单边依赖，不手工写“被依赖特性”。
- **文档确认格式**：评审/确认只允许 `待评审` 或 `<姓名> <YYYY-MM-DD> <通过|有条件通过|不通过>`；状态为已生效/已采纳时不得仍为待评审。
- **评审报告**：使用 `docs/00-governance/reviews/` + `review-report-template.md`，头部含评审编号、日期、范围、评审人、独立性声明（无独立评审必须标 `self-review（未独立评审）`）与状态；正文须记录检查证据（含证据等级）、发现处置与未覆盖风险。
- **Agent 标注**：整份文档由 Agent 起草时只在文首标注一次「由 Agent 生成」并写明依据，不逐节重复设置补签位。

## 3. 角色与技能对应

| 角色 | 主要技能 | 职责边界 |
|---|---|---|
| R1 需求负责人 | `sdlc-to-requirements` | L1/L2/L3 需求文档；拆分粒度与阶段判定；需求侧不写技术内容 |
| R2 技术负责人 | `sdlc-to-tech-design` | TD、ADR；只设计不编码、不改需求 |
| R3 接口提供方 | `sdlc-to-api` | 接口文档与 OpenAPI 契约；不改 TD |
| R4 数据设计负责人 | `sdlc-to-database` | DB 设计与迁移/回滚说明；不执行生产库 |
| R5 设计人员 | `sdlc-to-uiux` | UIUX 设计稿与标注；跨特性共享页面列全 FEAT |
| R6 开发负责人 | `sdlc-to-tasks`、`sdlc-implement` | 任务包拆分；按任务包 TDD 实现与自检、交付说明 |
| R7 测试人员 | `sdlc-to-testing`、`sdlc-test-execution` | 测试设计（TP/TC）与测试执行（记录/TR/BUG）分离 |
| R8 发布负责人 | `sdlc-to-release` | 发布计划与记录；不执行发布 |
| R9 运维与安全 | `sdlc-to-operations` | 值班手册、故障复盘、安全事件 |
| R10 项目负责人 | `sdlc-install`、`sdlc-governance` | kit 初始化/升级、治理文件与追溯矩阵、迭代计划 |
| 任一角色 | `sdlc-change-request` | 向他人负责的上游文档提变更请求 |

## 4. 逐技能使用说明与示例

以下示例均为可直接对 Agent 使用的 prompt 写法。执行任何技能前，Agent 都会先判断意图、任务范围、项目现状与上下文是否明确；不明确或有冲突时会停止询问，不会猜测执行。

### 4.1 `sdlc-install`（R10，阶段 0）

- **输入**：目标项目根目录、是否初始化或升级、冲突处理决定。
- **输出**：kit 文件（`AGENTS.md`、`README.md`、`docs/` 骨架、规范、模板、脚本、治理种子）与 `docs/00-governance/kit-manifest.json`；冲突清单。
- **示例**：

```text
用 sdlc-install 对 C:\work\prepaid-card 执行初始化。若存在同名不同内容的文件，先停止并列出冲突清单，不要覆盖；确认后再继续。完成后运行 install-kit.ps1 -Action check 并把结果给我。
```

- **边界**：只操作 kit 文件，不写业务需求/设计文档，不改文档状态；升级时 `living` 文件永不覆盖。

### 4.2 `sdlc-governance`（R10，持续治理）

- **输入**：各角色提供的真实状态与证据、追溯矩阵、迭代决定、外部平台登记信息。
- **输出**：追溯矩阵更新（事实归集与建议）、设计决策记录、评审报告、迭代计划、`docs/README.md` §3 外部平台登记。
- **示例**：

```text
用 sdlc-governance 归集 TASK-CARD-01-01、TR-CARD-v1.1 和 v1.0 发布记录的事实，更新追溯矩阵 §1 对应行并运行 check-traceability.ps1。状态列只给出建议，列在评审清单里由我确认，不要直接替 R10 拍板。
```

- **边界**：不决定优先级/排期/完成状态，不修改矩阵状态列；不编造未提供的事实。

### 4.3 `sdlc-to-requirements`（R1，阶段 1）

- **输入**：用户需求或变更描述、现有 PRD/MOD/FEAT、审批/阶段证据；设计前会加载 `grilling`。
- **输出**：PRD / MOD / FEAT 草稿（按模板）、模块/特性/FR 拆分粒度判定、开发阶段与变更处理结论、评审清单；运行 `check-req-layering.ps1` 与 `doc-lint.ps1`。
- **示例**：

```text
用 sdlc-to-requirements 为 MOD-CARD 新增“退款申请”需求。已有 FEAT-CARD-01 处于开发中且未验收，请先判定应拆新 FEAT 还是在既有 FEAT 上变更，加载 grilling 澄清退款规则与验收标准，再按模板生成草稿；需求侧不要写迭代号或技术实现，完成后运行两项检查，状态保持草稿。
```

- **边界**：状态不明、审批证据不全或上游未生效即停止；不把状态改为“已生效”；不自行增删需求或定优先级。

### 4.4 `sdlc-to-tech-design`（R2，阶段 2）

- **输入**：已生效的 MOD、FEAT、AC、约束与现状；强制加载 `grilling`。
- **输出**：TD（头部 `对应需求` 同时写 MOD 与 FEAT）、必要 ADR（初始保持“提议”）、评审清单。
- **示例**：

```text
用 sdlc-to-tech-design 为 FEAT-CARD-01 编写技术方案 TD-CARD-001。先加载 grilling 澄清事务边界、幂等和一致性方案，引用已生效的 MOD-CARD、FEAT-CARD-01；如果幂等方案需要架构决策，另起草 ADR-0002（状态保持“提议”），先让我确认架构选择再落正文。
```

- **边界**：不自行选定架构或引入未评审依赖；Agent 起草方案对比、建议与 ADR，ADR 采纳由决策人签字确认；不改需求文档。

### 4.5 `sdlc-to-api`（R3，阶段 3）

- **输入**：已生效的 TD（接口项必须在 §7 清单内）、FEAT/AC、现有接口与兼容要求；强制 `grilling`。
- **输出**：接口文档（头部 `关联接口项` 声明显式覆盖的 `IF-`，§1 逐 endpoint 映射 `IF → API + operationId`）+ 同名 `.openapi.yaml` 契约、评审清单。
- **示例**：

```text
用 sdlc-to-api 根据 TD-CARD-001 §7 为 POST /v1/cards/orders 编写 API-CARD-001 和配套 OpenAPI 契约。先加载 grilling 澄清请求响应、错误码、幂等头和兼容策略；如发现 TD §7 没有该接口，请停止并让我先发起 TD 变更。
```

- **边界**：必须属于生效 TD §7 接口项并完成 `IF → API + operationId` 映射；八项必备内容齐全；契约与文档同一 MR；不改 TD，能力范围不一致先走 CR。

### 4.6 `sdlc-to-database`（R4，阶段 4）

- **输入**：已生效的 TD（表清单与数据主权以 §6 为基线）、数据与迁移/回滚要求；强制 `grilling`。
- **输出**：DB 设计文档（§1 引用 TD §6 基线并记录逐表五项细化/差异；在已批准表内细化字段、类型、索引与约束；迁移与回滚方案）、评审清单。
- **示例**：

```text
用 sdlc-to-database 根据 TD-CARD-001 §6 为 t_card_order 编写 DB-CARD-001，先加载 grilling 澄清数据规模、唯一索引和回滚窗口，补齐迁移与回滚脚本说明；不要连接或执行生产数据库。
```

- **边界**：不得新增/删除 TD §6 表、改变数据主权或突破基线，越界先走 CR 修订 TD/ADR；在已批准表内细化字段与索引属 R4 职责；表结构变更按规范第 15 章单独评审；不执行生产库操作。

### 4.7 `sdlc-to-uiux`（R5，阶段 5）

- **输入**：已生效的 MOD、FEAT/AC、TD/ADR 约束、现有页面与设计规范；强制 `grilling` 及内置 `references/design-guidance.md`；可选外部 `ui-ux-pro-max` 生成的候选设计基线（经 R5/用户确认后作为输入）。
- **输出**：UIUX 设计稿与标注文档（头部必须有 `对应需求 MOD` 与 `对应特性 FEAT`）、评审清单、设计基线来源与确认记录。
- **示例**：

```text
用 sdlc-to-uiux 为 FEAT-CARD-01 的购卡确认页编写 UIUX-CARD-001。先按 design-guidance 检查既有设计系统；若环境已安装 ui-ux-pro-max，生成候选 design-system 作为参考（只输出到临时目录，不要 --persist 写入仓库）；再加载 grilling 澄清页面状态、异常文案和设计令牌，确认后写入文档。头部写清 MOD-CARD 与 FEAT-CARD-01；如果这是多个特性共享的页面，在 §1 列出全部覆盖 FEAT。
```

- **可选外部设计工具**：`ui-ux-pro-max` 不随技能包预装；如团队自行安装，可按 `design-guidance.md` §1 用其生成候选设计基线，但禁止在仓库执行 `--persist` 或以 `MASTER.md`/`tokens.json` 作为权威事实源；最终基线写入 UIUX 文档，外部产物仅登记为设计稿附件。未安装时直接使用内置指南，不阻断流程。
- **边界**：页面/结构/令牌变更遵循版本与审批规则；不替 R1/R2 修改上游；不写前端代码或引入依赖；不将候选设计基线直接视为已确认方案。

### 4.8 `sdlc-to-tasks`（R6，阶段 6）

- **输入**：已生效 PRD/MOD/FEAT/TD/API/DB/UIUX（按需）、R10 迭代计划、已有任务包；强制 `grilling`（任务拆解澄清）。
- **输出**：L4 任务包（A 编写区 / B 引用区 / C 生成区）；Agent 起草可推导内容，`docpack.ps1 build` 自动填充 §2 校验值和 §3 生成区；R6 确认后生效，开工前 `verify`。
- **示例**：

```text
用 sdlc-to-tasks 为 FEAT-CARD-01 拆分 TASK-CARD-01-01，范围只含下单校验、幂等与持久化。先加载 grilling 澄清任务边界和依赖，按模板起草 A 编写区并自动填写 B 引用区的已生效 PRD-001、MOD-CARD、FEAT-CARD-01、TD-CARD-001、API-CARD-001、DB-CARD-001，再运行 docpack build 与 verify，把待确认项列给我签字确认。不要写交付说明。
```

- **边界**：不手改 §2 校验值、§3 生成区；A/B 区由 Agent 起草、R6 确认签字；不写交付说明（由 `sdlc-implement` 产出）；同一 FEAT 多任务包可跨迭代，迭代归属以 R10 计划为准。

### 4.9 `sdlc-implement`（R6 / 开发者，阶段 7）

- **输入**：**明确指定且已生效**的任务包、通过的 `docpack verify`、代码库、适用的编码规范；范围确定后加载 `test-driven-development`（读取 `SKILL.md` 与 `writing-good-tests.md`）。
- **输出**：测试与实现代码（RED→GREEN→REFACTOR）、自检报告、按 `delivery-note-template.md` 的交付说明、MR；交付说明通过 `doc-lint.ps1`。
- **示例**：

```text
用 sdlc-implement 按 TASK-CARD-01-01 实现并修复 BUG-CARD-001。先确认任务包已生效并运行 docpack verify；任务范围确定后加载 test-driven-development，先写失败测试再最小实现，完成自检后生成交付说明并运行 doc-lint。评审和状态变更留给我。
```

- **边界**：不明确指定任务包或任务包未生效即停止；存在未处置/未结清 CR 即停止；Agent 自检并填齐交付说明事实，不替成员评审（不代签、不写评审通过结论），不改 BUG 状态或文档状态。

### 4.10 `sdlc-to-testing`（R7，阶段 8）

- **输入**：已生效 FEAT（尤其全部 AC）、相关设计与任务包、测试规范；强制 `grilling`。
- **输出**：TP 测试计划（按域/版本/迭代一份）、TC 测试用例集（按特性一份，覆盖该 FEAT 全部 AC）、评审清单。
- **示例**：

```text
用 sdlc-to-testing 为 FEAT-CARD-01 编写测试计划 TP-CARD-001 和用例集 TC-CARD-01-001。先加载 grilling 澄清测试环境、数据与边界场景，确保 AC-CARD-01-01、AC-CARD-01-02 都被用例覆盖。只产出 TP/TC，不要执行测试，也不要写 TR 或 BUG。
```

- **边界**：不执行测试、不写 TR/BUG；上游变更批准后同步 TP/TC；发现缺少上游上下文则停止澄清。

### 4.11 `sdlc-test-execution`（R7，阶段 9）

- **输入**：**明确指定的测试范围或结果任务**（模式 A 执行测试 / B 出具或修订 TR / C 登记或更新 BUG，可组合）、已生效 TP/TC、被测版本、环境与准入核对结果、真实执行记录/事实。
- **输出**：执行记录与证据、TR 测试报告、BUG 缺陷登记及回归记录；外部缺陷系统按 MCP 读写。
- **示例**：

```text
用 sdlc-test-execution 对 FEAT-CARD-01 v1.1 回归范围执行测试（TP-CARD-001 / TC-CARD-01-001）。先核对版本、环境和准入条件，记录真实执行结果；失败项登记 BUG，修复后更新回归记录并出具 TR-CARD-v1.1。不要关闭缺陷，不要判定或修改严重级别/优先级，也不要做准出决定。
```

- **边界**：不修改代码或 TP/TC；Agent 自动归集真实事实与统计、填写字段并预填准出建议草稿，但不替 R7 决定建议、不替 R10 做准入/准出决定；不关闭缺陷；无真实执行记录或 R7 提供事实时不得编造 TR/BUG。

### 4.12 `sdlc-to-release`（R8，阶段 10）

- **输入**：真实版本号、发布类型与范围、已生效 TR、任务包交付说明、DB 迁移/回滚方案、发布前检查证据。
- **输出**：发布计划与记录（§1–§10，§1 引用 TR，§7 测试准出引用 TR）。
- **示例**：

```text
用 sdlc-to-release 为 v1.0 编写发布计划与记录。发布范围是 FEAT-CARD-01，引用已生效 TR-CARD-v1.1、TASK-CARD-01-01 交付说明和 DB-CARD-001 迁移/回滚方案；发布前六项逐项列证据。不要执行发布操作，发布结果等我确认后再补记录。
```

- **边界**：不执行发布；不编造版本号或测试结论；热修复/回滚/失败复盘按规范处理，步骤 5 仍可引用测试报告。

### 4.13 `sdlc-to-operations`（R9，阶段 11）

- **输入**：真实事件事实、监控/日志/时间线来源、关联发布版本/发布计划、涉及 FEAT/TASK。
- **输出**：值班手册、故障复盘（INC）或安全事件（SEC）；§1 必须填关联发布版本/发布计划、涉及特性/任务包（没有写“无”）；改进项交 R10 登记矩阵 §4。
- **示例**：

```text
用 sdlc-to-operations 根据我提供的日志和时间线编写故障复盘 INC-20261222-01，关联 v1.0、FEAT-CARD-01、TASK-CARD-01-01。时间线标注来源，敏感字段脱敏，不做追责；列出改进项并告诉我需交给 R10 登记到追溯矩阵 §4。
```

- **边界**：只记录事实，不编造时间线；敏感信息脱敏；不替代 R10 改矩阵。

### 4.14 `sdlc-change-request`（任一角色，横切）

- **输入**：目标文档编号/路径、变更内容、理由、影响分析、相关 CR 状态。
- **输出**：CR 记录（提出方为唯一写者，含 §1–§4）；目标所有者只给处置结论。
- **示例**：

```text
用 sdlc-change-request 由 R3 向已生效的 TD-CARD-001 §7 提出变更：新增“取消下单”接口，说明变更内容、理由、对 API/DB/测试的影响。不要直接修改 TD，等 R2 给出处置结论。
```

- **边界**：不直接改目标文档，不替代目标文档自身审批；未处置/未结清 CR 阻塞相关任务；争议升级 R10 裁定。

### 4.15 `grilling`（预装，设计类技能内部加载）

- **输入**：当前技能阶段、已有项目文档、待澄清问题清单。
- **输出**：基于项目事实的澄清问题、收敛后的确认摘要。
- **使用方式**：由 `sdlc-to-requirements`、`sdlc-to-tech-design`、`sdlc-to-api`、`sdlc-to-database`、`sdlc-to-uiux`、`sdlc-to-tasks`、`sdlc-to-testing` 强制加载对应 `references/grilling-questions.md`；本轮不确定项必须停止澄清，摘要经用户确认后才写正文。
- **示例**（通常不单独调用，而是作为前置步骤）：

```text
先用 grilling 逐项澄清：哪些约束是硬性的、哪些已有项目事实可推断、哪些必须由我确认。每轮只问关键问题，给出你的推断依据，等我确认摘要后再继续写文档。
```

### 4.16 `test-driven-development`（预装，`sdlc-implement` 内部加载）

- **输入**：已生效任务包中的 AC/FR/BR、失败的测试场景、实现范围。
- **输出**：按 RED→GREEN→REFACTOR 循环产生的测试与代码，以及测试运行证据。
- **示例**（通常由 `sdlc-implement` 在范围确定后加载）：

```text
任务范围已确定，加载 test-driven-development：先为 AC-CARD-01-02 写一个会失败的测试并运行确认 RED，再做最小实现让测试通过（GREEN），最后重构并运行全量测试。不要先写实现再补测试。
```

- **边界**：预装内容原样使用，不在包内修改；须读取 `writing-good-tests.md`；测试不得为了通过而弱化断言。

## 5. 所有技能共同遵守的门禁

1. **意图与范围**：先判断用户 prompt 的意图、任务对象与范围；不明确时先只读检查项目，能唯一推断则给出依据并请用户确认；无法推断或存在冲突立即停止并请用户澄清，绝不带着不明确执行。
2. **冲突检查**：核对目标是否存在、状态是否允许、上游是否已生效、是否属于本角色、是否与既有内容矛盾；冲突立即停止说明。
3. **规范读取与上下文充分性**：开始前按 `docs/standards/AGENTS.md` 第二、三节判定触发规范与必读章节，并读取《Agent 协作与使用规约》（`docs/standards/agent-collaboration-guideline.md`）第 2–5 章与附录 B 及对应领域规范触发章节（只读触发章节，不整篇加载），再读项目上下文；仍不足或关键上游未生效立即停止澄清，不用推测或编造补齐。
4. **单一事实源与所有权**：只写本角色文档；上游只引用编号/快照；他人文档走 `sdlc-change-request`；任务包生成区只由 `docpack.ps1` 写入。
5. **设计类先澄清**：加载 `grilling` 及对应问题清单，确认摘要后才写正文。
6. **评审交接与规范符合性 review**：运行 `doc-lint.ps1` 等自检，并按本次读取的规范条款逐项 review 本次执行结果，给出「符合 / 不适用 / 存在例外」、条款编号与证据（命令退出码、文件/章节、核对结果、证据等级）；「必须」级不符先修正，无法修正按对应规范例外的条款登记并停止交接；输出改动清单、自检结果、评审要点、待确认项；Agent 不把文档状态改为“已生效/已废弃”。
7. **改动清单与漂移检查**：每次任务完成按《Agent 协作与使用规约》5.5 列出全部新增、修改、删除文件（路径与变更摘要），核对改动已落实、位置正确、无冲突/重复/遗漏，相关文档、脚本、版本号、测试、生成物与引用一致，以及 Git 工作区/提交/远端状态（如适用）；存在漂移或未同步项须如实说明并处理，无法处理时列为待处理并停止交接，不得声称已完成。
8. **验证证据与完成门禁**：按《Agent 协作与使用规约》5.7，任何“通过/已完成”结论必须附实际命令/检查项、退出码或结果、文件/章节与证据等级（实测/推断/猜测）；未执行或未覆盖项不得写成通过；新增校验须配可失败的负向用例；自审必须标 `self-review（未独立评审）`；未关闭阻断发现不得宣称完成。
9. **上下游单向变更**：变更流自上而下，下游文档不得反向修改所依赖上游正文；发现上游缺口走 `sdlc-change-request`。上游只给稳定编号/基线（TD §6 表清单基线、§7 `IF-`/`MSG-`），下游维护映射/细化，不预留下游编号或产物路径；FEAT 只维护单边“依赖特性”，依赖反向索引由 `build-dependency-index.ps1` 生成。
10. **评审报告与确认格式**：评审/审计报告用 `review-report-template.md`（`docs/00-governance/reviews/`，编号 `REVIEW-<域>-<NNN>`），含证据等级、发现处置与独立性声明；文档“评审/确认”填 `待评审` 或 `<姓名> <YYYY-MM-DD> <通过|有条件通过|不通过>`，已生效/已采纳不得仍为待评审，由责任人本人确认。
11. **编码与测试执行额外门禁**：`sdlc-implement` 必须明确指定已生效任务包，`docpack verify` 通过且范围确定后才加载 TDD；`sdlc-test-execution` 必须明确指定测试范围或结果任务，TP/TC 已生效、版本/环境/准入核对无缺项，不关闭缺陷、不定级/改级、不做准入准出决定。
12. **生成物标注**：整份文档由 Agent 起草时只在文首标注一次「由 Agent 生成」并写明依据，不逐节重复标注或设置逐节人工补签位；行内片段用 `〔AI〕`；交付说明按模板四部分齐全。
13. **外部平台**：文档默认放项目 `docs/`；确需放飞书等外部平台时先在 `docs/README.md` §3 登记，通过 MCP 读取或写入，仓库不保存正文副本。MCP 接入按既定决定在首次登记外部文档时再完成。
14. **Agent 起草与人工分工**：模板中的 `___` 不是“只能人工手写”的标记。Agent 依据已生效上游、项目事实与脚本自动起草并预填可推导内容（编号、路径、版本、章节、引用、清单、统计、字段、执行证据、准出/定级建议草稿等），无法推断的写“待确认”；成员只做关键范围/方案判断、复核确认、签字与本人状态变更，Agent 不代签、不代改状态。

## 6. 常见场景操作序列

- **新项目启动**：R10 `sdlc-install` → R10 `sdlc-governance` 初始化迭代计划/矩阵 → R1 `sdlc-to-requirements` → R2 `sdlc-to-tech-design` → R3/R4/R5 并行详细设计 → R6 `sdlc-to-tasks` → R6 `sdlc-implement` → R7 `sdlc-to-testing` → R7 `sdlc-test-execution` → R8 `sdlc-to-release`；事件发生时 R9 `sdlc-to-operations`，改进项交 R10 入矩阵 §4。
- **多迭代需求**：R1 只写需求，不写迭代号；R10 在迭代计划中排期；能独立验收的功能拆多个 FEAT；内部里程碑保持一个 FEAT、拆多个任务包；FEAT 验收以全部 AC 通过且 R1 验收为准。
- **开发中/已完成后需求变更**：先由 R1 用 `sdlc-to-requirements` 判定阶段与影响；需要改他人上游文档时走 `sdlc-change-request`；上游生效变更后 R6 对任务包执行 `docpack refresh` 并重新 `verify`，R7 同步 TP/TC；未结清 CR 阻塞实现。
- **缺陷修复与回归**：R7 `sdlc-test-execution` 登记 BUG 并给出失败 TR → R6 明确指定任务包/修复范围后用 `sdlc-implement` 修复并自检 → R7 回归并出具新的 TR 或修订记录 → R8 视情况走常规发布或热修复流程 → R9 视情况复盘。
- **小改动/裁剪原则（避免过度设计）**：不为不涉及的领域创建空文档——纯后端改动不做 UIUX，不改表不做 DB，不改接口不做 API，无架构决策不做 ADR；无变更的小任务可引用既有已生效 TD/DB/API，只创建确实需要的文档。但已触发领域的评审、`doc-lint`、任务包 `docpack verify`、追溯登记不能跳过。

## 7. 常用校验脚本

```powershell
# 文档模板、头部字段、状态、评审/确认格式、模板章节、占位符与契约配套检查（默认扫描含 reviews/ 与 changes/）
pwsh docs/00-governance/scripts/doc-lint.ps1
pwsh docs/00-governance/scripts/doc-lint.ps1 -Path docs/requirements/card/card-feat-01-order.md -Strict

# 需求侧零技术内容检查（PRD / MOD / FEAT）
pwsh docs/00-governance/scripts/check-req-layering.ps1

# 任务包引用区校验 / 生成区构建 / 上游变更后刷新
pwsh docs/00-governance/scripts/docpack.ps1 verify  docs/tasks/<域>/<特性>/<任务包>.md
pwsh docs/00-governance/scripts/docpack.ps1 build   docs/tasks/<域>/<特性>/<任务包>.md
pwsh docs/00-governance/scripts/docpack.ps1 refresh docs/tasks/<域>/<特性>/<任务包>.md

# 双向追溯检查（默认检查引用结构并统计覆盖完成度；-RequireComplete 要求 §2 覆盖无非“是/不适用”项）
pwsh docs/00-governance/scripts/check-traceability.ps1 -Strict
pwsh docs/00-governance/scripts/check-traceability.ps1 -Strict -RequireComplete

# 从特性卡 §7 单边“依赖特性”生成反向依赖索引
pwsh docs/00-governance/scripts/build-dependency-index.ps1
pwsh docs/00-governance/scripts/build-dependency-index.ps1 -OutputPath docs/00-governance/dependency-index.md

# 规范库同步
pwsh docs/00-governance/scripts/sync-standards.ps1 -Source <规范源目录>
pwsh docs/00-governance/scripts/sync-standards.ps1 -Source <规范源目录> -Apply

# 技能包自动化回归与负向测试（开发/交付前必跑）
pwsh scripts/test-pack.ps1
```

## 8. 目录结构

```text
sdlc-skills/
├── README.md                  # 本文件（项目介绍与完整使用手册）
├── CHANGELOG.md               # 版本变更记录
├── CONTRIBUTING.md            # 贡献与 kit 快照维护说明
├── LICENSE                    # MIT 许可证
├── manifest.yaml              # 包版本、kit 版本、技能清单
├── install.ps1                # 安装/更新/检查已安装技能
├── scripts/verify-kit.ps1     # 开发期校验 kit 快照、技能清单与预装依赖
├── scripts/test-pack.ps1      # 自动化回归与负向测试套件（交付前必跑）
├── grilling/                  # 预装 grilling（原样）
├── test-driven-development/   # 预装 TDD（原样，含 writing-good-tests.md）
├── sdlc-install/
│   ├── SKILL.md
│   ├── scripts/install-kit.ps1
│   └── assets/{kit-policy.json, kit/...}
├── sdlc-governance/{SKILL.md, references/governance-guide.md}
├── sdlc-to-{requirements,tech-design,api,database,uiux,tasks,testing}/...
├── sdlc-implement/{SKILL.md, references/implementation-guide.md}
├── sdlc-test-execution/{SKILL.md, references/execution-guide.md, references/result-docs-guide.md}
├── sdlc-to-{release,operations}/SKILL.md
└── sdlc-change-request/SKILL.md
```
