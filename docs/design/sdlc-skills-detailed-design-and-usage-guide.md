# sdlc-skills 详细设计及软件研发全流程使用说明

> 文档版本：1.1（基于 sdlc-skills pack `3.0.0` / templateVersion `v2.1`）
> 适用对象：技术部负责人、项目管理、需求/架构/API/数据库/UIUX/开发/测试/发布/运维安全与治理角色，以及接入任何 Agent 工具的研发人员
> 事实基线：`contracts/`（单一事实源）、16 个 `sdlc-*` 技能的 `SKILL.md`、kit 模板与脚本、`tools/gate` 与 `tools/codegen` 源码、现有用户指南与报告。本文所有“必须/禁止”均以仓库契约为准；契约未规定的组织落地细节以 `[假设]`、`[待确认]` 显式标注。
> v2.1.x 边界补充：评审节点已统一为 `Gx-Review`（见 §9.1）；最小团队/声明性字段/异栈适配/推广前置见 §13 与 `docs/user-guide/adoption-boundaries.md`。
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

| 阶段 | 名称 | 退出/主责技能 | 主责人类角色 | 关键产出 | 人类评审/决策 |
| --- | --- | --- | --- | --- | --- |
| G0 | 初始化与治理基座 | `sdlc-install` | R10 | kit 基座、`.sdlc/` 配置、角色/Constitution/Runner 模板 | G0-Review 治理基座确认 |
| G1 | 需求发现与规格生效 | `sdlc-to-requirements`（内联 grilling 澄清） | R1/R10 | PRD、MOD、FEAT | 需求门（非作者 R1/R10 签批） |
| G2 | 架构与契约设计 | `sdlc-to-tech-design`；条件 API/DB/UIUX | R2/R3/R4/R5 | TD、ADR、API、DB、UIUX | 架构与契约门（非作者签批） |
| G3 | 测试设计与任务拆解 | `sdlc-to-tasks`；`sdlc-to-testing` | R6/R7 | TASK、docpack、TP、TC | 任务就绪与测试设计门 |
| G4 | 任务开工授权（每 TASK） | `sdlc-implement`（preflight） | R6 | exec preflight 记录、Run Lease | 自动门禁；异常由 R6/R2 处理 |
| G5 | 单任务实现、TDD 与代码评审 | `sdlc-implement` + `sdlc-test-driven-development` | R6 | 代码、测试、JUnit、DELIVERY、REVIEW | 单任务代码评审 + 人类 MR 批准 |
| G6 | 集成测试与验收 | `sdlc-test-execution` | R7 | TR、BUG、JUnit、归因与反馈闭环 | 测试准出门（非作者 R7/R10 签批） |
| G7 | 发布与运维就绪 | `sdlc-to-release`（R8/R10）；`sdlc-to-operations` | R8/R10/R9 | RELEASE、ITER、RUNBOOK（必要时 INCIDENT/SECURITY） | 发布 Go/No-Go（R8/R10/R9 联合会签） |
| G8 | 上线后验证与学习闭环 | `sdlc-governance` | R10/R8/R9 | 上线验证、metrics、门禁改进项、复盘 | G8-Review 上线复盘门：R8/R9/R10 与受影响角色复盘；改进项有 owner 与期限 |

### 3.5 优先级定义

- **P0（主链阻断级）**：直接决定 G0–G8 主流程能否进入下一阶段，缺失或失败必须停下修复；对应技能/脚本优先补齐与演练。
- **P1（阶段必做/条件必做级）**：在对应阶段按条件触发，但一旦触发即按门禁要求完成；未触发需在文档中标注不适用理由。
- **P2（治理/维护增强级）**：仓库维护、回归验证、辅助度量与迁移预演；不阻塞单条业务任务，但发布技能包前必须全绿。

---

## 4. 角色与 skill 权限边界

### 4.1 角色职责、可启动技能与签批范围

以下以 `contracts/roles/permissions.json` 为唯一权威；`可启动技能` 是 `context build` 的强校验集合。

| 角色 | 技术部职责 | 可启动技能（仅此集合） | 可签批文档（非作者，单签即生效） | 说明 |
| --- | --- | --- | --- | --- |
| R1 需求负责人 | 需求访谈、PRD/MOD/FEAT、验收口径 | `sdlc-to-requirements`、`sdlc-grilling`、`sdlc-change-request` | PRD、MOD、FEAT、UIUX | 不能启动设计/开发技能；可作为 UIUX 非作者签批人 |
| R2 技术方案/架构负责人 | TD/ADR、技术边界、接口/数据方案协调、代码评审 | `sdlc-to-tech-design`、`sdlc-grilling`、`sdlc-change-request` | TD、ADR、API、DB、TASK | 可对 API/DB/TASK 做非作者签批（不强制双签）；不得直接签发需求/测试/发布 |
| R3 API 契约负责人 | API 文档与 OpenAPI、字段/错误码/幂等 | `sdlc-to-api`、`sdlc-grilling`、`sdlc-change-request` | API | R3 或 R2 任一非作者签发即可（双签为组织可选，非机器强制） |
| R4 数据库设计负责人 | 表结构、索引、精度、逻辑删除、回滚 | `sdlc-to-database`、`sdlc-grilling`、`sdlc-change-request` | DB | R4 或 R2 任一非作者签发即可（双签为组织可选，非机器强制） |
| R5 UI/UX 负责人 | 信息架构、交互/视觉说明、10 状态、文案映射 | `sdlc-to-uiux`、`sdlc-grilling`、`sdlc-change-request` | UIUX | R5 或 R1 任一非作者签发即可（双签为组织可选，非机器强制） |
| R6 开发实现负责人 | 任务拆解、TDD 编码、代码评审、交付说明 | `sdlc-to-tasks`、`sdlc-implement`、`sdlc-test-driven-development`、`sdlc-grilling`、`sdlc-change-request` | TASK | R6 或 R2 任一非作者签发 TASK（双签为组织可选，非机器强制）；作为代码评审角色参与评审；不得审批 TR/RELEASE |
| R7 测试设计与执行负责人 | 测试计划/用例、执行、TR/BUG 登记 | `sdlc-to-testing`、`sdlc-test-execution`、`sdlc-grilling`、`sdlc-change-request` | TP、TR | R7 或 R10 任一非作者签发 TP/TR（双签为组织可选）；TC 仅 reviewed 锁定 |
| R8 发布负责人 | 发布计划、上线清单、回滚与灰度 | `sdlc-to-release`（仅 `--output release`）、`sdlc-grilling`、`sdlc-change-request` | RELEASE | R8 或 R10 任一非作者签发 RELEASE（双签为组织可选）；不得以 R8 身份生成 ITER |
| R9 运维与安全负责人 | RUNBOOK、事故复盘、安全与合规文档 | `sdlc-to-operations`、`sdlc-grilling`、`sdlc-change-request` | RUNBOOK、INCIDENT、SECURITY | R9 或 R10 任一非作者签发（双签为组织可选）；不签发发布计划 |
| R10 治理与流程负责人 | 初始化/升级、追溯矩阵、审计、度量、复盘 | `sdlc-install`、`sdlc-governance`、`sdlc-grilling`、`sdlc-change-request`、`sdlc-to-release`（仅 `--output iter`） | PRD、MOD、FEAT、TD、ADR、TP、TR、ITER、RELEASE、RUNBOOK、INCIDENT、SECURITY | **R10 不可启动 `sdlc-to-requirements`**；不可签发 API、DB、UIUX、TASK（由对应角色负责） |

> 说明：`allowed_doc_types` 表示该角色可起草/拥有的文档类型；`signer_for` 表示可对哪些文档做非作者签批。两者不等同，例如 R10 可签批 PRD 但不能启动 `sdlc-to-requirements`。

### 4.2 角色隔离与任务启动权限边界（强制）

1. **一 run 一角色**：每个 Agent run 在启动时通过 `context build --skill <skill> --role <R#> --actor <actor-id> [--output <docType>] [--feature <FEAT-ID>] [--task <TASK-ID>]` 获取 Run Lease（新建 TASK 不传 `--task`）；角色不得在一次 run 中切换。
2. **只允许允许集合**：运行时按 `skills.*.allowed_start_roles` / `output_types`（及 `docTypes.*.authorRoles`）授权：角色启动未授权技能立即返回 `ROLE-UNAUTHORIZED-SKILL` 且零写盘，输出类型越权返回 `ROLE-UNAUTHORIZED-DOC`；`roles.allowed_skills` / `allowed_doc_types` 为声明性 cross-check 矩阵。
3. **按任务启动需要明确对象**：`sdlc-implement`、`sdlc-test-driven-development` 与 TASK 级操作必须指定有效 TASK 编号/路径；无 TASK 或 TASK 未生效/切片不匹配即阻断。
4. **角色包最小化**：用 `scripts/install-role-bundle.ps1 -Role <R#> -TargetDir <dir>` 为不同角色安装最小技能包（含 `role-bundle.json`）；任何角色包均不包含 `sdlc-install`/`sdlc-governance`（仅 R10 可用）。
5. **切换角色必须重新授权**：换角色必须结束当前 run、重新 `context build` 生成新 Lease；不允许复用旧 Lease 继续写另一角色文档。
6. **Agent 不是签批人**：`.sdlc/actors.yaml` 中 Agent `kind: agent` 不得拥有 `signer_for`；环境变量 `SDLC_AGENT_RUN` 存在时 `approve` 拒绝执行；Agent 不得改 `effective` 状态、不得修改受保护路径。
7. **一人兼多角色**：小团队可显式让同一自然人承担多个角色，但每个 run 仍只选一个角色；同一文档的作者、独立评审、最终签批必须满足“作者≠非作者人类签批”，兼角色人员不能自审自签自己产出的文档，必须由其他具备签批资格的人类或升级到 R10 指定替代人处理。

### 4.3 阶段内人类与 Agent/脚本职责边界

| 职责 | 人类角色 | Agent/脚本 |
| --- | --- | --- |
| 决定业务目标、优先级、验收取舍 | R1/R2/R8 等业务负责人 | 只能基于已确认输入起草，不得编造 |
| 启动技能与授权写盘 | 对应角色人类发起 | `context build` 发 Lease；越权拒绝 |
| 起草文档/代码/测试 | 负责判断与确认 | 受技能约束生成、自检、调用门禁 |
| 独立评审 | 可派发或复核 Critic | 作者自检；Critic 在新会话/只读环境独立评审 |
| 最终签批/Go-NoGo | 非作者且具 `signer_for` 的人类 | 禁止，`approve` 环境校验会拒绝 |
| 运行确定性校验 | 可手动执行 | 技能步骤与 CI 自动执行，失败阻断 |
| 生产操作/事故决策 | R9/R8 及授权人 | 只起草 runbook/正文，不执行真实高风险操作 |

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

### 5.2 逐技能规格

> 每个技能均需满足三项通用交付要求：① 执行前完成 `context build` 并遵守 Run Lease；② 输出前运行技能要求的 `doc-lint/docpack/trace/exec` 等门禁并执行 `review-self`；③ 不得跳过独立评审与非作者人类终审。下面不再重复这三项，只列技能特有内容。

#### 5.2.1 `sdlc-grilling`

| 字段 | 设计 |
| --- | --- |
| 名称 | `sdlc-grilling`（对抗式需求访谈） |
| 目标 | 在写正式文档前，以逐轮追问暴露目标/角色/权限/状态/边界/验收中的模糊点与冲突，形成可确认的访谈结论 |
| 职责边界 | 只提问、挑战假设、汇总未决项；不写正式 PRD/TD/TASK，不代替业务方做决定，不编造答案或阈值；不生成受管文档。被 `clarify=true` 技能内联调用时不另起 run、不另签 Lease、不写文件 |
| 触发条件 | 独立使用：用户明确要求纯访谈/拷问方案，或跨阶段探索尚未落到具体文档；**默认内联**：PRD/MOD/FEAT、TD/ADR、API、DB、UIUX、TASK、TP/TC 等 `clarify=true` 技能在新建/实质修订时自动加载，无需人类先单独启动 `sdlc-grilling` |
| 依赖关系 | 无上游硬依赖；结论作为 `sdlc-to-requirements`、`sdlc-to-tech-design`、`sdlc-to-api`、`sdlc-to-database`、`sdlc-to-uiux`、`sdlc-to-tasks`、`sdlc-to-testing`、`sdlc-change-request` 的澄清输入 |
| 执行方式 | 独立使用时由任意 R1–R10 手动启动；其他场景由目标技能在其 Run Lease 内自动内联加载 grilling 提问法，Agent 分轮追问、给推荐结论，仅对阻塞性业务决策停下请人类确认；不产生独立评审 |
| 适用阶段 | 全阶段（G0 起步、G1/G2/G3 内联默认、G6/G7 异常与变更分析） |
| 优先级 | P1 |
| 输入 | 原始想法/业务材料、草稿文档、既有约束、`grillingQuestions` 题库、当前上下文与未决问题 |
| 输出 | 访谈结论（已确认事实、推荐选项、未决问题、假设/风险清单）；由用户确认后交给正式技能落盘 |
| 验收标准 | 按前沿问题逐轮推进、每题给出推荐答案与理由；已确认/未决项分开；所有假设显式标注；用户明确确认结论；不得把未确认推演写成事实 |

