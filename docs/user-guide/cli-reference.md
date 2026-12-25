# CLI 参考（sdlc-gate）

> **谁该读**：要查命令、参数、退出码或失败原因的开发、测试与治理负责人。
> **读完能做什么**：按命令族找到正确调用方式，被拒时知道看哪个 `rule_id` 与哪条边界。
> **下一步**：最短闭环见 [quickstart.md](quickstart.md)；角色与签发边界见 [adoption-boundaries.md](adoption-boundaries.md) §6。

## 1. 调用方式与退出码

结论：所有命令走同一入口；退出码区分"规则失败"和"需要人接手"。

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs <命令> [子动作] [选项]   # 项目内
node tools/gate/dist/sdlc-gate.cjs <命令> [子动作] [选项]              # 仓库开发态
```

| 退出码 | 含义 | 典型场景 |
|---|---|---|
| 0 | 通过 | 门禁放行 |
| 1 | 规则失败 | lint、exec、stage-check 命中规则 |
| 2 | 环境、用法或版本错误 | 未知参数 `GATE-ARGS-UNKNOWN`、值参数缺值 |
| 3 | 需人工后续动作 | `review-prepare` 在 `prompt_only` 停下、迁移完成需处理、基线被篡改 |

通用选项：`--repo-root`、`--path`、`--json`、`--junit`、`--commit`、`--junit-out`、`--out`。
`--require-provenance`、`--require-ci`、`--fail-on-warn`、`--skip-kit-lock` 也是通用选项。

路径列表 `--files`/`--path`/`--paths` 只按逗号拆分、**不 trim**；空白路径按真实路径判定越界或受保护。

## 2. v3.0.0 破坏性变更

结论：升级前先看这 5 条；完整说明见 [v2.1-to-v3.0.md](../migration/v2.1-to-v3.0.md)。

- `review-submit` 不再接受旧兼容参数 `target`（等价 `--file`）与 `rubric-file`（等价 `--report`）；未知参数一律 fail-closed（exit 2）。
- `--rules` 与 `--exclude-rules` 接受 `contracts/rules.json` 的三层规则 ID（38 + 14 + 31 条）；未知 ID 仍报错。
- ITER 编号收紧为 `ITER-[A-Za-z0-9-]+`；RELEASE 编号改为独立模式 `v\d+\.\d+(\.\d+)?`。
- `DOC-FILLER-ZERO` 会命中模板未替换的指引句；从模板复制未填写的文档会被 lint 拦截。
- `migrate --to v3` 仍只提供 dry-run（`--write` exit 1 拒绝，writer 计划 v3.1）。

## 3. 命令速查

结论：先在这里定位命令，再看 §4–§12 的边界；参数全集以命令行帮助输出为准。

| 命令 | 用途 | 关键参数 |
|---|---|---|
| `lint` / `check` / `trace` / `matrix` | 结构与追溯规则族 | `--path --rules --exclude-rules --junit --commit --require-provenance --require-ci --all` |
| `pre-release` | 发布前静态准出（lint+trace 与 kit 版本锁） | `--path --rules --exclude-rules --fail-on-warn --skip-kit-lock` |
| `check-diff` | 增量文档门禁（只跑受治理 Markdown） | `--base --files --mode --junit --branch` |
| `exec [cr\|branch\|scope\|upstream\|preflight\|command\|all]` | 执行前门禁 | `--task --branch --files --base --run --role --actor --command` |
| `converge` | 语义收敛（证据对 TASK 声明） | `--file --files` |
| `retry status\|resolve` | 查看或解除连续失败上限 | `--task --rule --decision --note --limit` |
| `stage-check` | 阶段门入口、退出与交接物 | `--phase --task --files` |
| `handoff create\|verify` | 生成或校验阶段交接单 | `--phase --from --to --task --doc --unresolved --exit` |
| `review-self` | 作者自检 | `--file --role --actor` |
| `review-prepare` / `review-dispatch-plan` | 生成评审请求与提示词 | `--file --skill --role --actor --run --round` |
| `review-submit` | 提交隔离 Critic 结果 | `--file --report --request --reviewer --role --actor --bump --allow-machine-lint-warnings` |
| `review-status` / `review-card` | 查状态 / 生成人类终审卡 | `--file` |
| `review-pack` | 生成 6 项语义 Rubric 评审包 | `--file --mode --reviewer --bump --out-dir` |
| `obligations` | 列出声明性组织义务 | `--type` |
| `approval-payload` / `approve` | 签发类人类签发 | `--file --signer --role --date --signature` |
| `review-card-payload` / `review-card-sign` | 非签发类终审卡签名 | `--file --signer --role --date --signature --json` |
| `context build` | 授权校验、上下文装配、Run Lease | `--skill --role --actor --output --feature --task --max-tokens` |
| `context complete` | 完成或撤销 R6 实现租约 | `--run --status --artifact` |
| `runners capability` | 读 `.sdlc/runners.yaml` 判定派发能力 | — |
| `docpack build\|refresh\|verify` | 任务包 C 区切片生成与校验 | `--task --path --allow-draft-upstream --filter-*` |
| `audit verify\|export\|push` | 审计链校验、导出、推送外部锚点 | `--out --url --token --init-anchor` |
| `exception create\|list\|verify` / `exception-payload` | R10 紧急例外 | `--file --actor --expires --compensating-review --reason --id --task-code --created-at --type --allow-effective --json --signature` |
| `metrics` / `rework` / `rework-baseline` | 返工与可读性度量、冻结基线 | `--input --write --freeze-baseline --baseline --id --r-baseline --h --w --source --commit --out` |
| `reflow` | 逃逸归因 CR 48h 回流 SLA | `--now --hours` |
| `inventory` / `dependency-index` | 文档清单与依赖索引 | `--write --out` |
| `sync-standards` | 同步 kit 规范到项目 | `--source-dir --target-dir --write --force-shrink` |
| `migrate` | 旧状态确定性迁移 | `--path --write --date --to --dry-run` |

## 4. 文档校验族（lint / check / trace / matrix / pre-release / check-diff）

结论：`lint` 是结构与追溯入口，`matrix` 是 `trace` 的别名（追溯矩阵 17 项检查），`pre-release` 是发布前准出。

- `--all` 范围按命令区分：`check`、`trace`、`matrix` 会跑 exec；`lint --all` 只跑 lint 与 trace，exec 另由 `exec preflight` 执行。
- `lint --junit <XML>` 校验 JUnit：缺失、为空、不可解析、无 testcase，或含 failure、error、skipped，都报 `TRACE-COVERAGE-JUNIT`。
- JUnit 先做良构扫描再解析：注释、CDATA、PI、DOCTYPE 只在合法位置跳过；伪 testcase 与未闭合标签一律拒绝。
- failure、error、skipped 按 local-name 识别，带命名空间前缀同样拒绝；注释或 CDATA 里的 `<failure>` 不误报。
- 传 `--commit` 或 provenance 开关会校验 XML 自报的 commit 与 ci 字段。
- provenance **不是密码学证明**，真实性由 CI 与 MR 人工核验。
- 值参数缺值统一 fail-closed exit 2（`GATE-ARGS-UNKNOWN`）。
- `check-diff` 只对 `docs/` 下受治理 Markdown 运行 lint 或 check；纯代码改动注明 `no-governed-markdown-changes`。
- `check-diff` 用 `-z` 原样解析变更列表，支持非 ASCII 与空白路径。
- `check-diff --base` 即使同时传 `--files` 也先校验为合法 commit，非法值 exit 2（`GATE-ENV-UNRECOGNIZED`）。
- 主要规则：`TRACE-COVERAGE-JUNIT`、`TRACE-JUNIT-UNATTESTED`、`TRACE-EVIDENCE-COMMIT-MISMATCH`、`CR-CLOSURE-EVIDENCE`。

## 5. 执行门禁（exec / converge / retry）

结论：`exec` 决定能不能动手，`converge` 决定做完后有没有缺口，`retry` 处理连续失败。

- 上游一般须 `effective`；TC 须 `reviewed` 或 `locked`（严格模式要人类签名链，永不 `effective`）。
- 仅精确匹配的例外补偿 TASK 对其 target 豁免；BUG 等非签发类型按契约状态，不走 `approve`。
- 变更集含 git rename 与 copy 的源和目标双侧路径，并合并工作区改动与未跟踪文件。
- 路径保留 Git `-z` 原始字节，不 trim、不去引号，匹配大小写不敏感；不能用空白、控制字符或大小写变体绕过检查。
- `--files` 只按逗号拆分、不 trim，且不再遮蔽其他越界或受保护改动（fail-closed）。
- `--base` 必须先解析为合法 commit；非 git 或读不到 git status 时，即使传 `--files` 或 `--base` 也拒绝。
- 受保护路径：`.sdlc/mcp-trust.json`、`.sdlc/cache/mcp/**`、`.sdlc/roles.yaml`、`.sdlc/exceptions/**`。
- `write_scope` 或 `doc_scope` 覆盖受保护治理路径时，即使变更集为空也报 `EXEC-SCOPE-GATE`。
- 工具产物豁免有条件：审计链须校验通过且为追加式修改，租约指纹须与最新审计事件一致，账本按 append-only 判定。
- `.sdlc/metrics/gate-failures.jsonl` 是门禁内部失败账本，永不计入 scope 与重试计数。
- `exec command` 做命令策略校验，违规报 `EXEC-CMD-DENIED`；严格模式 preflight 需同时给 `--run --role --actor`。
- `converge` 保留 Git `-z` 真实路径；缺口未闭环报 `CONVERGE-GAPS-OPEN`，闭环报 `CONVERGE-CLEAN` 并生成修复 TASK。
- 主要规则：`EXEC-CR-GATE`、`EXEC-SCOPE-GATE`、`EXEC-CMD-DENIED`、`EXEC-RETRY-LIMIT`、`EXEC-LEASE-REQUIRED`。

## 6. 阶段门与交接（stage-check / handoff）

结论：`stage-check` 是阶段唯一入口，`handoff` 负责阶段间哈希交接。

- G5 在 strict 与 legacy 都强制：DELIVERY 完整编排评审链，加上非作者人类签名的终审卡。
- 终审卡要求评审链与 `state.human_signature` 绑定当前目标哈希且验签通过，不只是哈希链；伪造 state 或无签名会被拒。
- G5 还要求一个已完成的 R6 实现租约，以及 `.sdlc/evidence/*.xml` 中通过 provenance 的 JUnit；放其他路径不会被发现。
- G6 同样要求 `.sdlc/evidence/*.xml` 的 provenance JUnit。
- legacy 项目过 G5 仍需登记带非占位 `public_key` 的非作者 human（`actors.yaml` 或 legacy `owners.yaml`）。
- 严格模式下 G3、lint、docpack 对 `reviewed` 的 TC 与 BUG 同样校验人类签名终审卡链；显式 legacy 只按历史状态兼容。
- Constitution Check（G0、preflight、G2–G4）只拒整值占位 token 或模板指令句，不误杀实质句里的 `TODO`、`FIXME` 等。
- P0 红线是否被文档遵守属人工评审与独立 Critic 义务，机器不做语义判定。
- `handoff` 绑定输入哈希与 `policy_sha256`，可检测 stale 交接单。
- 主要规则：`FLOW-PHASE-GATE`。

## 7. 评审链（review-self → review-prepare → review-submit → review-card）

结论：作者自检不等于独立评审；`accept` 之后所有类型都停在 `independent_review_passed`。

| 命令 | 作用 | 关键边界 |
|---|---|---|
| `review-self` | 作者自检 | 0 error 才同步 `self_reviewed`；失败写 `self_review_failed` |
| `review-prepare` / `review-dispatch-plan` | 生成绑定快照的评审请求与提示词 | 按 runner capability 自动派发或停下（exit 3）；送审快照剥离自辩自评节与 `<!-- critic-exclude -->` 块，`target_hash` 仍绑定原始内容 |
| `review-submit` | 提交隔离 Critic 结果 | 校验哈希、隔离与轮次；严格模式 `--role` 须在技能 `review_roles` 内，派发人须为登记的 human |
| `review-status` | 查状态与下一步 | 输出 `status`、`next_action`、`human_signature_valid` |
| `review-card` | 生成一页人类终审卡 | 重新生成会递增 `card_generation` 并改变 `card_sha256`，使旧人类签名失效 |
| `review-pack` | 生成 6 项语义 Rubric 评审包 | `--reviewer` 必填，不得默认冒充独立评审；非签发类型不走该签发链 |
| `obligations` | 列出声明性组织义务 | 输出 `declarative-only` 提示，防止误读为已强制 |

`review-status` 的 `next_action` 取值：

- 自检失败、需整改或被拒：`revise_then_review_self`。
- 签发类：`human_final_review_and_approve`（已 accepted）、`human_sign_or_reject`（`awaiting_human_review`）。
- 非签发型：`generate_review_card`（未生成卡）、`sign_review_card`（无有效签名卡）。
- 签名后：`human_mr_review_and_merge`（DELIVERY）、`mr_review_and_merge`（BUG）、`cr_closure`（CR）、`completed`（TC 或已 approved）。

签发类走 §8，非签发类走 §9；`review-pack` 与 `approve` 对非签发类型会被工具拒绝。

## 8. 签发类人类签发（approval-payload → approve）

结论：只能由 `.sdlc/actors.yaml` 登记的 `kind: human` 非作者自然人本人执行；Agent 环境调用被 `APPROVAL-AGENT-FORBIDDEN` 拒绝。

```powershell
# 1) 生成待签 canonical payload（记下此处 --date）
node docs/00-governance/scripts/sdlc-gate.cjs approval-payload --file <文档> --signer <非作者 id/姓名> --role <R#> --date <YYYY-MM-DD> > payload.txt
# 2) 用登记公钥对应私钥离线签名；namespace 必须是 sdlc-approval
ssh-keygen -Y sign -f <private-key> -n sdlc-approval payload.txt
# 3) 验签并原子写入 approval/effective；--date 必须与第 1 步一致
node docs/00-governance/scripts/sdlc-gate.cjs approve --file <文档> --signer <非作者 id/姓名> --role <R#> --date <YYYY-MM-DD> --signature payload.txt.sig
```

- 两处 `--date` 必须一致（日期参与签名载荷）；`-n sdlc-approval` 不可改。
- GPG 与 PEM（ed25519、ed448、RSA）等价支持：GPG 只导入登记公钥到临时 keyring；PEM 用登记公钥直接验签。
- 成功后 `.sdlc/reviews/<key>/state.json` 更新为 `status: approved`，`review-status` 返回 `next_action: completed`。
- 非签发类型（DELIVERY、TC、BUG、CR、REVIEW）不走 `approve`，改走 §9。

## 9. 非签发类终审卡签名（review-card-payload → 离线签名 → review-card-sign）

结论：仅用于 DELIVERY、TC、BUG、CR；签发类文档会被拒绝，必须走 §8。

前置：已有 accepted 编排评审链（`review-self → review-prepare → review-submit`），并已用 `review-card` 生成终审卡。

```powershell
# 1) 生成 SDLC-REVIEW-CARD-v1 载荷（绑定 file/target_hash/card_sha256/request_id/round/prompt_sha256/result_sha256/signer/signer_name/role/date）
node docs/00-governance/scripts/sdlc-gate.cjs review-card-payload --file <文档> --signer <非作者人类 id/姓名> --role <R#> --date <YYYY-MM-DD> > card-payload.txt
# 2) 用登记公钥对应私钥离线签名（namespace 同为 sdlc-approval）
ssh-keygen -Y sign -f <private-key> -n sdlc-approval card-payload.txt
# 3) 验签并写 state.human_signature；--date 必须与第 1 步一致；失败零写盘
node docs/00-governance/scripts/sdlc-gate.cjs review-card-sign --file <文档> --signer <同一非作者人类 id/姓名> --role <R#> --date <YYYY-MM-DD> --signature card-payload.txt.sig
```

- 两条命令在 Agent 环境（`SDLC_AGENT_RUN`、各 Agent 宿主变量、`agent_env_vars` 追加变量）都返回 `APPROVAL-AGENT-FORBIDDEN`。
- strict 与 legacy 对这两条命令一致拒绝，Agent 不能代签。
- 签字人须为 `actors.yaml` 中 `active=true`、`kind: human`、带非占位 `public_key`、登记了 `--role` 且非文档作者的自然人。
- 成功后写入 `state.human_signature`（`schema_version: review-card-signature/v1`），不改变 `card_sha256`。
- TC 与 BUG 同时写 `status: reviewed` 并同步摘要行；DELIVERY 与 CR 不改文档 status。
- 替换卡、替换 result 或 request 或 prompt、目标内容变化、复制其他文档 state、重放旧签名、`--date` 不一致，都会验签失败。
- G5 DELIVERY 在 strict 与 legacy 都校验 `state.human_signature` 验签；严格模式 G3、lint、docpack 对 `reviewed` 的 TC 与 BUG 也校验。

## 10. 上下文、任务包、审计与度量

结论：这一组命令决定谁在做、基于什么上下文、留下什么证据。

- `context build` 校验角色与 actor 授权并装配上下文，签发 Run Lease；多输出技能在严格模式必须显式 `--output`。
- 新建 TASK 用 `--feature <FEAT 编号>` 或省略；仓库尚无该 TASK 时传 `--task` 会报不存在，`--task` 只用于修订已有 TASK。
- 先起草并保存 TASK 文件，再跑 `docpack build` 与 `docpack verify`。
- `context complete` 完成或撤销 R6 实现租约并写审计指纹；改回 active 会被拒绝。
- `docpack` 引用（路径型、code 型、定位、link）须全部指向同一 `ctx.docs` 受治理文档；不匹配、非受治理、伪造编号或未 `reviewed` 的 TC 都 fail-closed。
- TC 引用只接受 `reviewed` 或 `locked`（严格模式还要人类签名终审卡链，永不 `effective`）；编号须在真实 TC 原文中按严格词边界包含，大小写无关。
- `exception` 系列是 R10 紧急例外，≤7 天，自动生成可通过 lint 与 docpack verify 的补偿 TASK。
- 例外编号契约 `EX-YYYY-NNN`，记录在 `.sdlc/exceptions/<id>.json`（`schema_version: exception/v2.1`）。
- 签名载荷 `SDLC-EXCEPTION-v2` 绑定 id、目标、`file_sha256`、`compensating_task_sha256`、期限、登记人、角色、`allow_effective`、`status`。
- 例外在 Agent 环境一律 `EXCEPTION-AGENT-FORBIDDEN` 且零写盘。
- strict 与 legacy 都要求登记带非占位公钥的 R10 human，并必须 `--signature` 验签。
- `--expires` 与 `--compensating-review` 必须是 ISO 日期时间（如 `2026-12-31T18:00:00+08:00`），**不是 TASK 编号**。
- `exception create` 必须显式传入与签名一致的 `--id`、`--task-code`、`--created-at`（缺失 exit 2）；`exception-payload` 可缺省自动分配。
- 例外失效条件：目标内容变化、签名或控制字段被篡改、status 非 active、过期、补偿任务路径或内容哈希不符。
- 严格模式只认 `.sdlc/exceptions/<id>.json`；legacy 的 `exceptions.md` 是受保护路径，仅显式 legacy 项目兼容读取。
- `metrics`、`rework`、`rework-baseline` 输出返工率、FPY、LPH、Wilson、EDD 与可读性报告。
- `rework-baseline` 没有 freeze 参数，强制 `--source measured` 与 `--r-baseline` ∈ (0,1]。
- `--h` 须正整数、`--w` 非负且 ≤h、`--commit` 7–40 位十六进制；非法参数 exit 2 且不写文件。
- `claimedRework100xSupported` 是严格布尔：没有 measured 基线不得宣称 1/100。
- `reflow` 检查逃逸归因 CR 的 48h 回流 SLA，输出逾期清单。
- `sync-standards` 默认 dry-run 只报告差异（exit 1），`--write` 前自动备份到 `.sdlc-backup/<时间戳>/`。
- 源目录为 0 个 `.md` 会拒绝（exit 2）；源少于目标 50% 须 `--force-shrink`；缺省源可用 `SDLC_KIT_STANDARDS`。

## 11. 执行期 scope 与审计锚点

结论：锚点决定整链自洽重写能不能被发现；本地锚点不算信任依据。

- `.sdlc/` 是运行时状态目录，建议加入 `.gitignore`；若把非账本产物纳入版本控制，gate 写入后需先提交基线才能与篡改区分。
- `.sdlc/cache/mcp/**` 新缓存默认豁免 scope；`write_scope` 命中该目录会被拒绝，已跟踪缓存被修改按篡改拦截。
- 未跟踪且等于模板默认值的治理种子不告警；填真实身份或公钥、改 `strict` 或锚点策略后必须先由人类提交基线。
- 严格模式审计锚点必须二选一，缺失即 G0 报 `FLOW-PHASE-GATE`、preflight 与租约校验报 `EXEC-LEASE-REQUIRED`（含 `AUDIT-ANCHOR-POLICY`）：
- `audit_anchor: external`（`install-kit init` 默认）：`SDLC_AUDIT_ANCHOR_FILE` 须指向**仓库外**不可写锚点文件且文件存在。
- 仓库内路径按 `AUDIT-ANCHOR-POLICY` 或 `AUDIT-ANCHOR-MISMATCH` 拒绝。
- `audit_anchor: not_configured` 加非空 `audit_anchor_reason`：显式书面豁免，G0 记录理由；缺理由仍 fail-closed。
- `audit push` 成功时更新外部锚点；首次建锚仅在锚点不存在时允许 bootstrap，CI 模板见 [ci-audit-anchor.md](ci-audit-anchor.md)。
- 本地 `.sdlc/audit/anchor.json` 不再作为信任依据（同仓写者可伪造）；无外部锚点时 `audit verify` 只能发现局部篡改。

## 12. 配套脚本（非 sdlc-gate 子命令）

结论：这些脚本的参数与验收口径各自独立，本页只列 `sdlc-gate` 自身参数，避免与 CLI 白名单混淆。

- `scripts/check-pilot-readiness.mjs`：试点前就绪检查（strict、锚点、宪法、公钥、R1–R10 覆盖）；单 R10 触发 `PILOT-READINESS-SIGNER-DEADLOCK`。
- `scripts/check-promotion-evidence.mjs`：校验 7 项推广证据，当前 0/7；规范见 [pilot-evidence-archive.md](pilot-evidence-archive.md)。
- `scripts/check-rule-registry.mjs`：校验每个 `rule_id` 已在 `contracts/rules.json` 登记，违规 exit 1。
- `scripts/sync-kit-contracts.mjs`：校验 kit 与仓库 contracts 镜像一致。
- `scripts/verify-all.mjs`：一键聚合校验，模式见 [CONTRIBUTING.md](../../CONTRIBUTING.md)。

声明性字段、最小团队与证据前置的完整边界见 [adoption-boundaries.md](adoption-boundaries.md)。
