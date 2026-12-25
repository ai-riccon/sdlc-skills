# 文档索引

**状态**：已生效
**版本**：v0.8
**责任人**：R10 项目负责人
**更新时间**：2026-12-23

## 1. 存放原则

- 文档**默认放在本仓库 `docs/` 内**，与代码同版本管理，是唯一事实源。
- 确需放在飞书等外部平台的文档（如多方协作评审），在 §3 外部平台登记表登记；正文只在外部平台，仓库不保存副本。读写一律通过 **MCP**（飞书文档 MCP、飞书多维表格 MCP 等），不走浏览器抓取或手工导出。
- 同一功能域的文档放同一目录（《文档与知识管理规范》3.1）。
- 规范库 `docs/standards/` 是独立副本，整体替换式升级（见 §9）。

## 2. 目录结构

```text
<repo>/
├── AGENTS.md                          # Agent 唯一入口
├── README.md                          # 仓库说明
└── docs/
    ├── README.md                      # 本文件
    ├── standards/                     # 规范库（17 份规范 + AGENTS.md 索引）
    ├── 00-governance/
    │   ├── ownership-matrix.md        # 所有权矩阵
    │   ├── ssot-rules.md              # 单一事实源规则
    │   ├── traceability-matrix.md     # 追溯矩阵（含交付状态）
    │   ├── design-decisions.md        # 设计决策记录
    │   ├── kit-manifest.json          # kit 版本与文件哈希（sdlc-install 维护）
    │   ├── changes/                   # 变更请求 CR
    │   ├── reviews/                   # 审计与评审报告
    │   ├── scripts/                   # docpack / doc-lint / doc-inventory / check-* / sync-standards / build-dependency-index
    │   └── templates/                 # 模板与示例骨架
    ├── requirements/                  # L1 需求总纲、L2 模块需求文档、L3 特性卡
    │   └── <域>/
    ├── design/<域>/                   # 技术方案、ADR、接口+契约、数据库设计、UI/UX
    ├── tasks/<域>/<特性>/              # 任务包、交付说明
    ├── testing/<域>/                  # 测试计划、用例集、测试报告、缺陷清单
    ├── project/                       # 迭代计划、发布计划与记录
    ├── operations/                    # 值班手册、故障复盘、安全事件
    └── examples/                      # 填写示例
```

`<域>` 为业务域英文短码（如 `card`、`trade`、`account`）。

## 3. 外部平台登记（默认空）

| 文档 | 编号 | 平台 | 链接 / token | 责任人 | 状态 | 最近同步修订时间 |
|---|---|---|---|---|---|---|
| （无：全部文档默认在仓库 `docs/` 内） | — | — | — | — | — | — |

规则：只登记正文在外部平台的文档；未登记的文档不得作为依据；每次引用前通过 MCP 取最新修订时间回填到引用区校验值。

## 4. 文档清单

写者以 `00-governance/ownership-matrix.md` 为唯一来源，执行进度以 `00-governance/traceability-matrix.md` 主表“状态”列（枚举：`待评审/待开发/开发中/待测试/已验收/已上线/已废弃`）为跨文档视图，本表不重复维护进度。文件名默认小写英文与连字符，必须同时满足契约 `filePattern`（按 basename 大小写不敏感匹配）与 `idFromFile`（文件名反推编号须与 frontmatter `code` 完全一致）。

