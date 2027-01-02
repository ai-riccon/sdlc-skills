---
name: sdlc-triage
description: 在用户不知道该用哪个 sdlc-* 技能或流程、或反馈性质不明时，先只读核实事实并判定类型（BUG/需求/变更/UIUX 优化/运维等），必要时用 sdlc-grilling 澄清；经用户确认后转为调度者创建独立新会话派发、监控、验收并交付。已明确目标技能或任务类型时不触发。
version: "4.1.0"
---

# 问题研判、流程路由与调度（sdlc-triage）

> pack 4.1.0 / kit 4.1.0 / 模板 v4.0；契约 `contracts/`；门禁 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：不知道应执行哪个 sdlc-* 技能或流程；反馈性质不明，需先判定是 BUG、新需求、需求变更、UIUX 优化、发布运维、治理或安装问题；需要按研判结论派发独立会话、监控完成、验收并向用户交付。
- 不触发：用户已明确指定某个 sdlc-* 技能或任务类型（直接使用该技能）；未核实事实就凭用户措辞直接登记 BUG/CR 或直接改代码/文档；要求跳过门禁、独立 Critic、TDD 或用户必须决策的检查点。
- 任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：用户原始反馈或诉求、项目仓库（`docs/` 受管文档、门禁与测试证据、Git 状态）、已有 BUG/CR/TR/TASK 与 `.sdlc/grilling/` 记录；澄清答复与用户对确认包的确认。
- 交付物：非受管研判与调度记录（`.sdlc/triage/<id>.json` 与报告）、确认包；用户确认后创建/续派独立子会话、监控验收并向用户交付汇总；不直接产出受管文档。
- 模板入口：本 skill 不直接产出受管文档；涉及受管文档时使用对应领域技能的模板。
- **必读规范（先实际读取 `docs/standards/<名>-standard.md`）**：按 `docs/standards/AGENTS.md` 任务类型映射只读适用规范与章节（不整篇加载），核心强制条款不得跳过，缺失或未读适用章节即停。候选规范：document-knowledge-management、requirements-design、testing；契约入口 `contracts/`。

