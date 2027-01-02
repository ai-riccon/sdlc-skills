# 项目文档目录

本目录是项目研发文档的默认存放位置与唯一事实源，与代码同版本管理。文档由对应 `sdlc-*` 技能按模板起草，并通过 `sdlc-gate` 结果正确性门禁与自动独立 Critic 审查。

## 目录布局

```text
<repo>/
├── AGENTS.md                          # Agent 入口（托管块 + 项目自定义块）
├── CLAUDE.md                          # 项目级 Agent 速记与常见错误（seed，升级不覆盖）
├── REVIEW.md                          # PR 审查策略与 severity tally（seed，升级不覆盖）
├── README.md                          # 仓库说明
├── .opencode/                         # OpenCode guard 接入（plugins/sdlc-guard.js 插件 replace 托管 + opencode.json read/edit 权限 seed）
├── .github/workflows/sdlc-gate.yml    # CI 门禁 seed（PR lint/trace + 变更文档阶段 stage-check）
├── contracts/                         # 契约只读副本（随 kit 替换）
├── .sdlc/
│   ├── constitution.yaml              # 项目原则与安全红线
│   ├── guard-policy.json              # guard 扩展策略（seed，默认开启）
│   ├── plans/                         # 任务计划（task-plan/v1，按 TASK 编号）
│   ├── active-task.json               # 当前活动任务与计划路径（任务结束清理）
│   ├── evidence/                      # JUnit 与验证证据归档
│   └── reviews/                       # Critic 审查记录（critic-result/v1，门禁生成禁手改）
└── docs/
    ├── README.md                      # 本文件
    ├── standards/                     # 17 份工程规范 + AGENTS.md 选读索引
    ├── 00-governance/
    │   ├── traceability-matrix.md     # 追溯矩阵根总览（活文档，升级不覆盖；17 项检查固定在此）
    │   ├── traceability/              # 可选：大项目矩阵分片（<domain>/[<service>/]traceability-matrix.md 或 traceability-<scope>.md）
    │   ├── plans/                     # 任务计划模板与说明（docs/00-governance/plans/README.md、task-plan-template.json；seed）
    │   ├── seed/                      # 维护改进 seed（intent/scan-triage/外部工单映射；非受管文档）
    │   ├── templates/                 # 22 类模板（原 21 类 + TASKLIST）与模板索引（生成物，禁止手改）
    │   ├── scripts/sdlc-gate.cjs      # 结果正确性门禁（禁止手改）
    │   ├── changes/                   # 变更请求 CR（可按年份/迭代/发布分组）
    │   └── reviews/                   # 审查记录与审查报告（可按年份/迭代/发布分组）
    ├── requirements/                  # PRD（总纲）、MOD（模块）、FEAT（特性）；按域[模块]子目录
    ├── design/                        # TD、ADR、API+OpenAPI、DB、UIUX；按域[/服务]子目录
    ├── tasks/                         # TASK、DELIVERY（按域[/服务]）；task-list.md 与任务包同目录（平铺根单清单；多任务目录根总览+各目录明细分片）
    ├── testing/                       # TP、TC、TR、BUG；按域[/服务]子目录（BUG 可按周期/发布分文件）
    ├── project/                       # ITER、RELEASE（项目级；可按年份/迭代/发布分组）
    ├── operations/                    # RUNBOOK 根单例；INCIDENT、SECURITY 可按年份/迭代/发布分组
    └── .archive/                      # 已定稿文档原样归档（YYYYMMDD/原相对路径，含子目录镜像）
```

## 受管文档子文件夹划分策略

> 目标：支持中大型项目多业务域/多微服务/多模块、多个 PRD/MOD/FEAT、替代版本归档、任务清单与分层测试；单域小型项目兼容现有布局。目录只用于组织与人类/微服务边界，编号/关联仍以 frontmatter、结构化表格与全库唯一编号为准，文件名与 `code/id` 推导规则不变。

### 目录结构示例（单域小型）

```text
docs/
├── requirements/
│   ├── prd-100-auth.md                  # 单域小型：PRD 可在 requirements 根
│   └── auth/
│       ├── auth-mod.md                  # 单模块域可省略模块层
│       └── auth-feat-01-login.md
├── design/auth/
│   ├── auth-td-001-design.md
│   ├── auth-adr-0001-monolith.md
│   ├── auth-api-001-card.md
│   ├── auth-api-001-card.openapi.yaml
│   ├── auth-db-001-card.md
│   └── auth-uiux-001-login.md
├── tasks/
│   ├── task-list.md                     # 与任务包同目录（平铺根单清单，含执行顺序与并行调度）
│   ├── auth-task-02-01-freeze.md        # 单域单服务小型可平铺根目录
│   └── auth-task-02-01-delivery.md
├── testing/auth/
│   ├── auth-tp-001-plan.md
│   ├── auth-test-cases.md
│   ├── auth-tr-v1.0.0.md
│   └── auth-bugs.md
├── project/                             # ITER、RELEASE 项目级平铺
├── operations/                          # RUNBOOK、INCIDENT、SECURITY 平铺
├── 00-governance/
│   ├── traceability-matrix.md           # 全项目唯一，固定根目录
│   ├── changes/                         # CR 平铺
│   └── reviews/                         # REVIEW 平铺
└── .archive/<YYYYMMDD>/<原相对路径>      # 归档镜像保留原相对路径与所有子目录
```