#### 5.2.2 `sdlc-test-driven-development`

| 字段 | 设计 |
| --- | --- |
| 名称 | `sdlc-test-driven-development`（TDD 实现） |
| 目标 | 在允许编码的 TASK 或缺陷修复中，按“先写失败测试 → 最小实现转绿 → 重构”生成绑定 AC 的真实测试与代码 |
| 职责边界 | 只改 TASK `write_scope` 内代码与测试；不写需求/设计文档；不删除失败测试或降低断言以“变绿”；不伪造 JUnit；不修改 `protectedPaths` |
| 触发条件 | 已生效 TASK 进入实现或修复 BUG；用户显式要求纯 TDD/仅做失败测试复现时作为独立技能启动；**默认内联**：在 `sdlc-implement` 的当次 Run Lease 内自动执行，无需人类先单独启动 TDD |
| 依赖关系 | 内联执行依赖 `sdlc-implement` 的有效 Run Lease、已生效 TASK 与 `docpack verify` 切片；只有纯 TDD 独立场景才由 R6 单独 `context build`；输出测试/代码与 JUnit 证据供 `sdlc-implement` 的 DELIVERY 与 `sdlc-test-execution` 使用 |
| 执行方式 | 常规编码由 R6 只启动 `sdlc-implement`，Agent 自动内联加载 TDD 红-绿-重构（不另签 Lease）；用户明确要求纯 TDD 时由 R6 手动启动本技能；真实测试命令由 Agent 执行 |
| 适用阶段 | G4/G5（以及缺陷修复） |
| 优先级 | P0 |
| 输入 | TASK 切片（验收标准、`write_scope`、测试边界）、现有代码、测试框架与真实 JUnit 输出位置、环境约束 |
| 输出 | 失败测试先行记录、实现代码、重构后的测试、真实 JUnit XML 证据（绑定 AC 与 commit） |
| 验收标准 | 提交/记录中可见“先失败后通过”的 TDD 顺序；测试与 AC 可追踪；真实测试命令 0 failure/0 error；`trace --junit` 绑定成功；`exec scope/branch/command` 通过；不得修改 `write_scope` 外文件 |

#### 5.2.3 `sdlc-install`

| 字段 | 设计 |
| --- | --- |
| 名称 | `sdlc-install`（套件安装、升级与治理基座初始化） |
| 目标 | 在项目内安装/升级 sdlc-skills kit、初始化 `.sdlc/` 配置与治理基座，保证版本与模板一致、冲突可恢复 |
| 职责边界 | 只处理套件/模板/治理基座与配置种子；不写业务文档，不代替 R1–R9 起草，不替人类填写真实签名/职责，不自动执行破坏性迁移 |
| 触发条件 | 新项目从 0 初始化；套件/kit 升级；安装检查发现差异；需要生成/更新角色、Constitution、Runner 配置种子 |
| 依赖关系 | 依赖仓库 `sdlc-install/`、`contracts/` 与 kit 发布产物；G0 完成后其他技能才能运行 |
| 执行方式 | R10 手动启动；主要动作由 `install.ps1`、`install-kit.ps1`（`init/check/upgrade`）与 `sdlc-gate migrate` 自动执行；破坏性迁移需显式 `-ApplyMigration` |
| 适用阶段 | G0（初始化/升级） |
| 优先级 | P0 |
| 输入 | 项目根目录、技能安装目标（默认 `~/.agents/skills`）、kit 源、现有安装清单/哈希、项目冲突文件 |
| 输出 | `docs/00-governance/` 基座与模板/标准/脚本、`.sdlc/actors.yaml`/`config.yaml`/`constitution.yaml`/`runners.yaml` 种子、安装记录；冲突文件备份到 `.sdlc-backup/<时间戳>/` |
| 验收标准 | `install.ps1 -Check` 退出码 0；`install-kit.ps1 -Action check` 通过；`sdlc-gate stage-check --phase G0` 通过；`managed` 块仅更新标记区、`living` 文件不覆盖、本地修改过的 `seed` 保留；版本/manifest 与 pack 3.0.0 一致；退出码 3（待确认）必须由人类处理后再继续 |

#### 5.2.4 `sdlc-governance`

| 字段 | 设计 |
| --- | --- |
| 名称 | `sdlc-governance`（治理、追溯矩阵、审计与度量） |
| 目标 | 维护角色与评审纪律，生成/核对 17 项追溯矩阵，审计签批合规性与评审轮次，汇总 metrics/EDD/返工指标与门禁改进项 |
| 职责边界 | 只做治理与证据汇总；不写 PRD/TD/代码；不代替其他角色签批；不得改动或美化原始度量数据；不得在未满足门槛时宣称 100× 改进 |
| 触发条件 | 追溯矩阵更新/校验；角色/评审纪律检查；返工与质量 metrics 汇总；CR/BUG 闭环审计；上线后复盘与 G8 出口 |
| 依赖关系 | 依赖全量受管文档、`.sdlc/` 配置、REVIEW/证据/审计记录、CR 与 BUG 数据；输出供 G8 与阶段门使用 |
| 执行方式 | R10 手动启动；`sdlc-gate matrix/inventory/audit/metrics/rework/exception` 等自动运行；治理结论由 R10 签发 |
| 适用阶段 | G8（主出口）及全流程持续治理 |
| 优先级 | P0 |
| 输入 | 全部受管文档与模板、`permissions.json`/治理种子、执行证据、评审与签批记录、指标原始数据 |
| 输出 | `docs/00-governance/traceability-matrix.md` 更新、REVIEW/审计记录、metrics/EDD/返工报告、异常记录、门禁改进项；不改变业务文档内容 |
| 验收标准 | 追溯矩阵 17 项完整且通过 `trace`/`matrix`；`doc-lint --all` 0 错误；`audit verify` 通过；评审独立性/轮次记录完整；`claimedRework100xSupported` 按真实基线/样本/Wilson 计算，未达标时明确为 false；无 Agent 代签或自签 |

#### 5.2.5 `sdlc-to-requirements`

| 字段 | 设计 |
| --- | --- |
| 名称 | `sdlc-to-requirements`（需求规格编写） |
| 目标 | 产出可评审、可测试、可分层追溯的 PRD/MOD/FEAT，包含 GBR/BR/FR 与可度量验收标准 AC |
| 职责边界 | 只写需求层文档；不写技术实现（SQL、API 路径、类名/表名）、不做架构决策；不跳过 `sdlc-grilling` 的未决项；不改已生效文档（须走 CR）；不得自签 |
| 触发条件 | 新建或修订 PRD/MOD/FEAT；补充 FR/AC/角色权限矩阵；需要把内联 grilling 澄清结论直接固化为规格 |
| 依赖关系 | PRD → MOD → FEAT 逐级依赖；上游模糊时在本技能内自动内联 grilling 澄清（无需先单独启动 `sdlc-grilling`）；下游为 TD/UIUX/TASK；作者 R1，非作者签批 R1/R10 |
| 执行方式 | R1 手动启动；Agent 按模板起草并调用可测性/分层检查；`doc-lint/trace/review` 自动执行；独立 Critic 评审（自动或 prompt_only） |
| 适用阶段 | G1 |
| 优先级 | P0 |
| 输入 | 业务目标与范围、内联 grilling 澄清结论（必要时引用独立 `sdlc-grilling` 纪要）、上游已生效 PRD/MOD、`requirement-outline-template.md`/`module-requirement-template.md`/`feature-card-template.md`、角色权限与术语约束 |
| 输出 | `docs/requirements/` 下 PRD/MOD/FEAT（draft 起步，经独立评审与签批后 effective） |
| 验收标准 | 模板 H2 完整、无空节/套话；每条 FR/AC 有唯一 ID 且可测试、可度量；`doc-lint` 与 `trace` 0 错误；满足需求分层/无实现泄漏规则；用户故事与验收口径清晰；独立评审通过且由非作者 R1/R10 人类签批 |

#### 5.2.6 `sdlc-to-tech-design`

| 字段 | 设计 |
| --- | --- |
| 名称 | `sdlc-to-tech-design`（技术方案与架构决策） |
| 目标 | 基于生效需求产出 TD 与 ADR，明确模块/领域边界、数据流、关键接口（IF 登记）、非功能与安全约束、Constitution Check |
| 职责边界 | 只负责系统/模块级技术方案与架构决策；不替代 API/DB 详细契约文档；不改需求内容；不得绕过 P0 安全/资金/合规红线；不得自签 |
| 触发条件 | 基于生效 FEAT 编写 TD/ADR；重大技术决策需要 ADR；需要给出下游 API/DB/TASK 的上游约束与 IF 清单 |
| 依赖关系 | 生效 PRD/MOD/FEAT + `.sdlc/constitution.yaml`；TD 第 7 章登记 `IF-*` 供 API/DB 使用；ADR 依赖 TD；下游 API/DB/TASK；作者 R2，签批 R2/R10 |
| 执行方式 | R2 手动启动；Agent 起草并做设计门禁检查；独立评审后由非作者 R2/R10 签批 |
| 适用阶段 | G2 |
| 优先级 | P0 |
| 输入 | 生效 FEAT/MOD/PRD、现有架构与约束、Constitution Check 要求、安全/非功能约束、ADR 决策记录 |
| 输出 | `docs/design/` 下 TD/ADR（draft → in_review → effective） |
| 验收标准 | TD 模板 H2 完整，IF 登记齐全且与 API 文档可互查；对 P0 红线与 Constitution 逐项给出结论/证据；风险与备选方案明确；`doc-lint`/`trace` 0 错误；独立评审通过且由非作者 R2/R10 人类签批 |

#### 5.2.7 `sdlc-to-api`

| 字段 | 设计 |
| --- | --- |
| 名称 | `sdlc-to-api`（API 契约设计） |
| 目标 | 产出与 OpenAPI 3.1 一致的 API 文档，覆盖统一响应信封、6 位错误码、幂等、`/v1/` 路径与权限语义 |
| 职责边界 | 只写 API 契约文档与 OpenAPI；不改需求/架构/数据库设计；不得偏离统一信封与错误码规范；不得遗漏 IF 对应接口；不得自签 |
| 触发条件 | 基于 TD 的 IF 清单设计/变更 HTTP API；需要定义请求/响应/错误码/分页/幂等 |
| 依赖关系 | 依赖生效 FEAT + TD 的 `IF-*` 登记；输出供 R6 实现、R7 契约测试、前端联调；作者 R3，签批 R2/R3 |
| 执行方式 | R3 手动启动；Agent 生成 API 文档 + `.openapi.yaml` 并运行 OpenAPI/一致性检查；独立评审后非作者 R3/R2 签批 |
| 适用阶段 | G2（有接口时条件必做） |
| 优先级 | P1 |
| 输入 | 生效 FEAT、TD 与 IF 登记、`api-doc-template.md`、OpenAPI 3.1 规范、统一响应/错误码/幂等约定、权限与鉴权要求 |
| 输出 | `docs/design/` 下 API 文档与配套 `.openapi.yaml`；生效 API 契约 |
| 验收标准 | OpenAPI 与 Markdown 一致（契约匹配）；每个接口可映射到 TD IF；统一信封、6 位错误码、路径版本、幂等要求满足；`doc-lint --openapi`/`trace` 0 错误；独立评审通过且非作者 R3/R2 人类签批 |

#### 5.2.8 `sdlc-to-database`

| 字段 | 设计 |
| --- | --- |
| 名称 | `sdlc-to-database`（数据库设计） |
| 目标 | 产出 MySQL 数据库设计，明确表/字段/类型/约束/索引/逻辑删除/事务边界/容量与回滚方案 |
| 职责边界 | 只写数据库设计文档；不改 API/需求；不得使用 `t_`/`tb_` 等违规表前缀；逻辑删除必须 `is_deleted + delete_token`，唯一索引包含 `delete_token`；金额用 `BIGINT` 最小货币单位；不得写明文密钥；不得自签 |
| 触发条件 | 基于 TD/数据模型设计表结构、字典、索引或迁移方案 |
| 依赖关系 | 依赖生效 TD 的数据模型与 FEAT 数据要求；输出供实现、测试数据准备、运维容量/备份；作者 R4，签批 R2/R4 |
| 执行方式 | R4 手动启动；Agent 起草并运行数据库规范检查；独立评审后非作者 R4/R2 签批 |
| 适用阶段 | G2（涉及持久化时条件必做） |
| 优先级 | P1 |
| 输入 | 生效 TD 数据模型、FEAT 数据/合规要求、MySQL 版本与约束、容量/性能/归档与保留策略 |
| 输出 | `docs/design/` 下 DB 设计文档（含表结构、索引、迁移与回滚说明） |
| 验收标准 | 命名/类型/精度/索引/逻辑删除规范全部通过；迁移与回滚可执行；并发与慢查询风险有评估；`doc-lint`/`trace` 0 错误；独立评审通过且非作者 R4/R2 人类签批 |

