---
name: sdlc-test-driven-development
description: 编码阶段按“先写失败测试(红)→最小实现(绿)→重构”推进，用例绑定 AC 并产出真实 JUnit XML 证据。当用户要求写代码、修 BUG、按任务包实现或 TDD 时触发；不写需求/设计文档。
version: "2.1.3"
---

# 测试驱动开发（TDD）

> 契约生成 pack 2.1.3/kit 2.1.3/模板 v2.1；硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：已有允许编码的 TASK 任务包，需要写实现代码；修 BUG 需先写复现失败测试；用户明确要求 TDD。
- 不触发：写需求规格（用 sdlc-to-requirements）；拆任务包（用 sdlc-to-tasks）。

## 2. 角色与上下游职责边界

- 主责：在 write_scope 内实现代码与测试，让每个 AC 有真实断言与运行证据
- 启动授权：仅 R6 可在新会话执行本技能；角色权限唯一事实源为 `contracts/roles/permissions.json`，越权由 `context build` 拒绝并零写盘。
- 上游：TASK 生成区切片 + 现有测试框架
- 下游：sdlc-implement（交付说明）；sdlc-test-execution（执行报告）
- 红线：禁改测试期望迎合错实现；禁删失败测试；禁越 write_scope 或改门禁脚本
- 状态：只写 `draft`（`in_review` 由 `review-submit` 写入）；禁手写 `effective`、代签、改头部摘要行。

## 3. 上下文装配（唯一入口）

项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-test-driven-development --role R6 --task <TASK编号>
```

- 先运行 `docpack verify` 确认任务包快照有效；编码切片已内嵌在 TASK 第 3 节，下方 `context build` 补充写路径与快照纪律。
- P0 全注入；非 P0 按相关性在 1200 token 内裁剪（`--max-tokens` 调，省略见 `omittedNonP0Ids`）。

**执行前门禁（任一不通过仅报阻断原因与待澄清问题，不写文件）**：
- **意图范围**：操作/目标/范围不明先只读排查，唯一可推断时列依据并**请用户确认后才写**；多候选或无法推断即停；**不明确不写文件**。
- **冲突阶段**：核对编号/路径/状态/归属与上游生效；已生效目标先判阶段（开发前/开发中/验收后），矛盾即停，不默认开发前；下游不改上游，变更走 CR。
- **规范上下文**：先读 `docs/standards/AGENTS.md` 与必读 `references/`，确认初始化并核对上游；不足或上游未生效即停列缺口，**禁编造/推测**。

## 4. 产出契约与模板入口

- 不直接产出受管业务规格文档；评审报告由 `review-submit` 自动生成。角色登记：`.sdlc/roles.yaml`，签发白名单：`.sdlc/owners.yaml`。

**硬约束要点**：
- 铁律：无失败测试不写生产代码。先写一个最小失败测试并实跑确认因缺功能而失败（红）→ 最小实现到全绿 → 重构保持全绿；先写的生产代码须删除重来。
- 测试名/注解绑定 AC（如 `@Tag("AC-AUTH-01-01")`），测试验证真实行为（避免只测 mock）；门禁从测试代码与 JUnit XML 取证，文档字符串不算覆盖，禁删失败测试。
- 分支须符合 `branchPattern`（`feat/<域>/TASK-...` 或 `fix/<域>/TASK-...`）并与 `--task` 一致。
- `trace --junit <XML>` 校验真实 passed 且 0 failure/error，未跑测试不能通过 `TRACE-COVERAGE-JUNIT`。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs exec --branch <当前分支名> --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs trace --junit <JUnit XML路径>
```

- **退出码**：0 通过；1 规则违规；2 环境/参数/版本锁（`INSTALL-VERSION-LOCK` 升 kit）或未知参数；3 待后续动作（迁移确认等）。
- **执行后自检与规范 review（必做）**：跑完门禁，记录命令/退出码/证据等级（实测/推断/猜测）；对照开工前规范条款、模板与 `references/` 清单逐项判定「符合/不适用/存在例外」+条款号+证据；「必须」不符先修正，否则例外登记并停交接；未执行禁写通过。
- **改动清单与漂移检查（必做）**：列出新增/修改/删除文件及摘要，核对已落实、位置正确、无冲突/重复/遗漏，文档/脚本/版本/测试/引用一致；涉 Git/发布核对工作区/提交/远端；漂移如实说明并处理，未处理列待处理并停交接，**不得称已完成**。
- **交付**：状态动作、改动清单与漂移结论、自检退出码、评审要点、待确认项、下一步（独立评审→真人 `approve`）；不得改 `effective`/代签/改评审结论。

代码与证据闭环：

- 代码与测试经 MR + CI 门禁（`lint` / `trace --junit <JUnit XML>` / `exec preflight`）全绿后由人工评审合入，不走 `approve`。
- `DELIVERY`（无 `code`/`status`/`version`）随代码同 MR 提交，靠上方 `lint --path` + MR 评审闭环；禁调 `review-pack`/`review-submit`/`approve`（工具拒绝）。

## 6. 独立评审

1. `review-self --file <路径> --role <角色>`：自检（不替代独立评审）。
2. `review-prepare --file <路径> --skill <技能> --role <角色>`：runner 隔离可验证才自动派发新会话子 Agent，否则停下交人类按 `review-prompt.md` 派发。
3. `review-submit --file <路径> --report <结果> --role <角色>`：不通过按 findings 整改重评，3 轮 `REVIEW-ROUND-LIMIT` 升级 R2/R10；目标变更 `REVIEW-RESULT-STALE`。
4. accept 后 `review-card` 生成终审卡，非作者且具签发角色的人类 `approve`（高风险加核验/双签）。
