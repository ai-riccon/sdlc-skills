# Changelog

本文件记录 `sdlc-skills` 技能包的版本变更；README 仅保留项目介绍与使用说明。


## 阅读约定

- 版本按发布时间倒序排列；只想了解当前版本，直接读 `## v3.0.0`。
- 每节固定使用四类小节名：**破坏性变更**、**修复与加固**、**验证结果**、**剩余风险**；缺省表示该版本无此类内容。
- 历史记录按当时事实与时点口径保留，不做回溯改写；口径以该版本发布时的契约与文档为准。
- 升级前必读：[docs/migration/v2.1-to-v3.0.md](docs/migration/v2.1-to-v3.0.md)；升级命令与影响范围见 [README.md](README.md) 与迁移文档。

## 版本索引

| 版本 | 日期 | 备注 |
| --- | --- | --- |
| v3.0.0 | 2026-12-25 | 当前版本；破坏性，模板与规则电池口径不变 |
| v2.1.6 | 2026-12-25 | v3.0.0 改造基线（`14e8b87`，tag `pack-v2.1.6`） |
| v2.1.5 | 2026-12-25 | 历史版本 |
| v2.1.4 | 2026-12-25 | 历史版本 |
| v2.1.3 | 2026-12-25 | 历史版本 |
| v2.1.2 | 2026-12-24 | 历史版本 |
| v2.1.1 | 2026-12-24 | 历史版本 |
| v2.1.0 | 2026-12-24 | 历史版本 |
| v2.0.0 | 2026-12-24 | 历史版本 |
| v1.3.1 及更早 | — | 见下方各节 |

> 用页面内搜索（Ctrl+F）输入版本号可直接定位到对应小节。

## v3.0.0（2026-12-25）

基于 v2.1.6 的七维度质量评审（目标定位 / 流程覆盖完整性 / 可执行性 / 易用性 / 可维护性 / 一致性 / 落地风险，识别 K1–K12）逐项整改的**破坏性版本**。
  模板契约 `templateVersion` 仍为 `v2.1`（既有文档 `template_version` 不失效）；
  机器规则电池仍为 38 条（30 P0 + 8 P1）、6 个语义 Rubric、21 个文档类型不变；新增 31 条 `processRules` 登记并把 14 条 `e2eRules` 一并纳入规则登记门禁。

### 破坏性变更（升级前必读，详见 [docs/migration/v2.1-to-v3.0.md](docs/migration/v2.1-to-v3.0.md)）

- **CLI 移除旧兼容参数**：`review-submit` 不再接受 `--target`（旧等价 `--file`）与 `--rubric-file`（旧等价 `--report`）；
  未知参数继续 fail-closed（exit 2，`GATE-ARGS-UNKNOWN`）。
  `review-prepare` 仍只有 `--file` 必填（`--skill`/`--role`/`--actor`/`--run`/`--round` 可选，
  推荐按 AGENTS 托管块给全参数以绑定 Run Lease）；`review-submit` 的 `--request` 为可选（报告 `schema_version: critic-result/v2.1` 亦可触发编排路径）。
- **ITER 编号收紧、RELEASE 编号独立**：`contracts/conventions/id-patterns.json` 的 `ITER` 由 `(ITER-[A-Za-z0-9-]+|v\d+\.\d+(\.\d+)?)` 收紧为 `ITER-[A-Za-z0-9-]+`，
  并新增 `RELEASE: v\d+\.\d+(\.\d+)?`；`contracts/docs/types.json` 的 RELEASE `codePatternKey` 由 `ITER` 改为 `RELEASE`。
  **历史使用 `vX.Y(.Z)` 形式编号的 ITER 文档会因编号不匹配被门禁拦截**，需改号为 `ITER-…` 或走例外流程。
- **模板填写指引会被填充句门禁拦截**：`contracts/readability/standard.json` 新增 `genericFillerPatterns`（含模板渲染出的「本节填写「X」的确定事实；
  必填：…」句式），`DOC-FILLER-ZERO` 现在能真正命中未填写的模板文档。**从 kit 模板复制且未替换指引句的文档会被 lint 拦截**；
  `tools/codegen/lib/templates.mjs` 新增 `opts.fillGuidance`（默认 false 保留指引，true 渲染为已填写示例正文），测试夹具默认开启。
- **签发人注册表口径统一为 `.sdlc/actors.yaml`**：生成器、kit 静态文档、规则卡与安装器输出统一以 `actors.yaml`（`kind: human` + `approve --signature`）为唯一签发人注册表；
  `.sdlc/owners.yaml` 明确标注为兼容回退，不再是推荐口径。
- **项目专属合规红线不再硬编码在仓库**：`contracts/security/p0-overrides.json` 去掉「三级等保 / 预付卡 / 支付牌照」等项目专属表述，
  改为通用红线并指向 `.sdlc/constitution.yaml`；
  kit `governance-seeds/constitution.yaml.template` 新增「行业合规与牌照 / 资金安全 / 数据安全与凭据保护」三条项目专属 P0 红线种子，由各项目自行填写。
- **kit `.ps1` 薄包装降级为兼容入口**：`doc-lint.ps1`、`docpack.ps1`、`check-req-layering.ps1`、`check-traceability.ps1`、`doc-inventory.ps1`、`build-dependency-index.ps1`、`sync-standards.ps1` 均为转发到 `sdlc-gate.cjs` 的 v2.0 兼容包装，
  文档改为以 `sdlc-gate.cjs` 为唯一入口。

### 修复与加固（对应评审 K1–K12）

- **K1 基线同步**：本次改造在 `git pull --ff-only origin main` 后的 v2.1.6（`14e8b87`，tag `pack-v2.1.6`）上开展，不再基于落后的 v2.1.0 快照。
- **K2 评审入口与签发人文案**：AGENTS 托管块（`tools/codegen/generate.mjs`）与 kit `AGENTS.md` 的评审链改为 v3.0 实际签名（补 `--skill`/`--run`、`--request` 标为可选），
  签发人改为 `actors.yaml`，并新增 v3.0 修订记录行。
- **K3 规则登记完整性**：新增 `scripts/check-rule-registry.mjs`（扫描 `tools/gate/src/**/*.ts` 规则发射上下文，
  校验 ID 已在 `contracts/rules.json` 登记；`scripts/*.mjs` 自检码仅 informational）；
  `contracts/rules.json` 新增 31 条 `processRules`（`severity: error` / `exitCode: 1` / `verification: engine`）；
  `tools/gate/src/contracts.ts` 的 `RULE_MAP` 扩为 `rules`/`e2eRules`/`processRules` 三层并新增 `RULE_COUNTS`（不改变现有退出码）。
  当前基线：登记 84 个 ID（含 `ruleAliases`）/ 引擎发射 78 个 / 未登记 0（此为 K3 初始提交 `3966608` 时点口径；后续 `pushOn` 扫描补充后引擎发射为 83，见下文整改补充）。
- **K4 填充句指纹与模板脱节**：`tools/gate/src/rules/readability.ts` 抽出 `detectFillerHits()`，
  同时服务 `scoreReadability()` 与 `runReadabilityRules()`（破坏性影响见上）。
- **K5 RELEASE/ITER 编号正则缺陷**：见上文破坏性变更。
- **K6 独立评审自辩泄漏**：`tools/gate/src/review-orchestrator.ts` 在写 `snapshot-rN.md` 与生成 Critic prompt 前执行 `stripHtmlCommentsKeepCode(stripSelfDefenseSections(snapshotRaw))`（`review.ts` 导出 `stripHtmlCommentsKeepCode`），
  自辩/自评章节、`<!-- critic-exclude -->` 块与「自检说明 / 作者自评 / 自辩说明」引用行不再进入送审快照与 prompt；`target_hash` 仍绑定原始送审内容，源文档不被删改。
- **K7 真实效果证据仍为 0/7（未修复，如实保留）**：v3.0.0 不伪造证据，`node scripts/check-promotion-evidence.mjs --require` 仍会阻塞推广宣称；
  真实试点/实测基线/真人可读性/第三方 adapter 实机验收/CI 外部锚点/组织就绪/语义质量人工抽样需由组织侧采集。
- **K8 prompt_only 成本与 ITER 需 ≥2 活跃 R10**：v3.0.0 未改变该边界（仍由 `check-pilot-readiness.mjs` 报 `PILOT-READINESS-SIGNER-DEADLOCK`）。
  
- **K9 声明性字段未机器强制**：仍为 `enforced:false`（`obligations` 提示面不变），不宣称已强制。
- **K10 升级即阻断与 Windows-only CI**：`.github/workflows/ci.yml` 新增「Contract enforcement, rule registry and kit contract mirror」步骤；
  把 WP-14 rehearsal / simulated evals / pilot converge / runner equivalence 提到评测之前，
  新增「Drop committed eval reports」步骤删除入库报告、评测后校验报告存在且 `pack_version`/`packVersion` 等于 `contracts/meta.json`，
  再执行独立 report gate；新增 `verify-linux`（ubuntu-latest）跨平台 job。`.gitlab-ci.yml` 同步新增两个静态步骤、调整顺序、删除旧报告与新鲜度校验。
  **Linux job 已在真实 Linux（Debian x64 + PowerShell 7.4.6）完成验证**：静态一致性 6 项、供应链 10/10、`verify-kit.ps1`、typecheck、build 与全量测试 120/120 通过，
  且 Linux 构建产物与 Windows 逐字节一致（bundle sha256 前缀 `244e2bda9048`）；该 job 的 `npm ci` 在沙箱中以等价锁定版本安装验证，GitHub runner 首次运行仍需观察。
- **K11 合规红线硬编码**：见上文破坏性变更。
- **K12 评测自证与变异抽样范围**：CI 报告新鲜度门禁消除「评测读到入库旧报告」的自证风险；变异抽样范围与上限未变（e2e/process 规则纳入变异留待 v3.1）。
- **性能**：`tools/gate/src/doc-model.ts` 的 `exists()` 由 `readFile() !== null` 改为 `stat` 判存在（保留 `filesOverride` 空串删除语义，
  未引入读缓存）。
- **可维护性**：删除 `tools/gate/src/engine.ts` 中 `LINT_ONLY_RULES` / `mergedRows` 死代码；
  新增 `scripts/sync-kit-contracts.mjs`（`--check` / `--json`，
  只写 kit 侧、不自动删除孤儿文件）并接入 `scripts/verify-all.mjs`（新增 `rule-registry`、`kit-contracts-sync --check` 两步），
  消除 kit 契约镜像只能手工同步的历史问题；`scripts/verify-supply-chain.mjs` 去除过期注释与变量名，版本断言改为 `3.0.0`。
- **版本与评测同步**：`scripts/rehearse-v3-migration.mjs` 从 `contracts/meta.json` 读版本写沙箱 lock、报告增加 `packVersion`、步骤改名 `2b-v3-write-refused` 并注明 writer 延后 v3.1；
  `evals/golden/role-workflow-readability-v2.json` 的 `packVersion` 改 3.0.0；
  `tools/codegen/check-consistency.mjs` 与 `evals/run-v21-eval.mjs` 的 `allowedRuleIds` 纳入 `processRules`。

### 本轮补充修复（阻断级历史遗留与跨平台）

- **依赖安装阻断（历史遗留，
  阻断级）**：`tools/gate/package-lock.json` 中 3 个条目指向 registry 上**不存在**的版本——`ms@2.1.5`、`mdast-util-gfm-autolink-literal@2.1.5`、`micromark-extension-gfm-table@2.1.5`（其 `integrity` 实为 2.1.3 / 2.1.2 的哈希，
  `debug@4.4.3` 的 `ms` 依赖范围被写成 `^2.1.5`，而 registry 真实元数据为 `^2.1.3`），
  导致 `npm ci` 在任何干净环境与 CI 必然 `E404` 失败（v2.1.6 起即存在）。已按 registry 真实元数据修正为 `ms@2.1.3` 与两个 `2.1.2`，
  并把 `debug.dependencies.ms` 修正为 `^2.1.3`；
  随后对 lockfile 全部 105 个条目逐条比对 registry（版本存在性 + `integrity` + 依赖范围）**零差异**，`npm ci` 恢复成功（81 包，exit 0），重建后 bundle 哈希不变。
- **CI 依赖源加固**：`.github/workflows/ci.yml` 两个 job 在 `npm ci` 前执行 `npm config set replace-registry-host always`，
  使 GitHub runner 固定从 `registry.npmjs.org` 拉取（lockfile 的 `resolved` 仍指向国内镜像，便于国内团队），已本地实测该组合 `npm ci` 成功。
- **`verify-kit.ps1` 跨平台**：`scripts/verify-kit.ps1` 中硬编码的 Windows 反斜杠路径字面量改为正斜杠 + `[System.IO.Path]::DirectorySeparatorChar`（原实现会在 Linux 上多项 Fail，
  直接导致新增的 `verify-linux` job 变红）；已在真实 Linux 验证通过，Windows 侧回归通过。
- **依赖安全审计**：`npm audit` 仅 1 项 moderate（`esbuild <= 0.24.2`，GHSA-67mh-4wv8-2f99，仅影响 `esbuild --serve` 开发服务器；
  本仓库不使用该模式，产物为预构建 bundle 且 esbuild 不随包分发）——**本版不升级 bundler 大版本**，作为剩余风险登记，升级评估留待 v3.1。

### 明确延后到 v3.1（v3.0.0 未实现，不得当作已交付）

- 删除非 strict 回退：`strictActorsEnabled()` 仍允许 `config.yaml` 的 `strict: false` + 非空 `strict_reason` 且无 `.sdlc/actors.yaml` 时进入 legacy；
  `loadActors()` 仍回退读 `.sdlc/owners.yaml`。
- legacy 评审链统一/删除：`approveDocument()` 仍同时依赖 v2.1 编排评审状态与 legacy REVIEW 报告绑定（`frontmatter.review.report` / `<!-- sdlc-review-result -->` / 哈希 / REVIEW 文档 lint），
  直接删 legacy `review-submit` 路径会破坏 approve 证据模型。
- `migrate --to v3 --write` writer：v3.0.0 仍 `executable=false`、`--write` fail-closed（WP-14 rehearsal、v21 eval 的 `MIGRATE-V3-PLAN`、`scripts/test-pack.ps1` 的 `V21-PACK-02` 依赖此行为）。
  
- `converge` 缺口阶段门禁。
- 角色最小技能包默认安装。

### 版本与测试

- pack/kit `3.0.0`（`templateVersion` 仍 `v2.1`；`minNodeMajor` 20；bundle 路径 `docs/00-governance/scripts/sdlc-gate.cjs`）。
- 新增 `tools/gate/test/v3-hardening.test.mjs`（6 项：规则登记、kit 契约镜像、CLI 别名 fail-closed、`DOC-FILLER-ZERO` 正反例、独立评审快照/prompt 剥离 + sha256 绑定 + 源文档不被删内容、RELEASE/ITER 正则）。
  
- 变更清单、实跑验证结果与剩余风险见 [docs/reports/sdlc-skills-v3.0.0-release-report.md](docs/reports/sdlc-skills-v3.0.0-release-report.md)。
  

### 评审整改补充（2026-12-25，工作区整改未提交）

> 说明：以下第一至六轮整改段为当时历史记录，部分口径/数字已被后续轮次修正（第一至三轮为当时实测/历史口径，第四至六轮为当时数字）；最终口径/实测以第七轮（终审收尾）条目及当前发布报告 §2.1 为准，历史条目保留原貌。

- **评审链与状态机统一（DELIVERY/TC/BUG/CR）**：DELIVERY 必须走 `review-self → review-prepare → review-submit → review-card` 编排链形成人类终审卡（不走 `approve`）；
  TC 经编排 `review-submit` accept 后锁定 `reviewed`（不要求 `review-card`、永不 `effective`）；
  BUG/CR 不走 `approve`（编排 review 可用非必须）；仅 `review-pack`/`approve` 对非签发类型被工具拒绝。
  `review-self`/`approve` 同步 `.sdlc/reviews/<key>/state.json`（`self_reviewed`/`approved` 与 `approval` 元数据，
  `approve` 后 `review-status` 返回 `completed`）；
  `contracts/conventions/status-machines.json#runLease` 对齐实际 `active|completed|revoked` 与字段。
- **严格模式命令、签发与派发参数**：生成器（`skills-md.mjs`、`generate.mjs`）与 kit 文档/示例统一补齐 `--role/--actor/--output/--run/--date`；
  `review-submit` 明确 `--role` 须命中技能 `review_roles`、`--actor`（或报告 `human_attestation.attested_by`）须为 `actors.yaml` 登记、含公钥且非占位的 `kind: human` 并登记该角色，
  人工派发 `reviewer_kind=external_agent` 须附 `human_attestation.attested_by/attested_at`；
  `review-prepare` 停下时生成 `.sdlc/reviews/<code>/prompt-rN.md`（实际 prompt 由 `review-orchestrator.ts#buildPrompt` 生成；
  `templates/review-prompt.md` 为契约参考模板）；`roles.allowed_skills` 仅声明性交叉校验，
  运行时授权以 `skills.*.allowed_start_roles`/`output_types`/`docTypes.*.authorRoles` 为准。
- **校验值与 MCP 信任根**：任务包引用校验值统一为所选切片 `slice_sha256` 升序排序、`\n` 拼接后整体 SHA-256 前 12 位 hex（非全文哈希；
  签名/审批/评审证据仍用完整 64 位）；外部平台 MCP 缓存统一到 `.sdlc/cache/mcp/<sha256(loc)前16位>.md` 与同名 `.meta.json`，
  信任根 `.sdlc/mcp-trust.json`，metadata 校验后按缓存正文切片计算同一口径；删除“裸修订时间作校验值”口径与旧路径。