#### 5.2.9 `sdlc-to-uiux`

| 字段 | 设计 |
| --- | --- |
| 名称 | `sdlc-to-uiux`（UI/UX 规格设计） |
| 目标 | 产出可交付给前端与测试的 UI/UX 规格：信息架构、页面/流程、交互与视觉标注、文案与字段映射、完整状态覆盖 |
| 职责边界 | 只写 UI/UX 规格；不产出高保真原型文件/图片；不改 API/DB；必须覆盖加载、空态、异常、无权限、长文本等 10 个状态，不得用破折号敷衍；不得遗漏敏感字段掩码；不得自签 |
| 触发条件 | 基于生效 FEAT 新增/修改页面或交互；补齐 10 状态与文案映射；前后端联调前明确 UI 约束 |
| 依赖关系 | 依赖生效 FEAT（必要时参考 API 错误语义与 TD）；输出供 R6 实现、R7 验收；作者 R5，签批 R1/R5 |
| 执行方式 | R5 手动启动；Agent 按模板起草并检查状态覆盖/文案/敏感字段；独立评审后非作者 R5/R1 签批 |
| 适用阶段 | G2（有 UI/UX 变更时条件必做） |
| 优先级 | P1 |
| 输入 | 生效 FEAT、UI 规范与模板、API 错误码/权限语义、脱敏与合规要求、页面文案 |
| 输出 | `docs/design/` 下 UIUX 规格文档 |
| 验收标准 | 10 状态逐项有实质内容；文案与 API 错误语义一致，不暴露堆栈/SQL；字段命名映射清晰；敏感字段掩码明确；`doc-lint`/`trace` 0 错误；独立评审通过且非作者 R5/R1 人类签批 |

#### 5.2.10 `sdlc-to-tasks`

| 字段 | 设计 |
| --- | --- |
| 名称 | `sdlc-to-tasks`（任务拆解与任务包） |
| 目标 | 将生效需求/设计拆成可独立交付、垂直闭环的 TASK 任务包，定义双声明 `write_scope`、`blocked_by`、生成区与上下文切片 |
| 职责边界 | 只写任务包并生成 docpack 切片；不改上游文档；不手改生成区；不在任务包内写实现代码；不伪造上游章节引用或依赖；不得自签 |
| 触发条件 | 进入 G3 拆解开发任务；新增/调整 TASK；上游文档更新后刷新任务包切片 |
| 依赖关系 | 依赖生效 FEAT/MOD/PRD 与 TD/API/DB 等设计文档；输出 TASK 与 docpack 供 G4/G5 实现与 TDD；作者 R6，签批 R2/R6 |
| 执行方式 | R6 手动启动；Agent 起草并运行 `docpack build/refresh/verify`、`doc-lint/trace`；独立评审后非作者 R6/R2 人类签批 |
| 适用阶段 | G3 |
| 优先级 | P0 |
| 输入 | 生效上游文档、任务包模板、角色与写范围规则、依赖关系、分支命名规则、测试与验收要求 |
| 输出 | `docs/tasks/<域>/<特性>/<域>-task-<NN>-<NN>-<主题>.md`（如 `docs/tasks/auth-task-02-01-freeze.md`，draft → effective）及生成的任务上下文切片 |
| 验收标准 | 10 个固定 H2 完整且无空节；`write_scope` 双声明一致、非空且最小化；`blocked_by` 有效且无循环；垂直闭环、可独立验收；§2 需读章节与生成区一致（切片集合匹配）；`docpack verify`、`doc-lint`、`trace` 均 0 错误；独立评审通过且非作者 R6/R2 人类签批 |

#### 5.2.11 `sdlc-implement`

| 字段 | 设计 |
| --- | --- |
| 名称 | `sdlc-implement`（按任务包实现与交付说明） |
| 目标 | 在有效 TASK 与权限边界内完成编码/修复、自检、证据留存，并产出 DELIVERY 交付说明，准备独立代码评审与人类批准 |
| 职责边界 | 只能改 TASK `write_scope` 内代码与测试；不得改需求/设计基线绕过 CR；不得修改受保护路径；不得跳过前置门禁或删除证据；不得自审通过/自签 |
| 触发条件 | 已有允许编码的有效 TASK；准备实现/修复并交付；需要生成 DELIVERY、分支与范围门禁检查 |
| 依赖关系 | 依赖 TASK 生效、docpack verify、有效 Run Lease、无未结清 CR、允许分支与命令策略；输出代码/测试/DELIVERY/JUnit 证据；下游为 G5 评审与 G6 测试执行 |
| 执行方式 | R6 手动启动（必须指定 TASK）；Agent 通过 `sdlc-test-driven-development` 编码并自动执行 `exec preflight/scope/branch/upstream/command`、`converge`、评审闭环；人类做最终 MR 批准 |
| 适用阶段 | G4（开工授权）/ G5（实现与代码评审） |
| 优先级 | P0 |
| 输入 | 生效 TASK 与切片、Run Lease、代码库、分支（`feat/<域>/TASK-<模块>-<域>-<序号>[-slug]` 或 `fix/...`）、允许命令/受保护路径策略、CR 状态 |
| 输出 | 代码与测试变更、提交记录、JUnit 证据、`docs/tasks/` 下 DELIVERY 交付说明、REVIEW 记录 |
| 验收标准 | `exec preflight/all` 通过；分支与改动范围合规；TDD 真实失败→通过；DELIVERY 模板/证据完整；`converge` 无未闭环项；双轴（`spec_compliance` 与 `code_quality`）独立评审通过；`review-card` 后由非作者人类完成终审卡离线签名（`review-card-payload → 离线签名 → review-card-sign`）并完成 MR 批准；G5 门通过 |

#### 5.2.12 `sdlc-to-testing`

| 字段 | 设计 |
| --- | --- |
| 名称 | `sdlc-to-testing`（测试设计与用例） |
| 目标 | 产出 TP 与 TC，覆盖核心 AC 的正常、边界、无权限、并发/安全场景，形成可执行、可追踪、可复核的测试设计 |
| 职责边界 | 只做测试计划与用例设计；不执行测试、不产出 TR/BUG（由 `sdlc-test-execution` 负责）；不擅自降低 AC 覆盖；不编造 AC/接口；不写真实 PII/密钥 |
| 触发条件 | 进入 G3 设计测试；基于 FEAT/AC 与 TD/API 生成/修订 TP/TC；需要明确测试环境、数据与准入准出 |
| 依赖关系 | 依赖生效 FEAT（FR/AC）、TD/API 设计；输出供 `sdlc-test-execution` 执行与 `trace` 追溯；作者 R7，TP 由 R7/R10 任一非作者签发（双签为组织可选） |
| 执行方式 | R7 手动启动；Agent 按模板起草并核验 AC 映射，`doc-lint/trace` 自动执行；独立评审；TP 由非作者 R7/R10 签批，TC 经编排评审与人类签名终审卡（`review-card-payload`/`review-card-sign`）后锁定 reviewed |
| 适用阶段 | G3 |
| 优先级 | P1 |
| 输入 | 生效 FEAT/FR/AC、TD/API 契约、风险清单、测试环境与数据约束、测试计划/用例模板 |
| 输出 | `docs/testing/` 下 TP（draft → effective）与 TC（reviewed 锁定，永不 effective） |
| 验收标准 | 每条核心 AC 至少覆盖正常/边界/无权限/并发（按适用性）；无孤立/幽灵 AC；TC 与 TP、AC 双向可追溯；不出现真实 PII/密钥；`doc-lint`/`trace` 0 错误；独立评审通过；TP 由非作者 R7/R10 人类签批；TC 完成非作者人类签名终审卡后锁定 `reviewed`（严格模式 G3（TC）/lint（TC/BUG）/docpack（引用 TC）校验签名链），永不 `effective` |

#### 5.2.13 `sdlc-test-execution`

| 字段 | 设计 |
| --- | --- |
| 名称 | `sdlc-test-execution`（测试执行、测试报告与缺陷登记） |
| 目标 | 基于锁定 TC 执行真实测试，生成 JUnit 证据与 TR 测试报告，登记 BUG 并追踪逃逸/根因与门禁改进闭环 |
| 职责边界 | 只做测试执行、证据与 TR/BUG；不修改 TC 以迁就结果；不伪造 JUnit/CI 来源；不关闭无归因或缺少 `gate_improvement_ref` 的逃逸 BUG；不代替人类签批 TR |
| 触发条件 | TC 已 reviewed 锁定、实现与测试环境就绪；需要执行验收/回归并出具 TR；发现缺陷需登记 BUG |
| 依赖关系 | 依赖 TC、可运行实现、真实 JUnit XML（含 commit/CI 来源）；输出 TR/BUG 供 G6 准出、发布与 CR；作者 R7，TR 由 R7/R10 任一非作者签发（双签为组织可选）；BUG 不走 approve（编排评审可用非必须） |
| 执行方式 | R7 手动启动；Agent/测试执行器运行测试并保存证据，自动执行 `trace --junit --commit --require-provenance --require-ci` 与 `doc-lint/trace`；独立评审后 TR 由非作者 R7/R10 签批 |
| 适用阶段 | G6 |
| 优先级 | P0 |
| 输入 | TC（reviewed）、测试环境/数据、实现版本、真实 JUnit XML、CI/commit 信息、缺陷与逃逸信息 |
| 输出 | `docs/testing/` 下 TR（effective）与 BUG 登记；JUnit 证据归档 `.sdlc/evidence/`；归因/门禁改进记录 |
| 验收标准 | JUnit 结果 0 failure/0 error 且 provenance 字段完整并与 commit 一致（XML 自报字段校验，非密码学证明，真实性由 CI/MR 人工核验）；TR 结论为通过且模板/证据完整；每条核心 AC 有执行证据；BUG 修复含回归；逃逸 BUG 具备三项归因字段且 48 小时内给出 `gate_improvement_ref`；`doc-lint`/`trace` 0 错误；独立评审通过且非作者 R7/R10 人类签批；G6 门通过 |

#### 5.2.14 `sdlc-to-release`

| 字段 | 设计 |
| --- | --- |
| 名称 | `sdlc-to-release`（发布计划与迭代计划） |
| 目标 | 产出可执行的 RELEASE 发布计划（R8）与 ITER 迭代计划（R10），核对测试结论、CR 闭环、追溯矩阵、灰度与回滚预案 |
| 职责边界 | 只做发布计划/迭代计划；不修改 TR、不替代 RUNBOOK、不豁免未结清 CR 或未通过测试；不得忽略不可逆 DDL 的前向修复与回滚；不得自签 |
| 触发条件 | G6 测试准出通过后编制发布计划；版本/迭代需要计划与范围确认；执行 `pre-release` 检查 |
| 依赖关系 | 依赖生效且结论通过的 TR、ITER、追溯矩阵与 CR 状态；输出 RELEASE/ITER 供 G7、`sdlc-to-operations` 与发布执行；作者 R8（RELEASE）/R10（ITER），签批 R8/R10 |
| 执行方式 | R8 手动启动 `--output release`，R10 手动启动 `--output iter`；Agent 起草并运行 `pre-release`/`doc-lint`/`trace`；独立评审后非作者 R8/R10 人类签批 |
| 适用阶段 | G7 |
| 优先级 | P0 |
| 输入 | 生效 TR（`releaseConclusion=通过`）、ITER、追溯矩阵、CR 关闭状态、部署/灰度/回滚/监控方案、发布窗口与责任人 |
| 输出 | `docs/project/` 下 RELEASE 发布计划与 ITER 迭代计划 |
| 验收标准 | `pre-release` 0 错误；TR 准出通过且无未结清阻断 CR；追溯矩阵 17 项全部满足/合理 N/A；发布步骤、验证、回滚触发/负责人、不可逆变更前向修复齐全；`doc-lint`/`trace` 0 错误；独立评审通过；非作者 R8/R10 人类签批（发布建议双人确认） |

#### 5.2.15 `sdlc-to-operations`

