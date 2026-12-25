# 贡献与维护指南（CONTRIBUTING）

> **谁该读**：本仓库维护者与贡献者，以及需要判断「改哪里才不算漂移」的 Agent。
> **读完能做什么**：知道单一事实源与禁止手改的生成物、改完必跑的构建与零漂移检查、四层测试与变异纪律、提交与发布规则。
> **下一步**：先看 §2 修改边界，再按 §3 与 §7 跑检查；发布见 §8。

本仓库在独立 GitHub/GitLab 仓库下自包含维护。

- v2.0.0 起 **`sdlc-install/assets/kit/` 就是 kit 的唯一事实源**（独立仓库模式）。
- 契约单一源是 `contracts/`，TypeScript 门禁源码在 `tools/gate/src/`。
- 人类文档可读性只维护**一个**只读门禁 `scripts/check-docs.mjs`：新增检查项就改它，不另造第二套脚本；也不要手工改写生成的 `SKILL.md` 或模板块。

## 1. 开发环境准备

环境要求：Node.js 20+、PowerShell 7+、Git。

- **Node.js >= 20**（推荐 22；CI 使用 Node 22）。
- **PowerShell 7+（`pwsh`）**：安装、升级、`verify-kit.ps1`、`test-pack.ps1` 均要求 PS 7。
- Git；提交换行遵循 `.gitattributes`（`* text=auto eol=lf`）。

初始化构建：

```powershell
Set-Location tools/gate
npm ci
npm run typecheck      # tsc --noEmit（tsconfig 开启严格检查）
npm run build          # 生成 dist/sdlc-gate.cjs、dist/sdlc-context.cjs、dist/sdlc-lib.cjs，并同步 .cjs 到 kit
Set-Location ../..
```

注意：`tools/gate/dist/` 与 `node_modules/` 在 `.gitignore` 中**不入库**。

- 但 **`sdlc-install/assets/kit/docs/00-governance/scripts/sdlc-gate.cjs` 与 `sdlc-context.cjs` 是入库产物**。
- 项目安装 kit 后直接使用它们，不能依赖用户项目有 `node_modules`。
- 改完 `src/` 必须运行 `build.mjs` 同步更新，并一起提交。

## 2. 单一事实源与修改边界

结论：任何口径只改契约或生成器，不改生成物。

| 你想改什么 | 必须改哪里 | 禁止做什么 |
|---|---|---|
| 文档类型、H2、表头、filePattern、必填字段、模糊词 | `contracts/docs/types.json`（及对应契约文件） | 直接手改生成的模板正文、在测试里写死另一套正则 |
| 机器规则 ID、严重级别（P0/P1）、描述 | `contracts/rules.json`（共 38 条 = 30 P0 + 8 P1） | 增删规则不改 `rules.json` 或测试电池 |
| 语义 Rubric、规则卡片元数据 | `contracts/cards/*.json`、`contracts/rules.json` | 在技能正文里手抄一套不同的 Rubric ID |
| 编号正则、状态机、分支命名、CR 状态 | `contracts/conventions/*.json` | 在 `src/` 里硬编码新分支前缀/状态枚举 |
| API 信封/幂等/错误码、DB 表名/逻辑删除、UIUX 10 状态、角色/安全契约 | `contracts/api/`、`contracts/db/`、`contracts/uiux/`、`contracts/roles/`、`contracts/security/` | 在文档模板中写死与契约冲突的口径 |
| 生成的 21 份模板、OpenAPI 骨架、模板 README、traceability 种子、规范受管块、`error-codes.yaml`、`api-boundary-schema.template.ts`、`AGENTS.md` 生成块、**16 份 `SKILL.md`** | 改 `contracts/` 或 `tools/codegen/lib/*.mjs`（技能文案在 `lib/skills-md.mjs`），然后跑 `node tools/codegen/generate.mjs` | **手工编辑 16 个技能的 `SKILL.md`**（会被下次生成覆盖，且 CI `--check` 报漂移） |
| 非生成参考文件（如 `sdlc-test-driven-development/writing-good-tests.md`、`sdlc-to-uiux/references/*`） | 直接编辑对应文件 | 破坏其 SKILL.md 中引用它的路径 |
| 门禁检查逻辑、评审/签发/迁移/docpack/上下文逻辑 | `tools/gate/src/*.ts`、`src/rules/*.ts`，然后跑 `node tools/gate/scripts/build.mjs` | 只改 `.cjs` bundle 不改 TS 源码；在 `.ps1` 薄包装里重新实现检查逻辑 |
| kit 的非生成治理种子文件（如 `design-decisions.md`、`ssot-rules.md`） | 在 `sdlc-install/assets/kit/docs/...` 内直接维护 | 修改 `verify-kit.ps1` 期望的目录数量口径而不同步文档（规范库 18 个 `.md`、模板 21 份 `*template.md`、`.ps1` 薄包装 7 个） |
| 仓库人类可读文档（`README.md`、`docs/**`、`CONTRIBUTING.md`、`adapters/README.md`、`evals/README.md`、`examples/0to1-demo/README.md`） | 直接编辑文档；新增 `docs/**` 文档须在 `docs/README.md` 文档地图登记类型与唯一事实源 | 另造第二套文档检查脚本；把同一事实抄进多份文档；把预算例外写成永久豁免 |