- **受保护路径与例外机制**：`contracts/roles/permissions.json#protectedPaths` 与 `exec.ts` 纳入 `.sdlc/mcp-trust.json`、`.sdlc/cache/mcp/**`、`.sdlc/roles.yaml`、`.sdlc/exceptions/**`；
  strict 例外要求登记 `kind: human` R10、非占位公钥并强制 `--signature` 验签，记录落盘 `file_sha256`/`signature`，
  校验逐条验签并自动生成通过 `lint` 的补偿评审 TASK（`TASK-EX-<NN>-<NN>`，`docs/tasks/ex/`）；
  `--compensating-review` 明确为 ISO 日期时间（示例改 ISO，TASK 编号作为负例被拒）。
- **GPG 验签绑定登记公钥**：`verifyWithGpg` 在临时 `GNUPGHOME` 导入并仅用登记 `publicKey` 验签，其他 keyring 私钥签名失败；本机无 gpg，
  测试按条件跳过（第一轮时点 129 项中 1 skip；第二轮全量 138 项中 1 skip）。
- **`lint --junit` 真实校验与 `rework-baseline` 强校验**：lint 族对 `--junit` 缺失/目录/空/不可解析/无 testcase/失败/跳过报 `TRACE-COVERAGE-JUNIT`，
  并支持 `--require-provenance/--require-ci/--commit`（仅为 XML 自报字段校验，非密码学证明，真实性由 CI/MR 人工核验）；
  `rework-baseline` 强校验 `--source` 精确为 `measured`、`r∈(0,1]`、`h` 正整数、`w` 非负整数且 `w≤h`、`--commit` 7–40 位 hex，
  非法参数 exit 2 且不写/不覆盖目标文件。
- **Constitution Check 真实化与披露边界**：新增统一 `validateConstitution`，
  G0/preflight/G2–G4 校验 `.sdlc/constitution.yaml` 存在、可解析为对象、`project` 非空非占位、`principles` 非空且至少 1 条非占位实质内容、未保留模板填写指引句；
  P0 红线/优先级/ADR 覆盖是否被文档遵守属人工评审与独立 Critic 义务，机器不做语义自动判定；`p0-overrides.json` 与 kit/用户文档同步披露。
- **规则登记补 `pushOn` 扫描**：`scripts/check-rule-registry.mjs` 纳入 `pushOn` 后引擎发射 78 → 83，登记 84、未登记 0，不再出现“5 条已登记未发射”。
- **残留一致性与脚本修复**：README/迁移文档/SKILL/适配器指南统一 `prompt-rN.md`、角色授权字段、`--actor`/`human_attestation` 与 `audit_anchor` 强制点（G0 `stage-check`/`exec preflight`/`checkLeaseForExec`，
  `approveDocument` 不直接调用策略）；kit 示例任务卡加注旧头部格式历史说明；
  `run-simulated-evals.mjs` 适配“仅 `measured` 可冻结”（验证 simulated 被拒并写显式 simulated 夹具，
  `claimedRework100xSupported=false`）；`run-runner-equivalence.mjs` 改用 TAP 输出解析测试计数；
  `rehearse-v3-migration.mjs` 修复非 UTF-8 控制台输出解码；`rule-battery.mjs` 增补 lint `--junit` 负例以覆盖并击杀新增条件分支。
- **第一轮实测（历史时点）**：`node tools/codegen/generate.mjs --check` 59 产物零漂移；`check-consistency` 0 violation；
  `check-contract-enforcement` 34/19/15/未交代 0；`check-rule-registry` 登记 84 / 引擎发射 83 / 未登记 0；
  `sync-kit-contracts --check` 27/27；`verify-supply-chain` 10/10；`verify-kit.ps1` 19 项；`verify-dist-src` 一致；
  `node --test --test-concurrency=1 test/*.test.mjs` 129 项：128 pass / 0 fail / 1 skip（gpg 不可用）；
  `test-pack.ps1` 22/22；变异 149/149 = 100%（P0 117/117、38/38 规则、invalid 0）；Golden 14/14；v21 17/17；
  demo PASS（5 项）、full-flow 78 断言、full-flow-sim 78 断言、v3 迁移演练 7/7、模拟评测 PASS、pilot-converge PASS、runner-equivalence PASS（4/0）；
  `verify-all.mjs --full` 14/14。第一轮整改**未提交、未推送、未打 tag**；`main` 仍为 v2.1.6，待人工 commit/PR/CI 后合并并打 `pack-v3.0.0`。
  完整报告见 [docs/reports/sdlc-skills-v3.0.0-release-report.md](docs/reports/sdlc-skills-v3.0.0-release-report.md)。

### 第二轮独立复评整改补充（2026-12-25，工作区整改未提交）

- **exec scope 全量变更集**：`rules/exec.ts` 解析 git rename/copy 的源+目标双侧路径，合并工作区/未跟踪文件；`--base` 额外基线 diff，
  `--files` 不再遮蔽其他越界/受保护改动（fail-closed），保留工具产物/审计/治理种子豁免；补 rename `git mv` 受保护路径、`--base` 未跟踪受保护/越界、`--files` 隐藏改动回归测试。
- **例外安全模型统一（`EX-YYYY-NNN` / `SDLC-EXCEPTION-v2`）**：新增 `tools/gate/src/exception-core.ts`；
  记录 `.sdlc/exceptions/<id>.json`，
  签名载荷 `SDLC-EXCEPTION-v2` + 排序键规范化 JSON 绑定全部控制字段（id/target/`file_sha256`/补偿任务(_code)/`emergency_type`/期限/登记人/角色/`created_at`/`allow_effective`/`status`）；
  `exception-payload` 支持 `--id/--task-code/--created-at/--type/--allow-effective`，
  `exception create` 必须显式传与签名一致的 `--id/--task-code/--created-at`；strict 与 legacy 均要求登记 human R10 + 非占位公钥 + 有效签名；
  目标内容变化、篡改字段/status、补偿任务路径不符或缺失/绑定不符即失效；
  `isExceptionValid` 兼容 legacy `docs/00-governance/exceptions.md`（仅新格式 ID）；
  自动生成 `docs/tasks/ex/ex-task-<NN>-<NN>-compensating-review.md` 在目标 draft/reviewed/effective 均通过 `lint --path` 与 `docpack verify --path`（仅精确匹配且校验通过的补偿 TASK 豁免 target 的 effective 要求）。
  
- **G5 DELIVERY 防伪造**：新增 `tools/gate/src/review-chain.ts#validateOrchestratedState`；
  G5 校验 `state`/`result`/`request`/`prompt` 哈希与 `state.status=awaiting_human_review`、`accepted.outcome=accept`、`computed_outcome=accept` 及 `review-card.md` 位于 `.sdlc/reviews/<key>/` 且 `card_sha256`/`card_target_hash` 与当前目标哈希一致；
  同步要求 R6 实现 Run Lease 已 `context complete` 且 `.sdlc/evidence/*.xml` JUnit provenance 达标。
- **评审状态机 / review-status / CLI**：`review-self` 仅 0 error 写 `self_reviewed`，
  失败写 `self_review_failed`（`review-status` → `revise_then_review_self`）；
  `review-status` 非签发类型 `next_action`：DELIVERY `generate_review_card` → 终审卡后 `human_mr_review_and_merge`，
  TC `completed`，BUG `mr_review_and_merge`，CR `cr_closure`；`approve` 仍拒绝全部非签发类型；
  `review.json#states` + `self_review_failed`；CLI help 修正 `awaiting_human_review`。
- **TC 与 lint --junit**：`docpack.ts` 上游解析支持 codeMap/§2 定位/相对路径/文件名（TC 无 code 可解析），
  TC 上游仅接受 `reviewed`（兼容 `locked`），draft/in_review 报 `TASK-UPSTREAM-NOT-EFFECTIVE`；
  `stage-check G3` 的 TC 只接受 `reviewed`/`locked`；CLI 值参数缺值统一 exit 2（`GATE-ARGS-UNKNOWN`）；
  `lint --junit` 单独传 `--commit` 也触发 provenance 校验（`requireCi` 默认 true，缺 ci/错 commit 报 `TRACE-*`）。
- **validateConstitution 误杀修复**：合法原则含 `（例：…）`/`<IE11>` 不再误杀；
  仅拒整值占位 token（`<项目名>`/`___`/`TODO`/`TBD`/`FIXME` 等）和模板指令（`按本项目实际要求填写`/`替换为`/`请填写`/`待填写`/`replace-with`）。
- **文档/生成器/模板同步**：例外示例/CLI/kit README/docs README/ssot-rules §3.7、G5 `context complete` + `.sdlc/evidence/*.xml`（quickstart、R6/R7/R10、设计指南、kit README/docs README、AGENTS 托管块、`sdlc-implement` SKILL）、`sdlc-to-tasks` 新建 TASK context build 改 `--feature`/省略（重生成 16 SKILL 与 AGENTS 托管块）、`templates/review-prompt.md` 重写为与 `criticResultSchema`/`buildPrompt` 一致的契约参考、`ssot-rules.md` §3.6 补 `.sdlc/mcp-trust.json` schema/canonical/示例、`install-kit.ps1` 流程宣告更新、kit `docs/README.md` 修正不存在的技能名、两份 references CR 未结清完整枚举、CONTRIBUTING 测试文件数 10→11、全仓清理旧残留。
  
- **新增测试/变异修复**：新增 `tools/gate/test/round2-remediation.test.mjs`（9 个顶层测试）；
  首轮变异复跑发现 `docpack.ts:755-758` 3 个 P0 分支存活（146/149，P0 114/117），
  仅在 `tools/gate/test/helpers/rule-battery.mjs` 补 `TASK-UPSTREAM-NOT-EFFECTIVE` 正反例（reviewed TC 上游通过、draft TC 上游阻断、合法例外补偿 TASK 引用 draft 目标通过），
  复跑恢复 149/149（100%）、P0 117/117、38/38 KILL-ALL、invalid 0。
- **行尾**：5 个遗留 CRLF 文档（kit 示例任务卡与 sdlc-to-api/database/tech-design/uiux `domain-guide.md`）统一为 LF，
  `git diff --check` 零 warning。
- **第二轮实测（当时工作区数字，后续轮次已更新）**：`generate --check` 59 产物零漂移；`check-consistency` 0 violation；
  `check-contract-enforcement` 34/19/15/未交代 0；`check-rule-registry` 登记 84 / 引擎发射 83 / 未登记 0；
  `sync-kit-contracts --check` 27/27；`verify-supply-chain` 10/10；`verify-kit.ps1` 19 项；
  `verify-dist-src` 一致（stamp `375f15726ac1`、`sdlc-gate.cjs:16510dca14c2`、`sdlc-context.cjs:f3f7489e4fcf`）；
  **全量测试 138 项：137 pass / 0 fail / 1 skip（gpg 不可用）**；`test-pack.ps1` **22/22**；
  变异 **149/149 = 100%**（P0 117/117、38/38 规则、invalid 0）；Golden **14/14**；v21 **17/17**；
  demo PASS（5 项）、full-flow 78 断言、full-flow-sim 78 断言、v3 迁移演练 7/7、模拟评测 PASS、pilot-converge PASS（first_gaps=2/second_ok=true）、runner-equivalence PASS（4/0）；
  `verify-all.mjs --full` **14/14**；
  `tools/gate/src.sha256`=`375f15726ac11bd5241768fd4896bf4bd26c79422de8b6a2730c3a420d3b8f4b`；
  bundle `sdlc-gate.cjs`=`16510dca14c237a5a046e069e598290e52dea95274ed68cb03a17e240da96e18`（1,854,979 bytes）、`sdlc-context.cjs`=`f3f7489e4fcf9008a2f2b13c5749d140a2ca585ac4aa87d91277f6e4a333dd69`。
  工作区 **未 git add、未 commit、未 push、未打 tag**；
  含 104 个已跟踪文件修改（+7672 / −4381）+ 3 个未跟踪新增源码/测试文件（`tools/gate/src/exception-core.ts`、`review-chain.ts`、`test/round2-remediation.test.mjs`）。
  完整报告见 [docs/reports/sdlc-skills-v3.0.0-release-report.md](docs/reports/sdlc-skills-v3.0.0-release-report.md)。

### 第三轮复评整改补充（2026-12-25，工作区整改未提交）

- **F1 strict 禁用 legacy 例外并保护文件**：`contracts/roles/permissions.json#protectedPaths` 与 kit 镜像加入 `docs/00-governance/exceptions.md`；
  `isExceptionValid` 在 strict 模式仅认 `.sdlc/exceptions/<id>.json`，
  legacy md 仅显式 `strict:false`+`strict_reason` 兼容且严格校验（状态仅 `有效`/`active`、真实合法日历到期日、批准人/登记人非空非占位非角色码、`allow_effective` 严格为 `true`/`TRUE`/`是`）；
  `exec scope` 拦截改写受保护 md。
- **F2 人类签名终审卡（防伪 G5/TC）**：新增 `review-card-payload`（输出 `SDLC-REVIEW-CARD-v1` 载荷，
  绑定 `file/target_hash/card_sha256/request_id/round/prompt_sha256/result_sha256/signer/signer_name/role/date`）与 `review-card-sign`（非作者 active `kind:human` 非占位公钥验签，
  写 `state.human_signature`/`schema_version=review-card-signature/v1`，不改 `card_sha256`；失败零写盘；
  Agent 环境 strict/legacy 均拒；TC/BUG 签后才写 `status=reviewed`，DELIVERY/CR 不改 status）；
  `validateOrchestratedState` 新增 `requireHumanCardSignature` + `docAuthor`；
  `submitInternal` 对所有类型 accept 后停 `independent_review_passed`；G5 DELIVERY 要求有效链 + 人类签名卡验签；
  strict 模式 G3（TC）/lint（TC/BUG）/docpack（引用 TC）校验签名卡链（手改 reviewed/复制 state/替换卡或 result/重放旧签名均拒），
  显式 legacy 仅历史状态兼容不做机器验签；
  `review-status` 新增 `generate_review_card`/`sign_review_card`/`human_sign_or_reject`/`human_mr_review_and_merge`/`completed`/`mr_review_and_merge`/`cr_closure` 与 `human_signature_valid`。
  
- **F3 legacy 例外 create 也拒 Agent 环境**：`createException` 的 `detectProjectAgentSigningEnvironment()`（读取 `.sdlc/config.yaml#agent_env_vars`）移出 strict 分支，
  strict/legacy 写盘前均返回 `EXCEPTION-AGENT-FORBIDDEN` 且零写盘。
- **F4 exec --base 状态码解析**：读取 git diff 的 `name-status -z` 与 rename 检测状态码：A 新路径与 R/C 目标路径按新文件、R/C 源路径与 M/D 保持已跟踪；
  新增已提交合法工具产物不误报，已跟踪修改/删除/rename 源仍拦截；`--files` 仍合并工作区。
- **F5 Constitution 不误杀实质句**：`isConstitutionPlaceholderValue` 只拒整值占位 token/短语与模板指令 `按本项目实际要求填写`；
  实质句出现 `TODO`/`FIXME`/`替换为`/`请填写`/`TBD` 不误杀（4 个正例通过），非法 project/principles 仍拒。
- **F6 TC 编号引用校验**：`docpack.resolveUpstreamDoc` 对 `TC-<域>-NN-NNN` 编号型引用经路径回退解析时，须目标 TC raw 严格词边界包含该编号，
  否则 `TASK-UPSTREAM-NOT-EFFECTIVE`（`TC-AUTH-01-001` 不匹配 `TC-AUTH-01-0010`）。
- **F7 补偿任务内容哈希绑定**：例外记录 `schema_version=exception/v2.1`、新增 `compensating_task_sha256`（确定性构建并经 `docpack refresh` 后取任务字节 SHA-256，
  `exception-payload` 与 `create` 共用同一构建结果并写入签名载荷）；篡改补偿任务正文/状态/变更记录或 refresh 改写任务字节均使旧例外失效；
  契约 `status-machines#exception.requiredFields` 与 kit 镜像同步。
- **F8 JUnit XML 引号感知**：`checkWellFormedXml`/`parseJUnitXml` 允许属性值内合法 `>`/`<`（如 `name="x > 0"`），仍拒未闭合/错配/非法根/坏属性。
- **新增测试与当时验证（E2 第三轮当时实测）**：新增未跟踪测试 `tools/gate/test/round3-remediation.test.mjs`（8 个顶层测试），
  `round2-remediation.test.mjs` 实际 9 个顶层测试；测试文件 12 个，全量 **146 tests / 145 pass / 0 fail / 1 skip（GPG 无环境）**；
  静态/构建全绿（`generate --check` 59 零漂移、`check-consistency` 0 violation、`contract-enforcement` 34/19/15/0、`rule-registry` 84/83、`sync-kit-contracts --check` 27/27、`verify-dist-src` 一致、`verify-supply-chain` 10/10、`verify-kit` 通过、`test-pack` 22/22、`tsc --noEmit` exit 0）；
  变异 **149/149（100%）**、P0 117/117、38/38 KILL-ALL、invalid 0；
  Golden 14/14、v21 17/17、rehearsal 7/7、simulated/pilot/runner PASS、demo PASS（5 项）、full-flow 与 full-flow-sim 各 **82 断言**、`verify-all --full` 14/14；
  构建哈希：`tools/gate/src.sha256` 内容 `f9b3120aa957e7b6aba3e5d7f957652e0abd810e7c6d2d9c5b4c279f58628706`、`sdlc-gate.cjs` 与 kit 副本 `efa03f68ae984c7a438460cbcdeecb170f4cad7819cf525493c15534f9d6170b`（1,886,906 bytes）、`sdlc-context.cjs` 与 kit 副本 `f3f7489e4fcf9008a2f2b13c5749d140a2ca585ac4aa87d91277f6e4a333dd69`、`sdlc-lib.cjs` `90ae367bb3bcee989d7bb31f26f28500f33c90f6dbcc8ac58a699621bf6869e1`（1,825,620 bytes）；
  工作区 **未 git add/commit/push/tag**，
  105 个已跟踪文件修改 + 4 个未跟踪新增文件（`tools/gate/src/exception-core.ts`、`tools/gate/src/review-chain.ts`、`tools/gate/test/round2-remediation.test.mjs`、`tools/gate/test/round3-remediation.test.mjs`）；
  文档/生成器同步覆盖 quickstart/cli-reference/角色手册/设计指南/kit README/docs README/AGENTS 托管块/`ssot-rules` §3.3/§3.7/`review-prompt.md`/迁移文档/`install-kit.ps1`/16 个 SKILL.md。
  完整剩余风险见 [docs/reports/sdlc-skills-v3.0.0-release-report.md](docs/reports/sdlc-skills-v3.0.0-release-report.md)。

