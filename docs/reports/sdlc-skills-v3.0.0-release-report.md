# sdlc-skills v3.0.0 发布报告

- 报告日期：2026-12-25
- 版本口径：pack / kit `3.0.0`；`templateVersion` 仍为 `v2.1`（既有文档 `template_version` 不失效）；`minNodeMajor` 20；bundle 路径 `docs/00-governance/scripts/sdlc-gate.cjs`
- 历史基线：`git pull --ff-only origin main` 后的 v2.1.6（`14e8b87`，tag `pack-v2.1.6`）；初始 v3.0.0 变更集提交为 `3966608`（`release/v3.0.0`），其后 `6ef925f` 更新发布状态，以上均为**历史提交记录**
- 当前工作区：在 HEAD `6ef925f` 之上完成七轮（初评 + 第二轮独立复评 + 第三轮复评 + 第四轮独立复评 + 第五轮收尾整改 + 第六轮终审收尾整改 + 第七轮终审收尾整改）2026-12-25 整改（第七轮由 Agent F7 完成核心代码/测试整改 + Agent E7 完成文档/生成器/报告/证据刷新；第六轮由 Agent F6 完成核心代码/测试整改 + Agent E6 完成文档/生成器/报告/证据刷新；第五轮由 Agent F5 完成核心代码/测试整改 + Agent E5 完成文档/生成器/报告/证据刷新；第四轮由 Agent F4 完成核心代码/契约/测试 + Agent E4 完成文档/生成器/报告/证据刷新；第三轮由 Agent F 完成核心代码/契约/测试 + Agent E2 完成文档/生成器/报告/证据刷新），**未 git add、未 commit、未 push、未打 tag**；当前 `git diff --shortstat` 与未跟踪清单见 §7（§7 与最终工作区核对一致）。
- 总体结论：最终工作区实测——静态一致性/契约/规则登记/kit 镜像/供应链/dist-src/verify-kit 全绿，`tools/gate` 全量测试 **163 项（162 pass / 0 fail / 1 skip，skip 为 gpg 不可用）**，`test-pack.ps1` 22/22，变异 100%（149/149、P0 117/117），Golden 14/14，v21-eval 17/17，`verify-all.mjs --full` 14/14；`main` 仍未合并、未打 `pack-v3.0.0` tag，剩余风险与未验证项见 §5（不得宣称已发布或已获得真实组织效果证据）。

## 1. 变更清单

### 1.1 历史初始 v3.0.0 提交（`3966608`）变更记录

> 以下 1.1–1.6 是历史初始提交 `3966608`（v2.1.6 → v3.0.0）的内容与验证口径记录；与本轮整改工作区结果分列，不混用。本轮整改见 §1.2。

#### 契约与生成器（contracts + codegen）

- `contracts/meta.json`、`manifest.yaml`、`sdlc-install/assets/kit-policy.json`、`tools/gate/package.json`：版本统一升级到 `3.0.0`。
- `contracts/rules.json`：新增 31 条 `processRules`（`severity: error` / `exitCode: 1` / `verification: engine`），`e2eRules` 一并纳入规则登记门禁；机器规则电池仍为 38 条（30 P0 + 8 P1）、6 个语义 Rubric、21 个文档类型不变。
- `contracts/conventions/id-patterns.json` + `contracts/docs/types.json`：`ITER` 收紧为 `ITER-[A-Za-z0-9-]+`，新增 `RELEASE: v\d+\.\d+(\.\d+)?`，RELEASE `codePatternKey` 由 `ITER` 改为 `RELEASE`（K5）。
- `contracts/readability/standard.json`：新增 `genericFillerPatterns`（含模板渲染出的填写指引句式），使 `DOC-FILLER-ZERO` 能真正命中未填写的模板文档（K4）。
- `contracts/security/p0-overrides.json`：去掉项目专属合规表述，改为通用红线并指向 `.sdlc/constitution.yaml`（K11）；kit `governance-seeds/constitution.yaml.template` 补 3 条项目专属 P0 红线种子。
- `contracts/roles/*`、`contracts/workflow/phases.json`、`contracts/grilling/questions.json`、`contracts/docs/section-specs.json`、`contracts/conventions/status-machines.json`、`contracts/api/openapi-baseline.yaml`、`contracts/cards/semantic-execution-security.json`、`contracts/cards.generated.json`：签发人注册表口径统一为 `.sdlc/actors.yaml`，其余为 v3 口径同步。
- `tools/codegen/generate.mjs`、`tools/codegen/lib/{rule-cards-meta,skills-md,templates}.mjs`、`tools/codegen/check-consistency.mjs`：AGENTS 托管块与 kit 文档改为 v3.0 实际签名（K2）；`templates.mjs` 新增 `opts.fillGuidance`；`check-consistency.mjs` 的 `allowedRuleIds` 纳入 `processRules`。

#### 门禁引擎源码（tools/gate/src）

- `cli.ts`：`review-submit` 移除 `--target` / `--rubric-file` 旧兼容参数（未知参数 fail-closed exit 2）；help 文案同步真实签名。
- `contracts.ts`：`RULE_MAP` 扩为 `rules` / `e2eRules` / `processRules` 三层并新增 `RULE_COUNTS`（K3）。
- `rules/readability.ts`：抽出 `detectFillerHits()`，同时服务 `scoreReadability()` 与 `runReadabilityRules()`（K4）。
- `review-orchestrator.ts` + `review.ts`：写送审快照与生成 Critic prompt 前执行 `stripHtmlCommentsKeepCode(stripSelfDefenseSections(...))`，自辩/自评章节与 `<!-- critic-exclude -->` 块不再进入送审材料（K6）。
- `doc-model.ts`：`exists()` 由 `readFile() !== null` 改为 `stat` 判存在（性能）。
- `engine.ts`：删除 `LINT_ONLY_RULES` / `mergedRows` 死代码（可维护性）。
- `migrate.ts`：`--to v3` 仍 `executable=false`、`--write` fail-closed（writer 延后 v3.1）。

#### 脚本、测试与 CI

- 新增 `scripts/check-rule-registry.mjs`（规则登记完整性门禁）、`scripts/sync-kit-contracts.mjs`（kit 契约镜像同步/校验）、`tools/gate/test/v3-hardening.test.mjs`（初始 6 项 v3 加固回归）。
- `scripts/verify-all.mjs`：新增 `rule-registry`、`kit-contracts-sync`（check 模式）两步。
- `scripts/verify-supply-chain.mjs`：清理过期注释与变量名，版本断言改为 `3.0.0`。
- `scripts/verify-kit.ps1`：跨平台修复（硬编码 Windows 反斜杠路径字面量改为正斜杠 + `[System.IO.Path]::DirectorySeparatorChar`）。
- `scripts/rehearse-v3-migration.mjs`：从 `contracts/meta.json` 读版本写沙箱 lock，报告增加 `packVersion`。
- `tools/gate/test/helpers/fixtures.mjs`：v3 夹具适配。
- `.github/workflows/ci.yml`：新增契约强制 / 规则登记 / kit 镜像步骤、评测顺序调整、删除入库评测报告 + 报告新鲜度校验、独立 report gate；新增 `verify-linux`（ubuntu-latest）跨平台 job；两个 job 在 `npm ci` 前执行 `npm config set replace-registry-host always`。
- `.gitlab-ci.yml`：同步新增两个静态步骤、调整顺序、删除旧报告与新鲜度校验。

#### 依赖与构建

- `tools/gate/package-lock.json`：修复 3 个指向 registry 上不存在版本的条目（`ms@2.1.5` → `2.1.3`；`mdast-util-gfm-autolink-literal@2.1.5` → `2.1.2`；`micromark-extension-gfm-table@2.1.5` → `2.1.2`），并把 `debug@4.4.3` 的 `ms` 依赖范围由 `^2.1.5` 修正为 registry 真实的 `^2.1.3`。详见 §2.3。
- `tools/gate/src.sha256` 与 kit bundle 随重建更新。

#### 技能定义与文档

- 16 个技能 `SKILL.md` 由 codegen 重生成（v3.0.0 版本与 v3 评审链/签发人口径），kit 侧 27 个契约副本、AGENTS.md、README、ownership-matrix、traceability-matrix、release-management-standard、secure-development-standard、模板与 `install-kit.ps1` 同步。
- `README.md`、`docs/README.md`、`CHANGELOG.md`、`CONTRIBUTING.md`、`docs/migration/v2.1-to-v3.0.md`、`docs/user-guide/{cli-reference,adoption-boundaries,pilot-evidence-archive}.md`、`docs/design/sdlc-skills-detailed-design-and-usage-guide.md` 同步 v3.0.0 版本、破坏性变更、真实 CLI 签名与迁移步骤。

### 1.2 本轮评审整改补充（2026-12-25，七轮整改，当前工作区未提交）

> 第一至六轮为当时历史整改记录，部分口径/数字（如 `next_action`、G5 严格模式/legacy 边界、JUnit 解析口径、路径引用解析、测试数/哈希/diff 统计、旧截断/笔误等）已被后续轮次修正；最终以第七轮（终审收尾）条目及 §2.1 当前实测为准，历史条目保留原貌。

#### 第一轮整改（初评）

- **A. 核心代码 / 契约 / 测试**
  - `contracts/roles/permissions.json#protectedPaths`、`tools/gate/src/rules/exec.ts`：受保护路径纳入 `.sdlc/mcp-trust.json`、`.sdlc/cache/mcp/**`、`.sdlc/roles.yaml`、`.sdlc/exceptions/**`；例外记录不再按 newFile 直接豁免 scope，须通过验签校验。
  - `tools/gate/src/approval-signature.ts`：`verifyWithGpg` 使用临时 `GNUPGHOME` 导入登记 `publicKey` 并仅在其中验签（其他 keyring 不参与）。
  - `tools/gate/src/exceptions.ts`、`api.ts`：strict 例外强制 `kind: human` R10 + 非占位公钥 + `--signature`，自动生成补偿 TASK（`TASK-EX-<NN>-<NN>` 于 `docs/tasks/ex/`）并通过 lint。
  - `tools/gate/src/doc-model.ts`、`rules/workflow.ts`、`engine.ts`、`contracts/security/p0-overrides.json`：新增统一 `validateConstitution`，G0/preflight/G2–G4 校验文件存在/结构/非占位/无模板指令。
  - `tools/gate/src/rules/trace.ts`、`engine.ts`、`cli.ts`：`lint --junit` 真实校验缺失/目录/空/不可解析/无 testcase/失败或跳过。
  - `tools/gate/src/metrics/rework.ts`、`cli.ts`：`rework-baseline` 强校验 `source === 'measured'`、`r∈(0,1]`、`h`/`w`/`commit` 格式。
  - `tools/gate/src/review-orchestrator.ts`、`review.ts`：`review-self`/`approve` 同步 `state.json`（`self_reviewed`/`approved`），TC accept 后锁定 `reviewed`。
  - `scripts/check-rule-registry.mjs`：补 `pushOn` 扫描，引擎发射 78 → 83；`scripts/sync-kit-contracts.mjs` 纳入 `verify-all`。
  - 测试：`tools/gate/test/{v21,v3-hardening,rework,workflow}.test.mjs`、`helpers/rule-battery.mjs` 补齐 A1–A10 正反例。
