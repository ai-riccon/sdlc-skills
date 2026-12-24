---
name: sdlc-change-request
description: 发起与处置变更申请单（CR），记录问题、影响、建议与结论，控制未结清 CR 对编码和生效的阻塞。当用户要求提需求/设计变更、写 CR 或处理 CR 阻塞时触发。
version: "2.0.0"
---

# 变更申请与结清（CR）

> 契约生成（pack 2.0.0 / kit 2.0.0 / 模板 v2.0），硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：
  - 对已生效/评审中文档提正式变更
  - 填写 CR 结论与提出方确认
  - 上游变更需刷新下游前发 CR
- 不触发：
  - 绕过 CR 直改已生效正文（触发 `GATE-EFFECTIVE-TAMPERED`）
  - 写普通开发任务包（用 sdlc-to-tasks）

## 2. 角色与上下游职责边界

| 维度 | 边界约定 |
|---|---|
| 主责 | 记录 CR 问题、影响面、处置方案与结清状态 |
| 上游（只读） | 被变更文档（`目标文档`、`目标章节` 必填） |
| 下游接收 | sdlc-governance 与责任人；未结清 CR 阻塞 `exec`（`EXEC-CR-GATE`） |
| 权限红线 | 未确认不得伪造「已完成」；属上游逃逸缺陷须落实归因与回流 |
| 状态纪律 | CR 无 `status`/`version` 字段：只写契约受控的「结论」与「提出方确认」枚举；上游文档生效写入统一由 `approve` 完成。 |

## 3. 上下文装配（唯一入口）

在目标项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-change-request
```

- 运行 `context build` 获取变更与规则回流纪律卡片。
- 执行前先读 `docs/standards/AGENTS.md` 明确适用规范；意图或边界不清时停手上报，不自行豁免。
- P0 卡片 100% 覆盖注入；非 P0 按相关性在默认 1200 token（`--max-tokens` 可调）预算内裁剪，省略项见 `omittedNonP0Ids`。

## 4. 产出契约与模板入口

模板位于 `docs/00-governance/templates/`（Codegen 生成，禁手改生成块）：

| 类型 | 模板文件 | 文件名正则 | 落位目录 | 必填字段 |
|---|---|---|---|---|
| CR | change-request-template.md | `^cr-\d{8}-\d{3}.*\.md$` | docs/00-governance/changes/ | 目标文档、目标章节、提出方（角色/姓名）、提出时间、期望处置期限 |

**硬约束要点**：
- CR 编号正则 `CR-\d{8}-\d{3}`；文件 `^cr-\d{8}-\d{3}.*\.md$`；必填 `目标文档`、`目标章节`、`提出方（角色/姓名）`、`提出时间`、`期望处置期限`。
- 初始 `结论`=`待评审`、`提出方确认`=`待确认`（可通过 lint）。`exec` 门禁对未结清 CR 拦截（`EXEC-CR-GATE`）：`结论` 为 `待评审`/`处理中`/`已接受待迁移` 即未结清；`结论` 为 `已完成` 但 `提出方确认` 非 `已确认` 同样未结清（`已拒绝` 不属于未结清结论枚举，但须有明确拒绝理由留痕）。
- CR 状态枚举取自 `status-machines.json` `cr` 配置；下游暴露的上游根因变更同步补齐逃逸归因三字段与 48h 回流。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <CR 路径>
node docs/00-governance/scripts/sdlc-gate.cjs exec --branch <当前分支名>
```

- **退出码与版本锁**：0=通过；1=规则违规（按 rule_id 修复）；2=环境/参数/版本锁（`INSTALL-VERSION-LOCK` 须先升级 kit）或未知参数；3=需后续动作（迁移确认等）。
- **必做自检与披露**：逐项核对规范符合性（证据分实测/推断/猜测，未执行禁写通过）；交接列出全部改动文件清单并确认无漂移。

隔离 Critic 评审与真人签发（唯一合法生效链）：

```bash
# 适用 approve 生效链的类型：（CR/DELIVERY/TC/BUG/REVIEW 调本链会被拒绝且零写盘）
node docs/00-governance/scripts/sdlc-gate.cjs review-pack --file <文档路径> --mode independent --reviewer <独立模型标识>
# 未参与起草的独立 Critic 只读评审包（不含作者自辩段）输出 critic-result.json
node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <文档路径> --report <critic-result.json>
node docs/00-governance/scripts/sdlc-gate.cjs approve --file <文档路径> --signer <.sdlc/owners.yaml登记的姓名或id>
```

- Critic JSON：`verdict`∈pass/fail/unknown（unknown 阻断），`review-submit` 重算结论不信模型自报（任一 P0 fail/unknown 或无有效例外 P1 fail→不通过；仅有效例外 P1 fail→有条件通过；全 pass→通过）。Rubric 须全覆盖：SEM-FR-AC-SUFFICIENCY、SEM-AC-SCOPE-NO-CREEP、SEM-BR-CONSISTENCY-MATRIX、SEM-OPEN-ISSUE-HONESTY、SEM-API-MEANING、SEM-FEAT-DEP-DIRECTION 及 SEM-ROLE-REGISTRY。
- 禁止作者 `self-review` 冒充 `independent`；`approve` 七步校验真人白名单（非角色代码、非作者本人）、门禁 0 error、独立报告与正文哈希绑定后写入 `approval`。
- 生效后改动正文即报 `GATE-EFFECTIVE-TAMPERED`；直接上游实质变更触发下游 `UPSTREAM-STALE`，须走 CR/重评重签。