### 第四轮复评整改补充（2026-12-25，工作区整改未提交）

- **F4-R1 路径匹配大小写不敏感**：`tools/gate/src/rules/exec.ts` 的 `globToRegex` 统一 `iu`，
  受保护/工具产物/门禁内部账本路径、`matchAnyGlob`/写域重叠/样例、`upstreamPaths`、`converge` 本地匹配与 `doc_scope` 检查均大小写折叠；
  Windows/macOS 大小写变体不再绕过 `EXEC-SCOPE-GATE`（含 `.sdlc/Actors.yaml` 写入、`--files .sdlc/ACTORS.yaml`、`write_scope` 声明），
  合法小写路径与合法 glob 不误伤。
- **F4-R2 docpack TC 编号伪造/小写绕过**：`docpack.ts#resolveUpstreamDoc` 的 TC 编号识别大小写无关，
  且 TC 编号型引用在所有 code 查找分支必须目标为 `TC` 类型并真实包含该编号（词边界）；非 TC 文档伪造 `code: TC-...` 不返回，小写编号指向不含该编号的 TC 拒绝，
  `TC-...-0010` 边界不匹配；`computeTaskDocpack` TC code 命中过滤同步加固。
- **F4-R3 `exec --base` 选项注入与非法 ref**：新增 `resolveCommitRef`（trim/拒绝 `-` 开头/空白控制字符 + `git rev-parse --verify --end-of-options <base>^{commit}` 解析真实 commit）；
  失败 push `EXEC-SCOPE-GATE` fail-closed，`git diff --name-status -z --find-renames` 仅接收解析后的 hash；
  `gov-tools.ts#runCheckDiff --base` 复用同一 commit 解析；构造 `--diff-filter=A`/`--`/`--output=x.txt` 等注入值失败且零写文件副作用。
- **F4-R4 非 git 直接 fail-closed**：删除 `notGitRepo && hasExplicitScope` 豁免；
  `git status` 失败（非 git/丢失 `.git`）无条件 push `EXEC-SCOPE-GATE`，即使传 `--files`/`--base` 也拒绝；无 `.git` 项目即使磁盘存在受保护/越界改动也 exit 1。
- **F4-R5 `exception-payload` 也拒 Agent 环境**：`exceptions.ts#prepareExceptionFields` 入口调用 `detectProjectAgentSigningEnvironment(repoRoot)`（读取 `SDLC_AGENT_RUN`、内置 Agent 变量与 `.sdlc/config.yaml#agent_env_vars`），
  strict/legacy 均返回 `EXCEPTION-AGENT-FORBIDDEN`、exit 1、零写盘。
- **F4-R6 `SDLC-EXCEPTION-v2` 载荷键 `file`→`target`**：`exception-core.ts#buildExceptionPayload` canonical JSON 规范键改为 `target`（与契约/文档一致，
  无 `file` 键）；payload→create 验签闭环通过。
- **F4-R7 JUnit provenance 引号感知**：`rules/trace.ts#parseJUnitProvenance` 复用 `findTagEnd` 与通用属性解析，
  支持 testsuite/testsuites/property 单双引号属性值内合法 `>`/`<` 不截断，保留既有字段优先级与 fail-closed。
- **F4-R8 JUnit 命名空间前缀 failure/error/skipped**：`trace.ts`/`evidence.ts` 按 local-name 统一识别带前缀标签（如 `<j:failure>`/`<ns:skipped>`），
  覆盖 `lint --junit`、`parseJUnitXml` passed、`inspectJunitEvidence` shapeOk，均拒绝且不列 valid。
- **F4-R9 终审卡重生成使旧签名失效**：`review-orchestrator.ts#generateReviewCard` 递增 `state.card_generation` 并将其写入卡正文（≤120 行，
  不改 payload 字段），重生成改变 `card_sha256` 并清理旧 `human_signature`；DELIVERY/CR 同样生效；旧签名注入新卡链验签失败。
- **F4-R10 `normalizeReadability` 严格整数与矛盾拒绝**：`score` 必须为 0–4 整数，`passed=true` 但分数非法或 `<3` 必须报错，
  `score>=3 && passed===true` 才通过，小数与低分 passed=true 构造用例均拒绝。
- **F4 测试**：`tools/gate/test/round3-remediation.test.mjs` 新增 R4-F1..R4-F10 8 个顶层回归（8→16 个顶层测试），
  `round2-remediation.test.mjs` 9 个顶层测试；测试文件 12 个；全量 **154 tests / 153 pass / 0 fail / 1 skip（GPG 无环境）**。
- **E4 文档/生成器/报告同步**：`skills-md.mjs` 修复无交付物技能（sdlc-governance/sdlc-grilling/sdlc-install）死引用 §6 并把 `sdlc-change-request` 状态机引用改为 §4；
  `generate.mjs` AGENTS 托管块同步 next_action（签发型 accepted=`human_final_review_and_approve` / 非签发型=`generate_review_card`）、G5 全模式与 legacy 边界、exec 大小写/`--base`/非 git、JUnit 命名空间/引号感知、终审卡重生成失效；
  写模式重生成 59 产物（5 个更新）且 `--check` 零漂移，16 SKILL 均 <6144B（最大 6125B）；
  文档同步 quickstart/cli-reference/roles-and-review/role-bundles/adoption-boundaries/设计指南（1.7MB→约 1.9MB（1,892,208 bytes）、78→82 断言）/R6·R7·R10 手册/迁移文档/kit README/docs README v0.12/ssot-rules v0.10/review-prompt/AGENTS 静态修订/install-kit.ps1/README/adapters/CONTRIBUTING（154 tests）；
  刷新 `evals/reports/*` 与 fixtures 并更新本报告与发布报告（历史章节保留并注明第一/二轮为历史口径）。
- **第四轮实测（第四轮当时数字，最终以第七轮为准）**：`generate --check` 59 零漂移；`check-consistency` 0 violation；
  `contract-enforcement` 34/19/15/0；`rule-registry` 84/83；`sync-kit-contracts --check` 27/27；
  `verify-dist-src` 一致（stamp `5f09b651ee1c`、`sdlc-gate.cjs:debc2172f559`、`sdlc-context.cjs:f3f7489e4fcf`）；
  `verify-supply-chain` 10/10；`verify-kit.ps1` 通过；`tsc --noEmit` exit 0；
  全量测试 **154 tests / 153 pass / 0 fail / 1 skip**；`test-pack.ps1` 22/22；
  变异 **149/149 = 100%**（P0 117/117、38/38 规则、invalid 0）；Golden 14/14；v21 17/17；rehearsal 7/7；
  simulated/pilot/runner PASS；demo PASS（5 项）；full-flow 与 full-flow-sim 各 **82 断言**；
  `verify-all.mjs --full` 14/14；
  `tools/gate/src.sha256`=`5f09b651ee1c1242945f979fa5117f0653f2a3c8fce85f8ed21e8a61a7e41d65`；
  `sdlc-gate.cjs` 与 kit 副本=`debc2172f559e15bf29899eb562a25a08787abc5878efd6b182081244c235170`（1,892,208 bytes）；
  `sdlc-context.cjs` 与 kit 副本=`f3f7489e4fcf9008a2f2b13c5749d140a2ca585ac4aa87d91277f6e4a333dd69`（169 bytes）；
  `sdlc-lib.cjs`=`8351d1c90dd0ceae6ce8272ca1b853ac9a1359ad13d8193358ca568b47a26a50`（1,830,922 bytes）；
  工作区 **未 git add/commit/push/tag**，`git diff --shortstat`：108 个已跟踪文件修改（+10760 / −5777），
  另有 4 个未跟踪新增文件（`tools/gate/src/exception-core.ts`、`tools/gate/src/review-chain.ts`、`tools/gate/test/round2-remediation.test.mjs`、`tools/gate/test/round3-remediation.test.mjs`）。
  完整剩余风险（含 legacy 仅 G3/lint/docpack 不做机器验签、G5 全模式、R15 本地信任边界与整仓回滚不在本地门禁防护、GPG skip、Linux/CI 未复跑、JUnit 自报 provenance、Constitution 人工合规、15 声明性字段、0/7 真实推广证据、v3.1 延后）见 [docs/reports/sdlc-skills-v3.0.0-release-report.md](docs/reports/sdlc-skills-v3.0.0-release-report.md)。
  

### 第五轮收尾整改补充（2026-12-25，工作区整改未提交；第五轮当时记录，最终以第七轮为准）

- **F5-R1 exec/converge 路径 `.trim()` 绕过**：`rules/exec.ts#addChanged` 与 `recordDiscoveredPath` 对 Git `-z` 真实路径不 trim、不去引号，
  保留首尾空白/控制字符；`rules/workflow.ts#convergeCheck` 改用 `git status --porcelain=v1 -z --untracked-files=all` 并保留真实路径；
  首尾空白路径仍计入变更集并受写域/受保护检查拦截，合法路径不误伤。
- **F5-R2 docpack TC 引用上游判定与切片分叉**：`docpack.ts#computeTaskDocpack` 与 `resolveUpstreamDoc` 共用 `resolveTcDocForRef`；
  TC 编号引用只接受真实 `type=TC` 且 raw 词边界包含该编号的文档，显式定位指向非 TC/不匹配文件或伪造编号 fail-closed，不从任意文件取切片嵌入伪造内容；无定位时回退真实 TC 查找；
  测试覆盖真实 reviewed+签名链 TC 与 non-TC spoof marker。
- **F5-R3/R4 JUnit 任意 QName 坏标签与证据结构 fail-open**：`trace.ts`/`evidence.ts` 按 local-name（`lastIndexOf(':')` 之后）识别 failure/error/skipped，
  支持任意数量/前导冒号 QName（如 `<a:b:failure>`/`<:skipped>`）；
  新增 `validateJunitEvidenceXml`（良构 XML + 根 testsuite/testsuites + 实际解析 ≥1 testcase + 无坏标签/全部 passed），
  `inspectJunitEvidence` 与 `lint --junit` 共用该口径；注释/属性伪 testcase、未闭合标签、空 suite 不列 valid。
- **F5-R5 `normalizeReadability` 类型绕过**：`score` 先判 `typeof === 'number'` 再校验整数 0–4，
  `true`/`[4]`/`"4"`/`null` 不得经 `Number()` 强转绕过；保留低分/非法分数 `passed=true` 与高分 `passed!=true` 矛盾报错。
- **F5-R6 CLI help 文案**：`converge` help 改为 `--file <TASK> [--files a,b]`；
  `exception-payload` help 补 `--type <emergency_type>` 与 `--json`；重建 bundle 与 `src.sha256`。
- **F5-R7 `check-diff --base` 防御一致性**：`gov-tools.ts#runCheckDiff` 只要传 `--base` 即使同时传 `--files` 也先经 `resolveCommitRef` 校验，
  非法/选项型 base fail-closed exit 2 `GATE-ENV-UNRECOGNIZED`。
- **F5 测试**：`tools/gate/test/round3-remediation.test.mjs` 新增 R5-F1/R5-F2/R5-F3-F4/R5-F5 4 个顶层测试（16→20）；
  `round2-remediation.test.mjs` 9 个顶层测试；测试文件 12 个；全量 **158 tests / 157 pass / 0 fail / 1 skip（GPG 无环境）**。
- **E5 文档/生成器/报告同步**：`skills-md.mjs` 的 CR 自检命令改 `exec branch --branch <当前分支名>`；
  `generate.mjs` AGENTS 托管块同步路径真实空白/大小写、docpack TC 同源解析、JUnit 任意 QName 与良构+实际 testcase、check-diff/exec/终审卡等口径；
  写模式重生成 59 产物（2 个更新：`sdlc-change-request/SKILL.md`、kit `AGENTS.md`）且 `--check` 零漂移，16 SKILL <6144B（最大 6125B）；
  `cli-reference` 修正 `--all` 范围并补 `pre-release`/`review-pack`/`sync-standards`/`check-diff`/`matrix`/`exec command` 行与 F5 行为，
  同步 `docs/README.md`/`README.md` 的常用命令表述；
  kit `ownership-matrix.md` v0.9 补 TC/BUG 非签发例外、kit `docs/README.md` v0.13、`ssot-rules.md` v0.11、kit README、`review-prompt.md`（JSON number 整数）、设计指南（1,895,915 bytes 等）、quickstart、R6/R7/R10、适配器/迁移文档；
  刷新 `evals/reports/*` 与 fixtures 并更新本报告与发布报告（CHANGELOG 第一至四轮已加历史时点注记）。
- **第五轮实测（第五轮当时数字，最终以第七轮为准）**：`generate --check` 59 零漂移；`check-consistency` 0 violation；
  `contract-enforcement` 34/19/15/0；`rule-registry` 84/83；`sync-kit-contracts --check` 27/27；
  `verify-dist-src` 一致（stamp `30ef316de1ae`、`sdlc-gate.cjs:99da81f64bc6`、`sdlc-context.cjs:f3f7489e4fcf`）；
  `verify-supply-chain` 10/10；`verify-kit.ps1` 通过；`tsc --noEmit` exit 0；
  全量测试 **158 tests / 157 pass / 0 fail / 1 skip**；`test-pack.ps1` 22/22；
  变异 **149/149 = 100%**（P0 117/117、38/38 规则、invalid 0）；Golden 14/14；v21 17/17；rehearsal 7/7；
  simulated/pilot/runner PASS；demo PASS（5 项）；full-flow 与 full-flow-sim 各 **82 断言**；
  `verify-all.mjs --full` 14/14；
  `tools/gate/src.sha256`=`30ef316de1ae221f2d4ae926d259d691849360e08fcdeda465f31edca7d08bef`；
  `sdlc-gate.cjs` 与 kit 副本=`99da81f64bc6d53270c7830f83cf9ccccecfb3113a3b4727c8f8ba1cbfbe8524`（1,895,915 bytes）；
  `sdlc-context.cjs` 与 kit 副本=`f3f7489e4fcf9008a2f2b13c5749d140a2ca585ac4aa87d91277f6e4a333dd69`（169 bytes）；
  `sdlc-lib.cjs`=`bfcd8a9c994ba428ff331ffaed167455c11ad4866306755383605771260289a7`（1,834,593 bytes）；
  工作区 **未 git add/commit/push/tag**，`git diff --shortstat`：108 个已跟踪文件修改（+11009 / −5815），
  另有 4 个未跟踪新增文件（`tools/gate/src/exception-core.ts`、`tools/gate/src/review-chain.ts`、`tools/gate/test/round2-remediation.test.mjs`、`tools/gate/test/round3-remediation.test.mjs`）。
  完整剩余风险（含 legacy 仅 G3/lint/docpack 不做机器验签、G5 全模式、R15 本地信任边界与整仓回滚不在本地门禁防护、GPG skip、Linux/CI 未复跑、JUnit 自报 provenance、Constitution 人工合规、15 声明性字段、0/7 真实推广证据、v3.1 延后）见 [docs/reports/sdlc-skills-v3.0.0-release-report.md](docs/reports/sdlc-skills-v3.0.0-release-report.md)。
  

### 第六轮终审收尾整改补充（2026-12-25，工作区整改未提交；第六轮当时记录，最终以第七轮为准）

- **F6-R1 docpack 路径型/代码型引用统一权威解析（高）**：`docpack.ts` 新增 `resolveUpstreamTarget`/`resolveGovernedPathDoc` 等统一解析，
  `computeTaskDocpack` 与 `resolveUpstreamDoc` 共享同一权威结果（切片只来自 `ctx.docs` 内受治理文档，不从任意含 `---` 文件取切片）；
  `引用的文档`（路径型/code型）、`定位`、link 若同时给出须全部指向同一受治理文档，
  否则 fail-closed（E1 非 ctx.docs spoof、E2 draft TC 配 effective MOD、code+loc 错配等均拒绝）；TC 编号空/`—` 定位时不把纯编号当定位，
  统一按真实 TC 编号回退（显式定位不匹配仍拒）；`runTaskSliceRule`/verify/lint/build 同口径。
- **F6-R2 JUnit 统一清洗注释/CDATA/PI/DOCTYPE（中）**：`rules/trace.ts` 导出 `sanitizeJunitXml`（去注释、CDATA、处理指令 PI/XML 声明、DOCTYPE），
  供 `junitBadTags`、`parseJUnitXml`、`parseJUnitProvenance`、`validateJunitLintEvidence`、`validateJunitEvidenceXml`/`inspectJunitEvidence` 共用；
  PI 中伪 `<testcase>` 不计实际 testcase（lint 报 `TRACE-COVERAGE-JUNIT`、inspect 不列 valid），
  合法 CDATA/注释/PI 文本中的 `<failure>` 不误报；真实任意/前导冒号 QName 坏标签仍拒，provenance 仍为 XML 自报字段校验。
