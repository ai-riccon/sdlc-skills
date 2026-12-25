# <项目> 研发仓库

**负责人**：___（代码所有者，见 `docs/00-governance/ownership-matrix.md`）
**仓库用途**：承载项目代码与研发文档（需求 → 技术设计 → 契约 → 任务包 → 代码 → 测试 → 发布 → 运维），文档默认放在 `docs/`。
**本地启动**：___（环境依赖、构建、启动、测试命令；代码入库后补充）

本仓库使用 **sdlc-skills kit v3.0.0**（模板契约 `v2.1`）管理研发文档与门禁：所有检查逻辑集中在自包含门禁引擎 `docs/00-governance/scripts/sdlc-gate.cjs`（同文件另存为入口别名 `sdlc-context.cjs`），7 个 `.ps1` 只是转发参数的兼容薄包装（含 `doc-lint` 包装，转发 `lint`）。

## 先读什么

| 你是 | 从哪里开始 |
|---|---|
| Agent | 项目根 `AGENTS.md`（托管块 + 自定义块）→ `docs/standards/AGENTS.md` → `context build` 装配结果 → 任务包 §2 引用区与 §3 生成区切片 |
| 项目负责人 / R10 | `docs/README.md`（文档索引、编号、状态与门禁）、`ownership-matrix.md`（角色分工）、`ssot-rules.md`（单一事实源与变更纪律） |
| 需求负责人 R1 | `docs/requirements/`：PRD 需求总纲 → MOD 模块需求 → FEAT 特性卡（上游必须先 `effective` 才进入下游设计） |
| 开发与测试 R6 / R7 | `docs/tasks/`（TASK 与 DELIVERY）、`docs/testing/`（TP / TC / TR / BUG）与下方命令速查 |

文档层级：**PRD（需求总纲）→ MOD（模块需求）→ FEAT（特性卡）→ TASK（任务包）**；任务包是最小开发单位，编码前必须满足上游受治文档处于契约状态（一般 `effective`；TC 为 `reviewed`/`locked` 且严格模式需有效人类签名终审卡链、TC 永不 `effective`；仅精确匹配的例外补偿 TASK 对其 target 豁免 `effective`；BUG 等非签发类型按契约状态，不走 `approve`/`effective` 状态机）、切片快照一致并通过执行门禁。

## 目录

| 路径 | 内容 |
|---|---|
| `AGENTS.md` | Agent 入口与项目规约；`SDLC-KIT:MANAGED` 托管块由 kit 维护，项目自定义写入 `PROJECT:CUSTOM` 或块外 |
| `docs/README.md` | 文档索引、目录结构、外部平台登记（§3）、21 类清单（§4）、编号规则（§5）、状态与版本（§6）、门禁（§7）、维护（§9） |
| `docs/00-governance/` | 所有权矩阵、单一事实源规则、设计决策、追溯矩阵、错误码表、模板（`templates/`）与门禁脚本（`scripts/`）、CR 目录（`changes/`）与评审报告目录（`reviews/`） |
| `docs/standards/` | 随 kit 分发的研发规范（`replace` 类文件，升级时随官方版本替换，不要手改；项目自有约定写到项目自有文档） |
| `.sdlc/` | 项目本地配置与机器状态：`actors.yaml`（研发人员↔研发角色 R1-R10 与签发人注册表，严格模式唯一签发依据；legacy G5 终审卡验签亦认其中带非占位 `public_key` 的非作者 human）、`owners.yaml`（仅 legacy 兼容项目的签发白名单；legacy G5 亦需其中登记带非占位 `public_key` 的非作者 human）、`roles.yaml`（仅需求业务角色词典，执行授权来源是 `contracts/roles/permissions.json`）、`runners.yaml`（Agent 能力声明）、`constitution.yaml`（含项目专属 P0 红线）、`mcp-trust.json`（MCP 元数据验签信任根，`{keys:{<key_id>:{publicKeyPem, algorithm?}}}`）、`exceptions/<id>.json`（`EX-YYYY-NNN` R10 人类签名例外记录，`schema_version=exception/v2.1`，`SDLC-EXCEPTION-v2` 载荷绑定全部控制字段含补偿任务内容哈希 `compensating_task_sha256`；strict 模式只认 JSON，legacy 兼容仅显式 `strict:false` 项目可读受保护的 `docs/00-governance/exceptions.md`）、`approval-audit.jsonl`、`review-packs/`、`cache/mcp/`、`evidence/`（JUnit 证据归档，`stage-check G5/G6` 只扫此目录）、`runs/`（Run Lease）、`metrics-baseline.json`、`handoffs/`（不提交敏感缓存） |

