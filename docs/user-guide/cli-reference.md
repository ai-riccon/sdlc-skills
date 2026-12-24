# CLI 参考（sdlc-gate v2.1.3）

入口：`node docs/00-governance/scripts/sdlc-gate.cjs <命令> [子动作] [选项]`（项目内），或仓库内 `node tools/gate/dist/sdlc-gate.cjs`（开发态）。通用选项：`--repo-root`、`--path`、`--json`、`--junit`、`--commit`、`--require-provenance`、`--require-ci`、`--junit-out`、`--out`、`--fail-on-warn`、`--skip-kit-lock`。

退出码：`0` 通过；`1` 规则失败；`2` 环境/用法/版本错误；`3` 需人工后续动作（如 `review-prepare` 在 `prompt_only` 停下等待人类派发、迁移完成需处理、基线被篡改升级）。

| 命令 | 用途 | 关键参数 | 主要规则/结果 |
|---|---|---|---|
| `lint` / `check` / `trace` | 结构、追溯、执行规则族；`--all` 含 exec | `--path`、`--rules`、`--exclude-rules`、`--junit`、`--commit`、`--require-provenance`、`--require-ci` | `TRACE-JUNIT-UNATTESTED`、`TRACE-EVIDENCE-COMMIT-MISMATCH`、`CR-CLOSURE-EVIDENCE`（别名归并 `EXEC-CR-GATE`）等 |
| `exec [cr\|branch\|scope\|upstream\|preflight\|all]` | 执行前门禁：CR、分支、write_scope、上游 effective、Run Lease、重试上限；默认变更集仅豁免与审计/签发记录/基线一致的工具产物，TASK 写域声明受保护路径直接拒绝 | `--task`、`--branch`、`--files`/`--base`、`--run`、`--role`、`--actor` | `EXEC-CR-GATE`、`EXEC-SCOPE-GATE`、`EXEC-RETRY-LIMIT`、`EXEC-LEASE-REQUIRED` |
| `stage-check --phase G0..G8` | 阶段门入口/退出与交接物 | `--task`、`--files` | `FLOW-PHASE-GATE` |
| `handoff create\|verify` | 生成/校验阶段交接单（绑定输入哈希与 policy_sha256） | `--phase --from --to --task --doc --unresolved --exit` | handoff JSON、stale 检测 |
| `converge --file <TASK>` | 语义收敛：代码/测试证据 vs TASK 声明 | `--files a,b`（不传则读 git status） | `CONVERGE-GAPS-OPEN`、`CONVERGE-CLEAN`、append-only 修复 TASK |
| `review-self` | 作者自检（不能替代独立评审） | `--file [--role --actor]` | `pass_for_independent_review` / `needs_fix` |
| `review-prepare` / `review-dispatch-plan` | 生成绑定快照的评审请求/提示词；按 runner capability 决定自动派发或停下（停下时 exit 3） | `--file [--skill --role --actor --run --round]` | 输出 `prompt-rN.md` / `request-rN.json`；`REVIEW-DISPATCH-REQUIRED` |
| `review-submit` | 提交隔离 Critic 结果（哈希/隔离/轮次校验） | `--file --report [--request] [--role --actor]` | 严格模式 `--role` 须在技能 `review_roles` 内且派发人为 `actors.yaml` 登记的 human；`REVIEW-*`/`ROLE-*` |
| `review-status` / `review-card` | 查询状态 / 生成一页人类终审卡 | `--file` | 下一步动作、五问、证据表 |
| `approve` | 七步人类签发；严格模式以 `actors.yaml` 为签发人唯一注册表，验签并拒绝 Agent 环境（含 `SDLC_AGENT_RUN`） | `--signer --signature [--role --date]` | `APPROVAL-AGENT-FORBIDDEN`、`APPROVAL-SIGNATURE-*` |
| `approval-payload` | 生成待签 canonical payload | `--file --signer [--role --date]` | `SDLC-APPROVAL-v1` |
| `audit verify\|export\|push` | hash-chain 审计校验（含本地/外部锚点）、导出、推送（成功写审计锚点） | `--out --url --token` | `AUDIT-CHAIN-BROKEN`、`AUDIT-ANCHOR-MISMATCH` |
| `exception create\|list\|verify` / `exception-payload` | R10 紧急例外（≤7 天，自动补偿评审 TASK，人类验签） | `--file --actor --expires --compensating-review --reason --signature` | `EXCEPTION-*` |
| `retry status\|resolve` | 查看/解除同 TASK/rule 连续失败上限 | `--task --rule --decision --note --limit` | `EXEC-RETRY-LIMIT` |
| `reflow` | 逃逸归因 CR 48h 规则回流 SLA 检查 | `[--now --hours]` | 逾期/缺 `gate_improvement_ref` 清单 |
| `metrics` / `rework` / `rework-baseline` | 返工率/FPY/LPH/Wilson/EDD/可读性报告；冻结基线 | `--write`、`--freeze-baseline`、`--baseline`、`--input` | `claimedRework100xSupported` 严格布尔 |
| `runners capability` | 读 `.sdlc/runners.yaml` 判定派发能力 | — | 默认 `prompt_only` |
| `docpack build\|refresh\|verify` | 任务包 C 区切片生成/校验 | `--task --allow-draft-upstream --filter-*` | `TASK-SLICE-SET-MATCH` |
| `migrate [--to v3 --dry-run]` | 旧状态确定性迁移；v3 迁移就绪计划（2.1.x 禁写） | `--path --write --date --to` | 备份/回滚步骤 |
| `context build` | 角色/actor 授权与上下文装配、Run Lease | `--skill --role --actor --feature --task --max-tokens --output` | `ROLE-*` |
| `inventory` / `dependency-index` | 文档清单/依赖索引 | `--write --out` | — |

角色与签发权限详见 [roles-and-review-v2.1.md](roles-and-review-v2.1.md)；技能包安装见 [role-bundles-and-demo.md](role-bundles-and-demo.md)。

## 执行期 scope 与审计锚点（v2.1.3）

- `exec preflight/scope` 默认变更集不再按路径无条件豁免 `.sdlc` 工具产物：`.sdlc/audit/events.jsonl` 须链校验通过且相对基线为追加式修改、`.sdlc/runs/*.yaml` 须指纹与最新审计事件一致、其余工具产物仅未跟踪/未改动时豁免；伪造租约、自洽重写或截断审计日志、已跟踪工具产物被改均报 `EXEC-SCOPE-GATE`。`.sdlc/metrics/gate-failures.jsonl` 为门禁内部失败账本，永不计入 scope 与重试计数。
- TASK 的 `write_scope` / `doc_scope` 若覆盖受保护治理路径（`.sdlc/**`、`contracts/**`、治理脚本/模板/规范等），即使默认变更集为空也会报 `EXEC-SCOPE-GATE`。
- 未跟踪且内容等于模板/`init` 默认值的治理种子（`.sdlc/{actors,config,constitution,runners}.yaml`）不告警；一旦填写真实身份/公钥或修改 `strict`，必须先由人类提交基线，否则报受保护越界。
- `audit push` 成功后在 `.sdlc/audit/anchor.json` 写入链头锚点；若设置环境变量 `SDLC_AUDIT_ANCHOR_FILE=<仓库外不可写路径>`，会同时写入该外部锚点，并在 `audit verify` / `exec preflight` / `stage-check` 强制校验本地链与锚点前缀一致（不一致报 `AUDIT-ANCHOR-MISMATCH`，fail-closed）。本地无外部锚点时只能发现局部篡改，整链自洽重写仍依赖外部锚点（CI 产物/远端）或 v3 非对称签名。