| 文档类型 | 模板 | 默认路径模式（仓库 `docs/` 下）与示例 |
|---|---|---|
| PRD（需求总纲） | `requirement-outline-template.md` | `requirements/prd-NNN-<slug>.md`（如 `requirements/prd-100-card.md` ↔ `code: PRD-100`） |
| MOD（模块需求） | `module-requirement-template.md` | `requirements/<域>/<域>-mod.md`（如 `card-mod.md` ↔ `MOD-CARD`） |
| FEAT（特性卡） | `feature-card-template.md` | `requirements/<域>/<域>-feat-NN-<slug>.md`（如 `card-feat-01-freeze.md` ↔ `FEAT-CARD-01`） |
| TD（技术方案） | `technical-design-template.md` | `design/<域>/<域>-td-NNN-<slug>.md`（如 `card-td-001-freeze.md` ↔ `TD-CARD-001`） |
| ADR（架构决策记录） | `adr-template.md` | `design/<域>/<域>-adr-NNNN-<slug>.md`（如 `card-adr-0001-idempotency.md` ↔ `ADR-0001`） |
| API（接口文档与契约） | `api-doc-template.md` | `design/<域>/<域>-api-NNN-<slug>.md`（如 `card-api-001-freeze.md` ↔ `API-CARD-001`）+ 同目录 `.openapi.yaml` 契约（如 `card-api-001-card.openapi.yaml`，并在 `契约文件绑定表` 的 `文件` 列登记） |
| DB（数据库设计） | `db-design-template.md` | `design/<域>/<域>-db-NNN-<slug>.md`（如 `card-db-001-ledger.md` ↔ `DB-CARD-001`） |
| UIUX（界面规格） | `uiux-spec-template.md` | `design/<域>/<域>-uiux-NNN-<slug>.md`（如 `card-uiux-001-freeze-page.md` ↔ `UIUX-CARD-001`） |
| TASK（开发任务包） | `task-pack-template.md` | `tasks/<域>/<特性>/<域>-task-NN-NN-<slug>.md`（如 `card-task-01-01-freeze.md`，`code: TASK-CARD-01-01`；任务包 frontmatter 无 `version` 字段，用 `status` + 变更记录） |
| DELIVERY（交付说明） | `delivery-note-template.md` | 同任务包目录 `<域>-task-NN-NN-delivery.md`（如 `card-task-01-01-delivery.md`；无 `code`/`status`/`version`，用 `任务包` 字段填任务编号） |
| TP（测试计划） | `test-plan-template.md` | `testing/<域>/<域>-tp-NNN-<slug>.md`（如 `card-tp-001-freeze.md` ↔ `TP-CARD-001`） |
| TC（测试用例集） | `test-case-template.md` | `testing/<域>/<域>-test-cases.md`（如 `card-test-cases.md`；无 `code` 字段，用例编号 `TC-CARD-01-001` 写在用例表内） |
| TR（测试报告） | `test-report-template.md` | `testing/<域>/<域>-tr-vX.Y-<slug>.md`（如 `card-tr-v1.0-round1.md` ↔ `code: TR-CARD-v1.0`） |
| BUG（缺陷清单） | `bug-registry-template.md` | `testing/<域>/<域>-bugs.md`（如 `card-bugs.md`；无 `code` 字段，缺陷编号 `BUG-CARD-001` 写在缺陷表内，必填 `root_cause_stage`/`escaped_upstream_doc`/`should_gate_have_caught`） |
| ITER（迭代计划） | `iteration-plan-template.md` | `project/<slug>-iteration-plan.md`（如 `iter-2026-12-iteration-plan.md`；`code` 与 `迭代编号` 同值） |
| RELEASE（发布计划与记录） | `release-plan-template.md` | `project/<版本号>-release-plan.md`（如 `v2.0.0-release-plan.md`；`code` 与 `版本号` 同值） |
| RUNBOOK（值班手册） | `ops-runbook-template.md` | `operations/ops-runbook.md`（固定文件名；无 `code` 字段） |
| INCIDENT（故障复盘） | `incident-review-template.md` | `operations/<域>-inc-YYYYMMDD-NN-<slug>.md`（如 `auth-inc-20261223-01.md`；`code` 与 `故障编号` 同值为 `INC-YYYYMMDD-NN`） |
| SECURITY（安全事件记录） | `security-incident-template.md` | `operations/<域>-sec-YYYYMMDD-NN-<slug>.md`（如 `auth-sec-20261223-01.md`；`code` 与 `事件编号` 同值为 `SEC-YYYYMMDD-NN`） |
| CR（变更请求） | `change-request-template.md` | `00-governance/changes/cr-YYYYMMDD-NNN-<slug>.md`（如 `cr-20261224-001-freeze-limit.md` ↔ `code: CR-20261224-001`；无 `status`/`version` 字段） |
| REVIEW（评审报告） | `review-report-template.md` | `00-governance/reviews/review-YYYYMMDD-NNN-<slug>.md`（编号 `REVIEW-YYYYMMDD-NNN`；**仅由 `review-submit` 生成**，禁止手工新建或编辑） |
| 治理文件 | — | `00-governance/{ownership-matrix,ssot-rules,traceability-matrix,design-decisions}.md`（活文档受 `LINT-GOV-LIVING` 保护） |