## 21 类文档与生效路径（最重要的边界）

文档 frontmatter 的 `status` 合法值为 `draft` / `in_review` / `reviewed` / `effective` / `deprecated`（CR、DELIVERY 模板无 `status` 字段）。`reviewed` 表示评审锁定：用于 `TC`、`BUG`，须完成 `review-submit accept → review-card → review-card-payload → 非作者人类离线签名 → review-card-sign` 后才由 `review-card-sign` 写入（严格模式 G3（TC）/lint（TC/BUG）/docpack（引用 TC）校验签名链，手改 reviewed 被拒），永不生效；`deprecated` 按已确认 CR 由写者更新并过 lint/trace。**Agent 起草只写 `draft`，绝不手写 `status: effective`/`reviewed`、绝不代填 `approval`、绝不手改正文头部 `**状态**`/`**评审/确认**` 粗体摘要行。**

- **16 类走「隔离 Critic 评审 + 真人 approve」生效**（`requiresApprovalSignature: true`，均具文档级编码）：
  `PRD`、`MOD`、`FEAT`、`TD`、`ADR`、`API`、`DB`、`UIUX`、`TASK`、`TP`、`TR`、`ITER`、`RELEASE`、`RUNBOOK`、`INCIDENT`、`SECURITY`。
  其中 `RUNBOOK` 的文档编码由契约固定为 `RUNBOOK-OPS`（模板 frontmatter 不写 `code` 属正常）；`RELEASE` 的 `code`/`版本号` 是发布版本（如 `v1.0.0`），文档自身版本在 `version`（如 `v1.0`）；`TASK` 初始 frontmatter 无 `version`，由 `review-submit` 注入送审版本后供 `approve` 校验。
  标准链路（由 **`.sdlc/actors.yaml` 登记的 `kind: human` 非起草人**执行 `approve --signature`，Agent 不得自行执行）：

  ```bash
  node docs/00-governance/scripts/sdlc-gate.cjs review-self --file <文档路径> --role <R#> --actor <作者>
  node docs/00-governance/scripts/sdlc-gate.cjs review-prepare --file <文档路径> --skill <技能名> --role <R#> --actor <作者> --run <Run Lease id>
  # 未参与本文档起草的独立 Critic（隔离会话或人工派发）只读 .sdlc/review-packs/ 下的评审包，输出 critic-result.json（覆盖全部 6 个语义 Rubric）
  node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <文档路径> --report <critic-result.json> [--request <review-request.json>] --role <R#> --actor <评审派发人>
  node docs/00-governance/scripts/sdlc-gate.cjs review-card --file <文档路径>
  # 以下命令由真人本人审阅后执行（Agent 禁止自行签发）；--date 两处必须一致，SSH 签名 namespace 为 sdlc-approval：
  node docs/00-governance/scripts/sdlc-gate.cjs approval-payload --file <文档路径> --signer <actors.yaml 登记的非作者 id/姓名> --role <R#> --date <YYYY-MM-DD> > payload.txt
  ssh-keygen -Y sign -f <private-key> -n sdlc-approval payload.txt
  node docs/00-governance/scripts/sdlc-gate.cjs approve --file <文档路径> --signer <actors.yaml 登记的非作者 id/姓名> --role <R#> --date <YYYY-MM-DD> --signature payload.txt.sig
  ```

