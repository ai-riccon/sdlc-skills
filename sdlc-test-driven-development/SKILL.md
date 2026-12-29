---
name: sdlc-test-driven-development
description: 可被 sdlc-implement 默认加载执行的编码铁律：先写失败测试(红)→最小实现(绿)→重构，用例绑定 AC 并产出真实 JUnit XML 证据。写代码、修 BUG、按任务包实现或 TDD 时触发；不写需求/设计文档。
version: "4.0.0"
---

# 测试驱动开发（TDD）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约 `contracts/`；门禁 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：已有就绪 TASK 任务包，需要实现代码；修复 BUG 前先写复现失败测试；sdlc-implement 编码前强制加载执行或用户要求 TDD。
- 不触发：编写需求或设计文档（用 sdlc-to-requirements 等）；拆解任务包（用 sdlc-to-tasks）。
- 任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：通过 docpack verify 的 TASK 任务包（§3 compact 任务上下文与 §2 引用）、现有测试框架/构建命令与绑定 AC 的验收口径。
- 交付物：生产代码、自动化测试、红/绿执行证据与真实 JUnit XML 证据（不直接产出受管文档）。
- 模板入口：本 skill 不直接产出受管文档；涉及受管文档时使用对应领域技能的模板。
- **必读规范（先实际读取 `docs/standards/<名>-standard.md`）**：按 `docs/standards/AGENTS.md` 任务类型映射只读适用规范与章节（不整篇加载），安全/测试/交付证据等核心强制条款不得跳过，缺失或未读适用章节即停（missing/unread applicable sections -> stop）。候选规范：testing、java-backend-coding、frontend-coding、secure-development；契约入口 `contracts/`。

**TDD 约束**：
- 可被 sdlc-implement 默认加载执行；开始编码前必须调用 skill 工具加载本技能并真实按本规则执行，不得只在文字中声明 TDD。
- 铁律：无失败测试不写生产代码。先写最小失败测试并实跑确认因缺功能失败（红）→ 最小实现至全绿（绿）→ 重构保持全绿；保留红/绿执行证据与 JUnit XML。
- 测试名或注解绑定 AC（如 `@Tag("AC-AUTH-01-01")`）；断言真实验证行为而非只测 mock；不得删除失败测试或改期望迎合实现。
- 只在任务 write_scope 允许路径内改动；超范围先更新任务包或提交变更申请；不得改门禁脚本或模板。
- 测试断言禁止模糊词（“正常”、“正确”、“符合预期”、“无异常”、“运行良好”、“友好提示”），预期写具体状态值、结果码或字段变化；仅以真实执行结果与 JUnit XML 作为证据。
- 证据文件：运行 JUnit 前确保 `.sdlc/evidence` 目录存在；每个 TASK 使用独立文件 `.sdlc/evidence/<TASK>-junit.xml` 并写入计划 `verification[].evidence`（G5 只绑定计划声明的 XML，防止多任务互相使 evidence 失效）。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「通过 `docpack verify` 的就绪 TASK、上游切片与现有测试/构建命令（G3/G4 已通过）」、上游 stage-check 通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS；未关闭须停下向用户提问回填，不得带未关闭问题继续/交付）、模板/契约/规范齐备；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；补齐后解锁：红/绿证据与 JUnit 归档后解锁 sdlc-implement 完成 DELIVERY（G5）与 sdlc-test-execution 的 TR（G6）。

人类触发后由本 skill 用 `node`/`pwsh` 自动执行脚本、门禁与修复循环；禁编造编号、引用、测试结果或证据，不明确处向用户确认回填开放问题；产出/修改后运行门禁与独立 Critic（记录真实退出码）：

```bash
GATE="node docs/00-governance/scripts/sdlc-gate.cjs"
$GATE docpack verify --task <TASK编号>
$GATE trace --junit .sdlc/evidence/<TASK>-junit.xml
$GATE review pack --file <交付物路径> --json
$GATE review submit --file <交付物路径> --report <critic-report.json>
```

- 门禁说明：本技能不直接产出受管文档；代码与测试证据随 sdlc-implement 的 DELIVERY 走 lint 与 review pack/submit 留证。
- Critic：`review pack --file <交付物> --json` 取材料，交只读新上下文 Critic 子会话按 `contracts/review/review.json` 出 `critic-report/v1`，`review submit` 记入 `.sdlc/reviews/<hash16>.json`；每轮新建子会话，不得复用上一轮会话上下文。
- 预算（每周期）：1 轮全量 + ≤1 次复检（`review pack --recheck`）；修复引入新阻断可级联 1 次（总≤3）；无效提交不计，通过/新版本/CR 重置；超限停上报、禁写通过；`stage-check` 核对本阶段交付物 `.sdlc/reviews` 通过记录（缺/过期/阻断即阻断；TASKLIST 活文档除外）。
- trace：维护 `docs/00-governance/traceability-matrix.md` 17 项按阶段填「是/不适用」+证据（未到阶段填不适用+依据），主表/证据行完整；G1–G4 仅缺 TC/JUnit 的 `TRACE-COVERAGE-JUNIT` 可 exit 1，其余清零；G5 起 TC↔AC↔JUnit 清零。
- 质量优先：门禁或 Critic 报错须修复；不得改门禁、契约、模板生成物、删失败测试或伪造证据。

## 4. 交付与自检

- 交付：改动摘要、命令与退出码、证据与等级（实测/静态核验/未验证）、遗留与下一步；阻断全部修复复检通过后再结束，超限或无法完成如实报告；未执行不得写为通过；模板与契约生成物不得手改。
