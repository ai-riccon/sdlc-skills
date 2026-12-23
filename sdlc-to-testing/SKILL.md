---
name: sdlc-to-testing
description: 编写测试计划（TP）与测试用例（TC），把用例精确绑定 FR/AC/接口项编号，覆盖正向、边界、异常与权限场景。当用户要求写测试计划或用例时触发。
version: "2.0.0"
---

# 测试计划与用例设计（TP / TC）

> 契约生成（pack 2.0.0 / kit 2.0.0 / 模板 v2.0），硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：
  - 编写 TP / TC 测试设计文档
  - 为 AC 设计正向/反向/边界用例
  - 制定准入准出与数据准备方案
- 不触发：
  - 执行测试出报告（用 sdlc-test-execution）
  - 降低需求 AC 标准以迁就实现（禁止）

## 2. 角色与上下游职责边界

| 维度 | 边界约定 |
|---|---|
| 主责 | 设计可机器核对关联 AC 的测试用例集 |
| 上游（只读） | 已生效 FEAT（FR/AC）与 TD/API 契约 |
| 下游接收 | sdlc-test-execution（按 TC 执行） |
| 权限红线 | 禁编不存在 AC 当覆盖证据（`TRACE-GRAPH-FIELDS-ONLY`）；禁只测正常路径 |
| 状态纪律 | 只写 `draft`/`in_review`；禁手写 `effective`，禁代填评审或签发人。 |

## 3. 上下文装配（唯一入口）

在目标项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-testing
```

- 运行 `context build` 获取测试真实断言规则与上游验收标准切片。
- 执行前门禁：先读 `docs/standards/AGENTS.md` 与 `agent-collaboration-guideline.md` 明确适用规范；意图、上下文边界或规则冲突不清时停止并上报，不自行豁免。
- P0 上下文覆盖 100%（P0 语义卡全注入，机器 P0 给索引由门禁拦截）；非 P0 按技能相关性打分与预算（默认 1200 token，`--max-tokens` 可调）裁剪，省略 ID 见 `omittedNonP0Ids`。

## 4. 产出契约与模板入口

模板位于 `docs/00-governance/templates/`（Codegen 生成，禁手改生成块）：

| 类型 | 模板文件 | 文件名正则 | 落位目录 | 必填字段 |
|---|---|---|---|---|
| TP | test-plan-template.md | `^[a-z0-9]+-tp-\d{3}-[a-z0-9-]+\.md$` | docs/testing/ | 对应需求、被测版本 |
| TC | test-case-template.md | `^[a-z0-9-]+test-cases\.md$\|^[a-z0-9-]+tc-\d+.*\.md$\|^[a-z0-9]+-tc-[a-z0-9-]+\.md$` | docs/testing/ | 特性、被测版本 |

**硬约束要点**：
- 编号正则：TP `TP-[A-Z][A-Z0-9]{1,15}-\d{3}`、TC `TC-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{3}`。TC 表「用例编号」「关联验收标准」列由机器解析进追溯图；幽灵 AC 被 `TRACE-ORPHAN-MATRIX` 拦截。
- 每条核心 AC 有用例覆盖，含正常流、边界（阈值 ±1、空/超长）、无权限与并发冲突。
- 测试数据禁真实个人信息与真实密钥样式（`SEC-CRED-SCAN`）。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TP/TC 路径>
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
