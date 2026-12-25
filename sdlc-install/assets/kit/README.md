# <项目> 研发仓库

**负责人**：___（代码所有者，见 `docs/00-governance/ownership-matrix.md`）
**仓库用途**：承载项目代码与研发文档（需求 → 技术设计 → 契约 → 任务包 → 代码 → 测试 → 发布 → 运维），文档默认放在 `docs/`。
**本地启动**：___（环境依赖、构建、启动、测试命令；代码入库后补充）

本仓库使用 **sdlc-skills kit v2.0.0**（模板契约 `v2.0`）管理研发文档与门禁：所有检查逻辑集中在自包含门禁引擎 `docs/00-governance/scripts/sdlc-gate.cjs`（同文件另存为入口别名 `sdlc-context.cjs`），7 个 `.ps1` 只是转发参数的薄包装。

## 先读什么

| 你是 | 从哪里开始 |
|---|---|
| Agent | 项目根 `AGENTS.md`（托管块 + 自定义块）→ `docs/standards/AGENTS.md` → `context build` 装配结果 → 任务包 §2 引用区与 §3 生成区切片 |
| 项目负责人 / R10 | `docs/README.md`（文档索引、编号、状态与门禁）、`ownership-matrix.md`（角色分工）、`ssot-rules.md`（单一事实源与变更纪律） |
| 需求负责人 R1 | `docs/requirements/`：PRD 需求总纲 → MOD 模块需求 → FEAT 特性卡（上游必须先 `effective` 才进入下游设计） |
| 开发与测试 R6 / R7 | `docs/tasks/`（TASK 与 DELIVERY）、`docs/testing/`（TP / TC / TR / BUG）与下方命令速查 |

文档层级：**PRD（需求总纲）→ MOD（模块需求）→ FEAT（特性卡）→ TASK（任务包）**；任务包是最小开发单位，编码前必须满足上游已生效、切片快照一致并通过执行门禁。

## 目录

| 路径 | 内容 |
|---|---|
| `AGENTS.md` | Agent 入口与项目规约；`SDLC-KIT:MANAGED` 托管块由 kit 维护，项目自定义写入 `PROJECT:CUSTOM` 或块外 |
| `docs/README.md` | 文档索引、目录结构、外部平台登记（§3）、21 类清单（§4）、编号规则（§5）、状态与版本（§6）、门禁（§7）、维护（§9） |
| `docs/00-governance/` | 所有权矩阵、单一事实源规则、设计决策、追溯矩阵、错误码表、模板（`templates/`）与门禁脚本（`scripts/`）、CR 目录（`changes/`）与评审报告目录（`reviews/`） |
| `docs/standards/` | 随 kit 分发的研发规范（`replace` 类文件，升级时随官方版本替换，不要手改；项目自有约定写到项目自有文档） |
| `.sdlc/` | 项目本地配置与机器状态：`actors.yaml`（自然人↔研发角色 R1-R10 与签发人注册表，严格模式唯一签发依据）、`owners.yaml`（仅 legacy 兼容项目的签发白名单）、`roles.yaml`（额外业务角色词典）、`runners.yaml`（Agent 能力声明）、`constitution.yaml`（含项目专属 P0 红线）、`approval-audit.jsonl`、`review-packs/`、`cache/mcp/`、`metrics-baseline.json`、`handoffs/`（不提交敏感缓存） |

## 21 类文档与生效路径（最重要的边界）

文档 frontmatter 的 `status` 只有 `draft` / `in_review` / `effective` / `deprecated` 四种合法值（CR、DELIVERY 模板无 `status` 字段）。**Agent 起草只写 `draft`，绝不手写 `status: effective`、绝不代填 `approval`、绝不手改正文头部 `**状态**`/`**评审/确认**` 粗体摘要行。**