- **B. 文档 / 生成器 / 知识库**
  - `tools/codegen/lib/skills-md.mjs`、`generate.mjs` 及 16 个 `SKILL.md`、kit AGENTS 托管块：补齐 strict 参数、非签发类型流程、校验值 12 位切片组、MCP 缓存路径与信任根、Constitution 边界。
  - `README.md`、`adapters/README.md`、`docs/user-guide/*`、角色手册、`docs/migration/*`、设计指南：修正旧口径残留。
  - kit 文档/模板与示例、`CONTRIBUTING.md`、`evals/README.md`、`docs/README.md` 同步。
- **C. 证据 / 脚本 / 报告**
  - 修复 `run-simulated-evals.mjs`、`run-runner-equivalence.mjs`、`rehearse-v3-migration.mjs`；刷新 `evals/reports/*` 与 `evals/fixtures/*`；更新本报告与 CHANGELOG。

#### 第二轮独立复评整改（代码/契约由 Agent D，文档/生成器/验证收尾由 Agent E）

- **D1. exec scope 变更集完整收集**：`tools/gate/src/rules/exec.ts` 解析 git rename/copy 的源+目标双侧路径；无论默认、`--base` 还是 `--files` 都合并工作区改动与未跟踪文件（`--base` 额外做基线 diff，`--files` 不再遮蔽其他越界或受保护改动），保留工具产物/审计/治理种子豁免；新增回归测试（git mv 受保护文件、`--base` 未跟踪 `.sdlc/mcp-trust.json`/越界、`--files` 隐藏改动）。
- **D2. 例外记录安全模型统一**：新增 `tools/gate/src/exception-core.ts`；编号统一契约 `EX-YYYY-NNN`，记录 `.sdlc/exceptions/<id>.json`，签名载荷 `SDLC-EXCEPTION-v2` + 排序键规范化 JSON 一行绑定全部控制字段（id/target/`file_sha256`/补偿任务(_code)/`emergency_type`/期限/登记人/角色/`created_at`/`allow_effective`/`status`）；`exception-payload` 支持 `--id/--task-code/--created-at/--type/--allow-effective`，`exception create` 必须显式传与签名一致的 `--id/--task-code/--created-at`；strict 与 legacy 均要求登记 human R10 + 非占位公钥 + 有效签名；目标内容变化（`computeContentHash !== file_sha256`）、篡改字段/status、补偿任务路径不符或缺失/绑定不符即失效；自动生成 `docs/tasks/ex/ex-task-<NN>-<NN>-compensating-review.md`（`TASK-EX-<NN>-<NN>`）在目标 draft/reviewed/effective 时均通过 `lint --path` 与 `docpack verify --path`（新增 `R2-EXCEPTION-COMPENSATION-ONLY`：只有通过完整校验且 task 路径/code 精确匹配的补偿 TASK 才豁免 target 的 effective 要求）；`isExceptionValid` 同时兼容 legacy `docs/00-governance/exceptions.md`（仅新格式 ID，旧的日期拼接式编号被拒）。
- **D3. G5 DELIVERY 防伪造**：新增 `tools/gate/src/review-chain.ts#validateOrchestratedState`，G5 复用完整评审链校验（`state.json` target/状态 `awaiting_human_review`、`accepted.outcome=accept` 与目标哈希、`result-rN.json` 的 `computed_outcome=accept`/`target_hash`/`request_id`/`prompt_sha256`、`request-rN.json` 的 `request_id`/`round`/`target_hash`/`prompt_sha256`/`prompt_path`、`prompt-rN.md` 实际 sha256、`review-card.md` 必须位于 `.sdlc/reviews/<key>/` 且 `card_sha256`/`card_target_hash` 匹配）；伪造 state/README 卡、篡改 card/result/state/prompt 均失败。
- **D4. 评审状态机与 review-status**：`review-self` 仅 0 error 写 `self_reviewed`，失败写 `self_review_failed`（`review-status` → `revise_then_review_self`）；`review-status` 按类型返回 `next_action`（DELIVERY accept → `generate_review_card`、review-card 后 → `human_mr_review_and_merge`；TC → `completed`；BUG → `mr_review_and_merge`；CR → `cr_closure`）；`approve` 仍拒绝全部非签发类型；`submitInternal` accept 文案按类型区分；`review.json#states` 新增 `self_review_failed`；CLI help 修正 `awaiting_human_review`。
- **D5. TC docpack verify / G3 锁定**：`docpack.ts` 上游解析支持 codeMap、`§2` 定位/相对路径/文件名（无 code 的 TC 可按文件名/相对路径/定位解析；`TC-…` 编号可定位含该编号的 TC）；TC 上游仅接受 `reviewed`（兼容 `locked`），draft/in_review 报 `TASK-UPSTREAM-NOT-EFFECTIVE`；`stage-check G3` 的 TC 同样只接受 `reviewed`/`locked`（不再接受 `in_review`）。
- **D6. lint --junit / provenance**：CLI 值参数缺值统一 exit 2（`GATE-ARGS-UNKNOWN`，含 `--junit`/`--commit`）；`lint --junit` 在 `--require-provenance`/`--require-ci`/`--commit` 任一存在时校验 provenance（`requireCi` 默认 true；单独传 `--commit` 也要求 XML `ci=true` 且 commit 匹配，缺失/错误报 `TRACE-*`）。
- **D7. validateConstitution 误杀修复**：合法原则含 `（例：…）` 或 `<IE11>` 不再误判为占位；只拒整值占位 token（`<项目名>`、`___`、`TODO`/`TBD`/`FIXME` 等）与模板指令（`按本项目实际要求填写`/`替换为`/`请填写`/`待填写`/`replace-with` 等）。
- **D8. 新增测试与契约**：新增 `tools/gate/test/round2-remediation.test.mjs`（9 个顶层测试）并把测试文件数增至 11；`contracts/conventions/status-machines.json`（exception requiredFields 增至实际字段含 `allow_effective`；actor fields 补 `kind/skills/signer_for/source`）、`contracts/review/review.json`（+`self_review_failed`）与 kit 镜像同步（`permissions.json` 等既有字段无破坏性变更）；全量测试 **138 项 / 137 pass / 0 fail / 1 skip（GPG）**（第二轮时点；第三轮后为 12 个测试文件 / 146 项）。
- **E1. 文档 / 生成器同步（Agent E）**：
  - 例外：R10 角色手册示例改用 `docs/00-governance/changes/cr-20261225-001-xxx.md`、`EX-2026-001`/`TASK-EX-01-01` 与显式 `--id/--task-code/--created-at/--allow-effective`；`cli-reference`、设计指南、kit `README.md`/`docs/README.md`、kit `ssot-rules.md` §3.7 同步新 ID、`SDLC-EXCEPTION-v2` 载荷、失效条件、补偿任务 lint+docpack 双通过、legacy `exceptions.md` 兼容口径。
  - G5：quickstart、R6/R7/R10 手册、设计指南（`context build`/`context complete` 拆分行）、kit `README.md`/`docs/README.md`、AGENTS 托管块与生成器 `sdlc-implement` SKILL 补齐 `context complete --run <IMPL_RUN_ID> [--artifact <路径>]` 与 JUnit 必须归档 `.sdlc/evidence/*.xml`（`stage-check G5/G6` 只扫描该目录），注明 G5 DELIVERY 的完整链哈希绑定与已完成 R6 Run Lease。
  - 新建 TASK 流程：`skills-md.mjs` 的 `sdlc-to-tasks` context build 示例改 `--feature <FEAT编号>`（不再 `--task <TASK编号>`），注明 `--task` 仅用于修订已有 TASK，先生成保存 TASK 文件再 `docpack build/verify`；16 个 `SKILL.md` 与 kit AGENTS 托管块由 `generate.mjs` 重生成；quickstart/R6 手册/设计指南/kit README 同步。
  - 评审与 CLI 行为：cli-reference、quickstart、roles-and-review、kit README/docs README 同步 `self_review_failed`、非签发类型 `next_action`、`approve` 拒绝非签发、`lint --junit` 缺值 exit 2 与 `--commit` 单独触发 provenance、`validateConstitution` 不误杀合法 `（例：`/`<IE11>`、exec scope rename 双侧/untracked/`--files` 不遮蔽。
  - 模板：`sdlc-install/assets/kit/docs/00-governance/templates/review-prompt.md` 重写为与 `contracts/review/review.json#criticResultSchema` + `buildPrompt` 一致的契约参考说明（`critic-result/v2.1` 字段、12 维 0–4 `rubric_scores`、6 语义 Rubric `items`、双轴、`isolation_attestation` 4 项、`human_attestation` 与 `--actor`/`--role` 要求、非签发类型流转；移除旧快照哈希字段与旧拼写状态名）；`docs/migration/v2-to-v2.1.md` 注明模板为契约参考，实际 Prompt 由 `review-prepare` 的 `buildPrompt` 生成 `.sdlc/reviews/<key>/prompt-rN.md`。
  - MCP 信任根：`ssot-rules.md` §3.6 补可实施 schema（`.sdlc/mcp-trust.json` `keys.<key_id>.{publicKeyPem, algorithm?}`、metadata 8 字段、`source_uri===loc`、`content_sha256` 可带 `sha256:` 前缀、TTL 1..604800s、去 `signature` 后递归排序无空格 canonical JSON UTF-8、base64 Ed25519 默认 / `algorithm:"rsa-sha256"`、完整示例），kit README/AGENTS/docs README 回链。
  - 其他：`install-kit.ps1` 的 :20/:436/:580/:581 宣告改为 16 类需 `approve` 走 `review-self → review-prepare → 独立 Critic → review-submit → review-card → 真人 approve`，DELIVERY 走编排链+review-card+MR，TC accept 锁定 `reviewed`，BUG/CR 不走 `approve`；kit `docs/README.md` 修正不存在的旧技能名（改为 `sdlc-gate.cjs docpack build/refresh`、`sdlc-to-testing`/`sdlc-test-execution`）；`implementation-guide.md`/`domain-guide.md` CR 未结清枚举改为完整口径；CHANGELOG 历史“引擎发射 78”加时点标注；CONTRIBUTING 测试文件数 10→11；本报告引用 `§1.7`→`§1.2`；全仓清理旧残留（旧状态拼写、旧快照哈希字段、旧 CR 示例路径、旧角色启动字段名、旧例外载荷示例等）。
  - 变异修复（只补测试、不改源码）：首轮 `mutation` 发现 D 新增 `docpack.ts:755-758` 3 个 P0 分支存活（`TASK-UPSTREAM-NOT-EFFECTIVE`，146/149、P0 114/117）；在 `tools/gate/test/helpers/rule-battery.mjs` 为 `TASK-UPSTREAM-NOT-EFFECTIVE` 补正例（reviewed TC 上游、合法例外补偿 TASK 引用 draft 目标）与反例（draft TC 未被 reviewed 锁定），复跑恢复 **149/149（100%）、P0 117/117、38/38 KILL-ALL、invalid 0**。
