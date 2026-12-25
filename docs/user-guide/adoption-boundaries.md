# 落地边界：最小团队、声明性字段、异栈适配与真实证据

本页把当前版本（v3.0.0）的**机器强制边界**与**组织流程约束**分开说明，并给出小团队落地、技术栈适配与推广试点前必须补齐的证据。契约唯一事实源仍是 `contracts/roles/permissions.json`（含 `enforcement.declarativeOnly` 登记）与 `contracts/` 其余文件；本页不新增或放宽任何门禁。

## 1. 最小团队与角色冗余（含 ITER 签发约束）

- **ITER 结构性要求**：`contracts/roles/permissions.json` 中 `docTypes.ITER` 的 `authorRoles=["R10"]`、`signerRoles=["R10"]` 且 `signerMustBeNonAuthor=true`。因此**仅 1 名活跃 R10 的团队无法完成 ITER 签发**；推广前必须配置 **至少 2 名可用 R10 真人**（或由组织正式修改契约并走 codegen/测试/评审）。
- **保守最小配置（能覆盖 G0–G8 全部受管交付物）**：R1、R2、R3、R4、R5、R6、R7、R8、R9 各至少 1 名真人（允许兼岗时在该 actor `roles` 显式列出）；R10 **≥2 名**独立真人用于 ITER 非作者签发与 R10 兜底签发。若业务不产出 API/DB/UIUX 文档，仍需按模板/阶段门的“不适用”规则显式记录，不能由其他角色代写受管文档绕过 `authorRoles`。
- **兼岗禁止绕过作者/签者分离**：同一真人不能同时作为某文档作者与签发人（`signerMustBeNonAuthor` / 审批链校验）；所谓“最小团队”指角色合并到少数真人，但每份文档仍须有另一名满足 `signerRoles`/`signer_for` 的真人签批。
- **评审人力成本**：默认 `.sdlc/runners.yaml` 为 `prompt_only`，每份需签发文档的独立评审都要求人类在新会话派发 Critic 并以 `review-submit --role <评审角色> --actor <评审派发自然人>` 回传（严格模式 `--actor` 或报告 `human_attestation.attested_by` 须为 `actors.yaml` 登记、含真实公钥的非占位 `kind: human` 且登记该评审角色；人工派发 `reviewer_kind=external_agent` 还须附 `human_attestation.attested_by`/`attested_at` 且 `attested_by` 非作者）；试点期成本可按“文档数 × 1 次新会话评审 + 整改轮次”估算。只有完成真实隔离能力验证的 runner 才声明 `subagent_dispatch`（`verified: true`）以降低人工派发成本；验证前不得以 `subagent` 自证。
- **G5 与 legacy 边界**：G5 DELIVERY 人类签名终审卡在 strict 与 legacy 均强制校验（legacy 项目仍需 `.sdlc/actors.yaml` 或 legacy `.sdlc/owners.yaml` 登记带非占位 `public_key` 的非作者 human）；显式 legacy（`strict:false`+`strict_reason`）仅 G3（TC）/lint（TC/BUG）/docpack（引用 TC）对 TC/BUG 上游按历史状态兼容、不做机器验签；其余评审/签批纪律见 §6。
- **试点前机器自检（v2.1.6）**：`node scripts/check-pilot-readiness.mjs --project-root <项目根> [--require-external-anchor]` 按上述矩阵检查 strict/锚点/宪法/actors 公钥与角色覆盖，并逐文档类型验证“作者 ≠ 签发人”可行性（单 R10 项目直接报 `PILOT-READINESS-SIGNER-DEADLOCK` 并提示 ITER 需 ≥2 名活跃 R10）；`--out <文件>` 可生成 `evals/pilot-evidence/org-readiness.json` 作为推广证据（规范见 [pilot-evidence-archive.md](pilot-evidence-archive.md)）。
- 角色手册见 `docs/user-guide/role-playbooks/R1..R10-*.md`；新成员按对应手册启动与签批。

## 2. 声明性字段 vs 机器强制（避免误读为已强制执行）

`scripts/check-contract-enforcement.mjs` 当前口径（v3.0.0）：`contracts/roles/permissions.json` 共 34 个治理字段，其中 **19 个有运行时读取点**、**15 个显式登记为 `enforced: false`（仅声明/组织流程约束）**、未交代 0。登记原文见 `contracts/roles/permissions.json#enforcement.declarativeOnly`。

**以下 15 项当前不构成机器兜底，必须靠组织流程、评审卡与人工核对落实：**

