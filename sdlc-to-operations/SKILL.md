---
name: sdlc-to-operations
description: 编写运行手册（RUNBOOK）、故障事件报告（INCIDENT）与安全合规说明（SECURITY），保证应急步骤可执行、权限最小与凭据零泄漏。当用户要求写运维手册、复盘或安全合规文档时触发。
version: "2.0.0"
---

# 运维与安全运营文档（RUNBOOK / INCIDENT / SECURITY）

> 契约生成（pack 2.0.0 / kit 2.0.0 / 模板 v2.0），硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：
  - 写 RUNBOOK 值班 SOP / 应急预案
  - 写 INCIDENT 故障复盘与改进项
  - 写 SECURITY 权限/等保/安全方案
- 不触发：
  - 上线发布计划（用 sdlc-to-release）
  - 记录软件 BUG 单（用 sdlc-test-execution）

## 2. 角色与上下游职责边界

| 维度 | 边界约定 |
|---|---|
| 主责 | 编写值守规程、告警处置、应急恢复步骤与安全控制映射 |
| 上游（只读） | RELEASE 方案与 TD 非功能/安全设计 |
| 下游接收 | 运维团队与审计合规检查 |
| 权限红线 | 禁贴生产密码/Token/私钥/完整连接串；高危操作须审批复核与回滚步骤 |
| 状态纪律 | 只写 `draft`/`in_review`；禁手写 `effective`，禁代填评审或签发人。 |

## 3. 上下文装配（唯一入口）

在目标项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-operations
```

- 运行 `context build --tags security` 获取安全红线、防提示词注入与最小权限规则。
- 执行前门禁：先读 `docs/standards/AGENTS.md` 与 `agent-collaboration-guideline.md` 明确适用规范；意图、上下文边界或规则冲突不清时停止并上报，不自行豁免。
- P0 上下文覆盖 100%（P0 语义卡全注入，机器 P0 给索引由门禁拦截）；非 P0 按技能相关性打分与预算（默认 1200 token，`--max-tokens` 可调）裁剪，省略 ID 见 `omittedNonP0Ids`。

## 4. 产出契约与模板入口

模板位于 `docs/00-governance/templates/`（Codegen 生成，禁手改生成块）：

| 类型 | 模板文件 | 文件名正则 | 落位目录 | 必填字段 |
|---|---|---|---|---|
| RUNBOOK | ops-runbook-template.md | `^ops-runbook\.md$` | docs/operations/ | 运维人员 |
| INCIDENT | incident-review-template.md | `^[a-z0-9-]*inc-[a-z0-9-]+\.md$\|^[a-z0-9]{8}-inc[a-z0-9-]*\.md$\|inc-.*\.md$` | docs/operations/ | 故障编号、复盘负责人 |
| SECURITY | security-incident-template.md | `^[a-z0-9-]*sec-[a-z0-9-]+\.md$\|sec-.*\.md$` | docs/operations/ | 事件编号、安全负责人 |

**硬约束要点**：
- 编号正则：SECURITY `SEC-\d{8}-\d{2}`、INCIDENT `INC-\d{8}-\d{2}`；RUNBOOK 遵循模板 filePattern。
- MCP 隔离（`SEC-MCP-ISOLATION`）：禁止 `autoApprove`/`trust: true` 或工具通配符 `*` 全放行，只许显式最小只读白名单。
- 凭据红线（`SEC-CRED-SCAN`）：真实样式密钥/password 赋值即 error；`${ENV_NAME}`、`your-xxx` 等占位值不误报。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <RUNBOOK/INCIDENT/SECURITY 路径>
node docs/00-governance/scripts/sdlc-gate.cjs lint --rules SEC-CRED-SCAN,SEC-MCP-ISOLATION
```

- **退出码**：0=通过；1=违规（按 `rule_id` 修复）；2=环境/参数错（0 文档、未初始化 kit、未知参数、Node<20）；3=需后续动作（升级未迁移、基线被篡改）。
- **版本锁**：`lint` 校验 `kit-manifest.json` 与门禁版本一致，不一致报 `INSTALL-VERSION-LOCK`（exit 2），须先升级 kit。
- **规范符合性 review（必须执行）**：逐项核对适用规范，证据等级：实测/推断/猜测（未执行不得写通过）。
- **改动清单与漂移检查（必须执行）**：输出与交接须列出新增/修改/删除文件清单，核对改动落实且无漂移、引用与 Git 状态一致。

隔离 Critic 评审与真人签发（唯一合法生效链）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs review-pack --file <文档路径> --mode independent --reviewer <独立模型标识>
# 未参与起草的独立 Critic 只读评审包（不含作者自辩段）输出 critic-result.json
node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <文档路径> --report <critic-result.json>
node docs/00-governance/scripts/sdlc-gate.cjs approve --file <文档路径> --signer <.sdlc/owners.yaml登记的姓名或id>
```

- Critic JSON `verdict` 仅 `pass`/`fail`/`unknown` 且须带合法 `rule_id`；`review-submit` 由脚本重算结论（任一 P0 fail、任一 unknown 或无有效已批准例外的 P1 fail → 「不通过」；仅带有效已批准例外的 P1 fail → 「有条件通过」；全 pass → 「通过」），不信模型自报 verdict_summary。Rubric：SEM-FR-AC-SUFFICIENCY、SEM-AC-SCOPE-NO-CREEP、SEM-BR-CONSISTENCY-MATRIX、SEM-OPEN-ISSUE-HONESTY、SEM-API-MEANING、SEM-FEAT-DEP-DIRECTION（另加角色规则 SEM-ROLE-REGISTRY）。
- 禁止作者 `self-review` 冒充 `independent`；`approve` 七步校验真人白名单（非角色代码、非作者本人）、门禁 0 error、独立报告与正文哈希绑定后写入 `approval`。
- 生效后改动正文即报 `GATE-EFFECTIVE-TAMPERED`；直接上游实质变更触发下游 `UPSTREAM-STALE`，须走 CR/重评重签。
