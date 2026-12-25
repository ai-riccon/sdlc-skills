# sdlc-skills 详细设计及软件研发全流程使用说明

> 文档版本：1.1（基于 sdlc-skills pack `3.0.0` / templateVersion `v2.1`）
> 适用对象：技术部负责人、项目管理、需求/架构/API/数据库/UIUX/开发/测试/发布/运维安全与治理角色，以及接入任何 Agent 工具的研发人员
> 事实基线：`contracts/`（单一事实源）、16 个 `sdlc-*` 技能的 `SKILL.md`、kit 模板与脚本、`tools/gate` 与 `tools/codegen` 源码、现有用户指南与报告。本文所有“必须/禁止”均以仓库契约为准；契约未规定的组织落地细节以 `[假设]`、`[待确认]` 显式标注。
> 边界补充：评审节点已统一为 `Gx-Review`（见 §9.1）；最小团队/声明性字段/异栈适配/推广前置以 [adoption-boundaries.md](../user-guide/adoption-boundaries.md) 为唯一事实源，本文不再重复。
> v3.0.0 边界补充：破坏性变更（CLI 旧参数移除、ITER/RELEASE 编号、填充句门禁、签发人 `actors.yaml`、项目红线下沉 constitution）与 v3.1 延后项见 `docs/migration/v2.1-to-v3.0.md` 与 `CHANGELOG.md` 的 `## v3.0.0` 段落。

---

## 0. 阅读约定与术语

| 术语 | 含义 |
| --- | --- |
| R1–R10 | 技术部 10 类人类角色：R1 需求负责人、R2 技术方案/架构负责人、R3 API 契约负责人、R4 数据库设计负责人、R5 UI/UX 负责人、R6 开发实现负责人、R7 测试设计与执行负责人、R8 发布负责人、R9 运维与安全负责人、R10 治理与流程负责人 |
| G0–G8 | 从初始化到上线复盘学习的 9 个阶段门；每阶段由 `stage-check --phase Gx` 校验并由对应角色完成人类决策 |
| Actor | `.sdlc/actors.yaml` 中登记的真实人类/Agent 身份；人类必须有真实公钥，Agent 单独 `kind: agent` 且 `signer_for` 为空 |
| Run Lease | `sdlc-gate context build` 在角色/技能/输出类型校验通过后写出的 `.sdlc/runs/run-*.yaml`，12 小时有效；严格模式下执行任务必须持有有效 Lease |
| Handoff | 阶段间交接记录，落盘 `.sdlc/handoffs/`，绑定 `from/to/inputs_sha256/policy_sha256` 等字段；上游变化即 `stale` |
| 独立 Critic | 与作者不同会话、不同运行、只读隔离的评审者；可由 已认证 Runner 自动派发，或由人类在新会话派发 |
| 文档状态 | `draft → in_review → reviewed → effective → deprecated`；`TC` 评审通过后锁定 `reviewed` 且永不 `effective` |
| docpack | 由 TASK 依据上游文档生成的确定性上下文切片；禁止手改生成区，上游变更须 `docpack refresh` |
| doc-lint | 旧命令名/兼容薄包装（`doc-lint` 的 `.ps1` 脚本仍保留）；唯一 lint 入口为 `sdlc-gate.cjs lint`，本文出现的 `doc-lint` 均指 `sdlc-gate lint` |
| 可读性标准 | `contracts/readability/standard.json` 的 RD-01～RD-12 与 12 维语义评分（最低 11/12，且无 0 分） |
| 返工率 | `R_rework = W / H`（返工工作量/总工作量）；仅当 `claimedRework100xSupported=true` 时才允许宣称达到 `R_post ≤ R_baseline/100` |

**执行方式分类**（全文统一）：

- **人类手动启动**：由对应人类角色在 Agent 工具中以该角色身份发起技能；启动前必须由 Agent/工具执行 `context build`，无权限直接拒绝且零写盘。
- **Agent 受约束执行**：Agent 在 Run Lease 与技能边界内起草、编码、自检并调用确定性门禁；不得代替人类审批/签批。技能内可默认内联加载方法（如 `clarify=true` 技能自动加载 grilling、`sdlc-implement` 自动执行 TDD），**无需人类先单独启动方法类技能，也不另签 Lease/不跨角色**。
- **确定性自动执行**：`sdlc-gate`、安装器、包装脚本与校验脚本在技能流程、Git 钩子或 CI 中自动运行，输出机器可核验结果；失败即阻断。
- **自动派发评审**：仅当 `.sdlc/runners.yaml` 启用且 Runner 通过五项隔离能力验证（`subagent_dispatch`、`fresh_context`、`read_only_sandbox`、`separate_workspace`、`verifiable_session_id`）时为自动；否则 `review-prepare` 返回 `prompt_only`，必须停下交人类在新会话派发。

---

## 1. 项目背景与目标

### 1.1 背景

技术部门使用 Agent 参与需求、设计、编码、测试和发布时，常见问题不是“Agent 不会写”，而是：

1. 角色边界靠口头约定：需求人员触发开发技能、作者自审自批、Agent 直接修改生效文档。
2. 流程衔接靠聊天记录：上游文档变更后，下游任务包、测试用例和代码没有失效与刷新机制。
3. 质量证据不可追溯：文档是否可读、测试是否绑定 AC、JUnit 是否来自真实 CI、评审是否独立，缺少统一口径。
4. Agent 输出不可约束：改动越出任务范围、在无授权下改受保护路径、用“看起来通过”替代真实命令结果。
5. 交付物难读：模板空节、套话、模糊词、结论埋没，人类评审成本高，返工率高且不可度量。

`sdlc-skills` 的定位是把上述约束固化为**与 Agent 工具无关的契约、技能、模板和确定性门禁**：技能指导 Agent 如何做，`sdlc-gate` 验证是否真的做到，人类只负责其角色应有的判断、独立评审与最终签批。

### 1.2 目标

1. **从 0 到 1 可执行**：任何支持命令行与文件读写的 Agent 工具，都能按 G0–G8 完成“需求 → 设计 → 任务包 → TDD 开发 → 测试 → 发布 → 运维 → 复盘”的完整闭环。
2. **角色隔离可验证**：每个 Agent run 只有一个角色；不同角色只能启动其被授权的技能；越权在 `context build` 阶段 fail-closed。
3. **流程与证据可追溯**：所有生效文档、任务包切片、代码变更、测试结果、评审和签批通过 ID、哈希、Handoff、审计日志与追溯矩阵互相绑定。
4. **评审门禁不可绕过**：作者自检不能替代独立评审；评审不通过必须整改重评；评审通过后只能由非作者人类签批。
5. **交付物高可读**：结构、信息完整度、可追溯性和语义质量达到可机器检查 + 可复核的标准，显著降低人类理解与核对成本。
6. **返工可度量、改进可验证**：以统一口径统计返工率，并设定 `R_post ≤ R_baseline/100` 的目标；在统计上未满足条件前不得对外宣称已达成。

### 1.3 非目标与原则

- 不绑定任何具体 Agent 产品、IDE 或模型；不替代企业项目管理/权限系统本身。
- 不代替技术负责人做 Go/No-Go、不替代安全负责人做生产变更审批、不代替人类签批。
- 流程改进以“契约 + 门禁 + 证据”落地，不靠新增口头制度；禁止用未验证结果写成已验证。

---

## 2. 范围

### 2.1 范围内

| 维度 | 内容 |
| --- | --- |
| 角色 | R1–R10（含一人兼多角色时的显式声明与回避规则），以及 Agent Actor |
| 阶段 | G0 初始化 → G1 需求 → G2 设计 → G3 测试设计/任务拆解 → G4 开工授权 → G5 TDD 实现与代码评审 → G6 集成测试与验收 → G7 发布与运维就绪 → G8 上线后验证与学习闭环 |
| 技能 | 16 个根技能：`sdlc-grilling`、`sdlc-test-driven-development`、`sdlc-install`、`sdlc-governance`、`sdlc-to-requirements`、`sdlc-to-tech-design`、`sdlc-to-api`、`sdlc-to-database`、`sdlc-to-uiux`、`sdlc-to-tasks`、`sdlc-implement`、`sdlc-to-testing`、`sdlc-test-execution`、`sdlc-to-release`、`sdlc-to-operations`、`sdlc-change-request` |
| 交付物 | PRD、MOD、FEAT、TD、ADR、API（含 OpenAPI 3.1）、DB、UIUX、TASK、DELIVERY、TP、TC、TR、BUG、ITER、RELEASE、RUNBOOK、INCIDENT、SECURITY、CR、REVIEW，以及代码、测试、JUnit 证据、指标与审计记录 |
| 工具 | `install.ps1`、`install-kit.ps1`、`install-role-bundle.ps1`、`sdlc-gate.cjs` 及其包装脚本、维护/验证脚本、`.github/workflows/ci.yml` |
| 治理 | 角色权限、受保护路径、评审隔离、可读性、返工指标、异常/审计、门禁检查点 |

### 2.2 范围外（明确边界）

- 具体 Agent 工具的内部 UI、插件市场与账号体系；本项目只提供命令行/文件/标准输入输出协议。
- 各业务领域的具体规则（金额、合规、隐私字段等由项目在 `.sdlc/constitution.yaml` 与 `contracts/` 中声明）。
- 具体 CI/CD 平台、制品库、Kubernetes/云主机部署平台、监控告警系统；模板只要求填写可执行的命令、回滚与负责人，实际平台需项目落地时接入 `[待确认 Q-03/Q-04]`。
- 旧项目兼容与迁移：用户已明确 sdlc-skills 尚未应用于真实项目，不把旧项目迁移列为当前使用前提；仓库中的 `migrate` 与 v2→v2.1 / v2.1→v3.0 迁移文档仅作为未来升级能力保留。
- 高保真原型制作工具本身：当前 16 技能中 `sdlc-to-uiux` 产出 UI/UX 规格与 10 状态说明，不包含高保真原型文件；若团队要求原型作为独立评审物，应另配工具并纳入下游任务输入 `[待确认 Q-05]`。

---

## 3. 整体设计

### 3.1 分层架构

```mermaid
flowchart TB
    H["技术部人类角色 R1–R10<br/>启动技能 / 回答访谈 / 独立评审 / 最终签批"] --> A["任意 Agent 工具或 Runner<br/>只能通过上下文授权进入"]
    A --> S["16 个 sdlc-* 技能<br/>边界、触发、步骤、门禁、示例"]
    S --> C["契约与模板层 contracts/ + kit assets<br/>角色/阶段/文档/评审/可读性/编码规则"]
    S --> T["项目交付物<br/>docs/requirements design tasks testing project operations 00-governance"]
    S --> G["确定性门禁 sdlc-gate.cjs<br/>context / docpack / exec / review / approve / stage-check / metrics / audit"]
    G --> E["证据与状态<br/>.sdlc/runs handoffs reviews evidence audit metrics"]
    T --> G
    C --> G
    E --> H
```

