---
name: sdlc-implement
description: 按已就绪 TASK 执行代码实现、分支规范、write_scope 守卫与 JUnit 证据绑定，并编写交付说明（DELIVERY）。当用户要求按任务开发、实现功能、提交变更或写交付说明时触发。
version: "2.0.0"
---

# 按任务包编码实现（sdlc-implement）

> 契约生成（pack 2.0.0 / kit 2.0.0 / 模板 v2.0），硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：
  - 按 TASK 编码实现功能
  - 编码前后执行分支/CR/write_scope 守卫（`exec`/`check-diff`）
  - 编写 DELIVERY 交付说明
- 不触发：
  - 擅改 PRD/FEAT 业务口径（走 CR 交 sdlc-change-request）
  - 手改任务生成区或自批生效

## 2. 角色与上下游职责边界

| 维度 | 边界约定 |
|---|---|
| 主责 | 按任务包快照与 write_scope 交付代码、测试与证据，写 DELIVERY |
| 上游（只读） | TASK（docpack 校验通过）+ 已生效 FEAT/TD/API/DB |
| 下游接收 | sdlc-test-execution 与评审签发人 |
| 权限红线 | 禁改门禁脚本/模板/AGENTS.md 托管块/owners.yaml；未结 CR 禁编码（`EXEC-CR-GATE`）；禁编造测试证据 |
| 状态纪律 | 只写 `draft`/`in_review`；禁手写 `effective`，禁代填评审或签发人。 |

## 3. 上下文装配（唯一入口）

在目标项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-implement --task <TASK编号>
```

- 编码前运行 `context build --task <TASK编号>` 装配执行红线与任务切片。
- 离线层：生成区已内嵌所需切片；受控追读层：仅在允许且确需核对时读 §2 白名单文件，上游变动须停手刷新。
- 执行前门禁：先读 `docs/standards/AGENTS.md` 与 `agent-collaboration-guideline.md` 明确适用规范；意图、上下文边界或规则冲突不清时停止并上报，不自行豁免。
- P0 上下文覆盖 100%（P0 语义卡全注入，机器 P0 给索引由门禁拦截）；非 P0 按技能相关性打分与预算（默认 1200 token，`--max-tokens` 可调）裁剪，省略 ID 见 `omittedNonP0Ids`。

## 4. 产出契约与模板入口

模板位于 `docs/00-governance/templates/`（Codegen 生成，禁手改生成块）：

| 类型 | 模板文件 | 文件名正则 | 落位目录 | 必填字段 |
|---|---|---|---|---|
| DELIVERY | delivery-note-template.md | `^[a-z0-9-]*delivery[a-z0-9-]*\.md$\|^[a-z0-9-]*交付说明[a-z0-9-]*\.md$` | docs/tasks/ | 任务包、分支、提交范围 |

**硬约束要点**：
- 分支匹配 `^(feat|fix)\/[a-z][a-z0-9-]*\/(TASK-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{2})(?:-[a-z0-9-]+)?$`（示例 `feat/auth/TASK-AUTH-02-01`）且与 `--task` 一致（`EXEC-BRANCH-GATE`）。
- 改动须在 `write_scope` 内，托管禁改区（门禁/模板/规范/脚本/owners.yaml/AGENTS.md 等）一律拦截（`EXEC-SCOPE-GATE`）。
- 存在未结清 CR 时报 `EXEC-CR-GATE` 阻断编码。
- DELIVERY 固定 H2 含「2. 逐章自检结果」（只填真实门禁退出码、测试报告证据，禁写空话）与「6. Agent 参与情况」（如实披露 AI 生成范围）。
- TDD 纪律：按 `test-driven-development` 技能要求先写失败测试再实现，严格执行红-绿-重构循环。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs exec --branch <当前分支名> --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <DELIVERY 路径> --junit <JUnit XML路径>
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