- **F6-R3 CLI 路径列表不 trim（低/中）**：`cli.ts#makeHelper` 新增 `rawListVals`（仅按逗号拆分过滤空串，不 trim 项），
  用于 `--files`（exec/converge/stage-check/check-diff）与 `--path`/`--paths`；
  CLI 级 `converge --files " src/allowed/evil.ts"` 与尾随空格路径保留真实空白并报越界（exit 1），`exec scope --files` 同口径，
  正常 `--files src/allowed/ok.ts` 通过。
- **F6-R4 `check-diff` `-z` 解析非 ASCII/空白 docs 路径（低）**：`gov-tools.ts#getGitChangedFiles` 改用 `git diff --name-only -z` / `git ls-files --others --exclude-standard -z` 按 NUL 拆分（含 `--base` 的 `${baseSha}...HEAD` 与 base diff），
  不 trim/不按行/不去引号；非 ASCII/空白路径受治理 docs（如 `docs/notes/中文笔记.md`）不再被静默跳过（incrementalScopeCount 计入并运行门禁）。
- **F6 测试**：`tools/gate/test/round3-remediation.test.mjs` 新增 R6-F1..R6-F4 4 个顶层回归（20→24 个顶层测试），
  `round2-remediation.test.mjs` 9 个顶层测试；测试文件 12 个；全量 **162 tests / 161 pass / 0 fail / 1 skip（GPG 无环境）**。
- **E6 文档/生成器/报告同步**：`generate.mjs` AGENTS 托管块同步 F6 行为（docpack 统一权威解析、JUnit 清洗、CLI `--files`/`--path`/`--paths` 不 trim、`check-diff -z`、上游状态例外）并重生成 59 产物（净更新 2 个：kit `AGENTS.md`、kit `docs/standards/release-management-standard.md`）；
  `--check` 零漂移；16 SKILL <6144B（最大 6125B）；`README.md`/`docs/README.md` 修正命令参考表述（常用/关键参数见 cli-reference，
  其余用 `sdlc-gate --help` 查看，以当前实现为准）；
  kit `README.md`/`docs/README.md` v0.14/`ssot-rules.md` v0.12/`review-prompt.md`/`release-management-standard.md`/`AGENTS.md` 静态修订行与 `quickstart`/`cli-reference`/设计指南/R6·R7·R10/适配器/迁移文档同步上游状态例外、统一权威解析、JUnit 清洗、原始路径与 `check-diff -z`；
  更新 `CONTRIBUTING.md`（162 tests）与本报告/发布报告；刷新 `evals/reports/*` 与 fixtures（保留历史条目与历史注记）。
- **第六轮实测（第六轮当时数字，最终以第七轮为准）**：`generate --check` 59 零漂移；`check-consistency` 0 violation；
  `contract-enforcement` 34/19/15/0；`rule-registry` 84/83；`sync-kit-contracts --check` 27/27；
  `verify-dist-src` 一致（stamp `85e5673235e3`、`sdlc-gate.cjs:fd20f9b40e73`、`sdlc-context.cjs:f3f7489e4fcf`）；
  `verify-supply-chain` 10/10；`verify-kit.ps1` 通过；`tsc --noEmit` exit 0；
  全量测试 **162 tests / 161 pass / 0 fail / 1 skip**；`test-pack.ps1` 22/22；
  变异 **149/149 = 100%**（P0 117/117、38/38 规则、invalid 0）；Golden 14/14；v21 17/17；rehearsal 7/7；
  simulated/pilot/runner PASS；demo PASS（5 项）；full-flow 与 full-flow-sim 各 **82 断言**；
  `verify-all.mjs --full` 14/14；
  `tools/gate/src.sha256`=`85e5673235e3ed1e3deb9b9acba09923c22d49c90ddbb395ceb44ff223258762`；
  `sdlc-gate.cjs` 与 kit 副本=`fd20f9b40e732095dd96a2ff4dd9a697fc920dc2a6201136381be5bf70f8c12e`（1,895,414 bytes）；
  `sdlc-context.cjs` 与 kit 副本=`f3f7489e4fcf9008a2f2b13c5749d140a2ca585ac4aa87d91277f6e4a333dd69`（169 bytes）；
  `sdlc-lib.cjs`=`9ce73f331efede1876f518eee53cd392e77b2e402b07bb2ce2a493e9c9230e69`（1,833,789 bytes）；
  工作区 **未 git add/commit/push/tag**，
  `git diff --shortstat`：109 files changed, 12713 insertions(+), 7435 deletions(-)，
  另有 4 个未跟踪新增文件（`tools/gate/src/exception-core.ts`、`tools/gate/src/review-chain.ts`、`tools/gate/test/round2-remediation.test.mjs`、`tools/gate/test/round3-remediation.test.mjs`）。
  完整剩余风险（含 legacy 仅 G3/lint/docpack 不做机器验签、G5 全模式、R15 本地信任边界与整仓回滚不在本地门禁防护、GPG skip、Linux/CI 未复跑、JUnit 自报 provenance、Constitution 人工合规、15 声明性字段、0/7 真实推广证据、v3.1 延后）见 [docs/reports/sdlc-skills-v3.0.0-release-report.md](docs/reports/sdlc-skills-v3.0.0-release-report.md)。
  

### 第七轮终审收尾整改补充（2026-12-25，工作区整改未提交）

- **F7-R1 JUnit 原始 XML 词法/良构扫描（中）**：`rules/trace.ts` 以 `scanXmlDocument` 原始 XML 词法/结构扫描替代 F6 的全局 regex 清洗 `sanitizeJunitXml`，
  `parseJUnitXml`/`junitBadTags`/`parseJUnitProvenance`/`validateJunitLintEvidence`/`validateJunitEvidenceXml`/`inspectJunitEvidence` 共用同一 token 口径（`api.ts` 导出校验函数）；
  注释/CDATA/PI/DOCTYPE 仅在合法位置跳过，
  标签名/属性内出现注释/CDATA/PI/DOCTYPE（splitTagPi/splitTagComment/splitTagCdata/commentInsideSuiteName/splitCloseTagPi 等）直接拒；
  DOCTYPE 仅 prolog 根前一次（重复/后置/未闭合拒），支持根名、外部标识与 `[ ... ]` 内部子集/引号括号平衡（合法 doctypeSubset 通过，
  hideFailDoctype/hideFailDoctypeTwo 拒）；标签内嵌 token 与非良构 fail-closed；
  CDATA/注释/PI 文本中的 `<failure>` 不误报、PI 伪 testcase 不计有效，真实任意/前导冒号 QName 坏标签仍拒，provenance 仍 XML 自报。
- **F7 测试**：`tools/gate/test/round3-remediation.test.mjs` 新增 `R7-F1-JUNIT-LEXICAL` 1 个顶层回归（24→25 个顶层测试），
  覆盖 split-tag/注释属性/DOCTYPE 吞标签拒绝、合法 DOCTYPE 内部子集通过、CDATA/注释/PI 文本 failure 不误报，并保留 R6-F2 全部用例；
  `round2-remediation.test.mjs` 9 个顶层测试；测试文件 12 个；全量 **163 tests / 162 pass / 0 fail / 1 skip（GPG 无环境）**。
- **E7 文档/生成器/报告同步**：`tools/codegen/generate.mjs` AGENTS 托管块更新为原始 XML 词法/良构扫描口径（不先全局删标签、标签内/属性内插入即拒、DOCTYPE 仅 prolog 一次且支持内部子集、provenance 自报边界）并重生成 59 产物（1 个更新：kit `AGENTS.md`）；
  `--check` 零漂移，16 SKILL <6144B（最大 6125B）；
  `README.md`、`adapters/README.md`、`cli-reference.md`、`quickstart.md`、设计指南（bundle 1,899,673 bytes）、R6/R7/R10、kit `README.md`、kit `docs/README.md` v0.15、`ssot-rules.md` v0.13、`review-prompt.md`、kit `AGENTS.md` 静态修订行 v3.4、两份迁移文档及 `adoption-boundaries.md` 同步 JUnit 新口径与最终 bundle 大小；
  更新 `CONTRIBUTING.md`（163 tests）与本报告/发布报告；刷新 `evals/reports/*` 与对应 fixtures（保留前六轮历史条目与历史注记）。
- **第七轮实测（当前最终数字）**：`generate --check` 59 零漂移；`check-consistency` 0 violation；
  `contract-enforcement` 34/19/15/0；`rule-registry` 84/83；`sync-kit-contracts --check` 27/27；
  `verify-dist-src` 一致（stamp `110a0a53e0a0`、`sdlc-gate.cjs:77c50e3225fd`、`sdlc-context.cjs:f3f7489e4fcf`）；
  `verify-supply-chain` 10/10；`verify-kit.ps1` 通过；`tsc --noEmit` exit 0；
  全量测试 **163 tests / 162 pass / 0 fail / 1 skip**；`test-pack.ps1` 22/22；
  变异 **149/149 = 100%**（P0 117/117、38/38 规则、invalid 0）；Golden 14/14；v21 17/17；rehearsal 7/7；
  simulated/pilot/runner PASS；demo PASS（5 项）；full-flow 与 full-flow-sim 各 **82 断言**；
  `verify-all.mjs --full` 14/14；
  `tools/gate/src.sha256`=`110a0a53e0a08406ed6cc76358734006402f653803be7e216de310a93d28679c`；
  `sdlc-gate.cjs` 与 kit 副本=`77c50e3225fd6795ef684b9f58e75be567dd90364ef692e4045b95d23df3e676`（1,899,673 bytes）；
  `sdlc-context.cjs` 与 kit 副本=`f3f7489e4fcf9008a2f2b13c5749d140a2ca585ac4aa87d91277f6e4a333dd69`（169 bytes）；
  `sdlc-lib.cjs`=`6f8e3e66df096aa903baa483935c2f685db0a27e22fa675100e2b584c31565fd`（1,838,249 bytes）；
  工作区 **未 git add/commit/push/tag**，
  `git diff --shortstat`：109 files changed, 12989 insertions(+), 7456 deletions(-)，
  另有 4 个未跟踪新增文件（`tools/gate/src/exception-core.ts`、`tools/gate/src/review-chain.ts`、`tools/gate/test/round2-remediation.test.mjs`、`tools/gate/test/round3-remediation.test.mjs`）。
  完整剩余风险（含 legacy 仅 G3/lint/docpack 不做机器验签、G5 全模式、R15 本地信任边界与整仓回滚不在本地门禁防护、GPG skip、Linux/CI 未复跑、JUnit 自报 provenance、Constitution 人工合规、15 声明性字段、0/7 真实推广证据、v3.1 延后）见 [docs/reports/sdlc-skills-v3.0.0-release-report.md](docs/reports/sdlc-skills-v3.0.0-release-report.md)。
  

## v2.1.6（2026-12-25）

针对 v2.1.5 质量评审遗留缺点与落地风险的整改补丁；**不改变核心目标与范围**，不改变 38 条机器规则计数、6 个语义 Rubric 或模板契约 v2.1。

### 整改项（对应已识别缺点/落地风险）

- **效果证据缺口（形式化风险）**：新增 `scripts/check-promotion-evidence.mjs` 推广证据门，
  校验 `evals/pilot-evidence/` 7 项真实证据（真实 0→1 试点、measured 返工基线、真人可读性试点、第三方 adapter 实机验收、CI 外部锚点、组织就绪、语义质量人工抽样）；
  `--require` 未齐备 exit 1，**当前如实为 0/7**。
  新增 `docs/user-guide/pilot-evidence-archive.md` 与 `evals/pilot-evidence/README.md`；CI 增加状态报告（非阻断）。
- **组织成本与 ITER 单 R10 死锁**：新增 `scripts/check-pilot-readiness.mjs`（strict/审计锚点/宪法/actors 真实公钥与 R1–R10 覆盖/逐文档类型非作者签发可行性；
  单 R10 报 `PILOT-READINESS-SIGNER-DEADLOCK` 并提示 ITER 需 ≥2 活跃 R10；`prompt_only` 人工派发 warning；
  支持 `--require-external-anchor` 与 `--out` 生成 `org-readiness.json`）。
- **审计锚点边界与 CI 落地**：`audit_anchor: external` 锚点路径必须在仓库外（仓库内路径在 `auditAnchorPolicy`/`verifyAuditLog` fail-closed）；
  首次建锚必须显式 `audit push --init-anchor`（锚点不存在且未 bootstrap 时仍拒绝；锚点存在仍严格校验前缀，重写后 push 被拒）；
  新增 `docs/user-guide/ci-audit-anchor.md`（GitHub Actions/GitLab CI 模板与排障）；新增回归测试。
- **声明性字段无抓手**：新增 `sdlc-gate obligations --type <TYPE>` 与 review-card“组织流程义务（声明性，非机器强制）”提示；
  `contracts/roles/permissions.json#enforcement.declarativeOnly` 标注 `surfaced_by` 并更新说明；**仍为 `enforced:false`，未改变机器强制边界**。
- **维护复杂度与 Golden 标签**：Golden 7 个概念标签（RWR-09..RWR-15）改为引擎实际规则 ID/别名，
  `check-consistency` 与 `run-v21-eval` 增加 `expectedRule` 存在性校验；
  新增 `scripts/verify-all.mjs` 一键验证（`--full`/`--release`）；CI 增加 `concurrency`/`resource_group`；
  修正 CONTRIBUTING 中旧 `owners.yaml` 签发说明为 `actors.yaml`。
- **文档同步**：quickstart 增加团队就绪自检与推广证据命令；cli-reference 增加 `obligations`、`audit push --init-anchor`、新脚本说明；
  adoption-boundaries 更新最小团队/声明性提示/7 项证据与检查清单；docs/README 索引入口。

### 版本与测试

- pack/kit `2.1.6`（templateVersion 仍 `v2.1`）；
  新增 `V21-OBLIGATIONS-SURFACE`、`V21-R11-PILOT-READINESS`、`V21-R12-PROMOTION-EVIDENCE`、`V21-R13-ANCHOR-PUSH-BOOTSTRAP`；
  重跑全量测试、变异与评测并刷新报告。
- 仍待组织完成（不由仓库伪造）：真实试点/实测基线/真人可读性/真实 LLM Critic 召回率/第三方 adapter 实机验收/CI 外部锚点部署；
  `check-promotion-evidence --require` 会阻塞未齐备的推广宣称。

## v2.1.5（2026-12-25）

第三方质量评审与整改交接报告（两份独立评审清单）交叉核对后的整改补丁；不改变 38 条机器规则计数、6 个语义 Rubric 与模板契约 v2.1。已确认问题均按“不得弱化门禁、以文档/生成器/检查脚本修复为主”整改；
  无法由仓库自证的组织证据项已列为推广前置而非伪造。

### 可执行性与文档一致性（D-01/D-02/D-03/D-04/D-05/D-06/D-07/D-08/D-09）

- **D-01/D-02/D-04 quickstart 与角色手册**：`--output` 改为受管类型（`prd`/`feat` 等）而非文件路径；移除不存在 FEAT 时才传的 `--feature`；
  §5 命令链按 G3（`sdlc-to-tasks` 租约评审 TASK，
  `prompt_only` exit 3 停下）→ G4（切分支 + `sdlc-implement` DELIVERY 租约 preflight）→ G5（DELIVERY 只走 MR+CI）重写；
  §3 补齐 `constitution.yaml` 创建、治理种子提交与 `.sdlc/` gitignore、审计锚点策略；R1/R6/R10 手册同步修正（去除已移除的 `--result`）。
- **D-03/D-05/D-06**：修正 `run-demo.ps1` 悬空引用为 `node examples/0to1-demo/run-demo.mjs`，文档描述严格对齐脚本实际 5 项演示；
  新增 `examples/0to1-demo/run-full-flow.mjs` 包装 `scripts/run-full-flow-sim.mjs` 提供单命令完整 G0–G8 沙箱全链样例（夹具签批仅演示，
  生产必须真人）；`adapters/README.md` 增加 Claude Code/Codex/Cursor/OpenCode/通用 Agent 的技能安装面接入指引与 `verified: true` 前置边界。
- **D-07 规则 ID**：活文档与 Golden 中 `ROLE-SKILL-DENIED`→`ROLE-UNAUTHORIZED-SKILL`、`ROLE-SIGNER-DENIED`→`ROLE-SIGNER-NOT-ALLOWED`；
  Golden RWR-17 改为语义正确的 `EXEC-LEASE-REQUIRED` 并新增 `reviewerNote`。
- **D-08 断链**：`docs/README.md` 的评测报告链接改为 `../evals/reports/...`；CHANGELOG 外部评审清单不再使用未入库文件名；
  `CONTRIBUTING` 的 `README §11` 指向设计指南 §9.4；历史报告加“历史快照说明”。
- **D-09 命名与评审边界**：`contracts/workflow/phases.json` 的评审节点统一改为 `G0-Review..G8-Review`（避免与角色 R1–R10 冲突），文档同步；
  `tools/codegen/lib/skills-md.mjs` 的 §6 按 `requiresApprovalSignature`/输出类型条件生成：可签发类型走独立评审→终审卡→非作者人类 approve；
  DELIVERY/TDD/CR/TC/BUG 等非签发类型走 MR/行状态与 lint/trace 闭环；`sdlc-implement` 明确评审 TASK 必须用 `sdlc-to-tasks` 租约，
  不得以 implement/DELIVERY 租约代评；`sdlc-test-execution` TR 恢复正确签发闭环、BUG 单独说明。

### 生成器与机器防线（P0-1/P0-2/P1-1/P1-2/P2-1/P2-2）

- **P0-1/P0-2**：`skills-md.mjs` 规范上下文/自检文案对 `references/` 的提及改为仅在技能确实声明 `refs` 时输出；
  无 references 的 6 个技能不再要求读取不存在的目录（SKILL.md 全部经 codegen 重新生成）。
  `tools/codegen/check-consistency.mjs` 新增仓库完整性校验：SKILL.md 引用的 `references/<file>` 必须存在、无 references 目录不得出现 `` `references/` `` 文案、角色手册与 `permissions.json` 的 `allowed_skills` 一致、活文档/Golden 不得出现失效规则 ID、Markdown 相对链接可解析、文档引用的 `examples/`/`scripts/` 文件存在、已提交评测报告 `pack_version`/`packVersion` 与 `contracts/meta.json` 一致（`REPORT-VERSION-STALE`）。
  
