# sdlc-skills v2.1 组织拍板记录（§9.2 七项）

- 决策编号：ORG-DEC-2.1
- 决策日期：2026-12-24
- 决策人：项目负责人（用户）
- 状态：**已生效（Accepted）**
- 依据：《sdlc-skills-只读审查与优化方案-v2.1.md》§9.2 推荐默认项；本记录生效后，v2.1.0 不再存在“待拍板”的默认项。
- 变更控制：任何一项调整须由 R10 发起，更新本记录与对应契约/模板，并重跑 `scripts/verify-kit.ps1`、`evals/run-v21-eval.mjs` 与 `tools/gate` 测试。

| # | 议题 | 拍板结论（采用推荐默认） | 落实位置 / 影响 |
|---|---|---|---|
| 1 | R1–R10 角色名称与最终角色数 | **保留 R1–R10 十个研发执行角色，不合并**：R1 需求负责人、R2 技术方案/架构负责人、R3 API 契约负责人、R4 数据库设计负责人、R5 UI/UX 设计负责人、R6 开发实现负责人、R7 测试设计与执行负责人、R8 发布负责人、R9 运维与安全负责人、R10 治理与流程负责人。允许一 actor 兼多角色，但必须在 `permissions.json` 显式声明并做隔离性分析；严格执行“作者 ≠ 独立评审者 ≠ 签批者”，不得以兼岗绕过非作者评审 | 唯一事实源 `contracts/roles/permissions.json`；角色词典 `contracts/roles/business-roles.json`；角色技能包 `scripts/install-role-bundle.ps1` |
| 2 | 签批技术选型 | **SSH signature 为主（`ssh-ed25519`，`ssh-keygen -Y sign/verify`）**；保留 OpenPGP/GPG 为兼容适配，以及 PEM ed25519/ed448/RSA 验签。平台团队按 Windows/macOS/Linux 做跨平台验签回归 | `contracts/roles/permissions.json` `signature.defaultAlgorithm=ssh-ed25519`、`supportedAlgorithms`；`actors.yaml.template` 默认 SSH 公钥；`tools/gate/src/approval-signature.ts` |
| 3 | 严格模式默认值与历史项目迁移截止 | **新项目 `strict: true` 默认**（`config.yaml.template` 已默认）；旧项目在显式迁移前保持 legacy 读取兼容，迁移截止由 PM/研发负责人按项目排期确认，建议不晚于升级 v3.0 前；不设全局强制日期，但每个旧项目须在迁移计划中登记负责人和日期 | `sdlc-install/assets/kit/docs/00-governance/governance-seeds/config.yaml.template`；`contracts/roles/permissions.json` `strictDefaultForNewProjects=true`；`docs/migration/v2-to-v2.1.md` |
| 4 | 返工基线数据可得性 | 按 Phase 0 **补采 4 周 / 2 个发布** 的 handoff 级历史数据并冻结为 `measured` 基线；组织未完成采集前，1/100 仅作为方向与统计门禁目标，**不宣称已达成**；`claimedRework100xSupported` 保持 `false`，模拟/估算来源不得用于宣称 | `contracts/review/review.json`；`tools/gate/src/metrics/rework.ts`；`evals/reports/rework-baseline-simulated.json` 诚实边界 |
| 5 | 多 Agent 产品并行与外部 tracker 集成 | 核心链路**不绑定任何 Agent 工具、不依赖宿主 hook、不依赖 Jira/GitLab Issue 等 tracker**；允许多 Agent 产品并行，但通过 `adapters/` 与 `.sdlc/runners.yaml` 声明能力；外部 tracker 如需接入只做 adapter，不得进入核心契约 | `adapters/README.md`；`runners.yaml.template`（默认 `prompt_only`）；`tools/gate/src/runners.ts` |
| 6 | WSJF/P0 权重与治理例外审批人 | 紧急例外审批人为 **R10 + QA/安全代表（P0/资金/安全类）**；必须由人类在新会话签发，Agent 环境拒签（`APPROVAL-AGENT-FORBIDDEN`）；例外 ≤7 天，过期前必须闭环并自动生成补偿评审 TASK；具体授权名单由组织在 `.sdlc/actors.yaml` 维护 | `tools/gate/src/exceptions.ts`、`approval-signature.ts`；`contracts/roles/permissions.json` `agentForbidden`；`contracts/review/review.json` |
| 7 | 独立评审策略阈值、轮次与 adapter 白名单 | **高风险强制人类独立核验**：风险等级 `high` 的文档（覆盖 P0、资金、安全、发布相关 PRD/FEAT/TD/API/DB/TASK/DELIVERY/TP/TR/BUG/RELEASE/RUNBOOK/INCIDENT/SECURITY）启用人类独立核验清单；默认不强制双评审/双签，组织可按项目提升。最大整改轮次 **3**；单轮超时 **900 秒**、单轮 token 预算 **120000**；默认 runner 通道 **`prompt_only`**；**不预置第三方 `subagent_dispatch` adapter 白名单**，任何自动派发 adapter 必须由项目在 `.sdlc/runners.yaml` 中完成五项隔离能力实测并标 `verified: true` 后才启用，否则一律回退人类派发 prompt | `contracts/review/review.json`（`defaultMaxRounds=3`、`roundTimeoutSeconds=900`、`roundTokenBudget=120000`、`highRiskPolicy`、`modePolicy=auto_if_verified`）；`runners.yaml.template` |

## 生效后的组织动作

1. 各项目 R10 按 `config.yaml.template` / `actors.yaml.template` / `runners.yaml.template` 在 R0 治理基座登记真实人员、SSH 公钥与角色；不得使用模板示例公钥。
2. 旧项目在计划日期前完成 `strict: true` 迁移；迁移前不得把 legacy 结果当作严格评审结论。
3. Phase 0 按第 4 项完成 4 周/2 发布基线采集后，由 R10 冻结 `measured` 基线并重跑返工统计确认。
4. 自动评审 adapter 仅在完成实测与登记后启用；未登记项目的默认通道为 `prompt_only`。