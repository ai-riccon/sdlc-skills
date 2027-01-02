# Changelog

本文件记录 `sdlc-skills` 技能包的版本变更。v4.0.0 为不兼容重构版本；v3 及更早版本历史已移除，请查看 Git 历史（`git log` / `git show`）。

## 未发布（基于 v4.1.0 的缺陷修复）

### 修复 OpenCode guard 与 CR 替代版本归档冲突（新增受控 `archive` 命令）
- 根因：试点 `sdlc-triage` 会话在 `sdlc-to-requirements` 替代版本流程中执行 `docs/.archive/20270102/...` 归档时被默认 guard 拒绝（`GUARD-SHELL-PROTECTED`）；guard 默认保护 `docs/.archive`，但 `sdlc-change-request` 与 5 个设计/需求技能都要求把原文档归档到该目录，导致 CR 替代版本流程在默认 guard 下无法由 Agent 完成。
- 修复：gate 新增受控 `archive --file <文档> [--date YYYYMMDD]` 命令（`tools/gate/src/archive.ts`）：仅允许 `docs/` 下普通文件（拒绝 `.archive`/模板/脚本/越界路径），按字节原样移动至 `docs/.archive/YYYYMMDD/原相对路径`，目标已存在拒绝覆盖；失败 output fail-closed exit 2（`GATE-ARGS-UNKNOWN` / `GATE-ENV-NO-DOCS`）。guard 仍拒绝直接写 `docs/.archive`，但放行 gate `archive` 命令；`sdlc-change-request` 与 `sdlc-to-requirements`/`sdlc-to-tech-design`/`sdlc-to-api`/`sdlc-to-database`/`sdlc-to-uiux` 的 SKILL 与命令块改为用 `archive` 命令归档；同步 kit docs/README、adapters/opencode/README、README、docs/README、cli-reference、adoption-boundaries、quickstart 与维护文档（命令 8→9 组）。
- 证据：`tools/gate/test/archive.test.mjs`（正例/负例）、`opencode-guard.test.mjs`（受控归档命令允许、直接写仍拒绝）、`cli.test.mjs`、`source-health.test.mjs` 通过；`node tools/gate/scripts/build.mjs`、`node tools/codegen/generate.mjs --check`、`scripts/verify-supply-chain.mjs`、`scripts/verify-kit.ps1` 全通过。

### 修复 `sdlc-triage` 路由与 CR 生命周期口径
- 路由：明确凡 CR/需求/API/UIUX 变更涉及 AC 或测试口径，链路必须包含 `sdlc-to-testing`；`sdlc-test-execution` 只按 TC 执行并回填结果/TR/BUG，不新增或修改 TC 设计。核实阶段禁止向 `docs/` 或 `.sdlc/` 写临时文件。
- CR 生命周期：`sdlc-change-request` 与 `sdlc-triage` 明确 CR 首次落盘按当前实际登记 `change-impact`（待替代目标可处置=不适用并写后续计划），替代版本落盘后必须在同一 CR 更新实际处置并重跑 `change impact`；CR 闭环前不得单独提交为基线，已提交 CR 不原地改写，由新 CR 承接。
- 证据：`tools/gate/test/source-health.test.mjs` 新增/更新 `sdlc-triage` 与 `sdlc-change-request` 断言通过；`node tools/codegen/generate.mjs --check` 零漂移；全量 `verify-all --full` 通过。

### 新增入口研判与调度技能 `sdlc-triage`（技能数 16 → 17）

- 定位：用户不知道该用哪个 `sdlc-*` 技能或流程、或反馈性质不明时先触发；只读核实项目事实（`docs/` 受管文档、Git 状态、只读门禁命令与已有证据），事实不清或属业务口径时调用 `sdlc-grilling` 澄清，输出分类结论与确认包。
- 调度：经用户明确确认后同一会话转为调度者，状态记入 `.sdlc/triage/<id>.json`（非受管）；逐步创建独立子会话，每个子会话只执行一个主技能，派发 prompt 固定技能名/输入/约束/交付与结构化回报（`done|needs_user|blocked|failed`）；默认串行单工作区，仅 `task-order` 允许时并行并使用独立 git worktree/会话；等待宿主完成通知，不空转轮询，不直接改代码或受管文档，不写 `.sdlc/reviews`/`.sdlc/evidence`，不绕过 guard、门禁、TDD 或独立 Critic。
- 确认与验收：确认包包含事实证据、分类、每步技能/依赖/目录、预期交付、验收命令与标准、需用户决策的检查点及 CR/替代版本/重开 G6/G7；下游 grilling、TASK 计划确认、发布/运维事实等须由用户决策，调度者原样转交并等待答复，不代答。每步完成后调度者独立只读验收（门禁真实退出码、交付物/JUnit/DELIVERY/Critic 记录、Git diff/写域与受保护路径、确认包标准），未验证写 `notChecked`；每步最多 1 次纠正性重派，仍失败则 `blocked` 上报；宿主不具备独立会话创建/完成通知/续派能力时降级手动 Prompt 模式，不得假装已派发或已验收。
- 不新增门禁、规则、阶段、模板或受管文档；无受管交付物，不执行 `review pack`/`review submit`。同步更新 `README.md`、`docs/README.md`、`docs/architecture.md`、`docs/maintainers.md`、`CONTRIBUTING.md`、`adapters/README.md`、`docs/user-guide/quickstart.md`（新增入口说明与标准 Prompt）、`docs/user-guide/cli-reference.md`、`docs/user-guide/adoption-boundaries.md` 及 16 → 17 技能计数。
- 证据：`tools/codegen/lib/skills-md.mjs` 生成 `sdlc-triage/SKILL.md`（<8192B）；`tools/gate/test/source-health.test.mjs` 补充断言（事实核实、grilling、确认包、调度者只读验收、重派上限、宿主降级、不越过门禁、路由覆盖全部其他技能）；`tools/codegen/generate.mjs --check`、`tools/codegen/check-consistency.mjs`、`scripts/check-docs.mjs`、`scripts/verify-kit.ps1`、`scripts/verify-supply-chain.mjs`、`scripts/test-pack.ps1`（17 技能安装）与 `verify-all --full` 通过。

### G5 证据跨提交继承修复（试点 riccon-rbac 多任务顺序交付共享文件误报 G5-EVIDENCE-STALE）

- 根因：`validateG5Evidence` 在 Git 模式下按 DELIVERY 审查记录冻结的 `evidence.changed_files` 重算证据哈希，但对其中每个 `code_files` 读取当前工作区内容哈希；多任务顺序交付中后续 TASK 在自身已批准 `write_scope`/CR 内合法修改前序 TASK 交付过的共享文件（如前端路由/导航、后端登录服务等），导致前序 TASK 完成后重跑 `stage-check --phase G5 --task <TASK>` 被误报 `G5-EVIDENCE-STALE`。
- 修复：仅在审查记录与当前按冻结 `changed_files` 重算的 `evidence_hash` 不一致，且 stored 记录为 `mode: git`（`changed_files` 为字符串数组且存在 `code_files`）时尝试“后续已审查任务继承”：stored 计划（`plan_path`/`plan_hash`）与 JUnit（`junit_files` path+sha256 集合）必须与当前完全一致；代码文件差异按文件判定，当前文件 sha256 等于 stored，或等于另一条有效 pass 审查记录 `evidence.code_files[]` 中同 path 的 sha256（该记录须 `mode: git`、`evidence_hash` 等于自身 `evidence` 的规范化哈希，且排除当前 target/记录文件），或被另一条有效 pass 记录 `changed_files` 显式包含且当前文件已不存在（删除继承），才视为已被后续已审查任务继承；仅全部差异均可解释时通过并返回 stored 快照与 `recHash`，否则仍报 `G5-EVIDENCE-STALE`；计划/JUnit 变化、未被覆盖的代码篡改与 `extraCode` 检查仍阻断；declared 模式与无 `evidence_hash` 的旧记录行为不变。
- 同步：`docs/user-guide/cli-reference.md`、`docs/user-guide/quickstart.md` G5 行与 kit `docs/README.md` 补充 G5 证据继承口径；重建 gate dist 并同步 kit bundle（`tools/gate/scripts/build.mjs`）。
- 证据：`tools/gate/test/evidence-plan.test.mjs` 新增回归（顺序任务 A→B 共享文件继承后 `--task A`/`--task B` 均 exit 0、共享文件删除继承、篡改未覆盖内容/JUnit 变化/计划变化仍 `G5-EVIDENCE-STALE`、后续 revise/blocking 或 `evidence_hash` 不自洽记录不能作为继承来源）；`npm run typecheck`、`npm run test` 零失败。