- **P1-1**：补齐 R2/R3/R4/R5/R8/R9 六份角色手册（现 R1–R10 共 10 份，含可启动 skill/签发/门禁命令/边界），由一致性脚本强制校验与权限契约一致。
- **P1-2/D-16**：新增 `docs/user-guide/adoption-boundaries.md` 并链接到 README/docs 索引/角色指南/设计指南 §13，
  显式列出 15 个 `enforced:false` 声明性字段（含 MR 评审/双签/行关闭门等非机器强制）与机器强制口径（`check-contract-enforcement`）。
- **P2-1/P2-2**：`evals/README.md` 增加“报告时效性与快照口径”（UTC 时间、变更后必须重跑、`--out` 用法）；报告版本一致性纳入 `check-consistency`；
  两份 2.1.0 历史报告加历史快照说明。

### 脚本、CI 与协作（D-10/D-11/D-12/P1-1）

- **D-10**：CI（GitHub Actions 与 GitLab CI）测试步改为 `test/*.test.mjs` 全量（与 `npm test`/CONTRIBUTING 对齐）；
  `evals/run-v21-eval.mjs` 支持 `--out <路径>`（未知参数 exit 2），不再静默覆盖入库基线，`pack_version` 动态读取 `contracts/meta.json`。
- **D-12**：`scripts/test-pack.ps1` 启动即强制 `[Console]::OutputEncoding`/`$OutputEncoding` 为 UTF-8，
  修复 zh-CN（GBK 控制台）下 Node UTF-8 中文输出被误解码导致 `MET-01` JSON 解析失败。
- **D-11**：`CONTRIBUTING.md` 增补 `git worktree` 并行开发纪律与“评审/试点基线使用发布 tag”要求；全量测试/提交前命令同步为 `test/*.test.mjs`。

### 组织与推广前置（D-13/D-14/D-15）

- **D-14**：明确 ITER 仅 R10 可签发且需非作者（`signerMustBeNonAuthor=true`），最小可行团队须 **≥2 名可用 R10 真人**；
  文档提供保守最小团队配置、兼岗不绕过作者/签者分离与 `prompt_only` 人工派发成本说明（未擅自放宽 ITER 契约，若组织调整须走契约变更）。
- **D-13/D-15**：`adoption-boundaries.md` 与设计指南 §13 如实列出真实试点、measured 基线、真人可读性试点、第三方 adapter 实机验收、CI 外部锚点等待完成证据（不伪造）；
  列出 Java/MySQL/前端/OpenAPI 强相关规范与栈无关能力清单、换栈需同步契约/模板/测试的步骤，并记录 v2.1.x 不提供轻量 profile 的决策（留待 v3.0 评估）。

## v2.1.4（2026-12-25）

第三轮独立复审结论（外部评审清单，未随仓库分发）R-09/R-10 整改补丁；不改变 38 条机器规则计数、6 个语义 Rubric 与模板契约 v2.1。

### 整改项（R-09 ~ R-10）

- **R-09 审计锚点强制与本地锚点降级**：
  - 严格模式新增 `auditAnchorPolicy`：`G0`（`FLOW-PHASE-GATE`）与 `exec preflight` / `checkLeaseForExec`（`EXEC-LEASE-REQUIRED`，
    含 `AUDIT-ANCHOR-POLICY`）强制要求 `.sdlc/config.yaml` 显式声明 `audit_anchor`：`external`（要求 `SDLC_AUDIT_ANCHOR_FILE` 指向仓库外不可写锚点文件且存在）或 `not_configured` + 非空 `audit_anchor_reason`（可审计的书面豁免）；
    缺失/未带理由一律 fail-closed，不再允许「未锚定」成为静默默认态。
  - `install-kit init` / `upgrade` 生成的新配置默认写入 `audit_anchor: external`；`config.yaml.template` 同步说明（external 与显式豁免写法）。
  - 本地 `.sdlc/audit/anchor.json` 不再写入、也不再参与 `verifyAuditLog` / `audit verify` 的锚点一致判定（同仓写者可伪造，避免「锚点一致」正向误导）；
    仅外部 `SDLC_AUDIT_ANCHOR_FILE` 计入。`audit push` 仅在设置该环境变量时写外部锚点，未设置时明确提示未写入。
  - 兼容性说明：既有严格项目升级到 2.1.4 后须在 `.sdlc/config.yaml` 显式选择 `audit_anchor: external`（配 `SDLC_AUDIT_ANCHOR_FILE`）或 `not_configured` + `audit_anchor_reason`（书面豁免），
    否则 G0/preflight 按 `AUDIT-ANCHOR-POLICY` 阻断；legacy（`strict: false` + `strict_reason`）不受影响。
- **R-10 已跟踪工具产物误报收敛**：`exec.ts` 对 `.sdlc/**/*.jsonl` 账本类产物统一采用 append-only 判定（追加式更新放行、非追加重写仍报 `EXEC-SCOPE-GATE`）；
  已跟踪的非账本工具产物（如 `.sdlc/reviews/**/state.json`）被改仍拦截，并在提示中明确「建议 `.sdlc/` 加入 `.gitignore`；若纳入版本控制，
  gate 合法写入后需先提交基线」，`quickstart.md` / `cli-reference.md` 同步说明。
- **测试**：新增 `V21-R09-ANCHOR-POLICY`（默认 external 拒绝、缺失/无理由豁免拒绝、带理由豁免通过、external+env 通过、external 无 env 拒绝、伪造本地锚点不产生「锚点一致」）、`V21-R10-TRACKED-ARTIFACTS`（跟踪 jsonl 追加放行/重写拦截、跟踪 reviews 改动拦截与提示）；
  更新测试夹具与全流程演练脚本为显式书面豁免配置。

## v2.1.3（2026-12-25）

第二轮独立复审结论（外部评审清单，未随仓库分发）R-01 残留与新增 R-06/R-07/R-08 整改补丁；不改变 38 条机器规则计数、6 个语义 Rubric 与模板契约 v2.1。

### 整改项（R-06 ~ R-08）

- **R-06 默认 scope 条件豁免 + 外部审计锚点**：
  - `runScopeGateRules` 默认变更集（`git status` / `--base`）不再按路径无条件跳过工具产物：`.sdlc/audit/events.jsonl` 仅当 hash-chain 校验通过且相对基线（`HEAD`/`--base`）为追加式修改时豁免；
    `.sdlc/runs/*.yaml` 仅当 `run_id` 与文件名一致且 `leaseFingerprint` 等于最新 `run_lease_issued/updated` 审计事件时豁免；
    其他已跟踪工具产物被修改一律报 `EXEC-SCOPE-GATE`（受保护工具产物未通过一致性校验）；
    未跟踪的新工具产物（reviews/handoffs/evidence/metrics/converge 等）正常豁免；`.sdlc/metrics/gate-failures.jsonl` 仍为内部账本豁免。
  - TASK 的 `write_scope` / `doc_scope` 若覆盖受保护治理/工具产物路径（按 `contracts/roles/permissions.json#protectedPaths` 推导样例匹配），
    即使默认变更集为空也直接报 `EXEC-SCOPE-GATE`。
  - `audit push` 成功写入 `.sdlc/audit/anchor.json`（`count` + `root_hash`），并在配置 `SDLC_AUDIT_ANCHOR_FILE`（仓库外不可写路径，
    如 CI 产物/远端）时同时写外部锚点；
    `verifyAuditLog`（被 `audit verify` / `exec preflight` / `stage-check G4/G5` 共用）强制校验链前缀与锚点一致，
    缺失或重写报 `AUDIT-ANCHOR-MISMATCH`（fail-closed）。本地无外部锚点时仍只能发现局部篡改/断链，整链自洽重写依赖外部锚点或 v3 非对称签名（文档已如实声明）。
- **R-07 治理种子噪声**：未跟踪且内容等于 `governance-seeds/*.yaml.template` 或 `install-kit init` 默认配置的 `.sdlc/{actors,config,constitution,runners}.yaml` 不再触发受保护越界；
  被人工填写/修改后必须先提交基线，否则仍报受保护越界（`quickstart.md` / `cli-reference.md` 已说明）。
- **R-08 租约完结事务性**：`completeRunLease` 改为先追加 `run_lease_updated` 审计事件（失败则不写租约文件），租约文件写入失败时回滚审计日志，
  避免审计失败后留下状态已改但无审计记录的租约文件。
- **测试**：新增 `V21-R06-ANCHOR-TAMPER`（外部锚点拒绝自洽重写链+伪造租约、跟踪审计日志篡改默认 scope 告警、受保护 write_scope 声明被拒）、`V21-R07-GOVERNANCE-SEEDS`、`V21-R08-COMPLETE-ROLLBACK`；
  更新 `V21-R03-SCOPE-ARTIFACTS` 断言条件豁免与伪造租约可见性。

## v2.1.2（2026-12-24）

第二轮复审（针对 v2.1.1 的 F-02/F-07 残留与回归）整改补丁；不改变 38 条机器规则计数、6 个语义 Rubric 或模板契约 v2.1。

### 整改项（R-01 ~ R-05）

- **R-01 租约审计链防伪**：`protectedPaths` 增加 `.sdlc/audit/**`、`.sdlc/metrics/**`、`.sdlc/converge/**`、`.sdlc/approval-audit.jsonl`；
  `checkLeaseForExec` 先调用 `verifyAuditLog` 校验审计 hash-chain 连续且自洽，拒绝单行伪造/截断/重排审计事件，再比对租约指纹。
- **R-02 stage-check G4/G5 租约口径统一**：G4/G5 复用 `checkLeaseForExec`（审计链 + 指纹 + policy/expiry 校验），伪造或篡改租约不得被阶段门接受；
  legacy 显式逃生口保持兼容；已完成租约不再因事后过期被误拒。
- **R-03 exec scope 默认路径工具产物过滤**：`runScopeGateRules` 默认 `git status` 与 `--base` 变更集过滤 `.sdlc/{runs,reviews,handoffs,evidence,metrics,audit,converge,exceptions,review-packs}/**`、`.sdlc/approval-audit.jsonl` 与未改动的 kit 基线文件（按 kit-manifest 哈希识别）；
  `.sdlc/metrics/gate-failures.jsonl` 不计入 scope 违规；显式 `--files` 与已跟踪文件改动仍按受保护路径严格拦截。
- **R-04 自动派发 receipt 强制绑定**：`auto_if_verified` 请求必须存在且匹配 `dispatch-receipt-rN.json`（缺失/不匹配报 `REVIEWER-ISOLATION-UNVERIFIED`），
  `reviewerPolicyCheck` 的 subagent 快路径仅在 receipt 校验通过后生效；自动派发失败/输出无效时请求降级为 `prompt_only` 并落盘，禁止以 subagent 自证回传。
- **R-05 租约状态迁移纳入审计指纹**：`leaseFingerprint` 纳入 `status`、`completed_at`、`completion_artifact`；
  `context complete` 写 `run_lease_updated` 审计事件；completed 租约改回 active 被拒绝。
- **测试与文档**：新增 `V21-R01…R05` 回归测试；
  同步更新 `review.json` 隔离说明、`adapters/README.md`、`docs/user-guide/roles-and-review-v2.1.md` 与版本号/评测报告。

## v2.1.1（2026-12-24）

治理基线补丁：逐项整改独立评审报告（F-01～F-19）确认属实的问题，保持 v2.1 文档/契约兼容，不改变 38 条机器规则计数与模板契约 v2.1。

### 安全与门禁修复（BLOCKER / MAJOR）

- **F-01 默认严格模式**：`install-kit init` 默认生成 `.sdlc/config.yaml`（`strict: true`）；
  `strictActorsEnabled()` 默认按 strict fail-closed，
  仅接受显式 `strict: false` + 非空 `strict_reason`（且无 `.sdlc/actors.yaml`）作为 legacy 逃生口；G0 记录逃生口理由；
  `install-kit upgrade` 将「默认 strict 策略变化」纳入 `isBreaking`（未加 `-ApplyMigration` 时 exit 3 零写盘）。
- **F-02 Run Lease 防伪**：`issueRunLease` 写入 `run_lease_issued` 审计 hash-chain 事件并绑定授权字段指纹；
  `exec preflight` 校验租约与签发审计记录一致，篡改 role/skill/actor/policy/expires 或伪造无签发记录的租约均报 `EXEC-LEASE-REQUIRED`。
  `.sdlc/runs|reviews|handoffs|evidence/**` 纳入 `protectedPaths` 与 `ALWAYS_FORBIDDEN`。
- **F-03 签发人注册表统一**：`approve` 在严格模式仅使用 `.sdlc/actors.yaml` 中 active、kind: human、带真实 public_key、非占位的非作者 actor；
  `owners.yaml` 降级为非严格 legacy 兼容；`migrate --write` 仅在非严格模式种子空 `owners.yaml`；lint `LINT-SIGNER-HUMAN` 同步按 strict 切换注册表。
- **F-04 Agent 环境哨兵**：`detectAgentSigningEnvironment` 实现契约 `agentEnvVar=SDLC_AGENT_RUN` 及 `config.yaml` 的 `agent_env_vars` 列表，
  并与 strict 解耦（任何模式下 Agent 环境均拒绝 `approve`）。
- **F-05 评审轮次防绕过**：`review-prepare --round` 仅允许下一轮或重放当前轮，跳轮/倒退报 `REVIEW-ROUND-LIMIT`；
  `review-submit` 维护 append-only `submissions` 历史，重复签名计数不再因同轮覆盖而清零；`.sdlc/reviews/**` 受保护。
- **F-06 可读性与 Schema**：严格模式评审结果跑 Ajv `criticResultSchema`（`rubric_scores` minItems=12 等，
  失败报 `REVIEW-SCHEMA-INVALID`）；可读性通过判定改为 `score>=3 && passed===true` 同时成立。
- **F-07 独立评审隔离与 review_roles**：严格模式 `review-submit --role` 必须命中该技能 `review_roles` 且评审派发人（`human_attestation.attested_by`/`--actor`）为 `actors.yaml` 登记的 human actor（`ROLE-UNAUTHORIZED-REVIEW`/`ROLE-ACTOR-NOT-REGISTERED`）；
  自动派发落盘 `dispatch-receipt-rN.json` 并写 `review_dispatched` 审计事件，
  存在 receipt 时强校验 reviewer/session/request/prompt 绑定；`review.json` 与 `adapters/README.md` 明确 `prompt_only` 不构成机器隔离证明。
- **F-08 交接策略哈希与出口准则**：`contracts/**` 只读副本随 kit 分发（`kit-policy.json` replace 前缀 `contracts/`），
  安装项目 `policy_sha256` 生效；`criteria_results` 逐项映射 `stage-check` 机器证据（含 `evidence_source`），
  自定义出口准则缺机器证据时 fail-closed 拒绝且绝不固定 `passed:true`。
- **F-09 JUnit 溯源门禁**：`stage-check G5/G6` 强制 `evaluateJunitProvenance(requireCi=true, expectedCommit=HEAD)`；
  `inspectJunitEvidence` 同步把 `<skipped>` 排除出有效证据。
- **F-10 converge 与受保护路径口径统一**：converge 与 `EXEC-SCOPE-GATE` 统一以 `permissions.protectedPaths` 为事实源（`contracts/**` 纳入 EXEC 禁改）；
  converge 默认 git 变更集忽略 `.sdlc/{runs,reviews,handoffs,evidence,metrics,audit,converge,exceptions,review-packs}` 工具产物与目标 TASK 自身，
  避免自循环。
- **F-11 migrate 版本归一化**：`--to v3|v3.0|3|3.0|V3` 统一归一化为 v3 并在 `--write` 时拒绝写盘（exit 1 / writtenCount 0）；
  未知 `--to` 一律 fail-closed。
- **F-12 CLI 参数白名单与文档一致**：补齐 `--doc/--unresolved/--exit/--note/--limit/--now/--hours/--retry-limit`（以及 `--rule` 规范键）；
  `review-self --result` 已从 help/docs 移除并对 legacy 调用 fail-closed（exit 2）；新增文档参数表 ↔ `CANON_*_KEYS` 一致性测试。

### 契约、文档与构建一致性（MINOR / NIT / UNVERIFIED）

- **F-13 契约字段消费登记**：`permissions.json` 新增 `enforcement.declarativeOnly`（显式 `enforced:false`），
  新增 `scripts/check-contract-enforcement.mjs` 校验每个契约字段要么有 `tools/gate/src` 实现读取点、要么显式声明性；
  当前 34 字段：运行时强制 19 / 声明性 15 / 未交代 0。
- **F-14 模板版本死字段**：移除 `contracts/docs/types.json` 中 21 处过期的 `templateVersion: "v2.0"`，模板版本以 `meta.json` 单一来源。
- **F-15 RD-10 判定对象明确**：`contracts/readability/standard.json` RD-10 明确文档级机器项校验决策摘要、`review-card.md` 由 `review-card` 生成时强制不超过 `review.json.reviewCardMaxLines=120`（超限报 `REVIEW-CARD-TOO-LONG`）。
  
- **F-16 review-prepare 退出码**：`prompt_only`（及自动派发失败停下）返回 exit 3（ACTION_REQUIRED），不再以 exit 0 伪装成功。
- **F-17 rework 一致性**：`computeReworkMetrics` 保证 `ok === (exitCode===0)`。
- **F-18 死分支清理**：移除 `authorizeSkillStart` 恒假分支。
- **F-19 离线构建证据**：`build.mjs` 同步写入受版本控制的 `tools/gate/src.sha256`；
  `scripts/verify-dist-src.mjs` 支持离线校验 src 戳与 dist↔kit bundle sha256 一致。