### 目录结构示例（多业务域 / 多微服务）

```text
docs/
├── requirements/
│   ├── auth/                            # 业务域/产品线
│   │   ├── auth-mod.md
│   │   ├── auth-feat-01-login.md
│   │   └── account/                     # 模块/子域目录（=业务能力/限界上下文）
│   │       ├── account-mod.md
│   │       └── account-feat-01-profile.md
│   └── payment/
│       ├── payment-mod.md
│       └── payment-feat-01-freeze.md
├── design/
│   ├── auth/                            # 与需求域对应
│   │   ├── auth-td-001-service.md
│   │   ├── auth-api-001-card.md
│   │   ├── auth-api-001-card.openapi.yaml
│   │   ├── auth-db-001-auth.md
│   │   └── auth-adr-0001-split.md
│   └── payment/
│       └── payment-service/             # 单域多微服务/部署单元第二层
│           ├── payment-td-001-freeze.md
│           ├── payment-api-001-freeze.md
│           ├── payment-api-001-freeze.openapi.yaml
│           ├── payment-db-001-freeze.md
│           └── payment-adr-0001-idempotency.md
├── tasks/
│   ├── task-list.md                     # 多任务目录时的根总览（明细表为空 + task-list-index）
│   ├── auth/
│   │   ├── task-list.md                 # 与 auth 任务包同目录的明细分片
│   │   └── auth-task-02-01-login.md
│   └── payment/payment-service/
│       ├── task-list.md                 # 与 payment 任务包同目录的明细分片
│       ├── payment-task-02-01-freeze.md
│       └── payment-task-02-01-delivery.md
├── testing/
│   ├── auth/auth-tp-001-plan.md
│   └── payment/payment-service/
│       ├── payment-tp-001-plan.md
│       ├── payment-test-cases.md
│       ├── payment-tr-v1.0.0.md
│       └── payment-bugs.md
├── project/                             # ITER、RELEASE 项目级平铺（不按服务拆）
├── operations/                          # 项目级 RUNBOOK 与事件级记录平铺（不按服务拆）
├── 00-governance/
│   ├── traceability-matrix.md           # 全项目唯一，固定根目录
│   ├── changes/                         # CR 平铺
│   └── reviews/                         # REVIEW 平铺
└── .archive/<YYYYMMDD>/<原相对路径>      # 例如 .archive/20261227/docs/design/payment/payment-service/...
```

### 每类目录规则

| 目录 | 规则 |
|---|---|
| `docs/requirements/` | `<domain>/` 按业务域/产品线分组；中大型/多域/多微服务必须分组，单域小型项目 PRD 可在 `docs/requirements/` 根。`prd-<NNN>-<slug>.md` 可放根、域目录或 `<domain>/<sub-product>/` 嵌套，PRD 编号全库唯一。`<module>/`（模块=业务能力/限界上下文，单模块域可省略此层，MOD/FEAT 直接放域目录）放 `<module>-mod.md` 与 `<module>-feat-<NN>-<slug>.md`；FEAT 编号域必须与所属 MOD 一致；模块目录名应可读表达模块/子域；多个模块可同域下并列。跨微服务映射在 design 的 TD/ADR 与目录（服务层）说明，不在 requirements 强制微服务一一对应。 |
| `docs/design/` | `<domain>/` 与需求域对应；单域多个微服务/部署单元时用 `<domain>/<service>/` 可选第二层，若服务即域可直接 `<service>/`。`<prefix>-td-<NNN>-<slug>.md`、`<prefix>-adr-<NNNN>-<slug>.md`、`<prefix>-api-<NNN>-<slug>.md` + 同目录 `.openapi.yaml`、`<prefix>-db-<NNN>-<slug>.md`、`<prefix>-uiux-<NNN>-<slug>.md` 均放对应域/服务目录。每服务数据主权清晰，独立 TD/API/DB/ADR 放各自服务目录，不把多个独立服务堆在一个服务目录；TD/ADR 记录服务边界与模块→服务映射。 |
| `docs/tasks/` | 任务清单与任务包**同目录**维护：任务包平铺 `docs/tasks/` 根时单清单为 `docs/tasks/task-list.md`；任务包在 `docs/tasks/<domain>/` 或 `docs/tasks/<domain>/<service>/` 时明细分片放同目录 `task-list.md` 或 `task-list-<iteration-or-release>.md`（`清单模式: 缺省/明细`）。存在多个任务目录或上千任务时，根 `docs/tasks/task-list.md` 作为总览（`清单模式: 总览` + §3 `task-list-index`，`task-order`/`task-progress`/`task-checklist`/`task-index` 保持空表）并列出各目录明细分片；明细分片放对应任务目录（`清单模式: 明细`）。明细清单第 2 节 `task-order` 给出执行顺序与并行调度（同执行顺序可并行、依赖取 TASK `blocked_by`、可并行任务与调度说明人类可读供调度 Agent）。TASK 与 DELIVERY 放 `docs/tasks/<domain>/` 或 `docs/tasks/<domain>/<service>/`；小型项目可平铺 `docs/tasks/` 根兼容现布局。文件名保留 `task-...`/`delivery` 约定，编号全库唯一。 |
| `docs/testing/` | `docs/testing/<domain>/` 或 `docs/testing/<domain>/<service>/`：TP 测试计划、按 FEAT 拆分的 TC 用例集、TR 测试报告（按版本）、BUG 缺陷登记均按域/服务分组；单域小型项目即 `docs/testing/<domain>/`；BUG 可按周期/发布拆 `<period>-bugs.md`；文件命名与 `contracts/docs/types.json` 匹配。 |
| `docs/project/`、`docs/operations/` | 项目级组织，不按服务拆：ITER/RELEASE 可按年份/迭代/发布建可选子目录（文件名规则不变）；RUNBOOK 固定项目级单例根文件 `docs/operations/ops-runbook.md`；INCIDENT/SECURITY 可按年份/迭代/发布建可选子目录；未来如需多服务 runbook 须另走契约变更。 |
| `docs/00-governance/` | `traceability-matrix.md` 为根总览（17 项检查、事件表固定根）；大项目主表分片放 `docs/00-governance/traceability/<domain>/[<service>/]traceability-matrix.md` 或 `traceability-<scope>.md`；`changes/`（CR）与 `reviews/`（REVIEW）保持类型目录，可按年份/迭代/发布建可选子目录；`templates/`、`standards/`、`scripts/` 不参与分组；`error-codes.yaml` 项目级单文件不拆分（错误码以 `contracts/api/` 与门禁读取的根注册表为准）。 |
| `docs/.archive/<YYYYMMDD>/<原相对路径>` | 必须镜像保留原相对路径（含所有子目录）。替代版本新文档与原文档同目录，新文件名保留原编号段，原文档原样移至归档镜像路径，不删除、不原地改写。 |

