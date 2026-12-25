# CLI 参考（sdlc-gate v3.0.0）

入口：`node docs/00-governance/scripts/sdlc-gate.cjs <命令> [子动作] [选项]`（项目内），或仓库内 `node tools/gate/dist/sdlc-gate.cjs`（开发态）。通用选项：`--repo-root`、`--path`、`--json`、`--junit`、`--commit`、`--require-provenance`、`--require-ci`、`--junit-out`、`--out`、`--fail-on-warn`、`--skip-kit-lock`。路径列表 `--files`/`--path`/`--paths` 仅按逗号拆分**不 trim**，保留真实首尾空白路径（空白路径按真实越界/受保护判定）。

退出码：`0` 通过；`1` 规则失败；`2` 环境/用法/版本错误；`3` 需人工后续动作（如 `review-prepare` 在 `prompt_only` 停下等待人类派发、迁移完成需处理、基线被篡改升级）。

**v3.0.0 破坏性变更（详见 [v2.1-to-v3.0.md](../migration/v2.1-to-v3.0.md)）**：

- `review-submit` 不再接受旧兼容参数 `target`（等价 `--file`）与 `rubric-file`（等价 `--report`）；未知参数一律 fail-closed（exit 2，`GATE-ARGS-UNKNOWN`）。
- `--rules` / `--exclude-rules` 现在同时接受 `contracts/rules.json` 的 `rules`（38 条机器规则电池）、`e2eRules`（14 条）与 `processRules`（31 条，v3.0.0 新增）三层规则 ID；未知规则 ID 仍报错。
- ITER 编号收紧为 `ITER-[A-Za-z0-9-]+`；RELEASE 文档编号改为独立模式 `v\d+\.\d+(\.\d+)?`（`types.json` 的 `codePatternKey` 由 `ITER` 改为 `RELEASE`）。
- 填充句门禁 `DOC-FILLER-ZERO` 现在会命中模板未替换的指引句（「本节填写「X」的确定事实；必填：…」），从模板复制未填写的文档会被 lint 拦截。
- `migrate --to v3` 仍只提供 dry-run（`--write` exit 1 拒绝，writer 计划 v3.1）。

