---
name: sdlc-to-tech-design
description: 把已生效需求转成技术方案（TD：边界、领域/数据模型、接口项登记、非功能与安全）及 ADR。写技术方案/系统设计/ADR 时触发。
version: "3.0.0"
---

# 技术方案与 ADR 编写（TD / ADR）

> pack 3.0.0/kit 3.0.0/模板 v2.1；硬约束见 `contracts/` 与 `sdlc-gate`。

## 1. 触发与不触发边界

- 触发：编写/修订 TD 技术方案；重大选型编写 ADR；为 API/DB/TASK 提供上游设计。
- 不触发：写 OpenAPI YAML 细节（用 sdlc-to-api）；写完整建表设计（用 sdlc-to-database）；拆任务（用 sdlc-to-tasks）。

## 2. 角色与上下游职责边界

- 主责：设计模块边界、领域/数据模型、IF 接口项登记与非功能安全方案
- 启动授权：仅 R2 可执行；权限唯一事实源 `contracts/roles/permissions.json`，越权由 `context build` 拒绝并零写盘。
- 上游：已生效 PRD/MOD/FEAT（`对应需求` 指向真实编号）
- 下游：sdlc-to-api（IF 须在 TD 登记）、sdlc-to-database、sdlc-to-tasks
- 红线：禁引未定义需求/AC；开放问题未闭环禁称“全部关闭”；禁设计绕过 P0 安全红线的后门
- 状态：只写 `draft`（`in_review` 由评审工具写；`reviewed` 仅 TC/BUG 经 `review-card-sign` 写）；禁手写 effective/reviewed、代签、改摘要行。

## 3. 上下文装配（唯一入口）

项目根执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-tech-design --role R2 --actor <actor-id> --output <td|adr> --feature <FEAT编号>
```

- `context build --feature <FEAT编号>` 获取接口语义、IF 登记、ADR 取舍与上游关键节。
- **必读 references**：`references/domain-guide.md`、`references/grilling-questions.md`（先读相关章节）。
- P0 全注入；非 P0 按相关性在 1200 token 内裁剪（`--max-tokens` 调，省略见 `omittedNonP0Ids`）。

**执行前门禁（不通过仅报阻断原因与待澄清问题，不写文件）**：
- **意图范围**：不明先只读排查，唯一可推断时列依据并**经用户确认才写**；多候选或无法推断即停，**不明确不写文件**。
- **冲突阶段**：核对编号/路径/状态/归属与上游生效；已生效目标先判阶段（开发前/开发中/验收后），矛盾即停；下游不改上游，变更走 CR。
- **规范上下文**：先读 `docs/standards/AGENTS.md` 与必读 `references/`，核对上游生效；不足/未生效即停列缺口，**禁编造/推测**。
- **澄清前置（内联）**：按 sdlc-grilling 与 `references/grilling-questions.md` 分轮澄清给推荐结论，确认后写；无需先启动 sdlc-grilling，未决项记开放问题。

## 4. 产出契约与模板入口

模板在 `docs/00-governance/templates/`（Codegen 生成，禁手改；落位 `docs/design/`）：

- TD：`technical-design-template.md`（`^[a-z0-9]+-td-\d{3}-[a-z0-9-]+\.md$`；必填：对应需求、技术负责人）
- ADR：`adr-template.md`（`^[a-z0-9]+-adr-\d{4}-[a-z0-9-]+\.md$`；必填：所属模块、关联技术方案、决策人）

**硬约束要点**：
- 接口清单 `if-registry`：TD 第 7 章显式定义 `IF-` 接口项；下游 API 的 `接口项编号` 只能引用 TD 已登记的 IF（`API-IF-IN-TD`）。
- 开放问题诚实（`SEM-OPEN-ISSUE-HONESTY`）：开放问题表仍有 open 项时，正文/评审/交付须如实声明，禁写“全部关闭”。
- 三级等保、预付卡/支付牌照、资金安全、数据脱敏与凭据保护为 P0 不可覆盖红线；禁写真实密钥（`SEC-CRED-SCAN`）。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TD 或 ADR 路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
```

- **退出码**：0 通过；1 规则违规；2 环境/参数/版本锁（INSTALL-VERSION-LOCK 升 kit）或未知参数；3 待后续动作。
- **执行后自检与规范 review（必做）**：记录命令/退出码/证据等级；对照规范/模板/references 逐项判定「符合/不适用/存在例外」+条款号+证据；「必须」不符先修正，否则登记例外并停交接；未执行禁写通过。
- **改动清单与漂移检查（必做）**：列出增删改文件与摘要，核对落实/位置/无冲突重复遗漏及文档/脚本/版本/测试/引用一致；涉 Git/发布核对工作区/提交/远端；漂移如实说明并处理，未处理停交接，**不得称已完成**。
- **交付**：状态、改动清单与漂移结论、自检退出码、评审要点、待确认项、下一步（签发型→approve；非签发型→§6 签终审卡）；不得改 effective/代签/改评审结论。

隔离评审、整改与真人签发见 §6（仅 TD / ADR 走 approve，其他类型拒绝且零写盘）。

## 6. 独立评审

1. `review-self --file <路径> --role <角色> --actor <作者>`：自检，不替代独立评审。
2. `review-prepare --file <路径> --skill sdlc-to-tech-design --role <角色> --actor <作者> --run <本技能租约>`：runner 验证通过才派发，否则停下交人类按 `.sdlc/reviews/<code>/prompt-rN.md`。
3. `review-submit --file <路径> --report <结果> --role <评审角色> --actor <派发人>`：不通过按 findings 整改；3 轮 `REVIEW-ROUND-LIMIT` 升级 R2/R10；目标变更 `REVIEW-RESULT-STALE`。
4. accept 后 `review-card` 生成终审卡，非作者授权人类 `approve`（双签为组织可选，非机器强制）。