### 命名、编号与迁移约定

- 命名与编号规则不因目录变化：文件名小写英文与连字符、`code` 与文件名编号一致、PRD/MOD/FEAT/TD/API/DB/UIUX/TASK/TP/TR 等编号全库唯一、FEAT 编号域与所属 MOD 一致；目录不参与 `code/id` 推导。
- 不强制搬迁存量文档：单域小型项目可继续使用现有布局；新增文档遵循本策略（任务清单须与任务包同目录）。既有文档确需整理迁移时，保持编号/文件名不变、同步更新引用、追溯矩阵与任务清单（同目录 task-list.md；多任务目录含根总览与明细分片），并重跑门禁。
- 目录只是组织与边界说明；跨目录追溯以 frontmatter、结构化表格和全库唯一编号为准。

## 大规模项目分片与归档策略

> 小项目保持单清单/单矩阵/平铺；只有规模增长到需要分片时再按本节拆分。所有分片都通过编号、路径索引与 `sdlc-gate` 聚合校验，不改变文件名/编号推导规则。

| 目录 | 何时拆分 | 目录/文件命名 | 单例根文件 | 归档镜像 | 门禁支持/限制 |
|---|---|---|---|---|---|
| `docs/requirements/` | 多业务域/产品线；多模块或 FEAT/AC 过多 | `docs/requirements/<domain>/[<module>/]`；PRD 可放根或 `<domain>/<sub-product>/` 嵌套 | 无（PRD 编号全库唯一） | `docs/.archive/<YYYYMMDD>/<原相对路径>` | pathMatchers 支持任意 >=1 层子目录；MOD/FEAT 必须在域[模块]目录 |
| `docs/design/` | 多域、多微服务/部署单元 | `docs/design/<domain>/[<service>/]`；API 的 `.openapi.yaml` 同目录 | 无 | 同上（含服务子目录） | pathMatchers 支持任意 >=1 层子目录；独立服务分服务目录 |
| `docs/tasks/` | 存在多个任务目录、或任务量增长到上千 / 跨域 / 服务 / 迭代时拆分任务清单 | 单任务目录：明细分片与任务包同目录 `docs/tasks/<domain>/[<service>/]task-list.md` 或 `task-list-<scope>.md`；多任务目录：根总览 `docs/tasks/task-list.md` + 各任务目录明细分片；TASK/DELIVERY 按域[服务] | 无固定单一文件；平铺根任务用 `docs/tasks/task-list.md`，多任务目录根 `docs/tasks/task-list.md` 仅作总览索引 | 同上（含分片路径） | TASKLIST pathMatchers 支持嵌套与 `task-list-<scope>.md`；明细清单须与任务包同目录（跨目录报错）；同一 FEAT 全部 AC 必须在同一分片；任务执行顺序/并行与 TASK blocked_by 一致；总览索引列见下 |
| `docs/testing/` | 多域/服务；BUG 周期增长 | `docs/testing/<domain>/[<service>/]`；BUG 可按周期/发布拆 `<period>-bugs.md` | 无 | 同上 | pathMatchers 支持嵌套；BUG filePattern 支持 `<period>-bugs.md` |
| `docs/project/` | 迭代/发布数量增长 | 可选年份/版本子目录 `docs/project/<year>/<version>/<slug>-iteration-plan.md` / `-release-plan.md` | 无；项目级 ITER/RELEASE | 同上 | pathMatchers 支持任意深度子目录；filePattern 仍按 basename 规则；不按服务拆 |
| `docs/operations/` | 事件记录增长 | INCIDENT/SECURITY 可按年份/迭代/发布建子目录；RUNBOOK 不拆 | `docs/operations/ops-runbook.md` | 同上 | INCIDENT/SECURITY/CR/REVIEW pathMatchers 已支持子目录；RUNBOOK 保持项目级单例根文件 |
| `docs/00-governance/` | 特性/主表行数增长到难以维护 | 根 `traceability-matrix.md`；矩阵分片 `docs/00-governance/traceability/<domain>/[<service>/]traceability-matrix.md` 或 `traceability-<scope>.md`；CR/REVIEW 可按年份/迭代/发布分组 | `docs/00-governance/traceability-matrix.md`（17 项检查只在此校验） | 同上（含 `traceability/` 子路径） | 分片由 doc-model 单独加载为 `matrixShards`，不进入 22 类文档 lint/rowDefs；根索引 `traceability-index` 列见下；FEAT 在根+分片主表恰好出现一次 |
| `docs/00-governance/error-codes.yaml` | 不拆分 | 项目级单文件（错误码表与 `contracts/api/` 契约对应） | `error-codes.yaml` | 不适用（随契约/代码版本管理） | 门禁只读取根文件；不提供分片聚合，故不建议拆分，避免错误码漂移 |
| `docs/.archive/` | 替代版本归档时 | `docs/.archive/<YYYYMMDD>/<原相对路径>` | 无 | 镜像原相对路径及所有子目录 | 不参与活动文档门禁；`docpack` 可解析旧版本切片 |

