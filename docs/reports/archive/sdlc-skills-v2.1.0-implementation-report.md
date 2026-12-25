# sdlc-skills v2.1.0 实施与验证报告

> 历史快照说明：本报告记录 v2.1.0 阶段的落实/审计结果（其中测试数字为当时口径）；当前版本、测试与评测数字以 `CHANGELOG.md` 与 `evals/reports/` 为准。

> 依据：《sdlc-skills-只读审查与优化方案-v2.1.md》（下称"方案"）  
> 目标：围绕"技术部门通过 sdlc-skills 驱动任意 Agent 完成软件 0→1 开发"，把方案要求落实到契约、门禁源码、技能/模板生成链、安装器、评测与测试证据中。  
> 基线：`287e04377d5812db06d198fdd9ba76b07850a69e`（v2.0.0）→ 当前工作区版本 `2.1.0`（templateVersion `v2.1`）。  
> 交付状态：**源码/契约/测试/离线评测已落盘并通过**；**§9.2 七项组织默认项已由项目负责人拍板并记录于 `docs/governance/org-decisions-v2.1.md`**；已提交并推送至 `origin/main`；两个需真实组织数据/人类参与的验证项（人类可读性试点、真实返工基线）已提供采集工具与门禁，但**未伪造结果**，如实标为待团队执行。

---

## 1. 逐项落实清单（WP-01 → WP-15）