- **5 类不走 `approve`**（`requiresApprovalSignature: false`；仅对 `review-pack` / `approve` 工具入口拒绝（exit 1）且**零写盘**；编排 `review-submit` 对非签发类型可用，见各类型准确流程）：
  - **CR（变更请求）**：无 `status`/`version`，用 `结论`（`待评审`/`处理中`/`已接受待迁移`/`已完成`/`已拒绝`）与 `提出方确认`（`待确认`/`已确认`）状态机闭环；不走 `approve`，编排 `review-submit` 可用非必须（accept 后须 `review-card → review-card-payload → 人类离线签名 → review-card-sign` 才进入 `cr_closure`，签名不改 CR status）。`exec` 门禁的未结清判定：`结论` 为 `待评审`/`处理中`/`已接受待迁移`，或 `结论` 为 `已完成` 但 `提出方确认` 非 `已确认` 时触发 `EXEC-CR-GATE` 阻塞编码。CR 落实在上游源文档修改后由上游写者重走 `approve`，下游重跑 `docpack build`/`refresh` 并重评重签。
  - **DELIVERY（交付说明）**：无 `code`/`status`/`version`，必须走编排评审链 `review-self → review-prepare → review-submit → review-card` 并由非作者人类完成终审卡离线签名 `review-card-payload → 离线签名 → review-card-sign`（不走 `approve`；`review-card-sign` 不改 DELIVERY status）；随代码同 MR 提交，靠 `lint --path <DELIVERY路径> --junit .sdlc/evidence/junit.xml --commit <sha> --require-provenance --require-ci` 0 error 与 MR 人工评审合入。JUnit 证据必须归档到 `.sdlc/evidence/*.xml`（`stage-check G5/G6` 只扫描该目录，需 `commit` + `ci=true` provenance）；交付后执行 `context complete --run <IMPL_RUN_ID> --artifact .sdlc/evidence/junit.xml` 收口 R6 实现 Run Lease；`stage-check G5`（strict 与 legacy 均强制）会校验 DELIVERY 评审链与人类签名终审卡（`state`/`result`/`request`/`prompt`/`review-card`/`state.human_signature` 与当前目标哈希绑定并验签通过，不只是哈希链；legacy 项目仍需 `actors.yaml` 或 legacy `owners.yaml` 登记带非占位 `public_key` 的非作者 human）与已完成租约。`review-status` 在 accept 后返回 `generate_review_card`、`review-card` 后未签返回 `sign_review_card`（`human_signature_valid=false`）、签名后返回 `human_mr_review_and_merge`；重新生成 `review-card` 会递增 `card_generation` 并改变 `card_sha256`，使旧人类签名失效（当前状态内）。
  - **TC（测试用例集）与 BUG（缺陷登记）**：多行登记表、无文档级 `code`（`noCode: true`）；TC 用 `用例编号` 列（如 `TC-AUTH-01-001`）绑定 AC，BUG 用缺陷表编号列（如 `BUG-AUTH-001`）登记缺陷。由 R7 以 `draft` 起草：`review-submit accept` 后先为 `independent_review_passed`（不再自动锁定 `reviewed`）；TC 必须走编排评审链并完成人类签名终审卡（`review-self → review-prepare → review-submit → review-card → review-card-payload → 非作者人类离线签名 → review-card-sign`），签名成功后由 `review-card-sign` 写 `status: reviewed`（不走 `approve`、永不 `effective`；`review-status` 签后返回 `completed`）；BUG 可走编排 `review-submit`（非必须），同样只有 `review-card-sign` 成功后才锁定 `reviewed`（签后 `review-status` 返回 `mr_review_and_merge`）。二者均以 `lint` / `trace` 0 error 与 MR 评审闭环；`approve` 拒绝所有非签发类型。BUG 缺陷行关闭时必须完成逃逸归因：`root_cause_stage`、`escaped_upstream_doc`、`should_gate_have_caught`（未关闭行可填 `待归因`），关闭时 `should_gate_have_caught` 为 `yes` 须关联新规则+变异测试改进项（`gate_improvement_ref`），为 `semantic` 须关联新 Rubric+Golden Eval 改进项，目标 48 小时内回流。CR accept 后需 `review-card → review-card-payload → 离线签名 → review-card-sign`（不改 status），签后 `review-status` 返回 `cr_closure`。
  - **REVIEW（评审报告）**：只能由 `review-submit` 机器生成（`code` 格式 `REVIEW-YYYYMMDD-NNN`），不要手工复制模板冒充评审报告，也不要对 REVIEW 报告再跑评审或 `approve`。

## 全流程与 16 个技能分工（全部 `sdlc-` 前缀）