| 字段 | 当前含义与边界 |
|---|---|
| `signature.detachedPayloadFields` | 审批载荷使用固定的 `SDLC-APPROVAL-v1` 规范载荷；该字段是声明性字段映射说明，非逐字段运行时校验 |
| `roles.allowed_skills` | 角色可启动技能矩阵（与 `skills.*.allowed_start_roles` 由 codegen/一致性脚本交叉校验；运行时授权以后者为准） |
| `roles.allowed_doc_types` | 角色可起草类型声明（与 `docTypes.*.authorRoles` 交叉校验；运行时以 `authorRoles` 为准） |
| `roles.allowed_actions` | 角色动作枚举声明，v2.1.x 未逐动作运行时鉴权 |
| `roles.review_scope` | 角色评审范围声明；运行时以 `skills.*.review_roles` + 派发人 actor 角色为准 |
| `skills.managed_output` | 技能是否产出受管文档的元数据；运行时以 `output_types` 为准 |
| `docTypes.requiredUpstream` | 必需上游声明；上游一致性由 doc-model 依赖推导与 `UPSTREAM-STALE` 另行覆盖，字段本体未被运行时读取 |
| `docTypes.requiredWhen` | 条件必填说明，v2.1.x 未按该字段做条件触发校验 |
| `docTypes.allowNotApplicable` | 不适用登记声明；阶段门以文档正文/不适用记录做语义检查 |
| `docTypes.requiresMrReview` | MR 评审要求声明；**不是机器强制**，由外部 MR 流程与人类终审卡人工核对 |
| `docTypes.reviewedLock` | 评审锁说明；TC/BUG 等锁定由 `review-orchestrator` 的类型分支实现 |
| `docTypes.neverEffective` | “永不生效”说明；由文档类型分支/状态机 lint 实现，未读取该字段 |
| `docTypes.rowCloseGate` | 行关闭门声明；v2.1.x 未按该字段强制（BUG 关闭等由专门规则检查） |
| `docTypes.dualSignRecommended` | 双签建议；**不是机器强制**，v2.1.x 不强制双签，需组织自行决定是否采用 |
| `docTypes.toolGenerated` | 工具生成标记；由代码生成/路径约定识别 |

> 结论：README/指南中涉及“MR 评审、双签、行关闭门”等表述时应理解为**组织流程/人工终审要求**，除非对应规则在 `contracts/rules.json` 或引擎实际发射并被测试覆盖。v3.0 前评估将 `requiredUpstream` 等转强制的可行性。

> **Constitution Check 边界**：G0/preflight/G2/G3/G4 的 Constitution Check 只校验 `.sdlc/constitution.yaml` 存在、YAML 可解析为对象、`project` 非空非占位、`principles` 非空且至少 1 条非占位实质内容、未保留模板填写指引句；P0 红线/优先级/ADR 覆盖是否被文档实际遵守属人工评审与独立 Critic 义务，机器不做内容语义自动判定，不宣称“机器强制内容遵守”。

- **运行时显式提示（v2.1.6，仍非机器强制）**：`node docs/00-governance/scripts/sdlc-gate.cjs obligations --type <RELEASE|ITER|DELIVERY|TC|BUG...>` 按 `contracts/roles/permissions.json` 列出该类型适用的声明性组织义务（`requiresMrReview`、`dualSignRecommended`、`rowCloseGate`、`requiredWhen`、`allowNotApplicable`、`reviewedLock`、`neverEffective`、`toolGenerated`、`requiredUpstream`）及登记说明；`review-card` 在人类终审卡中追加“组织流程义务（声明性，非机器强制）”一行（`contracts/roles/permissions.json#enforcement.declarativeOnly` 标注 `surfaced_by`）。这只是提示面，`enforced` 仍为 `false`，不改变机器强制边界。

## 3. 技术栈偏向与异构栈适配清单

当前规范库（`sdlc-install/assets/kit/docs/standards/` 18 份）与契约模板默认围绕 **Java 后端 + MySQL + 前端 + OpenAPI REST**，例如：

- **强技术栈相关（换栈需同步改契约/模板/测试，不能只删规范）**：
  - `java-backend-coding-standard.md`（分层/事务/异常/并发/§11 单元测试）
  - `mysql-database-design-standard.md`（表命名、索引、逻辑删除、金额 `BIGINT` 口径、`contracts/db/`）
  - `frontend-coding-standard.md` 与 `ui-ux-design-standard.md`（10 状态、组件与可访问性口径）
  - `api-design-standard.md` + `contracts/api/` + `contracts/api/openapi-baseline.yaml`（REST 信封、幂等、OpenAPI 3.1）
  - `testing-standard.md`、`code-review-standard.md`、`release-management-standard.md`、`operations-observability-standard.md`、`secure-development-standard.md`（流程/证据字段若含栈假设需核对）