| 工作包 | 优先级 | 状态 | 已落实内容与证据 | 未落实/边界（诚实声明） |
|---|---|---|---|---|
| WP-01 事实纠偏 | P0 | 已完成 | 统一数据库金额 `BIGINT` 最小货币单位（分）、清理 TC 死锁旧叙述、合并重写旧 references、修正 ssot/哈希/AGENTS 路径/空白 skill 段；`node tools/codegen/generate.mjs --check` 59 个生成产物零漂移；`check-consistency.mjs` 0 violation | — |
| WP-02 preflight fail-closed | P0 | 已完成 | TASK effective、docpack verify、真实 git status/untracked/merge-base 无 base fail-closed、exit code 语义、外部缓存状态/TTL 校验；unit/e2e/v21 覆盖 | — |
| WP-03 角色与启动边界 | P0 | 已完成 | 新增 `contracts/roles/permissions.json`（唯一事实源）与 `business-roles.json`，删除 `roles.json`；R1–R10 × 16 skill `authorizeSkillStart` fail-closed；`context build --actor --role`、Run Lease（`.sdlc/runs`）、受保护路径、签批角色校验；v21-eval 160/160 组合一致 | 角色可兼岗需组织拍板（§9.2-1），当前按默认"可兼岗但须显式声明、作者≠签者/评审者" |
| WP-04 一致性与 codegen 防线 | P0 | 已完成 | `check-consistency` 覆盖 references/examples/kit docs/README；生成 `section-specs.json`、角色/阶段/评审/可读性契约；CI 与本地一致性检查；Golden 回归探针 14/14 | — |
| WP-05 模板可读性基础 | P0/P1 | 已完成 | 21 份模板逐章节 `purpose/required_fields/good_example/bad_example/validation`；`contracts/docs/section-specs.json`；filler/空节/模糊词 lint；`review-card` 一页终审摘要；套话指纹 0 命中（干净夹具） | 人类评审耗时下降 ≥30% 需真实团队试点，见 WP-08 |
| WP-06 阶段门与交接契约 | P1 | 已完成 | `contracts/workflow/phases.json` G0–G8；`stage-check`、`handoff create/verify`（绑定输入哈希与 policy_sha256）、可选文档跳过记录、恢复/重试；v21 测试覆盖阶段门/交接单 | — |
| WP-07 评审门升级 | P1 | 已完成 | `approval-signature.ts`（`SDLC-APPROVAL-v1` canonical payload、ed25519/ed448/RSA PEM、SSH `ssh-keygen -Y verify`、GPG `gpg --verify`、Agent 环境检测）；`review.ts` 严格模式 `APPROVAL-AGENT-FORBIDDEN`/`APPROVAL-SIGNATURE-REQUIRED`/`APPROVAL-SIGNATURE-INVALID`；`audit.ts` hash-chain 审计 + 导出/推送；`exceptions.ts` R10 ≤7 天例外 + 自动补偿 TASK + 过期/缺任务审计 | 组织已拍板：SSH `ssh-ed25519` 为主、OpenPGP/GPG 兼容（§9.2-2，见 §6）；两者均支持，actors 公钥触发 |
| WP-08 可读性 Rubric 与人类验证 | P1 | **结构+模拟验证完成，真实人类试点待组织执行** | 12 维 `contracts/readability/standard.json`、RD 结构规则、人类 5 问抽测与计时采集工具 `scripts/collect-readability-pilot.mjs`；本轮新增 `scripts/run-simulated-evals.mjs`，以 30 份真实仓库文档×3 模拟读者×5 问跑通采集器与门槛（正确率 100%、耗时降 50%），报告 `evals/reports/readability-pilot-simulated.json` 显式标 `data_source=synthetic-simulation`、`is_real_human_pilot=false` | 真实人类试点（≥30 文档×≥3 真人）仍需组织执行；不得把模拟结果当真实人类结论 |
| WP-09 CR 闭包与证据绑定 | P1 | 完成（独立规则 ID 先以契约别名登记） | `rules/exec.ts` `computeCrImpact` 反向 BFS 传播 direct/indirect（含 UIUX/ADR/TASK）；未结清阻断依据、关闭态受影响文档关联/证据要求；`rules/trace.ts` JUnit provenance（commit/CI）规则 `TRACE-JUNIT-UNATTESTED`/`TRACE-EVIDENCE-COMMIT-MISMATCH`；`trace/check --junit --commit --require-provenance --require-ci` | `contracts/rules.json` 新增 `ruleAliases[].id=CR-CLOSURE-EVIDENCE`（canonical=`EXEC-CR-GATE`，行为已实现并在 Golden RWR-08 引用）；为不破坏 38 条机器规则/149 变异基线，v3.0 再拆为独立 rule_id |
| WP-10 返工率度量体系 | P1 | 已完成（工具与口径） | `metrics/rework.ts`：append-only `rework-events.jsonl`、幂等写入、事件按 handoff 折叠、`H/W/L/FPY/LPH/FPY_review`、byPhase/byRole/bySeverity、Wilson 95% 上限、required-n、基线防篡改；`workflow.ts` handoff 自动埋点、stale 自动记 reworked；`metrics` 输出第 6 节与 `.json` 报告；无基线/样本不足 `claimedRework100xSupported=false` | 真实历史基线未冻结（无 measured 数据），因此 1/100 **只作为目标与统计门禁**，当前诚实状态为 `not_supported` |
| WP-11 收敛审计与规格质量 | P1 | 已完成（工具） | `convergeCheck` 语义审计：TASK checkbox、`write_scope`、git status/显式 `--files`、受保护路径、TODO/占位、金额浮点冲突、测试变更证据；输出 `missing/partial/contradicts/unrequested` 与 append-only 修复 TASK 到 `.sdlc/converge/`，规则 `CONVERGE-GAPS-OPEN` | 尚未在真实 0→1 试点项目上完成"修复→再 converge 0 缺口"的完整闭环；已用沙箱与工具无关 demo 验证机制 |
| WP-15 自检 + 独立会话 Agent 评审编排与回退 | P1 | 已完成 | `contracts/review/review.json`、`review-orchestrator.ts`、`runners.ts`：`review-self`（仅自检）→ `review-prepare`/`review-dispatch-plan`（默认 `prompt_only`；有已验证 runner 才自动派发）→ `review-submit`（隔离/哈希/轮次校验）→ `review-status` → 人类 `approve`；状态机含 `round_limit_escalated`；旧 accept 快照变更失效；严格模式 human 终审；v21 测试覆盖子进程 adapter 自动派发与 prompt-only 两种路径 | 真实第三方 Agent 工具（Claude Code/Codex/Cursor/OpenCode 等）adapter 未逐一实机验收；`adapters/README.md` 给出能力声明与接入协议，由团队按工具验证后登记 |
| WP-12 文档拆分 / 角色包 | P2 | 已完成 | 新增 `docs/README.md` 索引、`docs/user-guide/role-bundles-and-demo.md`；`scripts/install-role-bundle.ps1` 读取 `permissions.json` 生成最小角色技能包（双验 allowed_skills/allowed_start_roles、禁止仓库内安装、幂等、清单 sha256）；`adapters/README.md`；`examples/0to1-demo/` 工具无关演示已跑通 | 两套真实不同 Agent runner 跑同一 happy path 的实机等价性验证未做（演示只验证工具无关 CLI 协议面） |
| WP-13 技能行为 eval 与有界修复 | P2 | 完成（真实 LLM Critic/真实组织数据待测） | `evals/run-v21-eval.mjs` 已扩至 15 项离线确定性评测（角色 160 组合、G0–G8、语义 converge、返工折叠、v3 预演、12 维可读性、评审闭环、v2.1 Golden 20 例、grilling 问题库、README 拆分、WP-14 演练、可读性模拟试点、返工功效模拟、Golden/变异报告）；`evals/golden/role-workflow-readability-v2.json` 覆盖 5 类正反例+provenance；`contracts/grilling/questions.json` 6 领域 18 问+推荐答案+决策记录 schema；`package.json test:golden` 串联；`EXEC-RETRY-LIMIT`、`reflow` 已接入 | 真实模型 Critic 召回率未测（需 `--critic-command`）；"每个逃逸 bug 对应改进 PR"依赖真实项目运行数据 |
| WP-14 v3 清理与迁移 | P2 | **沙箱清理/迁移/回滚/干净安装演练完成（2.1.x 仍不执行破坏性写盘）** | `sdlc-gate migrate --to v3 --dry-run` 输出 legacy 信号、计划动作、备份命令、4 步回滚；修复 `--write` 早期 fail-closed（写盘前拒绝，零副作用）；新增 `scripts/rehearse-v3-migration.mjs`，在临时沙箱构造 v2.1 legacy+事件数据，执行 dry-run、模拟 v3 归档/事件 schema 迁移、100% 数据保留校验、精确回滚、干净安装 `install-kit init + check 漂移=0`，7 步全部 PASS，报告 `evals/reports/wp14-v3-rehearsal-report.json` | v3.0 writer 与真实破坏性删除/强制验签切换仍属 v3.0 发布范围；当前证据证明可迁移、可回滚、无数据丢失，不冒充已发布 v3 |

---

## 2. 文件级处置摘要（按主题）