16 个技能名称统一带 `sdlc-` 前缀，避免与外部第三方同名技能冲突；所有技能写作前用 `context build` 装配本技能规则卡片与上游切片。完整的阶段优先级、逐脚本参数说明与每个技能的标准六要素 Prompt 见上游技能包根 `README.md` 的「软件研发全流程使用指南」章节。

| 顺序 / 阶段 | 技能 | 主责角色（Agent 起草） | 前置输入 | 主要输出 | 闭环方式 |
|---|---|---|---|---|---|
| S0 环境与治理基座（全程最先） | `sdlc-install` | R10 项目负责人 + 维护者 | 技能包目录、目标项目根、真人白名单 | kit 安装/升级/迁移、`.sdlc/actors.yaml` 与业务角色词典 `roles.yaml` 检查 | `install-kit.ps1 -Action check` exit 0、版本锁一致 |
| S1 需求澄清（按需） | `sdlc-grilling` | R1（业务/产品） | 模糊想法、草稿或上游冲突描述 | 访谈纪要与问题清单（不产受管规格文档） | 结论移交 `sdlc-to-requirements` 落 PRD/MOD/FEAT |
| S1 需求规格 | `sdlc-to-requirements` | R1 | 业务目标、用户场景、访谈结论 | `PRD` / `MOD` / `FEAT` | `review-self → review-prepare → review-submit → review-card → approve` |
| S2 技术方案 | `sdlc-to-tech-design` | R2 | 已生效 PRD/MOD/FEAT | `TD`（§7 登记 IF 接口项）/ `ADR` | 上述 `approve` 生效链 |
| S3 接口契约 | `sdlc-to-api` | R3 | 已生效 FEAT 与 TD（§7 `IF` 项） | `API` + 同目录 `*.openapi.yaml` 并绑定 | `approve` + `API-CONTRACT-MATCH` |
| S3 数据库设计 | `sdlc-to-database` | R4 | 已生效 TD、FEAT 数据需求 | `DB`（DDL/字段/索引/逻辑删除唯一键） | `approve` |
| S3 界面交互 | `sdlc-to-uiux` | R5 | 已生效 FEAT、API 错误码语义 | `UIUX`（10 种强制状态） | `approve`（纯后端等不涉及界面时可不做） |
| S4 任务拆解 | `sdlc-to-tasks` | R6 | 已生效 FEAT/TD/API/DB 等上游 | `TASK`（§2 引用区、§3 生成区、`write_scope`） | `docpack build` → 上述 `approve` 生效链 |
| S4 测试设计（可与 S4/S5 并行） | `sdlc-to-testing` | R7 | 已生效 FEAT（AC）、TD/API | `TP` + `TC`（绑定 `FR`/`AC`/`IF` 编号） | `TP` 走 `approve`；`TC` 走编排评审（须 `review-card → review-card-payload → 非作者人类离线签名 → review-card-sign` 后才锁定 `reviewed`，不走 `approve`）+ `lint`/`trace` |
| S5 编码实现 | `sdlc-implement` | R6 | 已生效 TASK（`docpack verify` 通过）、`write_scope`、分支规范 | 业务代码 + `DELIVERY` 交付说明 | 代码 MR + CI 门禁；`DELIVERY` 走编排评审 + 人类终审卡离线签名（`review-card-payload`/`review-card-sign`）+ `lint --junit .sdlc/evidence/*.xml` + `context complete` + MR，不走 `approve` |
| S5 测试驱动开发 | `sdlc-test-driven-development` | R6（配合 R7 用例） | TASK、AC 与接口契约 | 红-绿-重构测试代码与真实 JUnit XML | 测试证据经 `trace --junit` 与 MR/CI 核验 |
| S6 测试执行 | `sdlc-test-execution` | R7 | 已生效/评审通过的 TP、`reviewed` 锁定的 TC、可测构建与 JUnit | `TR` 测试报告 + `BUG` 缺陷登记与逃逸归因 | `TR` 走 `approve`（发布要求结论为「通过」）；`BUG` 可走编排评审（须人类签名终审卡后锁定 `reviewed`）+ MR + 行级归因门禁，不走 `approve` |
| 全程（变更触发，优先于编码） | `sdlc-change-request` | 提出方 / R10 协调 | 上游矛盾、需求/设计变更诉求 | `CR` 记录与修订、结清跟踪 | CR 状态机 + `lint` / `exec`；禁走 `approve` |
| S7 发布准出 | `sdlc-to-release` | R8（`ITER` 由 R10 滚动制定） | 已生效 TR（结论「通过」）、无未结 CR、包版本 | `RELEASE`（版本号如 `v1.0.0`）/ `ITER`、回滚预案 | `approve` + `sdlc-gate.cjs pre-release` 0 error |
| S7 运维与安全 | `sdlc-to-operations` | R9 | 部署架构、监控告警、故障/安全事件 | `RUNBOOK`（首次上线前备好）/ `INCIDENT` / `SECURITY` | `approve` + MCP 隔离/凭据扫描门禁 |
| 全程治理（贯穿各阶段） | `sdlc-governance` | R10 | 各阶段文档、评审记录、实测指标输入 | 追溯矩阵 17 项检查（结论「是/不适用」）、独立评审组织、例外登记、`metrics` 度量 | `trace` 0 error、`metrics` 基线未篡改（exit 0/3） |