- **栈无关（可直接复用）**：角色权限与 Run Lease、审计链/锚点、Handoff/哈希绑定、独立评审与签批、文档可读性标准、CR/逃逸归因 48h 回流、阶段门 G0–G8 骨架、受保护路径与 scope gate。
- **适配步骤**：① 替换/扩展 `contracts/` 中与技术栈绑定的字段与规则（同步 `contracts/rules.json`、模板、电池与 Golden）；② 更新 `docs/standards/` 对应规范并在 `contracts/docs/types.json`/`section-specs.json` 中保持引用一致；③ 跑 `node tools/codegen/generate.mjs --check`、`check-consistency.mjs`、全量测试与变异测试；④ 在试点项目中实测门禁 0 error 后再推广。仅替换文档而不改契约会导致“文档说一套、门禁查另一套”。

**复杂度评估（v3.0.0 现状）**：38 条机器规则 + 6 个语义 Rubric + 12 维可读性 + 21 类文档模板 + 193 个 H2 逐节规格 + G0–G8 阶段门 + 租约/交接/审计锚点/例外/重试/回流；单文件门禁 bundle 约 1.9MB（1,899,673 bytes），27 份契约同时镜像进 kit（SHA256 强校验）。维护成本主要在规则/模板/契约联动与变异测试（全量约 4–6 分钟）、完整测试约 7 分钟。**不提供“轻量 profile”**（避免第二套契约漂移）；小团队优先用 `prompt_only` 人工派发 + 角色兼岗 + 显式书面豁免控制成本，是否做轻量 profile 留待后续版本评估并记录理由。

## 4. 真实效果证据与推广前置（不伪造结论）

截至本版本，以下**真实世界证据仍未采集**，仓库仅提供采集工具/模拟链路与门禁，模拟报告均显式标注 `synthetic`/`is_real_human_pilot=false`，不得当作实测结论：

1. **真实 0→1 试点项目**：至少 1 个真实项目按 G0–G8 跑通并留存 JUnit/评审/交付证据；
2. **measured 返工基线**：`rework-baseline --id <基线ID> --r-baseline <0-1> --h <H_b> --w <W_b> --source measured --commit <冻结提交> [--out <文件>]`（无 `--freeze` 参数，`--source` 必须为 `measured`）并在 ≥2 次发布/4 周窗口内复核；
3. **真人可读性试点**：≥30 份文档 × 每份 ≥3 名真实读者，正确率/阅读耗时达到门槛；
4. **目标 Agent 工具 adapter 实机验收**：至少 1 个第三方工具完成五项隔离能力验证并登记 `verified: true`；
5. **CI 外部审计锚点**：流水线配置 `SDLC_AUDIT_ANCHOR_FILE` 到仓库外不可写路径并执行 `audit push`；
6. **组织前置**：2 名以上 R10、actors 公钥登记流程、`prompt_only` 人工派发责任人、最小团队兼岗矩阵确认（由 `check-pilot-readiness.mjs` 校验并产出 `org-readiness.json`）；
7. **语义质量人工抽样（v2.1.6）**：≥5 份已过门禁并签发的受管文档由 ≥2 名非作者独立复核人抽查，记录 `false_pass_count` / `escaped_defect_count` 与整改结论（防“门禁绿但语义空洞”，字段见 [pilot-evidence-archive.md](pilot-evidence-archive.md)）。

**证据归档与机器门（v2.1.6）**：7 项真实证据按 [pilot-evidence-archive.md](pilot-evidence-archive.md) 放入 `evals/pilot-evidence/`（可指向企业归档目录），由 `node scripts/check-promotion-evidence.mjs` 校验结构/门槛/版本；`--require` 未齐备返回 exit 1。**当前仓库 0/7 已采集**（脚本如实报 `missing=7`）；校验器不能证明内容真实，推广前须由 R10/独立评审人抽查原始记录与 CI 产物。

## 5. 推广前置检查清单

- [ ] `node tools/codegen/generate.mjs --check`、`node tools/codegen/check-consistency.mjs`、`node scripts/verify-supply-chain.mjs`、`pwsh -File scripts/verify-kit.ps1` 全绿；
- [ ] `cd tools/gate; npm test` 与 `npm run test:mutation` 全绿（变异 ≥98%、P0=100%）；
- [ ] `pwsh -File scripts/test-pack.ps1` 22/22（含中文 Windows/GBK 控制台）；
- [ ] `node scripts/check-pilot-readiness.mjs --project-root <项目> --require-external-anchor` 通过（R1–R10 真人、≥2 R10、strict、外部锚点）；
- [ ] `node scripts/check-promotion-evidence.mjs --require` 通过：7 项真实证据（真实试点、measured 基线、真人可读性、adapter 验收、CI 外部锚点记录、组织就绪 JSON、语义质量人工抽样）齐备且版本=当前 `packVersion`，并经人工抽查真实性；
- [ ] 发布 tag 固定评审/试点基线，并用 `git worktree` 隔离并行会话。

## 6. 评审与签发边界（机器强制）