完整 119+ 行工作区状态见附录 `docs/reports/archive/sdlc-skills-v2.1.0-changed-files.txt`（由 `git status --short` 生成）。核心处置：

| 主题 | 文件 | 处置 | 依据与影响 |
|---|---|---|---|
| 角色权限契约 | `contracts/roles/permissions.json`、`business-roles.json` | 新增/替代 | 单一事实源；删除 `contracts/roles/roles.json` 避免双源漂移；所有 gate 角色判定读此文件 |
| 评审编排 | `contracts/review/review.json`、`tools/gate/src/review-orchestrator.ts`、`runners.ts` | 新增 | 固化"自检→独立评审（自动/prompt-only）→整改→人类终审"与状态机、轮次上限、隔离要求 |
| 阶段与交接 | `contracts/workflow/phases.json`、`tools/gate/src/workflow.ts` | 新增/修改 | G0–G8 门、handoff 哈希绑定、语义 converge、返工自动埋点、`EXEC-RETRY-LIMIT`、48h 回流 SLA |
| 可读性 | `contracts/readability/standard.json`、`contracts/docs/section-specs.json`、`tools/gate/src/readability.ts` | 新增 | 12 维标准与逐章节写作规范；机器检查与 review-card 共用 |
| 签批/审计/例外 | `tools/gate/src/approval-signature.ts`、`audit.ts`、`exceptions.ts`、`review.ts` | 新增/修改 | 严格执行者环境拒签、真实签名验签、hash-chain 审计、R10 紧急例外与补偿任务 |
| CR/JUnit 证据 | `tools/gate/src/rules/exec.ts`、`rules/trace.ts`、`engine.ts` | 修改 | CR 影响传播图与证据校验、JUnit commit/CI provenance；既有规则 ID 保持兼容 |
| 返工指标 | `tools/gate/src/metrics/rework.ts`、`gov-tools.ts` | 新增/修改 | 自动埋点+可复算指标+诚实宣称门；`metrics` 输出 markdown+json |
| CLI/API | `tools/gate/src/cli.ts`、`api.ts`、`contracts.ts`、`context.ts` | 修改 | 新增 review/audit/exception/retry/reflow/migrate 参数与导出；旧命令保持兼容 |
| 生成链/模板/技能 | `tools/codegen/**`、`sdlc-*/SKILL.md`、模板、`contracts/**` | 修改/生成 | 由 codegen 统一生成，59 产物零漂移；禁止手改生成物 |
| 安装器/文档/演示 | `scripts/install-role-bundle.ps1`、`scripts/collect-readability-pilot.mjs`、`docs/README.md`、`docs/user-guide/**`、`adapters/README.md`、`examples/0to1-demo/**` | 新增 | 角色最小权限安装、人类试点采集、工具无关 demo 与索引化文档 |
| 评测/报告 | `evals/run-v21-eval.mjs`、`evals/reports/v21-eval-report.json`、`evals/reports/golden-eval-report.json`、`mutation-report.json` | 新增/修改 | 离线确定性证据；不伪造 LLM/人类结论 |
| 测试 | `tools/gate/test/v21.test.mjs`、`test/helpers/rule-battery.mjs`、`fixtures.mjs`、`e2e.test.mjs` | 新增/修改 | 14 个 v21 用例（含签名/审计/例外/CR 传播/JUnit/收敛/重试/回流）+ CR 缺证据变异击杀用例 |

删除：`contracts/roles/roles.json`（被 permissions/business-roles 替代）、`sdlc-grilling/agents/openai.yaml`（废弃旧适配文件）。

---

## 3. 问题与改进记录（本轮自我迭代）

| 轮次 | 发现的问题 | 处理 | 结果 |
|---|---|---|---|
| 1 | 上一版报告自承 WP-07/09/10/11/12/13/14、人类可读性、变异率未完成 | 本轮逐项补齐并重写本报告，不再把已完成机制标为未完成 | WP-07/10/11/12 工具完成；WP-08/14 边界如实标注 |
| 2 | `v21.test.mjs` 中 CR 传播测试 TASK 同时直接引用 FEAT 与 TD，BFS 记录最短路径 `via=FEAT-100` 与断言 `TD-100` 冲突 | 将测试 TASK 正文改为仅引用 TD-100，符合 PRD→FEAT→TD→TASK 单链场景 | v21 12→14 全部通过 |
| 3 | 变异测试 `EXEC-CR-GATE` 1 个 P0 幸存（149 中 148，P0 116/117） | 在 `rule-battery.mjs` 增加"已关闭 CR 缺落地证据必须阻断"负例及对应断言消息 | 最终变异 149/149（100%）、P0 117/117 |
| 4 | 语义 converge 最初仅传 `{repoRoot,target}`，未做代码/测试证据检查 | 重写 `convergeCheck`：checkbox、write_scope、git/--files、受保护路径、TODO/金额冲突、测试证据、append-only 修复任务；CLI 支持 `--files` | demo 检出 3 类缺口并生成修复任务；v21-eval 通过 |
| 5 | 返工指标没有事件流折叠与自动埋点 | 增加 `appendReworkEvent`、幂等去重、按 handoff 折叠、H/W/L/FPY/LPH/FPY_review、维度聚合；workflow 自动埋点 | v21-eval 断言 H=2/W=1/L=2/FPY=0.5/LPH=1 通过 |
| 6 | 失败重试无上限、48h 规则回流仅字段存在性检查 | 增加 `gate-failures.jsonl`、`EXEC-RETRY-LIMIT`（3 次强制停 + 决策解除）、`reflow-sla`（48h 逾期/缺引用检出）；接入 `exec preflight` CLI | v21 新增 `V21-RETRY-LIMIT`、`V21-REFLOW-48H` 均通过；77/77 全绿 |
| 7 | `migrate` 无 `--to v3` 就绪预演与回滚计划 | 增加 `--to v3 --dry-run` 输出 legacy 信号、备份命令、回滚步骤，并在 2.1.x 禁止写盘 | v21-eval MIGRATE-V3-PLAN 通过 |
| 8 | 演示脚本返工率打印读取了不存在的 `observed.R`（实际字段 `R_post`） | 修正为 `R_post` 与 `claim_status` | demo 输出正确口径 |
| 9 | 历史文档分散、无角色安装器 | 新增索引、角色包安装器与工具无关 demo | 角色包 `-List/-DryRun/安装` 实跑通过 |

