# sdlc-skills v3.0.0 发布报告

- 发布日期：2026-12-25
- 基线：`git pull --ff-only origin main` 后的 v2.1.6（HEAD `14e8b87`，tag `pack-v2.1.6`）
- 版本口径：pack / kit `3.0.0`；`templateVersion` 仍为 `v2.1`（既有文档 `template_version` 不失效）；`minNodeMajor` 20；bundle 路径 `docs/00-governance/scripts/sdlc-gate.cjs`
- 变更规模：105 个已跟踪文件修改 + 4 个新增文件（+1938 / −896）
- 总体结论：`node scripts/verify-all.mjs --full --release` **16/16 通过（exit 0）**，当前检查范围内**无已知阻断性问题**；剩余风险见第 5 节，均为非阻断项或组织侧证据缺口。

## 1. 变更清单

### 1.1 契约与生成器（contracts + codegen）

- `contracts/meta.json`、`manifest.yaml`、`sdlc-install/assets/kit-policy.json`、`tools/gate/package.json`：版本统一升级到 `3.0.0`。
- `contracts/rules.json`：新增 31 条 `processRules`（`severity: error` / `exitCode: 1` / `verification: engine`），`e2eRules` 一并纳入规则登记门禁；机器规则电池仍为 38 条（30 P0 + 8 P1）、6 个语义 Rubric、21 个文档类型不变。
- `contracts/conventions/id-patterns.json` + `contracts/docs/types.json`：`ITER` 收紧为 `ITER-[A-Za-z0-9-]+`，新增 `RELEASE: v\d+\.\d+(\.\d+)?`，RELEASE `codePatternKey` 由 `ITER` 改为 `RELEASE`（K5）。
- `contracts/readability/standard.json`：新增 `genericFillerPatterns`（含模板渲染出的填写指引句式），使 `DOC-FILLER-ZERO` 能真正命中未填写的模板文档（K4）。
- `contracts/security/p0-overrides.json`：去掉项目专属合规表述，改为通用红线并指向 `.sdlc/constitution.yaml`（K11）；kit `governance-seeds/constitution.yaml.template` 补 3 条项目专属 P0 红线种子。
- `contracts/roles/*`、`contracts/workflow/phases.json`、`contracts/grilling/questions.json`、`contracts/docs/section-specs.json`、`contracts/conventions/status-machines.json`、`contracts/api/openapi-baseline.yaml`、`contracts/cards/semantic-execution-security.json`、`contracts/cards.generated.json`：签发人注册表口径统一为 `.sdlc/actors.yaml`，其余为 v3 口径同步。
- `tools/codegen/generate.mjs`、`tools/codegen/lib/{rule-cards-meta,skills-md,templates}.mjs`、`tools/codegen/check-consistency.mjs`：AGENTS 托管块与 kit 文档改为 v3.0 实际签名（K2）；`templates.mjs` 新增 `opts.fillGuidance`；`check-consistency.mjs` 的 `allowedRuleIds` 纳入 `processRules`。

### 1.2 门禁引擎源码（tools/gate/src）

- `cli.ts`：`review-submit` 移除 `--target` / `--rubric-file` 旧兼容参数（未知参数 fail-closed exit 2）；help 文案同步真实签名。
- `contracts.ts`：`RULE_MAP` 扩为 `rules` / `e2eRules` / `processRules` 三层并新增 `RULE_COUNTS`（K3）。
- `rules/readability.ts`：抽出 `detectFillerHits()`，同时服务 `scoreReadability()` 与 `runReadabilityRules()`（K4）。
- `review-orchestrator.ts` + `review.ts`：写送审快照与生成 Critic prompt 前执行 `stripHtmlCommentsKeepCode(stripSelfDefenseSections(...))`，自辩/自评章节与 `<!-- critic-exclude -->` 块不再进入送审材料（K6）。
- `doc-model.ts`：`exists()` 由 `readFile() !== null` 改为 `stat` 判存在（性能）。
- `engine.ts`：删除 `LINT_ONLY_RULES` / `mergedRows` 死代码（可维护性）。
- `migrate.ts`：`--to v3` 仍 `executable=false`、`--write` fail-closed（writer 延后 v3.1）。

### 1.3 脚本、测试与 CI

