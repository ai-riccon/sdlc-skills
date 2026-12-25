# CLI 参考（sdlc-gate v3.0.0）

入口：`node docs/00-governance/scripts/sdlc-gate.cjs <命令> [子动作] [选项]`（项目内），或仓库内 `node tools/gate/dist/sdlc-gate.cjs`（开发态）。通用选项：`--repo-root`、`--path`、`--json`、`--junit`、`--commit`、`--require-provenance`、`--require-ci`、`--junit-out`、`--out`、`--fail-on-warn`、`--skip-kit-lock`。

退出码：`0` 通过；`1` 规则失败；`2` 环境/用法/版本错误；`3` 需人工后续动作（如 `review-prepare` 在 `prompt_only` 停下等待人类派发、迁移完成需处理、基线被篡改升级）。

**v3.0.0 破坏性变更（详见 [v2.1-to-v3.0.md](../migration/v2.1-to-v3.0.md)）**：

- `review-submit` 不再接受旧兼容参数 `target`（等价 `--file`）与 `rubric-file`（等价 `--report`）；未知参数一律 fail-closed（exit 2，`GATE-ARGS-UNKNOWN`）。
- `--rules` / `--exclude-rules` 现在同时接受 `contracts/rules.json` 的 `rules`（38 条机器规则电池）、`e2eRules`（14 条）与 `processRules`（31 条，v3.0.0 新增）三层规则 ID；未知规则 ID 仍报错。
- ITER 编号收紧为 `ITER-[A-Za-z0-9-]+`；RELEASE 文档编号改为独立模式 `v\d+\.\d+(\.\d+)?`（`types.json` 的 `codePatternKey` 由 `ITER` 改为 `RELEASE`）。
- 填充句门禁 `DOC-FILLER-ZERO` 现在会命中模板未替换的指引句（「本节填写「X」的确定事实；必填：…」），从模板复制未填写的文档会被 lint 拦截。
- `migrate --to v3` 仍只提供 dry-run（`--write` exit 1 拒绝，writer 计划 v3.1）。