不涉及的文档类型无需创建空文档，但追溯矩阵中对应检查项须在结论列填 `不适用` 并写明理由（《文档与知识管理规范》2.1 与 `TRACE-COVERAGE-ALL-ITEMS` 机器规则）。

## 5. 编号与命名

| 层级 / 对象 | 编号模式（正则摘要） | 示例 | 责任角色 |
|---|---|---|---|
| 需求总纲（L1） | `PRD-NNN`（3 位数字） | `PRD-100` | R1 |
| 模块需求文档（L2） | `MOD-<DOMAIN>`（`MOD-[A-Z][A-Z0-9]{1,15}`） | `MOD-CARD` | R1 |
| 特性卡（L3） | `FEAT-<DOMAIN>-<NN>` | `FEAT-CARD-01` | R1 |
| 功能需求（FR） | `FR-<DOMAIN>-<NN>-<NN>` | `FR-CARD-01-01` | R1 |
| 业务规则（BR / GBR） | `BR-<DOMAIN>-<NN>-<NN>` / `GBR-<NN>` | `BR-CARD-01-01` / `GBR-01` | R1 |
| 验收标准（AC） | `AC-<DOMAIN>-<NN>-<NN>` | `AC-CARD-01-01` | R1 |
| 任务包（L4） | `TASK-<DOMAIN>-<NN>-<NN>` | `TASK-CARD-01-01` | R6 |
| 技术方案 / 架构决策 | `TD-<DOMAIN>-<NNN>` / `ADR-<NNNN>` | `TD-CARD-001` / `ADR-0001` | R2 |
| 技术方案接口项 / 消息项 | `IF-<DOMAIN>-<NN>` / `MSG-<DOMAIN>-<NN>` | `IF-CARD-01` | R2 |
| 接口文档 / 接口项 / 数据库设计 | `API-<DOMAIN>-<NNN>` / `API-<DOMAIN>-<NNN>-<NN>` / `DB-<DOMAIN>-<NNN>` | `API-CARD-001` / `API-CARD-001-01` / `DB-CARD-001` | R3 / R4 |
| 评审报告（REVIEW） | `REVIEW-YYYYMMDD-NNN`（`review-submit` 自动分配） | `REVIEW-20261224-001` | 机器生成（R10 监督） |
| 设计稿规格（UIUX） | `UIUX-<DOMAIN>-<NNN>` | `UIUX-CARD-001` | R5 |
| 用例 / 缺陷 | `TC-<DOMAIN>-<NN>-<NNN>` / `BUG-<DOMAIN>-<NNN>` | `TC-CARD-01-001` / `BUG-CARD-001` | R7 |
| 测试计划 / 测试报告 | `TP-<DOMAIN>-<NNN>` / `TR-<DOMAIN>-vX.Y` | `TP-CARD-001` / `TR-CARD-v1.0` | R7 |
| 变更请求 | `CR-YYYYMMDD-NNN` | `CR-20261224-001` | 提出方（`sdlc-change-request` 辅助） |
| 故障复盘 / 安全事件 | `INC-YYYYMMDD-NN` / `SEC-YYYYMMDD-NN` | `INC-20261223-01` / `SEC-20261223-01` | R9 |