| 字段 | 设计 |
| --- | --- |
| 名称 | `sdlc-to-operations`（运维手册、事故复盘与安全文档） |
| 目标 | 产出可执行的 RUNBOOK、INCIDENT 复盘与 SECURITY 安全/合规文档，明确告警、处置、升级、回滚与安全隔离要求 |
| 职责边界 | 只写运维/安全文档；不改发布计划/测试报告；不得写入真实密码、Token、私钥、完整连接串等敏感信息；高风险操作必须有审批、回滚与双人复核说明；不得自签 |
| 触发条件 | G7 需要运维就绪 RUNBOOK；发生故障后写 INCIDENT；涉及安全/等保/权限/数据合规需写 SECURITY；运维流程变更 |
| 依赖关系 | 依赖 RELEASE（发布方案）、TD 的 NFR/安全约束、SECURITY 依赖 TD；输出供 G7/G8、值守与安全审计；作者 R9，由 R9/R10 任一非作者签发（双签为组织可选） |
| 执行方式 | R9 手动启动；Agent 起草并运行敏感信息扫描/文档检查；独立评审后非作者 R9/R10 人类签批 |
| 适用阶段 | G7（RUNBOOK 就绪）/ G8 及运维期（INCIDENT/SECURITY） |
| 优先级 | P1 |
| 输入 | 生效 RELEASE、TD 安全/NFR、部署拓扑与监控告警信息、事故时间线/证据、安全合规与权限要求 |
| 输出 | `docs/operations/` 下 RUNBOOK、INCIDENT、SECURITY |
| 验收标准 | RUNBOOK 含监控指标、告警阈值、处置步骤、升级路径、回滚/验证与责任角色；无真实密钥/密码/Token；MCP/工具隔离要求明确；事故复盘具备时间线、根因、改进项与责任人；`doc-lint`（含安全扫描）0 错误；独立评审通过且非作者 R9/R10 人类签批 |

#### 5.2.16 `sdlc-change-request`

| 字段 | 设计 |
| --- | --- |
| 名称 | `sdlc-change-request`（受控变更请求） |
| 目标 | 对已生效或评审中基线文档的变更进行登记、影响分析、审批/确认、迁移关闭与门禁改进，防止未受控修改 |
| 职责边界 | 只管理 CR 与变更闭环；不得绕过 CR 直接改基线；不得重复提交已有 CR；不得在未落盘/验证时标记 `已完成`；不得伪造确认；上游逃逸必须做归因与 48 小时门禁改进 |
| 触发条件 | 已生效/评审中文档需要变更；上游变化导致下游失效；测试/生产发现逃逸或范围变化；`exec cr` 报告未结清阻断 |
| 依赖关系 | 依赖被变更文档；影响分析关联下游文档/TASK/TC；CR 关闭前阻断 `exec`（`EXEC-CR-GATE`）；任意 R1–R10 可发起，独立评审 |
| 执行方式 | 任意角色手动启动（以发起人角色 `context build`）；Agent 起草并运行 `doc-lint`、`exec cr`、影响检查；独立评审；完成后确认由授权人类执行 |
| 适用阶段 | 全阶段（基线生效后；尤其 G1–G7） |
| 优先级 | P1 |
| 输入 | 目标文档/章节、发起角色/姓名/时间/期望完成时间、问题/影响/建议、上游影响与逃逸证据 |
| 输出 | `docs/00-governance/changes/CR-YYYYMMDD-NNN.md`；结论状态流转、关闭落盘证据与关联更新 |
| 验收标准 | 模板完整、结论枚举合法（`待评审/处理中/已接受待迁移/已完成/已拒绝`）且确认态清晰；影响分析与关联文档更新完整；关闭有可核验落盘/验证证据；逃逸具备三项归因 + `gate_improvement_ref`；`doc-lint` 0 错误；独立评审通过；未结清时 `exec` 正确阻断 |

---

## 6. 脚本与工具详细设计

### 6.1 项目内运行时脚本（kit 与根安装脚本）

| 脚本/入口 | 目标与职责边界 | 触发与执行方式 | 阶段/优先级 | 输入 | 输出与去向 | 验收标准 |
| --- | --- | --- | --- | --- | --- | --- |
| `install.ps1`（仓库根） | 安装 16 个技能到 `~/.agents/skills`；不写业务文档；只移除哈希匹配的旧无前缀技能 | 人类手动运行；`-Target` 指定目录、`-Check` 只读差异、`-Force` 先备份到 `.sdlc-backup/<时间戳>` | G0 / P0 | 仓库技能目录、目标目录 | 目标技能目录、安装记录、备份目录 | 安装后 `install.ps1 -Check` 退出码 0；无未备份覆盖 |
| `sdlc-install/scripts/install-kit.ps1` | 初始化/检查/升级项目治理基座与 kit；管理 `managed/replace/living/seed` 策略；不覆盖未标记业务文件 | 人类启动，`-Action init\|upgrade\|check`（默认 `check`）、`-ProjectRoot`、`-BackupConflicts`、`-ApplyMigration`（破坏性需显式）、`-Json`；自动脚本 | G0 / P0 | kit 源、项目根、现有文件/哈希 | `docs/00-governance/`、`.sdlc/*.yaml` 种子、备份、JSON 报告 | 退出码 0；`check` 无漂移；`managed` 仅换标记块；`living` 永不覆盖；冲突有备份；退出码 3 需人类确认 |
| `docs/00-governance/scripts/sdlc-gate.cjs` | 确定性门禁主程序（自包含单文件，约 1.9MB / 1,899,673 bytes）；唯一业务规则执行引擎 | 由 Agent 在技能步骤、Git 钩子或 CI 自动执行；人类可手动排障；退出码 0/1/2/3 | 全阶段 / P0 | 项目文件、`.sdlc/` 配置、YAML/JSON、JUnit XML | 标准输出/JSON 报告、文档、REVIEW、审计/证据/租约 | 同一输入结果确定；错误码语义正确；不绕过权限/评审/哈希校验 |
| `docs/00-governance/scripts/sdlc-context.cjs` | `sdlc-gate context` 的兼容薄包装，自动定位主程序与项目根 | 自动/手动 | 全阶段 / P0 | 同 `context build/complete` | 上下文/Lease | 与主 CLI 行为一致，退出码透传 |
| `docpack.ps1` | `docpack build/refresh/verify` 的薄包装，不实现独立逻辑 | 技能与 Agent 自动调用 | G3–G5 / P0 | TASK 与上游文档 | 切片/校验输出 | 与 `sdlc-gate docpack` 一致，退出码透传 |
| `doc-lint.ps1` | 文档结构/模板/可读性/安全扫描入口的薄包装 | Agent/CI 自动执行 | 全阶段 / P0 | 文档路径与选项 | 诊断结果/退出码 | 与 `sdlc-gate lint` 一致 |
| `check-traceability.ps1` | 追溯与孤立项/矩阵检查包装 | Agent/CI 自动执行 | G1–G8 / P0 | 文档与追溯关系 | 追溯检查输出 | 与 `sdlc-gate trace` 一致 |
| `check-req-layering.ps1` | 需求分层/实现泄漏检查包装（REQ-LAYERING-AST） | Agent/CI 自动执行 | G1/G3 / P1 | 需求文档 | 分层检查输出 | 与 `lint` 对应规则一致 |
| `doc-inventory.ps1` | 文档清单/索引一致性检查包装 | Agent/CI 自动执行 | 全阶段 / P2 | 文档树 | 清单结果 | 与 `sdlc-gate inventory` 一致 |
| `sync-standards.ps1` | 项目标准与套件标准同步包装 | 维护/R10 执行 | 升级/治理 / P2 | 套件标准、项目治理目录 | 同步结果 | 与 `sdlc-gate sync-standards` 一致 |
| `build-dependency-index.ps1` | 文档依赖索引构建包装 | Agent/治理自动执行 | G2–G8 / P2 | 文档及引用 | 依赖索引 | 与 `sdlc-gate dependency-index` 一致 |
| `scripts/install-role-bundle.ps1` | 按 `permissions.json` 生成角色最小技能包；不授予额外技能 | 人类手动；`-Role -TargetDir -List -DryRun` | G0 / P1 | 角色 ID、目标目录、权限契约 | `skills/` + `role-bundle.json` | 仅复制该角色允许技能；越权技能不存在；`-DryRun` 不写盘 |

### 6.2 `sdlc-gate.cjs` 子命令功能与执行边界