> 关于内置工作法技能：
> - 自 v2.0.0 起 16 个技能统一带 `sdlc-` 前缀。
> - `sdlc-grilling`（原名 `grilling`）与 `sdlc-test-driven-development`（原名 `test-driven-development`）
>   也在 `manifest.yaml` 的 16 个技能内。
> - 它们的 `SKILL.md` 同样由 `tools/codegen/lib/skills-md.mjs` 生成；历史版本「按来源原样拷贝不改」的说法已不适用于 v2.0.0。
> - `sdlc-test-driven-development/writing-good-tests.md` 作为配套参考保留，并由 `verify-kit.ps1` 检查存在性。
> - 设计指南第三方来源与 MIT 许可记录见 `THIRD-PARTY-NOTICES.md`。

版本号升级时必须同步以下全部位置（`verify-supply-chain.mjs` 的 `VER-CONSISTENCY` 会强制核对）：

1. `contracts/meta.json`：`packVersion`、`kitVersion`、`templateVersion`、`minNodeMajor`。
2. `manifest.yaml`：`version`、`kitVersion`（及 `skills:` 列表，若有增删技能）。
3. `sdlc-install/assets/kit-policy.json`：`packVersion` 与 `kitVersion`。
   - 以及 `replacePrefixes`、`livingFiles`、`managedBlockFiles` 变更。
4. `tools/gate/package.json`：`version` 与 `engines.node`。
   - 同时确认 `package-lock.json` 根 `version` 一致。
   - 改 `package.json` 的 `scripts` 不影响锁文件包版本一致性。

## 3. 改完必做的构建与零漂移检查

结论：五组检查全绿才能提交，任何一项漂移都算未完成。

```powershell
# 1. 契约生成（写模式）→ 再跑 --check 确认幂等零漂移
node tools/codegen/generate.mjs
node tools/codegen/generate.mjs --check
node tools/codegen/check-consistency.mjs

# 2. TypeScript 严格类型检查 + 构建（构建脚本内置 bundle 自包含冒烟检查）
Push-Location tools/gate
npm run typecheck
npm run build
Pop-Location

# 3. kit 结构/计数/版本/frontmatter 自检
pwsh -NoProfile -File scripts/verify-kit.ps1

# 4. 供应链 10 项审计（内含 CHANGELOG 当前版本段落检查、dist/kit SHA256 一致、TS AST require 审计、隔离 AJV 正反实测等）
node scripts/verify-supply-chain.mjs

# 5. 人类文档可读性门禁（只读；含 kit 规范目录一致性；阻断项存在即 exit 1，告警项不阻断）
node scripts/check-docs.mjs
```

说明：

- `verify-supply-chain.mjs` 要求 `CHANGELOG.md` 有当前版本的 `## v<packVersion>` 段落，所以**先在 CHANGELOG 写好当前版本条目再跑供应链脚本**。
- `BUNDLE-BUILTINS-ONLY` 使用 TypeScript AST 精确识别真实 `require(...)` 调用。
  - 它不会把 AJV codegen 字符串模板里的 `require("ajv/...")` 误判为外部依赖。