### 任务清单：小项目单清单 vs 大项目总览 + 明细分片

- **单清单模式（默认，兼容存量）**：任务清单与任务包同目录（任务包平铺 `docs/tasks/` 时用 `docs/tasks/task-list.md`；任务包在 `docs/tasks/<domain>/[<service>/]` 时用同目录 `task-list.md`），frontmatter `清单模式` 缺省或 `明细`；按 `TASKLIST-CONSISTENCY` 校验全部 AC/FEAT/FR/TASK/TC/状态/证据、任务索引双向一致，以及第 2 节 `task-order` 执行顺序/并行调度与 TASK `blocked_by` 一致。
- **总览 + 分片模式（多任务目录或上千任务）**：根 `docs/tasks/task-list.md` frontmatter 写 `清单模式: 总览`，保留 7 个 H2（含第 2 节任务执行顺序与并行调度），四张明细表锚点（`task-order`、`task-progress`、`task-checklist`、`task-index`）保持空表，并在 §3 进度总览增加 `<!-- table:task-list-index -->`；明细分片必须与对应任务包同目录（`docs/tasks/<domain>/[<service>/]task-list.md` 或 `task-list-<scope>.md`），frontmatter 写 `清单模式: 明细`。
- **分片粒度**：分片必须覆盖若干完整 FEAT，**同一 FEAT 的全部 AC 必须在同一分片**（FEAT 过大先按需求粒度拆 FEAT）；所有活动 FEAT/AC 恰好被一个分片覆盖，所有活动 TASK 恰好被一个分片 task-order/task-index/checklist 引用；跨分片重复或漏覆盖报 `TASKLIST-CONSISTENCY`。G5 `--task` 在任一分片检查，G6 聚合所有活动分片校验全部 AC 状态，G3 只要求存在 TASKLIST。
- **执行顺序与并行调度**：`task-order` 列为 `执行顺序|任务包|依赖任务|可并行任务|调度说明`；执行顺序从 1 连续编号，同号任务互不依赖可由多个 Agent 并行调度，依赖任务须位于更小顺序且与 TASK frontmatter `blocked_by` 一致，无依赖/无并行写 `无`；任务包列可链同目录任务包文件（如 `[TASK-AUDIT-01-01](rbac-task-audit-01-01-audit-log.md)`），调度说明写启动条件与并行建议。
- **总览索引表模板片段**（`docs/tasks/task-list.md` §3 进度总览）：

```markdown
<!-- table:task-list-index -->

| 清单范围 | 清单路径 | 类型 | 特性数 | AC 总数 | 开发完成 AC 数 | 测试通过 AC 数 | 状态 | 最近更新 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 账户认证 | docs/tasks/auth/task-list.md | 域 | 1 | 1 | 1 | 1 | 已完成 | 2026-12-23 |
| 支付发布 r1 | docs/tasks/payment/payment-service/task-list-release-r1.md | 发布 | 2 | 4 | 2 | 2 | 进行中 | 2026-12-23 |
```

状态取 `未开始/进行中/已完成/阻塞`，计数须与分片实际进度/清单行一致，最近更新为 `YYYY-MM-DD`；索引不得遗漏、重复或列出幽灵/非 TASKLIST 路径。

### 追溯矩阵：单根 vs 根总览 + 分片

- **单根模式（默认，兼容存量）**：`docs/00-governance/traceability-matrix.md` 保存主表、17 项检查（2.1/2.2）与事件表；无分片时不要求分片索引。
- **分片模式**：主表可拆到 `docs/00-governance/traceability/<domain>/[<service>/]traceability-matrix.md`（或 `traceability-<scope>.md`），每个分片含带 `<!-- table:traceability-main -->` 与完整 16 列定义的主表；根主表可仅保留表头；根 `traceability-matrix.md` 固定保留 17 项检查与事件表，并填写 `<!-- table:traceability-index -->` 列出全部分片。`trace` 聚合根主表与全部分片：每个 FEAT 恰好出现一次（跨矩阵/分片重复报错），TR/RELEASE 状态检查指向对应矩阵/分片路径与行号，17 项检查只在根校验。分片由 `doc-model` 单独加载，不进入 22 类文档 lint/rowDefs/有效编号。
- **根索引表模板片段**：