### LINT-TYPE-UNRECOGNIZED 误报 TASK 声明的非受管辅助交付物修复（试点 riccon-rbac 接入指南缺陷）

- 根因：试点 TASK-ROLE-02-01 v1.2 在 `write_scope`/`doc_scope` 显式将 `docs/operations/rbac-integration-guide.md` 声明为 FR-ROLE-02-06 / AC-ROLE-02-18「其它项目接入规范与初始化说明」的交付物，但 `lintDocs` 对受治理目录内所有无法归类的 Markdown 一律报 `LINT-TYPE-UNRECOGNIZED`，导致仓库级 `lint --repo-root .` exit 1（G5 单任务门禁已通过），作者只能登记偏差。
- 修复：`tools/gate/src/engine.ts` 对 unrecognized 且位于受治理目录的 Markdown，若其 relPath 被任意活动且已识别 TASK 的 frontmatter `write_scope`/`doc_scope`（含精确路径与 `*`/`**`/`?` glob，复用 G5 同口径 `taskWriteScope`/`taskDocScope`/`matchesAnyGlob`）匹配，则不再报 `LINT-TYPE-UNRECOGNIZED`；仍不视为 22 类受管文档（不要求 Critic/模板章节/结构化追溯，不计入受管文档），但继续纳入密钥扫描（`SEC-CRED-SCAN`）。未被任何活动 TASK 声明的受治理目录未知文档、以及归档 TASK 的声明仍报原错；显式 `lint --path` 指向已声明辅助交付物时不再误报 `GATE-ENV-UNRECOGNIZED`。`review pack/submit`、`stage-check`、`trace` 对 unrecognized 文档的既有排除保持不变。
- 同步：`docs/user-guide/cli-reference.md` 与 kit `docs/README.md` 补充 `LINT-TYPE-UNRECOGNIZED` 辅助交付物例外说明；重建 gate dist 并同步 kit bundle（`tools/gate/scripts/build.mjs`）。
- 证据：`tools/gate/test/lint-rules.test.mjs` 新增回归（精确 `doc_scope`、通配 `write_scope` 与实现约束表一致、单星不跨目录、双星跨目录、未声明同目录文档仍报 `LINT-TYPE-UNRECOGNIZED`、已声明辅助交付物仍命中 `SEC-CRED-SCAN`）；`node tools/gate/scripts/build.mjs`、`node --test tools/gate/test/lint-rules.test.mjs`、`node tools/codegen/generate.mjs --check`、`node tools/codegen/check-consistency.mjs`、`node scripts/check-docs.mjs`、`node scripts/verify-dist-src.mjs` 全部 exit 0。

### 写域自洽、跨 TASK 交接落项与真实 JUnit 证据口径修复（试点 riccon-rbac TASK-AUTH-01-02 缺陷）

- 根因：试点 TASK-AUTH-01-02 的 §4 要求实现 P07 在线会话页面并接入接口、退出登录入口与 P07 会话失效跳转 P01，但该 TASK frontmatter/`write_scope` 未包含 `frontend/src/router/index.ts`、`frontend/src/layout/**`、`frontend/src/stores/auth.ts`、`frontend/src/api/http.ts`、`frontend/src/views/login/**`（路由/布局归 TASK-ROLE-02-02）及 `backend/pom.xml`；执行会话只能在写域内交付 P07 页面/独立路由模块，把路由/布局/退出入口接线留给 TASK-ROLE-02-02，而 TASK-ROLE-02-02 任务包并未明确承接 P07 接入；JUnit 因不能改 `pom.xml` 只能从真实 Surefire 报告聚合生成独立 XML 并在 DELIVERY 登记偏差，Critic 也指出下游任务未明确落项。
- 修复：`sdlc-to-tasks` 硬约束新增「写域自洽」：`write_scope` 须与 §4 步骤/验收自洽并覆盖全部文件及共享集成点（路由、布局、导航、状态/请求模块、构建与证据输出配置）；确需后续 TASK 承接时须在当前 TASK 引用承接 TASK 编号/衔接点，并在承接 TASK §4 步骤/§7 风险落项，禁止口头遗留或仅交付时登记；JUnit/证据输出路径须与构建配置一致并写明产出或聚合口径。`sdlc-implement` 与 `sdlc-test-driven-development` 新增真实证据生成口径：优先在计划/写域内测试配置产出任务独立 JUnit；构建配置属其他 TASK 写域时不得越界修改，可基于真实测试执行产生的 Surefire/JUnit 报告聚合为任务独立 `.sdlc/evidence/<TASK>-junit.xml` 并在 DELIVERY §3 明确登记偏差；聚合仅限真实用例/结果，不得虚构或改写，未执行不得写通过。
- 同步：TASK 模板 §4/§7 section-spec 与正文（源 `contracts/docs/section-specs.json`、`tools/codegen/lib/templates.mjs`）及 DELIVERY §3 指引、kit 模板与契约镜像、`docs/user-guide/quickstart.md` 的 `sdlc-to-tasks`/`sdlc-implement` Prompt；16 份 SKILL 经 codegen 重新生成（均 `< 8192B`），quickstart 保持 `< 32KB`。
- 证据：`tools/gate/test/source-health.test.mjs` 新增写域/承接/证据生成回归断言；`node tools/codegen/generate.mjs --check`、`node tools/codegen/check-consistency.mjs`、`node scripts/check-docs.mjs`、`node --test tools/gate/test/source-health.test.mjs` 全部通过（exit 0）。

### LINT-PLACEHOLDER-ZERO 下划线占位符误报修复（试点 Flyway/路径双下划线缺陷）

- 根因：`tools/gate/src/rules/lint.ts` 对任意 `_{2,}` 连续下划线一律判为未替换占位符，导致 DELIVERY 合法记录 Flyway 迁移文件名（如 `V1__BaselineSchema.java`、`db/migration/V1__BaselineSchema.java`）及 `__tests__/`、`__init__.py`、`__types__/` 等路径/代码标识符被误报。
- 修复：新增上下文判定 `isUnderlinePlaceholder`，按代码/路径 token 区分：仍拦截纯下划线空白（`____`、`__`）、3 个及以上连续下划线、包裹占位词或大写/数字内容的双下划线（`__TODO__`、`__FILL_ME__`、`__todo__`、`__待填写__`）以及路径中的真实占位段（如 `__TODO__/`）；放行 Flyway 版本分隔符、Python/前端 dunder 目录与文件名、合法代码标识符中的双下划线。尖括号占位符检测与白名单 HTML 标签行为不变。
- 同步：`docs/user-guide/cli-reference.md` 明确下划线占位符口径；重建 gate bundle 并同步 kit bundle（`tools/gate/scripts/build.mjs`）。
- 证据：`tools/gate/test/lint-rules.test.mjs` 新增正负例回归（真实占位符 `____`/`__FILL_ME__`/`__todo__`/`__待填写__` 仍报 `LINT-PLACEHOLDER-ZERO`；`V1__BaselineSchema.java`、`db/migration/V1__BaselineSchema.java`、`frontend/src/api/__types__/auth.ts`、`__tests__/`、`__init__.py`、`block__element--modifier`、`Card__Internal` 不再误报）。

