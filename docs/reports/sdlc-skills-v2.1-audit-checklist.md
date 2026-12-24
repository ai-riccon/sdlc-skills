# sdlc-skills v2.1 方案落实全量审计清单

> 历史快照说明：本报告记录 v2.1.0 阶段的落实/审计结果（其中测试数字为当时口径）；当前版本、测试与评测数字以 `CHANGELOG.md` 与 `evals/reports/` 为准。

- 审计基准：`sdlc-skills-只读审查与优化方案-v2.1.md`（§2.5、§4.2–4.9、§5、§6.2、§7、§8.1、§9.2）
- 审计对象：`D:\Development\sdlc-skills` 当前工作树（契约、16 个技能、kit 资产、gate/codegen 源码、测试、eval 脚本与报告）
- 审计日期：2026-12-24
- 审计原则：以代码真实行为与当次可复现命令为证据；不以文档自述代替实现；旧项目兼容/迁移按用户确认 **不在本轮范围**。
- 总体结论：**通过**。发现 5 项部分落实/漂移缺口，均已整改并复验；未发现未整改项。

## 1. 结构化审计清单

| 编号 | 分类 | 核验对象 | 落实状态 | 核验依据 | 问题 | 整改措施 | 整改后结论 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A-01 | 角色隔离 | 角色→技能权限 manifest（`contracts/roles/permissions.json`、`manifest.yaml`） | 已落实 | 16 技能与 16 可签发文档矩阵存在；`npm test` 的 role/contract 用例通过 | 无 | — | 通过 |
| A-02 | 角色隔离 | Actor 身份与模板占位拒绝（`src/rules/role-access.ts`、`actors.yaml.template`） | 已落实 | `isPlaceholderActor` 拦截 `replace-with/替换为/真实公钥/AAAA...`；`role-access.test.mjs` 通过 | 无 | — | 通过 |
| A-03 | 角色隔离 | 技能启动授权与零写盘（`context build --skill/--role/--actor/--output`） | 已落实 | 无 `--role` 从 actor 推导；agent 命中 skills 白名单；多输出技能缺 `--output` 报 `ROLE-UNAUTHORIZED-DOC`；越权测试零写盘 | 无 | — | 通过 |
| A-04 | 角色隔离 | 人类签发与禁止自签（`canSignDocType`、`permissions.json`） | 已落实 | 强制 `kind:human`、非占位真实公钥、`signer_for` 匹配、非作者；16 个 docType `signerMustBeNonAuthor=true` | 无 | — | 通过 |
| A-05 | 角色隔离 | Run Lease 生命周期与完整性（`role-access.ts`、`context.ts`） | 已落实 | 含 `base_commit/skill_sha256/nonce/output_type/lease_signature`；`completeRunLease` active→completed/revoked；preflight 只允许 R6 实现技能 | 无 | — | 通过 |
| B-01 | 流程门禁 | 阶段 DAG G0–G8 与 handoff（`contracts/workflow/phases.json`、`src/rules/workflow.ts`） | 已落实 | `stage-check` 覆盖 G0–G8；只校验最新 handoff，旧 handoff 被 superseded；`workflow.test.mjs` 与全流程模拟通过 | 无 | — | 通过 |
| B-02 | 流程门禁 | G0 严格治理基座 | 已落实 | 要求 `actors/config/constitution/runners` 四件套、`strict:true`、至少 1 名有效人类签发人；占位/空值 fail-closed | 无 | — | 通过 |
| B-03 | 流程门禁 | G2/G3/G4 与执行前 Constitution Check | 已整改（原部分落实） | `workflow.ts` stageCheck 对 G2/G3/G4 增加宪法非空检查；`engine.ts` preflight 增加 `EXEC-CONSTITUTION-CHECK`；`exec-constraints.test.mjs` 负例通过 | 原仅 G0 检查文件存在，设计与执行门禁未自动核对 | 补齐 G2/G3/G4 与 preflight 的 Constitution Check 并加测试 | 通过 |
| B-04 | 流程门禁 | G4 实现前约束与命令策略（`src/rules/exec.ts`） | 已落实 | 强制 TASK `doc_scope/allowed_commands/denied_actions/environment`；`checkCommandPolicy` 报 `EXEC-CMD-DENIED`；`exec-constraints.test.mjs` 通过 | 无 | — | 通过 |
| B-05 | 流程门禁 | G5 实现与评审门禁 | 已落实 | 校验有效 R6 租约、DELIVERY 独立评审 `target_hash` 匹配、人类终审卡、有效 JUnit 证据；全流程模拟通过 | 无 | — | 通过 |
| B-06 | 流程门禁 | G6/G7/G8 阶段产物 | 已落实 | G6 TR/JUnit 证据；G7 RELEASE/ITER/RUNBOOK；G8 `.sdlc/metrics` 更新；全流程 78 断言通过 | 无 | — | 通过 |
| B-07 | 流程门禁 | 门禁恢复/重试与阶段交接可选技能 | 已落实 | CLI 识别 `handoff create/verify` 与 `--to-skill`；`context complete --status revoked`、`exec command` 可用；未知识别 fail-closed | 无 | — | 通过 |
| C-01 | 评审门禁 | 自检→独立评审→整改→人类终审闭环 | 已落实 | `review-self`、`review-prepare` 支持 runner 自动派发与 `prompt_only` 人工派发；`review-submit` 绑定 `skill_run_id`；`approve` 仅人类签名 | 无 | — | 通过 |
| C-02 | 评审门禁 | 评审有界修复循环与升级 | 已落实 | 3 轮 `REVIEW-ROUND-LIMIT` 升级；目标变动 `REVIEW-RESULT-STALE`；测试与 v21 eval 通过 | 无 | — | 通过 |
| C-03 | 评审门禁 | 双轴评审（Spec Compliance + Code Quality） | 已落实 | `contracts/review/review.json` 强制 `axes.spec_compliance/code_quality`；`review-orchestrator.ts` 任一非 pass 拒绝 accept | 无 | — | 通过 |
| C-04 | 评审门禁 | TC/DELIVERY 非签发文档评审锁定 | 已落实 | 独立评审 accept 后 TC 进入 `reviewed` 锁定；DELIVERY 需独立评审+人类终审卡；正文摘要与 frontmatter 状态同步 | 无 | — | 通过 |
| C-05 | 评审门禁 | 证据新鲜度与 JUnit 校验 | 已落实 | `rules/evidence.ts` 校验 XML 含 testsuite/testcase 且无 failure/error；G5/G6 强制；未执行不得写通过 | 无 | — | 通过 |
| D-01 | 交付质量 | 任务垂直切片与 `blocked_by` 依赖边 | 已整改（原未落实） | TASK 模板新增 `blocked_by: []`；`runTaskBlockedByRule` 拦截非法/自身/不存在/前置未生效/前置无 completed R6 租约，报 `EXEC-TASK-BLOCKED`；`sdlc-to-tasks` SKILL/reference 同步；新增测试通过 | 原方案要求 TASK `blocked_by` 依赖边，仓库无字段、无校验 | 模板/技能/规则/测试四处补齐并重新 codegen | 通过 |
| D-02 | 交付质量 | 需求故事化、独立验收、成功可度量 | 已整改（原未落实） | `section-specs.json` 为 PRD §1/§3、FEAT §1 增加可度量目标、用户故事与成功标准必填；`requirement-outline-template.md`、`feature-card-template.md`、`sdlc-to-requirements/SKILL.md` 同步生成；L1 模板测试通过 | 原模板仅要求独立 AC，未要求用户故事与可度量成功标准 | 补齐契约、模板与技能规则并重新生成 | 通过 |
| D-03 | 交付质量 | TR 准出结论与追溯字段一致性 | 已落实 | TR 模板/解析/摘要含“准出结论”；`TRACE-TR-RELEASE-STATE` 通过；全流程模拟验证 | 无 | — | 通过 |
| D-04 | 交付质量 | `converge` 真实代码对规格审计 | 已落实 | `convergeCheck` 输出 missing/partial/contradicts/unrequested；试点闭环 eval `PILOT-CONVERGE-CLOSURE` 通过 | 无 | — | 通过 |
| D-05 | 交付质量 | 可读性结构门禁与一页评审摘要 | 已落实 | `contracts/readability/standard.json` 6 项结构检查全绿；12 维语义 Rubric ≥11 且无 0 分；`readability.test.mjs` 通过 | 无 | — | 通过 |
| D-06 | 交付质量 | 契约/解析/模板无漂移 | 已落实 | `check-consistency` `ok=true` 0 violation；`verify-kit.ps1` 通过；codegen 59 目标零漂移；`verify-dist-src` 通过 | 无 | — | 通过 |
| E-01 | 四项目提炼 | 角色→技能权限 manifest + invocation 元数据（mattpocock+本项目） | 已落实 | 同 A-01～A-05 | 无 | — | 通过 |
| E-02 | 四项目提炼 | 无新鲜证据不完成 / 证据等级（superpowers） | 已落实 | 同 C-05、D-03；DELIVERY/TR/trace/审批链均要求可核对证据 | 无 | — | 通过 |
| E-03 | 四项目提炼 | 规格语法、完整块 delta、CR 影响图（OpenSpec） | 已落实 | CR 状态机枚举、传播影响图、`TRACE-GRAPH-FIELDS-ONLY` 与 CR closure 测试通过 | 无 | — | 通过 |
| E-04 | 四项目提炼 | 阶段 DAG 与 gate 编排/恢复点（OpenSpec+spec-kit） | 已落实 | 同 B-01、B-07 | 无 | — | 通过 |
| E-05 | 四项目提炼 | 任务垂直切片 + blocking edges（mattpocock） | 已整改（原未落实） | 同 D-01 | 同 D-01 | 同 D-01 | 通过 |
| E-06 | 四项目提炼 | 双轴代码评审（mattpocock） | 已落实 | 同 C-03 | 无 | — | 通过 |
| E-07 | 四项目提炼 | 1 页评审摘要与可读性 Rubric | 已落实 | 同 D-05 | 无 | — | 通过 |
| E-08 | 四项目提炼 | `converge`（spec-kit） | 已落实 | 同 D-04 | 无 | — | 通过 |
| E-09 | 四项目提炼 | Constitution Check（spec-kit） | 已整改（原部分落实） | 同 B-03 | 原仅 G0 检查 | 同 B-03 | 通过 |
| E-10 | 四项目提炼 | 需求故事化、独立验收、成功可度量（spec-kit） | 已整改（原未落实） | 同 D-02 | 同 D-02 | 同 D-02 | 通过 |
| E-11 | 四项目提炼 | 有界修复循环与升级（superpowers） | 已落实 | 同 C-02 | 无 | — | 通过 |
| E-12 | 四项目提炼 | 技能作为行为代码 eval/变异（superpowers+evals） | 已落实 | v21 eval 17/17、Golden 14/14、变异 149/149（100%，P0 117/117） | 无 | — | 通过 |
| F-01 | 验证证据 | 单元/契约/端到端测试 | 已落实 | `tools/gate npm test`：84 tests / 84 pass / 0 fail | 无 | — | 通过 |
| F-02 | 验证证据 | 真实项目全流程模拟 | 已落实 | `scripts/run-full-flow-sim.mjs`：G0–G8 共 78 断言通过，报告 `evals/reports/full-flow-audit.json` | 无 | — | 通过 |
| F-03 | 验证证据 | 安装包与供应链 | 已整改（原漂移） | `verify-supply-chain.mjs` 曾硬编码旧版本 2.0.0 导致 9/10；修正为 2.1.0 后 10/10；`verify-kit.ps1` 通过 | 验证脚本版本断言与 packVersion 2.1.0 漂移 | 更新版本断言并复验 | 通过 |
| F-04 | 验证证据 | 变异测试防回归 | 已整改（原退化） | 新增执行约束测试与 `EXEC-SCOPE-GATE` 电池负例后，全量 149/149、P0 117/117、38/38 规则 100% | 新增 strict 约束缺少测试导致 1 个 P0 存活 | 补真实负例测试，禁止删变异点 | 通过 |
| F-05 | 验证证据 | 范围边界与旧项目迁移 | 已确认 | 用户明确 sdlc-skills 尚未用于真实项目，旧项目兼容/迁移不纳入本轮 | 无 | — | 通过（范围外） |

