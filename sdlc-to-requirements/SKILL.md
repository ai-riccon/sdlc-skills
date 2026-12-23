---
name: sdlc-to-requirements
description: 按契约起草/修订 PRD（总纲）、MOD（模块需求）与 FEAT（特性卡），保证业务规则不越技术层、角色已登记、FR/AC 可测可追溯。当用户要求写需求、拆模块或写 AC 时触发；不写 OpenAPI 或 SQL 表结构。
version: "2.0.0"
---

# 需求三件套编写（PRD / MOD / FEAT）

> 契约生成（pack 2.0.0 / kit 2.0.0 / 模板 v2.0），硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：
  - 新建/修订 PRD、MOD、FEAT
  - 补充 GBR/BR/FR/AC 与权限矩阵
  - 把 grilling 访谈结论落成正式需求
- 不触发：
  - 写接口契约（用 sdlc-to-api）
  - 写表 DDL/索引（用 sdlc-to-database）
  - 拆开发任务（用 sdlc-to-tasks）

## 2. 角色与上下游职责边界

| 维度 | 边界约定 |
|---|---|
| 主责 | 编写 L1 PRD → L2 MOD → L3 FEAT 与 GBR/BR/FR/AC 定义 |
| 上游（只读） | 业务诉求、访谈结论、已生效上游需求（PRD→MOD→FEAT） |
| 下游接收 | sdlc-to-tech-design、sdlc-to-uiux、sdlc-to-tasks |
| 权限红线 | 需求层禁写 SQL、`/v1/` 路径、缓存 Key、字段类型/长度/超时毫秒、Service/Controller 类名（`REQ-LAYERING-AST`） |
| 状态纪律 | 只写 `draft`/`in_review`；禁手写 `effective`，禁代填评审或签发人。 |

## 3. 上下文装配（唯一入口）

在目标项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-requirements
```

- 写作前先跑 `context build` 获取 AC 充分性、范围不膨胀、开放问题诚实、无环依赖 P0 规则及上游切片。
- 角色名必须在上游 MOD 权限矩阵或角色登记表中存在。
- 执行前门禁：先读 `docs/standards/AGENTS.md` 与 `agent-collaboration-guideline.md` 明确适用规范；意图、上下文边界或规则冲突不清时停止并上报，不自行豁免。
- P0 上下文覆盖 100%（P0 语义卡全注入，机器 P0 给索引由门禁拦截）；非 P0 按技能相关性打分与预算（默认 1200 token，`--max-tokens` 可调）裁剪，省略 ID 见 `omittedNonP0Ids`。

## 4. 产出契约与模板入口

模板位于 `docs/00-governance/templates/`（Codegen 生成，禁手改生成块）：

| 类型 | 模板文件 | 文件名正则 | 落位目录 | 必填字段 |
|---|---|---|---|---|
| PRD | requirement-outline-template.md | `^prd-\d{3}-[a-z0-9-]+\.md$` | docs/requirements/ | 需求负责人 |
| MOD | module-requirement-template.md | `^[a-z0-9-]+-mod\.md$` | docs/requirements/ | 所属总纲、需求负责人 |
| FEAT | feature-card-template.md | `^[a-z0-9]+-feat-\d{2}-[a-z0-9-]+\.md$` | docs/requirements/ | 所属模块、需求负责人 |

**硬约束要点**：
- 编号正则：PRD `PRD-\d{3}`、MOD `MOD-[A-Z][A-Z0-9]{1,15}`、FEAT `FEAT-[A-Z][A-Z0-9]{1,15}-\d{2}`、FR `FR-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{2}`、GBR `GBR-\d{2,3}`、AC `AC-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{2}`；文件名与编号域一致（如 `prd-100-auth.md` ↔ `PRD-100`）。
- AC 可测（`LINT-AC-TESTABLE`）：前提/操作非空；预期结果禁模糊词（“正常”、“正确”、“符合预期”、“无异常”、“运行良好”、“友好提示”），须写可观察状态/返回值；`对应 FR` 引用本特性已定义 FR，每条 FR 至少被 1 条 AC 覆盖。
- H2 标题及顺序与模板完全一致（「变更记录」「例外登记」按该类型模板实际 H2 保留，模板无此节不增）；禁全 `—` 假行（`LINT-TABLE-ALL-NOT-FIRST`）、禁 `<...>` 与占位符（`LINT-PLACEHOLDER-ZERO`）。
- MOD `所属总纲` 指向有效 PRD；FEAT `所属模块` 指向域一致的 MOD（`MOD-AUTH` ↔ `FEAT-AUTH-...`）。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <PRD/MOD/FEAT 路径>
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