规则：

- 编号一经分配不复用、不改号；废弃文档保留编号并标 `status: deprecated`。全仓编号唯一由 `LINT-ID-REPO-UNIQUE` 强制校验，编号格式与文件名匹配由契约规则强制校验。
- 文件名一律使用小写英文与连字符（`filePattern` 匹配 basename，内容推导编号 `code` 由 `idFromFile` 提取并与 frontmatter 比对）。文件版本号写在 frontmatter `version` 字段，**不写入文件名**（TR 的 `vX.Y` 是被测版本标识，属于 `TR-<域>-vX.Y` 编号本体而非文档版本）。
- 跨文档引用使用对方编号（写入 `所属模块`、`所属技术方案`、`对应需求`、`关联接口项`、`任务包` 等契约声明的 frontmatter 字段与 `table:task-refs` 等契约表），机器只从这些声明位置抽取追溯边（`TRACE-GRAPH-FIELDS-ONLY`），散文提及不产生合法追溯边。
- 需求侧文档编号只有 PRD / MOD / FEAT / FR / BR / AC 六种；`SPEC` 层已废除。

## 6. 版本、状态与变更

| 文档状态（frontmatter `status`） | 中文摘要 | 谁能写入 / 更新方式 | 含义与下游可用性 |
|---|---|---|---|
| `draft` | 草稿 | 起草者（Agent 在授权技能范围内起草或写者本人） | 编写中，不具实施约束力；下游不得据以写码 |
| `in_review` | 评审中 | `review-submit`（草稿送审提交时自动改写）或按规范流转 | 送审基线已冻结；评审通过并经 `approve` 后才生效 |
| `effective` | 已生效 | **仅 `sdlc-gate approve` 签发器**原子写入（同时写入 `approval` 块与同步摘要） | 正式生效，可作为下游实施输入 |
| `deprecated` | 已废弃 | 按已确认 CR 结论由文档写者更新并跑过 `lint`/`trace`（废弃不走 `approve`） | 被新版本或新文档替代，保留存档，不再作为新工作依据 |

- 版本号（frontmatter `version`）：草稿从 `v0.1` 起编，`review-pack` 默认把草稿冻结为 `v1.0` 送审（可用 `--bump patch|minor|major` 显式指定修订粒度）；小修订 `patch` 末位递增，次版本 `minor` 递增（0.x 首次送审冻结为 `v1.0`），结构性修改 `major` 进位（须重新独立评审与签发）。任务包（TASK）与 CR 无 `version` 字段（TASK 以变更记录与生成区哈希追踪变更，CR 以状态字段追踪）。
- 评审与签发字段链：`review-prepare`（或语义 Rubric 场景的 `review-pack`）内存计算送审快照与内容哈希（不回写文档）→ 独立 Critic 产出 `critic-result.json` → `review-submit` 核对哈希新鲜度与 6 个语义 Rubric 覆盖后写入 `review` 块（`mode`/`decision`/`report`/`report_sha256`）并生成 `REVIEW` 报告 → `review-card` 生成人类终审卡 → `approve --signature` 七步门禁通过后写入 `approval` 块、`status: effective`，并由 `approval` 自动派生正文摘要行“评审/确认：`<姓名> <YYYY-MM-DD> <通过或按例外有条件通过>`”。
- 禁止手改头部粗体摘要行（“状态/文档状态”、“评审/确认”、“评审模式”）使其与 frontmatter 脱节（`LINT-FRONTMATTER-SCHEMA` 强制一致性，提示运行 `review-submit`/`approve` 自动同步）。签发人必须是 `.sdlc/actors.yaml` 登记的 `kind: human` 自然人（legacy 兼容项目才读 `.sdlc/owners.yaml`），不得使用 `R1`/`TO` 等角色代号，不得与文档 `author` 相同（禁止自签）；正式生效要求 `review.mode: independent`（`self-review` 仅为自审事实记录，不能支撑生效）。
- 变更流自上而下：下游不得反向修改上游；发现上游缺口、矛盾或越界先走 `sdlc-change-request` 提交 CR，待上游重新生效（`approve`）后由 `sdlc-docpack`（`docpack build/refresh`）刷新下游任务包生成区并复核。上游文档不提前绑定下游编号、路径或待补链接。CR 不使用 `status`，而用 `结论` 与 `提出方确认` 表达状态机（详见 `ownership-matrix.md` §4）。