- 新增 `scripts/check-rule-registry.mjs`（规则登记完整性门禁）、`scripts/sync-kit-contracts.mjs`（kit 契约镜像同步/校验）、`tools/gate/test/v3-hardening.test.mjs`（6 项 v3 加固回归）。
- `scripts/verify-all.mjs`：新增 `rule-registry`、`kit-contracts-sync`（check 模式）两步。
- `scripts/verify-supply-chain.mjs`：清理过期注释与变量名，版本断言改为 `3.0.0`。
- `scripts/verify-kit.ps1`：**跨平台修复**——硬编码 Windows 反斜杠路径字面量改为正斜杠 + `[System.IO.Path]::DirectorySeparatorChar`。
- `scripts/rehearse-v3-migration.mjs`：从 `contracts/meta.json` 读版本写沙箱 lock，报告增加 `packVersion`。
- `tools/gate/test/helpers/fixtures.mjs`：v3 夹具适配。
- `.github/workflows/ci.yml`：新增契约强制 / 规则登记 / kit 镜像步骤、评测顺序调整、删除入库评测报告 + 报告新鲜度校验、独立 report gate；新增 `verify-linux`（ubuntu-latest）跨平台 job；两个 job 在 `npm ci` 前执行 `npm config set replace-registry-host always`。
- `.gitlab-ci.yml`：同步新增两个静态步骤、调整顺序、删除旧报告与新鲜度校验。

### 1.4 依赖与构建

- `tools/gate/package-lock.json`：**修复 3 个指向 registry 上不存在版本的条目**（`ms@2.1.5` → `2.1.3`；`mdast-util-gfm-autolink-literal@2.1.5` → `2.1.2`；`micromark-extension-gfm-table@2.1.5` → `2.1.2`），并把 `debug@4.4.3` 的 `ms` 依赖范围由 `^2.1.5` 修正为 registry 真实的 `^2.1.3`。详见第 3 节。
- `tools/gate/src.sha256` 与 kit bundle（`sdlc-install/assets/kit/docs/00-governance/scripts/sdlc-gate.cjs`）随重建更新。

### 1.5 技能定义与 kit

- 16 个技能 `SKILL.md` 全部由 codegen 重生成（v3.0.0 版本与 v3 评审链/签发人口径），kit 侧 27 个契约副本、AGENTS.md、README、ownership-matrix、traceability-matrix、release-management-standard、secure-development-standard、模板与 `install-kit.ps1` 同步。

### 1.6 文档与变更记录

- `README.md`、`docs/README.md`、`CHANGELOG.md`、`CONTRIBUTING.md`（tag 示例改 `pack-v3.0.0`）、`docs/migration/v2.1-to-v3.0.md`、`docs/user-guide/{cli-reference,adoption-boundaries,pilot-evidence-archive}.md`、`docs/design/sdlc-skills-detailed-design-and-usage-guide.md`：v3.0.0 版本、破坏性变更、真实 CLI 签名、迁移步骤与影响范围同步。

## 2. 实跑验证结果

### 2.1 Windows（发布机，PowerShell 7.6.4 / Node 22.23.2）

`node scripts/verify-all.mjs --full --release` → **16/16 通过，exit 0**：

| 步骤 | 结果 |
| --- | --- |
| codegen `--check` | 59 个生成产物与 contracts 零漂移 |
| check-consistency | `ok=true`，0 violations |
| check-contract-enforcement | 字段 34 / 运行时强制 19 / 声明性 15 / 未交代 0 |
| check-rule-registry | 登记 84 / 引擎发射 78 / 未登记 0（5 条已登记未发射仅提示） |
| sync-kit-contracts（check） | 仓库 27 / 一致 27 / 待同步 0 |
| verify-supply-chain | 10/10 ALL PASSED（pack=kit=3.0.0、template=v2.1、16 技能、38 规则 P0=30/P1=8） |
| verify-dist-src | stamp `33ae995d9e92`；bundle `sdlc-gate.cjs:244e2bda9048`、`sdlc-context.cjs:f3f7489e4fcf`，kit 与 dist 一致 |
| verify-kit.ps1 | 19 项校验通过 |
| typecheck（tsc --noEmit） | 通过 |
| tests（`test/*.test.mjs`） | **120/120 通过** |
| golden-eval | 14/14，证据可观测率 100%，target 金丝雀零泄露（deterministic-oracle） |
| v21-eval | 17/17 |
| demo-5 | PASS |
| demo-full-flow | 78 项断言全部通过 |
| mutation | 总体 100%（149/149）、P0 100%（117/117）、38/38 规则 KILL-ALL |
| test-pack（黑盒 22 组） | **22/22 通过** |