**核心设计原则**

1. **单一事实源**：角色权限、阶段、文档类型、评审、可读性、编码规范均来自 `contracts/`；模板与技能由 `tools/codegen` 生成，禁止手改生成产物造成漂移。
2. **最小权限、显式授权**：每个 Agent run 只绑定一个角色，启动时由 `context build` 按运行时字段 `skills.*.allowed_start_roles` / `output_types` 与 Run Lease 校验授权；`roles.allowed_skills` / `allowed_doc_types` 为 cross-check 声明性矩阵（由 codegen/一致性脚本交叉校验），不作为运行时唯一依据。
3. **作者 ≠ 独立评审 ≠ 签批人**：作者做 `review-self` 但自检不等于独立评审；Critic 必须新会话/只读隔离；最终 `approve` 必须是非作者、具备 `signer_for` 的人类，Agent 环境拒绝签批。
4. **上游变更即失效**：Handoff、评审结果、任务包切片均绑定哈希；上游或目标内容变化导致 `stale`，必须刷新/重评。
5. **失败关闭**：权限、上下文、证据、评审或门禁任一不满足即阻断；不允许“先通过后补证据”。
6. **输出面向人类评审**：所有文档必须让人快速回答“目标、范围、约束、验收、风险、未决项”六问，并有可核对的证据。

### 3.2 关键对象与状态机

| 对象 | 状态/约束 | 说明 |
| --- | --- | --- |
| 文档 | `draft → in_review → reviewed → effective → deprecated` | 生效文档变更必须走 `sdlc-change-request`；`TC` 评审后锁定为 `reviewed` 且 never effective |
| Run Lease | `active|completed|revoked`（过期由 `expires_at` 时间判定，不设独立 expired 状态） | 严格模式下 `exec implement` 必须持有有效 Lease；角色、技能、任务、输出文档不可越界 |
| Handoff | `created → verified → stale` | 绑定 `from/to/task/inputs_sha256/policy_sha256`；输入或策略哈希变化即失效 |
| CR | `待评审 / 处理中 / 已接受待迁移 / 已完成 / 已拒绝`，确认态 `待确认 / 已确认` | 未结清 CR 阻断实现 `EXEC-CR-GATE`；完成/拒绝需人工确认 |
| 评审 | 作者自检 → 独立评审 → 人类终审 | 最多 3 轮；超限 `REVIEW-ROUND-LIMIT` 升级；内容变化导致 `REVIEW-RESULT-STALE` |
| 测试证据 | JUnit XML + commit + CI 来源 + AC 映射 | 缺 provenance/CI 证据不得宣称通过；`trace --junit` 核验 |

### 3.3 目录与产物落位

| 目录 | 内容 | 主要作者 |
| --- | --- | --- |
| `docs/requirements/` | PRD、MOD、FEAT | R1 |
| `docs/design/` | TD、ADR、API（含 `.openapi.yaml`）、DB、UIUX | R2/R3/R4/R5 |
| `docs/tasks/` | TASK 任务包、DELIVERY 交付说明 | R6 |
| `docs/testing/` | TP、TC、TR、BUG 登记 | R7 |
| `docs/project/` | ITER 迭代计划、RELEASE 发布计划 | R10 / R8 |
| `docs/operations/` | RUNBOOK、INCIDENT、SECURITY | R9 |
| `docs/00-governance/changes/` | CR 变更请求 | R1–R10 |
| `docs/00-governance/reviews/` | REVIEW 评审报告（工具生成） | `sdlc-gate` |
| `docs/00-governance/` | 治理基座、追溯矩阵、模板/标准/脚本（由 kit 安装） | R10 / kit |
| `.sdlc/` | `actors/config/constitution/runners.yaml`、`runs/`、`handoffs/`、`reviews/`、`evidence/`、`metrics`、`audit/`、`exceptions/` | 工具与人类共同维护，人工只改配置类 |

### 3.4 G0–G8 阶段门总览

阶段门总览与 handoff 语义统一在 §7.2 维护，本节不再重复列表，避免两处漂移。

### 3.5 优先级定义

- **P0（主链阻断级）**：直接决定 G0–G8 主流程能否进入下一阶段，缺失或失败必须停下修复；对应技能/脚本优先补齐与演练。
- **P1（阶段必做/条件必做级）**：在对应阶段按条件触发，但一旦触发即按门禁要求完成；未触发需在文档中标注不适用理由。
- **P2（治理/维护增强级）**：仓库维护、回归验证、辅助度量与迁移预演；不阻塞单条业务任务，但发布技能包前必须全绿。

---

## 4. 角色与 skill 权限边界

结论：本节只说明设计理由；角色—技能—文档矩阵以 `contracts/roles/permissions.json` 为唯一事实源，10 份角色手册的「可启动 skill」节由门禁派生校验。

### 4.1 设计理由

- **一 run 一角色**：一次 Agent run 只绑定一个角色与一份 Run Lease，切换角色必须重新 `context build`。
  - 理由：把「谁在什么权限下写了什么」固化进审计链，避免同一会话跨角色写文档导致作者身份不可追溯。
- **授权在写盘前拒绝**：越权启动技能或输出类型立即返回 `ROLE-UNAUTHORIZED-SKILL` / `ROLE-UNAUTHORIZED-DOC` 且零写盘。
  - 理由：越权不能留下半成品文件，否则评审与追溯会读到不该存在的产物。
- **作者、独立评审、签批三者分离**：作者自检不算独立评审；签批必须由非作者且具 `signer_for` 的人类完成。
  - 理由：小团队最容易被「自己写自己批」侵蚀，独立评审是唯一能发现系统性偏差的环节。
- **Agent 不是签批人**：Agent 在 `SDLC_AGENT_RUN` 下不能 `approve`、不能改 `effective`、不能改受保护路径。
  - 理由：签批是责任行为，必须落在可追责的自然人身上。
- **一人可兼多角色但不豁免分离**：兼角色人员不得自审自签自己的产出。
  - 理由：7 人左右团队必须允许兼任，但兼任不能削弱「作者≠签批」这条红线。
- **角色包最小化**：按角色安装最小技能包，且任何角色包都不含 `sdlc-install` 与 `sdlc-governance`。
  - 理由：把可执行面缩到最小，降低误启动治理类技能的概率。

### 4.2 阶段内人类与 Agent 职责边界

| 职责 | 人类角色 | Agent/脚本 |
| --- | --- | --- |
| 决定业务目标、优先级、验收取舍 | R1/R2/R8 等业务负责人 | 只能基于已确认输入起草，不得编造 |
| 启动技能与授权写盘 | 对应角色人类发起 | `context build` 发 Lease；越权拒绝 |
| 起草文档/代码/测试 | 负责判断与确认 | 受技能约束生成、自检、调用门禁 |
| 独立评审 | 可派发或复核 Critic | 作者自检；Critic 在新会话与只读环境独立评审 |
| 最终签批/Go-NoGo | 非作者且具 `signer_for` 的人类 | 禁止，`approve` 环境校验会拒绝 |
| 运行确定性校验 | 可手动执行 | 技能步骤与 CI 自动执行，失败阻断 |
| 生产操作/事故决策 | R9/R8 及授权人 | 只起草 runbook 与正文，不执行真实高风险操作 |

评审、签发与 strict/legacy 差异见 [adoption-boundaries.md](../user-guide/adoption-boundaries.md) §6；逐角色操作步骤见 `docs/user-guide/role-playbooks/`。

---

## 5. 各 skill 详细设计

### 5.1 总览矩阵

| Skill | 主责人类角色 | 适用阶段 | 优先级 | 执行方式 | 主产出/文档类型 | 独立评审 |
| --- | --- | --- | --- | --- | --- | --- |
| `sdlc-grilling` | 任意 R1–R10 | 全阶段（仅独立访谈时手动；`clarify=true` 技能内联自动加载） | P1 | 仅独立访谈时手动启动；其余由目标技能内联执行 | 访谈结论与未决问题（无受管文档） | none |
| `sdlc-test-driven-development` | R6 | G4/G5（修复缺陷） | P0 | 在 `sdlc-implement` 内默认内联执行；仅纯 TDD/复现测试单独启动 | 测试与实现代码、失败→通过证据（无自有文档） | code |
| `sdlc-install` | R10 | G0 / 升级 | P0 | 人类手动启动 + `install-kit.ps1` 自动执行 | kit 基座与 `.sdlc/` 配置（无业务文档） | none |
| `sdlc-governance` | R10 | G8 及全流程治理 | P0 | 人类手动启动 + 门禁/审计脚本 | 追溯矩阵、指标/审计/REVIEW 证据 | governance |
| `sdlc-to-requirements` | R1 | G1 | P0 | 人类手动启动 + Agent 起草 + 门禁 | PRD/MOD/FEAT | independent |
| `sdlc-to-tech-design` | R2 | G2 | P0 | 人类手动启动 + Agent 起草 + 门禁 | TD/ADR | independent |
| `sdlc-to-api` | R3 | G2（条件） | P1 | 人类手动启动 + Agent 起草 + 门禁 | API + OpenAPI 3.1 | independent |
| `sdlc-to-database` | R4 | G2（条件） | P1 | 人类手动启动 + Agent 起草 + 门禁 | DB | independent |
| `sdlc-to-uiux` | R5 | G2（条件） | P1 | 人类手动启动 + Agent 起草 + 门禁 | UIUX | independent |
| `sdlc-to-tasks` | R6 | G3 | P0 | 人类手动启动 + Agent 起草 + docpack | TASK（含上下文切片） | independent |
| `sdlc-implement` | R6 | G4/G5 | P0 | 人类手动启动 + Agent 编码 + 自动门禁 | 代码/测试/DELIVERY | code |
| `sdlc-to-testing` | R7 | G3 | P1 | 人类手动启动 + Agent 起草 + 门禁 | TP/TC | independent |
| `sdlc-test-execution` | R7 | G6 | P0 | 人类手动启动 + Agent 执行/记录 + 门禁 | TR/BUG/JUnit 证据 | independent |
| `sdlc-to-release` | R8（release）/ R10（iter） | G7 | P0 | 人类手动启动 + Agent 起草 + 门禁 | RELEASE/ITER | independent |
| `sdlc-to-operations` | R9 | G7/G8 及运维期 | P1 | 人类手动启动 + Agent 起草 + 门禁 | RUNBOOK/INCIDENT/SECURITY | independent |
| `sdlc-change-request` | 任意 R1–R10 | 全阶段（生效后变更） | P1 | 人类手动启动 + Agent 起草 + 门禁 | CR | independent |