| 命令 | 用途 | 关键参数 | 主要规则/结果 |
|---|---|---|---|
| `lint` / `check` / `trace` / `matrix` | 结构、追溯规则族；`matrix` 为 `trace` 别名（追溯矩阵 17 项检查）。`--all` 的范围按命令区分：`check --all`、`trace --all`（及 `matrix --all`）含 exec；`lint --all` 只跑 lint+trace，exec 由 `exec preflight` 独立执行（引擎对 `lint` 有意跳过 exec）。`lint --junit <XML>` 真实校验 JUnit：文件不存在/为空/无法解析/无 testcase/存在 failure\|error\|skipped 均报 `TRACE-COVERAGE-JUNIT`；failure/error/skipped 按 local-name（最后一个 `:` 之后）识别，任意数量/前导冒号 QName 前缀（如 `<j:failure>`/`<a:b:failure>`/`<:skipped>`）同样拒绝；XML 先做原始词法/良构扫描（不先全局删标签再拼接）：注释/CDATA/处理指令(PI)/DOCTYPE 仅在合法位置跳过，标签名/属性内出现注释/CDATA/PI/DOCTYPE（split-tag/插入清洗片段拼接伪标签）直接拒绝；DOCTYPE 仅允许 prolog 根前一次且支持 `[ ... ]` 内部子集/引号括号平衡；PI 伪 testcase 不计有效、CDATA/注释/PI 文本中的 `<failure>` 不误报；真实坏标签仍拒；`lint --junit` 与 `inspectJunitEvidence`（G5/G6）共用该原始 XML 良构扫描 + 实际解析 testcase 校验口径（注释/CDATA/PI/属性中的伪 testcase、split-tag/未闭合、非法根、空 suite 均不视为有效）。XML 解析为引号感知扫描（含 `parseJUnitProvenance` 对 testsuite/property 属性），属性值内合法 `>`/`<`（如 `name="x > 0"`）不误拒，未闭合/错配/非法根/坏属性仍拒；`--junit`/`--commit` 等值参数缺值统一 fail-closed exit 2（`GATE-ARGS-UNKNOWN`）。传 `--require-provenance`/`--require-ci`/`--commit`（单独传 `--commit` 也触发；`requireCi` 默认 true）时在 lint 同样校验 provenance（仅为 XML 自报 commit/ci 字段校验，**不是密码学证明**，真实性由 CI/MR 人工核验；缺 `ci=true` 或 commit 不匹配报 `TRACE-*`） | `--path`、`--rules`、`--exclude-rules`、`--junit`、`--commit`、`--require-provenance`、`--require-ci`、`--all` | `TRACE-COVERAGE-JUNIT`、`TRACE-JUNIT-UNATTESTED`、`TRACE-EVIDENCE-COMMIT-MISMATCH`、`CR-CLOSURE-EVIDENCE`（别名归并 `EXEC-CR-GATE`）等 |
| `exec [cr\|branch\|scope\|upstream\|preflight\|command\|all]` | 执行前门禁：CR、分支、write_scope、上游契约状态（一般 `effective`；TC `reviewed`/`locked` 且严格模式人类签名链、永不 `effective`；仅精确匹配的例外补偿 TASK 对其 target 豁免 `effective`；BUG 等非签发按契约状态，不走 `approve`/`effective` 状态机）、Run Lease、重试上限、命令策略（`exec command --task <TASK> --command <命令>` 报 `EXEC-CMD-DENIED`）；默认变更集仅豁免与审计/签发记录/基线一致的工具产物，TASK 写域声明受保护路径直接拒绝（受保护路径含 `.sdlc/mcp-trust.json`、`.sdlc/cache/mcp/**`、`.sdlc/roles.yaml`、`.sdlc/exceptions/**`、`docs/00-governance/exceptions.md`；新 MCP 缓存文件默认豁免 scope，例外记录须通过字段/登记 R10 human 公钥签名/目标哈希/补偿任务内容哈希校验才豁免）。变更集完整收集：解析 git rename/copy 的源+目标双侧路径、合并 git status 的工作区改动与未跟踪文件；CLI `--files` 仅按逗号拆分不 trim，保留真实首尾空白路径；路径保留 Git `-z` 原始字节（不 trim 首尾空白、不去引号，不能用首尾空白/控制字符或大小写变体绕过受保护路径/写域/工具产物检查），写域/受保护/工具产物匹配统一大小写不敏感；`--base` 额外读取基线 diff（解析 git diff 的 name-status（`-z`）/find-renames 状态码 A/R/C/M/D：A 新路径与 R/C 目标路径按新文件处理，R/C 源路径与 M/D 保持已跟踪；新增已提交的合法工具产物不误报，已跟踪修改/删除仍拦截），`--files` 不再遮蔽其他越界或受保护改动（fail-closed）。`--base` 必须先解析为合法 commit（空值、以 `-` 开头的选项型值、选项注入或非法 ref 均 fail-closed 报 `EXEC-SCOPE-GATE`，仅把解析后的 commit hash 传给 git diff）；非 git 或无法读取 git status 时即使传 `--files`/`--base` 也 fail-closed 拒绝；`converge` 同样保留 Git `-z` 真实路径（首尾空白路径计入越界/受保护检查，不 trim 规避） | `--task`、`--branch`、`--files`/`--base`、`--run`、`--role`、`--actor`、`--command`（严格模式 preflight 需 `--run --role --actor`） | `EXEC-CR-GATE`、`EXEC-SCOPE-GATE`、`EXEC-CMD-DENIED`、`EXEC-RETRY-LIMIT`、`EXEC-LEASE-REQUIRED` |
| `stage-check --phase G0..G8` | 阶段门入口/退出与交接物；G5（strict 与 legacy 均强制）校验 DELIVERY 完整编排评审链 + 非作者人类签名终审卡（`state`/`result`/`request`/`prompt`/`review-card`/`state.human_signature` 与当前目标哈希绑定且验签通过，不只是哈希链；伪造 state/任意卡片/无签名被拒）、至少一个已 `context complete` 的 R6 实现 Run Lease 与 `.sdlc/evidence/*.xml` 中通过 commit+`ci=true` provenance 的 JUnit；G6 同样要求 `.sdlc/evidence/*.xml` 通过 provenance 的 JUnit（JUnit 放在其他路径不会被发现）。legacy 项目通过 G5 仍需 `.sdlc/actors.yaml` 或 legacy `.sdlc/owners.yaml` 登记带非占位 `public_key` 的非作者 human；严格模式 G3（TC）/lint（TC/BUG）/docpack（引用 TC）对 `reviewed` TC/BUG 同样要求有效人类签名终审卡链（显式 legacy 仅 G3/lint/docpack 对 TC/BUG 上游按历史状态兼容、不做机器验签）。G0/preflight/G2–G4 的 Constitution Check 只拒整值占位 token/短语（如 `<项目名>`/`___`/纯 `TODO`/`TBD`/`FIXME`/`替换为项目名`/`请填写…`）或模板指令句 `按本项目实际要求填写`，不误杀实质句中的 `TODO`/`FIXME`/`替换为`/`请填写`/`TBD`（如 `（例：…）` 或 `<IE11>`），P0 合规内容仍由人工/独立 Critic 评审 | `--task`、`--files` | `FLOW-PHASE-GATE` |
| `handoff create\|verify` | 生成/校验阶段交接单（绑定输入哈希与 policy_sha256） | `--phase --from --to --task --doc --unresolved --exit` | handoff JSON、stale 检测 |
| `converge --file <TASK>` | 语义收敛：代码/测试证据 vs TASK 声明；`--files` 仅按逗号拆分不 trim，首尾空白路径按真实路径判定越界/受保护（不 trim 为写域内路径）；默认从 `git status` 的 `-z` 原始输出（全量未跟踪文件）保留真实路径 | `--files a,b`（不传则读 git status） | `CONVERGE-GAPS-OPEN`、`CONVERGE-CLEAN`、append-only 修复 TASK |
| `review-self` | 作者自检（不能替代独立评审）；0 error 才同步状态 `self_reviewed`（已有通过态且哈希一致时保留），失败写 `self_review_failed`，`review-status` 返回 `next_action=revise_then_review_self` | `--file [--role --actor]` | `pass_for_independent_review` / `needs_fix` |
| `review-prepare` / `review-dispatch-plan` | 生成绑定快照的评审请求/提示词；按 runner capability 决定自动派发或停下（停下时 exit 3）；**v3.0.0 起送审快照与 prompt 会剥离自辩/自评节与 `<!-- critic-exclude -->` 块**（`target_hash` 仍绑定原始送审内容） | `--file [--skill --role --actor --run --round]` | 输出 `prompt-rN.md` / `request-rN.json`；`REVIEW-DISPATCH-REQUIRED` |
| `review-submit` | 提交隔离 Critic 结果（哈希/隔离/轮次校验）；`accept` 后对所有类型先停在 `independent_review_passed`（TC/BUG 不再自动置 `reviewed`），非签发类型随后须走 `review-card → review-card-payload → 非作者人类离线签名 → review-card-sign` 才闭环（仅签后 TC/BUG 写 `status=reviewed`；DELIVERY/CR 不改 status）；仅 `review-pack`/`approve` 对非签发类型拒绝（`approve` 仍拒绝所有非签发类型）；accept 文案按签发/非签发类型区分 | `--file --report [--request] [--reviewer --role --actor] [--bump] [--allow-machine-lint-warnings]`（**v3.0.0 已移除旧兼容参数 target / rubric-file**） | 严格模式 `--role` 须在技能 `review_roles` 内且派发人为 `actors.yaml` 登记的 human；`REVIEW-*`/`ROLE-*` |
| `review-status` / `review-card` | 查询状态 / 生成一页人类终审卡（含组织流程义务提示；非签发型卡文案指引 `review-card-sign`）；重新生成终审卡会递增卡内 `card_generation` 并改变 `card_sha256`，使旧人类签名失效（当前状态内）；`review-status` 输出 `status`/`next_action`/`human_signature_valid`：`revise_then_review_self`（自检失败/需整改/被拒）、`human_final_review_and_approve`（签发类 accepted）、`generate_review_card`（非签发型 accepted 未生成卡）、`human_sign_or_reject`（签发类 awaiting_human_review）、`sign_review_card`（非签发型 awaiting_human_review 且无有效签名卡）、`human_mr_review_and_merge`（DELIVERY 签名后）、`completed`（TC 签名后/approved）、`mr_review_and_merge`（BUG 签名后）、`cr_closure`（CR 签名后） | `--file` | 下一步动作、五问、证据表；声明性义务提示**非机器强制** |
| `review-card-payload` | 仅非签发类型（DELIVERY/TC/BUG/CR）：校验有效 accepted 评审链与 `.sdlc/reviews/<key>/review-card.md`（哈希/目标一致）后输出 `SDLC-REVIEW-CARD-v1` 人类签名载荷（逐行绑定 `file/target_hash/card_sha256/request_id/round/prompt_sha256/result_sha256/signer/signer_name/role/date`）；`--json` 输出结构化含 `payload`/`payload_sha256` 与绑定字段；Agent 环境拒绝（`APPROVAL-AGENT-FORBIDDEN`）；签发类型拒绝（须走 `approval-payload → approve`） | `--file --signer <非作者人类 id\|姓名> --role <R#> [--date YYYY-MM-DD] [--json]` | `APPROVAL-AGENT-FORBIDDEN`、`APPROVAL-SIGNATURE-REQUIRED`、`ROLE-SIGNER-NOT-ALLOWED`、`REVIEW-*` |
| `review-card-sign` | 仅非签发类型：人类终审卡离线签名回写（Agent 环境拒绝，strict/legacy 均拒）；校验非作者 active `kind:human` actor/角色/非占位公钥/accepted 链+卡/目标哈希/`--date` 与载荷一致/`verifyApprovalSignature` 通过后写 `state.human_signature`（`schema_version=review-card-signature/v1`，含 signer/role/date/payload_sha256/signature/signed_at；不改 `card_sha256`）；失败零写盘；签名成功后 TC/BUG 写 `status=reviewed` 并同步摘要行，DELIVERY/CR 不改文档 status | `--file --signer <非作者人类 id\|姓名> --role <R#> [--date YYYY-MM-DD] --signature <签名文件\|base64> [--json]` | `APPROVAL-AGENT-FORBIDDEN`、`APPROVAL-SIGNATURE-REQUIRED`、`APPROVAL-SIGNATURE-INVALID`、`ROLE-SIGNER-NOT-ALLOWED`、`REVIEW-RESULT-STALE` |
| `review-pack` | 仅生成 6 项语义 Rubric 评审包（剥离自辩节）与 `target_content_sha256`；`--reviewer` 必填（不得默认冒充独立评审）；评审结论仍须经 `review-submit` 绑定证据并由 `approve` 签发链生效；非签发类型不走该评审包签发链 | `--file <文档> [--mode independent\|self-review] --reviewer <评审模型/评审人标识> [--bump patch\|minor\|major] [--out-dir <目录>]` | 评审包 JSON / Critic 阅读版 Markdown、目标内容哈希；非法 `--mode`/缺 `--reviewer` exit 2 |
| `obligations` | 列出某文档类型的声明性组织义务（防误读为已强制） | `--type <TYPE>` | `declarative-only` 提示（`requiresMrReview`/`dualSignRecommended`/`rowCloseGate` 等） |
| `approve` | 七步人类签发；严格模式以 `actors.yaml` 为签发人唯一注册表，验签并拒绝 Agent 环境（含 `SDLC_AGENT_RUN`）；GPG 验签只导入登记公钥到临时 keyring；签发成功后同步评审状态 `approved` | `--signer --signature [--role --date]` | `APPROVAL-AGENT-FORBIDDEN`、`APPROVAL-SIGNATURE-*` |
| `approval-payload` | 生成待签 canonical payload（`--date` 参与签名，必须与 `approve` 所用日期一致） | `--file --signer [--role --date]` | `SDLC-APPROVAL-v1` |
| `audit verify\|export\|push` | hash-chain 审计校验（含外部锚点）、导出、推送（成功时写仓库外锚点；首次 `--init-anchor` bootstrap） | `--out --url --token --init-anchor` | `AUDIT-CHAIN-BROKEN`、`AUDIT-ANCHOR-MISMATCH` |
| `exception create\|list\|verify` / `exception-payload` | R10 紧急例外（≤7 天，自动生成可通过 `lint --path` 与 `docpack verify --path` 的补偿评审 TASK，draft/reviewed/effective 目标均可）；编号契约 `EX-YYYY-NNN`（如 `EX-2026-001`），记录路径 `.sdlc/exceptions/<id>.json` 且固定 `schema_version: exception/v2.1`；签名载荷 `SDLC-EXCEPTION-v2` + 排序键规范化 JSON 一行（目标键为 `target`），绑定 id/目标与 `file_sha256`/补偿任务（路径/编号/**内容字节哈希 `compensating_task_sha256`**，由工具确定性生成经 `docpack refresh` 后计算，payload 与 create 对同一字段一致）/期限/登记人/角色/创建时间/`allow_effective`/`status`；strict 与 legacy 均要求登记 `kind: human` 且含非占位公钥的 R10、必须 `--signature` 验签；`exception create` 与 `exception-payload` 在 Agent 环境（含 `SDLC_AGENT_RUN` 与 `.sdlc/config.yaml#agent_env_vars` 追加变量）下严格与 legacy 均被 `EXCEPTION-AGENT-FORBIDDEN` 拒绝且零写盘；`--expires`/`--compensating-review` 必须是 ISO 日期时间（如 `2026-12-31T18:00:00+08:00`），**不是 TASK 编号**；`exception-payload` 可选 `--id/--task-code/--created-at/--type/--allow-effective`（缺省自动分配并在 `--json` 输出）；`exception create` 必须显式传入与签名一致的 `--id/--task-code/--created-at`（缺失 exit 2）。目标内容变化（`computeContentHash != file_sha256`）、篡改签名/控制字段、status 非 active、非法 `schema_version`、过期、补偿任务路径不符合 `TASK-EX-NN-NN` 派生路径（`docs/tasks/ex/ex-task-NN-NN-compensating-review.md`）或缺失/绑定不符/**补偿任务文件内容哈希与 `compensating_task_sha256` 不一致（含 refresh 改写任务正文）**均失效；strict 模式只认 `.sdlc/exceptions/<id>.json`，禁用 legacy `docs/00-governance/exceptions.md`（该文件为受保护路径），仅显式 legacy 项目兼容读取 md 行且严格校验（状态有效/active、真实日历日期、批准人/登记人非空非占位非角色码、`allow_effective` 为 `true/TRUE/是`） | `--file --actor --expires --compensating-review --reason`、`[--id --task-code --created-at --type --allow-effective --json]`、`--signature` | `EXCEPTION-*`（`EXCEPTION-INVALID` / `EXCEPTION-SIGNATURE-REQUIRED` / `EXCEPTION-SIGNATURE-INVALID` / `EXCEPTION-EXPIRED` / `EXCEPTION-NO-COMPENSATING-TASK` / `EXCEPTION-AGENT-FORBIDDEN`） |
| `retry status\|resolve` | 查看/解除同 TASK/rule 连续失败上限 | `--task --rule --decision --note --limit` | `EXEC-RETRY-LIMIT` |
| `reflow` | 逃逸归因 CR 48h 规则回流 SLA 检查 | `[--now --hours]` | 逾期/缺 `gate_improvement_ref` 清单 |
| `metrics` / `rework` / `rework-baseline` | 返工率/FPY/LPH/Wilson/EDD/可读性报告；冻结基线 | `metrics`：`--input --write --freeze-baseline`；`rework`：`--input --baseline`；`rework-baseline`：`--id --r-baseline --h --w --source measured --commit [--out]`（无 freeze 参数；强校验：`--source` 精确等于 `measured`、`--r-baseline` ∈ (0,1]、`--h` 正整数、`--w` 非负整数且 ≤h、`--commit` 7–40 位十六进制；非法参数 exit 2 且不写/不覆盖目标文件） | `claimedRework100xSupported` 严格布尔 |
| `runners capability` | 读 `.sdlc/runners.yaml` 判定派发能力 | — | 默认 `prompt_only` |
| `docpack build\|refresh\|verify` | 任务包 C 区切片生成/校验；非外部引用统一权威解析：`引用的文档`（路径型/code型）、`定位`、link 若同时给出须全部指向同一 `ctx.docs` 受治理文档，不匹配/非受治理文件/伪造编号/未 `reviewed` 的 TC fail-closed（切片只来自真实受治理文档，不得从任意含 `---` 文件取切片或嵌入伪造内容）；TC 引用仅接受 `reviewed`/`locked`（严格模式还校验有效人类签名终审卡链；永不 `effective`；手改 reviewed 被拒；TC 编号空/`—` 定位按编号回退，显式定位不匹配仍拒；编号须在真实 TC raw 严格词边界包含、大小写无关）；一般上游须 `effective`，BUG 等非签发类型按契约状态，仅精确匹配且校验通过的例外补偿 TASK 豁免其 target 的 `effective` 要求；build/verify/lint 同口径 | `--task --path --allow-draft-upstream --filter-*` | `TASK-SLICE-SET-MATCH`、`TASK-UPSTREAM-NOT-EFFECTIVE` |
| `pre-release` | 发布前静态准出：等价 `check`（lint+trace）全族与 kit 版本锁，0 error 可通过 | `--path`、`--rules`、`--exclude-rules`、`--fail-on-warn`、`--skip-kit-lock` | `TRACE-*`、`INSTALL-VERSION-LOCK`、`FLOW-*` |
| `sync-standards` | 把 kit 的 `docs/standards/` 同步到项目 `docs/standards/`；默认 dry-run 仅报告差异（有差异 exit 1）；`--write` 前自动备份到 `.sdlc-backup/<时间戳>/`；源目录缺省或 0 个 `.md` 拒绝（exit 2），源少于目标 50% 须显式 `--force-shrink` | `--source-dir <kit的docs/standards> [--target-dir <目录>] [--write] [--force-shrink]`（缺省源可用环境变量 `SDLC_KIT_STANDARDS`） | 差异/已同步清单、备份目录；排除的既有文件保留不删 |
| `check-diff` | 增量文档门禁：只对 `docs/` 下受治理 Markdown 运行 lint/check（纯代码/配置改动跳过并注明 `no-governed-markdown-changes`）；git 变更列表使用 `-z` 原样解析，支持非 ASCII/空白 docs 路径不再误跳过；`--base` 即使同时传 `--files` 也先校验为合法 commit（空值/选项型值/注入/非法 ref fail-closed exit 2 `GATE-ENV-UNRECOGNIZED`）；`--files` 仅按逗号拆分不 trim | `--base <ref>`、`--files a,b`、`--mode lint\|check`、`--junit <XML>`、`--branch <分支名>` | 增量 lint/trace 结果、`GATE-ENV-UNRECOGNIZED` |
| `migrate [--to v3 --dry-run]` | 旧状态确定性迁移；v3 迁移就绪计划（**v3.0.0 仍禁写**：`--write` exit 1 拒绝，writer 计划 v3.1） | `--path --write --date --to` | 备份/回滚步骤 |
| `context build` | 角色/actor 授权与上下文装配、Run Lease；多输出技能严格模式必须显式 `--output`，单输出自动填充；新建 TASK 时用 `--feature <FEAT编号>` 或省略（仓库尚无该 TASK 时传 `--task` 会报不存在；`--task` 仅用于修订已有 TASK），先起草保存 TASK 文件再 `docpack build/verify` | `--skill --role --actor --output --feature --task --max-tokens` | `ROLE-*` |
| `context complete` | 完成/撤销 R6 实现 Run Lease（写审计指纹；completed 租约改回 active 被拒绝）；G5 要求至少一个已完成的 R6 实现租约 | `--run <Run Lease id> [--status completed\|revoked] [--artifact <证据路径>]` | 租约状态/`GATE-ARGS-*` |
| `inventory` / `dependency-index` | 文档清单/依赖索引 | `--write --out` | — |

角色与签发权限详见 [roles-and-review-v2.1.md](roles-and-review-v2.1.md)；技能包安装见 [role-bundles-and-demo.md](role-bundles-and-demo.md)。

## 严格模式人类签发（`approve`）操作步骤

只能由 `.sdlc/actors.yaml` 登记的 `kind: human` 非作者自然人本人执行（Agent 环境调用被 `APPROVAL-AGENT-FORBIDDEN` 拒绝）：

```powershell
# 1) 生成待签 canonical payload（记下此处 --date）
node docs/00-governance/scripts/sdlc-gate.cjs approval-payload --file <文档> --signer <非作者 id/姓名> --role <R#> --date <YYYY-MM-DD> > payload.txt
# 2) 使用 actors.yaml 登记公钥对应私钥离线签名；namespace 必须是 sdlc-approval（2.1 默认）
ssh-keygen -Y sign -f <private-key> -n sdlc-approval payload.txt
# 3) 验签并原子写入 approval/effective；--date 必须与第 1 步完全一致，--signature 可传 .sig 文件或 base64
node docs/00-governance/scripts/sdlc-gate.cjs approve --file <文档> --signer <非作者 id/姓名> --role <R#> --date <YYYY-MM-DD> --signature payload.txt.sig
```

- 两处 `--date` 必须一致（日期参与签名载荷）；`-n sdlc-approval` 不可改。
- GPG/OpenPGP 与 PEM（ed25519/ed448/RSA）等价支持：GPG 仅把 `actors.yaml` 登记公钥导入临时 keyring 验签，不读取默认 keyring；PEM 用登记公钥直接验签。
- `approve` 成功后 `.sdlc/reviews/<key>/state.json` 更新为 `status: approved` 且 `review-status` 返回 `next_action: completed`。
- 非签发类型（`DELIVERY`/`TC`/`BUG`/`CR`/`REVIEW`）不走 `approve`，仅 `review-pack` 与 `approve` 会被工具拒绝；各类型正确流程见 [quickstart.md](quickstart.md) §5 与 kit `README.md`。

## 非签发类型人类终审卡签名（`review-card-payload` → 离线签名 → `review-card-sign`）

仅用于 `DELIVERY`/`TC`/`BUG`/`CR`；签发类文档（`requiresApprovalSignature=true`）会被拒绝，必须走上面的 `approval-payload → approve`。签名前须已有有效 accepted 编排评审链（`review-self → review-prepare → review-submit`）并执行过 `review-card` 生成 `.sdlc/reviews/<key>/review-card.md`：

```powershell
# 1) 生成 SDLC-REVIEW-CARD-v1 人类签名载荷（绑定 file/target_hash/card_sha256/request_id/round/prompt_sha256/result_sha256/signer/signer_name/role/date；记下 --date）
node docs/00-governance/scripts/sdlc-gate.cjs review-card-payload --file <文档> --signer <actors.yaml 登记的非作者人类 id/姓名> --role <R#> --date <YYYY-MM-DD> > card-payload.txt
# 2) 使用登记公钥对应私钥离线签名（namespace 同为 sdlc-approval）
ssh-keygen -Y sign -f <private-key> -n sdlc-approval card-payload.txt
# 3) 验签并写 state.human_signature；--date 必须与第 1 步完全一致；失败零写盘
node docs/00-governance/scripts/sdlc-gate.cjs review-card-sign --file <文档> --signer <同一非作者人类 id/姓名> --role <R#> --date <YYYY-MM-DD> --signature card-payload.txt.sig
```

- 两条命令在 Agent 自动化环境（`SDLC_AGENT_RUN`、`CLAUDECODE`/`CODEX_AGENT`/`DOUBAO_AGENT`/`OPENCODE_AGENT` 等及 `.sdlc/config.yaml#agent_env_vars` 追加变量）均返回 `APPROVAL-AGENT-FORBIDDEN`；strict/legacy 一致拒绝。
- 签字人须为 `.sdlc/actors.yaml` 登记的 `active=true`、`kind: human`、带非占位 `public_key`、登记了 `--role` 且非文档作者的自然人；`--signature` 传 `.sig` 文件路径或 base64/原始签名材料；GPG/PEM 同样可用。
- 成功后写入 `state.human_signature`（`schema_version: review-card-signature/v1`：`signer_id/signer_name/role/date/payload_sha256/signature/signed_at`），不改变 `card_sha256`；**TC/BUG 同时写 `status: reviewed` 并同步摘要行**，DELIVERY/CR 不改文档 status。替换卡/result/request/prompt、目标内容变化、复制其他文档 state、重放旧签名或 `--date` 不一致均被 `validateOrchestratedState`/`review-card-sign` 拒绝；重新执行 `review-card` 会递增 `card_generation` 并改变 `card_sha256`，使旧人类签名失效（当前状态内；本地整仓回滚仍属 R15 本地信任边界）。
- G5 DELIVERY 在 strict 与 legacy 均强制校验 `state.human_signature` 验签（legacy 项目仍需 `.sdlc/actors.yaml` 或 legacy `.sdlc/owners.yaml` 中登记带非占位 `public_key` 的非作者 human）；严格模式 G3（TC）/lint（TC/BUG）/docpack（引用 TC）对 `reviewed` TC/BUG 也会校验 `state.human_signature` 验签；显式 legacy（`strict:false`+`strict_reason`）仅 G3/lint/docpack 对 TC/BUG 上游按历史状态兼容、不做机器验签。

## 执行期 scope 与审计锚点（v2.1.x 现行）

- `exec preflight/scope` 默认变更集不再按路径无条件豁免 `.sdlc` 工具产物：`.sdlc/audit/events.jsonl` 须链校验通过且相对基线为追加式修改、`.sdlc/runs/*.yaml` 须指纹与最新审计事件一致、`.sdlc/**/*.jsonl` 账本类产物统一按 append-only 判定；伪造租约、自洽重写/截断审计日志、已跟踪的非账本工具产物被改均报 `EXEC-SCOPE-GATE`。`.sdlc/metrics/gate-failures.jsonl` 为门禁内部失败账本，永不计入 scope 与重试计数。
- 工具产物落盘约定：`.sdlc/` 为 gate 运行时状态目录，建议加入项目 `.gitignore`；若将 `.sdlc/reviews/**` 等非账本工具产物纳入版本控制，gate 合法写入也会被要求先提交基线（`EXEC-SCOPE-GATE` 文案提示），以便与篡改区分。`.sdlc/cache/mcp/**` 新缓存文件默认豁免 scope（`write_scope` 声明命中该目录会被拒绝；已跟踪缓存被修改按篡改拦截）；`.sdlc/mcp-trust.json`、`.sdlc/roles.yaml`、`.sdlc/exceptions/**`、`docs/00-governance/exceptions.md` 为受保护路径，`.sdlc/exceptions/EX-*.json` 必须通过字段/登记公钥签名/目标哈希/补偿任务（含 `compensating_task_sha256` 内容哈希）校验才豁免 scope。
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