## 2. 本轮整改与验证记录

1. **D-01 / E-05**：补齐 TASK `blocked_by` 垂直切片依赖边（模板 + 技能 + 规则 + 测试）。
2. **B-03 / E-09**：Constitution Check 从仅 G0 扩展到 G2/G3/G4 阶段门与 `exec preflight`。
3. **D-02 / E-10**：PRD/FEAT 模板契约补齐用户故事与可度量成功标准，并同步技能规则。
4. **F-03**：`scripts/verify-supply-chain.mjs` 版本断言从 `2.0.0` 修正为 `2.1.0`。
5. **F-04**：新增 `tools/gate/test/exec-constraints.test.mjs` 与规则电池负例，覆盖执行约束、blocked_by、宪法检查，并消除变异幸存者。
6. 复验命令（最终状态）：
   - `node tools/codegen/check-consistency.mjs` → `ok=true, violationCount=0`
   - `pwsh scripts/verify-kit.ps1` → `校验通过`
   - `node scripts/verify-supply-chain.mjs` → `ALL PASSED (10/10)`
   - `node scripts/verify-dist-src.mjs` → `dist-src-ok`
   - `cd tools/gate && npm test` → `84/84 pass`
   - `node scripts/run-full-flow-sim.mjs` → `FULL FLOW PASS 78`
   - `node evals/run-v21-eval.mjs` → `17/17 通过`
   - `node evals/run-golden-eval.mjs` → `14/14，隔离自测 true`
   - `npm run test:mutation` → `149/149 = 100%，P0 117/117 = 100%`
