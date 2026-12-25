# 角色、权限边界与独立评审指南（v2.1）

## 1. 角色与技能启动矩阵（权威源 `contracts/roles/permissions.json`）

| 角色 | 可启动技能（节选） | 可签发文档 | 禁止/边界 |
| --- | --- | --- | --- |
| R1 需求负责人 | `sdlc-to-requirements`、`sdlc-grilling`、`sdlc-change-request` | PRD、MOD、FEAT、UIUX | 不启动架构/实现/发布技能 |
| R2 架构师 | `sdlc-to-tech-design` | TD、ADR、API、DB、TASK | 不代替 R1 签发需求 |
| R3 API 负责人 | `sdlc-to-api` | API | 输出 API（单输出，可省略 `--output`） |
| R4 数据库负责人 | `sdlc-to-database` | DB | 输出 DB（单输出，可省略 `--output`） |
| R5 UIUX 负责人 | `sdlc-to-uiux` | UIUX | 输出 UIUX（单输出，可省略 `--output`） |
| R6 任务/实现负责人 | `sdlc-to-tasks`、`sdlc-implement`、`sdlc-test-driven-development` | TASK（非作者） | 实现阶段不得越界修改受保护路径 |
| R7 测试负责人 | `sdlc-to-testing`、`sdlc-test-execution` | TP、TR | TC 只评审锁定、永不生效 |
| R8 发布负责人 | `sdlc-to-release` | RELEASE（仅 `--output release`） | 不签发需求/架构 |
| R9 运维负责人 | `sdlc-to-operations` | RUNBOOK、INCIDENT、SECURITY | 生产变更需 R9 确认 |
| R10 治理/迭代兜底 | `sdlc-install`、`sdlc-governance`、`sdlc-grilling`、`sdlc-change-request`、`sdlc-to-release --output iter` | ITER、RELEASE、治理兜底 | 不允许启动 `sdlc-to-requirements` |

规则：每个 Agent run 只能一个角色；换角色必须重新 `context build` 获取新 Run Lease；越权在参数校验后、任何写盘前拒绝并返回规则号。严格模式为新项目默认值（`install-kit init` 生成 `.sdlc/config.yaml` `strict: true`）；legacy 逃生口必须显式 `strict: false` + 非空 `strict_reason`。`review-submit --role <评审角色> --actor <评审派发自然人>`：`--role` 必须命中该技能 `review_roles`；`--actor`（或报告的 `human_attestation.attested_by`）必须是 `actors.yaml` 登记、含真实公钥且非占位的 `kind: human` 自然人并登记了该评审角色；人工派发路径 `reviewer_kind=external_agent` 的报告须附非空 `human_attestation.attested_by`/`attested_at`（`attested_by` 不得为作者本人），`prompt_only` 请求禁止以 `subagent` 回传；`auto_if_verified` 提交必须有匹配的 gate 侧 dispatch receipt（否则 `REVIEWER-ISOLATION-UNVERIFIED`）。`review-prepare` 在 `prompt_only` 或自动派发失败停下时返回 exit 3（需人工派发动作），自动派发失败会把请求降级为 `prompt_only` 落盘，不得当作成功继续自审。`review-self` 仅 0 error 写 `self_reviewed`，失败写 `self_review_failed`（`review-status` 返回 `revise_then_review_self`）；`review-submit accept` 后所有类型先为 `independent_review_passed`（`review-status`：签发型返回 `human_final_review_and_approve`，非签发型返回 `generate_review_card`）；`review-card` 后为 `awaiting_human_review`：签发型由非作者人类 `approve`（`human_sign_or_reject`），非签发型（DELIVERY/TC/BUG/CR）必须由非作者人类经 `review-card-payload → 离线签名 → review-card-sign` 签人类终审卡（`review-status.human_signature_valid` 为未签时返回 `sign_review_card`，签后 DELIVERY `human_mr_review_and_merge`、TC `completed`、BUG `mr_review_and_merge`、CR `cr_closure`）；仅 TC/BUG 在 `review-card-sign` 成功后写 `status=reviewed`（DELIVERY/CR 不改 status），签名失败零写盘，Agent 环境两条命令均被 `APPROVAL-AGENT-FORBIDDEN` 拒绝；G5 DELIVERY 在 strict 与 legacy 均强制校验非作者人类签名终审卡（legacy 项目仍需 `.sdlc/actors.yaml` 或 legacy `.sdlc/owners.yaml` 登记带非占位 `public_key` 的非作者 human）；严格模式 G3（TC）/lint（TC/BUG）/docpack（引用的 TC）对 `reviewed` 的 TC/BUG 校验有效人类签名终审卡链（手改 reviewed/复制 state/重放旧签名/重新生成终审卡后旧签名均被拒；重新生成卡会递增 `card_generation` 并改变 `card_sha256`），显式 legacy（`strict:false`+`strict_reason`）仅 G3/lint/docpack 对 TC/BUG 上游按历史状态兼容、不做机器验签；`approve` 拒绝所有非签发类型。严格模式要求 `.sdlc/config.yaml` 显式声明 `audit_anchor`（`external` + `SDLC_AUDIT_ANCHOR_FILE`，或 `not_configured` + `audit_anchor_reason`），由 G0 `stage-check`、`exec preflight` 与租约校验（`checkLeaseForExec`）按 `AUDIT-ANCHOR-POLICY` 拒绝未声明/不合规配置；`approveDocument` 本身不直接调用该策略（签发前门禁阶段已强制）。
> 最小团队（尤其 ITER 需 ≥2 名 R10 才能满足非作者签发）、15 个声明性字段与推广前置条件见 [adoption-boundaries.md](adoption-boundaries.md)。

