---
name: sdlc-test-execution
description: 按 TC 执行测试并产出 TR 与 BUG，用真实 JUnit XML 绑定 AC，落实归因与 48h 回流。执行测试/出测试报告/登记缺陷时触发。
version: "3.0.0"
---

# 测试执行与缺陷归因（TR / BUG）

> pack 3.0.0/kit 3.0.0/模板 v2.1；硬约束见 `contracts/` 与 `sdlc-gate`。

## 1. 触发与不触发边界

- 触发：执行测试写 TR / 登记 BUG；用 JUnit XML 核验 AC 覆盖与准出结论；对下游暴露缺陷做根因归因与回流。
- 不触发：未运行测试或无 JUnit 就写“已通过”；上游根因 BUG 无规则回流证据就关闭。

## 2. 角色与上下游职责边界

- 主责：保证测试记录真实、TR 准出结论可靠、BUG 归因回流闭环
- 启动授权：仅 R7 可执行；权限唯一事实源 `contracts/roles/permissions.json`，越权由 `context build` 拒绝并零写盘。
- 上游：TC、JUnit XML 报告、被测实现
- 下游：sdlc-to-release（凭 TR 准出决定上线）
- 红线：禁把 failed/未跑测试写成通过；BUG 关闭禁留「待归因」；禁删归因字段逃避回流
- 状态：只写 `draft`（`in_review` 由评审工具写；`reviewed` 仅 TC/BUG 经 `review-card-sign` 写）；禁手写 effective/reviewed、代签、改摘要行。

## 3. 上下文装配（唯一入口）

项目根执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-test-execution --role R7 --actor <actor-id> --output <tr|bug>
```

- `context build` 装配归因回流 P0 与证据纪律。
- **必读 references**：`references/execution-guide.md`、`references/result-docs-guide.md`（先读相关章节）。
- P0 全注入；非 P0 按相关性在 1200 token 内裁剪（`--max-tokens` 调，省略见 `omittedNonP0Ids`）。

**执行前门禁（不通过仅报阻断原因与待澄清问题，不写文件）**：
- **意图范围**：不明先只读排查，唯一可推断时列依据并**经用户确认才写**；多候选或无法推断即停，**不明确不写文件**。
- **冲突阶段**：核对编号/路径/状态/归属与上游生效；已生效目标先判阶段（开发前/开发中/验收后），矛盾即停；下游不改上游，变更走 CR。
- **规范上下文**：先读 `docs/standards/AGENTS.md` 与必读 `references/`，核对上游生效；不足/未生效即停列缺口，**禁编造/推测**。

## 4. 产出契约与模板入口

模板在 `docs/00-governance/templates/`（Codegen 生成，禁手改；落位 `docs/testing/`）：

- TR：`test-report-template.md`（`^[a-z0-9]+-tr-.+\.md$`；必填：被测版本）
- BUG：`bug-registry-template.md`（`^[a-z0-9-]+bugs\.md$|^[a-z0-9-]+bug-[a-z0-9-]+\.md$`；必填：适用域）

**硬约束要点**：
- 编号：TR `TR-[A-Z][A-Z0-9]{1,15}-v\d+\.\d+(\.\d+)?`、BUG `BUG-[A-Z][A-Z0-9]{1,15}-\d{3}`；TR 状态受 `TRACE-TR-RELEASE-STATE` 校验（草稿/非准出不得发布）。
- JUnit 证据（`TRACE-COVERAGE-JUNIT`）：`trace --junit <XML>` 须存在绑定 AC 的 passed 且 0 failure/error。
- 逃逸归因（CR/BUG 必填）：`root_cause_stage`（requirement/design/contract/task_pack/implementation/test/ops）、`escaped_upstream_doc`、`should_gate_have_caught`（yes/semantic/novel）；未关闭填 `待归因`，关闭时 `yes|semantic` 须以 `gate_improvement_ref` 关联改进项（`yes`→新规则+变异测试 PR；`semantic`→新 Rubric+Golden Eval PR）。
- 48h SLA：根因确认后 48 小时内合入新规则/Rubric 与回归用例，固化为永久资产。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TR 或 BUG 路径> --junit <JUnit XML路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --junit <JUnit XML路径>
```

- **退出码**：0 通过；1 规则违规；2 环境/参数/版本锁（INSTALL-VERSION-LOCK 升 kit）或未知参数；3 待后续动作。
- **执行后自检与规范 review（必做）**：记录命令/退出码/证据等级；对照规范/模板/references 逐项判定「符合/不适用/存在例外」+条款号+证据；「必须」不符先修正，否则登记例外并停交接；未执行禁写通过。
- **改动清单与漂移检查（必做）**：列出增删改文件与摘要，核对落实/位置/无冲突重复遗漏及文档/脚本/版本/测试/引用一致；涉 Git/发布核对工作区/提交/远端；漂移如实说明并处理，未处理停交接，**不得称已完成**。
- **交付**：状态动作、改动清单与漂移结论、自检退出码、评审要点、待确认项；不得代签。

隔离评审、整改与真人签发见 §6（仅 TR 走 approve，其他类型拒绝且零写盘）。
- `BUG` 不走 `approve`：可走编排 `review-submit`（非必须），accept 后须非作者人类 `review-card → review-card-payload → 离线签名 → review-card-sign` 才锁定 `reviewed`（严格模式 lint 校验签名链）；关闭行须逃逸归因+`gate_improvement_ref`，禁标 `effective`。

## 6. 独立评审

1. `review-self --file <路径> --role <角色> --actor <作者>`（仅 TR 走 approve）：自检，不替代独立评审。
2. `review-prepare --file <路径> --skill sdlc-test-execution --role <角色> --actor <作者> --run <本技能租约>`：runner 验证通过才派发，否则停下交人类按 `.sdlc/reviews/<code>/prompt-rN.md`。
3. `review-submit --file <路径> --report <结果> --role <评审角色> --actor <派发人>`：不通过按 findings 整改；3 轮 `REVIEW-ROUND-LIMIT` 升级 R2/R10；目标变更 `REVIEW-RESULT-STALE`。
4. `accept` 后 `review-card` 生成终审卡：签发型非作者人类 `approval-payload → 离线签名 → approve`；非签发型 `review-card-payload → 离线签名 → review-card-sign`（Agent 拒绝/零写盘；TC/BUG 签后写 `reviewed`）。
- `BUG` 不走 `approve`：可走编排 `review-submit`（非必须），accept 后须 `review-card → review-card-payload → 离线签名 → review-card-sign` 才锁 `reviewed`；`review-pack`/`approve` 拒绝。