```markdown
<!-- table:traceability-index -->

| 清单范围 | 矩阵路径 | 类型 | 特性数 | 状态 | 最近更新 |
| --- | --- | --- | --- | --- | --- |
| 账户认证 | docs/00-governance/traceability/auth/traceability-matrix.md | 域 | 3 | 已完成 | 2026-12-23 |
```

状态取 `未开始/进行中/已完成/阻塞`，`特性数` 须等于分片主表 FEAT 行去重数，最近更新为 `YYYY-MM-DD`；索引不得遗漏、重复或列出幽灵路径。

### 其它目录分组与单例说明

- `docs/project/` 的 ITER/RELEASE 可按年份/迭代/发布建可选子目录（任意深度），filePattern 仍按 basename 规则，不按微服务拆分。
- `docs/operations/` 的 INCIDENT/SECURITY 与 `docs/00-governance/changes/`（CR）、`reviews/`（REVIEW）已支持任意子目录，建议按年份/迭代/发布分组以便归档；`RUNBOOK` 保持项目级单例根文件 `docs/operations/ops-runbook.md`，不按服务拆。
- `docs/testing/` 的 BUG 注册建议按域/服务/周期拆分，文件名 `<period>-bugs.md`（如 `auth-2026-12-bugs.md`）与嵌套路径均受支持。
- `docs/00-governance/error-codes.yaml` 不拆分：错误码以 `contracts/api/` 标准码与门禁读取的根注册表为单一事实源，拆分会造成多个事实源与漂移，且门禁只读取根文件。

## 22 类交付物入口（原 21 类不删减 + 新增 TASKLIST 活清单）

| 类型 | 模板（`00-governance/templates/`） | 默认目录与文件名规则 | 关键必填字段 |
|---|---|---|---|
| PRD | `requirement-outline-template.md` | `requirements/` 根或 `requirements/<domain>/`（可 `<sub-product>/` 嵌套），`prd-NNN-<slug>.md` | — |
| MOD | `module-requirement-template.md` | `requirements/<domain>/[<module>/]`，`<module>-mod.md` | 所属总纲 |
| FEAT | `feature-card-template.md` | `requirements/<domain>/[<module>/]`，`<module>-feat-NN-<slug>.md` | 所属模块 |
| TD | `technical-design-template.md` | `design/<domain>/[<service>/]`，`<prefix>-td-NNN-<slug>.md` | 对应需求 |
| ADR | `adr-template.md` | `design/<domain>/[<service>/]`，`<prefix>-adr-NNNN-<slug>.md` | 所属模块、关联技术方案 |
| API | `api-doc-template.md` | `design/<domain>/[<service>/]`，`<prefix>-api-NNN-<slug>.md` + 同目录 `.openapi.yaml` | 关联接口项、所属技术方案 |
| DB | `db-design-template.md` | `design/<domain>/[<service>/]`，`<prefix>-db-NNN-<slug>.md` | 所属技术方案 |
| UIUX | `uiux-spec-template.md` | `design/<domain>/[<service>/]`，`<prefix>-uiux-NNN-<slug>.md` | 对应需求、对应特性 |
| TASKLIST | `task-list-template.md` | 与任务包同目录 `tasks/[<domain>/[<service>/]]task-list(-<scope>).md`（`清单模式: 明细`）；多任务目录根总览 `tasks/task-list.md`（`清单模式: 总览`） | — |
| TASK | `task-pack-template.md` | `tasks/[<domain>/[<service>/]]`（小型可平铺根），`<domain>-task-NN-NN-<slug>.md` | 所属特性、所属模块（新任务另填 `covers_ac`） |
| DELIVERY | `delivery-note-template.md` | `tasks/[<domain>/[<service>/]]`，`<domain>-task-NN-NN-delivery.md` | 任务包、提交范围 |
| TP | `test-plan-template.md` | `testing/<domain>/[<service>/]`，`<domain>-tp-NNN-<slug>.md` | 对应需求、被测版本 |
| TC | `test-case-template.md` | `testing/<domain>/[<service>/]`，`<domain>-test-cases.md` | 特性、被测版本 |
| TR | `test-report-template.md` | `testing/<domain>/[<service>/]`，`<domain>-tr-v<X.Y>.md` | 被测版本 |
| BUG | `bug-registry-template.md` | `testing/<domain>/[<service>/]`，`<domain>-bugs.md`（可按周期拆 `<period>-bugs.md`） | 适用域 |
| ITER | `iteration-plan-template.md` | `project/[<year>/<version>/]`（项目级；文件名规则不变），`<slug>-iteration-plan.md` | 迭代编号 |
| RELEASE | `release-plan-template.md` | `project/[<year>/<version>/]`（项目级；文件名规则不变），`<version>-release-plan.md` | 版本号 |
| RUNBOOK | `ops-runbook-template.md` | `operations/ops-runbook.md`（项目级单例根文件） | — |
| INCIDENT | `incident-review-template.md` | `operations/[<year>/<release>/]`（可选分组），`<domain>-inc-YYYYMMDD-NN-<slug>.md` | 故障编号 |
| SECURITY | `security-incident-template.md` | `operations/[<year>/<release>/]`（可选分组），`<domain>-sec-YYYYMMDD-NN-<slug>.md` | 事件编号 |
| CR | `change-request-template.md` | `00-governance/changes/[<year>/<release>/]`（可选分组），`cr-YYYYMMDD-NNN-<slug>.md` | 目标文档、目标章节、提出时间 |
| REVIEW | `review-report-template.md` | `00-governance/reviews/[<year>/<release>/]`（可选分组），`review-YYYYMMDD-NNN-<slug>.md` | 目标文档 |