- 行尾：5 个第一轮遗留 CRLF 工作副本（kit 示例任务卡与 sdlc-to-api/database/tech-design/uiux domain-guide）统一为 LF；`git diff --check` 无 warning。

#### 第三轮复评整改（Agent F 核心代码/契约/测试 + Agent E2 文档/生成器/报告/证据）

- **F1 strict 例外禁用 legacy + 受保护**：`contracts/roles/permissions.json#protectedPaths` 与 kit 镜像加入 `docs/00-governance/exceptions.md`；`isExceptionValid`（`tools/gate/src/doc-model.ts`）在 strict 模式仅认 `.sdlc/exceptions/<id>.json`，legacy md 仅显式 `strict:false`+`strict_reason` 兼容且严格校验（状态仅 `有效`/`active`、真实合法日历到期日、批准人/登记人非空非占位非角色码、`allow_effective` 严格为 `true`/`TRUE`/`是`，拒绝 `待确认`/`已关闭`/`9999-99-99`/角色码等）；`exec scope` 拦截改写受保护 md。
- **F2 人类签名终审卡（防伪 G5/TC）**：`tools/gate/src/review-chain.ts` 新增 `validateOrchestratedState({ requireHumanCardSignature, docAuthor })`（新增 `SDLC-REVIEW-CARD-v1`/`review-card-signature/v1`）；`review-orchestrator.ts` 新增 `review-card-payload`（要求有效 accepted 链 + 已生成终审卡且哈希一致，输出 canonical 载荷绑定 file/target_hash/card_sha256/request_id/round/prompt_sha256/result_sha256/signer/signer_name/role/date）与 `review-card-sign`（非作者 active `kind:human`/角色/非占位公钥/验签，写 `state.human_signature` 不改 `card_sha256`，失败零写盘，Agent 环境 strict/legacy 均拒 `APPROVAL-AGENT-FORBIDDEN`）；`submitInternal` 对所有类型 accept 后停 `independent_review_passed`，仅 `review-card-sign` 成功后 TC/BUG 写 `status=reviewed`（DELIVERY/CR 不改 status）；G5 要求 DELIVERY 有效链 + 人类签名卡验签；strict 模式 G3（TC）/lint（TC/BUG）/docpack（引用 TC）校验签名卡链（手改 reviewed/复制 state/替换卡或 result/重放旧签名均拒），显式 legacy 仅按历史状态兼容不做机器验签；`review-status` 返回 `next_action`（`generate_review_card`/`sign_review_card`/`human_sign_or_reject`/`human_mr_review_and_merge`/`completed`/`mr_review_and_merge`/`cr_closure`）与 `human_signature_valid`。（第四轮更正：accepted 未生成卡时签发型返回 `human_final_review_and_approve`、非签发型返回 `generate_review_card`；G5 DELIVERY 终审卡校验在 strict 与 legacy 均强制；显式 legacy 仅 G3/lint/docpack 对 TC/BUG 上游按历史状态兼容、不做机器验签；重新生成终审卡改变 `card_sha256` 使旧签名失效。）
- **F3 legacy 例外 create 也拒 Agent 环境**：`exceptions.ts#createException` 的 `detectProjectAgentSigningEnvironment()`（读取 `.sdlc/config.yaml#agent_env_vars` 追加变量）移出 strict 分支，strict/legacy 写盘前均返回 `EXCEPTION-AGENT-FORBIDDEN` 且零写盘。
- **F4 `exec --base` 状态码解析**：`rules/exec.ts` 读取 git diff 的 `name-status -z` 与 rename 检测：A 新路径与 R/C 目标路径按 `newFile=true`、R/C 源路径与 M/D 保持已跟踪；新增已提交合法工具产物不误报，已跟踪修改/删除/rename 源仍拦截；`--files` 仍合并工作区改动。
- **F5 Constitution 不误杀实质句**：`isConstitutionPlaceholderValue` 只拒整值占位 token/短语与模板指令 `按本项目实际要求填写`；实质句出现 `TODO`/`FIXME`/`替换为`/`请填写`/`TBD` 不误杀（4 个正例通过），非法 project/principles 仍拒。
- **F6 TC 编号引用校验**：`docpack.resolveUpstreamDoc` 对 `TC-<域>-NN-NNN` 编号型引用经路径回退解析时，须目标 TC raw 严格词边界包含该编号，否则 `TASK-UPSTREAM-NOT-EFFECTIVE`（`TC-AUTH-01-001` 不匹配 `TC-AUTH-01-0010`）。
- **F7 补偿任务内容哈希绑定**：例外记录固定 `schema_version=exception/v2.1`、新增 `compensating_task_sha256`（由 `prepareExceptionFields` 确定性构建补偿 TASK 并经 `docpack refresh` 后取任务字节 SHA-256，`exception-payload` 与 `create` 共用同一构建结果；`create` 落盘校验实际哈希）；`validateExceptionRecord`/`isExceptionValid`/`verifyExceptions`/`exec scope` 重算任务内容哈希，篡改任务正文/状态/变更记录或 refresh 改写任务字节均使旧例外失效；`contracts/conventions/status-machines.json#exception.requiredFields` 与 kit 镜像同步。
- **F8 JUnit XML 引号感知**：`rules/trace.ts#checkWellFormedXml`/`parseJUnitXml` 允许属性值内合法 `>`/`<`（如 `name="x > 0"`），仍拒未闭合/错配/非法根/坏属性。
- **测试**：新增 `tools/gate/test/round3-remediation.test.mjs`（8 个顶层测试）；`round2-remediation.test.mjs` 实际 9 个顶层测试；测试文件 12 个。
- **E2 文档/生成器/证据同步（Agent E2）**：
  - 生成器：`tools/codegen/lib/skills-md.mjs`（§5/§6 评审链、TC/BUG/CR 人类签名终审卡与状态口径、状态行、压缩 SKILL 文案确保 16 个 `<6144B`，最大 6125B）、`tools/codegen/generate.mjs`（AGENTS 托管块：非签发类型签名链/next_action、G5 人类签名卡、exec `--base` 状态码与受保护 `exceptions.md`、`lint --junit` 引号属性、Constitution 新占位口径）；重生成 16 个 `SKILL.md`、kit `AGENTS.md` 托管块与 59 个生成产物，`--check` 零漂移。
  - 指南/手册：`docs/user-guide/{quickstart,cli-reference,roles-and-review-v2.1,role-bundles-and-demo}.md`、角色手册 `R6-implementation.md`/`R7-testing.md`/`R10-governance.md`（合法 TASK 示例 `docs/tasks/auth-task-02-01-freeze.md` ↔ code `TASK-AUTH-02-01`）、`docs/design/sdlc-skills-detailed-design-and-usage-guide.md`、`README.md`、`adapters/README.md`、`CONTRIBUTING.md`（测试文件 12、当前 146 tests）、`sdlc-implement/references/implementation-guide.md`、`sdlc-to-tasks/references/domain-guide.md`。
  - kit 文档：`sdlc-install/assets/kit/{README.md,docs/README.md(v0.11),docs/00-governance/ssot-rules.md(v0.9,§3.3/§3.7),docs/00-governance/templates/review-prompt.md,AGENTS.md 静态区,docs/examples/card-feat-01-task-01-freeze-api.md}`、`sdlc-install/scripts/install-kit.ps1` 迁移/升级/签发提示文案；未改 §3.6 既有 MCP 信任根规范。
  - 迁移：`docs/migration/v2.1-to-v3.0.md` 增补破坏性变更 #9（非签发人类签名终审卡与 strict reviewed TC/BUG）/#10（strict 禁用 legacy 例外 md、补偿任务内容哈希绑定）；`docs/migration/v2-to-v2.1.md` 加 v3.0 边界指引。
  - 报告/证据：刷新 `evals/reports/{mutation-report,golden-eval-report,v21-eval-report,wp14-v3-rehearsal-report,readability-pilot-simulated,rework-baseline-simulated,pilot-converge-closure,runner-equivalence-report,full-flow-audit}.json` 及对应 fixtures；更新本报告与 `CHANGELOG.md`，保留历史章节原貌。

#### 第四轮独立复评整改（Agent F4 核心代码/契约/测试 + Agent E4 文档/生成器/报告/证据）

