---
name: sdlc-test-driven-development
description: 编码阶段按“先写失败测试(红)→最小实现(绿)→重构”推进，用例绑定 AC 并产出真实 JUnit XML 证据。当用户要求写代码、修 BUG、按任务包实现或 TDD 时触发；不写需求/设计文档。
version: "3.0.0"
---

# 测试驱动开发（TDD）

> pack 3.0.0/kit 3.0.0/模板 v2.1；硬约束见 `contracts/` 与 `sdlc-gate`。

## 1. 触发与不触发边界

- 触发：已有允许编码的 TASK 任务包，需要写实现代码；修 BUG 需先写复现失败测试；用户明确要求 TDD。
- 不触发：写需求规格（用 sdlc-to-requirements）；拆任务包（用 sdlc-to-tasks）。

## 2. 角色与上下游职责边界

- 主责：在 write_scope 内实现代码与测试，让每个 AC 有真实断言与运行证据
- 启动授权：仅 R6 可执行；权限唯一事实源 `contracts/roles/permissions.json`，越权由 `context build` 拒绝并零写盘。
- 上游：TASK 生成区切片 + 现有测试框架
- 下游：sdlc-implement（交付说明）；sdlc-test-execution（执行报告）
- 红线：禁改测试期望迎合错实现；禁删失败测试；禁越 write_scope 或改门禁脚本
- 状态：只写 `draft`（`in_review` 由评审工具写；`reviewed` 仅 TC/BUG 经 `review-card-sign` 写）；禁手写 effective/reviewed、代签、改摘要行。

## 3. 上下文装配（唯一入口）

项目根执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-test-driven-development --role R6 --actor <actor-id> --task <TASK编号>
```

- 先运行 `docpack verify` 确认任务包快照有效；编码切片已内嵌在 TASK 第 3 节，下方 `context build` 补充写路径与快照纪律。
- P0 全注入；非 P0 按相关性在 1200 token 内裁剪（`--max-tokens` 调，省略见 `omittedNonP0Ids`）。

**执行前门禁（不通过仅报阻断原因与待澄清问题，不写文件）**：
- **意图范围**：不明先只读排查，唯一可推断时列依据并**经用户确认才写**；多候选或无法推断即停，**不明确不写文件**。
- **冲突阶段**：核对编号/路径/状态/归属与上游生效；已生效目标先判阶段（开发前/开发中/验收后），矛盾即停；下游不改上游，变更走 CR。
- **规范上下文**：先读 `docs/standards/AGENTS.md` 与适用规范条款（本技能无内置 references 目录），核对上游生效；不足/未生效即停列缺口，**禁编造/推测**。

## 4. 产出契约与模板入口

- 不直接产出受管业务规格文档；评审报告由 `review-submit` 自动生成。业务角色词典：`.sdlc/roles.yaml`（仅需求业务角色）；研发人员/签发人注册表：`.sdlc/actors.yaml`（执行授权来自 `contracts/roles/permissions.json`，严格模式唯一事实源；仅 legacy 兼容项目使用 `.sdlc/owners.yaml`）。

**硬约束要点**：
- 铁律：无失败测试不写生产代码。先写一个最小失败测试并实跑确认因缺功能而失败（红）→ 最小实现到全绿 → 重构保持全绿；先写的生产代码须删除重来。
- 测试名/注解绑定 AC（如 `@Tag("AC-AUTH-01-01")`），测试验证真实行为（避免只测 mock）；门禁从测试代码与 JUnit XML 取证，文档字符串不算覆盖，禁删失败测试。
- 分支须符合 `branchPattern`（`feat/<域>/TASK-...` 或 `fix/<域>/TASK-...`）并与 `--task` 一致。
- `trace --junit <XML>` 校验真实 passed 且 0 failure/error，未跑测试不能通过 `TRACE-COVERAGE-JUNIT`。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs exec preflight --branch <当前分支名> --task <TASK编号> --run <Run Lease id> --role R6 --actor <actor-id>
node docs/00-governance/scripts/sdlc-gate.cjs trace --junit <JUnit XML路径> --commit <sha> --require-provenance --require-ci
```

- **退出码**：0 通过；1 规则违规；2 环境/参数/版本锁（INSTALL-VERSION-LOCK 升 kit）或未知参数；3 待后续动作。
- **执行后自检与规范 review（必做）**：记录命令/退出码/证据等级；对照规范/模板/适用规范条款（本技能无内置 references） 逐项判定「符合/不适用/存在例外」+条款号+证据；「必须」不符先修正，否则登记例外并停交接；未执行禁写通过。
- **改动清单与漂移检查（必做）**：列出增删改文件与摘要，核对落实/位置/无冲突重复遗漏及文档/脚本/版本/测试/引用一致；涉 Git/发布核对工作区/提交/远端；漂移如实说明并处理，未处理停交接，**不得称已完成**。
- **交付**：状态、改动清单与漂移结论、自检退出码、评审要点、待确认项、下一步（签发型→approve；非签发型→§6 签终审卡）；不得改 effective/代签/改评审结论。

代码与证据闭环：

- 代码与测试经 MR + CI 门禁（`lint` / `trace --junit <JUnit XML>` / `exec preflight`）全绿后由人工评审合入，不走 `approve`。

## 6. 独立评审

- 产出 代码与测试 不走 `approve`；由 §5 的 MR + CI（`lint`/`trace --junit`/`exec preflight`）验证证据。