- `BUNDLE-ISOLATED-AJV` 会把 bundle 单独拷进没有 `node_modules` 的临时目录，跑 `review-pack` 与 `review-submit` 正反 Schema 验证。
  - 这保证「单文件自包含」是实测结论，而非静态猜测。

## 4. 四层测试与 L4 变异纪律

结论：四层测试各管一段，L4 变异是最后一道。

| 层级 | 文件/命令 | 验证目标 |
|---|---|---|
| L1 契约测试 | `tools/gate/test/contract.test.mjs` | 契约完整性、生成物与契约一致性、规则 ID/正则/Schema/模板结构契约 |
| L2 规则电池 | `tools/gate/test/unit.test.mjs` + `tools/gate/test/helpers/rule-battery.mjs` | `L2-META` + 全部 38 条机器规则的正例不误报（0 目标规则 finding）与反例精确命中（`messageIncludes` 锁定具体分支） |
| L3 端到端 | `tools/gate/test/e2e.test.mjs` | 真实文件全链路：lint → review-pack 隔离 → review-submit 重算与伪造总评拦截 → approve 七步校验与真人签发 → 篡改检测 |
| L4 变异测试 | `tools/gate/test/mutation.mjs` | 从真实源码条件分支生成变异体（非等价 `disable`/`negate`/`boundary` 等），检验测试电池是否能杀死代码破坏 |

统一跑法（**务必加 `--test-concurrency=1` 串行跑测试文件**）：

- 串行可避免多个测试进程共享或争用沙箱缓存导致的偶发干扰。

```powershell
Push-Location tools/gate
node --test --test-concurrency=1 test/contract.test.mjs test/unit.test.mjs test/e2e.test.mjs test/v21.test.mjs
# 全量测试（覆盖 test/*.test.mjs 全部 12 个文件，CI 与本地一致；当前 163 tests / 162 pass / 0 fail / 1 skip）：
node --test --test-concurrency=1 test/*.test.mjs
Pop-Location
```

### L4 门禁阈值与不可违反的纪律

- **硬门槛**：总体击杀率 ≥ **98%**，且 P0 规则击杀率 = **100%**。
  - 当前基线：击杀 **149/149 = 100%**、P0 **117/117 = 100%**、38 条规则全部 100%、`invalidCount = 0`。
- **禁止删变异点抬分**：不得为过线删除或屏蔽难杀变异候选、修改 `mutation.mjs` 评分分母、放宽阈值。
- **死代码例外必须数学可证**：
  - 只有当某分支逻辑上恒真或恒假（例如遍历的枚举值集合不含任何触发条件，且无动态写入路径），才能作为死代码清理。
  - 提交说明中须写出证明理由，如 v2.0.0 清理 `lint.ts` 中 `requiredFields` 恒为 `'nonempty'` 下不可达的正则子分支。
- **测试用例要锁精确分支，而非「报错就行」**：
  - 反例必须同时触发目标规则非零退出和 `messageIncludes`（源码该分支独有的消息片段），避免被同规则其他前置分支「代杀」。
  - 正例必须确实执行目标代码路径。
    - 注意 AST 节点类型差异：裸 HTML `<br>` 不进入文本扫描，而反引号 inlineCode 中的 `<br>` 会作为文本进入占位符扫描与 HTML 白名单豁免路径。
  - 变异跳过分支后源码自身抛错（TypeError 等）时，可用 `try/catch` 包装成非零退出参与击杀。
    - 异常退出同样证明该分支被依赖；但要确认正例路径不抛异常且 `exitCode === 0`。
  - 只针对目标规则时用电池 `c.run({ ... })`（自动限定 `s.rules = [ruleId]`）。
    - 跑 `trace` 涉及 JUnit 时显式传 `families: ['trace']` 与 `junit: getEnvRoots().junitPass`，避免无关规则或环境守卫干扰。
- **报告落盘**：
  - `mutation.mjs` 默认写 `evals/reports/mutation-report.json`（已入库作为基线证据，含运行耗时等字段）。
  - 本地随手测试可加 `--out "$env:TEMP/mutation-check.json"`。
  - 源码或电池有实质改动时，必须跑完整全量生成最新报告，确认摘要与代码匹配后一并提交。