- **F4-R1 大小写不敏感路径匹配（复审2-1）**：`rules/exec.ts` 的 `globToRegex` 统一 `iu`；`isProtectedGovernancePath`/`isToolArtifactPath`/`isGateInternalLedgerPath`/`matchAnyGlob`/`scopeGlobOverlapsProtected`/`protectedPathSamples` 及前缀/精确路径比较、`upstreamPaths`、`converge` 本地匹配与 `doc_scope` 检查同步大小写折叠；Windows 临时仓库写 `.sdlc/Actors.yaml`、`--files .sdlc/ACTORS.yaml`、`write_scope` 声明 `.sdlc/Actors.yaml` 均报 `EXEC-SCOPE-GATE`，合法小写路径/glob 不误伤。
- **F4-R2 docpack TC 编号伪造/小写绕过（复审2-2）**：`docpack.ts#resolveUpstreamDoc` 的 `isTcCodeRef` 大小写无关（`/^TC-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{3}$/i`），所有 code 查找分支要求目标 `d.type === 'TC'` 且 `tcIdPresentInRaw(d.raw, cleanRef)` 真实命中（词边界可大小写无关）；非 TC 文档伪造 `code: TC-...` 不返回，小写编号指向不含该编号的 TC 拒绝，真实 reviewed+签名链 TC 通过，`TC-AUTH-01-0010` 边界不匹配；`computeTaskDocpack` TC code 命中过滤同步加固。
- **F4-R3 exec --base 选项注入（复审2-3）**：`resolveCommitRef` 校验 trim 非空、拒绝 `-` 开头选项型值与空白/控制字符，经 `git rev-parse --verify --end-of-options <base>^{commit}` 解析真实 commit，失败 push `EXEC-SCOPE-GATE` fail-closed；`git diff --name-status -z --find-renames` 只接收解析后的 hash（不传原始输入）；`gov-tools.ts#runCheckDiff --base` 复用同一 commit 解析；`--diff-filter=A`/`--`/`--output=x.txt` 等注入值失败且不产生写文件副作用。
- **F4-R4 非 git 且传 `--files` 不 fail-closed（复审2-4）**：删除 `notGitRepo && hasExplicitScope` 豁免；`git status` 失败（非 git/丢失 `.git`/git 不可用）无条件 push `EXEC-SCOPE-GATE`，即使提供 `--files`/`--base` 也拒绝；无 `.git` 临时项目 `--files` 隐藏受保护/越界改动同样 exit 1。
- **F4-R5 `exception-payload` 也拒 Agent 环境（复审1-1/2-5）**：`exceptions.ts#prepareExceptionFields` 入口调用 `detectProjectAgentSigningEnvironment(repoRoot)`（含 `.sdlc/config.yaml#agent_env_vars` 追加变量），strict/legacy 均返回 `EXCEPTION-AGENT-FORBIDDEN`、exit 1 且零写盘；正常人类环境可生成 payload 并完成 create。
- **F4-R6 `SDLC-EXCEPTION-v2` 载荷键 `file`→`target`（复审1-3）**：`exception-core.ts#buildExceptionPayload` canonical JSON 改规范键 `target`（不含 `file`），与契约/文档一致；payload→create 验签闭环通过。
- **F4-R7 JUnit provenance 引号感知（复审2-6）**：`rules/trace.ts#parseJUnitProvenance` 复用 `findTagEnd` + 通用属性解析（支持 testsuite/testsuites/property、单双引号、值内合法 `>`/`<` 不截断），保持字段优先级与 fail-closed；`<testsuite name="x > 0" commit="<sha>" ci="true">` 与 `<property name="commit" value="a > b"/>` 正确解析，原负例仍拒。
- **F4-R8 JUnit 命名空间前缀 failure/error/skipped（复审2-7）**：`rules/trace.ts` 与 `rules/evidence.ts` 使用统一 local-name helper（允许 `prefix:`），覆盖 `validateJunitLintEvidence` badTags、`parseJUnitXml` passed（prefixed testsuite/testcase local-name 兼容）、`inspectJunitEvidence` shapeOk；`<j:failure>`/`<ns:skipped>` 报 `TRACE-COVERAGE-JUNIT` 且不列 valid。
- **F4-R9 终审卡重生成使旧签名失效（复审2-8）**：`review-orchestrator.ts#generateReviewCard` 递增 `state.card_generation` 并写入卡正文可读行（≤120 行，不改 payload 字段），重生成改变 `card_sha256` 并使旧 `human_signature` 清理/失效；DELIVERY/CR 与 TC/BUG 同样成立；把旧签名注入新卡链经 `validateOrchestratedState(requireHumanCardSignature:true)` 失败，重新 payload/sign 后通过。
- **F4-R10 `normalizeReadability` 严格整数与矛盾校验（复审1-6）**：`score` 必须为 0–4 整数（小数/越界/非数报错）；`passed=true` 但分数非法或 `<3` 必须报错（不得以高总分掩盖），`score>=3` 且 `passed=true` 才通过；低分 `passed=true` 与 3.5 分构造用例均拒绝，合法整数全通过。
- **F4 测试**：`tools/gate/test/round3-remediation.test.mjs` 由 8 个顶层测试增至 **16 个**（新增 R4-F1..R4-F10 共 8 个回归）；`round2-remediation.test.mjs` 9 个顶层测试；测试文件 12 个；全量 **154 tests / 153 pass / 0 fail / 1 skip（GPG 无环境）**。
- **E4 文档/生成器/报告/证据同步（Agent E4）**：
  - 生成器：`tools/codegen/lib/skills-md.mjs` 修复非交付物技能（sdlc-governance/sdlc-grilling/sdlc-install）死引用 §6 并改 CR 状态机引用为 §4；`tools/codegen/generate.mjs` AGENTS 托管块同步 next_action 双分支、G5 全模式/legacy 边界、exec 大小写/--base/非 git、JUnit 命名空间/引号感知、终审卡重生成失效；写模式重生成 59 产物（5 个更新文件），`--check` 零漂移；16 SKILL 均 <6144B（最大 6125B），`§N` 交叉引用扫描仅剩 `sdlc-to-tasks` 的需读章节选择器示例（属规范允许）。
  - 文档：`quickstart.md`/`cli-reference.md`/`roles-and-review-v2.1.md`/`role-bundles-and-demo.md`/`adoption-boundaries.md`/设计指南（`1.7MB`→约 1.9MB（1,892,208 bytes）、`78 断言`→82、review-status/exec/JUnit/G5）、`README.md`/`adapters/README.md`/`CONTRIBUTING.md`（154 tests）、R6/R7/R10 手册、两份迁移文档、kit `README.md`/`docs/README.md`（v0.12）/`ssot-rules.md`（v0.10，§3.3）/`templates/review-prompt.md`/`AGENTS.md` 静态修订行、`install-kit.ps1` 流程宣告统一口径。
  - 报告/证据：刷新 `evals/reports/{mutation-report,golden-eval-report,v21-eval-report,wp14-v3-rehearsal-report,readability-pilot-simulated,rework-baseline-simulated,pilot-converge-closure,runner-equivalence-report,full-flow-audit}.json` 及对应 fixtures；更新本报告与 `CHANGELOG.md`，保留历史章节。

#### 第五轮收尾整改（Agent F5 核心代码/测试 + Agent E5 文档/生成器/报告/证据）

- **F5-R1 `exec`/`converge` 路径 `.trim()` 绕过（高）**：`rules/exec.ts#addChanged`/`recordDiscoveredPath` 不再 trim 或去引号，保留 Git `-z` 原始路径字节（含首尾空白/控制字符）；`rules/workflow.ts#convergeCheck` 改为 `git status --porcelain=v1 -z --untracked-files=all` 解析 rename 新路径/未跟踪文件并保留真实路径；首尾空白路径不能通过 trim 匹配写域或绕过受保护/越界检查，合法路径不误伤（回归 R5-F1）。
- **F5-R2 docpack TC 引用上游判定与切片来源分叉（高）**：`docpack.ts` 抽 `resolveTcDocForRef`/`tcDocMatchesId`，`computeTaskDocpack` 与 `resolveUpstreamDoc` 共用同一真实 TC 解析；TC 编号引用只接受真实 `type=TC` 且 raw 严格词边界包含该编号的文档，显式定位指向非 TC/不匹配文件或伪造编号 fail-closed，不从任意含 frontmatter 文件取切片或嵌入伪造内容；无定位时回退真实 TC 查找（回归 R5-F2）。
- **F5-R3 JUnit 非标准 QName 坏标签（中）**：`trace.ts`/`evidence.ts` 按 local-name（`lastIndexOf(':')` 之后）识别 failure/error/skipped，支持任意数量/前导冒号 QName（如 `<a:b:failure>`/`<:failure>`/`<a:b:skipped>`/`<a:b:error>`）；`parseJUnitXml` localName 同步；测试覆盖绕过 XML 均 passed=false、`lint --junit` 报 `TRACE-COVERAGE-JUNIT`、`inspectJunitEvidence` 不列 valid。
- **F5-R4 `inspectJunitEvidence` 结构 fail-open（中）**：新增共享 `validateJunitEvidenceXml`（良构 XML + 根 testsuite/testsuites + 实际解析 ≥1 testcase + 无 failure/error/skipped 坏标签且全部 passed），`inspectJunitEvidence` 改用共享校验；注释/属性中伪 testcase、未闭合 XML、非法根、空 suite 不列 valid，合法标准 JUnit 通过（回归 R5-F3-F4）。
- **F5-R5 `normalizeReadability` 非 number 类型绕过（低）**：`score` 先判 `typeof === 'number'` 再校验 `Number.isInteger` 与 0–4，`true`/`[4]`/`"4"`/`null` 拒绝；保留低分/非法分数 `passed=true` 与高分 `passed!=true` 矛盾报错（回归 R5-F5）。
- **F5-R6 CLI help 文案（低）**：`cli.ts` 的 `converge` help 改为 `--file <TASK> [--files a,b]`；`exception-payload` help 补 `--type <emergency_type>` 与 `--json`；重建 bundle 与 `src.sha256`；`cli-reference` 与 help 一致且 V21-F12 参数白名单测试通过。
- **F5-R7 `check-diff --base` 防御一致性（低）**：`gov-tools.ts#runCheckDiff` 只要传 `--base`（即使同时传 `--files`）也先调用 `resolveCommitRef` 校验，非法/选项型 base fail-closed exit 2 `GATE-ENV-UNRECOGNIZED`，不改变无 base 行为。
- **F5 测试**：`tools/gate/test/round3-remediation.test.mjs` 新增 R5-F1/R5-F2/R5-F3-F4/R5-F5 4 个顶层测试（16→20）；`round2-remediation.test.mjs` 9 个顶层测试；测试文件 12 个；全量 **158 tests / 157 pass / 0 fail / 1 skip（GPG 无环境）**。
- **E5 文档/生成器/报告同步（Agent E5）**：
  - 生成器：`tools/codegen/lib/skills-md.mjs` CR 自检命令改为可执行 `exec branch --branch <当前分支名>`；`tools/codegen/generate.mjs` AGENTS 托管块同步路径真实空白/大小写、docpack TC 同源解析、JUnit 任意 QName 与良构+实际 testcase、`converge --file`/`exception-payload --type`/`check-diff --base`；写模式重生成 59 产物（2 个更新：`sdlc-change-request/SKILL.md`、kit `AGENTS.md`），`--check` 零漂移；16 SKILL 均 <6144B（最大 6125B）；扫描 16 SKILL 章节引用与可执行命令仅剩 `sdlc-to-tasks` 需读章节选择器示例。
  - CLI/文档：`cli-reference.md` 修正 `--all`（`check --all`/`trace --all`/`matrix --all` 含 exec；`lint --all` 仅 lint+trace，exec 由 `exec preflight` 独立执行），补 `pre-release`、`review-pack`、`sync-standards`、`check-diff`、`matrix`、`exec command` 行/用法/参数及 F5 新行为，`docs/README.md`/`README.md` 的“全部命令”改为“常用命令 + `--help`”准确表述；kit `ownership-matrix.md` v0.9 补 TC/BUG 非签发例外（上游锁定态 `reviewed`/`locked`，TC 永不 `effective`，非签发不走 `approve` 的 effective 状态机）；kit `docs/README.md` v0.13、`ssot-rules.md` v0.11、kit `README.md`、`review-prompt.md`（JSON number 整数）、设计指南（bundle 约 1.9MB / 1,895,915 bytes；JUnit/TC/路径/`--all`）、quickstart、R6/R7/R10、adapters、两份迁移文档同步 F5 行为；不夸大 JUnit 自报边界、G5 全模式/legacy 边界与 R15 本地信任边界。
  - 报告/证据：刷新 `evals/reports/{mutation-report,golden-eval-report,v21-eval-report,wp14-v3-rehearsal-report,readability-pilot-simulated,rework-baseline-simulated,pilot-converge-closure,runner-equivalence-report,full-flow-audit}.json` 及对应 fixtures；CHANGELOG 第一至四轮加历史时点注记并新增第五轮条目；保留历史章节。