| 命令 | 用途 | 关键参数 | 主要规则/结果 |
|---|---|---|---|
| `lint` / `check` / `trace` | 结构、追溯、执行规则族；`--all` 含 exec | `--path`、`--rules`、`--exclude-rules`、`--junit`、`--commit`、`--require-provenance`、`--require-ci` | `TRACE-JUNIT-UNATTESTED`、`TRACE-EVIDENCE-COMMIT-MISMATCH`、`CR-CLOSURE-EVIDENCE`（别名归并 `EXEC-CR-GATE`）等 |
| `exec [cr\|branch\|scope\|upstream\|preflight\|all]` | 执行前门禁：CR、分支、write_scope、上游 effective、Run Lease、重试上限；默认变更集仅豁免与审计/签发记录/基线一致的工具产物，TASK 写域声明受保护路径直接拒绝 | `--task`、`--branch`、`--files`/`--base`、`--run`、`--role`、`--actor` | `EXEC-CR-GATE`、`EXEC-SCOPE-GATE`、`EXEC-RETRY-LIMIT`、`EXEC-LEASE-REQUIRED` |
| `stage-check --phase G0..G8` | 阶段门入口/退出与交接物 | `--task`、`--files` | `FLOW-PHASE-GATE` |
| `handoff create\|verify` | 生成/校验阶段交接单（绑定输入哈希与 policy_sha256） | `--phase --from --to --task --doc --unresolved --exit` | handoff JSON、stale 检测 |
| `converge --file <TASK>` | 语义收敛：代码/测试证据 vs TASK 声明 | `--files a,b`（不传则读 git status） | `CONVERGE-GAPS-OPEN`、`CONVERGE-CLEAN`、append-only 修复 TASK |
| `review-self` | 作者自检（不能替代独立评审） | `--file [--role --actor]` | `pass_for_independent_review` / `needs_fix` |
| `review-prepare` / `review-dispatch-plan` | 生成绑定快照的评审请求/提示词；按 runner capability 决定自动派发或停下（停下时 exit 3）；**v3.0.0 起送审快照与 prompt 会剥离自辩/自评节与 `<!-- critic-exclude -->` 块**（`target_hash` 仍绑定原始送审内容） | `--file [--skill --role --actor --run --round]` | 输出 `prompt-rN.md` / `request-rN.json`；`REVIEW-DISPATCH-REQUIRED` |
| `review-submit` | 提交隔离 Critic 结果（哈希/隔离/轮次校验） | `--file --report [--request] [--reviewer --role --actor] [--bump] [--allow-machine-lint-warnings]`（**v3.0.0 已移除旧兼容参数 target / rubric-file**） | 严格模式 `--role` 须在技能 `review_roles` 内且派发人为 `actors.yaml` 登记的 human；`REVIEW-*`/`ROLE-*` |
| `review-status` / `review-card` | 查询状态 / 生成一页人类终审卡（含组织流程义务提示） | `--file` | 下一步动作、五问、证据表；声明性义务提示**非机器强制** |
| `obligations` | 列出某文档类型的声明性组织义务（防误读为已强制） | `--type <TYPE>` | `declarative-only` 提示（`requiresMrReview`/`dualSignRecommended`/`rowCloseGate` 等） |
| `approve` | 七步人类签发；严格模式以 `actors.yaml` 为签发人唯一注册表，验签并拒绝 Agent 环境（含 `SDLC_AGENT_RUN`） | `--signer --signature [--role --date]` | `APPROVAL-AGENT-FORBIDDEN`、`APPROVAL-SIGNATURE-*` |
| `approval-payload` | 生成待签 canonical payload | `--file --signer [--role --date]` | `SDLC-APPROVAL-v1` |
| `audit verify\|export\|push` | hash-chain 审计校验（含外部锚点）、导出、推送（成功时写仓库外锚点；首次 `--init-anchor` bootstrap） | `--out --url --token --init-anchor` | `AUDIT-CHAIN-BROKEN`、`AUDIT-ANCHOR-MISMATCH` |
| `exception create\|list\|verify` / `exception-payload` | R10 紧急例外（≤7 天，自动补偿评审 TASK，人类验签） | `--file --actor --expires --compensating-review --reason --signature` | `EXCEPTION-*` |
| `retry status\|resolve` | 查看/解除同 TASK/rule 连续失败上限 | `--task --rule --decision --note --limit` | `EXEC-RETRY-LIMIT` |
| `reflow` | 逃逸归因 CR 48h 规则回流 SLA 检查 | `[--now --hours]` | 逾期/缺 `gate_improvement_ref` 清单 |
| `metrics` / `rework` / `rework-baseline` | 返工率/FPY/LPH/Wilson/EDD/可读性报告；冻结基线 | `metrics`：`--input --write --freeze-baseline`；`rework`：`--input --baseline`；`rework-baseline`：`--id --r-baseline --h --w --source measured --commit [--out]`（无 freeze 参数，`--source` 必须为 `measured`） | `claimedRework100xSupported` 严格布尔 |
| `runners capability` | 读 `.sdlc/runners.yaml` 判定派发能力 | — | 默认 `prompt_only` |
| `docpack build\|refresh\|verify` | 任务包 C 区切片生成/校验 | `--task --allow-draft-upstream --filter-*` | `TASK-SLICE-SET-MATCH` |
| `migrate [--to v3 --dry-run]` | 旧状态确定性迁移；v3 迁移就绪计划（**v3.0.0 仍禁写**：`--write` exit 1 拒绝，writer 计划 v3.1） | `--path --write --date --to` | 备份/回滚步骤 |
| `context build` | 角色/actor 授权与上下文装配、Run Lease | `--skill --role --actor --feature --task --max-tokens --output` | `ROLE-*` |
| `inventory` / `dependency-index` | 文档清单/依赖索引 | `--write --out` | — |

角色与签发权限详见 [roles-and-review-v2.1.md](roles-and-review-v2.1.md)；技能包安装见 [role-bundles-and-demo.md](role-bundles-and-demo.md)。

## 执行期 scope 与审计锚点（v2.1.x 现行）