- **16 类走「隔离 Critic 评审 + 真人 approve」生效**（`requiresApprovalSignature: true`，均具文档级编码）：
  `PRD`、`MOD`、`FEAT`、`TD`、`ADR`、`API`、`DB`、`UIUX`、`TASK`、`TP`、`TR`、`ITER`、`RELEASE`、`RUNBOOK`、`INCIDENT`、`SECURITY`。
  其中 `RUNBOOK` 的文档编码由契约固定为 `RUNBOOK-OPS`（模板 frontmatter 不写 `code` 属正常）；`RELEASE` 的 `code`/`版本号` 是发布版本（如 `v1.0.0`），文档自身版本在 `version`（如 `v1.0`）；`TASK` 初始 frontmatter 无 `version`，由 `review-submit` 注入送审版本后供 `approve` 校验。
  标准链路（由 **`.sdlc/actors.yaml` 登记的 `kind: human` 非起草人**执行 `approve --signature`，Agent 不得自行执行）：

  ```bash
  node docs/00-governance/scripts/sdlc-gate.cjs review-self --file <文档路径> --role <R#> --actor <作者>
  node docs/00-governance/scripts/sdlc-gate.cjs review-prepare --file <文档路径> --skill <技能名> --role <R#> --actor <作者> --run <Run Lease id>
  # 未参与本文档起草的独立 Critic（隔离会话或人工派发）只读 .sdlc/review-packs/ 下的评审包，输出 critic-result.json（覆盖全部 6 个语义 Rubric）
  node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <文档路径> --report <critic-result.json> [--request <review-request.json>] --role <R#>
  node docs/00-governance/scripts/sdlc-gate.cjs review-card --file <文档路径>
  # 以下命令由真人本人审阅后执行（Agent 禁止自行签发）：
  node docs/00-governance/scripts/sdlc-gate.cjs approve --file <文档路径> --signer <actors.yaml 登记的非作者姓名> --role <R#> --signature <签名文件|base64>
  ```

- **5 类不走 `approve`**（`requiresApprovalSignature: false`；对这 5 类执行 `review-pack` / `review-submit` / `approve` 会被工具入口拒绝（exit 1）且**零写盘**，切勿强试）：
  - **CR（变更请求）**：无 `status`/`version`，用 `结论`（`待评审`/`处理中`/`已接受待迁移`/`已完成`/`已拒绝`）与 `提出方确认`（`待确认`/`已确认`）状态机闭环。`exec` 门禁的未结清判定：`结论` 为 `待评审`/`处理中`/`已接受待迁移`，或 `结论` 为 `已完成` 但 `提出方确认` 非 `已确认` 时触发 `EXEC-CR-GATE` 阻塞编码。CR 落实在上游源文档修改后由上游写者重走 `approve`，下游重跑 `docpack build`/`refresh` 并重评重签。
  - **DELIVERY（交付说明）**：无 `code`/`status`/`version`，随代码同 MR 提交，靠 `lint --path <DELIVERY路径> --junit <JUnit XML>` 0 error 与 MR 人工评审合入。
  - **TC（测试用例集）与 BUG（缺陷登记）**：多行登记表、无文档级 `code`（`noCode: true`）；TC 用 `用例编号` 列（如 `TC-AUTH-01-001`）绑定 AC，BUG 用缺陷表编号列（如 `BUG-AUTH-001`）登记缺陷。由 R7 以 `draft` 起草，经 MR 人工评审与 `lint` / `trace` 0 error 闭环；Agent 不把文档标为 `effective`（若团队约定由真人评审确认后写 `effective`，`lint` 仍会强制头部评审签字为 `actors.yaml` 登记的非作者真人及真实日期）。BUG 缺陷行关闭时必须完成逃逸归因：`root_cause_stage`、`escaped_upstream_doc`、`should_gate_have_caught`（未关闭行可填 `待归因`），关闭时 `should_gate_have_caught` 为 `yes` 须关联新规则+变异测试改进项（`gate_improvement_ref`），为 `semantic` 须关联新 Rubric+Golden Eval 改进项，目标 48 小时内回流。
  - **REVIEW（评审报告）**：只能由 `review-submit` 机器生成（`code` 格式 `REVIEW-YYYYMMDD-NNN`），不要手工复制模板冒充评审报告，也不要对 REVIEW 报告再跑评审或 `approve`。

## 全流程与 16 个技能分工（全部 `sdlc-` 前缀）

16 个技能名称统一带 `sdlc-` 前缀，避免与外部第三方同名技能冲突；所有技能写作前用 `context build` 装配本技能规则卡片与上游切片。完整的阶段优先级、逐脚本参数说明与每个技能的标准六要素 Prompt 见上游技能包根 `README.md` 的「软件研发全流程使用指南」章节。