### 2.2 Linux（真实 Linux 环境，Debian x64 / Node v22.24.0 / PowerShell 7.4.6）

对应新增 `verify-linux` CI job 的全部步骤均实跑通过：

- 静态一致性 6 项（verify-dist-src、codegen `--check`、check-consistency、check-contract-enforcement、check-rule-registry、sync-kit-contracts check）全部通过；
- `node scripts/verify-supply-chain.mjs` 10/10；`pwsh -NoProfile -File scripts/verify-kit.ps1` 校验通过；
- `tsc --noEmit` 通过；`node tools/gate/scripts/build.mjs` 成功；
- 全量门禁测试 **120/120 通过**（0 失败）；
- **跨平台字节级可复现**：Linux 构建产物与 Windows 构建逐字节一致（`sdlc-gate.cjs` sha256 前缀 `244e2bda9048`、`sdlc-context.cjs` 前缀 `f3f7489e4fcf`）。
- 说明：该环境的 registry 快照缺少历史包版本，`npm ci` 本身未能执行，依赖改用与 lockfile 相同的锁定版本安装后验证；`npm ci` 可用性另在 Windows 发布机实跑确认（见 2.3）。

### 2.3 依赖安装与供应链

- lockfile 全量审计：105 个包条目逐条比对 registry 真实元数据（版本存在性 + `integrity` + 依赖范围）→ **105/105 校验通过，0 错误、0 差异**。
- `npm ci --prefix tools/gate`：**成功**（81 个包，exit 0），`ms=2.1.3`、两个 gfm 包 `2.1.2`，`npm ls --depth=0` 无告警。
- `npm ci --registry=https://registry.npmjs.org --replace-registry-host=always`（GitHub CI 组合）：**成功**，证明 CI 不依赖 lockfile 中记录的国内镜像可用性。
- 重建后 bundle 哈希不变（`244e2bda9048`），说明依赖修正未改变交付产物。
- `npm audit`：1 项 moderate（`esbuild <= 0.24.2`，GHSA-67mh-4wv8-2f99），见第 5 节。

## 3. 本轮修复的历史遗留问题

1. **依赖安装阻断（阻断级，v2.1.6 起即存在）**：`tools/gate/package-lock.json` 中 3 个条目指向 registry 上不存在的版本（`ms@2.1.5`、`mdast-util-gfm-autolink-literal@2.1.5`、`micromark-extension-gfm-table@2.1.5`；其 `integrity` 实为 2.1.3 / 2.1.2 的哈希，`debug@4.4.3` 的 `ms` 范围被写成 `^2.1.5`，registry 真实为 `^2.1.3`），导致 `npm ci` 在任何干净环境与 CI 必然 `E404` 失败。已按 registry 真实元数据修正并完成全量审计，`npm ci` 恢复成功。
2. **`verify-kit.ps1` 跨平台（会使新 CI job 必红）**：脚本内硬编码 Windows 反斜杠路径字面量，在 Linux 上多项校验必然 Fail。已改为正斜杠 + `[System.IO.Path]::DirectorySeparatorChar`，Windows 回归通过、Linux 实跑通过。
3. **CLI 文档参数白名单回归（本轮文案引入）**：`V21-F12-CLI-DOC-PARAMS` 要求 `docs/user-guide/cli-reference.md` 中出现的所有 `--参数` 都在 CLI 白名单内；本轮补充的「已移除 target / rubric-file」「无 freeze 参数」等文案触发失败。已改写为不带 `--` 前缀的表述，测试恢复通过（未放宽门禁）。
4. **CI 依赖源加固**：lockfile 的 `resolved` 指向国内镜像，GitHub runner 存在第三方镜像可用性依赖；已在两个 job 的 `npm ci` 前加 `npm config set replace-registry-host always` 并实测通过。