### focused 上下文投影遵循 §2 需读章节硬上界并进一步压缩（试点 TASK 上下文超 64KB 缺陷）

- 根因：`context-compiler.ts` 的 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX 专用投影完全忽略 `FocusedSourceInput.declaredSelectors`（仅 fallback 分支使用），且 `parseSectionSelectors` 只接受顶层整数，无法声明 `§4.2` 等小数子节；试点 TASK 即使已按 §2 收窄或只关注部分章节，投影仍输出未声明章节（如 UIUX §6/§7），并叠加 DB §3.1 全量字段字典重复、§4.2 未按任务接口项过滤的行，17 个 TASK 生成区 111–238KB，全部超 64KB 软预算。
- 修复：
  - `parseSectionSelectors` 支持小数子章节（如 `4.2`、`3.1`，仍支持 `N-M` 区间/§N/全文），`formatCtxLine`/manifest 排序按层级数值比较。
  - focused 投影以 §2 需读章节为硬上界：新增 `filterContentBySelectors` 在投影后统一裁剪未声明章节（选择 `4` 保留 `4.x` 子树；选择 `4.2` 只保留 `4.2` 及其后代；非数字类型标题继承最近数字祖先），并同步裁剪 anchors/omitted 章节，保证 manifest、覆盖校验与切片哈希一致。
  - DB 投影：§2 DDL 已覆盖任务相关表时省略重复的 §3.1 全量字段字典；§4.2 核心查询表按 API 端点映射出的 IF 接口项过滤（API 模型解析接口项编号）。
  - UIUX/DB/TD 投影遵循声明章节后体积显著下降；试点 RBAC 文档副本（通用收窄示例）17 个 TASK 生成区平均从约 150KB 降至约 64KB（10/17 ≤64KB，最大 102KB）。
- 证据：`tools/gate/test/context-compaction.test.mjs` 新增小数子章节收窄回归用例（未声明章节不泄漏、覆盖完整、verify 通过）；`tools/gate/test/docpack-trace-review.test.mjs` 同步夹具声明章节。

### Critic 审查覆盖证据持久化（试点 coverage 与报告丢失缺陷）

- 根因：`review submit` 丢弃报告里的 `coverage`/`not_covered`，唯一落盘位置 `.sdlc/review-packs/` 被 `.gitignore` 忽略且易丢失，试点评审后无法复核覆盖声明并出现悬空报告引用。
- 修复：`review submit`（单文档与批量）将报告中的 `coverage` 写入 `.sdlc/reviews/<hash16>.json` 的 `coverage` 字段并纳入 `record_hash`（批量按 `coverage[target]`/`coverage.targets[target]` 逐目标写入）；`report` 的 `integrity.coverageEvidence` 统计含覆盖证据的记录数；`contracts/review/review.json` 将 `coverage` 列为可选字段；同步 `docs/user-guide/review-reference.md`/`review-prompts-g1-g3-l1-l2.md`/`cli-reference.md`/`quickstart.md`/`architecture.md` 与 kit `docs/README.md`。
- 证据：`tools/gate/test/docpack-trace-review.test.mjs` 新增 coverage 写入记录并纳入哈希链（篡改 coverage 触发 `REVIEW-RECORD-TAMPERED`）回归用例；无 coverage 报告保持兼容。

### TASK 机器刷新豁免（kit 升级/投影修复后 refresh 与 BASELINE-IMMUTABLE 冲突）

- 根因：`slice_focus: focused` 投影规则升级后，已提交 TASK 的 §3 生成区与 §2 校验值随工具变化，按设计须 `docpack refresh`；但 `BASELINE-IMMUTABLE` 仅豁免 TASKLIST/TC，导致纯机器刷新也被判原地改写基线。
- 修复：`tools/gate/src/rules/baseline.ts` 对 TASK 比较基线原文时剥离 `SDLC:GENERATED` 生成区并归一化 task-refs 表校验值列；仅这两处变化的刷新放行，改动 §2 需读章节等任务范围仍需走 CR 替代版本。`CR-IMPACT-SYNC` 与 `change impact` 复用同一判定，不把仅机器刷新的 TASK 视为 CR 实际改写，避免新 CR 对 TASK 声明 `核对无需修改`/`不适用` 时被基线 diff 误报。
- 证据：`tools/gate/test/direction-impact.test.mjs` 新增正负例（仅生成区/校验值刷新不报 `BASELINE-IMMUTABLE` 与 `CR-IMPACT-SYNC` 基线 diff 冲突且 `change impact` complete=true；改需读章节仍报两项规则）。

### G3 双技能边界与路由修复（试点任务拆解会话缺陷）

- 根因：`sdlc-to-tasks` 的示例 Prompt 要求「通过 G3 门禁」，而 `stage-check --phase G3` 同时要求 TP/TC（属 `sdlc-to-testing`）；试点任务拆解会话因此加载 `sdlc-to-testing` 并在同一会话代写 TP/TC/TC 文档，偏离任务拆解主技能边界。
- 修复：`sdlc-to-tasks`/`sdlc-to-testing` 的 SKILL（由 `tools/codegen/lib/skills-md.mjs` 生成）及 `docs/user-guide/quickstart.md` 明确 G3 双技能边界：仅产出本技能交付物、禁止加载另一技能或代写其交付物；单技能命令块移除 `stage-check --phase G3`，G3 完整门禁需两者齐备后通过，缺另一技能交付物只报告待补项；标准 Prompt 与 G3 说明同步推荐「先 testing 后 tasks」的独立会话顺序。
- 证据：`tools/gate/test/source-health.test.mjs` 新增双技能边界/quickstart 断言；16 份 SKILL 经 codegen 重新生成且保持 `< 8192B`。

### TASK 拆分粒度收紧（同一功能前后端同任务包）

- 根因：原口径仅强调「TASK 是垂直切片/通常单服务/不塞多特性/端/服务」，试点会话据此把每个 FEAT 的后端与前端拆成两套 TASK（后端任务 + 10 个前端页面任务）并共享 AC，导致同一功能跨任务拆散、前后端联调需额外集成任务、前端任务缺少 UIUX 或上下文膨胀。
- 修复：明确 TASK 拆分粒度：**按功能端到端垂直切片；同一功能/同一 FEAT 的前端、后端、数据库迁移与测试必须放在同一 TASK（同一服务/部署单元 write_scope 同时声明前后端路径）**，禁止按技术层或前端/后端拆成多个 TASK；仅跨独立部署单元/微服务才按服务拆并用 `blocked_by`/集成验证衔接；单 TASK 超 64KB 或过大先收窄 §2 需读章节，仍超限按同一 FEAT 内聚 AC 子集拆且每片仍端到端、AC 不重叠；平台基座可单独前置；`allowed_commands`/`write_scope` 须匹配各自技术栈与写域。
- 同步：`sdlc-to-tasks` SKILL（codegen 生成，保持 `< 8192B`）、TASK 模板 §1/§5、`docs/user-guide/quickstart.md` 标准 Prompt 与拆分粒度段落、`docs/user-guide/cli-reference.md`、`docs/architecture.md`、kit `docs/README.md`/`AGENTS.md`/`requirements-design-standard.md`/`technical-design-standard.md`；focused 投影区分全栈任务与纯前端任务（全栈任务不再按 consumer 压缩 API/裁剪 ADR/TD 后端内容）。
- 证据：`tools/gate/test/context-compaction.test.mjs` 新增全栈 TASK 上下文回归用例；`source-health.test.mjs` 新增拆分粒度口径断言。

### focused 任务上下文投影缺陷修复（试点任务包大量无关内容与 UIUX 引用绕过）