#### 第六轮终审收尾整改（Agent F6 核心代码/测试 + Agent E6 文档/生成器/报告/证据）

- **F6-R1 docpack 路径型/code型引用统一权威解析（高）**：`docpack.ts` 新增 `resolveUpstreamTarget`/`resolveGovernedPathDoc` 统一解析，`computeTaskDocpack` 与 `resolveUpstreamDoc` 共用同一权威结果（切片只来自 `ctx.docs` 内受治理文档，不从任意含 `---` 文件取切片）；`引用的文档`（路径型/code型）、`定位`、link 若同时给出须全部指向同一受治理文档，否则 fail-closed（E1 非 ctx.docs spoof + effective 定位、E2 draft TC + effective MOD 定位、code+loc 错配等均拒绝且不嵌入 spoof）；TC 编号空/`—` 定位不再把纯编号当定位，统一按真实 TC 编号回退（显式定位不匹配仍拒）；`runTaskSliceRule`/verify/lint/build 同口径。
- **F6-R2 JUnit 统一清洗注释/CDATA/PI/DOCTYPE（中）**：`rules/trace.ts` 新增导出 `sanitizeJunitXml`（去注释、CDATA、处理指令 PI/XML 声明、DOCTYPE），供 `junitBadTags`、`parseJUnitXml`、`parseJUnitProvenance`、`validateJunitLintEvidence`、`validateJunitEvidenceXml`/`inspectJunitEvidence` 共用；PI 伪 `<testcase>` 不计实际 testcase（lint 报 `TRACE-COVERAGE-JUNIT`、inspect 不列 valid），合法 CDATA/注释/PI 文本中的 `<failure>` 不误报；真实任意/前导冒号 QName 坏标签仍拒，provenance 仍为 XML 自报字段校验。
- **F6-R3 CLI 路径列表不 trim（低/中）**：`cli.ts#makeHelper` 新增 `rawListVals`（仅按逗号拆分过滤空串，不 trim 项），用于 `--files`（exec/converge/stage-check/check-diff）与 `--path`/`--paths`；CLI 级 `converge --files " src/allowed/evil.ts"` 与尾随空格路径保留真实空白并报越界（exit 1），`exec scope --files` 同口径，正常 `--files src/allowed/ok.ts` 通过。
- **F6-R4 `check-diff` `-z` 支持非 ASCII/空白 docs 路径（低）**：`gov-tools.ts#getGitChangedFiles` 改用 `git diff --name-only -z` / `git ls-files --others --exclude-standard -z` 按 NUL 拆分（含 `--base` 的 `${baseSha}...HEAD` 与 base diff），不 trim/不按行/不去引号；非 ASCII/空白路径受治理 docs（如 `docs/notes/中文笔记.md`）不再被静默跳过（incrementalScopeCount 计入并运行门禁）。
- **F6 测试**：`tools/gate/test/round3-remediation.test.mjs` 新增 R6-F1..R6-F4 4 个顶层回归（20→24 个顶层测试），`round2-remediation.test.mjs` 9 个顶层测试；测试文件 12 个；全量 **162 tests / 161 pass / 0 fail / 1 skip（GPG 无环境）**。
- **E6 文档/生成器/报告同步（Agent E6）**：
  - 生成器：`tools/codegen/generate.mjs` AGENTS 托管块同步 F6 行为（docpack 统一权威解析、JUnit 统一清洗、CLI `--files`/`--path`/`--paths` 不 trim、`check-diff -z`、上游状态例外），并同步 `release-management-standard.md` 生成块的发布前上游契约状态；重生成 59 产物（净更新 2 个：kit `AGENTS.md`、kit `docs/standards/release-management-standard.md`），`--check` 零漂移；16 SKILL <6144B（最大 6125B）。
  - 文档：`README.md`/`docs/README.md` 改为“常用/关键参数见 cli-reference；其余命令用 `sdlc-gate --help` 查看（以当前实现为准）”；kit `README.md`、`quickstart.md`、`AGENTS.md` 补任务包上游状态例外（TC `reviewed`/`locked`、严格模式人类签名链、永不 `effective`；仅精确匹配例外补偿 TASK 对 target 豁免 `effective`；BUG 等非签发按契约状态）；`cli-reference.md`（docpack 权威解析、JUnit 清洗、CLI 原始路径、`check-diff -z`/exec/converge）、kit `docs/README.md` v0.14、kit `ssot-rules.md` v0.12、kit `docs/standards/release-management-standard.md`、`review-prompt.md`、设计指南（约 1,895,414 bytes）、R6/R7/R10、adapters 与两份迁移文档同步 F6 行为；不夸大 JUnit 自报边界、G5 全模式/legacy 边界与 R15 本地信任边界。
  - 报告/证据：刷新 `evals/reports/{mutation-report,golden-eval-report,v21-eval-report,wp14-v3-rehearsal-report,readability-pilot-simulated,rework-baseline-simulated,pilot-converge-closure,runner-equivalence-report,full-flow-audit}.json` 及对应 fixtures；CHANGELOG 第一至五轮加历史注记并新增第六轮条目；保留历史章节。

第六轮实测数字、哈希与最终工作区统计见 §2.1、§7；剩余风险（含 strict legacy 边界、本地签名信任边界、GPG skip 等）见 §5。

#### 第七轮终审收尾整改（Agent F7 核心代码/测试 + Agent E7 文档/生成器/报告/证据）

- **F7-R1 JUnit 原始 XML 词法/良构扫描（中）**：`rules/trace.ts` 新增 `scanXmlDocument` 原始 XML 词法/结构扫描替代 F6 的全局 regex 清洗 `sanitizeJunitXml`，`parseJUnitXml`/`junitBadTags`/`parseJUnitProvenance`/`validateJunitLintEvidence`/`validateJunitEvidenceXml`/`inspectJunitEvidence` 共用同一真实标签 token 口径（`api.ts` 导出校验函数）；注释/CDATA/PI/DOCTYPE 仅在合法位置跳过，标签名/属性内出现注释/CDATA/PI/DOCTYPE（splitTagPi/splitTagComment/splitTagCdata/commentInsideSuiteName/splitCloseTagPi 等）直接拒；DOCTYPE 仅允许 prolog 根前一次（重复/后置/未闭合拒），支持根名、外部标识与 `[ ... ]` 内部子集/引号括号平衡（合法 doctypeSubset 通过，hideFailDoctype/hideFailDoctypeTwo 拒）；标签内嵌 token 与非良构 fail-closed；CDATA/注释/PI 文本中的 `<failure>` 不误报、PI 伪 testcase 不计有效，真实任意/前导冒号 QName 坏标签仍拒，provenance 仍 XML 自报字段。
- **F7 测试**：`tools/gate/test/round3-remediation.test.mjs` 新增 `R7-F1-JUNIT-LEXICAL` 1 个顶层回归（24→25 个顶层测试），覆盖 split-tag/注释属性/DOCTYPE 吞标签拒绝、合法 DOCTYPE 内部子集通过、CDATA/注释/PI 文本 failure 不误报并保留 R6-F2 全部用例；`round2-remediation.test.mjs` 9 个顶层测试；测试文件 12 个；全量 **163 tests / 162 pass / 0 fail / 1 skip（GPG 无环境）**。
- **E7 文档/生成器/报告同步（Agent E7）**：
  - 生成器：`tools/codegen/generate.mjs` AGENTS 托管块更新为原始 XML 词法/良构扫描口径（不先全局删标签、标签内/属性内插入即拒、DOCTYPE 仅 prolog 一次且支持内部子集、provenance 自报边界），重生成 59 产物（1 个更新：kit `AGENTS.md` 托管块），`--check` 零漂移；16 SKILL <6144B（最大 6125B）。
  - 文档：`README.md`、`adapters/README.md`、`cli-reference.md`、`quickstart.md`、设计指南（bundle 1,899,673 bytes）、R6/R7/R10、kit `README.md`、kit `docs/README.md` v0.15、`ssot-rules.md` v0.13、`review-prompt.md`、kit `AGENTS.md` 静态修订行 v3.4、两份迁移文档及 `adoption-boundaries.md` 同步 JUnit 原始 XML 词法/良构扫描、标签/属性内插入即拒、DOCTYPE prolog/内部子集、PI/CDATA/注释边界与 provenance 自报边界；`CONTRIBUTING.md` 更新为 163 tests。
  - 报告/证据：刷新 `evals/reports/{mutation-report,golden-eval-report,v21-eval-report,wp14-v3-rehearsal-report,readability-pilot-simulated,rework-baseline-simulated,pilot-converge-closure,runner-equivalence-report,full-flow-audit}.json` 及对应 fixtures；CHANGELOG 第一至六轮加历史时点注记并新增第七轮条目；保留历史章节。

第七轮实测数字、哈希与最终工作区统计见 §2.1、§7；剩余风险（含 strict legacy 边界、本地签名信任边界、GPG skip 等）见 §5。

## 2. 实跑验证结果

### 2.1 当前工作区整改后实测（2026-12-25，Windows 发布机：Node v26.12.1 / PowerShell 7.7.1）