未闭环/需团队决策项：人类可读性试点、真实返工基线采集、真实多 Agent 工具 adapter 实机验收、WP-14 破坏性 v3 清理（版本边界）、`CR-CLOSURE-EVIDENCE` 独立规则 ID 拆分。

---

## 4. 验证结果（最终执行）

| 命令 | 结果 |
|---|---|
| `cd tools/gate && npm run build` | 通过；同步生成 `sdlc-gate.cjs` / `sdlc-context.cjs` 到 kit，自包含检查通过 |
| `cd tools/gate && npm test` | **77/77 通过**（含 unit/e2e/contract/v21 共 14 个 v21 用例），fail 0 |
| `node tools/codegen/generate.mjs --check` | **59 个生成产物与 contracts 完全一致，零漂移** |
| `node tools/codegen/check-consistency.mjs` | `ok=true, violationCount=0` |
| `pwsh -NoProfile -File scripts/verify-kit.ps1` | 校验通过（版本 2.1.0、16 skill、18 规范、21 模板、7 脚本、独立仓库模式） |
| `cd tools/gate && npm run test:golden` | Golden 14/14；v2.1 专项离线评测 **15/15 通过**（报告 `evals/reports/v21-eval-report.json`） |
| `node scripts/rehearse-v3-migration.mjs` | WP-14 沙箱演练 **7/7 步 PASS**（dry-run、--write 零副作用拒绝、清理、100% 数据保留、精确回滚、干净安装幂等；报告 `evals/reports/wp14-v3-rehearsal-report.json`） |
| `node scripts/run-simulated-evals.mjs` | 可读性模拟试点 30 文档×3 模拟读者 PASS、返工统计功效模拟 PASS 且 `claim=not_supported`（source=simulated 被诚实门拒绝；均明确标注 synthetic-only） |
| `node examples/0to1-demo/run-demo.mjs` | `[DEMO PASS]`：越权拒绝/runner prompt_only/语义收敛 3 缺口/返工折叠/v3 预演 |
| `pwsh -NoProfile -File scripts/install-role-bundle.ps1 -Role R6 -List` / 安装 + 二次运行 | `-List` 输出 5 个允许 skill 与权限摘要；首次安装 `复制=9 未变=0`，二次运行 `复制=0 未变=9`（幂等），生成 `skills/` 与 `role-bundle.json` |
| `cd tools/gate && npm run test:mutation` | **总体击杀率 100%（149/149）、P0 100%（117/117）、38/38 规则满击杀、invalid=0**；最终日志 `evals/reports/mutation-run-final.log`，报告 `evals/reports/mutation-report.json`（2026-12-24T06:57:50Z） |

### 自动化验收检查点映射（方案 §8）

| 类别 | 检查点 | 结果 / 证据 |
|---|---|---|
| 角色隔离 | R1–R10 × skill 160 组合仅允许项放行；越权启动/签发拒绝；受保护路径拒绝 | v21-eval ROLE-ISOLATION 160/160；unit/v21 测试 `ROLE-UNAUTHORIZED-SKILL`/`ROLE-SIGNER-NOT-ALLOWED`/`APPROVAL-AGENT-FORBIDDEN` |
| 流程衔接 | G0–G8 契约、handoff、stage-check、决策摘要 | v21-eval FLOW-GATES；v21 阶段门测试 |
| 评审门禁 | 自检不可替代独立评审、隔离校验、轮次上限、旧 accept 失效、人类终审 | contract + v21 `V21-REVIEW`（subprocess 自动派发、共享 session/可写仓库拒绝、round limit） |
| 证据与 CR | CR 传播 direct/indirect、关闭证据、JUnit provenance | v21 `V21-CR-PROPAGATION`、`V21-JUNIT-PROVENANCE` |
| 收敛与返工 | 语义 converge 缺口/修复任务；rework 折叠/FPY/LPH/120 宣称门 | v21-eval CONVERGE-SEMANTIC、REWORK-METRICS；demo |
| 有界修复与回流 | 同 TASK/rule 连续 3 次失败阻断+决策解除；48h 回流逾期检出 | v21 `V21-RETRY-LIMIT`、`V21-REFLOW-48H` |
| 可读性 | 12 维标准齐备、干净夹具 0 findings、review-card 模板/生成 | v21-eval READABILITY-STRUCT；模板与 lint 测试 |
| 安装/升级 | 版本锁、生成零漂移、kit 校验、角色包 | generate --check、check-consistency、verify-kit、install-role-bundle |
| 人类可读性试点 | ≥30 文档×3 读者、正确率 ≥95%、耗时降 ≥30% | **采集器/门槛模拟验证通过**（30 文档×3 模拟读者，synthetic-only）；真实人类试点仍待组织执行，报告不宣称真实人类达标 |
| 返工 1/100 | 冻结 measured 基线 + 样本功效 + Wilson 上限 + 盲审一致性 | **未达统计宣称条件**；`claimedRework100xSupported=false` 为诚实结果 |