- 根因 1（UIUX 页面编号解析）：`parseUiuxModel` 等使用 `\\bP-\\d+\\b`，把文案键 `C-P-01..05` 误判为页面 `P-01..P-05` 且不识别 `P01/P11A/P11B/P12`，导致所有前端任务 `docpack build` 报 `TASK-CONTEXT-INCOMPLETE` 缺页面；试点会话为过门禁删除前端 TASK §2 的全部 UIUX 引用，前端任务因此丢失 UIUX 设计上下文。
- 根因 2（DB/TD 投影泄漏）：`projectDb` 对 §4.1/§4.2/§5/§8 子节与表格未按任务表过滤，把全库索引清单、全部核心查询、全部参照关系、全局/验证点与长段落塞入每个任务包；`projectTd` 未按任务模块/表/接口过滤 §4.2、§5.2/5.3、§6.1/6.2、§7 接口项清单与 §8 性能/威胁/安全行，导致单任务生成区 100–147KB，包含大量其他模块内容。
- 修复：
  - UIUX：支持 `P01`/`P-01`/`P11A` 等页面编号并排除 `C-*` 文案键；按任务页面严格过滤表格首列/文案键前缀归属、逐页小节与嵌套标题，跳过非字段映射类无关 1.4 术语表；页面编号统一规范化比较。
  - DB：按任务相关表与索引过滤 §2/§3/§4.1/§4.2/§5/§8 全部表格行与子节；§8.3 回滚验证点表仅保留任务相关行；长段按句裁剪非相关表段落。
  - TD：按任务模块、表、接口项/端点、AC/FR/规则过滤 §4.2 模块表、§5.2 聚合表、§6.1/6.2、§7 接口项清单、§8.1 性能表与 §8.2 威胁表/安全说明；跳过无关 8.3；仅保留相关模块/表行与通用约束。
  - 门禁防绕过：前端/界面 TASK 在仓库存在 UIUX 文档时必须保留 UIUX §2 引用，否则 `TASK-CONTEXT-INCOMPLETE` 阻断（禁止删除上游引用规避页面覆盖或预算告警）。
  - `sdlc-to-tasks` SKILL 同步新增「前端 TASK 必须保留 UIUX 引用，不得删上游引用或降覆盖规避门禁/预算告警，遇工具缺陷停报」。
- 证据：`tools/gate/test/context-compaction.test.mjs` 新增 P01/C-P 文案键过滤、缺失 UIUX 引用拦截、多模块 DB/TD 无关行裁剪回归用例（11/11 通过）；试点 RBAC 文档副本实测 `docpack build` 25/25 exit 0、`docpack verify` 25/25 通过，前端任务缺失 UIUX 引用被新门禁明确阻断。

## v4.1.0（2026-12-29）

在保持模板 `v4.0`、22 类受管文档与既有模板 H2/必填表列不变的前提下，补齐执行期护栏、证据绑定、行为评测、任务上下文编译器、维护闭环与**证据可信度**；pack/kit 版本由 `4.0.0` 升至 `4.1.0`。规则总数 40 → 53（P0 43 / P1 10；`pack-v4.0.0` 标签实测 40 条，其后未发布增强批次至 46 条，本版证据可信度新增 7 条至 53 条），CLI 命令 6 → 8 组（新增 `change impact` 与 `report`，`review` 新增 `--files` 与 `--author-session`；原命令与失败码语义兼容），无 `slice_focus` 的存量 TASK 保持全量切片兼容；`slice_focus: focused` 升级为任务范围驱动的 compact 语义投影（旧 focused 任务需 `docpack refresh`）。

### 任务上下文编译器（compact focused context，根因修复）

- 根因：原 `slice_focus: focused` 只裁剪 UIUX/API/DB 的行列，PRD/MOD/FEAT/TD/ADR 仍整段复制上游；试点单任务生成区约 128–135KB（UIUX 单文档 62KB、TD 44KB、DB 29KB、API 24KB）。
- 任务范围驱动语义投影：`slice_focus: focused` 时 docpack 优先读取 TASK frontmatter `covers_ac`（AC 编号数组/逗号/区间，如 `AC-X-01-01..16`；回退同目录 task-list 关联 AC、TASK 正文（排除 §3）、所属 FEAT 全部 AC；无法确定维度保守回退全部），据 AC 推导 FR/GBR/BR/规则、任务端点/表/页面，对上游按类型只保留实现必需内容并去重去噪：PRD 仅相关 GBR 行，MOD 仅规则/NFR/权限/外部交互，FEAT 仅任务 AC/FR/规则映射，TD 仅需求追溯/文件规划/领域不变量/数据模型/接口清单/非功能安全/风险，ADR 仅选定方案与影响约束，API 仅通用信封/对象 + 相关端点，DB 仅表清单/DDL/字段/索引/参照/变更回滚，UIUX 仅页面范围/区域/字段映射/流程/校验错误映射/确认层/响应式/状态/文案/令牌/可访问性；去除变更记录/走查/容量/权限/发布/附录/注释/重复行等噪声。
- 紧凑渲染与覆盖摘要：focused 使用紧凑区块标记并通过头部来源清单输出 doc/path/version/包含与省略章节/哈希；生成区与 docpack JSON 输出 `contextCoverage`/`contextBytesBySource`（覆盖 required/included AC/FR/rules/endpoints/tables 与按来源字节分解），verify 校验切片/覆盖/上游新鲜度。
- 新规则 `TASK-CONTEXT-INCOMPLETE`（P0/error/exit 1，规则总数 45 → 46）：校验 focused 任务生成区覆盖任务范围全部 AC、关联 FR、相关规则（GBR/BR）、端点、表与 UIUX 页面，`covers_ac` 非法/在上游不存在亦报错。
- 软预算 200KB → 64KB：`sizeWarning`、`report`、CLI/文档统一为 64KB，超限提示收窄任务范围/拆分任务，不得删必需上下文；`report` 体积计数与输出同步调整。
- 模板与技能同步（不改 H2/必填表列、不新增文档类型）：TASK 模板 frontmatter 增加 `covers_ac` 示例并说明 focused §3 为任务范围语义投影（非逐字复制全文）、§4 要求核对 `covers_ac`/任务范围与缺信息按 §2 追读或 refresh；`sdlc-to-tasks` 必须填 `covers_ac`（与 task-list 一致）并清零 `TASK-CONTEXT-INCOMPLETE`/`TASK-SLICE-SET-MATCH`；`sdlc-implement` 默认只读 §3 compact 上下文、缺信息按 §2 定位追读或 refresh、不得凭记忆补写；TDD/测试设计同步 compact 上下文口径；kit `AGENTS.md` 托管块（≤6144B）与 kit README/docs README、根 README/docs/架构/CLI/quickstart/maintainers 同步。
- 兼容与迁移：无 `slice_focus` 的存量 TASK 保持原全量切片不变；`slice_focus: focused` 旧任务须补 `covers_ac` 并 `docpack refresh` 重建紧凑上下文（`TASK-CONTEXT-INCOMPLETE` 清零）；试点两 TASK 升级后重新生成并记录体积/来源分解，目标单任务总文件 ≤~60KB（较 128–135KB 显著下降），随后以独立 Critic 复核上下文完整性并重跑 G4/G5 验证质量未降级。

### 证据绑定、plan-first 与批量 Critic

