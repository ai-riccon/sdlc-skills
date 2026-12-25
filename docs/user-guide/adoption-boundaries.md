# 落地边界与推广前置

> **谁该读**：准备试点或推广的 R10 治理负责人、项目经理，以及要判断"哪些是机器强制"的评审人。
> **读完能做什么**：定最小团队配置、区分机器强制与组织约束、确认推广前必须补齐的 7 项证据。
> **下一步**：命令细节见 [cli-reference.md](cli-reference.md)；证据规范见 [pilot-evidence-archive.md](pilot-evidence-archive.md)。

契约唯一事实源是 `contracts/roles/permissions.json`（含 `enforcement.declarativeOnly`）与 `contracts/` 其余文件；本页不新增也不放宽任何门禁。

## 1. 最小团队与 ITER 签发约束

结论：角色可兼岗，但每份文档的作者与签发人必须是两名不同真人；ITER 至少需要 2 名活跃 R10。

| 约束 | 内容 | 违反会怎样 |
|---|---|---|
| ITER 双 R10 | `docTypes.ITER` 的 `authorRoles` 与 `signerRoles` 均为 `R10`，且 `signerMustBeNonAuthor=true` | 只有 1 名活跃 R10 时 ITER 无法签发，自检报 `PILOT-READINESS-SIGNER-DEADLOCK` |
| 角色覆盖 | R1–R9 各至少 1 名真人（可兼岗，兼岗须在 actor `roles` 显式列出）；R10 ≥2 名独立真人 | 缺角色的文档类型无人可起草或签发 |
| 作者与签者分离 | 同一真人不能同时是某文档的作者与签发人 | 审批链校验拒绝 |
| 不适用登记 | 业务不产出某类文档时，仍须按模板与阶段门显式登记"不适用" | 由其他角色代写会被 `authorRoles` 拒绝 |

- 评审人力成本：默认 `prompt_only`，每份需签发文档都要人类在新会话派发 Critic 并回传 `review-submit`。
- 严格模式下派发人须是 `actors.yaml` 登记、含非占位公钥的 `kind: human`，且登记了该评审角色。
- 人工派发（`reviewer_kind=external_agent`）还须附非空 `attested_by` 与 `attested_at`，且 `attested_by` 不得是作者。
- 只有完成真实隔离能力验证的 runner 才能写 `subagent_dispatch`（`verified: true`）；验证前不得以 `subagent` 自证。

试点前自检（第二条可产出推广证据 `evals/pilot-evidence/org-readiness.json`）：

```powershell
node scripts/check-pilot-readiness.mjs --project-root <项目根>
node scripts/check-pilot-readiness.mjs --project-root <项目根> --require-external-anchor --out evals/pilot-evidence/org-readiness.json
```

角色手册见 `docs/user-guide/role-playbooks/`。

## 2. 声明性字段与机器强制

结论：34 个治理字段中 19 个有运行时读取点，15 个只是组织流程约束，机器不兜底。

登记原文见 `contracts/roles/permissions.json#enforcement.declarativeOnly`；下面 15 项当前 `enforced: false`：

| 字段 | 实际由谁保证 |
|---|---|
| `signature.detachedPayloadFields` | 载荷规范说明；实际校验按 `SDLC-APPROVAL-v1` 固定载荷 |
| `roles.allowed_skills` | 交叉校验；运行时以 `skills.*.allowed_start_roles` 为准 |
| `roles.allowed_doc_types` | 交叉校验；运行时以 `docTypes.*.authorRoles` 为准 |
| `roles.allowed_actions` | 声明枚举，未逐动作运行时鉴权 |
| `roles.review_scope` | 声明；运行时以 `skills.*.review_roles` 与派发人角色为准 |
| `skills.managed_output` | 元数据；运行时以 `output_types` 为准 |
| `docTypes.requiredUpstream` | 声明；上游一致性由依赖推导与 `UPSTREAM-STALE` 覆盖 |
| `docTypes.requiredWhen` | 条件必填说明，未做条件触发校验 |
| `docTypes.allowNotApplicable` | 声明；阶段门按正文与不适用记录检查 |
| `docTypes.requiresMrReview` | 组织流程：外部 MR 与人类终审卡人工核对 |
| `docTypes.reviewedLock` | 说明；TC 与 BUG 的锁定由评审编排的类型分支实现 |
| `docTypes.neverEffective` | 说明；由类型分支与状态机 lint 实现 |
| `docTypes.rowCloseGate` | 声明；BUG 关闭等由专门规则检查 |
| `docTypes.dualSignRecommended` | 组织流程：是否双签由组织决定 |
| `docTypes.toolGenerated` | 标记；由代码生成与路径约定识别 |

两条容易误读的地方：