| 顺序 / 阶段 | 技能 | 主责角色（Agent 起草） | 前置输入 | 主要输出 | 闭环方式 |
|---|---|---|---|---|---|
| S0 环境与治理基座（全程最先） | `sdlc-install` | R10 项目负责人 + 维护者 | 技能包目录、目标项目根、真人白名单 | kit 安装/升级/迁移、`.sdlc/actors.yaml` 与 `roles.yaml` 检查 | `install-kit.ps1 -Action check` exit 0、版本锁一致 |
| S1 需求澄清（按需） | `sdlc-grilling` | R1（业务/产品） | 模糊想法、草稿或上游冲突描述 | 访谈纪要与问题清单（不产受管规格文档） | 结论移交 `sdlc-to-requirements` 落 PRD/MOD/FEAT |
| S1 需求规格 | `sdlc-to-requirements` | R1 | 业务目标、用户场景、访谈结论 | `PRD` / `MOD` / `FEAT` | `review-pack → review-submit → approve` |
| S2 技术方案 | `sdlc-to-tech-design` | R2 | 已生效 PRD/MOD/FEAT | `TD`（§7 登记 IF 接口项）/ `ADR` | 上述 `approve` 生效链 |
| S3 接口契约 | `sdlc-to-api` | R3 | 已生效 FEAT 与 TD（§7 `IF` 项） | `API` + 同目录 `*.openapi.yaml` 并绑定 | `approve` + `API-CONTRACT-MATCH` |
| S3 数据库设计 | `sdlc-to-database` | R4 | 已生效 TD、FEAT 数据需求 | `DB`（DDL/字段/索引/逻辑删除唯一键） | `approve` |
| S3 界面交互 | `sdlc-to-uiux` | R5 | 已生效 FEAT、API 错误码语义 | `UIUX`（10 种强制状态） | `approve`（纯后端等不涉及界面时可不做） |
| S4 任务拆解 | `sdlc-to-tasks` | R6 | 已生效 FEAT/TD/API/DB 等上游 | `TASK`（§2 引用区、§3 生成区、`write_scope`） | `docpack build` → 上述 `approve` 生效链 |
| S4 测试设计（可与 S4/S5 并行） | `sdlc-to-testing` | R7 | 已生效 FEAT（AC）、TD/API | `TP` + `TC`（绑定 `FR`/`AC`/`IF` 编号） | `TP` 走 `approve`；`TC` 走 MR + `lint`/`trace` |
| S5 编码实现 | `sdlc-implement` | R6 | 已生效 TASK（`docpack verify` 通过）、`write_scope`、分支规范 | 业务代码 + `DELIVERY` 交付说明 | 代码 MR + CI 门禁；`DELIVERY` 走 `lint` + MR，不走 `approve` |
| S5 测试驱动开发 | `sdlc-test-driven-development` | R6（配合 R7 用例） | TASK、AC 与接口契约 | 红-绿-重构测试代码与真实 JUnit XML | 测试证据经 `trace --junit` 与 MR/CI 核验 |
| S6 测试执行 | `sdlc-test-execution` | R7 | 已生效/评审通过的 TP、TC、可测构建与 JUnit | `TR` 测试报告 + `BUG` 缺陷登记与逃逸归因 | `TR` 走 `approve`（发布要求结论为「通过」）；`BUG` 走 MR + 行级归因门禁 |
| 全程（变更触发，优先于编码） | `sdlc-change-request` | 提出方 / R10 协调 | 上游矛盾、需求/设计变更诉求 | `CR` 记录与修订、结清跟踪 | CR 状态机 + `lint` / `exec`；禁走 `approve` |
| S7 发布准出 | `sdlc-to-release` | R8（`ITER` 由 R10 滚动制定） | 已生效 TR（结论「通过」）、无未结 CR、包版本 | `RELEASE`（版本号如 `v1.0.0`）/ `ITER`、回滚预案 | `approve` + `sdlc-gate.cjs pre-release` 0 error |
| S7 运维与安全 | `sdlc-to-operations` | R9 | 部署架构、监控告警、故障/安全事件 | `RUNBOOK`（首次上线前备好）/ `INCIDENT` / `SECURITY` | `approve` + MCP 隔离/凭据扫描门禁 |
| 全程治理（贯穿各阶段） | `sdlc-governance` | R10 | 各阶段文档、评审记录、实测指标输入 | 追溯矩阵 17 项检查（结论「是/不适用」）、独立评审组织、例外登记、`metrics` 度量 | `trace` 0 error、`metrics` 基线未篡改（exit 0/3） |

## 任务包（TASK）工作法