## 4. 明确延后到 v3.1（v3.0.0 未实现）

- 删除非 strict 回退（`strict: false` + `strict_reason` 逃生口与 `owners.yaml` 回退仍在）。
- legacy 评审链统一/删除（`approve` 仍依赖 v2.1 编排评审状态与 legacy REVIEW 报告绑定）。
- `migrate --to v3 --write` writer（当前 `executable=false`、`--write` fail-closed）。
- `converge` 缺口阶段门禁。
- 角色最小技能包默认安装。
- 变异抽样范围扩大（e2e / process 规则纳入变异）。
- `esbuild` 大版本升级评估（见剩余风险 R5）。

## 5. 剩余风险

| 编号 | 风险 | 影响范围 | 处置建议 |
| --- | --- | --- | --- |
| R1 | 真实效果证据仍为 **0/7**（真实 0→1 试点、measured 返工基线、真人可读性、第三方 adapter 实机验收、CI 外部锚点、组织就绪、语义质量人工抽样） | 推广宣称 | `scripts/check-promotion-evidence.mjs --require` 会继续阻塞；由组织侧采集后再宣称效果 |
| R2 | `prompt_only` 人工派发成本；ITER 需 ≥2 活跃 R10 否则 `PILOT-READINESS-SIGNER-DEADLOCK` | 试点组织成本 | 排期时保证每个 ITER 至少 2 名活跃 R10；或配置已验证 subprocess adapter |
| R3 | 声明性义务字段仍为 `enforced:false`（仅 `obligations` 与 review-card 提示） | 流程义务落地 | 由人工评审与流程制度兜底，不宣称已机器强制 |
| R4 | GitHub Actions 首次运行未观察（Linux job 已在真实 Linux 验证，但 GitHub runner 镜像与网络仍有差异） | CI 首次绿灯 | 推送后观察首轮 CI；如 `npm ci` 失败，检查 registry 与 `replace-registry-host` 设置 |
| R5 | `esbuild <= 0.24.2` moderate advisory（GHSA-67mh-4wv8-2f99，仅影响 `esbuild --serve` 开发服务器） | 开发期依赖 | 本仓库不使用该模式、产物为预构建 bundle 且 esbuild 不随包分发，本版不升级 bundler 大版本；v3.1 评估升级并全量复验 |
| R6 | lockfile `resolved` 指向国内镜像 | 国内团队安装速度 / 海外 CI | CI 已用 `replace-registry-host always` 规避；如需彻底规范化，可将 `resolved` 统一改写为 `registry.npmjs.org`（npm 默认会把该主机替换为本地配置的 registry） |
| R7 | 变异抽样范围有限（每规则 4 个变异体，e2e / process 规则未纳入） | 门禁有效性证据强度 | v3.1 扩大范围（会增加 CI 时长） |
| R8 | `templateVersion` 仍为 `v2.1`（未随主版本升级，避免既有文档 `template_version` 失效） | 模板契约版本语义 | 需产品/治理负责人确认是否在后续主版本同步升级 |

## 6. 升级方式与影响范围

### 6.1 如何升级

1. 备份：`git tag pre-v3-upgrade-<timestamp>`，并对项目文档目录做一次归档（`git archive` 或文件系统快照）。
2. 升级 kit（**主版本变化会触发破坏性预检**）：
   `pwsh -NoProfile -File sdlc-install/scripts/install-kit.ps1 -Action upgrade -ProjectRoot <项目根>`
   - 不加 `-ApplyMigration` 时：预检后 **exit 3 且零写盘**；
   - 加 `-ApplyMigration`（建议同时 `-BackupConflicts`）后才会写 kit 并执行 legacy `migrate --write --skip-kit-lock`，把未验证的旧 effective 文档退回 `in_review`、归档 `legacy_review.legacy_unverified=true`；升级后若 lint 仍有 error 仍 exit 3。
3. 校验：`pwsh -NoProfile -File scripts/verify-kit.ps1`（仓库内）与项目内 `sdlc-gate.cjs --version --json` 确认 `packVersion=3.0.0`。
4. 迁移预演（只读）：`node <bundle> migrate --to v3 --dry-run`（v3.0.0 起 `--write` 被拒绝，writer 延后 v3.1）。
5. 回滚：用第 1 步的 tag 还原代码与文档，并重新执行一次 kit `init`/`upgrade` 到旧版本。