### 5.2 逐技能规格（3 行摘要）

结论：每个技能只保留目标、产出与签发、关键约束三行；完整规格见对应 `SKILL.md`（由 `tools/codegen/lib/skills-md.mjs` 生成）与 `contracts/`。

| 技能 | 目标 | 产出与签发 | 关键约束 |
| --- | --- | --- | --- |
| `sdlc-grilling` | 写文档前逐轮追问，暴露目标、角色、权限、状态、边界与验收的模糊点 | 无受管文档；访谈结论与未决问题 | `clarify=true` 的 7 个技能默认内联；仅纯访谈或显式要求时单独启动 |
| `sdlc-test-driven-development` | 先写失败测试 → 最小实现转绿 → 重构 | 测试与实现代码、失败到通过的证据 | `sdlc-implement` 内默认内联；仅纯 TDD 或复现测试单独启动 |
| `sdlc-install` | 安装或升级 kit，初始化 `.sdlc/` 治理基座 | kit 基座与 `.sdlc/*.yaml` 种子 | 破坏性升级需 `-ApplyMigration`；`living` 永不覆盖；公钥与角色须人类确认 |
| `sdlc-governance` | 维护评审纪律、17 项追溯矩阵、审计与度量 | 追溯矩阵、审计与指标证据、门禁改进项 | 无 measured 基线不得宣称 1/100；审计锚点策略变更须书面理由 |
| `sdlc-to-requirements` | 产出可评审、可测试、可分层追溯的需求 | PRD、MOD、FEAT（R1 起草，非作者签发） | 必须有决策摘要、可测 AC 与开放问题表；G1 门冻结需求与范围 |
| `sdlc-to-tech-design` | 产出技术方案与架构决策 | TD、ADR（R2 起草，非作者签发） | 须对齐已生效 PRD/MOD/FEAT；跨域文档由对应角色起草 |
| `sdlc-to-api` | 产出与 OpenAPI 3.1 一致的接口契约 | API 与 OpenAPI（R3 起草，R3 或 R2 签发） | 统一响应信封、6 位错误码、幂等与 `/v1/` 路径；`API-*` 门禁 |
| `sdlc-to-database` | 产出表、字段、索引、事务与回滚设计 | DB（R4 起草，R4 或 R2 签发） | 金额默认 `BIGINT`（分），`DECIMAL` 须 ADR；逻辑删除与唯一索引按契约 |
| `sdlc-to-uiux` | 产出可交付前端与测试的界面规格 | UIUX（R5 起草，R5 或 R1 签发） | 必须覆盖 10 个界面状态与文案映射；不适用须写原因 |
| `sdlc-to-tasks` | 拆出可独立交付、垂直闭环的任务包 | TASK 与 docpack（R6 起草，R6 或 R2 签发） | 双声明 `write_scope` 与 `blocked_by`；新建 TASK 不传 `--task` |
| `sdlc-implement` | 在 TASK 与权限边界内编码、自检并交付 | 代码、测试、JUnit、DELIVERY（终审卡，非 `approve`） | 只改 `write_scope`；JUnit 归档 `.sdlc/evidence/*.xml` |
| `sdlc-to-testing` | 产出覆盖正常、边界、无权限与并发安全的测试设计 | TP、TC（TP 签发；TC 走终审卡） | TC 永不 `effective`；标签须可追踪到 AC |
| `sdlc-test-execution` | 执行真实测试并产出报告与缺陷闭环 | TR、BUG、JUnit 证据（TR 签发；BUG 走终审卡） | BUG 关闭须逃逸归因与 `gate_improvement_ref`，48 小时内回流 |
| `sdlc-to-release` | 产出发布计划与迭代计划 | RELEASE（R8 签发）、ITER（仅 R10 签发） | rollout、rollback、monitoring 三节必备 |
| `sdlc-to-operations` | 产出运维手册、事故复盘与安全文档 | RUNBOOK、INCIDENT、SECURITY | 恢复步骤须可回滚；缺 rollback 或 escalation 章节被 lint 阻断 |
| `sdlc-change-request` | 登记已生效或评审中基线的变更并闭环 | CR（终审卡后进入 `cr_closure`） | 未结清 CR 阻断 `exec cr`；不得直接改基线 |

触发条件、依赖、输入输出与验收标准的字段表见各技能 `SKILL.md`；可复用示例 prompt 见 §8。

## 6. 脚本与工具详细设计

### 6.1 项目内运行时脚本（kit 与根安装脚本）

结论：项目内只有一个业务规则执行引擎 `sdlc-gate.cjs`，其余 `.ps1` 都是兼容薄包装。

| 入口 | 职责 | 关键参数与边界 |
| --- | --- | --- |
| `install.ps1`（仓库根） | 安装 16 个技能到目标 skills 目录 | `-Target` 指定目录、`-Check` 只读差异、`-Force` 先备份 |
| `sdlc-install/scripts/install-kit.ps1` | 初始化、检查或升级项目 kit 与 `.sdlc/` 基座 | `-Action init\|upgrade\|check`；破坏性升级需 `-ApplyMigration` |
| `docs/00-governance/scripts/sdlc-gate.cjs` | 确定性门禁主程序（自包含单文件） | 唯一业务规则执行引擎；退出码 0/1/2/3 |
| `docs/00-governance/scripts/sdlc-context.cjs` | `sdlc-gate context` 的兼容薄包装 | 与主 CLI 行为一致，退出码透传 |
| 7 个 `.ps1` 薄包装 | `doc-lint`、`docpack`、`check-req-layering`、`check-traceability`、`doc-inventory`、`build-dependency-index`、`sync-standards` | 不实现独立逻辑，与对应 `sdlc-gate` 子命令一致 |
| `scripts/install-role-bundle.ps1` | 按 `permissions.json` 生成角色最小技能包 | 仅复制该角色允许的技能；`-DryRun` 不写盘 |

参数全集、输入输出与退出码见 [cli-reference.md](../user-guide/cli-reference.md)。

### 6.2 `sdlc-gate.cjs` 执行边界

结论：子命令签名、参数与退出码见 [cli-reference.md](../user-guide/cli-reference.md)；本节只记录不可协商的执行边界。

- **一 run 一 Lease**：`context build` 校验角色、技能与输出类型后签发 Run Lease（12 小时有效）；越权零写盘。
  - 换角色必须结束当前 run 并重新 `context build`，不得复用旧 Lease。
- **fail-closed 优先**：无法读取 git status、非 git 项目、无法解析 commit、无法验证签名时一律拒绝，不做「尽力而为」放行。
- **路径按原始字节判定**：保留 Git `-z` 原始路径与 CLI `--files`、`--path`、`--paths` 首尾空白，匹配大小写不敏感。
  - 不能用空白、控制字符或大小写变体绕过写域与受保护路径检查。
- **`--base` 必须是合法 commit**：拒绝以 `-` 开头的选项注入与非法值；`check-diff --base` 即使配 `--files` 也先校验 base。
- **引用必须指向真实受治理文档**：docpack 的路径型、code 型引用与定位、link 须全部指向同一 `ctx.docs`。
  - 伪造编号、非受治理文件、未 `reviewed` 的 TC 一律拒绝；切片只来自真实受治理文档。
- **JUnit 证据只从 `.sdlc/evidence/*.xml` 发现**：`stage-check G5/G6` 只扫描该目录。
  - 先做原始 XML 词法与良构扫描（不先全局删标签再拼接），再要求良构 XML 加实际 testcase。
  - provenance 只是 XML 自报字段，不是密码学证明。
- **评审链与哈希绑定**：`review-prepare` 固化目标哈希快照，`review-submit` 校验隔离声明、哈希与轮次。
  - 目标内容变化即 `REVIEW-RESULT-STALE`；同会话自审即 `REVIEWER-ISOLATION-UNVERIFIED`。
- **签批与终审卡只在人类环境执行**：Agent 环境（含 `config.yaml#agent_env_vars` 追加变量）下 `approve`、`exception create`、`exception-payload`、`review-card-payload`、`review-card-sign` 全部拒绝且零写盘。
- **重试有上限**：同 TASK 或同 rule 连续失败 3 次触发 `EXEC-RETRY-LIMIT`，须 `retry resolve` 后才能继续。
- **例外不绕过红线**：例外须 R10 人类签名、期限 ≤7 天、绑定补偿任务内容哈希；不得用于绕过 P0 红线或作者与签批隔离。
- **确定性**：同一输入结果可复算；退出码语义固定（0 通过、1 断言失败、2 参数或环境错、3 需人类处理）。

### 6.3 仓库维护与验证脚本（发布套件前必跑）

结论：维护者必跑脚本与顺序以 [CONTRIBUTING.md](../../CONTRIBUTING.md) §3 与 §7 为准；本节只列职责分组与验收标准。

| 分组 | 脚本 | 验收标准 |
| --- | --- | --- |
| 构建 | `tools/gate/scripts/build.mjs` | `verify-dist-src.mjs` 证明 dist 与 src 一致 |
| 生成 | `tools/codegen/generate.mjs` | 重新生成后 `git diff` 为空；禁止手改生成物 |
| 一致性 | `tools/codegen/check-consistency.mjs` | 0 漂移、0 冲突 |
| kit | `scripts/verify-kit.ps1` | 通过，否则禁止提交 kit 变更 |
| 供应链 | `scripts/verify-supply-chain.mjs` | 0 错误、版本不漂移 |
| 测试 | `scripts/test-pack.ps1` | 全部通过，无跳过造假 |
| 评测 | `evals/run-golden-eval.mjs`、`evals/run-v21-eval.mjs` | 基线全部通过（当前 14/14 与 17/17） |
| 全流程模拟 | `scripts/run-full-flow-sim.mjs` | 全断言通过，报告写入 `evals/reports/full-flow-audit.json` |
| 行为回归 | `scripts/run-simulated-evals.mjs`、`scripts/run-pilot-converge-closure.mjs`、`scripts/run-runner-equivalence.mjs`、`scripts/collect-readability-pilot.mjs` | 通过且无新回归；自动与 `prompt_only` 路径一致 |
| 迁移预演 | `scripts/rehearse-v3-migration.mjs` | 幂等、可回退、不破坏基座 |
| 演示 | `examples/0to1-demo/run-demo.mjs` | 演示可复现，通过所有断言 |