1. §2 引用区（`<!-- table:task-refs -->`）7 列：`引用的文档 | 来源 | 定位 | 版本 | 状态 | 需读章节 | 校验值`。R6 或 Agent 起草 `引用的文档`（上游编号如 `MOD-AUTH`）、`来源`（`仓库`）、`定位`（仓库相对路径，如 `docs/requirements/auth/auth-mod.md`）与 `需读章节`。
2. `需读章节` **只写章节号选择器**（如 `§7`、`§4, §6`、`7-9`、`全文` 或 `*`，区间跨度 ≤50），**不要写中文标题文字**（解析报 `TASK-SLICE-SET-MATCH`）。
3. `版本`、`状态`（中文，如 `已生效`）、`校验值`（该行所选切片 `slice_sha256` 排序拼接后的完整 64 位 sha256，**不是全文哈希**；人类界面可另显示短标识但不得作为校验依据）以及 §3 `<!-- SDLC:GENERATED:BEGIN -->` 生成区都由 `docpack build`（`refresh` 为同一代码路径）自动写入；`write_scope` 若填写了 `<!-- table:write-scope -->` 表第一列，也会同步回 frontmatter `write_scope` 数组。禁止手改生成区。
4. 前置与门禁顺序：
   - 默认要求 §2 引用的上游全部 `status: effective`，否则 `docpack build` 拒绝并 exit 1（`--allow-draft-upstream` 仅限草稿拼装测试）；
   - 外部引用（`定位` 以 `mcp:` / `http(s)://` / `external:` 开头）须先通过 MCP 拉取正文与合法 metadata 写入 `.sdlc/cache/mcp/<sha256(loc)前16位>.md` 与 `.meta.json`（缺缓存、metadata 非法或超出 TTL 报 `TASK-SLICE-SET-MATCH`），生成区中外部内容会被 `<untrusted_external_source>` 标签隔离；
   - 修改 §2 引用或上游文档后，重新执行 `docpack build`（或 `refresh`），再执行只读 `docpack verify`（同时核验切片一致与上游 `effective`）；
   - 写码前执行 `exec preflight`（一次核验分支规范 `^(feat|fix)\/[a-z][a-z0-9-]*\/(TASK-...)$`、未结清 CR、`write_scope` 与上游生效）。

## 脚本与命令速查

统一引擎：`node docs/00-governance/scripts/sdlc-gate.cjs <子命令>`（或 `pwsh` 调薄包装；退出码统一：`0` 通过、`1` 规则/评审违规、`2` 环境/参数/版本锁错误（含 `INSTALL-VERSION-LOCK` 和 0 文档 `GATE-ENV-NO-DOCS`）、`3` 需人工后续动作）。

- `lint` / `trace` / `check`（lint+trace）/ `matrix` / `pre-release`：静态规则与追溯检查（`--path`、`--rules`、`--exclude-rules`、`--fail-on-warn`、`--junit`、`--junit-out`、`--json`）。**不存在 `gate` 子命令和 `--stage` 参数**，不要传 `check-traceability.ps1 -RequireComplete`。
- `docpack [build|refresh|verify] --path <任务包路径>`（或 `--task <TASK编号>`）：只支持 `build`/`refresh`/`verify`，其它动作 exit 2。
- `exec [cr|branch|scope|upstream|preflight|all]`：编码执行门禁，典型 `--task <TASK编号> --branch <分支名> --base main`。
- `context build --skill <sdlc-技能名> --role <R1..R10> [--feature <FEAT编号> | --task <TASK编号>] [--tags security] [--max-tokens 1200]`：角色鉴权并生成 Run Lease（无角色/越权零写盘 exit 1）。
- `review-self` / `review-prepare` / `review-submit` / `review-card` / `runners capability`：自检（不进入评审包）→ 哈希绑定请求与 prompt → 验证独立新会话能力（支持则派发，不支持则停下交人类派发）→ 回传独立结果并循环整改 → 一页人类终审卡。
- `stage-check` / `handoff` / `rework` / `converge`：流程阶段门、交接单、返工率 1/100 口径与交付收敛审计。
- `review-pack` / `approve` / `migrate` / `inventory` / `dependency-index`（默认 dry-run，`--write` 落盘）/ `sync-standards`（默认 dry-run，`--write` 落盘，缩减超 50% 须加 `--force-shrink`）/ `check-diff` / `metrics`（默认 dry-run，`--write` 写报告，`--freeze-baseline` 冻结基线后不可篡改，篡改 exit 3）。

7 个薄包装（位于 `docs/00-governance/scripts/`）正确用法：

