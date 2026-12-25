# 文档索引

**状态**：已生效
**版本**：v0.15
**责任人**：R10 项目负责人
**更新时间**：2026-12-25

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
    │   ├── scripts/                   # sdlc-gate.cjs（唯一入口）与 7 个兼容 .ps1 薄包装（含 doc-lint 转发 lint）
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

规则：只登记正文在外部平台的文档；未登记的文档不得作为依据；每次引用前通过 MCP 拉取正文并校验 metadata（owner/source_uri/revision/content_sha256/fetched_at/ttl_seconds/key_id/signature，`source_uri` 必须等于引用定位，TTL 1–604800 秒，key_id 命中 `.sdlc/mcp-trust.json` 信任根，metadata 签名按去除 `signature` 后的 canonical JSON 验签；信任根结构与 canonical 规则见 `00-governance/ssot-rules.md` §3.6），缓存到 `.sdlc/cache/mcp/<sha256(loc)前16位>.md` 与 `.meta.json`；引用区校验值按所选缓存正文切片计算 12 位切片组哈希（A3 口径），外部修订时间不能回填为校验值。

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
| `in_review` | 评审中 | `review-submit`（草稿送审提交时自动改写）或按规范流转；`review-self` 失败状态记为 `self_review_failed`（`review-status` 引导 `revise_then_review_self`） | 送审基线已冻结；评审通过并经 `approve` 后才生效 |
| `reviewed` | 已评审锁定 | `review-card-sign`（仅 TC/BUG：须先完成 `review-submit accept → review-card → review-card-payload → 非作者人类离线签名 → review-card-sign`；DELIVERY/CR 签名不改 status） | 评审锁定快照，永不生效（`TC` 永不 `effective`）；不进入 `approve` 签发链；严格模式 G3（TC）/lint（TC/BUG）/docpack（引用 TC）校验有效人类签名终审卡链；`review-status` 对 TC 签后返回 `completed`、对 BUG 返回 `mr_review_and_merge` |
| `effective` | 已生效 | **仅 `sdlc-gate approve` 签发器**原子写入（同时写入 `approval` 块与同步摘要） | 正式生效，可作为下游实施输入 |
| `deprecated` | 已废弃 | 按已确认 CR 结论由文档写者更新并跑过 `lint`/`trace`（废弃不走 `approve`，Agent 不得写状态） | 被新版本或新文档替代，保留存档，不再作为新工作依据 |