CI（`.github/workflows/ci.yml`）在 `push`、`pull_request` 与 `workflow_dispatch` 时自动执行类型检查、构建、kit 与契约与供应链校验，以及 L1–L4 测试（含变异测试 ≥98% 总体、100% P0）。

---

## 7. 软件研发全流程使用说明（G0–G8）

结论：本节只保留流程编排与 handoff 语义；具体操作步骤见 10 份角色手册与 [cli-reference.md](../user-guide/cli-reference.md)。

### 7.1 全流程执行总则

1. **每个交付物一次人类启动**：对应角色发起技能，Agent 第一条命令是 `context build` 取 Run Lease。
   - 无权限、无上下文或无明确任务对象时停止并说明原因，不得「先做后补」。
2. **方法类能力默认内联**：`clarify=true` 的 7 个技能在新建或实质修订前自动内联 grilling；`sdlc-implement` 在同一 Lease 内自动内联 TDD。
   - 人类不需要先单独启动 `sdlc-grilling` 或 `sdlc-test-driven-development`。
3. **执行顺序**：G0 → G1 → G2 → G3 → G4 → G5（每个 TASK）→ G6 → G7 → G8；同阶段先 P0 主链项，后 P1 条件项。
   - 条件项不适用须在评审或阶段记录中写明理由。
4. **文档交付顺序**：上游生效或锁定后再写下游；下游头部 `upstream` 必须引用真实生效文档的 ID 或路径。
   - 上游任何变化必须通过 CR、重流或刷新使下游重新校验。
5. **评审闭环**：签发类走 `review-self` → 独立 Critic → `review-submit` → `review-card` → 非作者人类 `approve`。
   - 非签发类（DELIVERY、TC、BUG、CR）不走 `approve`，由非作者人类签终审卡；细则见 [adoption-boundaries.md](../user-guide/adoption-boundaries.md) §6。
   - 评审失败按 findings 整改并重评，最多 3 轮，超限升级 R10 或技术负责人裁决。
6. **自动与手动边界**：人类只做启动、阻塞性业务决策、独立 Critic 派发、关键评审与签批、治理配置确认；其余由 Agent 在权限内自动完成。
   - 公钥、角色与 Runner 能力等配置必须由人确认，不得让 Agent 自填后声称「已验证」。

### 7.2 G0–G8 流程编排与 handoff

| 阶段 | 主持 / 参加 | 输入 | 关键产出 | handoff 语义 | 出口门禁 |
| --- | --- | --- | --- | --- | --- |
| G0 初始化与治理基座 | R10 | kit 源、项目根 | kit 基座、`.sdlc/*.yaml`、角色与 Constitution 种子 | `handoff create` 记录基座哈希，下游以 `.sdlc/` 配置为前提 | `stage-check G0` 与 G0-Review |
| G1 需求发现与规格生效 | R1 / R10 | 业务目标与访谈结论 | PRD、MOD、FEAT | 需求生效后冻结范围；下游设计必须引用生效需求 ID | 需求门（非作者 R1 或 R10 签批） |
| G2 架构与契约设计 | R2 / R3、R4、R5 | 生效 PRD、MOD、FEAT | TD、ADR、API、DB、UIUX | 契约生效后 TASK 切片才能引用；跨域文档由对应角色起草 | 架构与契约门（非作者签批） |
| G3 测试设计与任务拆解 | R6、R7 / R2 | 生效需求与设计 | TASK、docpack、TP、TC | docpack 切片绑定上游哈希，上游变化即 `docpack refresh` | 任务就绪与测试设计门 |
| G4 任务开工授权 | R6 / R2 | 生效 TASK、分支、Lease | exec preflight 记录、Run Lease | 授权范围等于 `write_scope` 加分支名加命令白名单 | `exec preflight` 自动门禁 |
| G5 单任务实现与代码评审 | R6 / R2、R7 | TASK、授权范围 | 代码、测试、JUnit、DELIVERY | DELIVERY 终审卡绑定目标哈希，随 MR 与 CI 合入 | `stage-check G5`（评审链、人类签名卡、已完成 R6 租约、JUnit） |
| G6 集成测试与验收 | R7 / R8、R10 | 锁定 TC、构建产物 | TR、BUG、JUnit、归因与回流 | TR 签发后发布阶段才可启动；BUG 回流到门禁改进 | 测试准出门（非作者 R7 或 R10 签批） |
| G7 发布与运维就绪 | R8 / R9、R10 | TR、CR 闭环、追溯矩阵 | RELEASE、ITER、RUNBOOK | 发布记录含提交哈希、制品 digest、回滚演练与监控链接 | 发布 Go/No-Go（R8、R9、R10 会签） |
| G8 上线后验证与学习闭环 | R10 / R8、R9 | 发布记录、审计与指标 | 上线验证、metrics、门禁改进项、复盘 | 改进项必须有 owner 与期限；指标口径不变 | G8-Review 上线复盘门 |

### 7.3 跨阶段：变更与返工

1. **基线生效后变更**：先写 CR → 独立评审与人类确认 → CR 未结清期间 `exec cr` 阻断下游实现。
   - 结清后更新受影响文档 → `docpack refresh` → 重跑 `lint` 与 `trace` → 更新 handoff → 解除阻断。
2. **上游变更导致下游失效**：`handoff verify`、`docpack verify` 与 `review-submit` 检测哈希变化并报 stale；不得静默继续。
3. **评审整改返工**：findings 转为可核对清单，修改后重跑门禁并重新独立评审；禁止只改评审报告不改交付物。
4. **例外处理**：只允许契约支持的 `exception` 流程（R10 人类签名、期限 ≤7 天、自动生成补偿评审 TASK）。
   - 目标内容变化、字段被篡改或补偿任务内容变化即失效；不得用例外绕过 P0 红线或作者与签批隔离。

### 7.4 人类手动流程简化清单（Agent 代执行评估）

结论：能由 Agent 在既有角色与门禁边界内完成的步骤全部下沉；人类只保留授权、判断与签批节点。

| 编号 | 原有人类手动环节 | 简化后 Agent 代执行 | 人类仍需做什么 | 落地状态 |
| --- | --- | --- | --- | --- |
| S-01 | 先单独启动 `sdlc-grilling` 再启动文档技能 | 7 个 `clarify=true` 技能默认内联 grilling | 回答阻塞性业务取舍与验收口径 | 已落地 |
| S-02 | 先单独启动 TDD 再启动 `sdlc-implement` | `sdlc-implement` 内默认内联 TDD | 确认测试环境、批准 MR | 已落地 |
| S-03 | G0 手工逐条运行安装与检查命令 | `sdlc-install` 内自动执行安装、预检、差异报告与 `stage-check G0` | 填写真实 actor、公钥、角色与三份 yaml | 已落地 |
| S-04 | 交付后人工逐条敲门禁与评审命令 | 技能内自动按顺序跑门禁、处理 findings、3 轮内重评并生成 `review-card` | 看结果与证据，做独立评审派发与签批 | 已落地 |
| S-05 | 签批后手工跑 `stage-check` 与 `handoff create` | 人类签批后 Agent 自动执行并报告阻断原因 | 阶段门决策与签批 | 已落地 |
| S-06 | 人工通知下一角色启动 | Agent 生成下一角色启动清单（角色、技能、输入、`context build` 命令） | 决定是否启动条件角色并在其会话发起 | 流程约定（无自动调度命令） |
| S-07 | 人工从零编写 CR 与影响范围 | Agent 检测 stale 后整理受影响对象与 CR 草稿 | 确认 CR 内容与结论并推进审批 | 建议增强（未新增代码） |
| S-08 | 人工收集 metrics 与审计记录 | `sdlc-governance` 内自动跑审计、指标、基线与回流 | 确认基线、样本口径、复盘结论与改进项 | 已落地 |
| S-09 | 人类回答所有访谈问题 | Agent 先自查上下文，只把阻塞性业务决策批量列出 | 业务范围、优先级、验收与合规取舍 | 已落地 |
| S-10 | 人类承担全部文档、测试与报告编写 | Agent 在技能内起草全部受管文档、代码、测试与汇总 | 独立评审、终审、Go/No-Go、高风险操作审批 | 已落地 |
| S-11 | 手工复制 prompt 并提交评审 JSON | Runner 五项能力已验证时自动派发与回传 | 未验证时仍须新建独立会话派发；签批与签终审卡 | 已落地（能力分级） |
| S-12 | 修改角色与公钥、Constitution、签批、CR 确认、生产变更审批 | **不委派**：Agent 只能起草、预填、检查与报告差异 | 必须由对应人类执行并留痕 | 必须保留人类手动 |

简化后的边界速记：

- **人类只做 5 类动作**：启动目标技能；回答阻塞性业务决策；Runner 不支持时新建独立 Critic 会话；关键评审、签批、MR 批准与 Go/No-Go；治理身份、公钥、Constitution、例外与生产变更审批。
- **Agent 自动完成**：内联 grilling 与 TDD、起草、全部确定性门禁、评审闭环、docpack 刷新、收敛检查、阶段门与交接、证据与指标汇总、下一角色启动清单。
- **不变红线**：一 run 一角色、作者≠独立评审≠签批人、Agent 不签批不改 `effective`、P0 不可绕过、未达标不得宣称 1/100。

---

## 8. 标准示例 Prompt（16 个 skill 直接复用）

> 使用规则：将尖括号 `<>` 中内容替换为真实值；`<ACTOR-ID>` 必须是 `.sdlc/actors.yaml` 中已登记且具该角色的 Actor；如果 `context build` 返回越权/缺少上下文/租约错误，立即停止并报告，不得换角色或绕过。所有 prompt 都要求 Agent 在完成后执行自检与独立评审派发；不要求 Agent 自审通过或自签。**默认不需要人类先单独启动 `sdlc-grilling` 或 `sdlc-test-driven-development`**：7 个 `clarify=true` 技能在自身会话内自动内联 grilling，`sdlc-implement` 自动内联 TDD；只有用户明确要求纯访谈/纯 TDD 复现时才单独使用下面 8.1/8.2 的独立 prompt。

### 8.1 `sdlc-grilling`（仅独立访谈使用；以 R1 为例，R2–R10 可按其角色替换；7 个 `clarify=true` 技能已默认内联，无需先跑本技能）