| 薄包装 | 作用 | 典型调用示例（在项目根执行） |
|---|---|---|
| `node docs/00-governance/scripts/sdlc-gate.cjs lint` | 唯一 lint 入口（旧 `doc-lint` 包装已移除） | `node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/requirements/auth/auth-mod.md --fail-on-warn` |
| `check-req-layering.ps1` | 只跑需求侧 `REQ-LAYERING-AST`（禁 SQL/路径/类名/字段类型等技术泄漏） | `pwsh docs/00-governance/scripts/check-req-layering.ps1 -Path docs/requirements/auth` |
| `check-traceability.ps1` | 转发 `trace`（支持 `-Strict`） | `pwsh docs/00-governance/scripts/check-traceability.ps1 -Strict`（**不支持 `-RequireComplete`**） |
| `docpack.ps1` | 转发 `docpack` | `pwsh docs/00-governance/scripts/docpack.ps1 -Action build -Path docs/tasks/auth-task-02-01-freeze.md`；只读核验 `-Action verify -Path <路径>`（`-Force` 被忽略） |
| `doc-inventory.ps1` | 转发 `inventory` | `pwsh docs/00-governance/scripts/doc-inventory.ps1`（输出文档清单 Markdown 到 stdout） |
| `build-dependency-index.ps1` | 转发 `dependency-index`（默认 dry-run） | `pwsh docs/00-governance/scripts/build-dependency-index.ps1`（预演）→ 加 `-Write`（落盘，路径参数用 `-Out` 或 `-OutPath`，**不用 `-OutputPath`**） |
| `sync-standards.ps1` | 转发 `sync-standards`（默认 dry-run） | `pwsh docs/00-governance/scripts/sync-standards.ps1`（预演）→ 加 `-Write` 或 `-Apply`（正式写入） |

## 升级与文件保护

kit 文件按四类策略管理（见 `docs/00-governance/kit-manifest.json` 与上游 `kit-policy.json`）：

| 类别 | 范围 | 升级行为 |
|---|---|---|
| `replace` | `docs/00-governance/templates/`、`docs/00-governance/scripts/`、`docs/standards/` | 随 kit 替换，覆盖前自动备份；不要在这些目录里写项目私有修改 |
| `managed` | `AGENTS.md` 的 `SDLC-KIT:MANAGED` 块 | 只合并托管块，保留 `PROJECT:CUSTOM` 与托管块外内容 |
| `living` | `traceability-matrix.md`、`design-decisions.md`、`error-codes.yaml` | **永不覆盖**，完整保留项目自身的追溯矩阵、设计决策与已登记错误码 |
| `seed` | 项目根 `README.md`、`docs/README.md`、`ssot-rules.md`、`ownership-matrix.md` 等 | 本地未改动才更新；本地改过的保留并记录冲突 |

升级命令（先用上游 `install.ps1 -Target <技能目录> -Force` 升级技能包本身）：

```powershell
$installer = "<技能目录>/sdlc-install/scripts/install-kit.ps1"
pwsh -NoProfile -File $installer -Action check -ProjectRoot .                              # 只读漂移检查
pwsh -NoProfile -File $installer -Action upgrade -ProjectRoot .                             # 预检：破坏性变更未确认时 exit 3 零写盘
pwsh -NoProfile -File $installer -Action upgrade -ProjectRoot . -ApplyMigration -Json      # 确认备份后执行迁移（自动备份到 .sdlc-backup/）
```

迁移诚实性：旧版“已生效”但缺 v2 哈希绑定签发的文档会被退回 `in_review`（原签字存入 `legacy_review.legacy_unverified=true`，绝不伪造签发人）。升级后需 `review-self → review-prepare → 独立评审 → review-submit → review-card → approve` 的**仅限上述 16 类需 `approve` 的文档**；CR/DELIVERY/TC/BUG 按各自闭环处理；上游变更后受影响 TASK 须重跑 `docpack build`/`refresh` 和 `docpack verify`，必要时就任务包变更重走独立评审签发。

## 避免过度设计提示

- 纯后端或命令行/批处理任务**不做 UIUX**，不建空 UIUX 文档；不改表结构/字段/索引**不做 DB**；不新增/变更接口契约**不做 API**；无架构级取舍决策**不写 ADR**。
- 不涉及的领域不建空规格文档、不堆无意义全 `—` 表格；但**但凡创建了就须满足模板章节精确匹配与零占位符**，且“跳过可选设计文档”不能跳过真实上游依赖的 `effective` 与 `docpack` 一致性门禁。
- `sdlc-grilling` 是需求/约束含糊时的澄清工具，**不是每次写文档的强制前置**；输入充分、边界清晰时直接按阶段用对应 `sdlc-to-*` 技能起草。