| 命令 / 检查 | 实际结果（退出码） |
| --- | --- |
| `node tools/codegen/generate.mjs` → `--check` | 目标产物 59 个，`--check` 零漂移（exit 0）；16 个 `SKILL.md` 均 <6144B（最大 6125B） |
| `node tools/codegen/check-consistency.mjs` | `ok=true`，`violationCount=0`（exit 0） |
| `node scripts/check-contract-enforcement.mjs` | 字段 34 / 运行时强制 19 / 声明性 15 / 未交代 0（exit 0） |
| `node scripts/check-rule-registry.mjs` | 登记 84 / 引擎发射 83 / 未登记 0；治理脚本自检码 29 仅提示（exit 0，`RULE-REGISTRY OK`） |
| `node scripts/sync-kit-contracts.mjs --check` | 仓库 27 / 一致 27 / 待同步 0（exit 0） |
| `node scripts/verify-dist-src.mjs` | stamp `110a0a53e0a0`（tracked=dist）；bundle `sdlc-gate.cjs:77c50e3225fd`、`sdlc-context.cjs:f3f7489e4fcf`，dist 与 kit 一致（exit 0） |
| `pwsh -NoProfile -File scripts/verify-kit.ps1` | 19 项校验通过（exit 0） |
| `node scripts/verify-supply-chain.mjs` | **ALL PASSED（10/10）**（exit 0；pack=kit=3.0.0、template=v2.1、16 技能 <6144B、38 规则 P0=30/P1=8） |
| `npx tsc --noEmit`（`tools/gate`） | exit 0（TypeScript 严格类型检查通过） |
| `node --test --test-concurrency=1 test/*.test.mjs`（`tools/gate`） | **tests 163 / pass 162 / fail 0 / skipped 1**（GPG 测试因本机无 gpg 跳过；测试文件 12 个，含 `round2-remediation.test.mjs` 9 个顶层测试与 `round3-remediation.test.mjs` 25 个顶层测试，exit 0） |
| `pwsh -NoProfile -File scripts/test-pack.ps1` | **22/22 通过**（exit 0，含中文 Windows/GBK 控制台；生成器/SKILL/kit 文档改动后复跑） |
| `node test/mutation.mjs --out ../../evals/reports/mutation-report.json`（`tools/gate`） | 第七轮整改工作区复跑：总体 **100%（149/149）**、P0 **100%（117/117）**、38/38 规则 KILL-ALL、invalid=0（exit 0，耗时约 194s，刷新入库报告） |
| `node evals/run-golden-eval.mjs` | 14/14 pack 构建成功、契约完成 14/14，证据可观测率 100%，隔离自测 true，金丝雀泄露 false（exit 0，刷新入库报告） |
| `node evals/run-v21-eval.mjs` | **17/17 通过**（exit 0，刷新入库报告） |
| `node scripts/rehearse-v3-migration.mjs` | 7/7 步骤 PASS（exit 0，刷新入库报告） |
| `node scripts/run-simulated-evals.mjs` | readability simulated（docs=30、accuracy=1、time_reduction=0.5、synthetic-only）+ rework simulated（`freeze_refused=true`、`claim=not_supported`、`blockers=1`）PASS（exit 0，刷新入库报告与模拟输入夹具） |
| `node scripts/run-pilot-converge-closure.mjs` | PASS（first_gaps=2，second_ok=true，exit 0，刷新入库报告） |
| `node scripts/run-runner-equivalence.mjs` | PASS（passed=4，failed=0，exit 0，刷新入库报告） |
| `node examples/0to1-demo/run-demo.mjs` | PASS（5 项能力，exit 0） |
| `node examples/0to1-demo/run-full-flow.mjs` | FULL FLOW PASS，**82 项断言**全部通过（exit 0，刷新 `evals/reports/full-flow-audit.json`） |
| `node scripts/run-full-flow-sim.mjs` | FULL FLOW PASS，**82 项断言**全部通过（exit 0，刷新 `evals/reports/full-flow-audit.json`） |
| `node scripts/verify-all.mjs --full` | **14/14 通过**（exit 0；静态检查 + typecheck + tests 163 项（162 pass / 0 fail / 1 skip） + golden 14/14 + v21 17/17 + demo-5 + demo-full-flow 82 断言等） |
| `git diff --check` | 无输出（0 warning）；修改的已跟踪文件均为 LF（无 `w/crlf`） |

当前构建哈希（完整 SHA-256；源码/依赖本轮未再改动，与 F7 完成时一致）：
- `tools/gate/src.sha256`（内容值/`verify-dist-src` stamp）：`110a0a53e0a08406ed6cc76358734006402f653803be7e216de310a93d28679c`（文件自身 sha256 `376580cf0e6716b9cb14dcaefca704df8da0cb08680fc50b6a93e7ad5b326a61`，65 bytes）
- `tools/gate/dist/sdlc-gate.cjs` 与 kit `sdlc-gate.cjs`：`77c50e3225fd6795ef684b9f58e75be567dd90364ef692e4045b95d23df3e676`（1,899,673 bytes）
- `tools/gate/dist/sdlc-context.cjs` 与 kit `sdlc-context.cjs`：`f3f7489e4fcf9008a2f2b13c5749d140a2ca585ac4aa87d91277f6e4a333dd69`（dist 与 kit 副本一致；wrapper 169 bytes）
- `tools/gate/dist/sdlc-lib.cjs`：`6f8e3e66df096aa903baa483935c2f685db0a27e22fa675100e2b584c31565fd`（1,838,249 bytes）
- 测试与环境说明：本机 Node v26.12.1、PowerShell 7.7.1；GPG 测试在本机跳过（无 gpg），未伪造通过；变异报告与评测报告为 2026-12-25 第七轮最终实际输出；`git status --short` / `git diff --shortstat` / 未跟踪清单见 §7。

### 2.2 历史验证记录（初始提交 `3966608` 时，非当前工作区复验）

- 当时 Windows 发布机 `verify-all --full --release` 16/16 通过（记录：120/120 测试、test-pack 22/22、变异 149/149、Golden 14/14、v21 17/17、dist-src stamp `33ae995d9e92`、bundle 前缀 `244e2bda9048`/`f3f7489e4fcf`）；当时依赖锁哈希/报告值仅属历史。
- 当时在 Debian x64（Node v22.24.0、PowerShell 7.4.6）本地完成 `verify-linux` 对应静态/构建/测试验证（120/120 与 Linux↔Windows 字节级一致）；**本轮整改工作区未在真实 Linux/GitHub Hosted Runner 复跑**，需推送后观察 CI 首轮。
- 以上历史数字不用于本轮结论；当前口径以 §2.1 为准。

### 2.3 依赖安装与供应链（历史记录：提交 `3966608` 时；本轮未重跑 `npm ci`）

- 当时对 lockfile 105 个包条目按 registry 元数据逐条核对（版本存在性 + `integrity` + 依赖范围）105/105 通过；`npm ci --prefix tools/gate` 成功（81 包），并验证了 `--registry=https://registry.npmjs.org --replace-registry-host=always` 组合；重建后 bundle 哈希不变。
- 当时 `npm audit` 仅 1 项 moderate（`esbuild <= 0.24.2`，GHSA-67mh-4wv8-2f99，仅影响 `esbuild --serve` 开发服务器），见 §5 R5。
- 七轮整改均未修改 `package.json`/lockfile 依赖版本、未重跑 `npm ci`（第七轮仅 F7 更新源码/测试并重建 bundle，E7 未改源码/契约/测试）；每轮均运行 `verify-supply-chain.mjs` 10/10。

## 3. 初始 v3.0.0（`3966608`）记录的历史遗留修复

1. **依赖安装阻断（阻断级，v2.1.6 起即存在）**：`tools/gate/package-lock.json` 中 3 个条目指向 registry 上不存在的版本（`ms@2.1.5`、`mdast-util-gfm-autolink-literal@2.1.5`、`micromark-extension-gfm-table@2.1.5`；其 `integrity` 实为 2.1.3 / 2.1.2 的哈希，`debug@4.4.3` 的 `ms` 范围被写成 `^2.1.5`，registry 真实为 `^2.1.3`），导致 `npm ci` 在任何干净环境与 CI 必然 `E404` 失败。已按 registry 真实元数据修正并完成全量审计。
2. **`verify-kit.ps1` 跨平台**：脚本内硬编码 Windows 反斜杠路径字面量，在 Linux 上多项校验必然 Fail；已改为正斜杠 + `[System.IO.Path]::DirectorySeparatorChar`，当时 Windows 回归与 Linux 实跑通过。
3. **CLI 文档参数白名单回归**：`V21-F12-CLI-DOC-PARAMS` 要求 `docs/user-guide/cli-reference.md` 中出现的所有 `--参数` 都在 CLI 白名单内；本轮同步修正文案触发失败（未放宽门禁）。
4. **CI 依赖源加固**：两个 CI job 的 `npm ci` 前加 `npm config set replace-registry-host always`。

## 4. 明确延后到 v3.1（v3.0.0 未实现）

- 删除非 strict 回退（`strict: false` + `strict_reason` 逃生口与 `owners.yaml` 回退仍在）。
- legacy 评审链统一/删除（`approve` 仍依赖 v2.1 编排评审状态与 legacy REVIEW 报告绑定）。
- `migrate --to v3 --write` writer（当前 `executable=false`、`--write` fail-closed）。
- `converge` 缺口阶段门禁。
- 角色最小技能包默认安装。
- 变异抽样范围扩大（e2e / process 规则纳入变异）。
- `esbuild` 大版本升级评估（见 §5 R5）。

## 5. 剩余风险