**研判与调度硬约束**：
- 先按项目事实核实：只读核对 `docs/` 受管文档（需求/设计/任务/测试/CR/发布）、Git 状态与只读门禁（`version`、`stage-check`、`lint`、`docpack verify`、`report --json`、已有 CR 的 `change impact`），记录命令/退出码/证据；不得仅凭措辞定性或编造；核实阶段不得向 `docs/` 或 `.sdlc/` 写临时文件。
- 事实不清或属业务口径时调用 skill 工具加载并执行 `sdlc-grilling`，向用户提问并落盘 `.sdlc/grilling/`；只问分类必需口径，区分已核实事实与用户决定；不代替下游必做的 grilling。
- 分类与路由：实现背离现有规格→BUG（小修复快车道：`sdlc-test-execution`→`sdlc-change-request`→`sdlc-to-tasks`→`sdlc-implement`→回归）；规格缺口/变更→`sdlc-change-request` 并按需加载 `sdlc-to-requirements`/`sdlc-to-tech-design`/`sdlc-to-api`/`sdlc-to-database`/`sdlc-to-uiux`；新能力→`sdlc-to-requirements`；UI/UX 优化在规格内按 BUG，规格变更走 CR + `sdlc-to-uiux`；发布/故障→`sdlc-to-operations`（必要时 `sdlc-to-release`）；追溯/一致性→`sdlc-governance`；安装→`sdlc-install`；无法判定继续澄清。凡 CR/需求/API/UIUX 变更涉及 AC 或测试口径，链路须含 `sdlc-to-testing`；`sdlc-test-execution` 只按 TC 执行并回填结果/TR/BUG，不新增或修改 TC 设计。
- 先输出确认包：事实与证据、分类、每步主技能/依赖/目录、预期交付、验收命令与标准、须由用户决策的检查点与 CR/替代版本/重开 G6/G7；未获用户明确确认前禁止创建任何子会话或派发任务，路线或范围变化须重新确认；不代替下游 grilling 答复或 TASK 计划确认。
- 确认后本会话转为调度者，状态记入 `.sdlc/triage/<id>.json`；只创建/续派独立会话、转发与监控、只读验收与汇报，不直接改代码或受管文档，不写 `.sdlc/reviews`/`.sdlc/evidence`，不绕过 guard、门禁或 Critic。
- 派发契约：每个子会话只执行一个主技能，prompt 写明技能名、目标、输入、硬约束、预期交付与固定回报（status=done|needs_user|blocked|failed、交付物、命令/退出码/证据、Critic 记录、待用户问题、遗留项）；实现类子会话须加载 `sdlc-test-driven-development`；默认串行单工作区，仅 task-order 允许时并行并使用独立 git worktree/会话与独立计划/JUnit，禁止同工作区并发写共享 task-list；CR 首次落盘只登记影响，替代版本落盘后须更新该 CR 处置并过 CR-IMPACT-SYNC，CR 闭环前不得单独提交基线。
- 监控与用户检查点：等待宿主完成通知而非空转轮询；子会话返回 needs_user 时把问题原样转交用户、等待答复后续派同一会话或新会话并带入已有产物与答复，不代答；grilling、TASK 计划确认、发布/运维事实等必须由用户决策；失败、上游缺口或需新增 CR 时暂停并请用户确认路线，不擅自扩范围。
- 验收与重派：每步完成后独立只读验收——核对门禁真实退出码、交付物/JUnit/DELIVERY/Critic 记录与当前版本一致、Git diff/写域合法且未改受保护路径或生成区、满足确认包标准与用户答复；未验证写 notChecked，不得写成通过；每步最多 1 次纠正性重派（新会话携失败清单），仍失败则 blocked 上报；禁止无限循环或借重派绕过 Critic 预算。
- 宿主能力与降级：自动派发依赖宿主创建独立会话、完成通知与结果/续派能力；宿主不具备时降级手动模式，输出可复制 Prompt 并说明，不得假装已派发、已监控或已验收。
- 最终交付：全部步骤验收通过后向用户汇总改动、真实命令与退出码、证据路径、Critic 结果、未验证项、遗留风险与下一步；报告写 `.sdlc/triage/<id>-report.md`（非受管）。
- **上游缺口处理**：发现上游矛盾/缺口或涉及定稿基线变更时，先记录事实并纳入确认包，由对应阶段主技能按 sdlc-change-request 处理；本 skill 不代写上游或受管文档，不反向改写上游。

## 3. 工作方式

**上游/上下文门禁**：本 skill 无上游 stage-check 前置（用户原始诉求、项目仓库事实与现有受管文档/证据）；只核对模板/契约/规范齐备，开放问题由本 skill 或 `sdlc-grilling` 澄清并登记结论/状态（STAGE-OPEN-QUESTIONS）；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；完成后解锁：确认包获用户确认后进入调度者派发、监控与验收；交付后解锁对应受影响阶段的后续技能。

人类触发后本 skill 用 `node`/`pwsh` 自动执行脚本、门禁与修复循环；禁编造编号/引用/测试结果/证据，不明确处向用户确认并回填开放问题；产出/修改后运行门禁与独立 Critic（记退出码）：

```pwsh
$GATE = "docs/00-governance/scripts/sdlc-gate.cjs"
node $GATE version --json
node $GATE lint --path <相关文档路径>
node $GATE stage-check --phase <G0..G8>
node $GATE report --repo-root . --json
```

- 命令块为 PowerShell 7；bash 下把首行 `$GATE` 改为 `GATE`。
- 门禁说明：只做只读研判与调度；子会话各自按对应技能执行门禁、独立 Critic 与证据留证。
- 本 skill 无受管交付物：不执行 `review pack`/`review submit`；其产出的受管文档由对应领域技能执行 lint 与独立 Critic 留证。
- 质量优先：门禁或 Critic 报错须修复；不得改门禁/契约/模板、删失败测试或伪造证据。

## 4. 交付与自检

- 交付：改动摘要、命令/退出码、证据与等级（实测/静态核验/未验证）、遗留与下一步；阻断修复复检通过后结束；超限或无法完成如实报告；未执行不得写通过；生成物不得手改。