- 新增 `.sdlc/plans/<TASK>.json`（`task-plan/v1`）：`schema_version`/`task`/`mode`（`feature`|`bugfix`）/`files`/`steps`/`risks`/`verification`，可选 `new_test_files`；实现前经人类确认，`sdlc-implement` 开始任务写 `.sdlc/active-task.json`、结束清理。
- DELIVERY 审查绑定 `delivery-evidence/v1`：`review pack` 自动收集代码文件/JUnit/计划哈希与 `evidence_hash`（Git 模式基于基线 commit 与工作区/未跟踪改动；非 Git 回退 `declared` 模式）；`review submit` 校验 `report.evidence_hash` 并保存 `evidence`/`evidence_hash`/`provenance`（pack/kit/template 版本、gate bundle sha256、Node 版本、时间戳）。
- `stage-check --phase G5 --task <TASK>` 新增校验与规则：`G5-EVIDENCE-STALE`（记录缺 `evidence_hash` 或证据已变化；Git 模式验收提交后按审查记录冻结的 `changed_files` 重算内容哈希保持跨提交稳定，提交后篡改已审查代码/JUnit/计划或审查后新增代码文件仍判过期）、`TASK-SCOPE-DIFF`（改动超出 `write_scope`/`doc_scope`、触碰 kit 受保护路径或非法路径）、`TASK-PLAN-MISSING`（计划缺失或结构/路径非法）、`TASK-PLAN-MISMATCH`（计划外代码文件未在 DELIVERY §3 登记偏差）；所有测试/示例夹具改为真实计划与证据。
- 批量 Critic：`review pack --files <doc1,doc2,...>` 输出 `critic-report-bundle/v1`（`bundle_hash`、`targets[]`、`evidence_hashes` 模板）与共同维度/说明；`review submit --files <...> --report <bundle-report.json>` 校验 `bundle_hash`、各 `target_hash`、finding `target` 归属与 schema，按目标写入 `.sdlc/reviews/<hash16>.json`（保持单文档格式，附 `bundle_hash`/`bundle_size`/`bundle_targets`）；存在阻断 exit 1；复检仍用单文档 `--recheck`。单文档 `review --file` 流程保持可用。
- G6 测试执行回填修复：`BASELINE-IMMUTABLE` 允许 TC 原地更新测试结果/证据与执行统计（`sdlc-test-execution` 契约），测试设计内容变更仍需 CR 替代版本；其它基线受管文档保护不变。修复 G6 无法回填 TC 结果（被基线冻结拦截）而 `TASKLIST-CONSISTENCY` 又要求 TC 结果为通过才能将 AC 标记测试通过的流程矛盾；新增基线测试与文档口径同步。

### 基线不可变与变更影响计算（标签后增强，随 v4.1.0 发布）

- 轻量 CR 流程与变更自动化（结果正确性优先）：新增规则 `BASELINE-IMMUTABLE`（P0/error，规则总数 41）：Git 仓库中按基线（默认 `origin/main`/`main`/`origin/master`/`master`，可用 `SDLC_BASE_REF` 覆盖）对比工作区/分支 diff，已提交受管基线文档原地修改（TASKLIST/矩阵活文档除外）阻断；基线文档删除/移走须原样归档到 `docs/.archive/YYYYMMDD/原相对路径` 且归档内容与基线一致。`CR-IMPACT-SYNC` 继续强制 CR 评估全部关联文档（引用变更文档的活动下游/同级依赖须逐项登记处置与依据），并新增 Git 基线实际 diff 校验：`处置=核对无需修改/不适用` 与目标文档实际修改冲突即报错；修复旧 CR 被后续替代版本追溯重算的问题（后续 CR 继承旧 `变更来源` 时旧 CR 历史行不再要求改写，旧 CR 保持历史快照）。新增命令 `change impact --file <CR> [--json]` 自动计算实际变更文档、全部被引用关联文档与 `change-impact` 缺失评估行，减少手工检索。CR 模板/技能同步简化：§2 必须评估全部关联文档但可用命令自动发现清单，§4 不再强制手工填写重复处置表，归档/替代/frontmatter/change-map/验证证据由门禁与独立 Critic 自动校验；补充存量缺 Critic 文档的只读补审流程（pass 仅留证、revise 走 CR 替代版本，禁止以补审为名原地改写基线）；相关 kit AGENTS/README/docs README、文档管理/协作规范、架构/CLI/快速上手/维护文档同步，`direction-impact` 测试新增基线/旧 CR/change impact 用例，`cli` 测试覆盖新命令与 fail-closed。

（本小节内容由标签 `pack-v4.0.0` 之后的提交 `9aa4490` 引入，v4.0.0 段不再记录；`pack-v4.0.0` 标签实测不含 `BASELINE-IMMUTABLE` 与 `change impact`。）

### OpenCode 执行期护栏与 kit seed

- kit 新增 `.opencode/plugins/sdlc-guard.js`（零第三方依赖；V2 `execute.before`/`create.before`/`evaluate` hooks + V1 `server()` 兜底）与 `.opencode/opencode.json` 权限 seed、`.sdlc/guard-policy.json` 扩展策略：阻断受保护路径、敏感文件读取、TASK §3 生成区篡改、active-task 越界写、`bugfix` 既有测试修改（仅允许计划 `new_test_files` 中尚不存在文件）与危险 shell；无 active-task 时仅执行全局护栏。
- kit 新增 seed：`docs/00-governance/plans/`（计划模板与说明）、`docs/00-governance/seed/`（intent、scan-triage、外部工单 source of truth 映射）、`CLAUDE.md`、`REVIEW.md`、`.github/workflows/sdlc-gate.yml`；仓库新增 `adapters/opencode/README.md`、`adapters/ci/gitlab-sdlc-gate.example.yml`，`adapters/README.md` 将 OpenCode 列为首选 hooks 接入；不引入审批/角色/流程状态机。

### 上下文经济与流程文案

- 16 个 `SKILL.md` 改为按 `docs/standards/AGENTS.md` 映射只读适用规范与章节（缺失或未读适用章节即停），不强制整份读取；kit `AGENTS.md` 托管块压缩（保持 ≤6144B UTF-8 与 `PROJECT:CUSTOM` 标记；托管块版本标记随 pack 版本，当前 `version="4.1.0"`）。
- TASK/DELIVERY/INCIDENT/RELEASE 模板仅补充章节内指引（不改 H2 与必填表列）：plan-first、证据/偏差登记、改进项承接 CR/FEAT/BUG/规范条款/TC/评测用例、发布回滚演练字段。
- 新增/同步口径：CR 小修复快车道（不跳过失败复现测试、diff 评审、门禁、`BASELINE-IMMUTABLE` 与 Critic）、ops 扫描/triage、需求意向模板与外部工单 source of truth、发布回滚演练、`report` 只读观测；TASK/DELIVERY/... 模板版本约束不变。

### 行为评测 harness 与只读 report

- 新增 `evals/`：`evals/run-evals.mjs`（零第三方依赖）、8 个语料任务（`evals/corpus/`）、seeded-kit 夹具与 `evals/README.md`；`--self-test` 无模型自检，`--agent-cmd` 支持外部 Agent 运行、阈值/超时/报告，报告仅显式 `--out` 写入；`scripts/verify-all.mjs --full` 新增 `evals-self-test` 步骤。
- 新增第 8 组命令 `report [--repo-root <dir>] [--json]`：只读聚合 `.sdlc/reviews/*.json` 审查数/通过率/首轮通过率/attempts 分布/finding 维度与严重度、TASK 生成区体积（>64KB 提示）、DELIVERY 证据与计划覆盖、受管文档计数（CR/TR/BUG）及可选 `.sdlc/evals/summary.json`；不写文件、不新增规则或阻断，环境错误 exit 2。
- `TASKLIST-CONSISTENCY` 新增同执行顺序任务 `write_scope`/`doc_scope` 重叠校验（write/write、doc/doc、交叉），并行调度须划分不重叠写域。

### 兼容、迁移与既有资产

- 版本为 `4.1.0`（pack/kit）/ `templateVersion: v4.0`；22 类受管文档与既有模板 H2/必填表列不变；无 `slice_focus` 的存量 TASK 保持全量切片兼容；`slice_focus: focused` 语义升级为 compact 语义投影，旧 focused 任务须补 `covers_ac` 并 `docpack refresh`（`TASK-CONTEXT-INCOMPLETE` 清零）。
- 旧 DELIVERY 审查记录若缺少 `evidence_hash`，`stage-check --phase G5 --task` 会报 `G5-EVIDENCE-STALE`：须补齐 `.sdlc/plans/<TASK>.json` 后重新 `review pack --file <DELIVERY>` → 独立 Critic → `review submit`（存量测试/示例夹具已升级）。
- kit 升级：replace 文件按策略更新，`AGENTS.md` 合并托管块并保留 `PROJECT:CUSTOM`，living/seed 已有内容保留本地、缺失的新 seed 文件自动补齐；已有 `.opencode/opencode.json` 不会被覆盖，采用新权限规则需人工合并。
- 单文档 `review pack|submit --file`、`review pack --file --recheck`、既有 `reviewBudget` 与 `attempts` 周期语义保持兼容；`review --files` 为新增批量入口。旧流程评测资产仍保持删除状态，新 `evals/` 为唯一行为评测 harness。