| 编号 | 风险 | 影响范围 | 处置建议 |
| --- | --- | --- | --- |
| R1 | 真实效果证据仍为 **0/7**（真实 0→1 试点、measured 返工基线、真人可读性、第三方 adapter 实机验收、CI 外部锚点、组织就绪、语义质量人工抽样） | 推广宣称 | `scripts/check-promotion-evidence.mjs --require` 会继续阻塞；由组织侧采集后再宣称效果，模拟报告不得当真实证据 |
| R2 | `prompt_only` 人工派发成本；ITER 需 ≥2 活跃 R10 否则 `PILOT-READINESS-SIGNER-DEADLOCK` | 试点组织成本 | 排期时保证每个 ITER 至少 2 名活跃 R10，或配置已验证 subprocess adapter |
| R3 | 声明性义务字段仍为 `enforced:false`（仅 `obligations` 与 review-card 提示）；双签为组织可选，非机器强制 | 流程义务落地 | 由人工评审与流程制度兜底，不宣称已机器强制 |
| R4 | **真实 Linux / GitHub Actions runner 首轮 CI 未针对本轮整改工作区复验**（历史 Debian 验证属 `3966608`；当前整改未提交/推送） | CI 首跑绿灯 | 授权 commit/push 后观察 Windows+Linux 双 job（重点 `verify-linux` 与 `npm ci` 依赖源）；如失败按日志修复 |
| R5 | `esbuild <= 0.24.2` moderate advisory（GHSA-67mh-4wv8-2f99，仅影响 `esbuild --serve` 开发服务器） | 开发期依赖 | 本仓库不使用该模式，产物为预构建 bundle 且 esbuild 不随包分发；本版不升级 bundler 大版本，v3.1 评估升级并全量复验 |
| R6 | lockfile `resolved` 指向国内镜像 | 国内团队安装速度 / 海外 CI | CI 已用 `replace-registry-host always` 规避；如需彻底规范化可后续统一改写 `resolved` |
| R7 | 变异抽样范围有限（每规则 4 个变异体，e2e / process 规则未纳入） | 门禁有效性证据强度 | v3.1 扩大范围（会增加 CI 时长）；本轮已为 `TRACE-COVERAGE-JUNIT` 新增 lint 分支及第二轮 `docpack.ts` 上游豁免/TC 分支补正反例（`rule-battery.mjs`），复跑恢复 149/149（100%）、P0 117/117、38/38 KILL-ALL |
| R8 | `templateVersion` 仍为 `v2.1`（未随主版本升级，避免既有文档 `template_version` 失效） | 模板契约版本语义 | 需产品/治理负责人确认是否在后续主版本同步升级 |
| R9 | **GPG 实机验签分支本机未实测**：本机无 `gpg`，`V3-A5-GPG-BINDING` 测试被条件跳过（1 skipped） | GPG 公钥绑定验签路径 | 在含 gpg 的环境复跑该测试并确认“登记公钥通过、其他 keyring 私钥签名失败”；SSH 签名路径已实测 |
| R10 | **JUnit provenance 仅为 XML 自报字段校验**（commit/ci 字段），不是密码学证明 | 测试证据可信度宣称 | 真实性由 CI/MR 人工核验；`--require-provenance/--require-ci` 只做字段一致性与 commit 匹配校验，不宣称防伪 |
| R11 | 真实组织合规/安全负责人确认的 Constitution 内容与 P0 红线仍需组织填写；机器只校验文件存在/结构/非占位/模板指令（只拒整值占位 token/短语如 `<项目名>`/`___`/纯 `TODO`/`TBD`/`FIXME`/`替换为项目名`/`请填写…` 或模板指令句 `按本项目实际要求填写`，不误杀实质句中的 `TODO`/`FIXME`/`替换为`/`请填写`/`TBD` 或 `（例：…）`/`<IE11>`） | 合规落地 | G0/G2 前由项目负责人与安全/合规责任人确认填写；机器不做内容语义判定 |
| R12 | **strict 模式禁用 legacy 例外 md 的迁移成本**：strict 项目只接受 `.sdlc/exceptions/<id>.json`（`schema_version=exception/v2.1`），不再接受 `docs/00-governance/exceptions.md`（且该 md 受保护）；仅显式 legacy（`strict:false`+`strict_reason`）兼容读取 md 并严格校验状态/真实到期日/批准人/登记人/`allow_effective` | strict 项目旧例外 | 将旧 md 有效行用 `exception-payload → 离线签名 → exception create` 重新登记为 JSON 记录；记录绑定 `compensating_task_sha256`，补偿任务正文/状态/变更记录变化（含 `docpack refresh` 改写任务字节）会使旧例外失效，需恢复或重新登记；legacy md 行不享受目标/任务内容哈希自动失效能力 |
| R15 | **人类签名终审卡的本地信任边界**：G5 DELIVERY（strict 与 legacy 均强制）、严格模式 G3（TC）/lint（TC/BUG）/docpack（引用 TC）校验 `state.human_signature` 的 Ed25519/SSH/GPG/PEM 验签、非作者 human actor、非占位公钥与当前目标/卡/链哈希绑定；重新生成 `review-card` 递增 `card_generation` 并改变 `card_sha256`，使旧签名在当前状态内失效，但无法阻止能同时改写仓库、`.sdlc/reviews/**`、actors.yaml 与签名状态并掌握对应私钥的本地攻击者（本地整仓回滚不在本地门禁防护内） | 终审卡防伪/回滚宣称 | 不宣称“本地防伪绝对”；由人类在可信终端签名、锁定 actors.yaml/受保护路径、CI 外部审计锚点与组织代码评审共同兜底；严格项目旧 `reviewed` TC/BUG 若缺签名链会被拒，需重跑评审与签卡；Agent 环境拒绝依赖环境变量检测（含 `config.yaml#agent_env_vars`），刻意伪造环境的真实恶意 Agent 不是密码学隔离 |
| R16 | **例外 `compensating_task_sha256` 使补偿任务字节敏感**：docpack refresh、任务状态或变更记录任何改动都会改变任务文件字节并使旧例外失效（`EXCEPTION-INVALID`） | 已登记例外 | 目标/补偿任务变化后恢复原字节或重新走 `exception-payload → 离线签名 → exception create`；切勿在例外有效期内手改补偿任务正文或刷新其生成区后继续使用旧记录 |
| R17 | **显式 legacy 历史兼容与解析边界**：`strict:false`+`strict_reason` 时 G3（TC）/lint（TC/BUG）/docpack（引用 TC）对已 `reviewed` 的 TC/BUG 上游历史状态兼容、不做机器验签（文档须自行确保评审链真实）；G5 DELIVERY 在 strict 与 legacy 均强制验签，legacy 项目仍需 `.sdlc/actors.yaml` 或 legacy `.sdlc/owners.yaml` 登记带非占位 `public_key` 的非作者 human。另外 `exec`/`converge` 保留 Git `-z` 真实路径（不 trim 首尾空白/不去引号），CLI `--files`/`--path`/`--paths` 仅按逗号拆分不 trim 保留首尾空白，且大小写折叠路径匹配、要求 `--base` 为合法 commit（`check-diff --base` 即使配 `--files` 也校验，`check-diff` 用 `-z` 支持非 ASCII/空白 docs 路径）、非 git 即使传 `--files` 也 fail-closed；docpack 非外部引用（路径型/code型/定位/link）统一权威解析至同一 `ctx.docs` 受治理文档（不匹配/非受治理/伪造/未 reviewed TC fail-closed，切片只来自真实受治理文档；TC 编号空/`—` 定位按编号回退）；JUnit 先做原始 XML 词法/良构扫描（不先全局删标签再拼接：注释/CDATA/PI/DOCTYPE 仅合法位置跳过，标签内/属性内插入或 split-tag 即拒；DOCTYPE 仅 prolog 根前一次且支持 `[ ... ]` 内部子集；PI 伪 testcase 不计、CDATA/注释/PI 文本 `<failure>` 不误报），坏标签按 local-name 拒绝任意 QName 前缀且 G5/G6 证据须良构 XML+实际 testcase，但 provenance 仍仅为 XML 自报字段校验（非密码学证明），结构与 QName 加固不等于密码学防伪；可读性 `score` 仅接受 JSON number 整数 | legacy 项目 / 历史 reviewed TC·BUG / 证据真实性宣称 | 新项目保持 `strict:true` 并迁移旧 `reviewed` TC/BUG 至签名终审卡；legacy 项目补齐 actors/owners 公钥并尽快迁移；JUnit 证据真实性由 CI/MR 人工核验与外部锚点兜底 |
| R13 | **`templates/review-prompt.md` 是契约参考模板而非运行时逐字渲染模板**：实际 Prompt 由 `review-orchestrator.ts#buildPrompt` 按请求动态生成 `.sdlc/reviews/<key>/prompt-rN.md`（哈希写入 request/result）；修改模板不会自动改变 buildPrompt 输出 | 维护者改评审提示词 | 若需调整实际评审 Prompt，须同时修改 `buildPrompt`（`tools/gate/src/review-orchestrator.ts`）并重跑评测/测试；模板说明须与 `review.json#criticResultSchema` 和实际验证字段保持一致 |
| R14 | **G5/G6 JUnit 证据仅从 `.sdlc/evidence/*.xml` 发现**，且 provenance 仍为 XML 自报字段校验；放其他路径的 JUnit 不会被 `stage-check G5/G6` 计入，真实性仍由 CI/MR 人工核验 | 阶段门证据 | 测试流水线必须把 JUnit 输出到 `.sdlc/evidence/*.xml` 并写入正确 `commit`/`ci=true` 字段；不得把未落盘到该目录的证据宣称为已通过 G5/G6 |

## 6. 升级方式与影响范围

### 6.1 如何升级

1. 备份：`git tag pre-v3-upgrade-<timestamp>`，并对项目文档目录做一次归档（`git archive` 或文件系统快照）。
2. 升级 kit（**主版本变化会触发破坏性预检**）：
   `pwsh -NoProfile -File sdlc-install/scripts/install-kit.ps1 -Action upgrade -ProjectRoot <项目根>`
   - 不加 `-ApplyMigration` 时：预检后 **exit 3 且零写盘**；
   - 加 `-ApplyMigration`（建议同时 `-BackupConflicts`）后才会写 kit 并执行 legacy `migrate --write --skip-kit-lock`，把未验证的旧 effective 文档退回 `in_review`、归档 `legacy_review.legacy_unverified=true`；升级后若 lint 仍有 error 仍 exit 3。
3. 校验：`pwsh -NoProfile -File scripts/verify-kit.ps1`（仓库内）与项目内 `sdlc-gate.cjs --version --json` 确认 `packVersion=3.0.0`。
4. 迁移预演（只读）：`node <bundle> migrate --to v3 --dry-run`（v3.0.0 起 `--write` 被拒绝，writer 延后 v3.1）。
5. 回滚：用第 1 步的 tag 还原代码与文档，并重新执行一次 kit `init`/`upgrade` 到旧版本（`install-kit.ps1` 不支持指定旧版本参数）。

### 6.2 是否需要同步 kit / 重新评审 / 刷新任务包

- **需要同步 kit**：kit 契约副本（27 个文件）、AGENTS 托管块、模板（含 `templates/review-prompt.md` 契约参考说明、可读性 JSON number 整数、JUnit 原始 XML 词法/良构扫描与人类签名终审卡流转）、`README.md`/`docs/README.md`（v0.15）/`ssot-rules.md`（v0.13，§3.3/§3.7）/`ownership-matrix.md`（v0.9）与 `install-kit.ps1` 均已变化，必须通过上面的 `upgrade` 同步，不能只拷 `sdlc-gate.cjs`。
- **需要重新评审**：升级后被退回 `in_review` 的旧 effective 文档必须重新走独立评审 + 人类签发；`ITER` 编号仍为 `vX.Y(.Z)` 形式的历史文档会因编号收紧被门禁拦截，需改号为 `ITER-…` 或走例外流程；strict 项目中旧 `reviewed` TC/BUG 若缺少有效人类签名终审卡链会被 G3（TC）/lint（TC/BUG）/docpack（引用 TC）拒绝，须重跑编排评审并 `review-card → review-card-payload → 离线签名 → review-card-sign`；显式 legacy（`strict:false`+`strict_reason`）仅 G3/lint/docpack 对 TC/BUG 上游按历史状态兼容、不做机器验签；G5 DELIVERY 在 strict 与 legacy 均强制人类签名终审卡（legacy 项目仍需 `.sdlc/actors.yaml` 或 legacy `.sdlc/owners.yaml` 登记带非占位 `public_key` 的非作者 human）。重新生成 `review-card` 会递增 `card_generation` 并改变 `card_sha256`，旧签名失效需重新签发。
- **需要刷新任务包**：已生成的任务包（docpack）其上游哈希与 `packVersion` 变化后需 `docpack refresh` 重新生成切片，再按 v3 签名重新评审签发；新建 TASK 时 `context build` 用 `--feature`/省略，不传尚不存在的 `--task`；`docpack refresh` 改写补偿任务字节会使旧例外因 `compensating_task_sha256` 不匹配失效，需恢复或重新登记。
- **G5/G6 与例外**：JUnit 必须归档到 `.sdlc/evidence/*.xml` 才能被 `stage-check G5/G6` 发现（先做原始 XML 词法/良构扫描，不先全局删标签再拼接：注释/CDATA/PI/DOCTYPE 仅合法位置跳过，标签内/属性内插入或 split-tag 即拒；DOCTYPE 仅 prolog 根前一次且支持 `[ ... ]` 内部子集；PI 伪 testcase 不计有效、CDATA/注释/PI 文本 `<failure>` 不误报；须良构 XML 且实际解析出 testcase，注释/CDATA/PI/属性伪 testcase 与空 suite 不算有效；解析引号感知，failure/error/skipped 按 local-name 拒绝任意数量/前导冒号 QName 前缀；provenance 仍仅 XML 自报字段，非密码学证明）；DELIVERY 交付后需 `context complete --run <IMPL_RUN_ID>` 收口租约，且 G5（strict 与 legacy 均强制）要求有效编排评审链 + 非作者人类签名终审卡（legacy 仍需 actors.yaml 或 legacy owners.yaml 登记带非占位 public_key 的非作者 human；显式 legacy 仅 G3/lint/docpack 对 TC/BUG 上游按历史状态兼容、不做机器验签）；例外记录为 `EX-YYYY-NNN` + `.sdlc/exceptions/<id>.json`（`schema_version=exception/v2.1`）+ `SDLC-EXCEPTION-v2` 签名（目标键 `target`）并绑定 `compensating_task_sha256`；strict 禁用 legacy `docs/00-governance/exceptions.md`（受保护），仅显式 legacy 严格校验兼容；`exception create`/`exception-payload` Agent 环境 strict/legacy 均拒且零写盘。`exec`/`converge` 保留真实路径与 CLI 原始 `--files` 空白且路径匹配大小写不敏感，`--base` 须合法 commit，非 git 即使传 `--files` 也 fail-closed；docpack 路径型/code型引用与定位/link 统一权威解析至同一真实受治理文档（不匹配/非受治理/伪造/未 reviewed TC fail-closed，切片只来自真实受治理文档；TC 编号空/`—` 定位按编号回退）；`check-diff` 用 `-z` 支持非 ASCII/空白 docs 路径。
- **CI 需同步**：复用本仓 CI 的下游仓库需同步「规则登记 / kit 契约镜像 / 报告新鲜度 / Linux job」步骤；入库评测报告会被 CI 删除后重跑，不要依赖入库报告。