- `exec preflight/scope` 默认变更集不再按路径无条件豁免 `.sdlc` 工具产物：`.sdlc/audit/events.jsonl` 须链校验通过且相对基线为追加式修改、`.sdlc/runs/*.yaml` 须指纹与最新审计事件一致、`.sdlc/**/*.jsonl` 账本类产物统一按 append-only 判定；伪造租约、自洽重写/截断审计日志、已跟踪的非账本工具产物被改均报 `EXEC-SCOPE-GATE`。`.sdlc/metrics/gate-failures.jsonl` 为门禁内部失败账本，永不计入 scope 与重试计数。
- 工具产物落盘约定：`.sdlc/` 为 gate 运行时状态目录，建议加入项目 `.gitignore`；若将 `.sdlc/reviews/**` 等非账本工具产物纳入版本控制，gate 合法写入也会被要求先提交基线（`EXEC-SCOPE-GATE` 文案提示），以便与篡改区分。
- TASK 的 `write_scope` / `doc_scope` 若覆盖受保护治理路径（`.sdlc/**`、`contracts/**`、治理脚本/模板/规范等），即使默认变更集为空也会报 `EXEC-SCOPE-GATE`。
- 未跟踪且内容等于模板/`init` 默认值的治理种子（`.sdlc/{actors,config,constitution,runners}.yaml`）不告警；一旦填写真实身份/公钥或修改 `strict`/审计锚点策略，必须先由人类提交基线，否则报受保护越界。
- **严格模式审计锚点强制（v2.1.6）**：`.sdlc/config.yaml` 必须显式声明二选一，缺失即 `G0` 报 `FLOW-PHASE-GATE`、`exec preflight`/租约校验报 `EXEC-LEASE-REQUIRED`（含 `AUDIT-ANCHOR-POLICY`）：
  - `audit_anchor: external`（`install-kit init` 默认值）：要求环境变量 `SDLC_AUDIT_ANCHOR_FILE` 指向**仓库外**不可写锚点文件（CI 产物/远端）且文件存在；位于仓库内的路径按 `AUDIT-ANCHOR-POLICY`/`AUDIT-ANCHOR-MISMATCH` 拒绝（v2.1.6）。`audit push` 成功时若设置了该环境变量会更新锚点；首次建锚必须显式 `audit push --init-anchor`（仅锚点不存在时允许 bootstrap，已存在仍严格比对前缀），CI 模板见 [ci-audit-anchor.md](ci-audit-anchor.md)。
  - `audit_anchor: not_configured` + 非空 `audit_anchor_reason`：显式书面豁免（可审计，G0 记录豁免理由）；缺失理由仍 fail-closed。
- 本地 `.sdlc/audit/anchor.json` 不再写入也不再作为「锚点一致」的信任依据（同仓写者可伪造）；`audit verify` 在无外部锚点时明确提示「未配置外部审计锚点（仅能发现局部篡改，无法发现整链自洽重写）」。整链自洽重写依赖外部锚点（CI 产物/远端）或 v3 非对称签名。

## 配套脚本（v3.0.0，非 sdlc-gate 子命令）

以下脚本的参数与验收口径见各自文档（`cli-reference` 只列 `sdlc-gate` 自身参数，避免与 CLI 白名单混淆）：

- `node scripts/check-pilot-readiness.mjs`：试点前检查 strict/审计锚点/宪法/actors 公钥与 R1–R10 覆盖、逐文档类型非作者签发可行性（单 R10 触发 `PILOT-READINESS-SIGNER-DEADLOCK`，ITER 需 ≥2 名活跃 R10）、prompt_only 人工派发提示；用法见 [quickstart.md](quickstart.md) §3 与 [adoption-boundaries.md](adoption-boundaries.md) §1。
- `node scripts/check-promotion-evidence.mjs`：校验 `evals/pilot-evidence/` 7 项真实证据（真实试点、measured 基线、真人可读性、adapter 验收、CI 外部锚点、组织就绪、语义质量人工抽样）；规范与参数见 [pilot-evidence-archive.md](pilot-evidence-archive.md)，当前 0/7（未齐备时推广前置门 exit 1）。
- `node scripts/check-rule-registry.mjs`（v3.0.0 新增）：规则登记完整性门禁，扫描 `tools/gate/src/**/*.ts` 的规则发射上下文，校验每个 `rule_id` 已在 `contracts/rules.json` 的 `rules`/`e2eRules`/`processRules`/`ruleAliases` 登记；`--json` 输出结构化结果，list 模式仅列出未登记 ID；`scripts/*.mjs` 自检码仅 informational。违规 exit 1。
- `node scripts/sync-kit-contracts.mjs`（v3.0.0 新增）：同步/校验 `sdlc-install/assets/kit/contracts` 与仓库 `contracts` 的镜像一致性；默认写入 kit 侧（不自动删除孤儿文件），check 模式只校验、json 模式输出结构化结果。
- `node scripts/verify-all.mjs`：一键静态一致性 / 全量测试+评测 / 变异+GBK test-pack 聚合校验（含 v3.0.0 新增的 `rule-registry` 与 `kit-contracts-sync`（check 模式）两步）；模式见 [CONTRIBUTING.md](../../CONTRIBUTING.md)。
- 声明性字段/最小团队/证据前置的完整边界见 [adoption-boundaries.md](adoption-boundaries.md)；外部锚点 CI 配置见 [ci-audit-anchor.md](ci-audit-anchor.md)。