### 证据可信度、CI 门禁与发布治理（4.1.0）

- 证据可信度加固（规则 46 → 53，新增 7 条；相对 `pack-v4.0.0` 标签为 40 → 53）：`REVIEW-SESSION-MISSING`、`REVIEW-SESSION-NOT-ISOLATED`、`REVIEW-STANDARDS-EVIDENCE-INVALID`、`REVIEW-VERIFICATION-RUNS-MISSING`、`REVIEW-MANUAL-MISSING`、`REVIEW-RECORD-TAMPERED`（均 P0）与 `EVIDENCE-JUNIT-META`（P1）。`review submit` 在 schema 校验后执行完整性校验，失败即 exit 1 且**不写审查记录**；`review pack` 输出 `review_policy` 快照与完整性字段模板/指令。
- 项目策略 `.sdlc/review-policy.json`（kit seed，升级不覆盖）：默认 `sessionIsolation=enforce`、`requireStandardsEvidence=true`、`requireVerificationRuns=true`、`requireManualReview=false`、`junitMetadata=advisory`（Node 内置 junit reporter 输出不含 `timestamp`/`property`，故默认不阻断）；字段级 fail-safe 回退并累积 `warnings`；作者会话来自 `--author-session` 或 `SDLC_AUTHOR_SESSION`。
- 规范条款引用真实性校验：`standards_checked[].standard` 必须是仓库内真实文件、`clause` 去空白后必须可在该文件内命中，`verdict` ∈ `compliant`/`deviation`/`not-applicable`，`evidence` 非空。
- 抽样复跑与人工复核：DELIVERY 报告必须含 `verification_runs[]` 且 `exit_code === 0`；策略要求时需 `manual_review`。
- 记录哈希链：记录新增 `record_hash`（覆盖除自身外的整条记录）与 `prev_record_hash`；`stage-check` 对被手工改写的记录报 `REVIEW-RECORD-TAMPERED`（防改写，不防刻意伪造）。
- `report` 新增 integrity 统计（会话/隔离/规范条款/复跑/人工复核/哈希链覆盖），可评估存量项目证据覆盖率。
- 基线降级可见化：无 `.git`、无 HEAD、merge-base/diff 失败时不再静默跳过，`lint`/`stage-check` 在 `notChecked` 中显式标注「基线保护未执行/已降级」并提示 `SDLC_BASE_REF`。
- G0 kit 漂移：`stage-check --phase G0` 校验 `docs/00-governance/kit-manifest.json` 中 `policy=replace` 条目的 `kitSha256`，缺失/漂移发 `STAGE-CHECK-GATE`。
- CI 门禁补齐：kit `.github/workflows/sdlc-gate.yml` 与 `adapters/ci/gitlab-sdlc-gate.example.yml` 增加 G0 步骤、`SDLC_BASE_REF`（PR/MR 基线）与 DELIVERY 变更解析任务包后执行 `stage-check --phase G5 --task <TASK>`。
- 生成文案修复：16 个 `SKILL.md` 命令块改为 PowerShell 7 兼容（`pwsh` 代码块 + `node $GATE ...`）；前置条件区分「无上游/需澄清/需门禁」，消除与 grilling/install/TDD 自相矛盾的前置文案；无受管交付物的技能不再注入 `review pack/submit`。
- 发布治理：pack/kit 升至 `4.1.0`（模板仍 `v4.0`），`contracts/docs/section-specs.json`、`contracts/workflow/phases.json`、`contracts/review/review.json`、`contracts/rules.json`、`tools/gate/package.json` 与 lockfile 版本同步；CHANGELOG 由「未发布」转为正式 `v4.1.0`；恢复试点证据入仓（`docs/plans/` 原始记录 + `docs/user-guide/pilot-evidence-archive.md`），新增 `docs/user-guide/adoption-boundaries.md`、`docs/migration/v3-to-v4.md`、`docs/migration/v4.0-to-v4.1.md` 并解除对应文档禁令。
- 兼容：模板、22 类受管文档、阶段产出与既有规则语义不变；原 6 组命令与退出码语义兼容（`change impact` 与 `report` 为新增命令，当前共 8 组）；审查记录为加法字段。**存量审查记录在默认策略下会因缺会话/规范/复跑证据被 `stage-check` 拦截**，过渡办法见 `docs/migration/v4.0-to-v4.1.md`。
- 验证：`npx tsc --noEmit` exit 0；`node --test --test-concurrency=1 test/*.test.mjs` 157/157 通过（新增 `tools/gate/test/integrity.test.mjs` 9 项）；`node examples/0to1-demo/run-demo.mjs` 26 项断言通过；`node evals/run-evals.mjs --self-test` 23/23；`node scripts/verify-all.mjs --full` 12/12 通过。

### 跨机行尾漂移修复（kit 哈希规范化）

- 根因：`install-kit.ps1` 与 G0 `stage-check` 对 `kitSha256` 直接哈希原始字节，且 `Copy-KitFile` 原样复制、kit 无 `.gitattributes`；Windows `core.autocrlf=true` 检出为 CRLF、其他电脑为 LF 时，同一 kit 被误报 63 个 replace 托管文件漂移。
- 修复：`install-kit.ps1`（`Get-Sha256`/`Copy-KitFile`）与 `sdlc-gate.cjs`（G0）对文本统一按 LF 规范化字节哈希/落盘（含 NUL 的二进制保持原样）；kit 新增 `.gitattributes` seed（`* text=auto`，`contracts/**`、`docs/**`、`.sdlc/**`、`.opencode/**` 固定 `eol=lf`）；修复 `.mcp-cache/.gitignore` 工作区 CRLF 污染；`verify-kit.ps1` 增加 kit 文本 LF 校验；补充 CRLF 工作区/CRLF kit 源回归用例。
- 兼容：历史 manifest 中按 LF 计算的哈希继续有效；旧环境若曾按 CRLF 生成 manifest，执行 `install-kit.ps1 -Action upgrade` 重新生成清单即可。

## v4.0.0（2026-12-28）

结果正确性门禁最小核心版本（不兼容重构）。

### 破坏性变更

- 单一模式：取消最小团队、角色权限、签批/终审卡、交接与租约、例外与审计锚点、返工度量、试点推广与可读性试点等流程机制；不再生成相关配置、脚本或状态目录。
- CLI 仅保留 `version`、`lint`、`docpack`、`trace`、`stage-check`、`review pack|submit` 6 组命令；其余流程化命令删除后返回 exit 2 `GATE-ARGS-UNKNOWN`。
- 删除向下兼容能力与旧版迁移工具：旧参数别名、旧配置模板、旧包装脚本与迁移文档不再保留；`--version`/`-V` 仅作为 `version` 的普通别名。
- 版本升级为 `4.0.0` / `templateVersion: v4.0`；保留 22 类文档模板（原 21 类交付物不删减 + 新增 TASKLIST 活清单）与 G0–G8 阶段产出，模板与技能清除流程字段。
- 标签对齐说明：`pack-v4.0.0`（`70df73d`）实测规则 40 条、命令 6 组（`version`/`lint`/`docpack`/`trace`/`stage-check`/`review`）；本节不再记录标签之后引入的 `BASELINE-IMMUTABLE` 与 `change impact`（由提交 `9aa4490` 引入，已移至 v4.1.0「基线不可变与变更影响计算」小节）；本节其余条目与「验证结果」按 v4.1.0 发布时状态记录（如 64KB 软预算、bundle 体积），升级基线以标签实测为准。