### 6.2 是否需要同步 kit / 重新评审 / 刷新任务包

- **需要同步 kit**：kit 契约副本（27 个文件）、AGENTS 托管块、模板与 `install-kit.ps1` 均已变化，必须通过上面的 `upgrade` 同步，不能只拷 `sdlc-gate.cjs`。
- **需要重新评审**：升级后被退回 `in_review` 的旧 effective 文档必须重新走独立评审 + 人类签发；`ITER` 编号仍为 `vX.Y(.Z)` 形式的历史文档会因编号收紧被门禁拦截，需改号为 `ITER-…` 或走例外流程。
- **需要刷新任务包**：已生成的任务包（docpack）其上游哈希与 `packVersion` 变化后需 `docpack refresh` 重新生成切片，再按 v3 签名重新评审签发。
- **CI 需同步**：复用本仓 CI 的下游仓库需同步「规则登记 / kit 契约镜像 / 报告新鲜度 / Linux job」步骤；入库评测报告会被 CI 删除后重跑，不要依赖入库报告。

### 6.3 受影响范围（新增 / 变更 / 修复）

| 类别 | 内容 |
| --- | --- |
| 新增脚本 | `scripts/check-rule-registry.mjs`、`scripts/sync-kit-contracts.mjs` |
| 新增测试 | `tools/gate/test/v3-hardening.test.mjs`（6 项） |
| 变更契约 | `contracts/rules.json`（+31 `processRules`）、`id-patterns.json`（ITER/RELEASE）、`readability/standard.json`（填充句指纹）、`security/p0-overrides.json`（红线去项目化）、`roles/*`（actors 口径）等 18 个契约文件 + kit 侧 27 个镜像副本 |
| 变更引擎 | `cli.ts`（移除 `--target`/`--rubric-file`）、`contracts.ts`（三层规则表）、`rules/readability.ts`、`review-orchestrator.ts`/`review.ts`（送审隔离）、`doc-model.ts`（性能）、`engine.ts`（死代码清理）、`migrate.ts` |
| 变更脚本/CI | `verify-all.mjs`（+2 步）、`verify-supply-chain.mjs`、`verify-kit.ps1`（跨平台）、`rehearse-v3-migration.mjs`、`.github/workflows/ci.yml`（+`verify-linux`、报告新鲜度、registry 加固）、`.gitlab-ci.yml` |
| 变更依赖 | `tools/gate/package.json` / `package-lock.json`（版本 3.0.0 + 3 个条目修正） |
| 变更技能 | 16 个 `SKILL.md`（codegen 重生成，v3 评审链与签发人口径） |
| 变更文档 | `README.md`、`docs/README.md`、`CHANGELOG.md`、`CONTRIBUTING.md`、`docs/migration/v2.1-to-v3.0.md`、`docs/user-guide/*`、`docs/design/*`、本报告 |
| 兼容性变化 | 破坏性：CLI 旧参数移除、ITER 编号收紧、模板填写指引会被填充句门禁拦截、签发人注册表改为 `actors.yaml`、项目专属合规红线下沉到 `constitution.yaml`、kit `.ps1` 降级为兼容包装 |

## 7. 发布状态

- v3.0.0 变更集**仍停留在工作区，尚未提交**：105 个已跟踪文件修改 + 4 个新增文件（含本报告）。
- 本地 `main` 与 `origin/main` 无提交差异（HEAD `14e8b87` = v2.1.6 / tag `pack-v2.1.6`），即**没有任何提交被推送或遗漏**；但工作区改动**未进入 Git 历史**，存在被误操作覆盖的风险，建议尽快授权提交。
- 建议的发布动作（均需人工授权后执行）：
  1. 建分支并提交：`git switch -c release/v3.0.0` → `git add -A` → `git commit`（`CONTRIBUTING.md` 禁止直接提交 `main`）；
  2. 推送分支并观察首轮 GitHub Actions（Windows + Linux 双 job）；
  3. 评审通过后合并主干，打 tag `pack-v3.0.0` 并推送 tag。
- 本仓库治理约束：Agent 未经授权不得 push、不得打 tag。
