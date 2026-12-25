---
name: sdlc-to-operations
description: 编写运行手册（RUNBOOK）、故障事件报告（INCIDENT）与安全合规说明（SECURITY），保证应急步骤可执行、权限最小与凭据零泄漏。当用户要求写运维手册、复盘或安全合规文档时触发。
version: "3.0.0"
---

# 运维与安全运营文档（RUNBOOK / INCIDENT / SECURITY）

> pack 3.0.0/kit 3.0.0/模板 v2.1；硬约束见 `contracts/` 与 `sdlc-gate`。

## 1. 触发与不触发边界

- 触发：写 RUNBOOK 值班 SOP / 应急预案；写 INCIDENT 故障复盘与改进项；写 SECURITY 权限/等保/安全方案。
- 不触发：上线发布计划（用 sdlc-to-release）；记录软件 BUG 单（用 sdlc-test-execution）。

## 2. 角色与上下游职责边界

- 主责：编写值守规程、告警处置、应急恢复步骤与安全控制映射
- 启动授权：仅 R9 可执行；权限唯一事实源 `contracts/roles/permissions.json`，越权由 `context build` 拒绝并零写盘。
- 上游：RELEASE 方案与 TD 非功能/安全设计
- 下游：运维团队与审计合规检查
- 红线：禁贴生产密码/Token/私钥/完整连接串；高危操作须审批复核与回滚步骤
- 状态：只写 `draft`（`in_review` 由评审工具写；`reviewed` 仅 TC/BUG 经 `review-card-sign` 写）；禁手写 effective/reviewed、代签、改摘要行。

## 3. 上下文装配（唯一入口）

项目根执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-operations --role R9 --actor <actor-id> --output <runbook|incident|security>
```

- 运行 `context build --tags security` 获取安全红线、防提示词注入与最小权限规则。
- P0 全注入；非 P0 按相关性在 1200 token 内裁剪（`--max-tokens` 调，省略见 `omittedNonP0Ids`）。

**执行前门禁（不通过仅报阻断原因与待澄清问题，不写文件）**：
- **意图范围**：不明先只读排查，唯一可推断时列依据并**经用户确认才写**；多候选或无法推断即停，**不明确不写文件**。
- **冲突阶段**：核对编号/路径/状态/归属与上游生效；已生效目标先判阶段（开发前/开发中/验收后），矛盾即停；下游不改上游，变更走 CR。
- **规范上下文**：先读 `docs/standards/AGENTS.md` 与适用规范条款（本技能无内置 references 目录），核对上游生效；不足/未生效即停列缺口，**禁编造/推测**。

## 4. 产出契约与模板入口

模板在 `docs/00-governance/templates/`（Codegen 生成，禁手改；落位 `docs/operations/`）：

- RUNBOOK：`ops-runbook-template.md`（`^ops-runbook\.md$`；必填：运维人员）
- INCIDENT：`incident-review-template.md`（`^[a-z0-9-]*inc-[a-z0-9-]+\.md$|^[a-z0-9]{8}-inc[a-z0-9-]*\.md$|inc-.*\.md$`；必填：故障编号、复盘负责人）
- SECURITY：`security-incident-template.md`（`^[a-z0-9-]*sec-[a-z0-9-]+\.md$|sec-.*\.md$`；必填：事件编号、安全负责人）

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

- **退出码**：0 通过；1 规则违规；2 环境/参数/版本锁（INSTALL-VERSION-LOCK 升 kit）或未知参数；3 待后续动作。
- **执行后自检与规范 review（必做）**：记录命令/退出码/证据等级；对照规范/模板/适用规范条款（本技能无内置 references） 逐项判定「符合/不适用/存在例外」+条款号+证据；「必须」不符先修正，否则登记例外并停交接；未执行禁写通过。
- **改动清单与漂移检查（必做）**：列出增删改文件与摘要，核对落实/位置/无冲突重复遗漏及文档/脚本/版本/测试/引用一致；涉 Git/发布核对工作区/提交/远端；漂移如实说明并处理，未处理停交接，**不得称已完成**。
- **交付**：状态、改动清单与漂移结论、自检退出码、评审要点、待确认项、下一步（签发型→approve；非签发型→§6 签终审卡）；不得改 effective/代签/改评审结论。

隔离评审、整改与真人签发见 §6（仅 RUNBOOK / INCIDENT / SECURITY 走 approve，其他类型拒绝且零写盘）。

## 6. 独立评审

1. `review-self --file <路径> --role <角色> --actor <作者>`：自检，不替代独立评审。
2. `review-prepare --file <路径> --skill sdlc-to-operations --role <角色> --actor <作者> --run <本技能租约>`：runner 验证通过才派发，否则停下交人类按 `.sdlc/reviews/<code>/prompt-rN.md`。
3. `review-submit --file <路径> --report <结果> --role <评审角色> --actor <派发人>`：不通过按 findings 整改；3 轮 `REVIEW-ROUND-LIMIT` 升级 R2/R10；目标变更 `REVIEW-RESULT-STALE`。
4. accept 后 `review-card` 生成终审卡，非作者授权人类 `approve`（双签为组织可选，非机器强制）。
