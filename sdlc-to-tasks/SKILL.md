---
name: sdlc-to-tasks
description: 把已生效需求与设计拆成原子 TASK 任务包：定义 write_scope 白名单、§2 需读章节声明并用 docpack 生成上游切片生成区。当用户要求拆开发任务、生成或刷新任务包时触发。
version: "2.0.0"
---

# 任务包拆解与生成区构建（TASK）

> 契约生成（pack 2.0.0 / kit 2.0.0 / 模板 v2.0），硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：
  - 从已生效 FEAT/TD/API/DB 拆 TASK
  - 运行 `docpack build/refresh/verify`
  - 定义 write_scope 与完成判据
- 不触发：
  - 上游未生效时直接放行正式编码（`TASK-UPSTREAM-NOT-EFFECTIVE` 拦截）
  - 手改生成区或替上游改 AC

## 2. 角色与上下游职责边界

| 维度 | 边界约定 |
|---|---|
| 主责 | 负责任务粒度、§2 引用与章节声明、write_scope 与开发任务清单 |
| 上游（只读） | 已生效 FEAT/MOD/PRD 及必要 TD/API/DB |
| 下游接收 | sdlc-implement 与 test-driven-development |
| 权限红线 | 禁手改 `SDLC:GENERATED` 生成区；禁把上游快照表行当 TASK 自定义编号；禁声明无关上游 |
| 状态纪律 | 只写 `draft`/`in_review`；禁手写 `effective`，禁代填评审或签发人。 |

## 3. 上下文装配（唯一入口）

在目标项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-tasks --task <TASK编号>
```

- 用 `context build --task <TASK编号>` 或 `--feature <FEAT编号>` 获取任务边界与快照规则。
- `--allow-draft-upstream` 仅限测试沙箱；正式编码门禁强制上游已生效。
- 执行前门禁：先读 `docs/standards/AGENTS.md` 与 `agent-collaboration-guideline.md` 明确适用规范；意图、上下文边界或规则冲突不清时停止并上报，不自行豁免。
- P0 上下文覆盖 100%（P0 语义卡全注入，机器 P0 给索引由门禁拦截）；非 P0 按技能相关性打分与预算（默认 1200 token，`--max-tokens` 可调）裁剪，省略 ID 见 `omittedNonP0Ids`。

## 4. 产出契约与模板入口

模板位于 `docs/00-governance/templates/`（Codegen 生成，禁手改生成块）：

| 类型 | 模板文件 | 文件名正则 | 落位目录 | 必填字段 |
|---|---|---|---|---|
| TASK | task-pack-template.md | `^[a-z0-9][a-z0-9-]*task-[a-z0-9-]+\.md$` | docs/tasks/ | 所属特性、所属模块 |

**硬约束要点**：
- 固定 10 个 H2（无「例外登记」）：1. 任务说明（A 编写）、2. 引用区（B，Agent 起草、机器校验，R6 确认）、3. 生成区（C，工具写入，禁止手改）、4. 开发任务清单（A 编写）、5. 实现约束（A 编写）、6. 自测要求（A 编写）、7. 依赖与风险（A 编写）、8. 完成判据（只读，不写结论）、9. 开放问题（A 编写）、变更记录；无版本摘要行（`versionLabel: null`）。
- `write_scope` 双声明一致非空（frontmatter 数组 + `write-scope` 表）；`exec` 门禁按它拦截越界写（`EXEC-SCOPE-GATE`）。
- §2 `task-refs`「需读章节」只写选择器（如 `§7`、`§4, §6`、`7-9`、`全文`），勿写中文标题。强制 **ctx 行声明 == §2 声明 == 生成快照章节集合**（`TASK-SLICE-SET-MATCH`）。
- 切片哈希只校验被引用 `slice_sha256`：上游未引用章节改动或 CRLF 差异不误报，被引切片改动须 `docpack refresh`。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs docpack build --path <TASK 路径>
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --path <TASK 路径>
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TASK 路径>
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