```text
【角色】R1 需求负责人（或实际发起角色 R#）
【技能】sdlc-grilling
【启动】先执行：
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-grilling --role <R#> --actor <ACTOR-ID>
若返回越权、缺少上下文或配置错误，停止并原样报告，不得继续。

【任务】对以下需求/方案做对抗式访谈，暴露模糊点、冲突与未决项：<需求主题与材料路径/摘要>
【必要上下文】
- 业务目标与范围：<...>
- 已知角色/权限/状态分支：<...>
- 现有上游文档（如有）：<PRD/MOD/FEAT/TD 路径与状态>
- 相关约束：<合规/安全/期限/非目标>
【约束】
- 只提问、挑战、汇总，不写任何正式受管文档，不代替业务方做决定；
- 每轮只问最影响下一步决策的问题，并给出推荐答案及理由；
- 区分“已确认事实 / 待确认项 / 假设 / 风险”，不得把推演写成事实；
- 遇到无法从材料推断的冲突立即停止并列出选项。
【预期产出】
1) 访谈结论摘要；2) 已确认事实清单；3) 未决问题与推荐选项（含推荐理由）；4) 假设与风险；5) 需带入 sdlc-to-requirements / sdlc-to-tech-design 的澄清输入。
完成后等待我逐项确认，不得自行把未确认内容落盘为生效规格。
```

### 8.2 `sdlc-test-driven-development`（仅独立 TDD/复现测试使用；常规编码在 `sdlc-implement` 内自动内联）

```text
【角色】R6 开发实现负责人
【技能】sdlc-test-driven-development
【启动】先执行并遵守返回的 Run Lease：
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-test-driven-development --role R6 --actor <ACTOR-ID> --task <TASK-模块-域-序号>
【任务】对 TASK <TASK-编号> 的切片执行 TDD 实现与测试，范围仅限该任务 write_scope：<任务路径>
【必要上下文】
- TASK 切片与 AC：<读取 task 文档及 docpack 生成区>
- 允许写范围：<write_scope 路径>
- 测试框架/命令与 JUnit 输出位置：<...>
- 当前分支：<feat/... 或 fix/...>
【约束】
- 先写失败测试并运行确认失败，再做最小实现转绿，最后重构；不得先写实现再补测试；
- 只改 write_scope 内代码与测试，不碰需求/设计文档、不碰受保护路径；
- 不删除失败测试、不放宽断言、不伪造 JUnit；所有测试必须通过真实命令执行；
- 任何范围外改动、命令白名单外操作或 CR 阻断都停止并报告。
【预期产出】
1) TDD 红→绿→重构记录；2) 代码与测试变更（限定范围内）；3) 真实测试命令输出与 JUnit XML 证据路径；4) 每个测试与 AC 的对应关系；5) 未解决问题/风险（如有）。
完成后运行相关门禁并交给 sdlc-implement 生成 DELIVERY，不得自行声称独立评审通过。
```

### 8.3 `sdlc-install`

```text
【角色】R10 治理与流程负责人
【技能】sdlc-install
【启动】先执行：
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-install --role R10 --actor <ACTOR-ID>
【任务】在项目 <项目根路径> 执行 sdlc-skills 初始化/检查：<init 或 check 或 upgrade>，当前套件版本目标为 3.0.0
【必要上下文】
- 套件源/安装源：<仓库或已安装路径>
- 项目现状：<新项目/已有 docs/00-governance 状态>
- 冲突处理要求：<init 冲突是否允许备份；upgrade 是否允许破坏性迁移；默认不允许>
【约束】
- 不写业务文档；不代替人类填写 actors 真实姓名/公钥或声明 Runner 已验证；
- 保留 managed/replace/living/seed 策略边界：living 永不覆盖、seed 本地修改保留、冲突先备份到 .sdlc-backup/<时间戳>/；
- 不自动执行 -ApplyMigration；遇退出码 3（待确认）或冲突必须停下说明并等待我决定。
【预期产出】
1) 执行的命令与退出码；2) 安装/检查结果与版本一致性；3) 备份路径（如有）；4) 待人工填写/确认的配置项清单；5) stage-check G0 结果与下一步建议。
```

### 8.4 `sdlc-governance`

```text
【角色】R10 治理与流程负责人
【技能】sdlc-governance
【启动】先执行：
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-governance --role R10 --actor <ACTOR-ID>
【任务】对项目 <项目/迭代范围> 执行治理审查与 G8 准备：追溯矩阵、角色/评审纪律、审计与 metrics/返工复核
【必要上下文】
- 审计/文档范围：<全部或指定模块/迭代>
- 度量原始数据来源：<工时/返工/评审/CI 数据路径>
- 基线/样本信息（如有）：<rework baseline 记录>
【约束】
- 只做治理汇总与核对，不改写业务文档、不代替其他角色签批、不美化原始数据；
- 必须运行并引用真实门禁输出，不得口头替代命令结果；
- 返工达标声明必须依据真实基线、样本量与 Wilson 95% 上限；不满足时明确输出 claimedRework100xSupported=false。
【预期产出】
1) 追溯矩阵 17 项状态与缺口；2) 文档/评审/签批合规审计结果；3) metrics/EDD/返工指标及口径说明；4) 未闭环 CR/BUG/例外清单；5) G8 结论、改进项与责任人建议。
完成后按评审流程进行独立评审；如需修正业务文档，另开对应角色技能/CR，不在本任务直接改。
```

### 8.5 `sdlc-to-requirements`

```text
【角色】R1 需求负责人
【技能】sdlc-to-requirements
【启动】先执行并遵守 Run Lease：
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-requirements --role R1 --actor <ACTOR-ID> --output <prd|mod|feat> <如涉及既有对象：--feature FEAT-...>
【任务】基于以下输入编写/修订 <PRD/MOD/FEAT>：<文档 ID、标题、范围>
【必要上下文】
- 业务目标、用户与范围：<...>
- grilling 结论/未决项：<路径或摘要>
- 上游生效文档（如 MOD/FEAT 需引用）：<路径与 ID>
- 模板与格式：docs/00-governance/templates/<requirement-outline-template.md|module-requirement-template.md|feature-card-template.md>
【约束】
- 只写需求层，不写 SQL、API 路径、类名/表名等实现细节；
- 每个 FR/AC 使用规范 ID、可测试且可度量；AC 必须可被测试用例验证；
- 禁止空节、套话、模糊词；严格使用模板 H2 结构；
- 不改已生效上游文档；需改先走 sdlc-change-request；
- 默认内联澄清：在本会话按 sdlc-grilling 与 references/grilling-questions.md 分轮澄清并给推荐结论，仅阻塞性业务决策停下请我确认；不要要求我先单独执行 sdlc-grilling，确认后再写文档；
- 未决业务决策不得编造，列明待确认项。
【预期产出】
1) 完整文档草稿（遵守模板与状态规则）；2) FR/AC 与上游/目标的追溯映射；3) 待确认项与假设；4) doc-lint/trace 真实结果；5) 自检与提交独立评审所需的材料。
完成后执行 review-self 与 review-prepare；独立评审通过后由非作者 R1/R10 人类审阅 review-card 并签批，你不得自行改为 effective。
```

### 8.6 `sdlc-to-tech-design`

```text
【角色】R2 技术方案/架构负责人
【技能】sdlc-to-tech-design
【启动】先执行并遵守 Run Lease：
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-tech-design --role R2 --actor <ACTOR-ID> --output <td|adr> <如涉及既有对象：--feature FEAT-...>
【任务】基于生效需求编写 <TD/ADR>：<文档 ID、模块/特性范围>
【必要上下文】
- 生效 FEAT/MOD/PRD：<路径与 ID>
- 架构现状/约束与技术栈：<...>
- Constitution/安全/合规红线：<.sdlc/constitution.yaml 与项目约束>
- 模板：docs/00-governance/templates/<technical-design-template.md|adr-template.md>
【约束】
- 只写架构/技术方案与决策，不替代 API/DB 详细契约文档；
- 明确模块边界、数据流、非功能、安全与失败模式；TD 第 7 章必须登记下游会引用的 IF-*；
- 对 P0 安全/资金/合规红线和 Constitution 逐项给出结论与证据，不得绕过；
- 默认内联澄清：在本会话按 sdlc-grilling 与 references/grilling-questions.md 分轮澄清并给推荐结论，仅阻塞性业务决策停下请我确认；不要要求我先单独执行 sdlc-grilling，确认后再写文档；
- 不编造需求约束，冲突/缺口列明并回到 R1/CR。
【预期产出】
1) TD/ADR 完整草稿；2) IF 登记清单；3) 风险、备选方案与决策依据；4) Constitution Check 结果；5) doc-lint/trace 真实结果与独立评审提交材料。
完成后执行 review-self 与 review-prepare；由非作者 R2/R10 人类评审签批，不得自行 effective。
```

### 8.7 `sdlc-to-api`

```text
【角色】R3 API 契约负责人
【技能】sdlc-to-api
【启动】先执行并遵守 Run Lease：
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-api --role R3 --actor <ACTOR-ID> --output api <如涉及既有对象：--feature FEAT-...>
【任务】基于生效 TD/IF 编写 API 契约与 OpenAPI 3.1：<API 文档 ID、接口范围>
【必要上下文】
- 生效 TD 与 IF 清单：<路径与 IF-* 列表>
- 生效 FEAT/权限/鉴权要求：<...>
- 模板与规范：api-doc-template.md、统一响应信封、6 位错误码、幂等、/v1/ 路径
【约束】
- 每个接口必须能映射到 TD 的 IF-*；Markdown 与 .openapi.yaml 必须一致；
- 遵守统一信封、错误码、版本路径、幂等与分页规范；
- 不写需求或数据库设计；不遗漏无权限/错误场景；不写真实密钥；
- 默认内联澄清：在本会话按 sdlc-grilling 与 references/grilling-questions.md 分轮澄清并给推荐结论，仅阻塞性业务决策停下请我确认；不要要求我先单独执行 sdlc-grilling，确认后再写文档；
- 无法确定契约时停止并列出需 R2/R4 确认的问题。
【预期产出】
1) API 文档草稿与配套 .openapi.yaml；2) 接口-IF-FEAT 追溯映射；3) 错误码/权限/幂等说明；4) doc-lint（含 OpenAPI 一致性）/trace 真实结果；5) 独立评审提交材料。
完成后执行 review-self 与 review-prepare；由非作者 R3/R2 人类签批，不得自行 effective。
```

### 8.8 `sdlc-to-database`

