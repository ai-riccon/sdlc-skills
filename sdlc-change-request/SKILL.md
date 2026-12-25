---
name: sdlc-change-request
description: 发起与处置变更申请单（CR），记录问题、影响、建议与结论，控制未结清 CR 对编码和生效的阻塞。当用户要求提需求/设计变更、写 CR 或处理 CR 阻塞时触发。
version: "3.0.0"
---

# 变更申请与结清（CR）

> pack 3.0.0/kit 3.0.0/模板 v2.1；硬约束见 `contracts/` 与 `sdlc-gate`。

## 1. 触发与不触发边界

- 触发：对已生效/评审中文档提正式变更；填写 CR 结论与提出方确认；上游变更需刷新下游前发 CR。
- 不触发：绕过 CR 直改已生效正文（触发 `GATE-EFFECTIVE-TAMPERED`）；写普通开发任务包（用 sdlc-to-tasks）。

## 2. 角色与上下游职责边界

- 主责：记录 CR 问题、影响面、处置方案与结清状态
- 启动授权：仅 R1 / R2 / R3 / R4 / R5 / R6 / R7 / R8 / R9 / R10 可执行；权限唯一事实源 `contracts/roles/permissions.json`，越权由 `context build` 拒绝并零写盘。
- 上游：被变更文档（`目标文档`、`目标章节` 必填）
- 下游：sdlc-governance 与责任人；未结清 CR 阻塞 `exec`（`EXEC-CR-GATE`）
- 红线：未确认不得伪造「已完成」；属上游逃逸缺陷须落实归因与回流
- 状态：CR 无 `status`/`version`：只写「结论」「提出方确认」枚举；上游生效写入由 `approve` 完成。

## 3. 上下文装配（唯一入口）

项目根执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-change-request --role <R1|R2|R3|R4|R5|R6|R7|R8|R9|R10> --actor <actor-id>
```

- 运行 `context build` 获取变更与规则回流纪律卡片。
- P0 全注入；非 P0 按相关性在 1200 token 内裁剪（`--max-tokens` 调，省略见 `omittedNonP0Ids`）。

**执行前门禁（不通过仅报阻断原因与待澄清问题，不写文件）**：
- **意图范围**：不明先只读排查，唯一可推断时列依据并**经用户确认才写**；多候选或无法推断即停，**不明确不写文件**。
- **冲突阶段**：核对编号/路径/状态/归属与上游生效；已生效目标先判阶段（开发前/开发中/验收后），矛盾即停；下游不改上游，变更走 CR。
- **规范上下文**：先读 `docs/standards/AGENTS.md` 与适用规范条款（本技能无内置 references 目录），核对上游生效；不足/未生效即停列缺口，**禁编造/推测**。

## 4. 产出契约与模板入口

模板在 `docs/00-governance/templates/`（Codegen 生成，禁手改）：

- CR：`change-request-template.md`（`^cr-\d{8}-\d{3}.*\.md$`；docs/00-governance/changes/；必填：目标文档、目标章节、提出方（角色/姓名）、提出时间、期望处置期限）

**硬约束要点**：
- CR 编号正则 `CR-\d{8}-\d{3}`；文件 `^cr-\d{8}-\d{3}.*\.md$`；必填 `目标文档`、`目标章节`、`提出方（角色/姓名）`、`提出时间`、`期望处置期限`。
- 若目标属于提出方当前角色自有文档或目标内容其实正确（仅理解偏差）→ 不走 CR 并停止说明；同一目标已有未结同主题 CR 不重复新建。
- 初始 `结论`=`待评审`、`提出方确认`=`待确认`（可通过 lint）。`exec` 对未结清 CR 拦截（`EXEC-CR-GATE`）：`结论` 为 `待评审`/`处理中`/`已接受待迁移` 即未结清；`结论`=`已完成` 但 `提出方确认` 非 `已确认` 同样未结清（`已拒绝` 须留拒绝理由）。
- CR 状态枚举取自 `status-machines.json` `cr` 配置；下游暴露的上游根因变更同步补齐逃逸归因三字段与 48h 回流。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <CR 路径>
node docs/00-governance/scripts/sdlc-gate.cjs exec branch --branch <当前分支名>
```

- **退出码**：0 通过；1 规则违规；2 环境/参数/版本锁（INSTALL-VERSION-LOCK 升 kit）或未知参数；3 待后续动作。
- **执行后自检与规范 review（必做）**：记录命令/退出码/证据等级；对照规范/模板/适用规范条款（本技能无内置 references） 逐项判定「符合/不适用/存在例外」+条款号+证据；「必须」不符先修正，否则登记例外并停交接；未执行禁写通过。
- **改动清单与漂移检查（必做）**：列出增删改文件与摘要，核对落实/位置/无冲突重复遗漏及文档/脚本/版本/测试/引用一致；涉 Git/发布核对工作区/提交/远端；漂移如实说明并处理，未处理停交接，**不得称已完成**。
- **交付**：状态、改动清单与漂移结论、自检退出码、评审要点、待确认项、下一步（签发型→approve；非签发型→§6 签终审卡）；不得改 effective/代签/改评审结论。

交付边界：

- `CR`（requiresApprovalSignature=false）无 `status`/`version`，不走 `review-pack`/`approve`（工具拒绝）；编排 `review-submit` 可用非必须（accept 后须 `review-card → review-card-payload → 离线签名 → review-card-sign` 进入 `cr_closure`，签名不改 CR status）；按 §4 的结论/提出方确认状态机与 §5 `lint`/`exec`（`EXEC-CR-GATE`）闭环。

## 6. 独立评审

- 本技能产出 CR 均为非签发类型，不走 `review-pack`/`approve`；编排 `review-submit` 可用非必须（accept 后须 `review-card → review-card-payload → 离线签名 → review-card-sign` 闭环，不进入 approve；Agent 环境拒绝）；按 §5 门禁与角色边界闭环。