### 版本与测试

- pack/kit `2.1.1`（templateVersion 仍为 `v2.1`）；`tools/gate/package-lock.json` 版本戳同步修正。
- 新增 `tools/gate/test/v21.test.mjs` 回归测试 F-01～F-19（含新增负例）；同步更新既有测试对 exit 3、评审角色与默认 strict 的期望；
  测试夹具保留显式 `strict:false + strict_reason` legacy 逃生口以覆盖兼容路径。

## v2.1.0（2026-12-24）

本次为功能升级（pack `2.1.0` / kit `2.1.0` / 模板契约 `v2.1`），
  围绕“技术部门通过 sdlc-skills 驱动任意 Agent 完成软件 0→1 开发”补齐角色隔离、独立评审闭环、阶段门、可读性与返工度量。
  旧项目在没有 `.sdlc/actors.yaml` 且未设 `strict: true` 时保持 legacy 读取兼容，但新项目默认严格模式。

### 新增

- **角色与权限矩阵**：`contracts/roles/permissions.json`（R1–R10、16 技能 allowed_start_roles/output_types/review_roles、21 文档类型 authorRoles/signerRoles/requiredUpstream/riskTier/maxReviewRounds、protectedPaths、签名策略）；
  `contracts/roles/business-roles.json` 仅保留业务角色词典；删除旧 `contracts/roles/roles.json`。
- **严格启动边界与 Run Lease**：`context build --skill <技能> --role <R#> --actor <自然人id> [--output <类型>]` 在写盘前校验技能/角色/actor/输出类型，
  越权返回 `ROLE-UNAUTHORIZED-SKILL`/`ROLE-ACTOR-NOT-REGISTERED` 且零写盘；通过后写 `.sdlc/runs/run-*.yaml`（12h）。
- **独立评审闭环（WP-15）**：新增 `review-self`、`review-prepare`、`review-submit`（`critic-result/v2.1` 路由，
  旧 `review-result` 兼容）、`review-card`、`runners capability`；
  `.sdlc/reviews/<code>/self-review.json`、`request-rN.json`、`prompt-rN.md`、`snapshot-rN.md`、`result-rN.json`、`review-card.md`；
  新增规则 `REVIEW-SELF-NOT-INDEPENDENT`、`REVIEW-DISPATCH-REQUIRED`、`REVIEWER-ISOLATION-UNVERIFIED`、`REVIEW-RESULT-STALE`、`REVIEW-ROUND-LIMIT`。
  
- **Runner 能力验证与不绑定工具适配**：`tools/gate/src/runners.ts` 仅当 `.sdlc/runners.yaml` 中 adapter `verified=true` + `type=subprocess` + 五项隔离能力（subagent_dispatch/fresh_context/read_only_sandbox/separate_workspace/verifiable_session_id）全 true 才自动派发；
  默认 `prompt_only`。协议见 `adapters/README.md`。
- **阶段门、交接与收敛**：`contracts/workflow/phases.json`（G0–G8、R0–R7、humanDecision、handoffTo）；
  `sdlc-gate stage-check --phase G#`、`handoff create/verify`（绑定输入内容哈希 + policy_sha256，
  变化即 `FLOW-HANDOFF-STALE`）、`converge --file`。
- **可读性标准**：`contracts/readability/standard.json`（RD-01～RD-12）；
  `contracts/docs/section-specs.json` 193 个 H2 的 purpose/required/good/bad；模板新增决策摘要与章节规格注释；
  lint 新增 `DOC-FILLER-ZERO`、`DOC-READABILITY`。
- **返工 1/100 指标**：`metrics/rework.ts` + `rework`、`rework-baseline` 命令；
  `R_rework=W/H`、30 天窗口、95% Wilson 上限、零事件样本阈值 `H > 384/R_b`、基线完整性校验与盲审一致性；未满足条件 `claimedRework100xSupported=false`。
- **治理种子模板**：`docs/00-governance/governance-seeds/{actors,runners,config,constitution}.yaml.template`。
- **外部缓存采信加固**：`.sdlc/cache/mcp/<hash16>.md` + `.meta.json` 校验 owner/source_uri/revision/content_sha256/fetched_at/ttl/key_id/signature，
  TTL 1–604800s 且必须 `.sdlc/mcp-trust.json` 信任根验签。
- **数据库金额契约**：新增 `money` 规则（默认 BIGINT 最小货币单位 + 3 位币种；禁 FLOAT/DOUBLE；DECIMAL 需 ADR/R2/R4），重写 `sdlc-to-database` 冲突表述。
- **DB CR 结清证据**：已完成 CR 必须含 commit/MR/流水线/JUnit/TR 证据链，已拒绝 CR 必须含拒绝理由。

### 变更与删除

- 删除 `sdlc-grilling/agents/openai.yaml`（去工具绑定）。
- 技能 `SKILL.md` 统一新增第 6 节“独立评审闭环”，并压缩重复命令以保持单个 `< 6144` 字节。
- `contracts/rules.json` 增加 `e2eRules`（14 条 v2.1 规则元数据，`verification: "e2e"`，不改变 38 条规则电池基线）。
- `review-card`/`approve` 严格模式下强制校验独立评审 accept、当前目标哈希、终审卡完整性、非作者及签发角色矩阵。
- **§9.2 组织拍板生效**：七项未决项均按推荐默认由项目负责人确认，
  记录于 `docs/governance/org-decisions-v2.1.md`（R1–R10 不合并、SSH 为主、新项目 strict 默认、Phase 0 采 4 周/2 发布真实基线、不绑定 Agent/tracker、R10+QA/安全代表例外审批、高风险人类独立核验/3 轮/900s/120000 token/默认 prompt_only/无预置 adapter 白名单）。
  

## v2.0.0（2026-12-24）

本次为主版本破坏性升级（pack `2.0.0` / kit `2.0.0` / 模板契约 `v2.0`），目标是通过契约单一源、确定性机器门禁、上下文装配、隔离 Critic 评审签发与四层自动化测试体系，
  系统性地提高交付物质量与准确率，并把规则与缺陷教训沉淀为可回归代码资产。

### 新增与重构

- **契约单一源 `contracts/` 与 CodeGen（59 个产物）**：统一管理 21 类文档类型/H2/表头/filePattern/必填字段、38 条机器规则（**30 P0 + 8 P1**）、6 个语义 Rubric 与规则卡片、编号正则、状态机、API 信封/幂等/六位错误码、DB 逻辑删除、UIUX 10 状态、角色与凭据/MCP 安全契约。
  生成产物覆盖 kit 的 21 份 `.md` 模板、`openapi-skeleton.yaml`、`api-boundary-schema.template.ts`、模板 README、追溯矩阵种子、规范受管更新块、`error-codes.yaml`、`AGENTS.md` 生成块、规则卡汇总与 **16 份 `SKILL.md`**；
  `generate.mjs --check` 与 `check-consistency.mjs` 保证零漂移（`violationCount = 0`）。
- **TypeScript 门禁引擎 `sdlc-gate.cjs`（v2 唯一检查实现）**：
  - 基于 Markdown AST（remark-parse + remark-gfm）、YAML 解析、TypeScript AST 与 AJV Schema 校验实现 38 条机器规则（GATE 4、LINT 14、API 3、DB 1、TRACE 5、REQ 1、EXEC 3、SEC 2、UPSTREAM 1、TASK 2、SEM 1、INSTALL 1）。
    
  - 打包为单文件自包含 CJS bundle：`docs/00-governance/scripts/sdlc-gate.cjs` 为唯一实现，
    上下文入口别名 `sdlc-context.cjs` 为薄包装（`require("./sdlc-gate.cjs")`，按入口文件名默认执行 `context build`）。**无需项目安装 node_modules**。
  - 原 7 个 PowerShell 门禁脚本改为**兼容薄包装**（`#requires -Version 5.1`），只做旧参数名映射、透传退出码；
    kit `scripts/` 目录合计为 **7 个 `.ps1` 薄包装 + 2 个 `.cjs` bundle**。
  - 统一退出码契约：`0` 通过；`1` 规则/门禁违规；
    `2` 环境/参数/版本锁错误（未知 flag、缺参、Node<20、`INSTALL-VERSION-LOCK`、`GATE-ENV-NO-DOCS`、`GATE-ENV-UNRECOGNIZED`）；
    `3` 需人工后续动作（如升级未迁移、metrics 基线哈希校验失败）。开启 `noImplicitAny` 严格类型检查。
- **角色词典契约收紧（含评审更正）**：角色词典 = `.sdlc/roles.yaml` ∪ MOD §5 用户角色表 ∪ MOD §11 权限矩阵「角色」列（`builtinRoles` 默认为空，
  **绝不预置“超级管理员”**）。
  复核更正：早期只读评审方案中的 `SEM-3`（称样本 AC 出现未注册的“超级管理员”）经核对源仓 `auth-mod.md` 第 78 行角色表与第 189–190 行权限矩阵后确认**指控不成立、正式撤销**；
  `SEM-ROLE-REGISTRY` 只拦截真正未登记的角色引用。同时明确 BR 6 列 `编号|条件|结果|公式/精度/时区|正例|反例` 中**第 6 列为「反例」列**。
- **16 技能瘦身与上下文装配（`context build`）**：全部 16 个技能目录（本阶段初建时名为 `grilling`、`test-driven-development` 等，
  收口时已统一更名为 `sdlc-grilling`、`sdlc-test-driven-development`，见下节）的 `SKILL.md` 统一改为 CodeGen 生成的 5 节契约卡片，
  **每个 < 6 KB**，版本号统一为 `2.0.0`；`writing-good-tests.md` 作为参考保留在 `sdlc-test-driven-development/` 下。
  执行前通过 `context build --skill ... [--task ...|--feature ...] [--tags ...] [--max-tokens N]` 装配 P0 语义规则卡（范围内 100% 覆盖）与上游切片，
  非 P0 卡按相关性在默认 1200 token 预算内裁剪并输出 `omittedNonP0Ids`。
- **隔离 Critic 评审与真人签发（review-pack → review-submit → approve）**：
  - `review-pack` 生成隔离评审包（剥离自辩/自评节与 `critic-exclude` 块），输出绑定模拟送审状态的 `target_content_sha256`，默认落盘 `.sdlc/review-packs/`。
  - `review-submit` 校验 AJV Schema（`additionalProperties: false`）、评审人非角色代号/独立评审非作者、哈希新鲜度与 6 个 Rubric 覆盖，
    **由脚本从原子 items 重算结论**（任一 P0 fail、任一 unknown 或无有效已批准例外的 P1 fail → `不通过`；仅带有效已批准例外的 P1 fail → `有条件通过`；
    全 pass → `通过`），自动生成结构化 REVIEW 报告并绑定哈希。
  - `approve` 执行七步真人签发：定位/类型 → kit 版本锁 → `.sdlc/owners.yaml` 白名单且非角色代号非作者 → 独立评审报告与哈希绑定核验 → 上游新鲜度（`UPSTREAM-STALE`）→ 开放问题与状态 → SemVer/哈希 → 全仓预检通过后原子写盘 `effective` 与 `approval` 签名块，
    并记录审计日志。生效后篡改触发 `GATE-EFFECTIVE-TAMPERED`。`self-review` 不得作为签发依据。
- **`docpack` 与追溯规则升级**：§2「需读章节」选择器声明 == ctx 行声明 == 生成快照章节集合（`TASK-SLICE-SET-MATCH`）；切片哈希只校验被引用切片；
  任务包手改检测剥离 `doc_sha256` 属性并使用规范化内容哈希，修复上游 `in_review → effective` 正常签发翻转被误判为任务包手改的死锁。
  FEAT §7 依赖表只声明正向“依赖”（列 `类型|对象|说明|若变更的影响`），禁止手填“被依赖/被依赖特性”反向边，由 `dependency-index --write` 派生反向索引；
  追溯矩阵固定 16 列（末列「证据」）。`build`/`refresh` 默认拒绝非 `effective` 上游（`--allow-draft-upstream` 仅限测试），
  缺目标任务包报 `GATE-ENV-NO-DOCS` 拒绝空跑假绿。
- **`migrate` 确定性迁移与诚实退回**：默认 dry-run 只输出计划、`--write` 落盘，二次 `--write` **全 `docs/` 字节幂等**。
  旧 `effective` 但无 v2 合法签发块的文档退回 `in_review`，原签署信息存入 `legacy_review`（`legacy_unverified: true`），
  **绝不伪造 `approval` 或 `effective`**。
- **安装与 kit 受控升级机制重构**：
  - `install.ps1`（`#requires -Version 7.0`）：参数 `-Target`（默认 `$HOME/.agents/skills`）、`-Check`、`-Force`；
    冲突无 `-Force` exit 1 不覆盖，`-Force` 覆盖前备份到 `<Target>/.sdlc-backup/<时间戳>/`，写安装记录 `<Target>/.sdlc-skills-install.json`。
  - `install-kit.ps1`：`init` / `check` / `upgrade`（支持 `-ProjectRoot`、`-BackupConflicts`、`-ApplyMigration`、`-Json`）。
    `init` 冲突未加 `-BackupConflicts` → **exit 2 零写盘**；`check` 漂移 exit 1；
    破坏性升级（主版本或 `templateVersion` 变化）未加 `-ApplyMigration` → **exit 3 预检零写盘**；
    加 `-ApplyMigration` 后自动备份、执行迁移并运行 lint，退出 `0` 或 `3`（未解决 error/待人工签发）。
  - `kit-policy.json` 四类文件策略：`replacePrefixes`（templates / scripts / standards）、`managedBlockFiles`（`AGENTS.md`，
    只合并 `SDLC-KIT:MANAGED` 托管块、保留 `PROJECT:CUSTOM` 与块外自定义）、`livingFiles`（`traceability-matrix.md`、`design-decisions.md`、`error-codes.yaml` 永不覆盖）、`seed`（本地改过保留并列冲突；
    官方废弃的未改文件移入备份 `obsolete/`）。
- **`metrics` 质量度量诚实性护栏**：基线文件 `.sdlc/metrics-baseline.json` 带 `sha256` 自校验，事后篡改基线数字 `metrics` **exit 3**；
  重复 `--freeze-baseline` 不静默覆盖基线；输出区分 `dataSource`（`measured`/`pilot` 与 `synthetic`/`simulation`）。
  `claimed100xSupported` 仅在基线冻结未篡改、实测/试点数据源、`frTotal >= 200` 且当前 EDD 的 Wilson 95% CI 上限 < 基线 EDD 的 1/100 时方为 `true`，
  否则明确输出统计上不支持 100 倍压降宣称。
- **四层自动化测试与供应链/CI**：
  - L1 契约测试、L2 38 规则正反例电池（`L2-META` + 38 规则 + 1 项下游误报回归测试共 40 项子测试）、L3 端到端全流程测试（本次收口修复后共 **63 个测试全绿**，含新增 5 个 E2E 子测试）。
  - L4 变异测试（`test/mutation.mjs`）：门槛总体 ≥98%、P0 =100%；
    当前基线 **149/149 = 100%**、P0 **117/117 = 100%**、38/38 规则全部 100% KILL-ALL、`invalidCount = 0`，
    报告在 `evals/reports/mutation-report.json`。清理了 `lint.ts` 中 `requiredFields` 仅枚举 `'nonempty'` 导致恒不可达的正则子分支（死代码清理，非删变异点抬分）。
  - 安装/升级/策略/版本锁/7 薄包装/CLI/metrics 黑盒测试 `scripts/test-pack.ps1` 重构为 **18 组全部 PASS**（覆盖 `install.ps1`、`install-kit.ps1`、策略保护、版本锁、隔离环境、薄包装参数等价与 metrics 篡改 exit 3）。
    
  - 隔离 Critic Golden 种子数据集 `evals/golden/critic-golden-v1.json`（自包含 14 例：4 real-excerpt / 8 derived-mutation / 2 derived-synthetic，
    含 5 条复核更正说明）与双模式运行器 `evals/run-golden-eval.mjs`（离线 `deterministic-oracle` 模式 14/14 pack 成功、30/30 证据可观测率 100%、金丝雀零泄露；
    `--critic-command` live 接口支持外部隔离 Critic 输出 TP/FP/FN/TN、Wilson 95% CI 与分 Rubric 召回）。
  - 新增供应链核验 `scripts/verify-supply-chain.mjs`（10 项检查：版本一致性、16 技能 <6KB 与版本、bundle 与 kit SHA256 同步、TS AST 外部 `require` 仅内置模块、隔离无 `node_modules` AJV 正反实测、lockfile v3、无开发机绝对路径、无明文私钥、CHANGELOG 当前版本段落、规则/Rubric/类型计数）。
    
  - 新增 GitHub Actions（`.github/workflows/ci.yml`）与 GitLab CI（`.gitlab-ci.yml`，Windows Runner）双平台流水线，
    自动执行全部静态检查、四层测试、Golden 离线自检与 test-pack，并归档 JSON 报告。

### 本次闭环中修复的关键源码缺陷

