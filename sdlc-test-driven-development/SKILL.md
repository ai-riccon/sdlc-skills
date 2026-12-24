---
name: sdlc-test-driven-development
description: 编码阶段按“先写失败测试(红)→最小实现(绿)→重构”推进，用例绑定 AC 并产出真实 JUnit XML 证据。当用户要求写代码、修 BUG、按任务包实现或 TDD 时触发；不写需求/设计文档。
version: "2.0.0"
---

# 测试驱动开发（TDD）

> 契约生成（pack 2.0.0 / kit 2.0.0 / 模板 v2.0），硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：
  - 已有允许编码的 TASK 任务包，需要写实现代码
  - 修 BUG 需先写复现失败测试
  - 用户明确要求 TDD
- 不触发：
  - 写需求规格（用 sdlc-to-requirements）
  - 拆任务包（用 sdlc-to-tasks）

## 2. 角色与上下游职责边界

| 维度 | 边界约定 |
|---|---|
| 主责 | 在 write_scope 内实现代码与测试，让每个 AC 有真实断言与运行证据 |
| 上游（只读） | TASK 生成区切片 + 现有测试框架 |
| 下游接收 | sdlc-implement（交付说明）；sdlc-test-execution（执行报告） |
| 权限红线 | 禁改测试期望迎合错实现；禁删失败测试；禁越 write_scope 或改门禁脚本 |
| 状态纪律 | 起草阶段只写 `draft`（`in_review` 由 `review-submit` 或评审流程写入）；禁手写 `effective`，禁代填评审或签发人，禁手改头部粗体摘要行。 |

## 3. 上下文装配（唯一入口）

在目标项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-test-driven-development --task <TASK编号>
```

- 先运行 `docpack verify` 确认任务包快照有效；编码切片已内嵌在 TASK 第 3 节。
- 下方 `context build` 补充写路径边界、真实断言与快照纪律规则。
- 执行前先读 `docs/standards/AGENTS.md` 明确适用规范；意图或边界不清时停手上报，不自行豁免。
- P0 卡片 100% 覆盖注入；非 P0 按相关性在默认 1200 token（`--max-tokens` 可调）预算内裁剪，省略项见 `omittedNonP0Ids`。

## 4. 产出契约与模板入口

- 不直接产出受管业务规格文档；评审报告由 `review-submit` 自动生成。角色登记：`.sdlc/roles.yaml`，签发白名单：`.sdlc/owners.yaml`。

**硬约束要点**：
- 测试名/注解绑定 AC 编号（如 `@Tag("AC-AUTH-01-01")`），门禁从测试代码与 JUnit XML 提取证据，文档字符串不算覆盖。
- 分支须符合 `branchPattern`（`feat/<域>/TASK-...` 或 `fix/<域>/TASK-...`）并与 `--task` 一致。
- `trace --junit <XML>` 校验真实 passed 且 0 failure/error，未跑测试不能通过 `TRACE-COVERAGE-JUNIT`。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs exec --branch <当前分支名> --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs trace --junit <JUnit XML路径>
```

- **退出码与版本锁**：0=通过；1=规则违规（按 rule_id 修复）；2=环境/参数/版本锁（`INSTALL-VERSION-LOCK` 须先升级 kit）或未知参数；3=需后续动作（迁移确认等）。
- **必做自检与披露**：逐项核对规范符合性（证据分实测/推断/猜测，未执行禁写通过）；交接列出全部改动文件清单并确认无漂移。

代码与证据闭环：

- 代码与测试经 MR + CI 门禁（`lint` / `trace --junit <JUnit XML>` / `exec preflight`）全绿后由人工评审合入，不走 `approve`。
- `DELIVERY`（无 `code`/`status`/`version`）随代码同 MR 提交，靠上方 `lint --path` + MR 评审闭环；禁调 `review-pack`/`review-submit`/`approve`（工具拒绝）。
