---
name: sdlc-to-uiux
description: 编写界面信息架构、交互/视觉标注、文案清单与 10 种界面状态规格（UIUX）。当用户要求写 UI 规格、交互说明或界面状态稿清单时触发；不用于生成海报图片。
version: "2.0.0"
---

# UI/UX 设计规格编写（UIUX）

> 契约生成（pack 2.0.0 / kit 2.0.0 / 模板 v2.0），硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：
  - 编写 UIUX 设计规格
  - 补齐加载/空态/异常/权限/长文本状态表
  - 定义文案与字段展示映射
- 不触发：
  - 生成海报/插画（用图像生成工具）
  - 写接口路径或表结构（用 sdlc-to-api / sdlc-to-database）

## 2. 角色与上下游职责边界

| 维度 | 边界约定 |
|---|---|
| 主责 | 设计信息架构、交互流程、标注、10 状态与文案映射 |
| 上游（只读） | 已生效 FEAT（填 `对应特性`、`对应需求`） |
| 下游接收 | 前端开发（sdlc-implement）与测试走查 |
| 权限红线 | 禁删改 10 状态列名；不适用须写具体原因而非留空或全 `—`；禁私造上游未定义角色 |
| 状态纪律 | 只写 `draft`/`in_review`；禁手写 `effective`，禁代填评审或签发人。 |

## 3. 上下文装配（唯一入口）

在目标项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-uiux --feature <FEAT编号>
```

- 运行 `context build` 获取 UIUX 10 状态真实性 P0 规则、术语一致性与上游 FEAT 切片。
- 执行前门禁：先读 `docs/standards/AGENTS.md` 与 `agent-collaboration-guideline.md` 明确适用规范；意图、上下文边界或规则冲突不清时停止并上报，不自行豁免。
- P0 上下文覆盖 100%（P0 语义卡全注入，机器 P0 给索引由门禁拦截）；非 P0 按技能相关性打分与预算（默认 1200 token，`--max-tokens` 可调）裁剪，省略 ID 见 `omittedNonP0Ids`。

## 4. 产出契约与模板入口

模板位于 `docs/00-governance/templates/`（Codegen 生成，禁手改生成块）：

| 类型 | 模板文件 | 文件名正则 | 落位目录 | 必填字段 |
|---|---|---|---|---|
| UIUX | uiux-spec-template.md | `^[a-z0-9]+-uiux-\d{3}-[a-z0-9-]+\.md$` | docs/design/ | 对应需求、对应特性 |

**硬约束要点**：
- 强制 10 状态列（`contracts/uiux/states.json`）：初始加载、加载中、空数据、部分数据、加载失败、无权限、只读、禁用、长文本、超长列表。
- 异常文案与 API 错误码语义一致，不暴露堆栈/SQL；展示字段与契约 camelCase 字段有明确映射。
- 卡号/手机号等敏感展示写明掩码规则，符合三级等保与数据安全 P0 红线。
- 设计基线输入：内置 `references/design-guidance.md`（必须参考）与可选 `ui-ux-pro-max` 设计基线库；提问与字段参考 `references/grilling-questions.md` 和 `references/domain-guide.md`。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <UIUX 文档路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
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