不涉及的文档类型不创建空文档；追溯矩阵对应检查项填写 `不适用` 并写明理由。规范示例落位与模板索引以 `00-governance/templates/README.md` 为准。

受治理目录辅助交付物：TASK frontmatter `write_scope`/`doc_scope`（含 glob）显式声明的非受管 Markdown（如其它项目接入规范 `docs/operations/<guide>.md`）不属于 22 类受管文档，`lint` 不报 `LINT-TYPE-UNRECOGNIZED`、不要求 Critic/模板章节/追溯，但仍执行密钥扫描；未被任何活动 TASK 声明的受治理目录未知文档仍报 `LINT-TYPE-UNRECOGNIZED`。

## 项目记忆、执行期护栏与维护 seed

- `CLAUDE.md`：项目入口说明、构建/测试/lint/门禁命令、架构与约定索引、常见错误沉淀（PROJECT 维护）；与 `AGENTS.md` 托管块分工清晰，不重复托管规则。
- `REVIEW.md`：自动 Critic 与人工 PR 审查策略（通过条件、Important vs Nit、Do not report、机器可读 severity tally、问题回流到 `CLAUDE.md`/规范/评测用例）；v4.1 起另含证据可信度字段（`critic_session`、`standards_checked[]`、DELIVERY `verification_runs[]`）与项目策略 `.sdlc/review-policy.json`（默认强制会话隔离与规范/复跑证据；`review submit` 须带 `--author-session <id>` 或 `SDLC_AUTHOR_SESSION`）。
- OpenCode 执行期护栏：`.opencode/plugins/sdlc-guard.js`（V2 hooks 主路径 + V1 `server()` 兜底、零第三方依赖；`replace` 托管，随 kit 升级覆盖并先备份）与 `.opencode/opencode.json` 权限规则 seed、`.sdlc/guard-policy.json` 扩展策略 seed；插件 hooks 阻断受保护路径/敏感文件/TASK §3 生成区篡改/active-task 越界写/项目外写入（工具与 shell 默认拒绝，审查临时文件使用 `.sdlc/review-packs/`）/bugfix 既有测试修改/危险 shell，`.opencode/opencode.json` 仅负责 `read`/`edit` 的敏感与受保护路径（不配置 shell 规则，避免 OpenCode portable shell scanner 对复杂合法命令 fail-closed），接入与实测见技能包 `adapters/opencode/README.md`。已有 `.opencode/opencode.json` 与 `.sdlc/guard-policy.json` 升级保留，不覆盖本地内容；采用新版权限规则需人工合并。
- 计划 seed：`docs/00-governance/plans/README.md` 与 `task-plan-template.json`（非受管文档）说明 `.sdlc/plans/<TASK>.json`（`task-plan/v1`）与 `.sdlc/active-task.json` 约定；实现前经人类确认计划，G5 `stage-check --task` 校验计划合法、代码/JUnit/计划 `evidence_hash` 绑定、`write_scope`/`doc_scope` 与 DELIVERY §3 偏差登记。
- 维护 seed：`docs/00-governance/seed/`（`intent-template.md` 需求意向入口、`scan-triage-template.md` 周期扫描/triage 闭环、外部工单 source of truth 映射；不新增受管文档）。
- CI seed：`.github/workflows/sdlc-gate.yml`（PR 运行 `version`/`lint`/`trace` 与按变更文档映射阶段 `stage-check`，支持手动 dispatch 阶段/TASK）；GitLab 等价示例见技能包仓库 `adapters/ci/gitlab-sdlc-gate.example.yml`。`report --repo-root . --json` 可只读聚合审查/证据/计划/体积统计。
- 以上除 `.opencode/plugins/sdlc-guard.js`（replace 托管，随 kit 升级覆盖并备份）外均为 seed：首次安装后归项目维护，kit 升级保留本地并补齐缺失文件，不覆盖已有内容。

## 文档约定