- 指南里提到"MR 评审、双签、行关闭门"时，应理解为组织流程与人工终审要求，除非对应规则在 `contracts/rules.json` 登记并被测试覆盖。
- `obligations --type <TYPE>` 会列出该类型的声明性义务，`review-card` 也会追加一行提示；两者都是提示面，`enforced` 仍为 `false`。

- Constitution Check（G0、preflight、G2–G4）只校验 `.sdlc/constitution.yaml` 存在、YAML 可解析、`project` 非空非占位。
- `principles` 须至少 1 条非占位实质内容，且未保留模板指引句。
P0 红线、优先级与 ADR 覆盖是否被遵守属人工评审与独立 Critic 义务，机器不做语义判定。

## 3. 技术栈偏向与异栈适配

结论：规范库默认围绕 Java + MySQL + 前端 + OpenAPI REST；换栈必须同步改契约、模板与测试。

| 类别 | 内容 | 换栈要求 |
|---|---|---|
| 强栈相关 | `java-backend-coding-standard.md`、`mysql-database-design-standard.md`、`frontend-coding-standard.md`、`ui-ux-design-standard.md`、`api-design-standard.md`、`contracts/api/` | 同步改契约、模板、规则电池与 Golden 并重跑门禁 |
| 流程类规范 | `testing-standard.md`、`code-review-standard.md`、`release-management-standard.md`、`operations-observability-standard.md`、`secure-development-standard.md` | 核对是否含栈假设，含则同步修改 |
| 栈无关可复用 | 角色权限与 Run Lease、审计链与锚点、handoff 哈希绑定、独立评审与签批、可读性标准、CR 48h 回流、G0–G8 阶段门、受保护路径与 scope gate | 直接复用 |

适配四步：

1. 替换或扩展 `contracts/` 中与栈绑定的字段与规则，同步 `contracts/rules.json`、模板、规则电池与 Golden。
2. 更新 `docs/standards/` 对应规范，保持 `contracts/docs/types.json` 与 `section-specs.json` 引用一致。
3. 跑 codegen 检查、一致性检查、全量测试与变异测试。
4. 在试点项目实测门禁 0 error 后再推广。

当前复杂度：38 条机器规则、6 个语义 Rubric、12 维可读性、21 类文档模板与 G0–G8 阶段门，加租约、交接、锚点、例外、重试与回流。

门禁 bundle 约 1.9MB，27 份契约镜像进 kit；全量测试约 7 分钟，变异测试约 4–6 分钟。

不提供轻量 profile，避免第二套契约漂移；小团队先用 `prompt_only` 派发、兼岗与书面豁免控制成本。

## 4. 真实效果证据与推广前置

结论：下面 7 项真实证据当前 0/7 已采集；模拟报告都标注 `synthetic` 或 `is_real_human_pilot=false`，不得当实测结论。

| # | 证据 | 门槛 |
|---|---|---|
| 1 | 真实 0→1 试点 | 至少 1 个真实项目跑通 G0–G8，留存 JUnit、评审与交付证据 |
| 2 | measured 返工基线 | `rework-baseline --source measured` 冻结，并在 ≥2 次发布或 4 周窗口复核 |
| 3 | 真人可读性试点 | ≥30 份文档，每份 ≥3 名真实读者，达到正确率与耗时门槛 |
| 4 | adapter 实机验收 | 至少 1 个第三方 Agent 工具完成五项隔离能力验证并登记 `verified: true` |
| 5 | CI 外部审计锚点 | 流水线把 `SDLC_AUDIT_ANCHOR_FILE` 指向仓库外不可写路径并执行 `audit push` |
| 6 | 组织前置 | ≥2 名 R10、公钥登记流程、`prompt_only` 派发责任人、兼岗矩阵，产出 `org-readiness.json` |
| 7 | 语义质量人工抽样 | ≥5 份已签发文档由 ≥2 名非作者复核人抽查，记录 `false_pass_count` 与 `escaped_defect_count` |

- 证据按 [pilot-evidence-archive.md](pilot-evidence-archive.md) 放入 `evals/pilot-evidence/`。
- 由 `node scripts/check-promotion-evidence.mjs` 校验结构、门槛与版本。
- 未齐备时 `--require` 返回 exit 1；当前脚本如实报 `missing=7`。
- 校验器不能证明内容真实，推广前须由 R10 或独立评审人抽查原始记录与 CI 产物。

## 5. 推广前置检查清单

结论：下面 6 项全绿并经人工抽查后，才建议推广到技术部门。

- [ ] codegen 与一致性检查、`verify-supply-chain.mjs`、`verify-kit.ps1` 全绿。
- [ ] `cd tools/gate; npm test` 与 `npm run test:mutation` 全绿（变异 ≥98%、P0=100%）。
- [ ] `pwsh -File scripts/test-pack.ps1` 22/22（含中文 Windows 与 GBK 控制台）。
- [ ] `check-pilot-readiness.mjs --project-root <项目> --require-external-anchor` 通过。
- [ ] `check-promotion-evidence.mjs --require` 通过，且 7 项证据版本等于当前 `packVersion`。
- [ ] 发布 tag 固定评审与试点基线，并用 `git worktree` 隔离并行会话。