- `review.ts` 自辩剥离顺序：改为**先剥自辩节/`critic-exclude` 块，再清 HTML 注释**，修复先删注释导致 `critic-exclude` 标记消失、块内作者自辩泄露给 Critic 的缺陷。
- `review.ts` 绑定评审元数据前后哈希不变量校验与送审稿哈希绑定，防止评审后内容被换；`approve` 评审报告哈希、上游实质哈希与 `review_mode=independent` 强制核验。
- `docpack.ts` 规范化 `docSha256` 计算与 `bodyHasHandEdit` 剥离 `doc_sha256` 属性比对，消除上游签发状态翻转引起的任务包误锁。
- `cli.ts` 人类可读文本输出 `byRule.get` 边界安全与参数规范化（大小写/下划线/中划线统一映射、未知参数 fail-closed exit 2、缺参不静默吞掉）。
- `sec.ts` 凭据扫描 fail-closed 与占位值白名单防误报；`gov-tools.ts` 基线自校验与 `claimed100xSupported` 统计门槛；`migrate.ts` 字节幂等与旧签发诚实退回。
- `install-kit.ps1` 预检冲突零写盘、插值字符串转义与备份恢复路径修复；`test-pack.ps1` `KIT-07` 改用真实 `replace` 类文件验证备份与恢复哈希一致（`seed` 文件按策略本就不覆盖）。
- `LINT-AC-TESTABLE`（`lint.ts`）中文定语搭配消歧：修复下游 `riccon-rbac` 迁移实测中把“正确密码/正确口令/正确密钥/正确验证码”的“正确”与 SLA“正常运行时间/正常运行时长/非正常运行”的“正常”误判为模糊词的误报；
  先剥离这些确定搭配再扫描 `fuzzyWords`，同时严格保留对“操作正确/处理正常/符合预期”的拦截（L2 电池正反例与 L4 变异测试双重锁定）。
- `install-kit.ps1` `Merge-ManagedBlockContent`：修复本地 `AGENTS.md` 无托管块标记的首次合并分支漏补 `PROJECT:CUSTOM` 块的问题（与脚本声明的“确保 PROJECT:CUSTOM 块存在”一致，
  两分支共享同一补齐收尾逻辑）；`test-pack.ps1` `KIT-04` 增加无标记旧 `AGENTS.md` 场景断言。

### 收口增强：技能全前缀改名、签发边界修复与全流程使用指南

- **两个内置工作法技能统一加 `sdlc-` 前缀**：
  - `grilling` → `sdlc-grilling`、`test-driven-development` → `sdlc-test-driven-development`（含目录名、frontmatter `name`、`manifest.yaml` 16 项技能全 `sdlc-` 前缀、`context-baselines.json` `skillBaselines` 键、CodeGen 生成器与全部 references 文案同步）。
    参考文件名 `grilling-questions.md` 保持不变。
  - `tools/gate/src/context.ts` 导出 `LEGACY_SKILL_ALIASES`：`context build --skill grilling` 或 `--skill test-driven-development` 自动归一映射到新技能名，
    产出的 Markdown / JSON 基线与正式新名一致。
  - `install.ps1` 重写旧目录退休逻辑：**不依赖 `-Force`**，
    仅对“本包安装记录中有登记且磁盘哈希与记录完全一致（未被本地修改）”的旧无前缀目录按哈希移入 `<Target>/.sdlc-backup/<时间戳>/retired/`；第三方同名技能或本地改过的目录一律不动；
    退休结果记入 `<Target>/.sdlc-skills-install.json` 的 `retiredLegacySkills`。
    `install.ps1 -Check` 对尚未退休的本包旧目录输出 `[LEGACY]` 并返回退出码 `1`（提示运行一次 `install.ps1 -Target ... -Force` 完成退休）。
- **文档签发边界（`requiresApprovalSignature`）精确校准**：
  - `contracts/docs/types.json` 中 `TC` 与 `BUG` 的 `requiresApprovalSignature` 由 `true` 修正为 `false`（此前 `TC`/`BUG` 无 `code` 字段却标 `requiresApprovalSignature: true`，
    会导致误用签发链或 Schema 冲突）。
    现全契约精确为 **16 类 `true`**（PRD、MOD、FEAT、TD、ADR、API、DB、UIUX、TASK、TP、TR、ITER、RELEASE、RUNBOOK、INCIDENT、SECURITY）与 **5 类 `false`**（CR、DELIVERY、TC、BUG、REVIEW）。
    
  - `review.ts`：非签发 5 类在 `review-pack`、`review-submit`、`approve` 入口直接拒绝（exit 1 且零写盘，并给出各自的正确闭环指引）；
    `approve` step6 版本读取增加回退 `target.version || target.frontmatter?.version`，
    使 `versionLabel: null`（FM 无 `version` 键）的 `TASK` 也能正常走完签发。
  - `review.ts` `applyPreReviewState` 变更记录插入坐标修复：改为对规范化 LF 后的正文按行定位最后一个 `## ...变更记录 / 修订记录` H2 并用 `splice` 插入行，
    替换此前用 `ownBodyForAst` 相对偏移去切 `d.body` 导致坐标系错位、可能串改开放问题表的缺陷；兼容 4 列与 5 列变更记录表。
- **CodeGen 与 `AGENTS.md` 托管块去除误导命令**：
  - `skills-md.mjs`：`sdlc-grilling` 的门禁说明移出 bash 代码块改为散文说明（避免把中文说明当命令执行）；
    `plain` 模式基础 `context` 命令不再误带 `--feature`；`sdlc-implement` review 方式改为 `code`（代码与 `DELIVERY` 走 MR/CI，
    `DELIVERY` 禁止 `approve`）；`independent`/`governance` 模式的 bash 注释标明适用 `approve` 的 16 类，对 TC/BUG 加非签发说明；
    CR 未结清口径与状态机字段对齐。全部 16 个 `SKILL.md` 由 CodeGen 重新生成且保持 `< 6144` 字节（最大 5784B）。
  - `generate.mjs` `upsertManagedAgentsBlock`：移除不存在的 `gate check --stage ...` 命令，
    替换为真实子命令（`lint`、`trace [--junit]`、`exec preflight --task ... --branch ... --base ...`、`pre-release`、`context build --skill <技能名>`），
    重跑生成器更新 kit `AGENTS.md` 托管块；`install-kit.ps1` 提示语同步区分 16 类 `approve` 与 5 类非签发对象。
    `sdlc-gate.cjs` / `sdlc-context.cjs` bundle 已由 `build.mjs` 重建同步。
- **kit 种子文档与仓库主 README 对齐真实契约**：
  - 校准 kit 种子 `docs/00-governance/ownership-matrix.md`（v0.7）、`design-decisions.md`（v1.5）、`ssot-rules.md`（头部 v0.6 不变）、`docs/README.md` 以及 kit 根 `README.md` 与 `AGENTS.md` 正文，
    统一使用 16 个 `sdlc-` 新技能名、真实的门禁/上下文命令与 16 类/5 类签发边界。
  - 主 `README.md` 新增 **§4 软件研发全流程使用指南**：S0–S7 阶段地图与准出、五层规则优先级与六条动作时序优先级、21 类文档落位/FM/精确 H2/表锚点/生效闭环速查双表、16 个 Skill 分工总表、全部脚本说明（安装器、`install-kit.ps1`、`sdlc-gate.cjs` 全部 17 个合法子命令、7 个 `.ps1` 薄包装映射）、**16 份六要素最佳实践 Prompt**（每份给出执行阶段、角色、优先级、输入、输出、真实命令与禁止事项）与 12 条易踩坑硬规则。
    原 §4–§12 顺延为 §5–§13，
    并同步修正 §3 旧技能名、`--feature` 示例（`FEAT-AUTH-01`）、`critic-exclude:begin` 标记、`review-submit` 真实参数（`--file` 与 `--report`）、`owners.yaml` `owners` 键说明与交叉引用；
    `CONTRIBUTING.md` 中指向 README §10 的引用同步改为 §11。
- **防回归测试补强（测试总数与分组不变）**：断言写入 `tools/gate/test/contract.test.mjs`——`L1-02` 校验 `requiresApprovalSignature` 精确 16/5 分类集合、沙箱内 `TASK` 可经 `approve` 成功签发、`CR`/`DELIVERY`/`TC`/`BUG`/`REVIEW` 三个评审/签发命令全部返回退出码 1 且目标文件字节零变化；
  `L1-07` 校验 16 个磁盘 `SKILL.md` 均 `< 6144` 字节。
  `scripts/test-pack.ps1` 覆盖旧前缀目录安装即退休、`-Check [LEGACY]` 与第三方同名目录保护场景。
  该阶段 L1+L2+L3 为 58 个测试、`test-pack.ps1` 为 18 组；发布前全量评审修复后 L1+L2+L3 增至 63 个测试（见上节）。

### 发布前全量评审修复（2.0.0 收口）

- **门禁与安装器 fail-closed 加固**：`lint --rules/--exclude-rules` 不可再过滤掉强制规则（`GATE-ENV-NO-DOCS`/`GATE-ENV-UNRECOGNIZED`/`INSTALL-VERSION-LOCK`），
  未知 rule_id 或未知 `exec` 子动作直接 exit 2；`install.ps1 -Check` 对缺失/空目标按差异 exit 1（不再假绿）；
  `install-kit.ps1 init` 仅 `replace` 冲突要求 `-BackupConflicts`，`managed` 合并保留本地、`living` 永不覆盖、`seed` 保留本地；
  `exec scope/preflight --files` 先按仓库根归一化并拒绝仓库外路径、无 `--task` 不再默认取首个 TASK、受保护规范目录修正为 `docs/standards/`。
- **docpack 过滤链自洽**：`--filter-fr/--filter-ac/--filter-module` 持久化到 TASK frontmatter `slice_filter`，
  `build`/`refresh`/`verify`/`lint` 共用同一过滤；`verify` 要求 CLI 过滤与持久化一致；新增 `--clear-filter`；修复 GFM 单行表过滤失效（表格行遍历从 `i=1` 开始）。
- **context fail-closed**：必须显式 `--skill`；缺/未知技能、显式不存在的 `--feature`/`--task` 均 exit 2，不再回退默认 `sdlc-coding`；
  CLI 退出码跟随失败结果，`p0Coverage`/`p0Injected` 按真实注入计算。
- **评审/签发绑定加固**：`review-pack` 必须显式 `--reviewer`（缺失/占位 exit 2），非法 `--mode` exit 2，目标与输出目录限仓库内；
  保护证据标题（`Agent 参与`/`逐章自检结果`/`自检结果`/`完成门禁核对`/`检查证据`）不被当自辩剥离；
  `review-submit`/`approve` 对目标文档编号与报告嵌入 JSON（`target_code`/`review_mode`/`target_content_sha256`）双重绑定，报告路径限仓库内，
  两份写盘失败整体回滚。
- **安全与治理工具**：`SEC-CRED-SCAN` 扩大敏感键名匹配、占位符须完整匹配（不再子串放行）；显式路径只扫目标文档及显式文件；DB 字段表按表分组、显式路径限制 SQL 扫描；
  `sync-standards` 精确输出 `created/updated/unchanged/obsolete` 且只写变更文件；
  纯代码/配置 MR 的 `check-diff` 返回 exit 0 并标 `skippedReason="no-governed-markdown-changes"`；`metrics` 只读不创建 `.sdlc`；
  `sdlc-context.cjs` 改为 169 字节薄包装 `require("./sdlc-gate.cjs")`。
- **恢复 1.3.1 被误删的 Agent 规则**：16 份 `SKILL.md` 重新生成（仍全部 <6144 字节），
  恢复“意图/范围唯一推断须列依据并先确认后写、多候选或无法推断即停、不明确不写文件”、开发前/中/验收后阶段先判与下游不改上游（变更走 CR）、规范上下文不足即停与禁编造推测、按 `sdlc-grilling` 分轮澄清并给推荐结论确认后才写、执行后逐条对照规范自检与「改动清单 + 漂移检查」、未执行/不符不得写通过，
  以及 9 个技能入口显式列出必读 `references/*.md`；
  恢复 grilling 设计树分轮提问、TDD 铁律（无失败测试不写生产代码/红-绿-重构）、`sdlc-implement` 仅接受 prompt 明确指定 TASK/路径、`sdlc-change-request` 不重复建未结 CR 等专项规则。
  
- **回归测试补强**：`tools/gate/test/e2e.test.mjs` 新增 `L3-GATE-FILTER-01`、`L3-EXEC-02`、`L3-CONTEXT-02`、`L3-DOCPACK-FILTER-01`、`L3-GOV-01`；
  `rule-battery.mjs` 增加 `SEC-CRED-SCAN` 正例（`db_password`/`client_secret`/`apiKey`/`access_token`/防子串白名单）与 `GATE-ENV-UNRECOGNIZED` 未知 rule/未知 exec 子动作负例；
  `DB-LOGIC-DELETE` 合并两段等价的唯一索引缺 `delete_token` 分支以消除等价变异体。最终验证：L1+L2+L3 **63 tests / 63 pass / 0 fail**，
  L4 变异 **149/149 = 100%**（P0 117/117，38/38 规则 KILL-ALL），`test-pack.ps1` **18/18 PASS**。
  README 同步所有行为变化与 `--reviewer` 必填示例。

### 兼容性变化（Breaking Changes）

1. **门禁运行环境**：消费方项目门禁需要 **Node.js >= 20**；
  `install.ps1`、`install-kit.ps1`、`verify-kit.ps1` 要求 **PowerShell 7+**（kit 内 7 个 `.ps1` 薄包装兼容 Windows PowerShell 5.1）。
2. **旧文档不再天然算 `effective`**：1.x 写着“已生效”但没有 v2 合法 `approval` 哈希绑定的文档，升级 `migrate --write` 后退回 `in_review`，
  须重新走 `review-pack → review-submit → approve`。
3. **模板与章节契约收紧**：模板版本锁定为 `v2.0`（`LINT-TEMPLATE-VERSION`）；H2 顺序/名称须精确匹配 v2（`LINT-SECTIONS-EXACT`）；
  FEAT §7 不再允许手写“被依赖”反向边；`GATE-ENV-NO-DOCS` 拒绝 0 受检文档假绿。
4. **薄包装参数口径变化**：`check-traceability.ps1` 不支持 `-RequireComplete`（改用 `-Strict` 或 CLI `--fail-on-warn`）；
  `build-dependency-index.ps1` 用 `-OutPath`/`-Out`（不支持 `-OutputPath`）；`docpack.ps1` 忽略 `-Force`；CLI 遇到任何未知 flag 退出 `2`。
5. **评审报告不再允许手拼**：“独立评审”结论必须来自 `review-pack` + `review-submit` 生成并绑定哈希的 REVIEW 报告；
  `approve` 要求 `independent` 且非 `self-review`。
6. **预装技能纳入契约生成并统一 `sdlc-` 前缀**：原 `grilling` 与 `test-driven-development` 更名为 `sdlc-grilling` 与 `sdlc-test-driven-development`（`SKILL.md` 为 CodeGen 契约卡片 v2.0.0，
  `writing-good-tests.md` 保留于新目录）。`install.ps1` 会自动安全退休本包未改动的旧无前缀目录；第三方同名或本地改过的目录保留不动，
  下游脚本/技能引用请改用新名（`context --skill` 旧名仅作兼容别名）。
7. **`TC` / `BUG` 明确不走 `approve` 签发链**：`TC`、`BUG` 的 `requiresApprovalSignature` 修正为 `false`，
  调 `review-pack`/`review-submit`/`approve` 会被入口拒绝（exit 1 零写盘）；
  二者保持 `status: draft` 经 MR 评审与 `lint`/`trace` 更新（`TC` 执行结果与自动化标识、`BUG` 行状态与 FM 逃逸归因三字段）。`TASK` 本身属于 16 类可签发类型，
  编码前须 `effective`。

### 升级步骤（从 1.x / kit 1.x 升级）

1. **升级技能包并自检**（被覆盖的旧技能备份到 `<Target>/.sdlc-backup/`；
  本包未改动的旧无前缀 `grilling`/`test-driven-development` 目录自动退休到 `<Target>/.sdlc-backup/<时间戳>/retired/`）：
   `pwsh -NoProfile -File ./install.ps1 -Target <技能目录> -Force`
   `pwsh -NoProfile -File ./install.ps1 -Target <技能目录> -Check`（须 exit 0；若报 `[LEGACY]` 说明存在未退休的本包旧目录，
     重跑上一条 `-Force` 命令即可）。
2. **kit 升级预检（零写盘验证）**：
   `pwsh -NoProfile -File <技能目录>/sdlc-install/scripts/install-kit.ps1 -Action upgrade -ProjectRoot <项目根>`（预期 exit 3，
     确认未写盘）。
3. **正式执行 kit 升级与迁移**（先确保项目 Git 工作区已提交或备份）：
   `pwsh -NoProfile -File <技能目录>/sdlc-install/scripts/install-kit.ps1 -Action upgrade -ProjectRoot <项目根> -ApplyMigration -Json`
   - `replace` 模板/脚本/规范自动更新；`AGENTS.md` 只合并托管块；`living`（追溯矩阵、设计决策、`error-codes.yaml`）不覆盖；
     本地改过的 `seed` 保留并列冲突需人工合并（生成合并稿后由真人确认）。
   - 如需单独重跑或检查迁移：`node docs/00-governance/scripts/sdlc-gate.cjs migrate --repo-root . [--write]`。
4. **人工修复迁移后剩余 lint/trace findings** 并确认 `.sdlc/owners.yaml`（真人签发白名单）、`.sdlc/roles.yaml`（补充项目角色）配置正确。
5. **重新评审签发退回文档**：所有从 `effective` 退回 `in_review`（外部评审清单未随仓库分发）的文档，
  由真人审阅确认后逐份执行 `review-pack --mode independent --reviewer <独立评审模型标识>` → 独立 Critic 评审 → `review-submit` → 真人 `approve`。
  Agent 不得代跑签字人或直接改回 `effective`。
6. **刷新任务包切片**：上游重新 `effective` 后，对相关 TASK 执行 `docpack refresh --path <TASK>` 与 `docpack verify --path <TASK>`，再进入编码。

### 影响范围