## 2. 标准命令序列

```bash
# 0) 角色启动（生成 Run Lease：.sdlc/runs/run-*.yaml）
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-requirements --role R1 --actor <自然人id> --output prd

# 1) 作者自检（不是独立评审）
node docs/00-governance/scripts/sdlc-gate.cjs review-self --file <文档> --role R1 --actor <id>

# 2) 生成哈希绑定快照与 Prompt；能力不足则停下交人类
node docs/00-governance/scripts/sdlc-gate.cjs review-prepare --file <文档> --skill sdlc-to-requirements --role R1 --actor <id> --run <run_id>

# 3) 回传独立 Critic 结果（needs_revision/reject 时整改后重新 self→prepare）
node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <文档> --report <critic-result.json> --role R10 --actor <评审派发自然人>

# 4) 一页人类终审卡与人工签发（签发类文档）
node docs/00-governance/scripts/sdlc-gate.cjs review-card --file <文档>
node docs/00-governance/scripts/sdlc-gate.cjs approval-payload --file <文档> --signer <actors.yaml 登记的非作者人类> --role R1 --date <YYYY-MM-DD> > payload.txt
node docs/00-governance/scripts/sdlc-gate.cjs approve --file <文档> --signer <actors.yaml 登记的非作者人类> --role R1 --date <YYYY-MM-DD> --signature payload.txt.sig

# 4b) 非签发类型（DELIVERY/TC/BUG/CR）人类终审卡签名（不走 approve）
node docs/00-governance/scripts/sdlc-gate.cjs review-card-payload --file <非签发文档> --signer <非作者人类 id/姓名> --role <R#> --date <YYYY-MM-DD> > card-payload.txt
ssh-keygen -Y sign -f <private-key> -n sdlc-approval card-payload.txt
node docs/00-governance/scripts/sdlc-gate.cjs review-card-sign --file <非签发文档> --signer <同一非作者人类 id/姓名> --role <R#> --date <YYYY-MM-DD> --signature card-payload.txt.sig

# 阶段门、交接、收敛与返工指标
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G1
node docs/00-governance/scripts/sdlc-gate.cjs handoff create --phase G0 --from R10 --to R1 --to-skill sdlc-to-requirements --actor <id>
node docs/00-governance/scripts/sdlc-gate.cjs handoff verify
node docs/00-governance/scripts/sdlc-gate.cjs converge --file <文档>
node docs/00-governance/scripts/sdlc-gate.cjs rework
node docs/00-governance/scripts/sdlc-gate.cjs runners capability --skill sdlc-to-requirements
```

## 3. 关键评审节点与人类决策

| 阶段 | 退出技能 | 评审节点 | 人类决策 |
| --- | --- | --- | --- |
| G0 | `sdlc-install` | G0-Review 治理基座确认 | 角色注册、公钥、宪法、strict 与评审策略（双签为组织可选） |
| G1 | `sdlc-to-requirements` | G1-Review 需求门 | 范围与可测 AC；非作者 R1/R10 签发 |
| G2 | `sdlc-to-tech-design` | G2-Review 架构与契约门 | 跨域联合评审；矩阵角色签发 |
| G3 | `sdlc-to-tasks` | G3-Review 任务就绪与测试设计门 | 测试设计与任务就绪；TP/TASK 签发，TC 完成编排评审并签署人类终审卡后锁定 `reviewed`（严格模式校验签名链） |
| G4 | `sdlc-implement` | G4-Review 自动门禁 | 开工授权；失败由 R2/R6 处理 |
| G5 | `sdlc-implement` | G5-Review 单任务代码评审 | DELIVERY 走编排评审链并对 `SDLC-REVIEW-CARD-v1` 载荷完成非作者人类离线签名（`review-card-payload → review-card-sign`，strict 与 legacy 均强制校验 `state.human_signature` 验签通过；state/result/request/prompt/card/签名与当前目标哈希绑定；重新生成卡改变 `card_sha256` 使旧签名失效）+ 非作者双轴（Spec+Quality）评审与 MR 合入（不走 approve）；JUnit 须归档 `.sdlc/evidence/*.xml` 且 `context complete --run <IMPL_RUN_ID>` 收口 R6 租约；`review-status` 给出 `generate_review_card` → `sign_review_card` → `human_mr_review_and_merge` |
| G6 | `sdlc-test-execution` | G6-Review 测试准出门 | TR 非作者签发 |
| G7 | `sdlc-to-release` | G7-Review 发布 Go/No-Go | R8 主持、R10 决策、R9 确认 |
| G8 | `sdlc-governance` | G8-Review 上线复盘门 | 改进项 owner 与期限 |

> 评审节点命名统一为 `Gx-Review`（与角色编号 R1–R10 区分，避免歧义）；机器定义见 `contracts/workflow/phases.json` 的 `reviewNode`。

## 4. 可读性与返工口径

- 可读性：RD-01～RD-12；结构分 ≥10/12；语义 Critic 必须通过 ≥11/12 且不得 0 分；无结论摘要、空章节、通用填充句均由 `DOC-READABILITY`/`DOC-FILLER-ZERO` 阻断。
- 一页终审卡必须回答：目标、范围边界、关键约束、如何验收、最大风险/未决项，并附独立评审证据表。
- 返工率：`R_rework = W / H`，目标 `R_post ≤ R_baseline / 100`；未冻结基线、样本不足、Wilson 95% 上限未低于目标或缺少盲审一致性时 `claimedRework100xSupported=false`，不得宣称已达到 1/100。