## 7. 门禁

统一规则引擎：`docs/00-governance/scripts/sdlc-gate.cjs`（自包含 TypeScript 构建产物，Node.js >= 20）；7 个 `.ps1` 仅为兼容薄包装，退出码统一为 `0`（通过）、`1`（规则违规/评审不通过）、`2`（环境/参数/版本锁错误，拒绝空跑假绿）、`3`（需人工后续动作，如升级迁移确认、基线篡改升级）。

| 门禁阶段 | 检查内容 | 检查命令（项目根执行） |
|---|---|---|
| 上下文装配（起草前） | 按技能裁剪必读规范、上游契约切片、本技能规则卡与输入预算 | `node docs/00-governance/scripts/sdlc-context.cjs build --skill <技能名> --repo-root .`（或按技能指定 `--feature`/`--task`） |
| 开工（写码前） | 任务包已生效（上游 `effective`）、`docpack verify` 哈希一致、`write_scope` 非空；分支符合 `branchPattern` 且含任务编号；范围内无未结清阻塞 CR | `node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK>`（兼容 `scripts/docpack.ps1 -Action verify -Path <任务包>`）；`node docs/00-governance/scripts/sdlc-gate.cjs exec preflight --repo-root . --task <TASK> --branch <分支> --base <基线分支>` |
| 提交 / MR | 需求侧零技术内容、模板 H2 精确一致、frontmatter Schema 与正文摘要同步、零占位符、FR↔AC 覆盖、引用可追溯 | `node docs/00-governance/scripts/sdlc-gate.cjs lint --path <需求文档>`（需求分层专项 `REQ-LAYERING-AST`）；`node docs/00-governance/scripts/sdlc-gate.cjs lint --fail-on-warn`（全量 lint 0 error 0 warn）；`node docs/00-governance/scripts/sdlc-gate.cjs trace`（trace 预检）；MR 人工评审 |
| 独立评审与签发 | 6 个语义 Rubric 全覆盖 + 机器 lint 0 error；上游哈希未过期；签发人白名单且非作者本人 | `review-self` → `review-prepare` → 独立 Critic 输出 JSON → `review-submit` → `review-card` → 真人 `approve --signature`（详见主 README §8） |
| 迭代收尾 | 追溯矩阵 17 项检查项逐字齐全且结论全为“是/不适用”、无孤儿节点、引用均为合法状态 | `node docs/00-governance/scripts/sdlc-gate.cjs trace`；R10 复核 `traceability-matrix.md` |
| 发布前准出 | `lint` + `trace` 全族规则与 kit 版本锁全部 0 error（含 `TRACE-COVERAGE-ALL-ITEMS` 与 TR 准出结论一致性） | `node docs/00-governance/scripts/sdlc-gate.cjs pre-release --repo-root .`（**不使用** `check-traceability.ps1 -RequireComplete`，该参数在 v2 会返回 exit 2） |
| 提测 | 测试用例绑定 `AC` 覆盖需求；缺陷记录逃逸归因字段齐全（禁保留模板斜杠占位） | 按《测试规范》第 8 章与 `sdlc-test` 技能门禁自检（`node docs/00-governance/scripts/sdlc-gate.cjs lint`） |
| 上线 | 发布计划与手册就绪、回滚方案明确 | 《迭代管理与完成标准规范》第 5 章 + `pre-release` |