## 任务包（TASK）工作法

1. §2 引用区（`<!-- table:task-refs -->`）7 列：`引用的文档 | 来源 | 定位 | 版本 | 状态 | 需读章节 | 校验值`。R6 或 Agent 起草 `引用的文档`（上游编号如 `MOD-AUTH`）、`来源`（`仓库`）、`定位`（仓库相对路径，如 `docs/requirements/auth/auth-mod.md`）与 `需读章节`。
2. `需读章节` **只写章节号选择器**（如 `§7`、`§4, §6`、`7-9`、`全文` 或 `*`，区间跨度 ≤50），**不要写中文标题文字**（解析报 `TASK-SLICE-SET-MATCH`）。
3. `版本`、`状态`（中文，如 `已生效`）、`校验值`（该行所选切片 `slice_sha256` 升序排序、以换行拼接后整体 SHA-256 的前 12 位 hex，**不是全文哈希**；人类界面可另显示短标识但不得作为校验依据）以及 §3 `<!-- SDLC:GENERATED:BEGIN -->` 生成区都由 `docpack build`（`refresh` 为同一代码路径）自动写入；`write_scope` 若填写了 `<!-- table:write-scope -->` 表第一列，也会同步回 frontmatter `write_scope` 数组。禁止手改生成区。
4. 前置与门禁顺序：
   - 默认要求 §2 引用的上游为 ctx.docs 内受治理文档且状态满足契约：一般须 `status: effective`，TC 引用须为 `reviewed`（兼容 `locked`；严格模式须有效人类签名终审卡链；TC 永不 `effective`），仅精确匹配的例外补偿 TASK 对其 target 豁免 `effective`，BUG 等其他非签发类型按契约状态（不走 `approve`/`effective` 状态机）；否则 `docpack build` 拒绝并 exit 1（`--allow-draft-upstream` 仅限草稿拼装测试）；
   - 外部引用（`定位` 以 `mcp:` / `http(s)://` / `external:` 开头）须先通过 MCP 拉取正文与合法 metadata（owner/source_uri/revision/content_sha256/fetched_at/ttl_seconds/key_id/signature，`source_uri` 必须等于引用定位，TTL 1–604800 秒，key_id 须命中信任根 `.sdlc/mcp-trust.json`，metadata 签名按去除 `signature` 后的 canonical JSON 验签；`.sdlc/mcp-trust.json` 结构、canonical 规则与完整示例见 `docs/00-governance/ssot-rules.md` §3.6）写入 `.sdlc/cache/mcp/<sha256(loc)前16位>.md` 与 `.meta.json`（缺缓存、metadata 非法或超出 TTL 报 `TASK-SLICE-SET-MATCH`），校验值按 A3 口径由缓存正文切片计算 12 位切片组哈希；生成区中外部内容会被 `<untrusted_external_source>` 标签隔离；
   - 修改 §2 引用或上游文档后，重新执行 `docpack build`（或 `refresh`），再执行只读 `docpack verify`（同时核验切片一致与上游状态：一般 `effective`、TC `reviewed`/`locked`、例外补偿 target 豁免规则）；
   - 写码前执行 `exec preflight`（一次核验分支规范 `^(feat|fix)\/[a-z][a-z0-9-]*\/(TASK-...)$`、未结清 CR、`write_scope` 与上游生效）。