| 子命令/分组 | 目标 | 触发条件 | 关键输入 | 输出与验收 |
| --- | --- | --- | --- | --- |
| `context build` | 校验角色-技能-输出类型并签发 Run Lease；越权零写盘 | 每次技能启动前 | `--skill --role --actor [--output --feature --task]`（新建 TASK 不传 `--task`，用 `--feature`/省略；`--task` 仅修订已有 TASK） | `.sdlc/runs/run-*.yaml`；无权限返回 `ROLE-UNAUTHORIZED-SKILL` |
| `context complete` | 完成/撤销 Run Lease（写审计指纹；completed 租约不可改回 active）；G5 要求至少一个已完成的 R6 实现租约 | 任务结束 / G5 收口 | `--run <Run Lease id> [--status completed\|revoked] [--artifact <证据路径>]` | `.sdlc/runs/run-*.yaml` 状态与审计事件 |
| `lint` | 模板结构、可读性结构/语义、需求分层、安全/密钥、OpenAPI 一致性检查 | 文档起草/修改后、提交前、CI | 文档路径、`--all`、`--openapi` 等 | 诊断列表与退出码；0 错误方可进入评审 |
| `trace` / `matrix` | 追溯链与 17 项矩阵校验、JUnit 证据与 AC/commit/CI 来源核验（`lint --junit` 值缺值 exit 2；单独传 `--commit` 也按默认 `requireCi=true` 校验 provenance，缺 ci/错 commit 报 `TRACE-*`；JUnit 解析引号感知，testsuite/property 属性值内合法 `>`/`<` 不误拒；failure/error/skipped 按 local-name（最后一个 `:` 之后）识别，任意数量/前导冒号 QName 前缀如 `<j:failure>`/`<a:b:failure>`/`<:skipped>` 同样拒；`lint --junit` 与 `inspectJunitEvidence` 共用原始 XML 词法/良构扫描+实际 testcase 校验（不先全局删标签再拼接；注释/CDATA/处理指令 PI/DOCTYPE 仅合法位置跳过，标签内/属性内插入即拒、split-tag/非法构造 fail-closed；DOCTYPE 仅 prolog 根前一次且支持 `[ ... ]` 内部子集；PI 伪 testcase 不计有效、CDATA/注释/PI 文本中 `<failure>` 不误报；注释/CDATA/PI/属性伪 testcase、未闭合、空 suite 不列 valid）；`--all`：`check --all`/`trace --all`/`matrix --all` 含 exec，`lint --all` 仅 lint+trace，exec 由 `exec preflight` 独立执行） | 文档完成、测试执行后、阶段门/发布前 | 文档、`--junit`、`--commit`、`--require-provenance`、`--require-ci` | 追溯/矩阵通过；JUnit 0 failure/error 且 provenance 字段一致（XML 自报，非密码学证明）；`stage-check G5/G6` 只扫描 `.sdlc/evidence/*.xml` |
| `docpack build\|refresh\|verify` | 由 TASK 从上游生成/刷新/校验确定性上下文切片；非外部引用统一权威解析：`引用的文档`（路径型/code型）/`定位`/link 若同时给出须全部指向同一 `ctx.docs` 受治理文档，不匹配/非受治理文件/伪造编号/未 `reviewed` TC fail-closed（切片只来自真实受治理文档，不得嵌入伪造内容；build/verify/lint 同口径）；上游状态一般须 `effective`，TC 引用须 `reviewed`/`locked`（严格模式校验人类签名终审卡链、永不 `effective`；显式 legacy 仅对 TC/BUG 上游按历史状态兼容不验签），仅精确匹配的例外补偿 TASK 对其 target 豁免 `effective`，BUG 等非签发按契约状态；TC 编号空/`—` 定位按编号回退（编号须真实存在于目标 TC 且大小写无关，显式定位不匹配仍拒） | G3 建包；上游更新后刷新；G4 前校验 | TASK、上游文档、docpack 配置 | 生成区与上游一致；手改或上游变化触发失败 |
| `exec cr\|branch\|scope\|upstream\|preflight\|command\|all` | 实现前授权与执行约束：CR 阻断、分支名、改动范围、上游生效/切片、Lease/环境、命令白名单；`exec command --task <TASK> --command <命令>` 校验命令策略；路径保留 Git `-z` 原始字节（不 trim 首尾空白/不去引号）；CLI `--files`/`--path`/`--paths` 仅按逗号拆分不 trim 保留真实首尾空白（不能以首尾空白/控制字符或大小写变体绕过）且写域/受保护/工具产物匹配大小写不敏感；`converge` 同步保留真实路径与原始 `--files` 空白；`--base` 必须先解析为合法 commit（拒绝以 `-` 开头的选项注入/非法值，fail-closed，仅解析后的 hash 传给 git diff）；`check-diff --base` 即使配 `--files` 也先校验 base，`check-diff` 用 `-z` 原样解析支持非 ASCII/空白 docs 路径；非 git/无法读取 git status 即使传 `--files`/`--base` 也 fail-closed | G4 preflight、每次提交/评审前、CI | TASK、分支/diff、Lease、策略、命令记录 | 全部 pass；越界/CR 未结清/无 Lease/禁用命令 fail-closed |
| `review-self` | 作者自检并产出结构化 self-review 结果 | 交付物完成后、独立评审前 | 目标文件、角色、作者 run | 自检记录；明确不能替代独立评审 |
| `review-prepare` | 固化目标哈希快照并生成独立评审请求；按 Runner 能力自动派发或返回 `prompt_only` | 自检通过后 | 目标、技能、角色、run | `.sdlc/reviews/<code>/` 快照/`prompt-rN.md`/请求；能力未验证则 `awaiting_independent_review` |
| `review-dispatch-plan` | 给出当前项目可用的评审派发方案（自动或人工） | 评审准备/排障 | runners 配置与能力 | 派发步骤/命令；不得声称未验证 Runner 可自动 |
| `review-submit` | 校验 Critic 隔离声明、哈希、轮次与双轴结论，接收评审结果 | Critic 返回 JSON 后 | 目标、Critic 结果文件、角色 | 写入 REVIEW/评审状态；`REVIEWER-ISOLATION-UNVERIFIED`/`REVIEW-RESULT-STALE`/`REVIEW-ROUND-LIMIT` 正确拦截 |
| `review-status` | 查询当前目标评审状态与轮次（返回 `next_action`、`human_signature_valid` 等；accepted 未生成卡：签发型 `human_final_review_and_approve`、非签发型 `generate_review_card`） | 任何评审节点 | 目标 | 状态/待办/轮次；`human_final_review_and_approve`/`generate_review_card`/`sign_review_card`/`human_sign_or_reject`/`human_mr_review_and_merge`/`completed`/`mr_review_and_merge`/`cr_closure`/`revise_then_review_self` |
| `review-card` | 生成一页人类终审卡（目标、范围、约束、验收、风险/未决项、独立评审证据）；非签发型提示后续 `review-card-payload`/`review-card-sign`；重新生成会递增卡内 `card_generation` 并改变 `card_sha256`，使旧人类签名失效（当前状态内；本地整仓回滚仍属 R15 信任边界） | 独立评审通过后 | 目标与评审记录 | 人类可读终审卡；绑定当前目标哈希；非签发型生成后为待签状态 |
| `review-card-payload` / `review-card-sign` | 仅非签发型（DELIVERY/TC/BUG/CR）：生成 `SDLC-REVIEW-CARD-v1` 载荷（绑定 file/target_hash/card_sha256/request_id/round/prompt_sha256/result_sha256/signer/role/date）→ 非作者人类离线签名 → 验签回写 `state.human_signature`（不改变 `card_sha256`）；TC/BUG 签后才写 `status=reviewed`；失败零写盘；Agent 环境 strict/legacy 均拒绝；旧签名在重新生成卡或替换卡/链后失效 | 非签发型 `review-card` 后、MR 前 | 文档、signer、role、date、signature | `APPROVAL-AGENT-FORBIDDEN`/`APPROVAL-SIGNATURE-*`/`ROLE-SIGNER-NOT-ALLOWED`/`REVIEW-RESULT-STALE`；G5 DELIVERY 在 strict 与 legacy 均强制校验签名卡；严格模式 G3 TC/lint TC·BUG/docpack 引用 TC 校验签名卡（显式 legacy 仅 G3/lint/docpack 对 TC/BUG 上游历史状态兼容、不验签；legacy G5 仍需 actors.yaml 或 owners.yaml 登记带非占位公钥的非作者 human） |
| `approve` / `approval-payload` | 非作者人类签批/生成待签 payload；严格模式验签并拒绝 Agent 环境 | 人类最终评审通过后 | 文档、signer、签名、Lease/actor | 生效状态；作者/Agent/无权限者被拒；内容变化后旧签失效 |
| `stage-check --phase Gx` | 校验阶段门出口条件 | G0–G8 每次阶段切换前 | 阶段、文档、Lease、证据、配置 | 通过/缺失项/退出码；未满足不得进入下一阶段 |
| `handoff create\|verify` | 创建/校验阶段交接快照并检测 stale | 阶段门通过后、下游开始前 | `from/to/task/inputs`、策略 | `.sdlc/handoffs/` 记录；哈希变化即 stale |
| `converge` | 汇总目标待整改项、评审发现与证据，判断是否闭环 | 评审整改后、交付前 | 目标与 findings | 闭环/未闭环清单；未闭环阻断 G5 |
| `metrics` / `rework` / `rework-baseline` / `reflow` | 计算返工指标、记录基线、检测上游变更引发的重流 | G6/G8 与治理、变更后 | 审计/评审/证据/工作量数据 | 指标报告；无可靠基线/样本不足时 `claimedRework100xSupported=false` |
| `exception` / `exception-payload` / `audit verify\|export\|push` | 例外登记（`EX-YYYY-NNN`，`.sdlc/exceptions/<id>.json`，固定 `schema_version=exception/v2.1`，`SDLC-EXCEPTION-v2` 签名载荷绑定全部控制字段含补偿任务内容哈希 `compensating_task_sha256`；strict/legacy 均须登记 R10 human + 非占位公钥 + 签名；`exception create` 与 `exception-payload` 在 Agent 环境 strict/legacy 全模式拒绝且零写盘；`SDLC-EXCEPTION-v2` canonical JSON 目标键为 `target`（非 `file`））与审计链校验/导出/推送 | 需要例外时、阶段门、G8 | 例外申请（`--file --actor --expires --compensating-review --reason --id --task-code --created-at [--allow-effective]` 与 `create --signature`）/审计记录/签名 | 例外有审批、目标哈希/到期/补偿任务（`TASK-EX-NN-NN`，自动生成并通过 lint/docpack verify；文件字节哈希须等于 `compensating_task_sha256`）校验；目标变化、篡改字段或补偿任务内容变化即失效；strict 禁用 legacy `docs/00-governance/exceptions.md`（受保护，仅显式 legacy 严格校验兼容）；审计链可验证；不得用例外绕过 P0 红线 |
| `retry status\|resolve` | 记录/解决重试状态，防重复执行与盲重试 | 失败后需要重试时 | 对象与重试记录 | 每次重试可追溯；未解决不放行 |
| `runners capability` | 探测/提示 Runner 自动派发能力与配置缺口 | 配置 `runners.yaml`、评审派发前 | `.sdlc/runners.yaml` | 能力矩阵/降级提示；未验证一律不得自动派发 |
| `migrate` | 历史版本迁移/预演（当前非从 0 主链必需） | 明确升级迁移时人工触发 | 项目与目标版本 | 预演/迁移结果；不得在常规 0→1 流程中默认启用 |
| `inventory` / `dependency-index` / `sync-standards` / `pre-release` | 清单、依赖索引、标准同步、发布前综合检查 | 治理/维护/发布前自动执行 | 文档树/标准/发布材料 | 对应检查通过；发布前 0 error |

### 6.3 仓库维护与验证脚本（发布套件前必跑）

| 脚本 | 目标 | 执行方式/优先级 | 输入 | 输出 | 验收标准 |
| --- | --- | --- | --- | --- | --- |
| `tools/gate/scripts/build.mjs` | 构建 `sdlc-gate.cjs`、`sdlc-context.cjs`、`sdlc-lib` 并同步 kit bundle | 维护者/CI 自动；P0（改 gate 源码后） | `tools/gate/src` 与依赖 | `tools/gate/dist` 与 kit 内脚本 | `verify-dist-src.mjs` 证明 dist 与 src 一致，无手工漂移 |
| `tools/codegen/generate.mjs` | 由 contracts 生成模板/技能/标准（59 个产物） | 维护者/CI；`--check` 检查零漂移；P0 | `contracts/`、生成器 | 生成的模板/16 技能/标准 | 重新生成后 `git diff` 为空；禁止手改生成文件 |
| `tools/codegen/check-consistency.mjs` | 跨契约/模板/技能/文档一致性校验 | 维护者/CI；P0 | 仓库全量契约与生成物 | 一致性结果/退出码 | 0 漂移、0 冲突 |
| `scripts/verify-kit.ps1` | 校验 kit 快照与源码/发布内容一致 | 维护者/CI；P0 | kit、dist、manifest | 校验报告 | 通过（否则禁止提交 kit 变更） |
| `scripts/verify-dist-src.mjs` | 校验构建产物与 TypeScript 源码一致 | 维护者/CI；P0 | `src` 与 `dist` | 报告 | 0 差异 |
| `scripts/verify-supply-chain.mjs` | 校验版本/供应链/发布清单一致性（pack、kit、lock、tag 约定等） | 维护者/CI；P0（发布前） | 版本文件、manifest、依赖锁 | 报告 | 0 错误；版本不漂移 |
| `scripts/test-pack.ps1` | 运行套件完整测试入口（契约/单元/E2E/v2.1 等） | 维护者/CI；P0 | 测试代码 | 测试结果 | 全部通过，无跳过造假 |
| `evals/run-golden-eval.mjs` | 运行 golden 场景回归基线 | 维护者/CI；P0/P1 | `evals/golden` 数据集 | 评测报告 | 基线全部通过（当前基线 14/14） |
| `evals/run-v21-eval.mjs` | 运行 v2.1 角色/评审/可读性/规则评测 | 维护者/CI；P0 | `evals/` 数据 | 评测报告 | 全部通过（当前基线 17/17） |
| `scripts/run-full-flow-sim.mjs` | 端到端模拟 G0–G8 全流程（当前 82 断言） | 维护者/CI/发布前；P0 | 模拟项目与契约 | `evals/reports/full-flow-audit.json` | 全断言通过，覆盖角色越权、阶段门、评审、返工等 |
| `scripts/run-simulated-evals.mjs` | 基于模拟项目的综合评测与行为回归 | 维护者/CI；P1 | 模拟场景配置 | 评测报告 | 通过且无新回归 |
| `scripts/run-pilot-converge-closure.mjs` | 验证 pilot 场景下 converge 闭环与整改流程 | 维护者/CI；P1 | pilot 数据 | 报告 | 闭环成立；未闭环被拦截 |
| `scripts/run-runner-equivalence.mjs` | 验证不同 Runner/工具接入下的等价行为与降级路径 | 维护者/CI；P1 | Runner 夹具 | 报告 | 自动/prompt_only 路径一致，不误放行 |
| `scripts/collect-readability-pilot.mjs` | 收集可读性 pilot 数据，评估 RD 规则与人工评审成本 | 维护者/R10；P2 | 文档样本与评分 | 可读性报告 | 数据来源真实、可复算；不伪造语义分 |
| `scripts/rehearse-v3-migration.mjs` | 预演 v2.1→v3.0 迁移与回退 | 维护者；P2 | 迁移夹具 | 预演报告 | 幂等/可回退/不破坏基座；当前从 0 项目无需执行 |
| `examples/0to1-demo/run-demo.mjs` | 工具无关 0→1 演示：角色越权拒绝、阶段门、评审、converge、返工指标、迁移预演 | 培训/验收演示；P1 | 示例配置 | 演示项目与结果 | 全流程演示可复现，通过所有断言 |

> 配置与流程脚本：`.github/workflows/ci.yml` 在 `push`、`pull_request`、`workflow_dispatch` 时自动执行类型检查、构建、kit/合同/供应链校验、L1–L4 测试与变异测试（≥98% 总体、100% P0）。项目自身 CI 的最低接入要求见 §7 与 §9.2 `[待确认 Q-03]`。

---

## 7. 软件研发全流程使用说明（G0–G8）

### 7.1 全流程执行总则