## 6. 评审与签发边界（机器强制）

结论：本节是评审与签发语义的唯一文档来源；命令细节见 [cli-reference.md](cli-reference.md)。

硬边界（违反即被门禁拒绝）：

| 边界 | 违反会怎样 |
|---|---|
| 一次 run 只绑定一个角色、技能与输出类型 | 换目标必须重新 `context build` 取新 Run Lease |
| 越权启动在参数校验后、任何写盘前拒绝 | 返回 `ROLE-UNAUTHORIZED-SKILL` 或 `ROLE-UNAUTHORIZED-DOC` |
| 作者 `review-self` 只是自检 | 0 error 才写 `self_reviewed`，否则写 `self_review_failed` 并引导 `revise_then_review_self` |
| 独立评审必须由非作者执行 | `review-submit --role` 须命中该技能 `review_roles` |
| 派发人必须是登记的人类 | `--actor` 或 `human_attestation.attested_by` 须在 `actors.yaml` 登记、含非占位公钥的 `kind: human`；`external_agent` 报告须附非空 `attested_by` 与 `attested_at` 且不是作者 |
| `prompt_only` 请求不得以 `subagent` 回传 | `auto_if_verified` 缺 gate 派发回执时报 `REVIEWER-ISOLATION-UNVERIFIED` |
| `review-prepare` 停下时必须交人类 | `prompt_only` 或自动派发失败返回 exit 3；自动派发失败会降级为 `prompt_only` 落盘 |
| 签发与非签发走不同人类签名链 | 签发类只能非作者人类 `approve`；DELIVERY、TC、BUG、CR 只能走 `review-card-payload` 到 `review-card-sign` |
| Agent 不能签发 | `approve` 与 `review-card-sign` 在 Agent 环境一律 `APPROVAL-AGENT-FORBIDDEN`；`approve` 拒绝所有非签发类型 |
| 重新生成终审卡会作废旧签名 | `review-card` 递增 `card_generation` 并改变 `card_sha256` |
| 严格模式必须声明审计锚点 | 未声明或不合规时 G0、preflight 与租约校验按 `AUDIT-ANCHOR-POLICY` 拒绝 |

状态流转（`review-status` 的 `next_action`）：

| 当前状态 | 触发命令 | 下一步 | 由谁做 |
|---|---|---|---|
| 草稿 | `review-self` | 0 error → `self_reviewed`；否则 `revise_then_review_self` | 作者 |
| `self_reviewed` | `review-prepare` | 自动派发，或落盘 prompt 后 exit 3 停下 | 门禁或人类派发 |
| 已回传评审 | `review-submit accept` | `independent_review_passed` | 独立 Critic |
| `independent_review_passed` | `review-card` | 签发型 `human_final_review_and_approve`；非签发型 `generate_review_card` | 门禁生成终审卡 |
| `awaiting_human_review` | — | 签发型 `human_sign_or_reject`；非签发型 `sign_review_card`（未签时 `human_signature_valid=false`） | 非作者人类 |
| 已签名 | — | DELIVERY `human_mr_review_and_merge`；TC `completed`；BUG `mr_review_and_merge`；CR `cr_closure`；签发型 `completed` | 非作者人类与 MR |

strict 与 legacy 的差别：

| 校验点 | strict | 显式 legacy（`strict:false` 加 `strict_reason`） |
|---|---|---|
| G5 DELIVERY 人类签名终审卡 | 强制 | 强制（仍需 `actors.yaml` 或 legacy `owners.yaml` 登记非作者 human） |
| G3、lint、docpack 对 `reviewed` 的签名链 | 强制校验 | 按历史状态兼容，不做机器验签 |
| legacy `docs/00-governance/exceptions.md` | 禁用 | 兼容且受保护 |

## 7. 可读性与返工口径

结论：可读性由机器规则加语义评审双重把关；返工宣称必须先有 measured 基线。

- 可读性：结构分 ≥10/12；语义 Critic 必须 ≥11/12 且不得 0 分。
- 无结论摘要、空章节、通用填充句由 `DOC-READABILITY` 与 `DOC-FILLER-ZERO` 阻断；条款见 `contracts/readability/standard.json`（RD-01…RD-12）。
- 一页终审卡必须回答：目标、范围边界、关键约束、如何验收、最大风险或未决项，并附独立评审证据表。
- 返工率 `R_rework = W / H`，目标 `R_post ≤ R_baseline / 100`。
- 未冻结 measured 基线、样本不足、Wilson 95% 上限未低于目标或缺盲审一致性时，`claimedRework100xSupported=false`，不得宣称 1/100。