- 版本号（frontmatter `version`）：草稿从 `v0.1` 起编，`review-pack` 默认把草稿冻结为 `v1.0` 送审（可用 `--bump patch|minor|major` 显式指定修订粒度）；小修订 `patch` 末位递增，次版本 `minor` 递增（0.x 首次送审冻结为 `v1.0`），结构性修改 `major` 进位（须重新独立评审与签发）。任务包（TASK）与 CR 无 `version` 字段（TASK 以变更记录与生成区哈希追踪变更，CR 以状态字段追踪）。
- 评审与签发字段链：`review-prepare`（或语义 Rubric 场景的 `review-pack`）内存计算送审快照与内容哈希（不回写文档），并生成独立 Prompt `.sdlc/reviews/<code>/prompt-rN.md`（由 `review-orchestrator.ts` 的 `buildPrompt` 生成；`docs/00-governance/templates/review-prompt.md` 为契约参考模板，说明 `critic-result/v2.1` 字段与维度）→ 独立 Critic 产出 `critic-result.json` → `review-submit` 核对哈希新鲜度与 6 个语义 Rubric 覆盖后写入 `review` 块（`mode`/`decision`/`report`/`report_sha256`）并生成 `REVIEW` 报告 → `review-card` 生成人类终审卡（重新生成会递增卡内 `card_generation` 并改变 `card_sha256`，使旧人类签名失效）→ 签发类走 `approve --signature` 七步门禁通过后写入 `approval` 块、`status: effective`，并由 `approval` 自动派生正文摘要行“评审/确认：`<姓名> <YYYY-MM-DD> <通过或按例外有条件通过>`”。非签发类型不走 `approve`：`review-submit accept` 后先为 `independent_review_passed`，须由非作者人类执行 `review-card → review-card-payload → 离线签名 → review-card-sign`（`SDLC-REVIEW-CARD-v1` 绑定目标/卡/评审链/签字人/角色/日期；失败零写盘；Agent 环境拒绝）；`DELIVERY` 签后随 MR 合入（`review-status`：accepted 未生成卡：签发型 `human_final_review_and_approve`、非签发型 `generate_review_card`，未签 `sign_review_card`、签后 `human_mr_review_and_merge`）；`TC`/`BUG` 仅在 `review-card-sign` 成功后锁定 `reviewed`（签后 `review-status` 分别返回 `completed` / `mr_review_and_merge`）；`CR` 签后返回 `cr_closure`（不改 CR status）；G5 DELIVERY 在 strict 与 legacy 均强制校验签名终审卡（legacy 仍需 `.sdlc/actors.yaml` 或 legacy `.sdlc/owners.yaml` 登记带非占位 `public_key` 的非作者 human），严格模式 G3（TC）/lint（TC/BUG）/docpack（引用 TC）校验签名链，显式 legacy 仅 G3/lint/docpack 对 TC/BUG 上游按历史状态兼容、不做机器验签；docpack 非外部引用统一权威解析：路径型/code型引用与定位/link 若同时给出须全部指向同一 `ctx.docs` 受治理文档（不匹配/非受治理/伪造/未 `reviewed` TC fail-closed，切片只来自真实受治理文档；TC 编号空/`—` 定位按编号回退）；上游状态一般为 `effective`，TC 为 `reviewed`/`locked`（严格模式人类签名链、永不 `effective`），仅精确匹配的例外补偿 TASK 对其 target 豁免 `effective`，BUG 等非签发按契约状态；可读性 `rubric_scores` 的 `score` 仅接受 JSON number 的 0–4 整数（字符串/布尔/数组/null/小数均拒绝，低分 `passed=true` 报错）；仅 `review-pack`/`approve` 对非签发类型被工具拒绝。
- 禁止手改头部粗体摘要行（“状态/文档状态”、“评审/确认”、“评审模式”）使其与 frontmatter 脱节（`LINT-FRONTMATTER-SCHEMA` 强制一致性，提示运行 `review-submit`/`approve` 自动同步）。签发人必须是 `.sdlc/actors.yaml` 登记的 `kind: human` 自然人（legacy 兼容项目才读 `.sdlc/owners.yaml`），不得使用 `R1`/`TO` 等角色代号，不得与文档 `author` 相同（禁止自签）；正式生效要求 `review.mode: independent`（`self-review` 仅为自审事实记录，不能支撑生效）。
- 变更流自上而下：下游不得反向修改上游；发现上游缺口、矛盾或越界先走 `sdlc-change-request` 提交 CR，待上游重新生效（`approve`）后由 `sdlc-gate.cjs docpack build/refresh` 刷新下游任务包生成区并复核。上游文档不提前绑定下游编号、路径或待补链接。CR 不使用 `status`，而用 `结论` 与 `提出方确认` 表达状态机（详见 `ownership-matrix.md` §4）；未结清判定为 `结论` 处于 `待评审/处理中/已接受待迁移`，或 `结论=已完成` 但 `提出方确认` 非 `已确认`。

## 7. 门禁

统一规则引擎：`docs/00-governance/scripts/sdlc-gate.cjs`（自包含 TypeScript 构建产物，Node.js >= 20）；7 个 `.ps1` 仅为兼容薄包装，退出码统一为 `0`（通过）、`1`（规则违规/评审不通过）、`2`（环境/参数/版本锁错误，拒绝空跑假绿）、`3`（需人工后续动作，如升级迁移确认、基线篡改升级）。