```text
【角色】R4 数据库设计负责人
【技能】sdlc-to-database
【启动】先执行并遵守 Run Lease：
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-database --role R4 --actor <ACTOR-ID> --output db <如涉及既有对象：--feature FEAT-...>
【任务】基于生效 TD/需求编写数据库设计：<DB 文档 ID、模块/表范围>
【必要上下文】
- 生效 TD 数据模型与 FEAT 数据要求：<路径>
- MySQL 版本/容量/归档/保留要求：<...>
- 模板：db-design-template.md；项目数据库规范
【约束】
- 遵守命名、类型、精度、索引规范；金额用 BIGINT 最小货币单位；
- 逻辑删除采用 is_deleted + delete_token，唯一索引必须包含 delete_token；
- 不使用 t_/tb_ 等违规前缀，不写明文密钥/敏感凭据；
- 默认内联澄清：在本会话按 sdlc-grilling 与 references/grilling-questions.md 分轮澄清并给推荐结论，仅阻塞性业务决策停下请我确认；不要要求我先单独执行 sdlc-grilling，确认后再写文档；
- 说明迁移、回滚/前向修复、并发与慢查询风险；不得越界改 API/需求。
【预期产出】
1) DB 设计文档草稿（表/字段/索引/约束/迁移/回滚）；2) 与 TD/FEAT 的追溯映射；3) 风险与待确认项；4) doc-lint/trace 真实结果；5) 独立评审提交材料。
完成后执行 review-self 与 review-prepare；由非作者 R4/R2 人类签批，不得自行 effective。
```

### 8.9 `sdlc-to-uiux`

```text
【角色】R5 UI/UX 负责人
【技能】sdlc-to-uiux
【启动】先执行并遵守 Run Lease：
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-uiux --role R5 --actor <ACTOR-ID> --output uiux <如涉及既有对象：--feature FEAT-...>
【任务】基于生效 FEAT/API 编写 UI/UX 规格：<UIUX 文档 ID、页面/流程范围>
【必要上下文】
- 生效 FEAT/FR/AC 与角色权限：<路径>
- API 错误码/响应语义（如有）：<路径>
- 模板：uiux-spec-template.md；脱敏/合规要求
【约束】
- 必须覆盖加载、空态、异常、无权限、长文本等全部 10 个状态，逐项写实质内容，禁用破折号敷衍；
- 文案与 API 错误语义一致，不暴露堆栈/SQL/内部实现；
- 字段名映射清晰（camelCase 契约），敏感字段明确掩码/隐藏；
- 默认内联澄清：在本会话按 sdlc-grilling 与 references/grilling-questions.md 分轮澄清并给推荐结论，仅阻塞性业务决策停下请我确认；不要要求我先单独执行 sdlc-grilling，确认后再写文档；
- 只写规格，不产出原型文件/图片，不改 API/DB。
【预期产出】
1) UI/UX 规格草稿（页面/流程/状态/文案/字段/交互标注）；2) 10 状态覆盖核对表；3) 与 FEAT/API 的追溯映射；4) doc-lint/trace 真实结果；5) 独立评审提交材料。
完成后执行 review-self 与 review-prepare；由非作者 R5/R1 人类签批，不得自行 effective。
```

### 8.10 `sdlc-to-tasks`

```text
【角色】R6 开发实现负责人
【技能】sdlc-to-tasks
【启动】先执行并遵守 Run Lease：
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-tasks --role R6 --actor <ACTOR-ID> --output task
【任务】将生效需求/设计拆解为 TASK 任务包并生成上下文切片：<模块/特性范围与任务编号范围>
【必要上下文】
- 生效 FEAT/MOD/PRD、TD/ADR/API/DB：<路径与 ID>
- 模块/领域前缀与编号规则：<...>
- 模板：task-pack-template.md；docpack 配置与分支规则
【约束】
- 先起草并保存 TASK 文件再运行 docpack build/verify（新建 TASK 时 context build 用 --feature 或省略，不传尚不存在的 --task）；
- 每个 TASK 为垂直闭环切片、可独立实现与验收；固定 10 个 H2 不增不减；
- write_scope 双声明必须一致、非空、最小化；blocked_by 必须引用真实任务且无环；
- §2 需读章节必须与生成区/切片引用一致；不得手改生成区；
- 默认内联澄清：在本会话按 sdlc-grilling 与 references/grilling-questions.md 分轮澄清并给推荐结论，仅阻塞性业务决策停下请我确认；不要要求我先单独执行 sdlc-grilling，确认后再写文档；
- 不改上游文档，不写实现代码；上游缺口列明并走 CR/澄清。
【预期产出】
1) 任务包草稿清单与依赖关系；2) 每个 TASK 的 write_scope、blocked_by、AC 映射；3) docpack build/refresh/verify 真实结果与切片位置；4) doc-lint/trace 结果；5) 独立评审提交材料。
完成后执行 review-self 与 review-prepare；由非作者 R6/R2 人类签批 TASK，未签批前不得进入实现。
```

### 8.11 `sdlc-implement`