- **新增目录与文件**：`contracts/`、`tools/gate/`（TS 源码、测试与构建脚本）、`tools/codegen/`、`evals/`（Golden 数据集、运行器、说明与基线报告）、`scripts/verify-supply-chain.mjs`、`.github/workflows/ci.yml`、`.gitlab-ci.yml`、`.gitattributes`、kit `scripts/sdlc-gate.cjs`、kit `scripts/sdlc-context.cjs`、`api-boundary-schema.template.ts`、`error-codes.yaml`。
  
- **修改的核心文件**：`install.ps1`、`manifest.yaml`、`sdlc-install/scripts/install-kit.ps1`、`sdlc-install/assets/kit-policy.json`、16 个 `<skill>/SKILL.md`、kit 21 份模板/骨架/模板 README、7 个薄包装 `.ps1`、8 份以上受契约补丁影响的规范文件、kit `AGENTS.md` 与治理文档、`scripts/test-pack.ps1`、`.gitignore`、`README.md`、`CONTRIBUTING.md`、`CHANGELOG.md`。
  
- **运行时兼容性**：对终端用户而言，安装方式仍是 `install.ps1` + `install-kit.ps1`，生成的目标项目内不再依赖 npm 包即可跑全部门禁；对维护者而言，
  源码改动必须走 `contracts/` 或 TS 源码 → CodeGen / `build.mjs` → 四层测试闭环，不再支持手改单个 `.ps1` 检查脚本。

## v1.3.1

- **ADR 修订边界**：`adr-template.md`（模板 v1.4）新增不编号的 `## 变更记录` 与修订边界说明：仅编辑性澄清可递增 ADR 次版本并登记变更记录；
  决策实质变更必须新建 ADR 替代原 ADR，不得改写已采纳决策。
  `technical-design-standard.md` §5.2/§5.3、`sdlc-to-tech-design` 技能与领域指南同步明确 ADR 生命周期与评审要求；模板章节保持 §1–§6，
  存量 ADR 不因新增章节被 `doc-lint` 强制报错。
- **模板实例化自检门禁**：`scripts/test-pack.ps1` 新增“21 份模板实例化后全部通过 `doc-lint -Strict`”测试组，
  按文档类型填入合法头部与编号、生成配套 OpenAPI 契约后运行严格 lint；并增加 ADR 变更记录、ADR 缺版本负向断言、TD §4.2 自动化校验与任务包 §6 自检项断言。测试总数升至 22 组。
- **模块边界自动化校验强制化**：`technical-design-template.md`（模板 v1.4）§4.2 移除“或评审清单”，
  要求模块依赖规则必须落地自动化架构/依赖测试（ArchUnit、Spring Modulith 或等价方案）；
  `technical-design-standard.md` §4.5、`sdlc-to-tech-design`/`sdlc-to-tasks`/`sdlc-implement` 技能与指南、任务包模板 §6 自检表与附录检查清单同步要求；
  任务包 §6 必须记录模块依赖自动化测试命令与退出码，未执行不得写通过。
- **记录与文档**：`design-decisions.md`（v1.4）新增 DD-25（ADR 修订边界与模块边界自动化校验）、DD-26（全模板实例化自检）；
  `templates/README.md`（v1.6）同步 TD/ADR/任务包模板版本至 v1.4、登记变更记录并补充 ADR 变更记录说明。
- **升级步骤（从 v1.3.0 / kit 1.2.0 升级）**：
  1. 技能包：`pwsh install.ps1 -Force`（旧技能自动备份到 `<Target>/.sdlc-backup/<时间>/`），再运行 `pwsh install.ps1 -Check` 应退出 0。
  2. 项目 kit：`pwsh sdlc-skills/sdlc-install/scripts/install-kit.ps1 -Action upgrade -ProjectRoot <项目根>`；
    `replace` 类（模板、脚本、规范）自动更新；`seed` 文件（`AGENTS.md`、`README.md`、`docs/README.md`、kit `README.md` 等）如有本地改动会保留并列出冲突，
    由 Agent 生成差异与建议合并稿、R10 确认签字；`living` 文件（`traceability-matrix.md`、`design-decisions.md`）不被覆盖，可按模板合并 DD-25/DD-26。
  3. 已有项目文档无需重写：新增的 ADR 模板变更记录章节不编号，存量 ADR 不强制回填；若已有 ADR 涉及决策实质变更，须新建 ADR 替代；若 TD §4.2 曾以“评审清单”代替自动化校验，
    须补充架构/依赖测试并在相关任务包 §6 与交付说明记录命令和退出码。
  4. 升级后运行 `doc-lint.ps1 -Strict`、`check-traceability.ps1 -Strict`；模板更新后使用新模板起草的文档按 v1.4 填写头部；
    受影响任务包按需 `docpack.ps1 refresh` 后重跑 `verify`。
- **影响范围**：变更模板 `adr-template.md`、`technical-design-template.md`、`task-pack-template.md`（均升至 v1.4）与模板索引；
  变更规范 `technical-design-standard.md`；变更技能 `sdlc-to-tech-design`、`sdlc-to-tasks`、`sdlc-implement` 及对应参考指南；
  新增测试用例并更新版本文件、README 与 CHANGELOG。兼容性：存量文档不强制迁移；新门禁仅对新增/修订文档与任务包交付生效，不引入技能安装方式变化。

## v1.3.0

- **文档边界（自上而下单一事实源）**：TD §6 只保留表清单、数据主权与架构级约束基线，不写逐表五项/字段/索引/DDL；DB §1 引用 TD §6 基线并记录逐表五项细化/差异，
  已批准表内的字段/索引归 R4；新增/删除表、改变数据主权或突破基线须先 CR 修订 TD/ADR。TD §7 改用稳定 `IF-<域>-<NN>`/`MSG-<域>-<NN>`，
  不再预填 API 编号、契约文件名或字段表；API 文档头部声明 `关联接口项`，§1 建 `IF → API + operationId` 映射，`doc-lint` 强制校验。
  新增/更新 `technical-design-standard.md`、`mysql-database-design-standard.md`、`api-design-standard.md`、TD/DB/API 模板，
  并新增 TD §4 架构视图（系统上下文/容器、模块依赖规则、运行与部署约束、关键运行链路、扩展接入边界）与风险/依赖、例外字段。
- **需求侧**：MOD 不预留下游原型链接/设计稿路径，界面交互要求写业务口径，原型/UIUX 由 R5 产出并回链 MOD/FEAT；不涉及章节可预填“不涉及（理由）”。FEAT §6 增加 `对应 FR` 列，
  强制每条 FR 至少被一条 AC 覆盖、每条 AC 必填对应 FR，禁止 AC 预期结果出现“正常/正确/符合预期”；§7 删除“被依赖特性”，只维护单边依赖，
  新增 `build-dependency-index.ps1` 生成反向索引。同步更新 `requirements-design-standard.md`、MOD/FEAT 模板与 `sdlc-to-requirements`。
- **治理与评审**：新增 `review-report-template.md`（评审编号 `REVIEW-<域>-<NNN>`、证据等级、发现处置、独立性声明、完成门禁），
  `doc-lint` 纳入 `reviews/` 扫描并强制校验头部字段与独立性声明；所有受治理文档“评审/确认”只允许 `待评审` 或 `<姓名> <YYYY-MM-DD> <通过|有条件通过|不通过>`，
  已生效/已采纳不得仍为待评审。`check-traceability.ps1` 新增 `-RequireComplete`，把矩阵 §2 覆盖完成度与引用结构校验分开输出。
  `ssot-rules.md`、`ownership-matrix.md`、`traceability-matrix.md`、`design-decisions.md`（DD-20~DD-24）、`agent-collaboration-guideline.md`（文档级一次性 Agent 标注；
  新增 5.6 上下游单向变更、5.7 验证证据与完成门禁）、kit `AGENTS.md`、`docs/README.md` 同步。
- **技能统一**：14 个 `sdlc-*` 技能的规范符合性 review 均要求证据等级与“未执行不得写通过”；
  `sdlc-governance` 补评审报告与 `-RequireComplete`/反向依赖索引；`sdlc-to-uiux`、`sdlc-to-tasks`、`sdlc-implement` 等标注口径改为整份文档文首一次性标注。
- **测试与发布**：`verify-kit.ps1` 更新为模板 21 / 脚本 7；`test-pack.ps1` 增加新契约与负向用例（共 21 组全部通过）；版本升至 pack 1.3.0、kit 1.2.0。
  `sync-standards.ps1` 的 `-Source` 改为必填（不再内置本机路径）；`sdlc-implement` 去除本机绝对路径示例；
  kit 文档计数修正为“17 份规范 + AGENTS.md 索引（共 18 个 .md）”。
- **其他校验收紧**：`doc-lint` 增加 API §1 映射表的 `接口项编号` / `operationId` 列与逐行核对（缺少列/operationId 或映射缺失均报错）；
  `评审/确认` 不再接受未经签名的“待确认”；已生效 FEAT 若 §4 无有效 FR 或 §6 无效 AC 也报错；`check-traceability -RequireComplete` 在矩阵缺少 §2 可判定检查项时失败。
- **升级步骤（从 v1.2.1 / kit 1.1.8 升级）**：
  1. 技能包：`pwsh install.ps1 -Force`（旧技能自动备份到 `<Target>/.sdlc-backup/<时间>/`），再运行 `pwsh install.ps1 -Check` 应退出 0。
  2. 项目 kit：`pwsh sdlc-skills/sdlc-install/scripts/install-kit.ps1 -Action upgrade -ProjectRoot <项目根>`；
    replace 类（模板/脚本/规范）自动更新，
    `seed` 文件（`AGENTS.md`、`README.md`、`docs/README.md`、`ssot-rules.md`、`ownership-matrix.md`、`templates/README.md`）若有本地改动会保留并列冲突，
    由 Agent 生成差异与建议合并稿、R10 确认签字；`traceability-matrix.md` 与 `design-decisions.md` 为 living 文件不被覆盖，可按模板手工合并新增章节。
  3. 旧项目迁移：旧文档中裸 `通过` 的评审/确认需补为 `<姓名> <YYYY-MM-DD> <通过|有条件通过|不通过>`（由本人确认）；
    旧 FEAT 补 `对应 FR` 列并补全 FR↔AC 覆盖、替换模糊 AC 预期结果；旧 TD §7 补 `IF-`/`MSG-` 编号并移除预填的 API 编号/契约文件名/字段表；
    旧 API 文档补头部 `关联接口项`、§1 `接口项编号` 与 `operationId` 列；旧 DB 文档补 §1 对 TD §6 基线的引用与差异；`reviews/` 下历史评审报告补头部字段与独立性声明（或移入归档目录）。
  4. 迁移后运行 `doc-lint.ps1 -Strict` 与 `check-traceability.ps1 -Strict`（发布前加 `-RequireComplete`），
    受影响任务包执行 `docpack.ps1 refresh` 后重跑 `verify`；升级 `docs/standards/` 后无需重新安装技能，但引用新模板/新门禁的文档需重新评审签字。
- **影响范围**：新增技能脚本 `build-dependency-index.ps1` 与评审报告模板；
  变更 TD/DB/API/需求规范与 7 份模板、`agent-collaboration-guideline`（5.1/5.6/5.7）、kit `AGENTS.md`、治理规则（ssot/ownership/traceability/design-decisions）、`doc-lint`/`check-traceability`/`sync-standards`；
  不兼容变化：旧项目评审/确认裸“通过”、无 `对应 FR` 列的旧 FEAT、未声明 `IF-` 的旧 API、旧格式评审报告会在 `doc-lint -Strict` 失败；可沿用既有技能调用方式，无需改安装路径。

## v1.2.1

- 新增《Agent 协作与使用规约》5.5“改动清单与漂移检查”必须级条款：每次任务完成必须列出全部新增、修改、删除文件并核对改动已落实、无冲突/重复/遗漏、相关文档/脚本/版本号/测试/引用一致且无漂移；
  涉及版本库或发布时核对 Git 工作区、提交与远端状态；发现漂移或未同步项须如实说明并处理，无法处理时列为待处理并停止交接；附录 B 增加对应禁止事项。
- kit `AGENTS.md` §七、`docs/standards/AGENTS.md` 固定规则同步写入该要求；
  14 个 `sdlc-*` 技能的自检与输出交接统一增加“改动清单与漂移检查（必须执行）”以及文件清单与检查结论要求；`test-pack.ps1` 增加契约断言。
- README 共同门禁同步更新；版本升至 1.2.1，kit 升至 1.1.8。

## v1.2.0

- 优化 `sdlc-to-uiux`：新增内置 `references/design-guidance.md`，提炼产品类型设计方向、设计规则优先级、令牌与可访问性要求、交付前检查清单；
  `grilling-questions.md` 与 `domain-guide.md` 同步补充设计基线确认与评审要求。
- 支持可选外部 `ui-ux-pro-max` 作为设计基线输入端：需求与架构生效后，可用其生成候选 design-system，经 R5/用户确认后写入 UIUX 文档；
  禁止在仓库执行 `--persist` 生成第二事实源，未安装时使用内置指南不阻断流程；不预装该技能、不增加 Python 依赖。
- 新增 `THIRD-PARTY-NOTICES.md` 记录设计指南参考来源与 MIT 许可；README、`test-pack.ps1` 同步更新；版本升至 1.2.0，kit 版本保持 1.1.7。

## v1.1.13

- 14 个 `sdlc-*` 技能的执行前门禁统一补齐：先按 `docs/standards/AGENTS.md` 第二、三节判定触发规范，读取《Agent 协作与使用规约》第 2–5 章与附录 B，并读取对应领域规范触发章节。
- 14 个 `sdlc-*` 技能的执行后自检统一补齐“规范符合性 review”：逐项给出「符合 / 不适用 / 存在例外」、条款编号与证据；
  为 `sdlc-install`、`sdlc-governance`、`sdlc-to-tasks` 补齐独立自检步骤，`sdlc-implement` 增加统一的规范符合性 review 条款。
- `manifest.yaml` 与 `kit-policy.json` 版本同步至 1.1.13，README 共同门禁同步更新；`test-pack.ps1` 增加规范读取与规范符合性 review 契约断言。

## v1.1.12

- 修复 `docpack.ps1` 在 Windows CRLF 行尾任务包下无法回填校验值的问题：`build` 回填正则未兼容行尾 `\r`，导致 `verify` 报“校验值格式无效”。
- `test-pack.ps1` 的任务包夹具固定为 CRLF 行尾，覆盖 Windows Git 检出场景。
- kit 1.1.7 同步脚本修复。
## v1.1.11

- 适配独立 GitHub 仓库发布：`verify-kit.ps1` 支持独立仓库模式（kit 快照即唯一事实源），`test-pack.ps1` 不再依赖上级仓库。
- README 命令改为仓库根相对路径；新增 MIT `LICENSE` 与 `.gitignore`。
- README 重整为纯项目介绍与使用说明，版本变更迁移至本文件，开发维护说明迁移至 `CONTRIBUTING.md`。

## v1.1.10

- 自动化测试扩充至 16 组（新增 `sync-standards` 与 14 个 sdlc 技能契约/参考文件自洽检查）。
- 修复 `sync-standards.ps1 -Apply` 会删除目标目录中非 `.md` 文件且空源目录可能清空规范库的缺陷（改为仅管理 `.md`、保留其他文件、空源拒绝执行）。
- kit 1.1.6 同步脚本修复。

## v1.1.9

- 新增自动化回归与负向测试套件 `scripts/test-pack.ps1`（覆盖安装/升级、kit 初始化、docpack、doc-lint、doc-inventory、check-req-layering、check-traceability 与模板不变量）。
  
- 修复 `check-req-layering` 中英文/中文相邻技术词漏检（如“采用HTTP协议”“响应P95”“t_card表”），改用 ASCII 边界断言。
- kit 1.1.5 同步脚本修复。

## v1.1.8

- 模板版本与产出文档变更记录分离（`templates/README.md` 为模板变更单一事实源）。
- 统一双下划线占位符并收紧 `doc-lint` 检测。
- 发布计划 §6/§7/§10 对齐发布规范与六项检查。
- 故障/安全事件统一为 `INC/SEC-<YYYYMMDD>-<NN>` 与小写域前缀文件名。
- `docpack` 增加源文档头部状态/版本核验。
- `doc-lint`/`doc-inventory` 统一 TASK 编号提取。
- `check-traceability` 排除“不覆盖”否定片段。
- `verify-kit` 增加仓库→kit 反向覆盖检查。
- 同步 `docs/README`、所有权矩阵、单一事实源、设计决策与运维技能措辞。

## v1.1.7

- 统一 Agent 起草、人工只做关键评审签字的口径：任务包 A 编写区（原“A 手写区”）明确由 Agent 起草、R6 确认；B 引用区由 Agent 起草、R6 确认。
- 各技能与模板中“人工核对/人工填写/留待人工”改为 Agent 自检预填、责任人复核签字。
- 测试执行的统计、字段与准出建议草稿由 Agent 自动生成，R7 复核签字、R10 决定。
- seed 冲突由 Agent 生成差异与建议合并稿、R10 确认。

## v1.1.6

- 修复 `docpack.ps1` 生成区前哈希回填越界覆盖生成区内容。
- 修复 `check-traceability.ps1` 任务包编号带层级后缀解析失败及测试报告把“不覆盖特性”误判为覆盖特性的问题。

## v1.1.5

- 全量使用手册与全流程演练。
- 修复 `doc-lint.ps1` 对交付说明误报“缺少状态字段”和“任务包编号重复”的缺陷。

## v1.1.4

- 补多迭代交付口径。
- 补双向追溯（矩阵 v0.3、`check-traceability.ps1`、kit 1.1.0）。

## v1.1.3

- `sdlc-to-testing` 只负责 TP/TC；TR/BUG 迁入 `sdlc-test-execution`；交付说明迁入 `sdlc-implement`。

## v1.1.2

- 补齐拆分粒度、开发中/已交付后变更、CR 单写者与结清、缺陷修复/热修复/回滚/复盘闭环。