- 命名：文件名小写英文与连字符；`code` 与文件名一致（适用类型）；`version: v1.0`（替代/修订版本递增）、`template_version: v4.0`；不写流程性字段。
- 结构：H2 标题与顺序、表头与模板一致；禁止占位符、全 `—` 空表与模板指引句残留。
- 编号：编号一经分配不复用、不改号；跨文档引用使用对方编号写入契约声明的字段与关系表。
- 需求侧（PRD/MOD/FEAT）禁止出现表名、字段、接口路径、协议、服务、缓存、中间件等实现细节。
- 拆分粒度：大型/多微服务项目可按业务域/产品线拆多个 PRD/MOD/FEAT/TD/API/DB/UIUX/TASK 文档（PRD 按业务域、MOD 按限界上下文且只属一个 PRD[所属总纲]、FEAT 只属一个 MOD 且约 ≤15–20 条 AC）；TASK 按功能端到端垂直切片拆分：同一功能/同一 FEAT 的前端、后端、数据库迁移与测试放同一 TASK（同一服务/部署单元 write_scope 同时声明前后端路径，allowed_commands 匹配技术栈），不得按技术层或前端/后端拆成多个 TASK；仅跨独立部署单元/微服务才按服务拆并用 blocked_by/集成验证衔接；单 TASK 超 64KB 或过大先收窄 §2 需读章节，仍超限按同一 FEAT 内聚 AC 子集拆且每片仍端到端、AC 不重叠；平台基座可单独前置；编号全库唯一并由追溯矩阵与任务清单 `task-list.md`（与任务包同目录；多任务目录含根总览与各目录明细分片）统一覆盖；目录落位见「受管文档子文件夹划分策略」。
- 定稿基线与变更：已通过阶段门禁并提交的受管文档/任务包不得原地改写；已定稿 PRD/MOD 的模块清单、功能需求清单/验收标准索引视为该版本基线快照，新增模式（不冲突）新建 MOD/FEAT/TD/API/DB/UIUX/TASK 时无需回写旧 PRD/MOD（新文档写 `变更来源: CR-...`，经 CR 新增文档清单、追溯矩阵与任务清单纳入整体追溯；新 FEAT 声明所属模块/所属总纲，新 MOD 声明所属总纲）；无冲突新增只建新文档/新编号且原文档不变；冲突或与既有范围/规则/归属/已实现行为不一致时走 `sdlc-change-request`：新建新文件名（保留编号段使 code 与文件名编号一致、不覆盖原路径），原文档原样归档到 `docs/.archive/YYYYMMDD/原相对路径`，新文档 frontmatter 写 `version`、`原文档版本`、`变更来源`（活动 CR 编号）、`替代文档`（归档路径），并在变更记录章节 `change-map` 表逐项标注 沿用/新增/修改/废止、原归属版本与原编号/对象；PRD/MOD/FEAT 同等适用；`LINEAGE-ARCHIVE-TRACE` 校验。活文档仅 `traceability-matrix.md`（含 `traceability/` 分片）与任务清单 `task-list.md`（与任务包同目录；多任务目录含根总览与各目录明细分片）可随进度更新；G6 测试执行可原地回填 TC 结果/证据与执行统计（测试设计变更仍须 CR）。
- 任务清单：`task-list.md` 与任务包同目录维护（`清单模式: 明细`）；第 2 节 `task-order` 列出全部活动 TASK 的执行顺序、依赖任务（与 TASK `blocked_by` 一致）、可并行任务与人类可读调度说明，供开发人员按顺序/并行组调度 Agent；第 3 节进度总览计数；第 4 节逐条列出全部有效 AC 的开发状态（未开始/开发中/开发完成/阻塞/不适用）与测试状态（未测试/测试中/测试通过/测试失败/阻塞/不适用）；第 5 节任务索引 TASK→AC→FR→FEAT→MOD；第 6 节遗漏与差异。多任务目录/上千任务使用根 `清单模式: 总览`（四张明细表为空 + §3 `task-list-index`）+ 与任务包同目录的明细分片（`清单模式: 明细`，同一 FEAT 全部 AC 同分片）。`TASKLIST-CONSISTENCY` 校验同目录、执行顺序/并行与依赖顺序、覆盖无遗漏/无幽灵编号/跨分片重复与状态证据一致，G3 要求存在 TASKLIST，G5 `--task` 在任一分片检查，G6 聚合所有明细分片校验全部 AC。
- 追溯矩阵：根 `docs/00-governance/traceability-matrix.md` 固定保存 17 项检查与事件表；大项目主表可拆至 `docs/00-governance/traceability/<domain>/[<service>/]traceability-matrix.md` 或 `traceability-<scope>.md`，根填写 `traceability-index` 列出全部分片；`trace` 聚合根主表与全部分片，每个 FEAT 恰好出现一次，17 项检查只在根校验。
- 变更自上而下：下游不得反向改写上游；下游发现上游矛盾/缺口须先按 `sdlc-change-request` 发起 CR 并加载对应领域技能修订上游，过上游门禁与独立 Critic 后再同步下游/同级，不得由下游代写上游。CR 采用轻量历史快照：§2 `change-impact` 必须评估全部关联文档——先运行 `change impact --file <CR>` 自动计算实际变更文档、全部被引用关联文档与缺失行，再逐项登记处置（`已同步`/`新增`/`活文档更新`/`核对无需修改`/`不适用`）与依据验证证据；`CR-IMPACT-SYNC` 自动校验关联文档覆盖、变更来源/处置与 Git 基线实际 diff（核对无需修改/不适用 与实际改写冲突即报错；TASK 仅 §3 生成区/§2 校验值机器刷新与 `BASELINE-IMMUTABLE` 同口径不视为 CR 实际改写），不追溯旧 CR 的后续替代版本；`BASELINE-IMMUTABLE` 校验已提交基线文档不得原地改写、删除/移走须原样归档到 `docs/.archive/YYYYMMDD/原相对路径` 且归档内容与基线一致；`LINEAGE-ARCHIVE-TRACE` 校验替代/归档/change-map。上游变化后用 `docpack build|refresh` 刷新 TASK 生成区并复检（新 TASK frontmatter 填 `covers_ac` 并默认 `slice_focus: focused`：docpack 按任务范围对 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX 做 compact 语义投影，仅保留实现必需的 AC/FR/规则/契约/约束并去重去噪，头部来源清单，输出 `generatedBytes`/`contextCoverage`/`contextBytesBySource`；§2 需读章节为投影硬上界（支持 `§N.M` 小数子节，未声明章节不进投影）；软预算 64KB，超限须收窄需读章节或拆任务且不得删必需上下文；`TASK-CONTEXT-INCOMPLETE` 校验任务范围覆盖并清零 `TASK-SLICE-SET-MATCH`；存量 TASK 无 `slice_focus` 保持全量切片兼容，旧 focused 任务须 `docpack refresh` 重建）；旧 TASK 不改不删（原路径定位解析归档旧版本切片），新 TASK 承接新版本。
- 引用方向：`TRACE-DIRECTION` 禁止下游/执行/记录文档成为上游依赖或任务切片。TASK §2 `task-refs` 仅允许 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX 上游文档，禁止引用 TC/TP/TR/BUG/DELIVERY/RELEASE/ITER 等下游测试/发布/记录文档（测试口径取自 FEAT 的 FR/AC，TASK 不嵌入可变测试结果）；`docpack build|refresh|verify` 同样拒绝反向引用。其他类型仅校验显式上游声明字段（如所属总纲/所属模块/所属特性/对应需求/所属技术方案/关联技术方案/关联接口项/任务包）与指定关系表（TD trace-map、FEAT dependency、TC test-cases 关联验收标准、BUG bug-list 关联需求或用例、RELEASE release-scope）；普通目录/对照/证据表格引用不判方向。测试执行只更新 TC 结果/证据、TR/BUG、任务清单测试状态与矩阵等活文档，不得修改或刷新 TASK 迁就 TC 变更。
- 归档：定稿文档被替代时不删除、不原地改写，原文档用受控命令 `node docs/00-governance/scripts/sdlc-gate.cjs archive --file <原文档路径> [--date YYYYMMDD]` 原样归档到 `docs/.archive/YYYYMMDD/原相对路径`（必须镜像保留原相对路径及所有子目录；归档目录不参与活动文档门禁校验但保留原文），新替代文档与原文档同目录并使用新文件名保留原编号段，用 `change-map` 说明旧项去向。直接写入 `docs/.archive/` 被 OpenCode guard 拒绝，Agent 不得绕过。
- 开放问题：开放问题表须写明问题、影响、期限、结论与状态；状态填 `已关闭`/`已解决`/`已确认`/`不适用` 等明确关闭值且结论非空。存在未关闭行时 `stage-check` 以 `STAGE-OPEN-QUESTIONS` 阻断，不得交付或进入下一阶段；须先经 `sdlc-grilling` 向用户澄清并回填。