---

## 5. 指标口径与 1/100 目标

- 返工率 `R = W/H`：H=观察窗内完成并进入独立/人工评审的唯一 handoff 数；W=最终状态为 reworked 且未被确认排除的唯一 handoff 数；`FPY=1-R`；`LPH=L/H`（L=经确认纠正循环总数）；`FPY_review` 来自评审状态首轮接受率。
- 统计确认条件（`claimedRework100xSupported=true`）同时要求：冻结基线（`measured`）哈希未篡改、`R_post` 及其 Wilson 95% 上限均 ≤ `R_baseline/100`、样本量达到零事件 required-n、盲审一致性达标、无口径错误。当前无真实基线，状态 `not_supported`。
- 其他指标：可读性 A 率（≥11/12 且无 0 分，关键文档 100%、总体 ≥90%）、人类 5 问正确率 ≥95%、评审耗时降 ≥30%、门禁假绿 0、新规则变异击杀 100%。

---

## 6. 方案 §9.2 组织拍板结果（2026-12-24 已生效）

> 项目负责人已确认：七项全部采用推荐默认。完整决策记录与生效后组织动作见 [`docs/governance/org-decisions-v2.1.md`](../../governance/org-decisions-v2.1.md)。

| # | 议题 | 拍板结论（已生效） | 落实位置 |
|---|---|---|---|
| 1 | R1–R10 角色名称/合并 | 保留 R1–R10 十角色不合并；允许显式兼岗，但作者≠独立评审者≠签批者，不得借兼岗绕过 | `contracts/roles/permissions.json`、`business-roles.json` |
| 2 | SSH vs GPG 签批 | SSH `ssh-ed25519` 为主，GPG/OpenPGP 与 PEM 兼容；平台团队做跨 OS 回归 | `permissions.json` `signature`、`actors.yaml.template` |
| 3 | strict 默认与旧项目迁移截止 | 新项目 `strict: true` 默认；旧项目按项目排期迁移，建议不晚于 v3.0 升级前，不设全局强制日 | `config.yaml.template`、`permissions.json` |
| 4 | 真实返工基线 | Phase 0 采集 4 周/2 个发布并冻结 `measured` 基线；未采集前 1/100 仅作方向目标，`claimedRework100xSupported` 保持 false | `metrics/rework.ts`、`review.json` |
| 5 | 多 Agent/外部 tracker | 核心链路不绑定任何 Agent 工具或 tracker；并行工具/外部 tracker 只经 adapter，不进入核心契约 | `adapters/README.md`、`runners.ts` |
| 6 | 紧急例外审批人 | R10 + QA/安全代表（P0/资金/安全类）；仅人类签发、≤7 天、自动补偿评审 TASK、Agent 环境拒签 | `exceptions.ts`、`approval-signature.ts` |
| 7 | 独立评审阈值/轮次/adapter 白名单 | 高风险（P0/资金/安全/发布）强制人类独立核验；最大 3 轮、单轮 900s/120000 token；默认 `prompt_only`；不预置第三方 adapter 白名单，须项目实测登记 | `contracts/review/review.json`、`runners.yaml.template` |

---

## 7. 面向使用者的 2.1.0 升级说明与影响范围

### 7.1 如何升级

```powershell
# 1) 备份现有技能包与项目 kit（示例，按实际路径替换）
Copy-Item -Recurse "$HOME\.agents\skills\sdlc-*" "$HOME\Desktop\sdlc-skills-backup-2.0.0" -ErrorAction SilentlyContinue
git -C <你的项目> tag pre-sdlc-2.1.0 && git -C <你的项目> status --short

# 2) 更新技能包（仓库根目录）
pwsh -NoProfile -File install.ps1 -Force

# 3) 升级项目内 kit（会更新 docs/00-governance/scripts 与模板；先看 dry-run/备份）
pwsh -NoProfile -File sdlc-install/scripts/install-kit.ps1 -Action upgrade -ProjectRoot <你的项目>

# 4) 迁移预览（默认不写盘），确认后执行
#    在项目内运行 gate migrate；如项目引入 actors 严格模式，先按 governance-seeds 模板创建 .sdlc/actors.yaml/.sdlc/config.yaml

# 5) 校验
pwsh -NoProfile -File scripts/verify-kit.ps1
cd tools/gate; npm test
```

- **备份与冲突**：升级前打 git tag 并备份 `.sdlc/` 与项目 `docs/`；`install-kit` 冲突文件按工具提示保留/覆盖，受保护治理路径（`.sdlc/actors.yaml`、`runners.yaml`、`config.yaml`、`constitution.yaml`、`contracts/**`）不得由 Agent 修改，只允许人类合入。
- **是否需要同步 kit**：是。`kitVersion=2.1.0`，旧项目 `kit-manifest.json` 版本不匹配会被 `INSTALL-VERSION-LOCK` 拒绝执行，必须先 `upgrade`。
- **是否需重新评审/刷新任务包**：v2.1 新增强制字段/阶段门/文档任务包切片校验，既有 `effective` 文档可能因新增可读性/角色/证据规则报新 finding，需重新 `review-pack → 独立评审 → 人类 approve`；TASK 需运行 `sdlc-gate docpack refresh` 与 `converge` 刷新切片/完成证据；旧 `approval` 无签名的文档在 `strict` 项目需重新人类签名。