## 5. 隔离 Critic Golden Eval 的诚实边界

结论：Golden 评测只能证明隔离与契约自洽，不能证明模型准确率。

- 数据集 `evals/golden/critic-golden-v1.json` 自包含 14 例精标种子样本。
  - 含 5 条 `reviewerNote` 更正与边界说明，**修改标签前必读**。
  - 其中正式撤销了早期评审方案对「超级管理员」的错误 SEM-3 指控。
- **离线默认模式**（`node evals/run-golden-eval.mjs`）：
  - 验证评审包隔离（金丝雀零泄露）、哈希绑定、Rubric 覆盖、上游切片与证据可观测性。
  - 它不是 LLM 召回率评测，**绝不输出也不解读为模型 TP/FP/FN/TN**。
- **真实 LLM 模式**：用 `--critic-command` 调用隔离的独立 Critic。
  - 命令：`node evals/run-golden-eval.mjs --critic-command "<外部桥接命令>" --out <独立报告路径> [--min-recall 0..1]`。
  - 报告须如实写明 `evalMode`、`criticCommand` 与 `isRealLlmRecall`。
  - **严禁**伪造模型名、用全 pass 脚本冒充真实 Critic 入库，或用硬编码关键词脚本冒充独立 LLM 宣称「准确率达标」。
- 不得用 14 例小样本 Golden 或 149/149 变异击杀率宣称「线上质量或准确率已提升 100 倍」。
  - 100 倍 EDD 压降须由 `sdlc-gate metrics` 判定：冻结基线、`measured` 或 `pilot` 数据、`frTotal >= 200`、Wilson 95% 上限统计规则。
  - 判定口径见 `docs/design/sdlc-skills-detailed-design-and-usage-guide.md` §9.4。

## 6. 版本、评审与签发纪律（对开发者同样生效）

结论：以下纪律对开发者与 Agent 同样生效，测试不得绕过。

- **绝不伪造签字与状态**：
  - 测试与迁移脚本不得替真人 `approve`、不得手写 `effective`、不得把 `review_mode` 伪标为 `independent` 绕过作者自评限制。
  - 测试沙箱内的显式测试夹具除外，且测试必须断言正式门禁会拒绝伪造。
  - 正式使用必须由 `.sdlc/actors.yaml` 中登记、具备真实 `public_key` 且非作者的 `kind: human` 自然人亲自运行 `approve`；legacy 兼容路径才读 `owners.yaml`。
  - 非签发类型（DELIVERY/TC/BUG/CR）须由非作者人类执行 `review-card-payload` → 离线签名 → `review-card-sign`。
  - Agent 环境拒绝这两条命令；TC 与 BUG 签卡后才写 `reviewed`。
  - 测试不得以手改 `reviewed` 或复制、重放旧签名冒充通过。
  - 测试必须断言 G5（strict 与 legacy 均强制）与严格模式 G3、lint、docpack 会拒绝无签名卡、篡改卡或重新生成终审卡后的旧签名。
  - 显式 legacy 仅 G3、lint、docpack 对 TC/BUG 上游按历史状态兼容、不做机器验签；legacy G5 仍需登记带非占位 `public_key` 的非作者 human。
- **例外边界**：
  - strict 模式只接受 `.sdlc/exceptions/<id>.json`（`schema_version=exception/v2.1`）。
  - `compensating_task_sha256` 绑定补偿任务内容字节，`SDLC-EXCEPTION-v2` 目标键为 `target`。
  - legacy `docs/00-governance/exceptions.md` 仅显式 `strict: false` 项目兼容，且受保护。
  - Agent 环境在 strict 与 legacy 下均拒绝 `exception create` 与 `exception-payload`，测试须覆盖正反例。
- **迁移诚实**：
  - `migrate` 必须把无 v2 合法签发的旧「已生效」文档退回 `in_review` 并保留 `legacy_review` 原记录。
  - 不得补造 `approval`；`migrate --write` 二次运行必须零字节变化。
- **构建纪律**：
  - 改了 `tools/gate/src/` 后，提交前必须确认 kit 内 `sdlc-gate.cjs` 与 `sdlc-context.cjs` 已通过 `build.mjs` 更新。
  - `BUNDLE-KIT-SYNC` 会卡 SHA256，不一致无法通过。
  - 两个 `.cjs` 字节一致是设计使然：同一 `cli.ts` 按 `argv[1]` 文件名判断是否默认走 `context`。