### 修复与加固

- TASK 切片聚焦与任务清单调度优化（质量与精简平衡）：新 TASK 模板默认 frontmatter `slice_focus: focused`（存量任务无此字段保持原全量切片，避免破坏既有已提交基线），设置后 `docpack build|refresh|verify` 按任务范围（`所属特性`/`所属模块`、AC/FR、任务正文中的页面编号/接口 ID 或路径/operationId/接口项、表名与模块表清单）自动聚焦裁剪 UIUX/API/DB 中与任务无关的页面、接口、数据结构和表（保留通用规则、任务关联内容与跨模块约束，不再把整份上游大节全量复制到每个任务包）；生成区明确标注聚焦切片，输出 `generatedBytes`/`generatedKB`/`totalBytes`/`totalKB`/`sizeWarning`（生成区超过软预算时提示收窄需读章节或拆分任务；软预算当前为 64KB）；补充集成测试覆盖 UIUX/API/DB 聚焦裁剪与相关上下文保留。
- 任务清单与任务包同目录并可调度 Agent：TASKLIST 模板重构为 7 节（新增 `2. 任务执行顺序与并行调度` 含 `task-order` 表：`执行顺序|任务包|依赖任务|可并行任务|调度说明`，同执行顺序可并行、依赖取自 TASK frontmatter `blocked_by`、任务包列支持相对同目录文件链接、调度说明供开发人员调度 Agent），原进度/AC 清单/任务索引顺延为 §3/§4/§5；`TASKLIST-CONSISTENCY` 新增同目录校验（明细清单须与任务包同目录，跨目录报错；多任务目录根总览 + 各目录明细分片）、task-order 覆盖/幽灵/重复/依赖与 blocked_by 一致性/可并行集合/执行顺序连续与依赖先后/调度说明非占位校验；总览根要求 `task-order`/`task-progress`/`task-checklist`/`task-index` 四张明细表为空并将 `task-list-index` 放在 §3；同步 `contracts/docs/types.json`、`section-specs.json`、templates/SKILL、kit `AGENTS.md`/`README.md`/`docs/README.md`、文档管理/需求设计规范、架构/CLI/快速上手/维护文档与测试夹具；新增同目录正负例与 task-order 负例测试。