```text
【角色】R6 开发实现负责人
【技能】sdlc-implement
【启动】必须先指定 TASK，并遵守返回的 Run Lease：
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-implement --role R6 --actor <ACTOR-ID> --output delivery --task <TASK-模块-域-序号>
【任务】按 TASK <TASK-编号> 实现代码、测试与交付说明：<TASK 路径>
【必要上下文】
- TASK 切片/AC/write_scope：<路径>
- 当前分支：<feat/<域>/TASK-... 或 fix/...>
- 允许命令/受保护路径/CR 状态：<策略与查询结果>
- 测试框架/JUnit 输出路径：`.sdlc/evidence/*.xml`（`stage-check G5/G6` 只扫描该目录）
【约束】
- 先执行 exec preflight/all；任何失败（无 Lease、CR 未结清、切片不匹配、范围/分支/命令违规）立即停止并报告；
- 只改 write_scope 内文件；在本会话内自动按 sdlc-test-driven-development 做红→绿→重构（不要要求我先单独启动该技能），真实测试产 JUnit；
- 基线文档变更必须走 sdlc-change-request；不得改受保护路径；
- 交付后执行 `context complete --run <IMPL_RUN_ID> --artifact .sdlc/evidence/<junit>.xml` 收口 Run Lease；
- 不得自行签批/改 effective；不得跳过独立评审。
【预期产出】
1) 代码与测试变更、提交记录；2) TDD 记录与真实 JUnit 证据（`.sdlc/evidence/*.xml`）；3) docs/tasks/ 下 DELIVERY 交付说明（模板完整、证据可核对）；4) exec/converge/doc-lint/trace 结果与 `context complete` 记录；5) 独立评审与人类审批所需材料。
完成后执行 review-self → review-prepare；支持子 Agent 则派发独立会话评审，否则停下输出 prompt 等人类派发；按评审结果整改直至通过，之后生成 review-card，并由非作者人类以 `review-card-payload → 离线签名 → review-card-sign` 签终审卡；G5 门禁校验完整评审链 + 人类签名终审卡（`state.human_signature` 验签）、已完成 Run Lease 与 `.sdlc/evidence/*.xml` JUnit。
```

### 8.12 `sdlc-to-testing`

```text
【角色】R7 测试设计与执行负责人
【技能】sdlc-to-testing
【启动】先执行并遵守 Run Lease：
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-testing --role R7 --actor <ACTOR-ID> --output <tp|tc> <如涉及既有对象：--feature FEAT-...>
【任务】基于生效需求/设计编写 <TP/TC>：<测试范围/特性>
【必要上下文】
- 生效 FEAT/FR/AC：<路径与 ID>
- 生效 TD/API 契约：<路径>
- 风险清单、测试环境与数据限制：<...>
- 模板：test-plan-template.md、test-case-template.md
【约束】
- 至少覆盖核心 AC 的正常、边界、无权限、并发/安全场景（按适用性）；不得遗漏或降低 AC 覆盖；
- 不执行测试、不写 TR/BUG（由 sdlc-test-execution 负责）；不修改已锁定 TC；
- 不写入真实 PII、密钥或生产凭据；每个 TC 必须可追溯 AC/FR；
- 默认内联澄清：在本会话按 sdlc-grilling 与 references/grilling-questions.md 分轮澄清并给推荐结论，仅阻塞性业务决策停下请我确认；不要要求我先单独执行 sdlc-grilling，确认后再写文档；
- 不编造接口或 AC；缺口停止并列出待确认项。
【预期产出】
1) TP/TC 草稿与 AC 覆盖矩阵；2) 测试环境/数据/准入准出说明（TP）；3) 可执行 TC（含预期结果与证据要求）；4) doc-lint/trace 真实结果；5) 独立评审提交材料。
完成后执行 review-self 与 review-prepare；TP 由非作者 R7/R10 人类签批，TC 经独立评审与人类签名终审卡（`review-card-payload`/`review-card-sign`）后锁定为 reviewed，不得自行 effective。
```

### 8.13 `sdlc-test-execution`

```text
【角色】R7 测试设计与执行负责人
【技能】sdlc-test-execution
【启动】先执行并遵守 Run Lease：
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-test-execution --role R7 --actor <ACTOR-ID> --output <tr|bug>
【任务】执行锁定 TC 并产出 TR/BUG：<迭代/TASK/TC 范围>
【必要上下文】
- reviewed TC 与测试环境：<路径/环境>
- 待测版本/commit/CI 信息：<...>
- JUnit XML 输出与来源：<路径/CI run>
- 模板：test-report-template.md、bug-registry-template.md
【约束】
- 只执行锁定 TC；不得修改 TC 迁就结果、不得伪造 JUnit/CI 来源；
- 所有通过结论必须由真实测试命令与 JUnit 证据支撑；0 failure/0 error 才可写通过；
- BUG 修复要有回归验证；逃逸 BUG 必须记录三项归因字段并在 48 小时内给出 gate_improvement_ref；
- 不代替人类签批 TR。
【预期产出】
1) 执行命令/结果与 JUnit 证据归档；2) TR 测试报告（结论与证据）；3) BUG 登记与回归状态；4) trace --junit --require-provenance --require-ci 与 doc-lint 结果；5) 独立评审提交材料。
完成后执行 review-self 与 review-prepare；由非作者 R7/R10 人类签批 TR 后进入 G7，不得自行 effective。
```

### 8.14 `sdlc-to-release`

```text
【角色】R8 发布负责人（ITER 时替换为 R10，并使用 --output iter）
【技能】sdlc-to-release
【启动】先执行并遵守 Run Lease：
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-release --role <R8|R10> --actor <ACTOR-ID> --output <release|iter>
【任务】编写 <RELEASE 发布计划 / ITER 迭代计划>：<版本/迭代范围>
【必要上下文】
- 生效 TR（结论=通过）：<路径>
- 追溯矩阵与未结清 CR/BUG 状态：<...>
- 部署/灰度/回滚/监控信息：<...>
- 模板：<release-plan-template.md|iteration-plan-template.md>
【约束】
- 仅生成对应输出类型：R8 不得写 ITER，R10 不得代替 R8 写 RELEASE；
- 不得在 TR 未通过或存在阻断 CR 时宣称可发布；不可逆 DDL 必须写明前向修复与回滚限制；
- 必须包含发布步骤、验证、监控、回滚触发与负责人、发布窗口；
- 不替代 RUNBOOK/测试报告。
【预期产出】
1) RELEASE/ITER 完整草稿；2) pre-release 检查结果（0 错误）；3) 追溯矩阵 17 项核对；4) 风险/回滚/责任人清单；5) 独立评审与 Go/No-Go 所需材料。
完成后执行 review-self 与 review-prepare；由非作者 R8/R10 人类签批；G7 由 R8/R10/R9 完成人类 Go/No-Go。
```

### 8.15 `sdlc-to-operations`

```text
【角色】R9 运维与安全负责人
【技能】sdlc-to-operations
【启动】先执行并遵守 Run Lease：
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-operations --role R9 --actor <ACTOR-ID> --output <runbook|incident|security>
【任务】编写 <RUNBOOK/INCIDENT/SECURITY>：<系统/事件范围>
【必要上下文】
- 生效 RELEASE/TD 安全与 NFR：<路径>
- 部署拓扑、监控告警与值班信息：<...>
- 事故时间线/证据（INCIDENT）或安全合规要求（SECURITY）：<...>
- 模板：ops-runbook-template.md / incident-review-template.md / security-incident-template.md
【约束】
- RUNBOOK 必须可执行：指标/告警阈值、处置步骤、升级路径、回滚/验证与责任角色齐全；
- 禁止写入真实密码、Token、私钥、完整连接串等敏感信息；MCP/工具隔离要求明确；
- 高风险操作写清审批、双人复核与回滚；INCIDENT 具备时间线、根因、改进项/责任人；
- 不替代发布计划/测试报告。
【预期产出】
1) 运维/安全文档草稿；2) 可执行步骤与回滚/升级清单；3) 敏感信息扫描与 doc-lint/trace 结果；4) 风险/待确认项；5) 独立评审提交材料。
完成后执行 review-self 与 review-prepare；由非作者 R9/R10 人类签批，不得自行 effective。
```

### 8.16 `sdlc-change-request`

```text
【角色】<发起角色 R#>（R1–R10 任一角色均可发起）
【技能】sdlc-change-request
【启动】先执行并遵守 Run Lease：
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-change-request --role <R#> --actor <ACTOR-ID> --output cr
【任务】针对 <目标文档 ID/路径/章节> 发起变更请求，原因：<问题/需求变化/缺陷逃逸/法规变化>
【必要上下文】
- 目标文档当前状态/版本/哈希：<...>
- 影响的下游文档/TASK/TC/代码：<已检索列表>
- 证据/来源：<评审发现、BUG、TR、生产事件、客户要求等路径>
【约束】
- 只登记 CR 并做影响分析，不绕过流程直接修改基线；不重复已有同类 CR；
- 结论只能使用枚举：待评审/处理中/已接受待迁移/已完成/已拒绝；确认态须由人类明确确认；
- 未落盘验证不得标记已完成；逃逸类 CR 必须具备三项归因与 48 小时内 gate_improvement_ref；
- 说明是否阻断实现及受影响角色，列明迁移/刷新范围。
【预期产出】
1) CR 文档草稿（含影响分析、关联对象、建议处理）；2) doc-lint 与 exec cr 检查结果；3) 独立评审/人类确认所需材料；4) 实施后关闭证据清单。
完成后执行 review-self 与 review-prepare；独立评审通过并由授权人类确认后，再推动受影响文档/任务切换与闭环。
```

---

## 9. 质量门禁、Agent 约束与度量要求

### 9.1 关键评审节点与门禁

| 节点 | 时机 | 参与角色 | 必须证据 | 不通过处理 |
| --- | --- | --- | --- | --- |
| 治理基座评审（G0） | 初始化/升级后 | R10 + 项目负责人 | kit check、actors/config/constitution/runners 完备、stage-check G0 | 修复配置后重跑，不得进入 G1 |
| 需求门（G1） | PRD/MOD/FEAT 完成 | R1/R10 非作者签批 + 独立 Critic | doc-lint/trace、可测 AC、分层检查、review-card | 整改重评（≤3 轮），超限升级 |
| 架构与契约门（G2） | TD/ADR/API/DB/UIUX 完成 | R2/R3/R4/R5 + 非作者签批人 | 契约匹配、IF 登记、P0/Constitution Check、独立评审 | 任一必做文档不通过不得进入 G3 |
| 任务就绪与测试设计门（G3） | TASK/TP/TC 完成 | R6/R7/R2 + 非作者签批人 | docpack verify、10 H2、write_scope、TC 锁定与 AC 覆盖 | 重新拆解/补测并刷新切片 |
| 开工授权（G4，每 TASK） | 编码前 | R6 + 自动门禁 | context Lease、exec preflight/all、CR 状态 | 阻断并修复阻塞，不得先写代码 |
| 单任务代码评审（G5） | 实现与 DELIVERY 完成 | R6/R2 评审 + 非作者人类批准 | 双轴独立评审、完整评审链 + 人类签名终审卡（`state.human_signature` 验签）、`.sdlc/evidence/*.xml` JUnit、`context complete` 租约、converge、review-card | findings 全闭环并重评；超轮次升级；JUnit 不在 `.sdlc/evidence/`、缺人类签名终审卡或未收口 Run Lease 则 G5 失败 |
| 测试准出门（G6） | TR/BUG 完成 | R7/R10 + 独立评审 | JUnit 0 failure/error + provenance/CI、TR=通过、BUG 闭环 | 修复/回归/重评，不得发布 |
| 发布 Go/No-Go（G7） | RELEASE/RUNBOOK 完成 | R8/R10/R9 联合会签 | pre-release 0、矩阵、回滚、RUNBOOK、独立评审 | 调整发布范围/修复后重检 |
| 上线复盘门（G8，R7 节点） | 上线后 | R8/R9/R10 与受影响角色 | 审计验证、metrics/返工、复盘与改进项 | 改进项立项/下一迭代跟踪，不通过不得关闭迭代 |

### 9.2 Agent 执行约束（不可协商）

1. **先授权后执行**：所有写操作前必须有有效 `context build` Run Lease；输出类型/任务/角色不匹配即停。
2. **任务边界**：只处理显式 TASK 及其 `write_scope`；不修改受保护路径、不更改生效基线、不越过上游依赖。
3. **TDD 与真实性**：先失败测试再实现；不伪造测试、评审、JUnit、CI provenance、命令输出或签批。
4. **评审纪律**：作者自检不免除独立评审；Critic 必须新会话/只读/独立；不通过必须按 findings 逐项整改重评；最多 3 轮。
5. **人类终审**：Agent 不调用 `approve`、不设 `effective`、不改人类公钥/角色配置；遇权限/审批/人类决策停止。
6. **最小信息与安全**：不在文档/提交/日志写真实密钥、Token、密码、私钥、生产敏感数据；不执行允许命令之外的高风险操作。
7. **内联不扩张权限**：默认内联 grilling/TDD 只能在原技能的 Run Lease、原角色与原任务边界内执行；不另签 Lease、不借内联跨角色读写、不把内联当作跳过独立评审或人类确认的理由；阻塞性业务决策仍必须停下请人类确认。
8. **停止条件**：意图/上下文不足、范围冲突、依赖缺失、Runner 能力未验证、门禁失败时报错停止并说明，不猜测、不绕过、不静默降级。

### 9.3 交付物可读性标准

依据 `contracts/readability/standard.json`，所有受管交付物必须同时满足：

- **结构清晰**：固定模板 H2/H3 完整，无空节、无占位符/模板填充句；一页内能定位目标、范围、边界、验收、风险与未决项；术语/ID 统一。
- **信息完整**：上游引用、角色/权限、正常/异常/边界状态、数据/安全/回滚约束齐全，禁止“待补”“N/A”无理由占位。
- **可追溯**：每个 FR/AC/IF/API/TASK/TC 具备稳定 ID 与上下游引用，代码/测试/JUnit/评审结果可反向定位。
- **人类可快速核对**：结论先行，关键假设/未决项醒目；证据可点击/可执行/有哈希/命令/路径；禁止抽象套话（“完善”“加强”“酌情”等）。
- **语义质量**：12 维语义评审最低总分 11/12 且无 0 分；独立评审双轴 `spec_compliance` 与 `code_quality`（文档可按证据质量语义）均 pass；结构检查 RD-02/RD-03/RD-04/RD-06/RD-08/RD-10 必须通过。
- **人工终审卡**：`review-card` 必须涵盖目标、范围边界、关键约束、验收方式、最大风险/未决项及独立评审证据表，人类无需翻遍全文即可决策（并可按链接抽查原文）。

### 9.4 返工率 1/100 目标、指标口径与验证

- **定义**：`R_rework = W / H`，`W` 为因返工/整改产生的有效工作量（需求/设计评审打回、代码返工、测试逃逸修复、发布回滚/热修等，须按统一工时记录），`H` 为同期总有效工作量。
- **目标**：`R_post ≤ R_baseline / 100`（1/100）；先通过 `rework-baseline` 固化真实基线并记录样本量，禁止用估算值代替。
- **统计可信门槛**：仅当存在冻结的 `measured` 基线、样本量充分（如 FR/任务/评审轮次记录满足最低样本要求，且 Wilson 95% 置信上限低于目标阈值）、盲审/人工复核一致性可接受时，系统才允许 `claimedRework100xSupported=true`；否则必须为 `false` 并在报告中明确“证据不足/未达门槛”。[待确认 Q-07]
- **验证方式**：以 `metrics`/`rework`/`rework-baseline` 生成可复算报告，原始工时/评审/finding/BUG/回滚记录留在 `.sdlc/` 审计证据中；G8 由 R10 抽查原始记录与统计脚本输出；对比试验需固定同项目/SKU 复杂度、同团队与统计窗口，不能只比较单次样本。`run-full-flow-sim.mjs` 和 `run-simulated-evals.mjs` 覆盖指标真实性、未达门槛拒绝宣称等负向场景。

---

## 10. 验收检查点（可直接作为验收清单）

| 编号 | 维度 | 验收检查点 | 验证方式 |
| --- | --- | --- | --- |
| AC-01 | 角色隔离 | R1–R10 启动不在 `skills.*.allowed_start_roles` 授权内的技能均返回 `ROLE-UNAUTHORIZED-SKILL` 且零写盘；输出类型越权返回 `ROLE-UNAUTHORIZED-DOC`；R10 不能启动 `sdlc-to-requirements`（`roles.allowed_skills` 为声明性 cross-check） | 负向测试/模拟：各角色逐一越权条目 + `run-full-flow-sim` |
| AC-02 | 角色隔离 | 每个 run 仅一角色；换角色必须重新 `context build`；无有效 Lease 时 `exec implement` fail-closed | v21/e2e 测试与模拟运行 |
| AC-03 | 角色隔离 | Agent Actor 无 `signer_for`；`SDLC_AGENT_RUN` 下 `approve` 被拒；作者不能签批自己的文档 | 负向用例与签批审计 |
| AC-04 | 任务启动 | `sdlc-implement`/`sdlc-test-driven-development` 必须指定 TASK；未生效/切片不匹配/blocked_by 阻塞时不能开工 | 模拟缺失 TASK、上游变更、依赖阻塞场景 |
| AC-05 | 流程衔接 | G0–G8 每阶段 `stage-check` 通过才可 handoff；handoff 绑定哈希，上游改动后 stale 并能阻断/重流 | 全流程模拟 + 变更重流场景 |
| AC-06 | 流程衔接 | 上游 FEAT/TD/API 变更后，下游 docpack 校验失败/刷新可恢复，不允许旧切片静默通过 | `docpack verify`、`run-full-flow-sim` 变更场景 |
| AC-07 | 评审门禁 | 需签发文档强制 `review-self → review-prepare → 独立 Critic → review-submit → review-card → 非作者人类 approve`；非签发类型（DELIVERY/TC/BUG/CR）须走 `review-card → review-card-payload → 非作者人类离线签名 → review-card-sign`（G5 DELIVERY 在 strict 与 legacy 均强制校验签名卡；严格模式 G3 TC/lint TC·BUG/docpack 引用 TC 校验签名卡；显式 legacy 仅 G3/lint/docpack 对 TC/BUG 上游历史状态兼容不验签）；重新生成终审卡改变 `card_sha256` 使旧签名失效；自审/同会话/伪造隔离/目标变化/手改 reviewed 均被拒 | `REVIEWER-ISOLATION-UNVERIFIED`、`REVIEW-RESULT-STALE`、`REVIEW-ROUND-LIMIT`、`LINT-APPROVAL-STATE` 负向用例 |
| AC-08 | 评审门禁 | 自动派发仅在 Runner 五项能力全 true 且 verified 时发生；否则返回 `prompt_only` 停下，不静默放行 | Runner 等价/降级测试与适配器测试 |
| AC-09 | 交付质量 | 文档 lint（结构/可读性/需求分层/OpenAPI/密钥扫描）0 错误；12 维语义≥11 且无 0 分（`score` 仅接受 JSON number 0–4 整数，低分 `passed=true` 拒绝）；核心 AC 被 TC 覆盖且 JUnit 原始 XML 良构可解析出实际 testcase（标签内/属性内插入清洗片段或 split-tag 等非良构拒，坏标签任意 QName 前缀拒）且证据可追溯（provenance 为 XML 自报字段校验，非密码学证明，真实性由 CI/MR 人工核验） | `sdlc-gate.cjs lint --all`（旧称 `doc-lint --all`；仅 lint+trace，exec 另行执行）、`trace --junit --require-provenance --require-ci`、评测报告 |
| AC-10 | 交付质量 | G6 TR 通过前无 failure/error；G7 `pre-release` 0 错误；未结清 CR 阻断 `exec`；G8 audit 可验证 | 全流程模拟 + pre-release/exec/audit 用例 |
| AC-11 | 返工指标 | 返工率按 `W/H` 口径计算并可由原始记录复算；无有效基线/样本/置信门槛时 `claimedRework100xSupported=false` | metrics 单测/评测与 G8 抽检 |
| AC-12 | 套件卫生 | 16 个技能/模板/CLI 契约一致，无代码生成漂移、kit/dist 与供应链校验通过，全流程模拟无回归 | `node tools/codegen/generate.mjs --check`、`check-consistency.mjs`、`verify-kit.ps1`、`verify-supply-chain.mjs`、`run-full-flow-sim.mjs` |
| AC-13 | 流程简化 | 7 个 `clarify=true` 技能的 `SKILL.md` 明确“内联澄清、无需先启动 sdlc-grilling”；`sdlc-implement` 明确“内联 TDD、无需先启动 TDD”；文档/提示词与之一致；内联不绕过任何 `context build`/评审/签批门禁 | 生成物文本检查 + `check-consistency`/`verify-kit` + 负向场景（越权、跳过评审、未批准 stage-check 仍被拒） |

---

## 11. 假设与待确认项

| 编号 | 类型 | 内容 | 当前影响与处理建议 |
| --- | --- | --- | --- |
| A-01 | 假设 | 技术部采用 R1–R10 角色模型，允许一人兼多角色，但每个 run 仅一个角色 | 落地时在 `.sdlc/actors.yaml` 显式登记人员/公钥/角色；兼角色不得自审自签自己产出；具体人员分工 `[待确认 Q-01]` |
| A-02 | 假设 | 默认运行在 `prompt_only`：多数 Agent 工具未验证子 Agent 隔离能力 | 默认按人工新会话派发独立评审；若某工具支持子 Agent，需在 `.sdlc/runners.yaml` 配置并通过能力验证后才可自动派发 |
| A-03 | 假设/待确认 | 目标项目 CI 平台未定；仓库自身 CI 为 GitHub Actions（push/PR 自动校验） | 目标项目需在 CI 中生成带 commit/CI provenance 的 JUnit 并执行 lint/trace/stage 检查；具体平台与凭据接入 `[待确认 Q-03]` |
| A-04 | 待确认 | 生产部署环境、监控告警、RTO/RPO、灰度/回滚技术栈未在契约中规定 | RELEASE/RUNBOOK 落地时必须填入实际命令与负责人；具体平台 `[待确认 Q-04]` |
| A-05 | 待确认 | 业务域 P0 红线（资金、隐私、等保、留存）需项目在 Constitution 与配置中具体化 | G0/R2 必须与业务/安全负责人确认后写入，不可沿用示例默认值 |
| A-06 | 假设 | 运行环境满足 Node >= 20、PowerShell 7+、Git | 缺失时安装器/脚本会报环境错误退出码 2；需在 G0 检查并补齐 |
| A-07 | 待确认 | 真实返工基线与工时数据尚未采集，`1/100` 当前是目标不是已达成结论 | G8 前按 `rework-baseline` 建立真实基线；只有统计门槛满足才允许宣称达标 |
| A-08 | 待确认 | 高保真原型不在 16 技能范围；如需作为 UI/UX 评审输入需另配工具 | 若团队要求原型评审，纳入 G2 UIUX 输入并在项目规范中定义，不改变现有技能职责边界 |
| Q-01 | 待确认 | R1–R10 具体由技术部哪些成员担任？是否一人多角色？替代签批人如何指定？ | 在 `.sdlc/actors.yaml` 与项目治理决定中明确，未明确前不得进入 G1 |
| Q-02 | 待确认 | 目标 Agent 工具是否具备子 Agent 隔离能力？是否接入 Runner 自动派发？ | 先用 `sdlc-gate runners capability` 检查；未验证一律走 `prompt_only` |
| Q-03 | 待确认 | 目标项目 CI 平台、JUnit provenance 生成方式与门禁触发策略 | 在 G0 与 CI 配置中落地，并在 G3/G5/G6 验证 |
| Q-04 | 待确认 | 目标项目部署/运维平台、日志/监控/告警与事故响应机制 | 在 G7 RELEASE/RUNBOOK 中确认并演练 |
| Q-05 | 待确认 | 是否需要高保真原型作为独立交付物/评审物 | 需扩展工具链与阶段输入，否则以 UIUX 规格 + 10 状态为准 |
| Q-06 | 待确认 | 哪些文档/字段对客户或审计开放、脱敏与留存要求 | 写入 Constitution 与 SECURITY/RUNBOOK 文档 |
| Q-07 | 待确认 | 返工基线的最低样本量、历史采集窗口、工时统计口径与 Wilson 95% 门槛是否采用默认值 | 在 G8 前由 R10 固化到 `rework-baseline` 配置，避免指标争议 |

---

## 12. 一页式执行速查

1. **初始化**：R10 运行 `install.ps1` → `sdlc-install` 启动并执行 `install-kit.ps1 -Action init/check` → 填写 `.sdlc/*.yaml` → `stage-check --phase G0`。
2. **每个技能启动**：人类角色发起 → `context build --skill ... --role ... --actor ... [--output ...] [--task ...]` → Agent 在边界内执行 → 自动门禁 → 需签发文档：`review-self` → `review-prepare`（自动或 prompt_only）→ 独立评审 → `review-submit` → `review-card` → 非作者人类 `approve`；非签发类型（DELIVERY/TC/BUG/CR）：同编排链到 `review-card` 后由非作者人类 `review-card-payload → 离线签名 → review-card-sign`（TC/BUG 签后锁定 `reviewed`，DELIVERY/CR 不改 status），再随 MR 合入（不 approve）。
3. **每阶段出口**：`doc-lint`/`trace`（或对应门禁）→ 独立评审整改闭环 → `review-card`/人类审批 → `stage-check --phase Gx` → `handoff create` → 下一阶段。
4. **编码任务**：G3 生效 TASK + docpack → G4 `exec preflight/all` + Lease → G5 TDD + JUnit + DELIVERY → 代码双轴评审 + 人类 MR 批准 → G6 `sdlc-test-execution`。
5. **发布与复盘**：G6 TR 通过（JUnit provenance/CI）→ G7 `sdlc-to-release` + `sdlc-to-operations` + `pre-release` + Go/No-Go → G8 `sdlc-governance` metrics/返工/复盘，按真实数据判断是否达到 1/100 目标。

---

## 13. 边界与推广前置（指向唯一事实源）

最小团队与 ITER 双 R10 约束、15 个声明性字段、异栈适配清单、真实证据 7 项与推广前置检查，统一维护在 [adoption-boundaries.md](../user-guide/adoption-boundaries.md)（§1–§5）。本文不再重复，避免两处漂移。