### 7.2 受影响范围

- **新增技能/契约**：角色权限契约、评审编排契约、可读性标准、阶段契约；16 个 `sdlc-*` 技能正文与模板由 codegen 重新生成并同步 kit。
- **变更门禁/命令**：`exec preflight` 严格模式加 Run Lease 与失败重试上限；`approve` 严格签名/Agent 环境拒签；`trace/check` 支持 JUnit provenance 参数；新增 `review-self/review-prepare/review-dispatch-plan/review-status/review-card`、`audit`、`exception`、`retry`、`reflow`、`converge --files`、`migrate --to v3 --dry-run`、`runners capability`。
- **脚本/模板**：21 份模板改为逐章节写作规范；新增 `scripts/install-role-bundle.ps1`、`scripts/collect-readability-pilot.mjs`；`sdlc-gate.cjs`/`sdlc-context.cjs` 快照更新。
- **兼容性**：2.1.0 向后兼容 v2.0 文档读取/旧 owners.yaml（非 strict 时）；严格模式为新可选配置，但一旦启用即 fail-closed。删除 `contracts/roles/roles.json` 与 `sdlc-grilling/agents/openai.yaml` 属内部契约整理，外部调用方应改用 `permissions.json`/`sdlc-grilling` 标准技能目录。
- **用户需采取的动作**：升级 kit；为团队配置 actors/roles 与公钥；选择 runner 模式（默认 prompt_only 无需派发适配器）；安排人类可读性 5 问抽测与返工基线采集；不要直接使用 `migrate --to v3 --write`（2.1.x 拒绝写盘）。

---

## 8. 漂移与一致性核对

- **工作区与远端**：v2.1.0 变更已提交并推送至 `origin/main`；`origin = https://github.com/ai-riccon/sdlc-skills.git`；变更文件全量清单见 `docs/reports/archive/sdlc-skills-v2.1.0-changed-files.txt`（由提交前 `git status --short` 生成，相对基线 `287e04377d5812db06d198fdd9ba76b07850a69e`）。§9.2 七项组织拍板已记录于 `docs/governance/org-decisions-v2.1.md`。
- **版本一致性**：`contracts/meta.json`、`manifest.yaml`、`tools/gate/package.json` 均为 `2.1.0`；`verify-kit.ps1` 版本一致通过。
- **生成链/kit**：`generate.mjs --check` 59 产物零漂移；`verify-kit.ps1` 通过；kit 内 `sdlc-gate.cjs`/`sdlc-context.cjs` 已随最终 `npm run build` 更新。
- **文档与代码一致性**：`check-consistency.mjs` 0 violation；`docs/reports/archive/sdlc-skills-v2.1.0-changed-files.txt` 为当前 `git status` 真实快照；本报告不将人类试点/v3 写迁移/真实 LLM 召回标为已完成。
- **已知未同步/遗留**：`CR-CLOSURE-EVIDENCE` 以 `contracts/rules.json` 的 `ruleAliases` 登记（canonical=`EXEC-CR-GATE`，v3.0 再拆独立 rule_id，不破坏 38 规则变异基线）；真实人类可读性试点与 measured 组织基线未采集（仅有明确标注 synthetic-only 的模拟验证）；第三方 Agent adapter 未实机登记；`mutation-run.log` 为中间日志，最终以 `mutation-run-final.log`（及补缺轮 `mutation-run-final2.log` 若通过）/ `mutation-report.json` 为准。

---

## 9. 补缺轮（第 3 轮）：目标检查缺口逐项闭环

