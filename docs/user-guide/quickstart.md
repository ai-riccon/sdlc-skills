# 快速开始（Quickstart）

## 1. 环境

Node.js >= 20、PowerShell 7+（`pwsh`）、Git。无需任何特定 Agent 工具或宿主 hook；不同 Agent 工具的接入面见 [adapters/README.md](../../adapters/README.md)。

## 2. 安装技能包与项目 kit

```powershell
# 仓库根目录：安装 16 个技能到本机 Agent 技能目录（备份旧版本后覆盖）
pwsh -NoProfile -File install.ps1 -Force

# 新项目初始化（临时目录验证时用 -ProjectRoot）
pwsh -NoProfile -File sdlc-install/scripts/install-kit.ps1 -Action init -ProjectRoot D:\work\demo-app

# 已有 v2.0 项目升级：先备份，再升级
pwsh -NoProfile -File sdlc-install/scripts/install-kit.ps1 -Action upgrade -ProjectRoot D:\work\demo-app
```

## 3. 团队首次配置（建议在项目根，严格模式基座）

严格模式下 G0 与 `exec preflight` 需要以下治理文件齐备、可解析且由人类提交基线（缺一会 fail-closed）：

1. 参考 `docs/00-governance/governance-seeds/actors.yaml.template` 创建 `.sdlc/actors.yaml`：每人 `id/name/roles/public_key`（SSH/GPG 公钥，`kind: human`；Agent 单独登记 `kind: agent` 且 `signer_for` 为空）。
2. `.sdlc/config.yaml`：`install-kit init` 默认生成 `strict: true` 与 `audit_anchor: external`。审计锚点必须显式二选一：设置 `SDLC_AUDIT_ANCHOR_FILE` 指向仓库外不可写路径（CI 产物/远端，`audit push` 成功时会更新该锚点），或把配置显式改为 `audit_anchor: not_configured` 并填写非空 `audit_anchor_reason` 书面豁免；否则 G0/preflight 按 `AUDIT-ANCHOR-POLICY` 拒绝。legacy 兼容必须由 R10 显式写 `strict: false` + 非空 `strict_reason`。
3. 复制 `docs/00-governance/governance-seeds/constitution.yaml.template` 为 `.sdlc/constitution.yaml`，填写真实 `project` 与项目级原则/P0 红线（原样复制含占位值的模板会被拒）。Constitution Check（G0、preflight、G2/G3/G4）只做文件存在/结构/非占位校验：YAML 可解析为对象、project 非空且非整值占位（`<项目名>`/`___`/纯 `TODO`/`TBD`/`FIXME`/短占位指令如 `替换为项目名`/`请填写…` 等）、principles 非空且至少 1 条非占位实质内容、不含模板指令句 `按本项目实际要求填写`；实质句中出现 `TODO`/`FIXME`/`替换为`/`请填写`/`TBD` 字样不会误杀（如「代码评审不得遗留 TODO/FIXME 标记」）。P0 红线/优先级/ADR 覆盖是否被文档实际遵守属于人工评审与独立 Critic 义务，机器不做内容语义自动判定。
4. 参考 `runners.yaml.template` 写 `.sdlc/runners.yaml`：默认 `prompt_only`；只有已验证可创建独立只读会话的 runner 才声明 `subagent_dispatch`。
5. 治理种子基线：未跟踪且内容等于模板/`init` 默认值的种子可被门禁识别豁免；一旦填写真实身份/公钥或修改 `strict`/审计锚点策略，必须由人类提交进版本库，否则 `exec preflight` 会判受保护越界。建议将 `.sdlc/` 运行时目录加入 `.gitignore`（gate 独占工具产物；非账本类产物若被跟踪，gate 合法写入后需先提交基线才能通过 preflight）。
6. 基座自检：

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G0
```

7. 团队就绪自检（试点/推广前，在 sdlc-skills 仓库根执行；新项目默认 `audit_anchor: external` 需先按 [ci-audit-anchor.md](ci-audit-anchor.md) 配置仓库外锚点并 bootstrap）：

```powershell
node scripts/check-pilot-readiness.mjs --project-root D:\work\demo-app --require-external-anchor
```

命令会检查 strict/锚点/宪法/actors 公钥与 R1–R10 覆盖、逐文档类型校验非作者签发可行性（ITER 需 ≥2 名活跃 R10），并提示 `prompt_only` 人工派发与 CI 锚点前置。

## 4. 按角色启动任务

```powershell
# R1 需求负责人启动需求编写：--output 传的是受管文档类型（prd/mod/feat），不是输出文件路径
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-requirements --role R1 --actor licon --output prd