| 门禁阶段 | 检查内容 | 检查命令（项目根执行） |
|---|---|---|
| 上下文装配（起草前） | 按技能裁剪必读规范、上游契约切片、本技能规则卡与输入预算 | `node docs/00-governance/scripts/sdlc-gate.cjs context build --skill <技能名> --role <R#> --actor <自然人id> [--output <受管类型>] --repo-root .`（单输出可省略 `--output`，多输出严格模式必须指定；新建 TASK 用 `--feature`/省略、不传尚不存在的 `--task`，仅修订已有 TASK 才传 `--task`；`sdlc-context.cjs` 为等价别名）；结束任务用 `context complete --run <Run Lease id> [--status completed\|revoked] [--artifact <证据路径>]` |
| 开工（写码前） | 任务包已生效（上游为受治理文档且满足契约状态：一般 `effective`；TC 引用为 `reviewed`/`locked` 且严格模式人类签名链、永不 `effective`；仅精确匹配例外补偿 TASK 对 target 豁免 `effective`；BUG 等非签发按契约状态）、`docpack verify` 哈希一致、`write_scope` 非空；分支符合 `branchPattern` 且含任务编号；范围内无未结清阻塞 CR（`待评审/处理中/已接受待迁移`，或 `已完成` 但 `提出方确认` 非 `已确认`）；严格模式持有效 Run Lease；变更集完整收集 rename 双侧/未跟踪文件，路径保留 Git `-z` 原始字节（不 trim 首尾空白/不去引号，不能通过首尾空白/控制字符或大小写变体绕过），CLI `--files`/`--path`/`--paths` 仅按逗号拆分不 trim，`converge` 同样保留真实路径；`--base` 须解析为合法 commit（拒绝选项注入/非法值 fail-closed），`check-diff --base` 即使配 `--files` 也先校验 base，`check-diff` 用 `-z` 支持非 ASCII/空白 docs 路径；非 git 即使传 `--files`/`--base` 也 fail-closed，`--files` 不遮蔽其他越界改动；docpack 路径型/code型引用与定位/link 统一权威解析至同一真实受治理文档 | `node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK>`（兼容 `scripts/docpack.ps1 -Action verify -Path <任务包>`）；`node docs/00-governance/scripts/sdlc-gate.cjs exec preflight --repo-root . --task <TASK> --branch <分支> --base <基线分支> --run <Run Lease id> --role R6 --actor <自然人id>` |
| 提交 / MR | 需求侧零技术内容、模板 H2 精确一致、frontmatter Schema 与正文摘要同步、零占位符、FR↔AC 覆盖、引用可追溯 | `node docs/00-governance/scripts/sdlc-gate.cjs lint --path <需求文档>`（需求分层专项 `REQ-LAYERING-AST`）；`node docs/00-governance/scripts/sdlc-gate.cjs lint --fail-on-warn`（全量 lint 0 error 0 warn）；`node docs/00-governance/scripts/sdlc-gate.cjs trace`（trace 预检）；MR 人工评审 |
| 独立评审与签发 | 6 个语义 Rubric 全覆盖 + 机器 lint 0 error；上游哈希未过期；签发人白名单且非作者本人；JUnit provenance 仅 XML 自报字段校验（非密码学证明，真实性由 CI/MR 人工核验；解析引号感知，属性值内合法 `>`/`<` 不误拒；failure/error/skipped 按 local-name 识别，任意数量/前导冒号 QName 前缀如 `<a:b:failure>`/`<:skipped>` 同样拒绝；`lint --junit` 与 `inspectJunitEvidence` 共用原始 XML 词法/良构扫描+实际 testcase 校验（不先全局删标签再拼接；注释/CDATA/PI/DOCTYPE 仅合法位置跳过，标签内/属性内插入即拒、split-tag/非良构 fail-closed；DOCTYPE 仅 prolog 根前一次且支持 `[ ... ]` 内部子集；PI 伪 testcase 不计有效、CDATA/注释/PI 文本中的 `<failure>` 不误报；注释/CDATA/PI/属性伪 testcase、未闭合、空 suite 不列 valid）；G5（strict 与 legacy 均强制）要求 DELIVERY 评审链 + 非作者人类签名终审卡（`state`/`result`/`request`/`prompt`/`review-card`/`state.human_signature` 均与当前目标哈希绑定并验签通过）与已完成 R6 实现 Run Lease，JUnit 须位于 `.sdlc/evidence/*.xml`（`stage-check G5/G6` 只扫描该目录）；legacy 项目仍需 `.sdlc/actors.yaml` 或 legacy `.sdlc/owners.yaml` 登记带非占位 `public_key` 的非作者 human；严格模式 G3（TC）/lint（TC/BUG）/docpack（引用 TC）对 `reviewed` 校验签名链，显式 legacy 仅 G3/lint/docpack 对 TC/BUG 上游按历史状态兼容、不做机器验签 | 签发类：`review-self --file <文档> --role <R#> --actor <作者>` → `review-prepare --file <文档> --skill <技能名> --role <R#> --actor <作者> --run <Run Lease id>` → 独立 Critic 输出 JSON（实际 Prompt 为 `review-prepare` 生成的 `.sdlc/reviews/<key>/prompt-rN.md`） → `review-submit --file <文档> --report <critic-result.json> --role <R#> --actor <评审派发人>` → `review-card --file <文档>` → 真人 `approval-payload`（`--date <YYYY-MM-DD>`）→ `ssh-keygen -Y sign -f <private-key> -n sdlc-approval payload.txt` → `approve --file <文档> --signer <非作者> --role <R#> --date <同一日期> --signature payload.txt.sig`（详见主 README §8）。非签发类型：同前四步到 `review-card` 后 → 非作者人类 `review-card-payload --file <文档> --signer <非作者> --role <R#> --date <YYYY-MM-DD> > card-payload.txt` → `ssh-keygen -Y sign -f <private-key> -n sdlc-approval card-payload.txt` → `review-card-sign --file <文档> --signer <同一非作者> --role <R#> --date <同一日期> --signature card-payload.txt.sig`（Agent 环境拒绝） |
| 迭代收尾 | 追溯矩阵 17 项检查项逐字齐全且结论全为“是/不适用”、无孤儿节点、引用均为合法状态 | `node docs/00-governance/scripts/sdlc-gate.cjs trace`；R10 复核 `traceability-matrix.md` |
| 发布前准出 | `lint` + `trace` 全族规则与 kit 版本锁全部 0 error（含 `TRACE-COVERAGE-ALL-ITEMS` 与 TR 准出结论一致性） | `node docs/00-governance/scripts/sdlc-gate.cjs pre-release --repo-root .`（**不使用** `check-traceability.ps1 -RequireComplete`，该参数在 v2 会返回 exit 2） |
| 提测 | 测试用例绑定 `AC` 覆盖需求；缺陷记录逃逸归因字段齐全（禁保留模板斜杠占位） | 按《测试规范》第 8 章并配合 `sdlc-to-testing`（TP/TC）与 `sdlc-test-execution`（TR/BUG）技能门禁自检（`node docs/00-governance/scripts/sdlc-gate.cjs lint` / `trace --junit .sdlc/evidence/*.xml`）；JUnit 归档到 `.sdlc/evidence/*.xml` 才能被 `stage-check G5/G6` 发现 |
| 上线 | 发布计划与手册就绪、回滚方案明确 | 《迭代管理与完成标准规范》第 5 章 + `pre-release` |