## 脚本与命令速查

统一引擎：`node docs/00-governance/scripts/sdlc-gate.cjs <子命令>`（或 `pwsh` 调薄包装；退出码统一：`0` 通过、`1` 规则/评审违规、`2` 环境/参数/版本锁错误（含 `INSTALL-VERSION-LOCK` 和 0 文档 `GATE-ENV-NO-DOCS`）、`3` 需人工后续动作）。

- `lint` / `trace` / `check`（lint+trace）/ `matrix` / `pre-release`：静态规则与追溯检查（`--path`、`--rules`、`--exclude-rules`、`--fail-on-warn`、`--junit`、`--junit-out`、`--json`）。`lint --junit <XML>` 会真实校验 JUnit（缺失/为空/不可解析/无 testcase/失败或跳过均报 `TRACE-COVERAGE-JUNIT`；先做原始 XML 词法/良构扫描，不先全局删标签再拼接：注释/CDATA/处理指令(PI)/DOCTYPE 仅合法位置跳过，标签内/属性内插入即拒（split-tag/非法构造 fail-closed），DOCTYPE 仅 prolog 根前一次且支持 `[ ... ]` 内部子集；PI 伪 testcase 不计有效、CDATA/注释/PI 文本中的 `<failure>` 不误报；failure/error/skipped 按 local-name 识别，任意数量/前导冒号 QName 前缀如 `<j:failure>`/`<a:b:failure>`/`<:skipped>` 同样拒绝；`lint --junit` 与 `inspectJunitEvidence` 共用该良构 XML+实际 testcase 校验，注释/CDATA/PI/属性伪 testcase、未闭合、空 suite 不列 valid；解析引号感知，testsuite/property 属性值内合法 `>`/`<` 如 `name="x > 0"` 不误拒；`--junit`/`--commit` 缺值 exit 2 `GATE-ARGS-UNKNOWN`）；`--commit/--require-provenance/--require-ci` 校验 XML 自报的 commit/ci 字段（**单独传 `--commit` 也触发** provenance 校验，缺 `ci=true` 或 commit 不匹配报 `TRACE-*`；非密码学证明，真实性由 CI/MR 人工核验）。`stage-check G5/G6` 只发现 `.sdlc/evidence/*.xml` 中结构有效且通过 provenance 的 JUnit，其他目录的 JUnit 不会计入。**不存在 `gate` 子命令和 `--stage` 参数**，不要传 `check-traceability.ps1 -RequireComplete`。
- `docpack [build|refresh|verify] --path <任务包路径>`（或 `--task <TASK编号>`）：只支持 `build`/`refresh`/`verify`，其它动作 exit 2；新建 TASK 须先起草保存 TASK 文件（`context build` 新建时用 `--feature`/省略，不传尚不存在的 `--task`），再运行 `docpack build/verify`。非外部引用统一权威解析：`引用的文档`（路径型/code型）/`定位`/link 若同时给出须全部指向同一 `ctx.docs` 受治理文档，不匹配/非受治理文件/伪造编号/未 `reviewed` TC fail-closed（切片只来自真实受治理文档，不嵌入伪造内容）；TC 编号空/`—` 定位按编号回退（真实 TC `type=TC` 且 raw 词边界包含该编号，显式定位不匹配仍拒）；build/verify/lint 同口径。
- `exec [cr|branch|scope|upstream|preflight|command|all]`：编码执行门禁，典型 `--task <TASK编号> --branch <分支名> --base main`；严格模式 preflight 还需 `--run <Run Lease id> --role R6 --actor <自然人id>`；`exec command --task <TASK> --command <命令>` 校验命令白名单/禁止动作（`EXEC-CMD-DENIED`）。变更集完整收集：解析 git rename/copy 源+目标双侧路径，合并工作区改动与未跟踪文件；路径保留 Git `-z` 原始字节（不 trim 首尾空白/不去引号）；CLI `--files`/`--path`/`--paths` 仅按逗号拆分不 trim 保留真实首尾空白路径（不能通过首尾空白/控制字符或大小写变体绕过受保护/写域/工具产物检查）；写域/受保护/工具产物匹配统一大小写不敏感；`--base` 必须先解析为合法 commit（拒绝以 `-` 开头的选项注入/非法值，fail-closed，仅把解析出的 hash 传给 git diff）；`check-diff --base` 即使同时配 `--files` 也先校验 base，`check-diff` 用 `-z` 原样解析 git 变更列表（支持非 ASCII/空白 docs 路径）；显式 `--files` 不遮蔽工作区其他越界/受保护改动（fail-closed）；非 git/无法读取 git status 即使传 `--files`/`--base` 也 fail-closed 拒绝；`converge` 同样保留 `-z` 真实路径。受保护路径含 `.sdlc/mcp-trust.json`、`.sdlc/cache/mcp/**`、`.sdlc/roles.yaml`、`.sdlc/exceptions/**`（例外记录须通过完整字段/R10 human 公钥签名/目标哈希/补偿任务校验才可豁免 scope，`EX-YYYY-NNN`、`SDLC-EXCEPTION-v2`、目标内容变化即失效）。
- `context build --skill <sdlc-技能名> --role <R1..R10> --actor <自然人id> [--output <受管类型>] [--feature <FEAT编号> | --task <TASK编号>] [--tags security] [--max-tokens 1200]`：角色鉴权并生成 Run Lease（无角色/越权零写盘 exit 1；多输出技能严格模式必须显式 `--output`；新建 TASK 不得传 `--task`）。
- `context complete --run <Run Lease id> [--status completed|revoked] [--artifact <证据路径>]`：结束/撤销 Run Lease 并写审计指纹；G5 要求至少一个已完成的 R6 实现租约（`sdlc-implement`，或 `sdlc-test-driven-development` 单独场景），完成后租约不可改回 active。
- `review-self` / `review-prepare` / `review-submit` / `review-card` / `review-card-payload` / `review-card-sign` / `runners capability` / `review-status`：自检（不进入评审包；0 error 写 `self_reviewed`，失败写 `self_review_failed` 并由 `review-status` 引导 `revise_then_review_self`）→ 哈希绑定请求与 prompt → 验证独立新会话能力（支持则派发，不支持则停下交人类派发）→ 回传独立结果并循环整改 → 一页人类终审卡；非签发类型（DELIVERY/TC/BUG/CR）须由非作者人类离线签名终审卡（`review-card-payload` 输出 `SDLC-REVIEW-CARD-v1` → 离线签名 → `review-card-sign` 写 `state.human_signature`，失败零写盘、Agent 环境拒绝，TC/BUG 签后才写 `reviewed`）。`review-status` 的 `next_action`：accepted 未生成卡：签发型 `human_final_review_and_approve`、非签发型 `generate_review_card`；`awaiting_human_review` 无有效签名卡 `sign_review_card`（`human_signature_valid=false`）；签后 DELIVERY `human_mr_review_and_merge`、TC `completed`、BUG `mr_review_and_merge`、CR `cr_closure`；签发型 `awaiting_human_review`=`human_sign_or_reject`、`approved`=`completed`；重新生成 `review-card` 会递增 `card_generation` 并改变 `card_sha256`，使旧人类签名失效（当前状态内；本地整仓回滚仍属 R15 本地信任边界）；`approve` 拒绝所有非签发类型。
- `stage-check` / `handoff` / `rework` / `converge`：流程阶段门、交接单、返工率 1/100 口径与交付收敛审计。`stage-check G5` 在 strict 与 legacy 均强制要求 DELIVERY 完整评审链 + 非作者人类签名终审卡（`state`/`result`/`request`/`prompt`/`review-card`/`state.human_signature` 与当前目标哈希一致并验签通过，伪造 state/任意卡片/无签名失败；legacy 项目仍需 `actors.yaml` 或 legacy `owners.yaml` 登记带非占位 `public_key` 的非作者 human）、已完成 R6 实现 Run Lease 与 `.sdlc/evidence/*.xml` 中经原始 XML 词法/良构扫描（注释/CDATA/PI/DOCTYPE 仅合法位置跳过，标签内/属性内插入或 split-tag 即拒；DOCTYPE 仅 prolog 根前一次且支持 `[ ... ]` 内部子集）后仍为良构 XML、含实际 testcase 且带 commit+`ci=true` provenance 的 JUnit；严格模式 G3（TC）/lint（TC/BUG）/docpack（引用 TC）对 `reviewed` 同样要求签名链；显式 legacy 仅 G3/lint/docpack 对 TC/BUG 上游按历史状态兼容、不做机器验签。G0/preflight/G2–G4 的 Constitution Check 只拒整值占位 token/短语（`<项目名>`/`___`/纯 `TODO`/`TBD`/`FIXME`/`替换为项目名`/`请填写…`）或模板指令句 `按本项目实际要求填写`，不误杀实质句中的 `TODO`/`FIXME`/`替换为`/`请填写`/`TBD`（如 `（例：…）` 或 `<IE11>`），P0 内容合规由人工/独立 Critic 评审。
- `review-pack` / `approve` / `migrate` / `inventory` / `dependency-index`（默认 dry-run，`--write` 落盘）/ `sync-standards`（默认 dry-run，`--write` 落盘，缩减超 50% 须加 `--force-shrink`）/ `check-diff` / `metrics`（默认 dry-run，`--write` 写报告，`--freeze-baseline` 冻结基线后不可篡改，篡改 exit 3）。