### 6.3 受影响范围（初始 v3.0.0 + 七轮整改）

| 类别 | 内容 |
| --- | --- |
| 新增脚本 | `scripts/check-rule-registry.mjs`、`scripts/sync-kit-contracts.mjs` |
| 新增测试 | `tools/gate/test/v3-hardening.test.mjs`（初始 6 项，含 A1–A10 回归）、`tools/gate/test/round2-remediation.test.mjs`（9 项顶层测试，未跟踪新增）、`tools/gate/test/round3-remediation.test.mjs`（25 项顶层测试，未跟踪新增，含 R4-F1..R4-F10 8 个第四轮回归、R5-F1..R5-F5 4 个第五轮回归、R6-F1..R6-F4 4 个第六轮回归与 R7-F1-JUNIT-LEXICAL 1 个第七轮回归）；测试文件共 12 个，全量 **163 tests（162 pass / 1 skip / 0 fail）** |
| 新增源码 | `tools/gate/src/exception-core.ts`、`tools/gate/src/review-chain.ts`（未跟踪新增） |
| 变更契约 | `contracts/rules.json`（+31 `processRules`）、`id-patterns.json`（ITER/RELEASE）、`readability/standard.json`、`security/p0-overrides.json`、`roles/permissions.json`（protectedPaths 等，含 `docs/00-governance/exceptions.md`）、`conventions/status-machines.json`（exception.requiredFields 含 `compensating_task_sha256`、exception/v2.1/actor/runLease）、`review/review.json`（+`self_review_failed`）等 + kit 侧 27 个镜像副本 |
| 变更引擎 | `cli.ts`（`review-card-payload`/`review-card-sign` 等）、`contracts.ts`、`rules/readability.ts`、`review-orchestrator.ts`、`review.ts`、`review-chain.ts`、`doc-model.ts`、`engine.ts`、`exception-core.ts`、`exceptions.ts`、`approval-signature.ts`、`metrics/rework.ts`、`rules/{exec,lint,trace,workflow,evidence}.ts`、`gov-tools.ts`、`migrate.ts`、`api.ts`、`docpack.ts` |
| 变更脚本/测试 | `verify-all.mjs`、`verify-supply-chain.mjs`、`verify-kit.ps1`、`rehearse-v3-migration.mjs`、`run-simulated-evals.mjs`、`run-runner-equivalence.mjs`、`run-full-flow-sim.mjs`、`.github/workflows/ci.yml`、`.gitlab-ci.yml`、`tools/gate/test/{v21,v3-hardening,round2-remediation,round3-remediation,rework,workflow}.test.mjs`、`tools/gate/test/helpers/{rule-battery,fixtures}.mjs` |
| 变更依赖 | `tools/gate/package.json` / `package-lock.json`（版本 3.0.0 + 3 个条目修正；七轮整改均未改依赖版本） |
| 变更技能 | 16 个 `SKILL.md`（codegen 重生成：评审/TC/BUG/CR 人类签名终审卡与状态、`sdlc-to-tasks` 新建 TASK `--feature` 示例、`sdlc-implement` `context complete`/`.sdlc/evidence` 说明、非交付物技能移除死引用 §6、CR 状态机引用 §4、CR 自检命令 `exec branch --branch`；全部 <6144B，最大 6125B） |
| 变更文档 | `README.md`、`CHANGELOG.md`、`CONTRIBUTING.md`、`adapters/README.md`、`docs/README.md`、`docs/migration/*`、`docs/user-guide/*`、`docs/design/*`、kit `AGENTS.md`/`README.md`/`docs/*`（含 `ssot-rules.md` §3.3/§3.7、`templates/review-prompt.md`、docs `README` v0.15、`ownership-matrix.md` v0.9）、`sdlc-{implement,to-tasks}/references/*`、`sdlc-to-{api,database,tech-design,uiux}/references/domain-guide.md`、本报告 |
| 兼容性变化 | 破坏性：CLI 旧参数移除、ITER 编号收紧、模板填写指引会被填充句门禁拦截、签发人注册表改为 `actors.yaml`、项目专属合规红线下沉到 `constitution.yaml`、kit `.ps1` 降级为兼容包装；第一轮补充：`rework-baseline` 仅允许 `source=measured`、strict 例外强制签名、受保护路径扩展；第二轮补充：例外编号 `EX-YYYY-NNN` 与 v2 签名载荷（旧日期拼接式编号被拒）、TC 上游须 `reviewed`（G3 不再接受 `in_review`）、`lint --junit` 值缺值 exit 2、G5 DELIVERY 评审链校验、JUnit 必须位于 `.sdlc/evidence/*.xml`；第三轮补充：非签发类型（DELIVERY/TC/BUG/CR）须人类签名终审卡（`review-card-payload`/`review-card-sign`，strict 对 `reviewed` TC/BUG 校验签名链，旧无签名 reviewed 被拒；DELIVERY/CR 签名不改 status）、strict 禁用 legacy `docs/00-governance/exceptions.md`（受保护，仅显式 legacy 严格校验兼容）、例外 `compensating_task_sha256` 内容哈希绑定、Agent 环境例外 create 全模式拒绝、Constitution 实质句不误杀、`lint --junit` 引号属性合法 `>`、`exec --base` 新提交工具产物不误报；第四轮补充：`exec` 路径匹配大小写不敏感、`--base` 必须为合法 commit（拒绝以 `-` 开头的选项注入/非法值 fail-closed）、非 git 即使传 `--files` 也 fail-closed、docpack TC 编号伪造/小写绕过拦截、`exception-payload` 亦拒 Agent 环境且 `SDLC-EXCEPTION-v2` 目标键 `target`、JUnit provenance 引号感知与命名空间前缀 failure/error/skipped 拒绝、DELIVERY/CR 终审卡重生成递增 `card_generation` 使旧签名失效、G5 人类签名终审卡在 strict 与 legacy 均强制（显式 legacy 仅 G3/lint/docpack 对 TC/BUG 上游不做机器验签）；第五轮补充：`exec`/`converge` 保留 Git `-z` 原始路径不 trim 首尾空白、docpack TC 引用上游判定与切片共用同一真实 TC 解析（非 TC/定位不符/伪造编号 fail-closed）、JUnit 坏标签任意数量/前导冒号 QName 前缀拒且 G5/G6 证据须良构+实际 testcase、可读性 score 仅 JSON number 整数、`check-diff --base` 配合 `--files` 也校验、CLI help/`cli-reference` 补全命令与 `--all` 范围；第六轮补充：docpack 路径型/code型引用与定位/link 统一权威解析至同一 `ctx.docs` 受治理文档（不匹配/非受治理/伪造/未 reviewed TC fail-closed，切片只来自真实受治理文档；TC 编号空/`—` 定位按编号回退）、JUnit 统一清洗注释/CDATA/PI/DOCTYPE（PI 伪 testcase 不计、CDATA/注释/PI 文本 `<failure>` 不误报）、CLI `--files`/`--path`/`--paths` 不 trim 保留首尾空白、`check-diff` `-z` 支持非 ASCII/空白 docs 路径、上游状态补 TC `reviewed`/`locked` 与例外补偿 target 豁免、BUG 等非签发按契约状态；第七轮补充：JUnit 改为原始 XML 词法/良构扫描（不先全局删标签再拼接；注释/CDATA/PI/DOCTYPE 仅合法位置跳过，标签内/属性内插入或 split-tag 即拒；DOCTYPE 仅 prolog 根前一次且支持 `[ ... ]` 内部子集；PI 伪 testcase 不计、CDATA/注释/PI 文本 `<failure>` 不误报；真实任意 QName 坏标签仍拒；provenance 仍 XML 自报） |

## 7. 发布状态

- **历史提交（非当前工作区结果）**：初始 v3.0.0 变更集曾提交并推送到 `release/v3.0.0`（提交 `3966608`，109 个文件，+2501 / −896）；随后 `6ef925f` 更新本报告发布状态。上述提交与验证数字仅作历史记录。
- **当前整改工作区**：在 `6ef925f` 之上完成七轮评审整改与报告/评测刷新，**未 git add、未 commit、未 push、未打 tag**；当前 `git diff --shortstat`：109 files changed, 12989 insertions(+), 7456 deletions(-)（已与最终工作区核对一致），另有 **4 个未跟踪新增文件**（`tools/gate/src/exception-core.ts`、`tools/gate/src/review-chain.ts`、`tools/gate/test/round2-remediation.test.mjs`、`tools/gate/test/round3-remediation.test.mjs`，均属整改新增源码/测试，保持未暂存/未提交）；`evals/reports` 刷新文件均为脚本实际输出并保留 tracked 变更，无其他未跟踪临时文件。
- **远端状态**：远端 `main` 仍为 v2.1.6（`14e8b87`）：**未合并、未打 `pack-v3.0.0` tag**。按 `CONTRIBUTING.md`，`main` 受分支保护，需 CI 全绿评审后合入；发布 tag 命名 `pack-v3.0.0`，由有权限的维护者决定。
- **后续发布动作（均需人工授权）**：提交当前工作区 → 推送 `release/v3.0.0` → 创建 PR 并观察 Windows/Linux 首轮 GitHub Actions → CI 全绿 + 评审 → 合入 `main` → 打 tag `pack-v3.0.0` 并推送。在此之前不得宣称 v3.0.0 已发布，也不得宣称真实组织效果证据已达标。