# 仅当仓库已存在该 FEAT 时，才可加 --feature FEAT-XXX 让上下文聚焦该特性（新项目先从 PRD → MOD → FEAT 逐级起草）
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-requirements --role R1 --actor licon --output feat --feature FEAT-AUTH-01

# 只有对应角色允许的 skill/单据类型才能启动；越权返回 ROLE-UNAUTHORIZED-SKILL / ROLE-UNAUTHORIZED-DOC
```

### 按角色最小权限安装（可选）

每个角色只安装自己允许启动的技能，避免模型误触发其他角色 skill。即使绕过安装目录，`context build` 仍会以 `ROLE-UNAUTHORIZED-SKILL` fail-closed。

```powershell
# 查看某角色允许启动的 skill（不写盘）
pwsh -NoProfile -File scripts/install-role-bundle.ps1 -Role R1 -List
# 预览将复制哪些文件
pwsh -NoProfile -File scripts/install-role-bundle.ps1 -Role R6 -TargetDir D:\tmp\sdlc-role-R6 -DryRun
# 实际安装（幂等：重复运行只更新内容有变化的文件）
pwsh -NoProfile -File scripts/install-role-bundle.ps1 -Role R6 -TargetDir D:\tmp\sdlc-role-R6
```

安装结果：`<target>/skills/<allowed-skill>/...` 只含该角色 `allowed_skills` 对应的技能目录，外加 `role-bundle.json`（包版本、角色、技能列表、权限摘要、文件 sha256 清单）。

注意事项：

- 每个角色使用**独立目录**，不要把多个角色装到同一个 Agent 工作目录。
- `role-bundle.json` 只记录权限摘要，不作为授权源；门禁始终读项目内受保护的 `contracts/roles/permissions.json`。
- 升级技能包后重新运行同一命令即可；不要手工编辑 `.gitignore` 或删除 `role-bundle.json` 绕过校验。
- 任何角色都不安装 `sdlc-install`、`sdlc-governance`（仅 R10 可启动）。

## 5. 关键命令链（0→1 最小闭环）

> 前置条件：以下命令在项目根执行；已完成 §2–§3 的治理基座，并且 TASK 引用的上游文档为受治理文档且处于契约状态：一般须 `effective`；TC 引用须为 `reviewed`（兼容 `locked`；严格模式须有效人类签名终审卡链；TC 永不 `effective`）；仅精确匹配的例外补偿 TASK 对其 target 豁免 `effective`；BUG 等其他非签发类型按契约状态（不走 `approve`/`effective` 状态机）。严格模式下 `exec preflight` 还要求 TASK 已生效、`docpack verify` 通过、处于合规分支并持有绑定该 TASK 的 R6 实现 Run Lease。一次 run 只能绑定一个角色/技能/输出类型，换目标需重新 `context build`。

### G3 任务包（TASK）：`sdlc-to-tasks` 租约

```powershell
# 新建 TASK 时 context build 用 --feature（或省略），不要传仓库尚不存在的 --task（--task 仅用于修订已有 TASK）
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-tasks --role R6 --actor zhaomin --output task --feature FEAT-AUTH-01
# 先按 task-pack 模板起草并保存合法命名的 TASK 文件（如 docs/tasks/auth-task-02-01-freeze.md，frontmatter code: TASK-AUTH-02-01），再运行 docpack build/verify；docpack 需要读取已存在的 TASK 文件
# 上游一般须 effective；TC 为 reviewed/locked（严格模式人类签名链、永不 effective）；仅精确匹配例外补偿 TASK 对 target 豁免 effective；BUG 等非签发按契约状态
# docpack 非外部引用统一权威解析：引用的文档（路径型/code型）/定位/link 须指向同一 ctx.docs 受治理文档（不匹配/非受治理/伪造/未 reviewed TC fail-closed）
node docs/00-governance/scripts/sdlc-gate.cjs docpack build --path docs/tasks/auth-task-02-01-freeze.md
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --path docs/tasks/auth-task-02-01-freeze.md
node docs/00-governance/scripts/sdlc-gate.cjs review-self --file docs/tasks/auth-task-02-01-freeze.md --role R6 --actor zhaomin
# 默认 prompt_only：review-prepare 返回 exit 3 表示必须停下交人类新会话派发 Critic，回传 critic-result.json 后用 review-submit 提交
node docs/00-governance/scripts/sdlc-gate.cjs review-prepare --file docs/tasks/auth-task-02-01-freeze.md --skill sdlc-to-tasks --role R6 --actor zhaomin --run <TASK_RUN_ID>
node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file docs/tasks/auth-task-02-01-freeze.md --report critic-result.json --role R10 --actor <评审派发自然人>
node docs/00-governance/scripts/sdlc-gate.cjs review-card --file docs/tasks/auth-task-02-01-freeze.md
# 人类严格签发（--date 两处一致；详见下文「严格模式人类签发步骤」）
node docs/00-governance/scripts/sdlc-gate.cjs approval-payload --file docs/tasks/auth-task-02-01-freeze.md --signer <非作者人类 id/姓名> --role R6 --date <YYYY-MM-DD> > payload.txt
ssh-keygen -Y sign -f <private-key> -n sdlc-approval payload.txt
node docs/00-governance/scripts/sdlc-gate.cjs approve --file docs/tasks/auth-task-02-01-freeze.md --signer <非作者人类 id/姓名> --role R6 --date <YYYY-MM-DD> --signature payload.txt.sig
```

### G4 开工门禁（R6 实现）：`sdlc-implement` 租约

```powershell
git checkout -b feat/auth/TASK-AUTH-02-01
# 实现技能产出类型为 DELIVERY；租约必须绑定当前 TASK（与上面 TASK 评审的 sdlc-to-tasks 租约分开）
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-implement --role R6 --actor zhaomin --task TASK-AUTH-02-01 --output delivery
node docs/00-governance/scripts/sdlc-gate.cjs exec preflight --task TASK-AUTH-02-01 --run <IMPL_RUN_ID> --role R6 --actor zhaomin --branch feat/auth/TASK-AUTH-02-01
```

### G5 实现与交付：编排评审 + MR + CI 闭环

```powershell
# 代码/测试/DELIVERY 在 write_scope 内；DELIVERY 非签发类型，必须走编排评审链形成人类终审卡并完成人类离线签名（不走 approve；review-pack/approve 被工具拒绝）
node docs/00-governance/scripts/sdlc-gate.cjs review-self --file docs/tasks/<DELIVERY 路径>.md --role R6 --actor zhaomin
node docs/00-governance/scripts/sdlc-gate.cjs review-prepare --file docs/tasks/<DELIVERY 路径>.md --skill sdlc-implement --role R6 --actor zhaomin --run <IMPL_RUN_ID>
node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file docs/tasks/<DELIVERY 路径>.md --report critic-result.json --role <评审角色> --actor <评审派发自然人>
node docs/00-governance/scripts/sdlc-gate.cjs review-card --file docs/tasks/<DELIVERY 路径>.md
# 人类终审卡签名（DELIVERY/TC/BUG/CR 共用；由非作者人类在可信终端执行；Agent 环境两条命令均被 APPROVAL-AGENT-FORBIDDEN 拒绝）
node docs/00-governance/scripts/sdlc-gate.cjs review-card-payload --file docs/tasks/<DELIVERY 路径>.md --signer <非作者人类 id/姓名> --role <R#> --date <YYYY-MM-DD> > card-payload.txt
ssh-keygen -Y sign -f <private-key> -n sdlc-approval card-payload.txt
node docs/00-governance/scripts/sdlc-gate.cjs review-card-sign --file docs/tasks/<DELIVERY 路径>.md --signer <非作者人类 id/姓名> --role <R#> --date <YYYY-MM-DD> --signature card-payload.txt.sig
# JUnit 必须归档到 .sdlc/evidence/*.xml，stage-check G5/G6 只扫描该目录（放其他路径会被判缺少证据）
node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/tasks/<DELIVERY 路径>.md --junit .sdlc/evidence/junit.xml --commit <sha> --require-provenance --require-ci
node docs/00-governance/scripts/sdlc-gate.cjs trace --junit .sdlc/evidence/junit.xml --commit <sha> --require-provenance --require-ci
# 交付后结束 R6 实现 Run Lease（G5 要求至少一个已完成且审计指纹一致的 R6 实现租约）
node docs/00-governance/scripts/sdlc-gate.cjs context complete --run <IMPL_RUN_ID> --artifact .sdlc/evidence/junit.xml
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G5 --task TASK-AUTH-02-01
```

说明：TASK 的评审必须使用 `sdlc-to-tasks` 签发的租约；`sdlc-implement`/DELIVERY 不得用自身租约评审 TASK。`review-submit accept` 对所有类型先停在 `independent_review_passed`（TC/BUG 不再自动置 `reviewed`）：DELIVERY/TC/BUG/CR 由非作者人类执行 `review-card → review-card-payload → 离线签名 → review-card-sign`（`SDLC-REVIEW-CARD-v1` 绑定 file/target_hash/card_sha256/request_id/round/prompt_sha256/result_sha256/signer/signer_name/role/date；失败零写盘；`--date` 两处一致）；签名成功后仅 TC/BUG 写 `status=reviewed`，DELIVERY/CR 不改文档 status；随代码 MR 与 CI 合入（不走 `approve`）。`review-status` 的 `next_action` 按类型与状态返回（自检失败=`revise_then_review_self`；accepted 未生成卡：签发型=`human_final_review_and_approve`、非签发型=`generate_review_card`；`awaiting_human_review` 且无有效签名卡=`sign_review_card`（返回 `human_signature_valid=false`）；签名后 DELIVERY=`human_mr_review_and_merge`、TC=`completed`、BUG=`mr_review_and_merge`、CR=`cr_closure`；签发型 `awaiting_human_review`=`human_sign_or_reject`、`approved`=`completed`）；只有 `review-pack`/`approve` 对非签发类型被工具拒绝。`lint --junit` 真实校验 JUnit（缺失/为空/不可解析/无 testcase/失败或跳过均报 `TRACE-COVERAGE-JUNIT`；先做原始 XML 词法/良构扫描，不先全局删标签再拼接：注释/CDATA/处理指令(PI)/DOCTYPE 仅在合法位置跳过，标签内/属性内插入即拒（split-tag/非良构 fail-closed），DOCTYPE 仅 prolog 根前一次且支持 `[ ... ]` 内部子集；PI 伪 testcase 不计有效、CDATA/注释/PI 文本中的 `<failure>` 不误报；failure/error/skipped 按 local-name 识别，任意数量/前导冒号 QName 前缀如 `<j:failure>`/`<a:b:failure>`/`<:skipped>` 同样拒绝；`lint --junit` 与 `inspectJunitEvidence` 共用该良构扫描+实际 testcase 校验，注释/CDATA/PI/属性伪 testcase、未闭合、空 suite 不列 valid；解析引号感知，testsuite/property 属性值内合法 `>`/`<` 如 `name="x > 0"` 不误拒），值参数缺值 exit 2，传 `--commit`（即使未显式传 `--require-provenance`）也会按默认 `requireCi` 校验 provenance（仅 XML 自报 commit/ci 字段，非密码学证明，真实性由 CI/MR 人工核验；缺失/错误报 `TRACE-*`）。`stage-check G5` 在 strict 与 legacy 均强制要求 DELIVERY 有效评审链 + 非作者人类签名的终审卡（`state.human_signature` 验签通过，不只是哈希链）以及至少一个已完成 R6 实现 Run Lease 与 `.sdlc/evidence/*.xml` 良构且实际含 testcase 的 JUnit（仅 XML 自报 provenance，非密码学证明；legacy 项目仍需 `.sdlc/actors.yaml` 或 legacy `.sdlc/owners.yaml` 登记带非占位 `public_key` 的非作者 human）；严格模式 G3（TC）、lint（TC/BUG）与 docpack（引用的 TC）对 `reviewed` 文档同样要求有效人类签名终审卡链（手改 reviewed、复制其他文档 state、重放旧卡/旧签名均被拒）；显式 legacy（`strict:false`+`strict_reason`）仅 G3/lint/docpack 对 TC/BUG 上游按历史状态兼容、不做机器验签。

### 严格模式人类签发步骤（approve）

`approve` 只能由 `.sdlc/actors.yaml` 登记的 `kind: human` 非作者自然人执行（Agent 环境调用会被拒绝）。SSH 签名（2.1 默认算法）步骤：

```powershell
# 1) 生成待签 canonical payload（记录此处 --date）
node docs/00-governance/scripts/sdlc-gate.cjs approval-payload --file <文档路径> --signer <actors.yaml 登记的非作者 id/姓名> --role <R#> --date <YYYY-MM-DD> > payload.txt
# 2) 用登记公钥对应的私钥离线签名；namespace 必须是 sdlc-approval（默认值），生成 payload.txt.sig
ssh-keygen -Y sign -f <private-key> -n sdlc-approval payload.txt
# 3) 验签签发；--date 必须与第 1 步完全一致，--signature 传 .sig 文件路径或 base64
node docs/00-governance/scripts/sdlc-gate.cjs approve --file <文档路径> --signer <actors.yaml 登记的非作者 id/姓名> --role <R#> --date <YYYY-MM-DD> --signature payload.txt.sig
```

- `--date` 两处必须一致（payload 的 `signed_at` 参与签名，不一致必然验签失败）；`-n sdlc-approval` 不可改。
- GPG/OpenPGP 与 PEM（ed25519/ed448/RSA）签名同样受支持：GPG 验签会仅把 `actors.yaml` 登记公钥导入临时 keyring 后再验证，不读取默认 keyring；PEM 直接以登记公钥做密码学验签。
- 签发前先读 `review-card` 与独立评审证据；`review-status` 在 `approved` 时返回 `next_action: completed`。

### 非签发类型人类终审卡签名步骤（DELIVERY/TC/BUG/CR）

`review-card` 生成 `.sdlc/reviews/<key>/review-card.md` 后，签发类继续走上面的 `approval-payload → approve`；非签发类型必须由**非作者人类**在可信终端签终审卡（Agent 自动化环境会拒绝 `review-card-payload`/`review-card-sign`，返回 `APPROVAL-AGENT-FORBIDDEN`）：

```powershell
# 1) 生成 SDLC-REVIEW-CARD-v1 人类签名载荷（要求 accepted 评审链与终审卡哈希一致；记录 --date）
node docs/00-governance/scripts/sdlc-gate.cjs review-card-payload --file <DELIVERY/TC/BUG/CR 路径> --signer <actors.yaml 登记的非作者 human id/姓名> --role <R#> --date <YYYY-MM-DD> > card-payload.txt
# 2) 用登记公钥对应私钥离线签名（namespace 同为 sdlc-approval），输出 card-payload.txt.sig
ssh-keygen -Y sign -f <private-key> -n sdlc-approval card-payload.txt
# 3) 验签并回写终审卡签名；--date 必须与第 1 步一致，签名失败零写盘
node docs/00-governance/scripts/sdlc-gate.cjs review-card-sign --file <DELIVERY/TC/BUG/CR 路径> --signer <同一非作者 human id/姓名> --role <R#> --date <YYYY-MM-DD> --signature card-payload.txt.sig
```

- 签字人须为 `.sdlc/actors.yaml` 中 `active=true`、`kind: human`、带非占位 `public_key`、登记了该角色且非文档作者的真人；`review-card-sign` 成功写入 `state.human_signature`（`schema_version=review-card-signature/v1`，含 signer_id/signer_name/role/date/payload_sha256/signature/signed_at），不改变 `card_sha256`；TC/BUG 成功后同步 `status: reviewed`，DELIVERY/CR 不改文档 status。
- 载荷逐行绑定 `file/target_hash/card_sha256/request_id/round/prompt_sha256/result_sha256/signer/signer_name/role/date`；替换卡、替换 result/request/prompt、目标变更、复制其他文档 state、重放旧签名或其日期不一致均验签失败；重新执行 `review-card` 会递增卡内 `card_generation` 并改变 `card_sha256`，使旧人类签名失效（当前状态内；本地整仓回滚仍属 R15 本地信任边界）。
- 验签算法复用 SSH（`-n sdlc-approval`）/ GPG / PEM；`--signature` 传 `.sig` 文件路径或 base64/原始签名材料。

## 6. 验证安装与自检

```powershell
pwsh -NoProfile -File scripts/verify-kit.ps1
node tools/codegen/check-consistency.mjs
node examples/0to1-demo/run-demo.mjs          # 5 项能力演示（角色隔离/评审能力探测/converge/返工指标/v3 预演）
node examples/0to1-demo/run-full-flow.mjs     # 完整 G0–G8 0→1 全流程沙箱演练（人类签发用测试夹具密钥，生产必须真人）
node scripts/verify-all.mjs                    # 一键静态一致性校验（加 --full 跑测试/评测，--release 另跑变异+test-pack）
node scripts/check-promotion-evidence.mjs      # 推广证据现状（当前应如实显示 0/7；真实试点采集后 --require 才通过）
```

遇到失败：先看 `rule_id` 与 `fix` 字段；同一 TASK/rule 连续失败 3 次会触发 `EXEC-RETRY-LIMIT`，须 `sdlc-gate retry resolve --task ... --rule ... --decision <CR/TASK>` 决策后重试。

## 7. 阶段与评审节点速查

机器定义见 `contracts/workflow/phases.json`（`reviewNode` / `humanDecision`）；评审节点统一命名为 `Gx-Review`，与角色编号 R1–R10 区分。

| 阶段 | 退出技能 | 评审节点 | 人类决策 |
|---|---|---|---|
| G0 | `sdlc-install` | G0-Review 治理基座确认 | 角色注册、公钥、宪法、strict 与评审策略 |
| G1 | `sdlc-to-requirements` | G1-Review 需求门 | 范围与可测 AC；非作者 R1/R10 签发 |
| G2 | `sdlc-to-tech-design` | G2-Review 架构与契约门 | 跨域联合评审；矩阵角色签发 |
| G3 | `sdlc-to-tasks` | G3-Review 任务就绪与测试设计门 | TP/TASK 签发；TC 评审并签终审卡后锁定 `reviewed` |
| G4 | `sdlc-implement` | G4-Review 自动门禁 | 开工授权；失败由 R2/R6 处理 |
| G5 | `sdlc-implement` | G5-Review 单任务代码评审 | DELIVERY 编排评审链 + 非作者人类签终审卡 + MR 合入 |
| G6 | `sdlc-test-execution` | G6-Review 测试准出门 | TR 非作者签发 |
| G7 | `sdlc-to-release` | G7-Review 发布 Go/No-Go | R8 主持、R10 决策、R9 确认 |
| G8 | `sdlc-governance` | G8-Review 上线复盘门 | 改进项 owner 与期限 |

G5 的证据要求（JUnit 归档、R6 租约收口、签名卡校验）见 §5；评审与签发的完整边界见 [adoption-boundaries.md](adoption-boundaries.md) §6。