统一入口与 7 个兼容薄包装（位于 `docs/00-governance/scripts/`；`doc-lint` 的 `.ps1` 与其余 6 个见下表）正确用法：

| 薄包装 | 作用 | 典型调用示例（在项目根执行） |
|---|---|---|
| `node docs/00-governance/scripts/sdlc-gate.cjs lint` | 唯一 lint 入口 | `node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/requirements/auth/auth-mod.md --fail-on-warn` |
| `doc-lint`（`.ps1` 兼容薄包装） | 7 个兼容 `.ps1` 之一，转发 `lint`（不实现独立逻辑；建议直接用 `sdlc-gate.cjs lint`） | 参数同上述 `lint` 命令，建议直接运行 `node docs/00-governance/scripts/sdlc-gate.cjs lint --path <文档>` |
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

迁移诚实性：旧版“已生效”但缺 v2 哈希绑定签发的文档会被退回 `in_review`（原签字存入 `legacy_review.legacy_unverified=true`，绝不伪造签发人）。升级后需 `review-self → review-prepare → 独立评审 → review-submit → review-card → approve` 的**仅限上述 16 类需 `approve` 的文档**；非签发类型按各自闭环处理（DELIVERY/TC/BUG/CR 需 `review-card-payload → 离线签名 → review-card-sign` 的人类签名终审卡，TC/BUG 签后写 `reviewed`；产物永不 `effective`；G5 DELIVERY 在 strict 与 legacy 均强制校验该终审卡，legacy 仍需 actors.yaml 或 legacy owners.yaml 登记带非占位 public_key 的非作者 human）；上游变更后受影响 TASK 须重跑 `docpack build`/`refresh` 和 `docpack verify`，必要时就任务包变更重走独立评审签发。strict 项目不再接受 legacy `docs/00-governance/exceptions.md`，旧例外需按 `.sdlc/exceptions/<id>.json` 重新登记（含 `compensating_task_sha256` 内容哈希）；显式 legacy 项目兼容读取该 md 但字段严格校验。

## 避免过度设计提示

- 纯后端或命令行/批处理任务**不做 UIUX**，不建空 UIUX 文档；不改表结构/字段/索引**不做 DB**；不新增/变更接口契约**不做 API**；无架构级取舍决策**不写 ADR**。
- 不涉及的领域不建空规格文档、不堆无意义全 `—` 表格；但**但凡创建了就须满足模板章节精确匹配与零占位符**，且“跳过可选设计文档”不能跳过真实上游依赖的契约状态（一般 `effective`；TC `reviewed`/`locked` 且严格模式人类签名链、永不 `effective`；仅精确匹配例外补偿 TASK 对 target 豁免 `effective`；BUG 等非签发按契约状态）与 `docpack` 一致性门禁。
- `sdlc-grilling` 是需求/约束含糊时的澄清工具，**不是每次写文档的强制前置**；输入充分、边界清晰时直接按阶段用对应 `sdlc-to-*` 技能起草。