1. **每个交付物只需一次人类启动**：每个技能由对应人类角色发起，Agent 第一条命令必须执行 `context build` 获得有效 Run Lease；无权限/无上下文/无明确任务对象时停止并说明原因，不得“先做后补”。
2. **方法类能力默认内联，不单独占一次人工流程**：`clarify=true` 的 7 个技能（需求、技术方案、API、数据库、UIUX、任务包、测试设计）在新建/实质修订前由 Agent 自动加载 grilling 提问法并分轮澄清；`sdlc-implement` 在当次 Run Lease 内自动执行 TDD（红→绿→重构）。人类不需要先手动启动 `sdlc-grilling` 或 `sdlc-test-driven-development` 再启动目标技能；独立启动这两个技能仅用于纯访谈/纯 TDD 复现或用户显式要求。内联不另签 Lease、不跨角色、不取消人类对阻塞性业务决策的确认。
3. **执行顺序**：严格按 G0 → G1 → G2 → G3 → G4 → G5（每个 TASK）→ G6 → G7 → G8；同一阶段内先做 P0 主链项，再做 P1 条件项；条件项若不适用须在评审/阶段记录中写明理由。
4. **文档交付顺序**：upstream 按契约生效/锁定后再写 downstream（签发类 `effective`；TC 为 `reviewed`/`locked` 且严格模式人类签名链、永不 `effective`；仅精确匹配例外补偿 TASK 对 target 豁免 `effective`；BUG 等非签发按契约状态）；下游文档头部 `upstream` 必须引用真实生效文档 ID/路径；上游任何变化必须通过 CR/重流/刷新使下游重新校验。
5. **评审闭环**：需签发的 16 类文档经过：作者 `review-self` → 独立 Critic（自动或人工新会话）→ `review-submit` → `review-card` → 非作者人类 `approve`。非签发类型不走 `approve`：`review-submit accept` 后先为 `independent_review_passed`，须由非作者人类完成 `review-card → review-card-payload → 离线签名 → review-card-sign`（`SDLC-REVIEW-CARD-v1` 载荷；Agent 环境拒绝、失败零写盘）；`DELIVERY` 签后随代码 MR 合入；`TC`/`BUG` 仅在 `review-card-sign` 成功后锁定 `reviewed`（`TC` 永不 `effective`）；`CR` 签后进入 `cr_closure`（不改 status）；重新生成 `review-card` 会递增 `card_generation` 并改变 `card_sha256`，使旧人类签名失效。G5 DELIVERY 在 strict 与 legacy 均强制校验有效人类签名终审卡链（手改 reviewed 被拒；legacy 项目仍需 `.sdlc/actors.yaml` 或 legacy `.sdlc/owners.yaml` 登记带非占位 `public_key` 的非作者 human）；严格模式 G3（TC）/lint（TC/BUG）/docpack（引用 TC）校验有效人类签名终审卡链；显式 legacy（`strict:false`+`strict_reason`）仅 G3/lint/docpack 对 TC/BUG 上游按历史状态兼容、不做机器验签。评审失败按 findings 整改并重评（Agent 自动循环）；最多 3 轮，超限升级至 R10/技术负责人裁决。
6. **自动与手动的边界**：人类只负责必须由其决策的事项——启动对应角色技能、回答阻塞性业务问题、在 Runner 不支持自动派发时新建独立 Critic 会话、关键评审/最终签批与 Go/No-Go、角色/公钥/Constitution 等治理配置确认；其余工作（起草、编码、内联 grilling/TDD、docpack/lint/trace/exec 门禁、review 流程执行、整改重评、收敛、stage-check/handoff、证据与指标汇总）由 Agent 在权限内自动完成。配置文件与占位符（如 actors 公钥、Runner 能力）必须由人确认，不得让 Agent 自填后“已验证”。

### 7.2 G0 初始化与治理基座（进入软件研发前）

| 项 | 内容 |
| --- | --- |
| 目标 | 安装技能与 kit，建立项目 `.sdlc/` 身份、约束、评审与 Runner 配置，形成可信治理基座 |
| 人类手动执行（角色） | **R10**：只启动 `sdlc-install`（如尚未安装技能，先一次性运行 `install.ps1` 安装/更新技能包）并按 Agent 报告补填真实身份与治理决策：`.sdlc/actors.yaml`（真实人类姓名、职责、公钥、Agent Actor）、`config.yaml`、`constitution.yaml`、`runners.yaml`；确认 G0 治理基座。**不需要人工逐条敲 install/check 命令** |
| 自动执行及触发 | R10 启动后，Agent 自动执行 `context build`、`install.ps1 -Check`、`install-kit.ps1 -Action init/check`、差异/漂移说明、`stage-check --phase G0`；安装后与每次升级重复检查；G0 通过后自动 `handoff create`；CI/钩子推送前校验 |
| 先后顺序与优先级 | 1) R10 启动 `sdlc-install`（P0）→ 2) Agent 自动 `context build` + kit `init`/检查（P0）→ 3) Agent 报告需人工确认项，R10 填 `.sdlc/` 真实配置/公钥/宪法（P0）→ 4) Agent 自动复检（P1，角色包/最小权限按需）→ 5) R10 确认后 Agent 自动 `stage-check --phase G0` + handoff（P0） |
| 输入来源与格式 | 套件仓库、`contracts/`、kit 模板、组织角色名单/公钥（YAML）、项目宪法/红线与评审策略（YAML）；缺项用模板占位符，未替换 fail-closed |
| 输出内容与去向 | 技能安装目录、项目 `docs/00-governance/`、`.sdlc/{actors,config,constitution,runners}.yaml`、`.sdlc/runs/`、`.sdlc/handoffs/`；升级备份 `.sdlc-backup/<时间戳>/` |
| 门禁与人类决策 | `install-kit.ps1` 退出码 0；`stage-check --phase G0` 通过；R10 确认治理基座；未替换占位符/无真实公钥不得进入 G1 |

### 7.3 G1 需求发现与规格生效

| 项 | 内容 |
| --- | --- |
| 目标 | 将模糊业务诉求澄清并固化为可测试、可度量、分层追溯的 PRD/MOD/FEAT |
| 人类手动执行（角色） | **R1**：只启动 `sdlc-to-requirements`（无需先单独启动 `sdlc-grilling`）→ 回答 Agent 内联澄清提出的阻塞性业务问题并确认验收口径；**非作者 R1/R10**：审阅 `review-card` 后 `approve`；**R10**：治理门确认。纯探索性访谈才单独启动 `sdlc-grilling` |
| 自动执行及触发 | Agent 自动 `context build`；在 `sdlc-to-requirements` 内默认内联加载 `sdlc-grilling` 与 `references/grilling-questions.md` 分轮澄清；起草后自动 `doc-lint/trace`（含可读性/需求分层）；交付后自动 `review-self` → `review-prepare`（Runner 已认证则自动派发独立 Critic，否则返回 `prompt_only` 停下等人类派发）→ 按 findings 自动整改变更→ `review-submit` → `review-card`；人类签批后自动 `stage-check --phase G1`、`handoff create` |
| 先后顺序与优先级 | 1) R1 启动 `sdlc-to-requirements`，Agent 内联 grilling 澄清（P0，阻塞问题获答后继续）→ 2) PRD（P0）→ 3) MOD（P0）→ 4) FEAT（P0）→ 5) Agent 自动 `doc-lint/trace`（P0）→ 6) 独立评审+自动整改→人类签批（P0）→ 7) Agent 自动 `stage-check G1`+handoff 到 G2（P0） |
| 输入来源与格式 | 业务目标/访谈记录、已有系统与角色信息、模板 Markdown（`requirement-outline-template.md` 等）、YAML frontmatter；外部材料需转为可引用来源 |
| 输出内容与去向 | `docs/requirements/` 下 PRD/MOD/FEAT（draft→effective）、REVIEW（`docs/00-governance/reviews/`）、handoff（`.sdlc/handoffs/`）；生效 FEAT 作为 G2 输入 |
| 门禁与人类决策 | `doc-lint`/`trace` 0 错误；独立评审 `spec_compliance` 与 `code_quality`（文档可用证据质量语义）均 pass；非作者 R1/R10 人类签批；`stage-check --phase G1` 通过 |

### 7.4 G2 架构与契约设计

| 项 | 内容 |
| --- | --- |
| 目标 | 基于生效 FEAT 完成架构/技术方案与条件触发的 API、DB、UIUX 契约，为任务拆解提供可执行约束 |
| 人类手动执行（角色） | **R2**：只启动 `sdlc-to-tech-design` 产出 TD/ADR（无需先单独启动 `sdlc-grilling`）；**R3/R4/R5**：按 TD 的 IF/数据/界面范围各自启动 `sdlc-to-api`/`sdlc-to-database`/`sdlc-to-uiux`（不要求人类先做一遍 grilling）；**非作者签批人**：R2/R10 签 TD/ADR，R2/R3 签 API，R2/R4 签 DB，R1/R5 签 UIUX；技术负责人主持架构与契约评审 |
| 自动执行及触发 | Agent 自动 `context build`；在 7 个 `clarify=true` 技能内自动内联 grilling；自动 `doc-lint`（API 含 `--openapi`）、`trace`、评审闭环；R2 签批后 Agent 依据 TD 的 IF/设计范围生成 R3/R4/R5 的条件启动清单（角色/技能/输入/命令），由对应角色人类启动，**R2 不代其他角色签发或启动**；人类签批后自动 `stage-check --phase G2`、`handoff create` 到 G3 |
| 先后顺序与优先级 | 1) R2 启动 TD，Agent 内联 grilling 澄清（P0）→ 2) ADR（P0，重大决策时）→ 3) API（P1，有接口时必做）→ 4) DB（P1，有持久化时必做）→ 5) UIUX（P1，有界面时必做）→ 6) 各自独立评审/自动整改/非作者签批（P0）→ 7) Agent 自动 `stage-check G2` + handoff（P0） |
| 输入来源与格式 | 生效 FEAT/MOD/PRD、`.sdlc/constitution.yaml`、模板（`technical-design-template.md`、`adr-template.md`、`api-doc-template.md`、`db-design-template.md`、`uiux-spec-template.md`）、API 规范（OpenAPI 3.1 YAML）、权限/合规约束 |
| 输出内容与去向 | `docs/design/` 下 TD/ADR/API(+`.openapi.yaml`)/DB/UIUX；TD 第 7 章 IF 登记供 API/DB；生效契约供 G3 任务拆解与测试设计；REVIEW/handoff |
| 门禁与人类决策 | 各文档 `doc-lint/trace` 0 错误；OpenAPI 与 Markdown 契约匹配；TD IF 被 API 引用；独立评审双轴 pass；非作者人类签批；`pre-release` 在发布前对 TD 的矩阵检查通过；`stage-check --phase G2` 通过 |

### 7.5 G3 测试设计与任务拆解

| 项 | 内容 |
| --- | --- |
| 目标 | 把生效需求与设计转化为可执行的测试设计（TP/TC）与可实现的原子任务包（TASK + docpack） |
| 人类手动执行（角色） | **R6**：启动 `sdlc-to-tasks` 拆解 TASK 并生成 docpack（内联 grilling，无需先单独访谈）；**R7**：在 TASK 生效后启动 `sdlc-to-testing` 产出 TP/TC（内联 grilling）；**非作者签批人**：R2/R6 签 TASK，R7/R10 签 TP（TC 评审后锁定）；R7 主持测试设计门，R2/R6/R7 确认任务就绪门 |
| 自动执行及触发 | Agent 自动 `context build`（新建 TASK 用 `--feature` 或省略，不使用尚不存在的 `--task`）、内联 grilling、起草并保存 TASK 文件后 `docpack build/refresh/verify`、`doc-lint/trace`、评审闭环与自动整改；人类签批后自动 `stage-check --phase G3`、`handoff create` 到 G4；上游文档变化触发 `docpack refresh`、TASK/TP 重评 |
| 先后顺序与优先级 | 1) R6 启动 TASK，Agent 内联 grilling 并拆解（P0，读取 FEAT+TD/API/DB）→ 2) 保存 TASK 草稿后 `docpack build/verify` + TASK 独立评审/自动整改/签批（P0）→ 3) R7 启动 TP（P1，**依赖 TASK 生效**）→ 4) TC（P1，TP 生效后，锁定 reviewed）→ 5) Agent 自动 `stage-check G3` + handoff（P0） |
| 输入来源与格式 | 生效 FEAT/FR/AC、TD/API/契约、任务包/测试模板（Markdown）、`docpack` 配置（YAML/JSON）；测试数据不得含真实 PII/密钥 |
| 输出内容与去向 | `docs/testing/` 下 TP（effective）/TC（reviewed）；`docs/tasks/` 下 TASK（effective）+ 任务上下文切片；REVIEW/handoff；供 G4 `exec preflight` |
| 门禁与人类决策 | TP/TC/TASK 的 `doc-lint/trace` 0 错误；TC 无幽灵 AC、核心 AC 场景覆盖；TASK 固定 10 H2、`write_scope` 双声明一致、`blocked_by` 有效、切片匹配；独立评审 pass；非作者 R7/R10、R2/R6 人类签批；`stage-check --phase G3` 通过 |

### 7.6 G4 任务开工授权（每个 TASK）

