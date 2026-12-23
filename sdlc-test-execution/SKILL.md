---
name: sdlc-test-execution
description: 按 TC 执行测试并产出 TR 报告与 BUG 单，用真实 JUnit XML 绑定 AC，落实逃逸归因三字段与 48 小时规则回流。当用户要求执行测试、出测试报告或登记缺陷时触发。
version: "2.0.0"
---

# 测试执行与缺陷归因（TR / BUG）

> 契约生成（pack 2.0.0 / kit 2.0.0 / 模板 v2.0），硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：
  - 执行测试写 TR / 登记 BUG
  - 用 JUnit XML 核验 AC 覆盖与准出结论
  - 对下游暴露缺陷做根因归因与回流
- 不触发：
  - 未运行测试或无 JUnit 就写“已通过”
  - 上游根因 BUG 无规则回流证据就关闭

## 2. 角色与上下游职责边界

| 维度 | 边界约定 |
|---|---|
| 主责 | 保证测试记录真实、TR 准出结论可靠、BUG 归因回流闭环 |
| 上游（只读） | TC、JUnit XML 报告、被测实现 |
| 下游接收 | sdlc-to-release（凭 TR 准出决定上线） |
| 权限红线 | 禁把 failed/未跑测试写成通过；BUG 关闭禁留「待归因」；禁删归因字段逃避回流 |
| 状态纪律 | 只写 `draft`/`in_review`；禁手写 `effective`，禁代填评审或签发人。 |

## 3. 上下文装配（唯一入口）

在目标项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-test-execution
```

- 运行 `context build` 装配逃逸归因回流 P0 规则与测试证据纪律。
- 执行前门禁：先读 `docs/standards/AGENTS.md` 与 `agent-collaboration-guideline.md` 明确适用规范；意图、上下文边界或规则冲突不清时停止并上报，不自行豁免。
- P0 上下文覆盖 100%（P0 语义卡全注入，机器 P0 给索引由门禁拦截）；非 P0 按技能相关性打分与预算（默认 1200 token，`--max-tokens` 可调）裁剪，省略 ID 见 `omittedNonP0Ids`。

## 4. 产出契约与模板入口

模板位于 `docs/00-governance/templates/`（Codegen 生成，禁手改生成块）：

| 类型 | 模板文件 | 文件名正则 | 落位目录 | 必填字段 |
|---|---|---|---|---|
| TR | test-report-template.md | `^[a-z0-9]+-tr-.+\.md$` | docs/testing/ | 被测版本 |
| BUG | bug-registry-template.md | `^[a-z0-9-]+bugs\.md$\|^[a-z0-9-]+bug-[a-z0-9-]+\.md$` | docs/testing/ | 适用域 |

**硬约束要点**：
- 编号正则：TR `TR-[A-Z][A-Z0-9]{1,15}-v\d+\.\d+(\.\d+)?`、BUG `BUG-[A-Z][A-Z0-9]{1,15}-\d{3}`。TR 状态与发布结论受 `TRACE-TR-RELEASE-STATE` 校验（草稿或非准出通过不能支撑发布）。
- JUnit 证据（`TRACE-COVERAGE-JUNIT`）：`trace --junit <XML>` 解析 testcase 与 failure/error/skipped，须存在绑定 AC 的 passed 且 0 failure/error。
- 逃逸归因字段（CR/BUG 始终必填，关闭前强制正式归因）：`root_cause_stage`（requirement/design/contract/task_pack/implementation/test/ops）、`escaped_upstream_doc`（上游编号）、`should_gate_have_caught`（yes/semantic/novel）。未关闭可填 `待归因`；关闭时 `yes|semantic` 必须在 `gate_improvement_ref` 关联改进项（`yes`→新规则+变异测试 PR；`semantic`→新 Rubric+Golden Eval PR）。
- 48h SLA：上游根因缺陷确认归因后 48 小时内合入新规则/Rubric 与回归用例，把教训固化为永久代码资产。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TR 或 BUG 路径> --junit <JUnit XML路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --junit <JUnit XML路径>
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
