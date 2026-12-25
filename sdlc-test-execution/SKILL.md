---
name: sdlc-test-execution
description: 按 TC 执行测试并产出 TR 与 BUG，用真实 JUnit XML 绑定 AC，落实归因与 48h 回流。执行测试/出测试报告/登记缺陷时触发。
version: "2.1.6"
---

# 测试执行与缺陷归因（TR / BUG）

> 契约生成 pack 2.1.6/kit 2.1.6/模板 v2.1；硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：执行测试写 TR / 登记 BUG；用 JUnit XML 核验 AC 覆盖与准出结论；对下游暴露缺陷做根因归因与回流。
- 不触发：未运行测试或无 JUnit 就写“已通过”；上游根因 BUG 无规则回流证据就关闭。

## 2. 角色与上下游职责边界

- 主责：保证测试记录真实、TR 准出结论可靠、BUG 归因回流闭环
- 启动授权：仅 R7 可在新会话执行本技能；角色权限唯一事实源为 `contracts/roles/permissions.json`，越权由 `context build` 拒绝并零写盘。
- 上游：TC、JUnit XML 报告、被测实现
- 下游：sdlc-to-release（凭 TR 准出决定上线）
- 红线：禁把 failed/未跑测试写成通过；BUG 关闭禁留「待归因」；禁删归因字段逃避回流
- 状态：只写 `draft`（`in_review` 由 `review-submit` 写入）；禁手写 `effective`、代签、改头部摘要行。

## 3. 上下文装配（唯一入口）

项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-test-execution --role R7
```

- `context build` 装配归因回流 P0 规则与测试证据纪律。
- **必读 references**：`references/execution-guide.md`、`references/result-docs-guide.md`（先读相关章节）。
- P0 全注入；非 P0 按相关性在 1200 token 内裁剪（`--max-tokens` 调，省略见 `omittedNonP0Ids`）。

**执行前门禁（任一不通过仅报阻断原因与待澄清问题，不写文件）**：
- **意图范围**：操作/目标/范围不明先只读排查，唯一可推断时列依据并**请用户确认后才写**；多候选或无法推断即停；**不明确不写文件**。
- **冲突阶段**：核对编号/路径/状态/归属与上游生效；已生效目标先判阶段（开发前/开发中/验收后），矛盾即停，不默认开发前；下游不改上游，变更走 CR。
- **规范上下文**：先读 `docs/standards/AGENTS.md` 与必读 `references/`，确认初始化并核对上游；不足或上游未生效即停列缺口，**禁编造/推测**。

## 4. 产出契约与模板入口

模板在 `docs/00-governance/templates/`（Codegen 生成，禁手改；落位 `docs/testing/`）：

- TR：`test-report-template.md`（`^[a-z0-9]+-tr-.+\.md$`；必填：被测版本）
- BUG：`bug-registry-template.md`（`^[a-z0-9-]+bugs\.md$|^[a-z0-9-]+bug-[a-z0-9-]+\.md$`；必填：适用域）

**硬约束要点**：
- 编号：TR `TR-[A-Z][A-Z0-9]{1,15}-v\d+\.\d+(\.\d+)?`、BUG `BUG-[A-Z][A-Z0-9]{1,15}-\d{3}`；TR 状态受 `TRACE-TR-RELEASE-STATE` 校验（草稿/非准出不能支撑发布）。
- JUnit 证据（`TRACE-COVERAGE-JUNIT`）：`trace --junit <XML>` 须存在绑定 AC 的 passed 且 0 failure/error。
- 逃逸归因（CR/BUG 必填，关闭前强制正式归因）：`root_cause_stage`（requirement/design/contract/task_pack/implementation/test/ops）、`escaped_upstream_doc`、`should_gate_have_caught`（yes/semantic/novel）；未关闭填 `待归因`，关闭时 `yes|semantic` 须以 `gate_improvement_ref` 关联改进项（`yes`→新规则+变异测试 PR；`semantic`→新 Rubric+Golden Eval PR）。
- 48h SLA：上游根因确认归因后 48 小时内合入新规则/Rubric 与回归用例，把教训固化为永久代码资产。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TR 或 BUG 路径> --junit <JUnit XML路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --junit <JUnit XML路径>
```

- **退出码**：0 通过；1 规则违规；2 环境/参数/版本锁（`INSTALL-VERSION-LOCK` 升 kit）或未知参数；3 待后续动作（迁移确认等）。
- **执行后自检与规范 review（必做）**：跑完门禁，记录命令/退出码/证据等级（实测/推断/猜测）；对照开工前规范条款、模板与 `references/` 清单逐项判定「符合/不适用/存在例外」+条款号+证据；「必须」不符先修正，否则例外登记并停交接；未执行禁写通过。
- **改动清单与漂移检查（必做）**：列出新增/修改/删除文件及摘要，核对已落实、位置正确、无冲突/重复/遗漏，文档/脚本/版本/测试/引用一致；涉 Git/发布核对工作区/提交/远端；漂移如实说明并处理，未处理列待处理并停交接，**不得称已完成**。
- **交付**：状态动作、改动清单与漂移结论、自检退出码、评审要点、待确认项；不得代签。

隔离评审、整改与真人签发闭环见 §6（仅 TR 走 approve，其他类型拒绝且零写盘）。
- `BUG` 缺陷表（多行表、无 `code`）不走签发：按行状态与逃逸归因门禁（关闭行禁待归因、关联 `gate_improvement_ref`）与 MR 评审闭环，禁标文档 `effective`。

## 6. 独立评审

1. `review-self --file <路径> --role <角色>`（仅 TR）：自检，不替代独立评审。
2. `review-prepare --file <路径> --skill sdlc-test-execution --role <角色> --run <本技能租约>`：runner 可验证才自动派发，否则停下交人类按 `review-prompt.md` 派发。
3. `review-submit --file <路径> --report <结果> --role <评审角色>`：不通过按 findings 整改；3 轮 `REVIEW-ROUND-LIMIT` 升级 R2/R10；目标变更 `REVIEW-RESULT-STALE`。
4. accept 后 `review-card` 生成终审卡，非作者授权人类 `approve`（高风险双签）。
- BUG（requiresApprovalSignature=false）不走 review/submit/approve，按 §5 MR/lint 门禁闭环。