| 项 | 内容 |
| --- | --- |
| 目标 | 在编码前验证 TASK、Run Lease、上游切片、CR、分支与命令策略，阻止无授权开工 |
| 人类手动执行（角色） | **R6**：以 TASK 为对象启动 `sdlc-implement`（准备实现）；如 preflight 报阻断，R6/R2 处理任务或依赖，涉及基线变更由发起角色走 `sdlc-change-request` |
| 自动执行及触发 | `context build` 生成 Lease（`--task TASK-...`；`sdlc-implement` 输出 `delivery`）；Agent/钩子自动执行 `sdlc-gate exec preflight --task ...` 与 `exec all`（变更集解析 rename 双侧并合并工作区/未跟踪文件，`--files` 不遮蔽其他越界/受保护改动）；失败即停，不进入编码 |
| 先后顺序与优先级 | 1) `context build`（P0）→ 2) `exec preflight`（P0）→ 3) `exec scope/branch/upstream/command` 预检（P0）→ 4) 创建合规分支（P0）→ 5) `stage-check --phase G4`（P0）→ 6) handoff G4→G5（P0） |
| 输入来源与格式 | 生效 TASK 与切片、Lease、`.sdlc/config.yaml`/编码规范/受保护路径/允许命令、CR 列表、Git 分支状态 |
| 输出内容与去向 | `.sdlc/runs/` Lease、exec 预检结果、合规分支（`feat/<域>/TASK-...` 或 `fix/...`）、handoff；供 G5 实现 |
| 门禁与人类决策 | `exec preflight/all` 全部通过；无未结清 CR（`EXEC-CR-GATE`）；分支/范围/命令合规；`stage-check --phase G4` 通过；任何失败由 R6 停止并上报阻塞，不得绕过 |

### 7.7 G5 单任务实现、TDD 与代码评审

| 项 | 内容 |
| --- | --- |
| 目标 | 在最小写范围内以 TDD 完成代码与测试，留存真实证据并完成独立代码评审与人类 MR 批准 |
| 人类手动执行（角色） | **R6**：只启动一次 `sdlc-implement`（必须指定 TASK），无需再单独启动 `sdlc-test-driven-development`；由 Agent 在同一 Run Lease 内自动按 TDD 编写测试与实现、修复评审问题、生成 DELIVERY；**代码评审角色（R2/R6 等非作者）**：作为独立 Critic 评审或审阅评审结果；**非作者人类批准人**：查看 `review-card`，对 DELIVERY 完成 `review-card-payload → 离线签名 → review-card-sign` 终审卡签名并完成 MR 批准 |
| 自动执行及触发 | Agent 自动 `context build`、内联 TDD 红-绿-重构、`exec scope/branch/upstream/command`、真实测试与 JUnit 证据（归档 `.sdlc/evidence/*.xml`，`stage-check G5/G6` 只扫描该目录）、`trace --junit`、`doc-lint`、`review-self`、`review-prepare`（自动派发或 `prompt_only`）、`review-submit`、`converge`、`review-card`、`context complete --run <IMPL_RUN_ID> --artifact <证据>`；人类签发 `review-card-payload`/`review-card-sign` 后自动 `stage-check --phase G5`、`handoff create` 到 G6；CI 在 push/MR 自动跑 lint/trace/测试 |
| 先后顺序与优先级 | 1) 内联 TDD 红→绿→重构（P0）→ 2) 真实 JUnit 保存至 `.sdlc/evidence/`（P0）→ 3) DELIVERY 草稿（P0）→ 4) 自检 + 代码门禁（P0）→ 5) 独立代码评审（P0）→ 6) 按 findings 自动整改/重评（P0）→ 7) `converge`（P0）→ 8) 人类审阅 `review-card`/MR 批准（P0）→ 9) `context complete --run <IMPL_RUN_ID>` 收口租约（P0）→ 10) Agent 自动 `stage-check G5` + handoff G6（P0） |
| 输入来源与格式 | TASK 切片、Lease、代码库与分支、允许命令/环境、测试框架与 JUnit XML、代码规范/受保护路径、CR 状态 |
| 输出内容与去向 | `write_scope` 内代码/测试、提交、JUnit 证据（`.sdlc/evidence/*.xml`）、`docs/tasks/` DELIVERY、REVIEW 记录、handoff 到 G6；未闭环 findings 进入整改队列 |
| 门禁与人类决策 | 真实 TDD 顺序；JUnit 位于 `.sdlc/evidence/*.xml`、经原始 XML 词法/良构扫描（注释/CDATA/PI/DOCTYPE 仅合法位置跳过，标签内/属性内插入或 split-tag 即拒；DOCTYPE 仅 prolog 根前一次且支持 `[ ... ]` 内部子集）且实际解析出 testcase（PI 伪 testcase 不计，CDATA/注释/PI 文本 `<failure>` 不误报）、0 failure/error（坏标签任意 QName 前缀均拒）并带 commit+ci provenance（仅 XML 自报字段，非密码学证明）；`exec`/`converge` pass（保留真实路径，首尾空白/大小写变体不得绕过）；双轴 `spec_compliance` + `code_quality` 均 pass；`review-card` 后非作者人类以 `review-card-payload → 离线签名 → review-card-sign` 签终审卡并批准；`stage-check --phase G5`（strict 与 legacy 均强制）要求 DELIVERY 完整评审链 + 人类签名终审卡（state/result/request/prompt/review-card/`state.human_signature` 与当前目标哈希一致并验签通过；legacy 项目仍需 actors.yaml 或 legacy owners.yaml 登记带非占位公钥的非作者 human）、已完成 R6 实现 Run Lease；不得出现受保护路径或范围外改动（`exec`/`converge` 保留 Git `-z` 真实路径、不 trim 首尾空白，路径匹配大小写不敏感不能以空白/大小写变体绕过，`exec --base` 仅接受合法 commit ref，非 git 即使传 `--files` 也 fail-closed） |

### 7.8 G6 集成测试与验收

| 项 | 内容 |
| --- | --- |
| 目标 | 在集成/验收环境执行锁定 TC，出具带真实 JUnit/CI 证据的 TR，登记并闭环 BUG |
| 人类手动执行（角色） | **R7**：只启动 `sdlc-test-execution` 并提供测试环境/访问权限、确认归因与改进项；Agent 执行测试、保存证据、起草 TR/BUG；**非作者 R7/R10**：独立评审通过后签批 TR；R7 主持测试准出门 |
| 自动执行及触发 | Agent/测试执行器自动运行测试命令、保存 JUnit 至 `.sdlc/evidence/*.xml` 并执行 `trace --junit --commit --require-provenance --require-ci`、起草 TR/BUG、触发评审闭环与整改；人类签批后自动 `stage-check --phase G6`（只扫描 `.sdlc/evidence/*.xml` 的 provenance JUnit）、`handoff create` G7；CI 自动校验 JUnit/commit 绑定 |
| 先后顺序与优先级 | 1) 环境/数据准备与 TC 锁定确认（P0）→ 2) 执行真实测试并存证（P0）→ 3) BUG 登记/修复/回归（P0）→ 4) TR 起草+证据汇总（P0）→ 5) 独立评审+整改+非作者签批（P0）→ 6) BUG 归因/48h 门禁改进项（P0）→ 7) `stage-check G6`+handoff G7（P0） |
| 输入来源与格式 | reviewed TC、实现提交/构建产物、测试环境、JUnit XML（含 commit/CI 来源）、BUG/逃逸信息、TR/BUG 模板 |
| 输出内容与去向 | `docs/testing/` 下 TR（effective，结论=通过）与 BUG 表、`.sdlc/evidence/` JUnit 证据、归因记录、REVIEW/handoff；供 G7 发布 |
| 门禁与人类决策 | `doc-lint/trace --junit --require-provenance --require-ci` 通过；TR 结论通过；BUG 修复有回归且逃逸归因/48h 反馈完整；独立评审 pass；非作者 R7/R10 签批；`stage-check --phase G6` 通过；任何 failure/error 阻断发布 |

### 7.9 G7 发布与运维就绪

| 项 | 内容 |
| --- | --- |
| 目标 | 形成可执行发布/迭代计划与运维手册，完成发布 Go/No-Go，确保发布与故障处置可控 |
| 人类手动执行（角色） | **R8**：只启动 `sdlc-to-release --output release`；**R10**：只启动 `sdlc-to-release --output iter`；**R9**：只启动 `sdlc-to-operations` 编写 RUNBOOK（必要时 SECURITY/INCIDENT）；Agent 起草与核对证据；**R8/R10/R9**：完成 Go/No-Go 人类评审与签批；R10 主持阶段门 |
| 自动执行及触发 | Agent 自动 `pre-release`（测试准出/追溯矩阵/CR/回滚检查）、`doc-lint/trace`、评审闭环；人类 Go/No-Go 通过后自动 `stage-check --phase G7`、`handoff create` 到 G8；CI/发布流水线在 release 标签前跑发布前检查 `[待确认 Q-03]` |
| 先后顺序与优先级 | 1) `sdlc-to-release` RELEASE（P0，依赖 TR 通过）→ 2) ITER（P0，R10）→ 3) `sdlc-to-operations` RUNBOOK（P1，发布前必须就绪）→ 4) `pre-release`（P0）→ 5) 独立评审+非作者签批（P0）→ 6) Go/No-Go 人类决策（P0）→ 7) `stage-check G7`+handoff（P0） |
| 输入来源与格式 | 生效 TR（通过）、追溯矩阵、CR 状态、RELEASE/ITER/RUNBOOK 模板、部署拓扑/灰度/回滚/监控告警与合规要求（Markdown + 配置/YAML） |
| 输出内容与去向 | `docs/project/` RELEASE/ITER、`docs/operations/` RUNBOOK（必要时 INCIDENT/SECURITY）、REVIEW/handoff；发布执行记录与证据供 G8 |
| 门禁与人类决策 | `pre-release` 0 错误；`doc-lint/trace` 0；矩阵 17 项通过/合理 N/A；回滚与不可逆变更前向修复清晰；RUNBOOK 无敏感凭据且可执行；独立评审 pass；R8/R10（及 R9 运维安全）签批；Go/No-Go 记录归档；`stage-check --phase G7` 通过 |

### 7.10 G8 上线后验证与学习闭环（含持续运维）

| 项 | 内容 |
| --- | --- |
| 目标 | 验证上线结果与业务/技术指标，复盘事故与过程数据，形成门禁/技能/流程改进项并完成治理闭环 |
| 人类手动执行（角色） | **R10**：只启动 `sdlc-governance`；Agent 汇总审计/metrics/返工与复盘材料；**R8/R9**：提供上线验证、告警/事故与运维证据；发生故障时 **R9** 启动 `sdlc-to-operations` 写 INCIDENT；需要改基线时由对应角色发起 `sdlc-change-request`；R8/R9/R10 与受影响角色共同完成上线复盘 |
| 自动执行及触发 | Agent 自动执行 `audit verify/export`、`metrics`、`rework`、`rework-baseline`、`reflow`、`matrix/trace` 并汇总改进项草案；CI 周期校验套件与项目门禁；异常触发 CR/BUG 与门禁改进项 |
| 先后顺序与优先级 | 1) 收集上线验证/监控指标（P0）→ 2) 事故/缺陷复盘（P1，按需）→ 3) metrics/返工率与审计验证（P0）→ 4) 追溯矩阵/治理复核（P0）→ 5) 形成改进项并登记 CR/任务（P1）→ 6) `stage-check --phase G8`（P0）；无下一阶段，进入下一迭代或持续运维 |
| 输入来源与格式 | 发布执行与线上监控/告警数据、JUnit/CI 证据、REVIEW/签批/审计记录、BUG/INCIDENT、工时/返工原始数据（JSON/CSV/YAML 需可追溯来源） |
| 输出内容与去向 | `docs/00-governance/traceability-matrix.md`、metrics/返工报告与审计记录、`docs/operations/` INCIDENT、CR、下一迭代改进项；输出给 R10/技术负责人决策 |
| 门禁与人类决策 | 审计链可验证；metrics/返工数据真实且按口径计算；未达统计门槛时 `claimedRework100xSupported=false`；`stage-check --phase G8` 通过；R10 主持复盘并确认改进项责任人与期限；持续运维中的事故/安全事件走 INCIDENT/SECURITY/CR 闭环 |

### 7.11 跨阶段：变更与返工路径