## 8. 归档

- 废弃文档不删除：保留原路径并在变更记录写明替代者，或移入 `docs/.archive/` 目录并在原文档变更记录写明替代者。
- 变更请求处理完毕后**保留在** `00-governance/changes/` 作为审计记录（不视为废弃文档，不移入 `.archive/`），不在根目录堆放。

## 9. 维护

- 每季度核对一次本索引、目录结构与实际目录。
- 规范同步：由 R10 组织整体同步 `docs/standards/`（不零散修改）。先运行 `scripts/sync-standards.ps1 -Source <规范源目录>`（默认 dry-run 仅比对报告差异），确认后加 `-Write`（或 `-Apply`，均映射 `--write`）写入并同步 `docs/standards/AGENTS.md`；导致规范文件数缩减时需显式加 `-ForceShrink`。
- 模板升级：`template_version`（如 `v2.0`）的单一事实源是技能包 `contracts/meta.json`，由 CodeGen 写入 `templates/README.md` 与各模板 frontmatter `template_version`。禁止手工改模板头版本号。项目内升级 kit 与模板使用 `install-kit.ps1 -Action upgrade -ProjectRoot <项目根>`，涉及破坏性迁移时加 `-ApplyMigration`（自动备份至 `.sdlc-backup/` 并执行 `migrate`）；既有产出文档的 `template_version` 由 `sdlc-gate migrate` 迁移同步。
- 项目 kit 升级保护：`managed` 文件由 kit 统一维护（本地修改默认拒绝覆盖，冲突时备份并保留现场，需显式 `-ForceManaged` 覆盖）；`seed` 文件（本文件、项目根 `README.md`、规范 README、追溯矩阵初稿）首次安装后归项目所有，升级**永不覆盖**；`living` 活文档不被覆盖；`.sdlc/actors.yaml`、`.sdlc/owners.yaml`（legacy）、`.sdlc/exceptions.yaml` 与 `kit-manifest.json` 受配置保护与版本锁管理。
- 外部平台文档：每季度通过 MCP 刷新登记表中的修订时间。

## 变更记录

| 版本 | 更新时间 | 更新人 | 变更内容 | 批准人 |
|---|---|---|---|---|
| v0.1 | 2026-12-21 | — | 初始版本：文档清单、编号、状态、门禁 | — |
| v0.2 | 2026-12-21 | — | 仓库/飞书两处存放；新增飞书登记表 | — |
| v0.3 | 2026-12-21 | — | 默认改为仓库 docs/，外部平台经 MCP 登记；删除重复的状态/写者列；补 scripts 与 review 目录 | — |
| v0.4 | 2026-12-21 | — | 增补 doc-inventory / doc-lint 脚本与 kit-manifest 说明；提交门禁加 doc-lint；补 kit 升级维护说明 | — |
| v0.5 | 2026-12-22 | — | 新增 `check-traceability.ps1` 门禁与脚本说明；追溯矩阵升级为双向覆盖并新增事件追溯表（见 `traceability-matrix.md` v0.3） | — |
| v0.6 | 2026-12-22 | — | kit 升级冲突处理调整为 Agent 生成差异与建议合并稿、R10 确认签字 |
| v0.7 | 2026-12-22 | — | 统一故障/安全事件文件命名为小写域前缀；测试报告补多轮次后缀；澄清废弃文档归档与 CR 保留在 `changes/` 的区别；明确模板变更记录以 `templates/README.md` 为单一事实源 | — |
| v0.8 | 2026-12-23 | — | 补评审报告模板、IF/MSG 与 REVIEW 编号；明确评审/确认格式与评审报告证据要求；写入自上而下单向变更；门禁区分结构校验与 `-RequireComplete` 覆盖完成度；补 `build-dependency-index.ps1` | — |