## 8. 归档

- 废弃文档不删除：保留原路径并在变更记录写明替代者，或移入 `docs/.archive/` 目录并在原文档变更记录写明替代者。
- 变更请求处理完毕后**保留在** `00-governance/changes/` 作为审计记录（不视为废弃文档，不移入 `.archive/`），不在根目录堆放。

## 9. 维护

- 每季度核对一次本索引、目录结构与实际目录。
- 规范同步：由 R10 组织整体同步 `docs/standards/`（不零散修改）。先运行 `scripts/sync-standards.ps1 -Source <规范源目录>`（默认 dry-run 仅比对报告差异），确认后加 `-Write`（或 `-Apply`，均映射 `--write`）写入并同步 `docs/standards/AGENTS.md`；导致规范文件数缩减时需显式加 `-ForceShrink`。
- 模板升级：`template_version`（如 `v2.0`）的单一事实源是技能包 `contracts/meta.json`，由 CodeGen 写入 `templates/README.md` 与各模板 frontmatter `template_version`。禁止手工改模板头版本号。项目内升级 kit 与模板使用 `install-kit.ps1 -Action upgrade -ProjectRoot <项目根>`，涉及破坏性迁移时加 `-ApplyMigration`（自动备份至 `.sdlc-backup/` 并执行 `migrate`）；既有产出文档的 `template_version` 由 `sdlc-gate migrate` 迁移同步。
- 项目 kit 升级保护：`managed`（`AGENTS.md`）升级只合并 `SDLC-KIT:MANAGED` 托管块并保留块外内容；`replace` 文件（模板/脚本/规范/契约）冲突时 `install-kit init` 未加 `-BackupConflicts` 返回 exit 2 且零写盘，确认影响后加 `-BackupConflicts` 重新执行（先备份到 `.sdlc-backup/` 再覆盖）；`seed` 文件（本文件、项目根 `README.md`、规范 README、追溯矩阵初稿）首次安装后归项目所有，升级**永不覆盖**（本地改过的保留并列为冲突）；`living` 活文档永不覆盖；`.sdlc/actors.yaml`、`.sdlc/owners.yaml`（legacy）、`.sdlc/roles.yaml`、`.sdlc/mcp-trust.json`、`.sdlc/cache/mcp/**`、`.sdlc/exceptions/<id>.json`（R10 人类签名记录）、`docs/00-governance/exceptions.md`（legacy 例外文件，受保护）与 `kit-manifest.json` 受保护路径与版本锁管理。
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
| v0.9 | 2026-12-25 | R10 项目负责人 | 对齐 v3.0.0：状态枚举补 `reviewed`、外部引用改 12 位切片组校验值与 metadata/信任根、严格模式命令补 `--role/--actor/--output/--run/--date`、人类严格签发步骤、升级冲突 `-BackupConflicts` 与 `.sdlc/exceptions/<id>.json` 路径、`doc-lint` 兼容薄包装口径 | R10 项目负责人 |
| v0.10 | 2026-12-25 | R10 项目负责人 | 第二轮整改同步：`context complete` 与 JUnit 归档 `.sdlc/evidence/*.xml`（G5/G6 只扫描该目录）；`review-status` 非签发类型 next_action 与 `self_review_failed`；`review-prompt.md` 为契约参考模板（实际 Prompt 由 `review-prepare` 生成）；`docpack`/`sdlc-to-testing`/`sdlc-test-execution` 名称修正；CR 未结清完整枚举与 MCP 信任根 schema 回链；新建 TASK 不传 `--task` | R10 项目负责人 |
| v0.11 | 2026-12-25 | R10 项目负责人 | 第三轮整改同步：非签发类型（DELIVERY/TC/BUG/CR）人类签名终审卡流程 `review-card → review-card-payload → 离线签名 → review-card-sign`（TC/BUG 签后写 `reviewed`，严格模式 G3（TC）/lint（TC/BUG）/docpack（引用 TC）校验签名链）；`review-status` 新增 `sign_review_card`/`human_signature_valid` 等 next_action；G5 校验人类签名卡；strict 禁用 legacy `docs/00-governance/exceptions.md`（仅显式 legacy 兼容且受保护）、补偿任务 `compensating_task_sha256` 内容哈希绑定、Agent 环境全模式拒绝、JUnit 引号属性值合法 `>` | R10 项目负责人 |
| v0.12 | 2026-12-25 | R10 项目负责人 | 第四轮整改同步：`review-status` accepted 未生成卡按类型返回 `human_final_review_and_approve`（签发型）/`generate_review_card`（非签发型）；G5 DELIVERY 人类签名终审卡在 strict 与 legacy 均强制（legacy 仅 G3/lint/docpack 对 TC/BUG 上游按历史状态兼容不验签，且 legacy G5 需 actors.yaml 或 owners.yaml 登记带非占位 public_key 的非作者 human）；`exec` 路径大小写不敏感、`--base` 合法 commit 校验、非 git 即使传 `--files` 也 fail-closed；JUnit 命名空间前缀 failure/error/skipped 拒绝、provenance 引号感知；`review-card` 重生成递增 `card_generation` 使旧签名失效；`exception-payload` 亦拒 Agent 环境、`SDLC-EXCEPTION-v2` 目标键 `target` | R10 项目负责人 |
| v0.13 | 2026-12-25 | R10 项目负责人 | 第五轮收尾整改同步：`exec`/`converge` 保留 Git `-z` 原始路径（不 trim 首尾空白/不去引号，不能以空白或大小写变体绕过）；docpack TC 编号引用上游判定与切片共用同一真实 TC 解析（非 TC/定位不符/伪造编号 fail-closed）；JUnit 坏标签按 local-name 支持任意数量/前导冒号 QName 前缀，`inspectJunitEvidence` 复用良构 XML+实际 testcase 校验；可读性 `score` 仅接受 JSON number 0–4 整数；`check-diff --base` 即使配 `--files` 也校验 base；CLI 帮助与 `cli-reference` 补全命令/`--all` 范围 | R10 项目负责人 |
| v0.14 | 2026-12-25 | R10 项目负责人 | 第六轮终审收尾整改同步：docpack 路径型/code型引用与定位/link 统一权威解析至同一 `ctx.docs` 受治理文档（不匹配/非受治理/伪造/未 reviewed TC fail-closed）；JUnit 统一清洗注释/CDATA/PI/DOCTYPE（PI 伪 testcase 不计、CDATA/注释/PI 中 `<failure>` 不误报、真实任意 QName 坏标签仍拒）；CLI `--files`/`--path`/`--paths` 保留真实首尾空白；`check-diff` 使用 `-z` 支持非 ASCII/空白 docs 路径；上游状态补 TC `reviewed`/`locked` 与例外补偿 target 豁免、BUG 等非签发按契约状态 | R10 项目负责人 |
| v0.15 | 2026-12-25 | R10 项目负责人 | 第七轮终审收尾整改同步：JUnit 改为原始 XML 词法/良构扫描（不先全局删标签再拼接；注释/CDATA/PI/DOCTYPE 仅合法位置跳过，标签内/属性内插入即拒、split-tag 非良构 fail-closed；DOCTYPE 仅 prolog 根前一次且支持内部子集；PI 伪 testcase 不计、CDATA/注释/PI 文本 `<failure>` 不误报、真实任意 QName 坏标签仍拒；lint 与 inspect 共用；provenance 仍 XML 自报） | R10 项目负责人 |