1. **基线生效后变更**：任何角色发现已生效/评审中文档需改，先启动 `sdlc-change-request` 写 CR → 独立评审与人类确认 → CR 结论“处理中/已接受待迁移”期间 `exec cr` 阻断下游实现；完成后更新受影响文档 → `docpack refresh` → 重新 `lint/trace`/必要时重评 → 更新 Handoff → 解除阻断。
2. **上游变更导致下游失效**：`handoff verify`/`docpack verify`/`review-submit` 检测哈希变化并报 `stale`；不得静默继续；R10 或对应角色按 `reflow` 识别受影响对象，逐个刷新并重跑阶段门。
3. **评审整改返工**：把 findings 转为可核对清单；修改后必须重跑对应门禁并重新走独立评审（旧评审因目标哈希变化自动失效）；禁止只改评审报告不改交付物。
4. **例外处理**：仅允许契约支持的 `exception` 流程（`EX-YYYY-NNN`，`.sdlc/exceptions/<id>.json`，固定 `schema_version=exception/v2.1`，`SDLC-EXCEPTION-v2` 签名绑定全部控制字段含补偿任务内容哈希 `compensating_task_sha256`，R10 human + 非占位公钥 + `--signature`，≤7 天，自动生成 `TASK-EX-NN-NN` 补偿评审任务；`exception create` 与 `exception-payload` 在 strict 与 legacy 均拒绝 Agent 环境（含 config `agent_env_vars`）；strict 禁用 legacy `docs/00-governance/exceptions.md`，仅显式 legacy 严格校验兼容且该 md 受保护）且必须人类批准、写明范围/到期/补偿控制；目标内容变化、篡改字段、补偿任务路径不符或任务内容哈希变化（含 refresh 改写任务字节）即失效；不得用例外绕过 P0 安全红线或作者/签批隔离。

### 7.12 人类手动流程简化清单（Agent 代执行评估）

> 结论：**能由 Agent 在既有角色/门禁边界内完成的步骤全部下沉给 Agent；人类只保留“必须由人授权/判断/签批”的节点**。简化不改变 G0–G8 门禁、R1–R10 权限矩阵、独立评审和最终人类签批。

| 编号 | 原有人类手动环节 | 简化后 Agent 代执行方式 | 人类仍需做什么 | 权限/风险边界 | 落地状态 |
| --- | --- | --- | --- | --- | --- |
| S-01 | 设计/需求/API/DB/UIUX/TASK/测试设计前，先单独启动 `sdlc-grilling` 做澄清，再启动对应文档技能 | 启动一次目标技能即可：7 个 `clarify=true` 技能在新建/实质修订前由 Agent **默认内联加载 grilling**（按 `references/grilling-questions.md` 分轮提问、给推荐结论），不要求单独启动 `sdlc-grilling`、不另签 Lease、不另写文件 | 只回答阻塞性业务取舍/验收口径；确认后 Agent 才写入文档；未决项由 Agent 记为开放问题 | 内联仍在原技能角色与 Run Lease 内；`sdlc-grilling` 保留为独立技能，仅纯访谈/显式要求时手动启动 | **已落地**：契约生成器 `clarify` 文案更新 + 7 个 `SKILL.md` 重新生成；`sdlc-grilling` 独立能力保留 |
| S-02 | 编码前先单独启动 `sdlc-test-driven-development`，再启动 `sdlc-implement` | R6 只启动一次 `sdlc-implement`（指定 TASK）；Agent 在同一 Run Lease 内**默认内联 TDD**（先失败测试→最小实现→重构→真实 JUnit） | 提供/确认测试环境、修复阻塞与最终 MR 批准；只有显式“只做 TDD/复现测试”才单独启动 TDD | 内联不另签 Lease、不替换 `sdlc-implement` 的 `exec`/`G4/G5` 授权；独立 TDD 技能仍可被 R6 用于纯复现场景 | **已落地**：`sdlc-implement` 生成文案 + `references/implementation-guide.md` 更新 |
| S-03 | G0 由 R10 手工逐条运行 `install.ps1`、`install-kit.ps1 -Action init/check` 并比对输出 | R10 只启动 `sdlc-install`；Agent 自动执行 `context build`、安装/检查/init 预检、差异报告和 `stage-check G0`（首次安装技能包仍可由 R10 一次性运行 `install.ps1`） | 填写/确认真实 actor 姓名与公钥、角色分工、`config.yaml`、`constitution.yaml`、`runners.yaml`，确认 G0 治理基座 | Agent 不得伪造公钥/角色、不得自行确认迁移（exit 3 必须人类处理）；living/seed 不覆盖 | **已落地**：`sdlc-install` 技能能力 + 指南已改写；配置输入仍需人工确认 |
| S-04 | 文档/代码交付后人工逐条敲 `doc-lint`、`trace`、`docpack`、`exec`、`review-self/prepare/submit`、`converge` | 技能内由 Agent 自动按顺序运行上述确定性门禁、自动处理 findings 并在 ≤3 轮内重评，最后生成 `review-card` | 只查看结果/证据与 `review-card`，做独立评审/派发（Runner 不支持自动时）与最终签批 | 门禁/评审输出必须真实可核验；Agent 不得跳过失败项或代签；`prompt_only` 时人类必须在新会话派发 Critic | **已落地**：各技能门禁与评审章节已要求；指南统一表述为 Agent 自动执行 |
| S-05 | 人类签批后手工运行 `stage-check --phase Gx`、`handoff create` 并手动拼接交接记录 | 人类签批/Go-No-Go 后，Agent 自动运行 `stage-check` 与 `handoff create`，失败即报告阻断原因 | 只做阶段门的人类决策/签批；阶段门不通过时决定整改/范围调整 | `stage-check` fail-closed；handoff 绑定哈希，上游变化自动 stale；Agent 不能绕过门禁 | **已落地**：gate 能力 + 指南明确自动执行；无需新增权限 |
| S-06 | TD 签批后人工记得逐个通知/启动 R3/R4/R5；TR 通过后人工启动 R8/R10/R9；G7 后人工启动 R9 | Agent 在交付中自动生成**下一角色启动清单**（角色、技能、输入文档、`context build` 命令、验收/待确认项），人类只需复制到对应角色会话启动；R2/R8/R10 不能代替其他角色启动或签批 | 选择是否启动条件角色（API/DB/UIUX、ITER、RUNBOOK 等）并在对应角色会话中发起 | 跨角色不自动签发 Lease；角色隔离不变；下一角色仍需各自 `context build` 与人类发起 | **流程约定**：本次写入指南与提示词；未新增自动调度命令（工具无关前提下保持人工启动角色） |
| S-07 | 发现上游文档变化/评审失效后，人工从零编写 CR 与影响范围 | Agent 检测 `stale`/上游变更时自动整理受影响对象、影响分析和 CR 草稿（含建议结论与验证项），由发起角色确认后提交 | 发起角色人类确认 CR 内容/结论并推进审批；作者不得自签；跨角色变更由对应角色确认 | CR 仍需独立评审与人类确认；未结清 CR 继续阻断 `exec`；Agent 不得直接改基线 | **建议增强（未新增代码）**：可作为后续 `sdlc-change-request` 的自动起草提示；当前先按既有 CR 流程 |
| S-08 | G8 人工收集 metrics、返工工时、审计记录并计算指标 | R10 只启动 `sdlc-governance`；Agent 自动运行 `audit verify/export`、`metrics`、`rework`、`rework-baseline`、`reflow`、`matrix/trace`，汇总证据与缺口 | R10/技术负责人确认基线、样本口径、复盘结论与改进项 owner/期限；未达统计门槛不得宣称 1/100 | 指标必须可复算；没有 measured 基线/样本不足时 `claimedRework100xSupported=false`；禁止美化数据 | **已落地**：gate 指标能力 + 指南明确 Agent 自动执行 |
| S-09 | 人类回答所有访谈问题、人工逐条确认每个技术细节 | Agent 先自查文件/代码/契约，只把真正无法从上下文推断的**阻塞性业务决策**批量列给人类；能从已有上游/规范确定的冲突给推荐结论并请确认 | 业务范围/优先级/验收口径/合规取舍/角色权限等必须人类决策；确认后 Agent 才写 | 禁止编造事实、阈值或代替业务方拍板；未决项如实记开放问题 | **已落地**：`clarify` 内联文案 + grilling 行为不变；提示词强调“只问阻塞决策” |
| S-10 | 人类承担所有文档编写、测试编写、TR/BUG 记录、运维文档与报告汇总 | Agent 在对应技能内起草全部受管文档、代码、测试、TR/BUG、RELEASE/RUNBOOK 与治理汇总，Human 仅评审/签批/决策 | 独立评审/人类终审、Go/No-Go、发布/运维高风险操作审批、事故决策 | 不允许 Agent 改 `effective`、代签、伪造 JUnit/CI/评审证据；高风险生产操作仍人控 | **已落地**：全部 16 技能既有职责；本次在指南中明确“人类只做决策与签批” |
| S-11 | 需要自动派发独立 Critic 时人类手工复制 prompt、手工提交 JSON | Runner 五项隔离能力已验证时由 `review-prepare` 自动派发子 Agent；`review-submit` 自动接收；人工看 `review-card`，并对非签发类型执行 `review-card-payload → 离线签名 → review-card-sign`（Agent 环境拒绝） | **若 Runner 未验证/工具不支持**：人类仍需新建独立会话并派发 `prompt-rN.md`；评审通过后人类签批/签终审卡 | 不得把“不支持自动派发”伪装成已自动；不得同会话自审；`REVIEWER-ISOLATION-UNVERIFIED`/`REVIEW-RESULT-STALE` 必须阻断 | **已落地（能力分级）**：默认 `prompt_only`，验证通过才自动；人工派发动作不可省 |
| S-12 | 人类修改角色/公钥、Constitution、签批、CR 确认、Go/No-Go、生产变更审批 | **不委派给 Agent**：这些是审计/合规/业务责任的人类决策点，Agent 只能起草、预填、检查、报告差异 | 必须由对应人类角色执行并留痕 | 违反即审计无效/门禁拒绝；Agent `approve` 在 `SDLC_AGENT_RUN` 下拒绝 | **必须保留人类手动**（不得简化） |

**简化后的清晰边界（速记）**：

- **人类只做 5 类动作**：① 以对应角色启动目标技能；② 回答阻塞性业务决策并确认验收口径；③ 在 Runner 不支持自动派发时新建独立 Critic 会话；④ 关键评审、签批、MR 批准、Go/No-Go；⑤ 治理身份/公钥/Constitution/例外/生产变更审批。
- **Agent 自动完成**：内联 grilling 与 TDD、文档/代码/测试起草、全部确定性门禁、评审闭环（自检→派发→整改→重评→终审卡）、docpack 刷新、收敛检查、阶段门/交接记录、证据与指标汇总、下一角色启动清单。
- **不变的红线**：角色隔离（一 run 一角色）、作者≠独立评审≠签批人、Agent 不签批/不改 `effective`、P0 红线不可绕过、未达标不得宣称 1/100。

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

## 13. 最小团队、声明性字段、异栈适配与推广前置（v2.1.x 边界补充）

- **最小可行团队配置**：角色可一人兼多岗，但 ITER 在契约中 `authorRoles=["R10"]`、`signerRoles=["R10"]`、`signerMustBeNonAuthor=true`，因此必须配置 **≥2 名可用 R10 真人**（或由组织正式修改契约）；R1–R9 对应的 `authorRoles`/`signerRoles` 不得用同一真人兼作者与签者绕过分离。建议保守配置：R1、R2、R3、R4、R5、R6、R7、R8、R9 各 1 名可兼岗真人 + R10 至少 2 名；全部按 `.sdlc/actors.yaml` 登记真实公钥。
- **评审人力成本**：默认 `prompt_only` 下每份需签发文档的独立评审需人类新会话派发 Critic；试点期按“文档数 × 新会话评审 + 整改轮次”估算，接入已验证 runner 自动派发前不得假定零人力。
- **声明性字段**：`contracts/roles/permissions.json#enforcement.declarativeOnly` 登记的 15 个字段（`requiresMrReview`、`dualSignRecommended`、`rowCloseGate`、`requiredUpstream` 等）当前为 `enforced:false`，属组织流程/评审卡约束，不是机器强制；机器强制字段以 `scripts/check-contract-enforcement.mjs` 口径为准（当前 19 强制 + 15 声明性）。
- **异构栈适配**：默认规范偏 Java + MySQL + 前端 + OpenAPI REST；换栈须同步修改 `contracts/`、规范与模板并重跑 codegen/一致性/测试/变异，禁止只替换规范文档。栈无关能力（角色/租约/审计/交接/评审/可读性/阶段门）可直接复用。v2.1.x 不提供轻量 profile，避免第二套契约漂移。
- **真实世界证据**：真实 0→1 试点、measured 返工基线、真人可读性试点、第三方 Agent adapter 实机验收与 CI 外部审计锚点目前仍待组织完成；完整清单与推广前置检查见 [adoption-boundaries.md](../user-guide/adoption-boundaries.md)。