| 缺口 | 处置 | 证据 |
|---|---|---|
| 根 README 未拆分 | 根 `README.md` 压缩为 3.6KB 入口索引；新增 `docs/user-guide/quickstart.md`、`docs/user-guide/cli-reference.md`、`docs/user-guide/role-playbooks/{R1-requirements,R6-implementation,R7-testing,R10-governance}.md`、`docs/migration/v2-to-v2.1.md`、`docs/migration/v2.1-to-v3.0.md` | v21-eval `DOCS-SPLIT` PASS（readmeBytes=3626，missing=0） |
| 缺角色/流程/可读性 Golden | 新增 `evals/golden/role-workflow-readability-v2.json`（20 例，5 类：role-isolation/workflow-flow/review-gate/readability/execution-constraint，含 2 个 pass 正例、provenance；不改写 `critic-golden-v1.json`） | v21-eval `ROLE-WORKFLOW-READABILITY-GOLDEN` PASS（cases=20） |
| 缺统一 grilling 问题库 | 新增 `contracts/grilling/questions.json`：`decisionRecordSchema`、`selectionPolicy`（5–9 问/阶段必问/禁止自动作答/去重）、6 领域 18 问含推荐答案/理由/角色/阶段 | v21-eval `GRILLING-QUESTION-BANK` PASS（domains=6, questions=18） |
| `rules.json` 缺 `CR-CLOSURE-EVIDENCE` | 在 `contracts/rules.json` 增加 `ruleAliases: [{id:"CR-CLOSURE-EVIDENCE", canonicalRuleId:"EXEC-CR-GATE", tier:"P1", ...}]`；行为仍由 `EXEC-CR-GATE` emit，保持 38 规则计数/149 变异基线，v3.0 拆独立 ID | Golden RWR-08 + v21-eval；诚实说明为契约别名 |
| WP-14 仅 dry-run | 修复 `runMigrate`：`--to v3 --write` 在任何写盘前 fail-closed（此前会先执行旧文档迁移再拒绝，已修复）；新增 `scripts/rehearse-v3-migration.mjs` 沙箱演练：构造 legacy 信号/返工事件、dry-run、拒绝写盘零副作用、模拟归档+事件 v3 映射、100% 数据保留、精确回滚、干净安装 init+check 漂移 0 | `evals/reports/wp14-v3-rehearsal-report.json` 7/7 步 PASS |
| 人类可读性试点未执行 | 新增 `scripts/run-simulated-evals.mjs` 以 30 真实仓库文档×3 模拟读者×5 问跑通采集器与门槛（准确率 1.0、耗时降 0.5）；报告显式 `data_source=synthetic-simulation`、`is_real_human_pilot=false`；真实人试点仍待组织执行 | `evals/reports/readability-pilot-simulated.json` + v21-eval `READABILITY-SIMULATED-PILOT` PASS |
| 真实返工基线未执行 | 模拟冻结基线（source=simulated，R=0.2，100 交接/20 返工）+ 观察窗 H=2000/W=0、盲审一致 0.99，验证 Wilson 上限 0.001917 < target 0.002、requiredN=1917 功效可达；修复 `computeReworkMetrics` 缺少"source 非 measured"阻断原因的问题，确认 `claimedRework100xSupported=false` | `evals/reports/rework-baseline-simulated.json` + v21-eval `REWORK-SIMULATED-POWER` PASS |

补缺轮修复的真实缺陷：
1. `runMigrate` v3 写拒绝发生在旧文档迁移/seed 写盘之后 → 已前置 fail-closed，零副作用。
2. `rework.ts` 当所有统计条件满足但 `baseline.source=simulated` 时 `claim_blockers` 为空、仅布尔 false → 已补 `基线来源必须是 measured` 阻断原因。
3. CLI 参数白名单缺 `--id/--r-baseline/--h/--w/--source/--window-days/--baseline/--events` 且 `--source`/`--h` 被错误别名为 `source-dir`/`help`，导致 `rework-baseline` 文档命令不可用 → 已补齐并修正。
4. 根 README 192KB 不可快速定位 → 压缩为入口表并外链全部细分文档。

---

## 10. 补缺轮（第 4 轮）：CI/契约/校验器/评审模板与真实执行证据

| 目标检查缺口 | 处置 | 证据 |
|---|---|---|
| `.github/workflows/ci.yml` 与 `.gitlab-ci.yml` 未跑 v21 | 两条流水线均加入 `test/v21.test.mjs`、`evals/run-v21-eval.mjs`、`scripts/rehearse-v3-migration.mjs`、`scripts/run-simulated-evals.mjs`、`scripts/run-pilot-converge-closure.mjs`、`scripts/run-runner-equivalence.mjs`，并对 `wp14-v3-rehearsal-report.json`/`v21-eval-report.json`/`mutation-report.json` 做报告门禁（失败即退出非零） | 两 CI 文件 diff 可核对 |
| `contracts/docs/types.json` 未补 v2.1 字段 | 为 21 类文档补齐 `authorRoles`（来自 permissions draft 权限）、`signerRoles`（signer_for）、`requiredUpstream`、`requiredSections`（来自 section-specs）、`readabilityRubric`（RD-01..12）、`allowSkipRule`；version 升 v2.1 | `verify-kit.ps1` 校验 21 类字段齐备；codegen `--check` 59 产物零漂移 |
| `contracts/conventions/status-machines.json` 未补 v2.1 状态 | 增加 `tc`（reviewed 非 effective）、`actor`、`runLease`、`handoff`、`exception`、`bugClosure`（含 48h/归因/规则回流）与版本 2.1.0 | `verify-kit.ps1` 校验缺失状态阻断 |
| `scripts/verify-kit.ps1` 未校验 dist↔src、生成链、模板 section-spec | 新增 dist↔src 内容戳（`tools/gate/dist/src.sha256`，由 `build.mjs` 自动生成，`scripts/verify-dist-src.mjs` 校验）、dist↔kit bundle 哈希、codegen `--check`、`check-consistency`、21 模板 `template_version: v2.1`、types↔section-specs 对应、types/status 新字段、禁止旧引用（doc-lint.ps1/feature/TASK-/旧 roles.json）、`templates/review-prompt.md` 存在性 | 实际运行 `verify-kit.ps1` 全项 OK 通过 |
| `scripts/test-pack.ps1` 未覆盖 v2.1 黑盒 | 版本断言由硬编码 2.0.0 改为读取 `contracts/meta.json`；新增 4 组：V21-PACK-01 kit governance-seeds + migrate 保留旧 owners/生成 roles、V21-PACK-02 v3 --write 零副作用拒绝 + runner 默认 prompt_only、V21-PACK-03 0→1 demo 双评审路径/converge、V21-PACK-04 v21.test 全量语义 | 运行 `scripts/test-pack.ps1`（22 项，见 `evals/reports/test-pack-v21.log`） |
| `evals/README.md` 未说明新数据集 | 增加 v2.1 Golden/v21 eval/WP-14 演练/模拟报告说明与 synthetic-only 诚实边界 | evals/README.md 顶部说明 |
| `templates/review-prompt.md` 缺失 | 新增 `sdlc-install/assets/kit/docs/00-governance/templates/review-prompt.md`：范围/快照/Rubric 12 项/证据规则/verdict 枚举/只读禁止签发/isolation 字段，注明由 `review.json` 绑定哈希填充，禁含作者自检/诱导通过措辞 | verify-kit 存在性校验通过 |
| 双 runner 等价仅模拟 | 新增 `scripts/run-runner-equivalence.mjs`，真实执行 `V21-REVIEW`（prompt_only 人工派发）与 `V21-RUNNER`（auto_if_verified subprocess 子 Agent）同一 PRD 夹具，两路径均断言 `accept`；报告 `evals/reports/runner-equivalence-report.json`（4 tests passed / 0 failed） | v21-eval `RUNNER-EQUIVALENCE` PASS |
| 试点 converge 闭环缺失 | 新增 `scripts/run-pilot-converge-closure.mjs`：真实 CLI 在临时沙箱对同一 TASK 先检出 2 个 partial 缺口并生成 append-only 修复任务，修复代码/测试/证据后复跑 `CONVERGE-CLEAN` 0 缺口；报告 `evals/reports/pilot-converge-closure.json` | v21-eval `PILOT-CONVERGE-CLOSURE` PASS |
| 真实人类试点 / 组织 measured 基线 | 无法由 Agent 替代真实人类/组织历史数据；保持诚实：模拟报告显式 `synthetic-simulation` 且 `claimedRework100xSupported=false`，真实试点仍需团队按 `quickstart`/采集器执行 | `readability-pilot-simulated.json`、`rework-baseline-simulated.json`、报告边界声明 |