## 7. 提交前完整检查清单（与 CI 对齐）

结论：按 CI 顺序完整跑一遍，再逐项确认末尾 5 条。

```powershell
# 在干净分支上完整执行（与 .github/workflows/ci.yml 和 .gitlab-ci.yml 顺序一致）：
Set-Location tools/gate
npm ci
npm run typecheck
Set-Location ../..
node tools/gate/scripts/build.mjs
pwsh -NoProfile -File scripts/verify-kit.ps1
node tools/codegen/generate.mjs --check
node tools/codegen/check-consistency.mjs
node scripts/check-docs.mjs                       # 人类文档可读性门禁（只读）
node scripts/verify-supply-chain.mjs
node scripts/verify-all.mjs                      # 一键静态一致性（等价上方静态步骤 + dist-src/verify-kit；--full/--release 追加测试/评测/变异/test-pack）

Push-Location tools/gate
node --test --test-concurrency=1 test/*.test.mjs
node test/mutation.mjs --out ../../evals/reports/mutation-report.json
Pop-Location

node evals/run-golden-eval.mjs
node evals/run-v21-eval.mjs --out "$env:TEMP/v21-eval-check.json"   # 临时校验不覆盖入库报告；提交时再按需刷新入库报告
pwsh -NoProfile -File scripts/test-pack.ps1
node scripts/check-promotion-evidence.mjs           # 推广证据现状（当前应如实显示 0/7；不得伪造）
node scripts/check-pilot-readiness.mjs --project-root <试点项目根> --require-external-anchor

# Git 卫生检查
git status --porcelain
```

提交前逐项确认：

1. `git status --porcelain` 没有混入临时调试脚本、`tools/evals` 之类错位目录、`node_modules/`、`tools/gate/dist/` 或 `%TEMP%` 测试报告。
2. 所有 16 个 `SKILL.md` 版本为当前 `packVersion` 且 `< 6144` 字节（`SKILL-16-MANIFEST` 已查，改文案后别超 6KB）。
3. README、CHANGELOG 与 `evals/README.md` 中出现的脚本参数与 `cli.ts`、`*.ps1` 薄包装源码一致。
   - 不写过时参数，如 `check-traceability -RequireComplete`、`build-dependency-index -OutputPath`。
4. `node scripts/check-docs.mjs` 为 OK（阻断 0）；新增 `docs/**` 文档已在 `docs/README.md` 文档地图登记；预算例外只在确有取舍理由时登记。
5. 最后输出改动文件全量清单与漂移核对结论（落实「改动清单与漂移检查」规约）。

## 8. 分支、推送、Tag 与发布

1. 开发分支（如 `release/<版本>` 或 `feat/<主题>`）上提交，不直接在 `main` 上提交或强推。
   - `main` 配置分支保护，要求 CI 全绿评审后合入。
2. 贡献者本地验证通过后直接 `git commit`。
   - **是否 `git push`、是否创建或推送 tag 由有权限的维护者决定**；Agent 未经明确授权不得擅自 push、打 tag 或改动 `main`。
3. 发布 tag 命名约定：`pack-v<packVersion>`（例如 `pack-v3.0.0`）。
   - 打 tag 前确认 `main` 上的代码与 tag 提交通过完整 CI 与 `test-pack.ps1`。
   - **评审与试点基线一律使用发布 tag**（可 `git worktree add ../sdlc-pack pack-vX`），不使用会移动的工作区。
4. 多会话或多任务并行开发必须各自使用独立 `git worktree`（如 `git worktree add ../sdlc-feat-xxx feat/...`）。
   - 禁止多个会话共享同一工作区并发写源文件与生成物，避免安装与测试竞态和半成品漂移。
5. 用户在 GitHub 或 GitLab 下载源码 zip 解压后，按 `README.md` §2 运行 `pwsh install.ps1 -Target ...` 与 `install-kit.ps1`。
   - 用户无需构建 `tools/gate`，因为 kit 内已含构建好的自包含 `sdlc-gate.cjs` 与 `sdlc-context.cjs`。