本节是评审/签发语义的唯一文档来源。命令细节见 [cli-reference.md](cli-reference.md)，角色权限见 `contracts/roles/permissions.json`。

**硬边界（违反即被门禁拒绝）**

- 一次 run 只能绑定一个角色/技能/输出类型；换目标必须重新 `context build` 取新 Run Lease。
- 越权启动在参数校验后、任何写盘前拒绝，返回 `ROLE-UNAUTHORIZED-SKILL` 或 `ROLE-UNAUTHORIZED-DOC`。
- 作者 `review-self` 只是自检：0 error 才写 `self_reviewed`；失败写 `self_review_failed`，`review-status` 引导 `revise_then_review_self`。
- 独立评审必须由非作者执行：`review-submit --role` 须命中该技能 `review_roles`。
- `--actor`（或报告 `human_attestation.attested_by`）须是 `actors.yaml` 登记、含真实非占位公钥、`kind: human` 且登记了该评审角色的自然人。
- 人工派发（`reviewer_kind=external_agent`）的报告必须附非空 `human_attestation.attested_by`/`attested_at`，且 `attested_by` 不得是作者本人。
- `prompt_only` 请求禁止以 `subagent` 回传；`auto_if_verified` 提交必须有 gate 侧派发回执，否则报 `REVIEWER-ISOLATION-UNVERIFIED`。
- `review-prepare` 在 `prompt_only` 或自动派发失败时返回 exit 3（必须停下交人类派发）；自动派发失败会降级为 `prompt_only` 落盘，不得当作成功继续自审。
- 签发类文档只能由非作者人类 `approve`；非签发类（DELIVERY/TC/BUG/CR）只能由非作者人类走 `review-card-payload → 离线签名 → review-card-sign`。
- Agent 环境执行 `approve` / `review-card-sign` 一律被 `APPROVAL-AGENT-FORBIDDEN` 拒绝；`approve` 拒绝所有非签发类型。
- 重新执行 `review-card` 会递增 `card_generation` 并改变 `card_sha256`，使旧人类签名失效。
- 严格模式要求 `.sdlc/config.yaml` 显式声明 `audit_anchor`（`external` + `SDLC_AUDIT_ANCHOR_FILE`，或 `not_configured` + 非空 `audit_anchor_reason`）。
- 未声明或不合规的锚点配置由 G0 `stage-check`、`exec preflight` 与租约校验按 `AUDIT-ANCHOR-POLICY` 拒绝。

**状态流转（`review-status` 的 `next_action`）**

| 当前状态 | 触发命令 | 下一步 | 由谁做 |
|---|---|---|---|
| 草稿 | `review-self` | 0 error → `self_reviewed`；否则 `revise_then_review_self` | 作者 |
| `self_reviewed` | `review-prepare` | 自动派发，或落盘 prompt 后 exit 3 停下 | 门禁 / 人类派发 |
| 已回传评审 | `review-submit accept` | `independent_review_passed` | 独立 Critic |
| `independent_review_passed` | `review-card` | 签发型 `human_final_review_and_approve`；非签发型 `generate_review_card` | 门禁生成终审卡 |
| `awaiting_human_review` | — | 签发型 `human_sign_or_reject`；非签发型 `sign_review_card`（未签时 `human_signature_valid=false`） | 非作者人类 |
| 已签名 | — | DELIVERY `human_mr_review_and_merge`；TC `completed`；BUG `mr_review_and_merge`；CR `cr_closure`；签发型 `completed` | 非作者人类 + MR |

**strict 与 legacy 的差别**

| 校验点 | strict | 显式 legacy（`strict:false` + `strict_reason`） |
|---|---|---|
| G5 DELIVERY 人类签名终审卡 | 强制 | 强制（仍需 `actors.yaml` 或 legacy `owners.yaml` 登记非作者 human） |
| G3（TC）/ lint（TC/BUG）/ docpack（引用 TC）对 `reviewed` 的签名链 | 强制校验 | 按历史状态兼容，不做机器验签 |
| legacy `docs/00-governance/exceptions.md` | 禁用 | 兼容且受保护 |

## 7. 可读性与返工口径

- **可读性**：结构分 ≥10/12；语义 Critic 必须 ≥11/12 且不得 0 分。
- 无结论摘要、空章节、通用填充句由 `DOC-READABILITY` / `DOC-FILLER-ZERO` 阻断；条款见 `contracts/readability/standard.json`（RD-01…RD-12）。
- **一页终审卡**必须回答：目标、范围边界、关键约束、如何验收、最大风险/未决项，并附独立评审证据表。
- **返工率**：`R_rework = W / H`，目标 `R_post ≤ R_baseline / 100`。
- 未冻结 measured 基线、样本不足、Wilson 95% 上限未低于目标或缺少盲审一致性时，`claimedRework100xSupported=false`，不得宣称已达到 1/100。