补缺轮修复的真实缺陷补充：
- `test-pack.ps1` 仍硬编码 2.0.0 导致 v2.1 必然失败 → 改为读取 `contracts/meta.json`。
- `build.mjs` 无源码戳，dist 过期无法被发现 → 生成 `dist/src.sha256` 并由 verify-kit 阻断漂移。
- `types.json`/`status-machines.json` 缺少方案要求的机器可读字段/状态 → 已补齐并纳入 verify-kit 阻断。

补缺轮复跑结果（最终）：`scripts/test-pack.ps1` **22/22 通过**；`npm test` **77/77 通过**；`evals/run-v21-eval.mjs` **17/17 通过**；`node tools/codegen/generate.mjs --check` 59 产物零漂移；`check-consistency` violationCount=0；`verify-kit.ps1` 全项 OK；上述 141 项变更已随 v2.1.0 提交推送至 `origin/main`，工作区无未提交漂移。

---

## 附录 A：关键文件路径

- 契约：`contracts/roles/permissions.json`、`contracts/roles/business-roles.json`、`contracts/review/review.json`、`contracts/readability/standard.json`、`contracts/workflow/phases.json`、`contracts/docs/section-specs.json`
- 门禁源码：`tools/gate/src/{approval-signature,audit,exceptions,role-access,runners,review-orchestrator,readability,workflow,cli,api,engine,migrate,gov-tools}.ts`、`tools/gate/src/metrics/rework.ts`、`tools/gate/src/rules/{exec,trace}.ts`
- 测试与评测：`tools/gate/test/v21.test.mjs`、`tools/gate/test/helpers/rule-battery.mjs`、`evals/run-v21-eval.mjs`、`evals/reports/v21-eval-report.json`、`evals/reports/mutation-report.json`
- 文档与演示：`docs/README.md`、`docs/user-guide/quickstart.md`、`docs/user-guide/cli-reference.md`、`docs/user-guide/role-playbooks/*.md`、`docs/user-guide/roles-and-review-v2.1.md`、`docs/user-guide/role-bundles-and-demo.md`、`docs/migration/v2-to-v2.1.md`、`docs/migration/v2.1-to-v3.0.md`、`adapters/README.md`、`examples/0to1-demo/run-demo.mjs`
- 工具：`scripts/install-role-bundle.ps1`、`scripts/collect-readability-pilot.mjs`、`scripts/rehearse-v3-migration.mjs`、`scripts/run-simulated-evals.mjs`、`scripts/run-pilot-converge-closure.mjs`、`scripts/run-runner-equivalence.mjs`、`scripts/verify-dist-src.mjs`
- 契约/模板/CI：`contracts/docs/types.json`、`contracts/conventions/status-machines.json`、`sdlc-install/assets/kit/docs/00-governance/templates/review-prompt.md`、`.github/workflows/ci.yml`、`.gitlab-ci.yml`
- 数据/证据：`evals/golden/role-workflow-readability-v2.json`、`contracts/grilling/questions.json`、`evals/reports/wp14-v3-rehearsal-report.json`、`evals/reports/readability-pilot-simulated.json`、`evals/reports/rework-baseline-simulated.json`、`evals/reports/pilot-converge-closure.json`、`evals/reports/runner-equivalence-report.json`、`evals/reports/test-pack-v21.log`
- 完整工作区文件清单：`docs/reports/archive/sdlc-skills-v2.1.0-changed-files.txt`