- 上游缺口处理与阶段 Critic 覆盖（封堵 UIUX 越权改 API / 仅审查 UIUX 的缺口）：`sdlc-to-requirements`、`sdlc-to-tech-design`、`sdlc-to-api`、`sdlc-to-database`、`sdlc-to-uiux`、`sdlc-to-tasks`、`sdlc-to-testing`、`sdlc-implement`、`sdlc-test-execution`、`sdlc-to-release`、`sdlc-to-operations`、`sdlc-change-request`、`sdlc-governance` 的生成 `SKILL.md` 新增「上游缺口处理」硬约束：必须先按 `sdlc-change-request` 发起 CR，由对应领域技能（requirements/tech-design/api/database/uiux）修订上游并过其门禁与独立 Critic 后再同步本层，禁止在下游 skill 内直接改上游或代写上游；`sdlc-change-request` 明确 CR 与被修订交付物均需独立 Critic 通过记录；`stage-check` G1–G8 按阶段核对本阶段交付物（G1 PRD/MOD/FEAT；G2 TD/ADR/API/DB/UIUX；G3 TP/TC/TASK；G4 TASK；G5 DELIVERY；G6 TR/BUG；G7 RELEASE/ITER/RUNBOOK/SECURITY；G8 REVIEW/INCIDENT/CR；TASKLIST 活文档除外）的 `.sdlc/reviews` 通过记录，缺失 `STAGE-CHECK-GATE`、过期 `REVIEW-RESULT-STALE`、阻断 `REVIEW-BLOCKING-FINDINGS` 均阻断；kit `AGENTS.md`/`README.md`、架构/维护/快速上手/CLI 文档与文档管理/协作规范同步；`SKILL.md` 体积上限由 6144B 调整为 8192B 以容纳缺口约束；`stage-e2e` 新增 G1–G8 Critic 覆盖负例与 TASKLIST 豁免断言，夹具预置各类型交付物通过记录；`contracts/review/review.json` 与技能/AGENTS 明确初始、复检、级联每轮 Critic 都必须新建只读子会话，不得复用上一轮上下文。
- 分阶段规范加载（D-J5）：`tools/codegen/lib/skills-md.mjs` 为 16 个 `SKILL.md` 统一生成「必读规范」硬约束（`docs/standards/<名>-standard.md`，先实际读取，缺失或未读即停）：implement/TDD 必读 `java-backend-coding`、`frontend-coding`、`secure-development`、`testing`，需求/设计/测试/任务/CR/发布/运维/治理各列对应规范；DELIVERY 逐章自检须含适用编码/安全规范强制条款核对及偏差/遗留；`contracts/review/review.json` 指令要求独立 Critic 实际读取适用规范、引用条款核对且未核对不得 pass；kit `AGENTS.md` 同步规范加载与自检口径；`source-health.test.mjs` 校验每个技能的必读规范声明、规范文件存在性与 review 契约要求。
- 契约单一事实源：`contracts/` 经 Codegen 生成 22 份模板（原 21 类交付物不删减 + 新增 TASKLIST 活清单）、模板索引、16 份 `SKILL.md` 与版本元数据，`--check` 零漂移；全部模板 frontmatter 增加 `version: v1.0` 并在变更记录章节提供空 `change-map` 版本归属标注表。
- 定稿变更与归档：已通过阶段门禁并提交的受管文档/任务包为定稿基线，不得原地改写；无冲突新增只建新文档/新编号（已定稿 PRD/MOD 清单视为版本基线快照，新 MOD/FEAT/TD/API/DB/UIUX/TASK 无需回写旧 PRD/MOD，以 `变更来源: CR-...`、CR 新增文档清单、追溯矩阵与 `docs/tasks/task-list.md` 纳入整体追溯）；冲突或已实现变更新建替代版本（新文件名保留编号段+原文档原样归档到 `docs/.archive/YYYYMMDD/原相对路径`+`version`/`原文档版本`/`变更来源`/`替代文档`+`change-map` 沿用/新增/修改/废止标注表），PRD/MOD/FEAT 同等适用。归档文档单独加载（不参与活动索引/矩阵/评审），`LINEAGE-ARCHIVE-TRACE` 校验；`contracts/docs/types.json` 中 MOD 文件命名放宽为允许在保留编号段后追加说明后缀（如 `todo-mod-revised.md`，文件名推导仍为 `MOD-TODO`），替代版本无需改名换目录；`docpack` 支持旧 TASK §2 原定位解析归档旧版本切片；CR `目标文档` 允许命中归档编号。
- 人类可读任务清单：新增 `TASKLIST` 模板与活文档 `docs/tasks/task-list.md`（全部有效 AC 开发/测试状态、进度总览、自下而上任务索引 TASK→AC→FR→FEAT→MOD），`TASKLIST-CONSISTENCY` 校验覆盖/状态/计数/双向索引与真实 DELIVERY/TC/TR 证据（共享 AC 多任务按已交付事实要求 `开发完成/开发中`）；G3/G5（`--task`）/G6 阶段门禁要求 TASKLIST 存在、lint 且完成任务/全部 AC 测试通过/不适用。
- 拆分粒度与多服务映射：`sdlc-to-requirements`/`sdlc-to-tech-design`/`sdlc-to-tasks`、模板 §1/§5 文案及相关规范补充 PRD 按业务域/产品线、MOD 按业务能力/限界上下文（只归一个 PRD）、FEAT 可独立验收（约 ≤15–20 条 AC、只属一个 MOD）、微服务部署单元由 TD/ADR 映射 1..N 个 MOD 且每服务数据主权、TASK 垂直切片通常单服务/部署单元/模块 write_scope 与跨服务 `blocked_by`/集成验证指引。
- 受管文档子文件夹划分策略：`contracts/docs/types.json` 的 pathMatchers 放宽以支持 `docs/requirements`/`docs/design`/`docs/testing` 按业务域/服务/模块多层子目录（根 `roots`、文件名与编号推导不变，单域小型项目兼容现有布局），TASK/DELIVERY/TC/BUG 继续支持任意子目录；`docs/tasks/task-list.md` 与 `docs/00-governance/traceability-matrix.md` 固定根入口，`project/`、`operations/` 与 `00-governance/changes|reviews` 保持项目级/类型目录平铺，归档镜像原相对路径及子目录。kit `docs/README.md` 新增策略章节与目录树示例，文档管理/需求设计/技术设计/测试规范、kit `AGENTS.md` 托管块、9 个技能与模板 README 同步落位约定；新增 pathMatchers 与多层嵌套分类测试。
- 自上而下与 CR 影响同步：新增 `CR-IMPACT-SYNC` 与 `TRACE-DIRECTION`（P0/error，规则总数 38→40）。CR 契约/模板 §2 增 `change-impact` 表（受影响文档/关系/处置/依据与验证证据；无变更文档的样例行 CR 不误报）；`CR-IMPACT-SYNC` 对 Git 仓库中的旧 CR 仅约束其生效时已存在的依赖方（CR 之后新增文档按首次提交祖先关系跳过追溯，非 Git 环境严格校验全部活动依赖方），并按活动文档结构化引用（frontmatter、关系/追溯/任务/测试/发布表、归档旧定义映射与同级 FEAT 依赖）计算变更影响，校验每个带 `变更来源` 的文档及所有受影响下游/同级依赖方均在表中且处置（已同步/新增/活文档更新/核对无需修改/不适用）与变更来源、证据、TASKLIST 类型、变更传递链自洽，阻断漏列/幽灵/占位/假已同步/新增误用。`TRACE-DIRECTION` 收紧为“只校验形成依赖的显式上游声明字段与指定关系表”：TASK §2 task-refs 仅允许 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX（禁止 TP/TC/TR/BUG/DELIVERY/RELEASE/ITER 等下游/执行/记录文档，测试口径引用 FEAT FR/AC）；其他类型仅校验所属总纲/所属模块/对应需求/所属技术方案/关联技术方案/关联接口项/任务包等显式字段与 TD trace-map、FEAT dependency、TC test-cases 关联验收标准、BUG bug-list 关联需求或用例、RELEASE release-scope 等指定关系表，普通目录/对照/证据表格引用不误判（含试点 125 误报回归用例）；`docpack build/refresh/verify` 同步拒绝并报 `TRACE-DIRECTION`；测试执行不得刷新 TASK 迁就 TC 变更。同步 `sdlc-change-request`/`sdlc-to-tasks`/`sdlc-test-execution`/`sdlc-implement`/`sdlc-governance`、规范 §4.3/§5.2、kit AGENTS/README/docs README、quickstart/cli-reference/架构/维护文档；新增 `direction-impact.test.mjs` 正负例。
- 大规模项目分片与目录扩展：TASKLIST 支持根 `清单模式: 总览` + §2 `task-list-index` 索引 + 域/服务 `task-list.md`/`task-list-<scope>.md` 明细分片（`清单模式: 明细`，同一 FEAT 全部 AC 同分片、所有活动 FEAT/AC/TASK 恰好覆盖一次；无总览根多清单报错；G5 `--task`/G6 聚合全部分片，G3 只要求存在），单根清单向后兼容。追溯矩阵 17 项检查与事件表固定根 `traceability-matrix.md`，大项目主表可拆至 `docs/00-governance/traceability/**` 分片并由 `doc-model` 加载为 `matrixShards`（不进入 22 类文档 lint/rowDefs），根 `traceability-index` 索引校验遗漏/幽灵/重复/特性数/状态/日期，`trace` 聚合根+分片校验 FEAT 恰好一次覆盖、TR/RELEASE 状态指向对应矩阵/分片行号，17 项检查只在根校验。`project/` ITER/RELEASE 支持年份/版本子目录，`operations/` INCIDENT/SECURITY、CR/REVIEW 支持年份/迭代/发布分组，BUG 支持 `<period>-bugs.md` 周期拆分，RUNBOOK 保持根单例 `ops-runbook.md`，`error-codes.yaml` 单文件不拆分；kit `docs/README.md` 新增「大规模项目分片与归档策略」总表与索引表模板片段，规范、AGENTS、quickstart、架构/维护文档、模板 §1 与 `sdlc-to-tasks`/`sdlc-implement`/`sdlc-test-execution`/`sdlc-governance` 同步；新增 `sharding.test.mjs` 正负例测试。
- 门禁按领域拆分并显著瘦身：共 24 个 TS 源文件、6,948 行；登记且引擎发射规则 38 条，覆盖模板/占位/可读性、编号一致性、AC 可测、需求分层、API/OpenAPI、DB 逻辑删除、安全扫描、TASK 切片、追溯/JUnit、定稿归档链、任务清单一致性、阶段检查与审查结果。
- 轻量自动独立 Critic：`review pack` 输出目标哈希与 6 维审查材料，`review submit` 校验 `critic-report/v1`、目标哈希与阻断 findings，并记录 `critic-result/v1` 供 G5 阶段检查。
- 安装器与 kit 加固：`install.ps1` / `install-kit.ps1` 统一 UTF-8 输出与 `-Json`，安装记录含版本、文件哈希与 `sourceCommit`，kit 支持 init/check/upgrade、冲突备份与 living/seed/managed 自定义保留；kit 契约镜像、dist bundle 与 kit bundle 校验一致，移除参考文档目录与旧流程资产。
- 测试与验证改为行为导向：5 个测试文件覆盖 CLI 参数、lint 规则正反例、docpack/trace/review、G0–G8 端到端单人/多 Agent 流程与源码健康；`verify-all` 聚合成静态一致性、类型检查、行为测试与 0→1 示例。

### 验证结果

- `node tools/codegen/generate.mjs --check`：41 个生成产物（22 份模板 + README + 16 份 SKILL + 版本元数据）零漂移；`node tools/codegen/check-consistency.mjs`：0 违规。
- `node tools/gate/scripts/build.mjs`：自包含 bundle 生成（`sdlc-gate.cjs` 1,040,389 字节）；`verify-dist-src`、`verify-supply-chain`（10/10）与 `verify-kit.ps1` 通过。
- `cd tools/gate && npx tsc --noEmit` exit 0；`node --test --test-concurrency=1 test/*.test.mjs`：87/87 通过（约 155s，`stage-e2e` 新增 G1–G8 Critic 覆盖负例与 TASKLIST 活文档豁免断言，夹具预置各类型交付物通过记录）。
- `node scripts/verify-all.mjs --full`：11/11 步通过，含 typecheck、87 项测试与 0→1 demo 22 项断言全通过。
- `pwsh -NoProfile -File scripts/test-pack.ps1`：12/12 通过；`node examples/0to1-demo/run-demo.mjs`：22 项断言通过（约 5s）。
- `node scripts/check-docs.mjs`：活动文档 11 份、链接 41 个与仓库路径引用 155 个，阻断 0。

### 剩余风险

- v4.0 为不兼容重构：旧版项目需重装技能包并按 v4 模板重建/归档文档，不提供自动迁移或向下兼容。
- 文档与实现的语义正确性仍依赖自动独立 Critic 与人工判断；机器门禁只验证可机检的结构、一致性、可追溯性与证据格式。
- JUnit XML 等本地证据验证结构、测试通过与 AC/TC 映射，不构成运行环境或执行过程的密码学证明；自动 Critic 需宿主提供只读新上下文子会话（不支持时由人类在独立会话执行）。