## 门禁与验证

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <文档路径>
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G3
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <文档路径> [--recheck]
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <文档路径> --report <critic-report.json>
node docs/00-governance/scripts/sdlc-gate.cjs review pack --files <doc1,doc2,...>
node docs/00-governance/scripts/sdlc-gate.cjs review submit --files <doc1,doc2,...> --report <bundle-report.json>
node docs/00-governance/scripts/sdlc-gate.cjs archive --file <原文档路径> --date YYYYMMDD
node docs/00-governance/scripts/sdlc-gate.cjs report --repo-root . --json
```

文档以通过结果正确性门禁与预算内的独立 Critic 审查/复检为可用标准：每审查周期默认 1 轮全量 + 至多 1 次阻断复检，修复引入新阻断可级联 1 次（单周期≤3 次）；超限仍阻断须停止并如实上报，不得写成通过；未实际执行的检查不得写成通过。DELIVERY 审查绑定 `delivery-evidence/v1` 与 `evidence_hash`，G5 `stage-check --task` 校验证据新鲜度（`G5-EVIDENCE-STALE`；Git 模式前序任务共享代码文件若被后续有效 pass 审查记录证据快照以同 path+sha256 覆盖或删除路径显式登记，视为已继承不报 stale；计划/JUnit 变化与未覆盖代码变更仍 stale）、写域/受保护路径（`TASK-SCOPE-DIFF`）、计划存在合法（`TASK-PLAN-MISSING`）与计划外改动偏差登记（`TASK-PLAN-MISMATCH`）；旧无 `evidence_hash` 记录须重新 review pack/submit。批量 Critic 使用 `critic-report-bundle/v1`（`bundle_hash`/`targets[]`）并逐文档写入 `.sdlc/reviews/<hash16>.json`，复检仍用单文档 `--recheck`；报告的 `coverage`（单文档对象或批量按目标映射）随 `review submit` 写入记录并纳入 `record_hash`。`stage-check` G1–G8 按阶段核对本阶段交付物（G1 PRD/MOD/FEAT；G2 TD/ADR/API/DB/UIUX；G3 TP/TC/TASK；G4 TASK；G5 DELIVERY；G6 TR/BUG；G7 RELEASE/ITER/RUNBOOK/SECURITY；G8 REVIEW/INCIDENT/CR；TASKLIST 活文档除外）的 `.sdlc/reviews` 通过记录，缺失/过期/阻断即阻断；`BASELINE-IMMUTABLE` 按 Git 基线检测原地修改与归档原文一致性；`CR-IMPACT-SYNC` 校验全部关联文档影响评估与基线实际 diff 自洽（`change impact --file <CR>` 自动计算待评估清单）。完整命令与退出码见技能包 `docs/user-guide/cli-reference.md`。
