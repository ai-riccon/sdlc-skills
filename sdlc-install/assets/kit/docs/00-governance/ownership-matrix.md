# 文档所有权矩阵

**状态**：已生效
**版本**：v0.9
**责任人**：R10 项目负责人
**更新时间**：2026-12-25

**规则一：一份文档只有一个写者。** 其他角色的关系只有两种——只读引用，或提交变更请求。任何人不得直接在他人文档上编辑，包括修错别字（错别字也走变更请求，避免"顺手改一下"引发的版本歧义）。**Agent 不是写者**：写者是对内容负责并签字的角色；Agent 可在授权技能范围内起草和自动填写草稿、编号、路径、版本、章节、引用、清单、统计、执行证据与校验结果，写者只做关键判断、评审确认并签字；文档生效（`status: effective`）仅由已登记非作者自然人在独立评审通过后执行 sdlc-gate approve 签发写入，`deprecated` 按已确认 CR 由写者更新并经 lint/trace。

**规则二：文档默认在本仓库 `docs/` 内维护；** 确需放在飞书等外部平台的，在 `docs/README.md` §3 登记，正文只在外部平台，读写一律通过 MCP；本表"位置"列写仓库路径，外部平台按登记表执行。

**规则三：变更流只能自上而下。** 下游文档只修改本角色职责范围内的内容，不得反向修改所依赖的上游文档；下游发现上游缺口、错误或需要突破上游基线时，必须提交变更请求（`sdlc-change-request`），由上游写者修订并重新评审生效后，再刷新下游文档或任务包。上游文档不提前绑定下游编号、路径或待补链接。下游在已批准的上游约束内有权细化本层设计（如 DB 在已批准表内定义字段/索引），细化与差异须在文档中记录并可追溯。

## 1. 角色清单

| 编号 | 角色 | 职责范围 | 可兼任 |
|---|---|---|---|
| R1 | 需求负责人 | 需求分析、特性定义、验收标准 | 否 |
| R2 | 技术负责人 | 架构、领域模型、技术方案、ADR | 否 |
| R3 | 接口提供方 | 接口定义与契约文件 | 可兼 R2 |
| R4 | 数据设计负责人 | 表结构、索引、迁移脚本 | 可兼 R2 |
| R5 | 设计人员 | 交互、视觉、标注、走查 | 否 |
| R6 | 开发负责人 | 任务拆解、实现、交付说明 | 否 |
| R7 | 测试人员 | 测试计划、用例、执行、报告、缺陷 | 否 |
| R8 | 发布负责人 | 发布计划、发布执行、回滚 | 可兼 R2 |
| R9 | 运维与安全 | 值班手册、故障复盘、安全事件 | 可兼 |
| R10 | 项目负责人 | 索引、追溯矩阵、迭代计划、规范、治理文件 | 否 |

"可兼任"指同一人可承担两个角色，但**文档的写权限仍按角色隔离**：以 R2 身份改技术方案，以 R3 身份改接口文档，不因兼任而混写。

## 2. 文档所有权

| 文档 | 唯一写者 | 位置（默认仓库） |
|---|---|---|
| Agent 入口 | R10 | `AGENTS.md`（项目根） |
| 仓库说明 | R10（代码所有者） | `README.md`（项目根） |
| 文档索引与外部平台登记 | R10 | `docs/README.md` |
| 需求总纲（L1） | R1 | `docs/requirements/prd-NNN-<slug>.md`（如 `prd-100-card.md` ↔ `PRD-100`） |
| 模块需求文档（L2） | R1 | `docs/requirements/<域>/<域>-mod.md`（如 `card-mod.md` ↔ `MOD-CARD`） |
| 特性卡（L3） | R1 | `docs/requirements/<域>/<域>-feat-NN-<slug>.md`（如 `card-feat-01-freeze.md` ↔ `FEAT-CARD-01`） |
| 技术方案 | R2 | `docs/design/<域>/<域>-td-NNN-<slug>.md`（如 `card-td-001-freeze.md` ↔ `TD-CARD-001`） |
| 架构决策记录 | R2 | `docs/design/<域>/<域>-adr-NNNN-<slug>.md`（如 `card-adr-0001-idempotency.md` ↔ `ADR-0001`） |
| 接口文档与契约文件 | R3 | `docs/design/<域>/<域>-api-NNN-<slug>.md`（如 `card-api-001-freeze.md` ↔ `API-CARD-001`）+ 同目录 `.openapi.yaml` 契约（如 `card-api-001-card.openapi.yaml`） |
| 数据库设计文档 | R4 | `docs/design/<域>/<域>-db-NNN-<slug>.md`（如 `card-db-001-ledger.md` ↔ `DB-CARD-001`） |
| 设计稿与标注（UIUX） | R5 | `docs/design/<域>/<域>-uiux-NNN-<slug>.md`（如 `card-uiux-001-freeze-page.md` ↔ `UIUX-CARD-001`；外部设计稿仅登记链接） |
| 开发任务包 | R6 | `docs/tasks/<域>/<特性>/<域>-task-NN-NN-<slug>.md`（编号 `TASK-<DOM>-NN-NN`，如 `card-task-01-01-freeze.md` ↔ `TASK-CARD-01-01`） |
| 交付说明 | R6 | 同任务包目录（如 `card-task-01-01-delivery.md`；`任务包` 字段填任务包编号） |
| 测试计划 | R7 | `docs/testing/<域>/<域>-tp-NNN-<slug>.md`（如 `card-tp-001-freeze.md` ↔ `TP-CARD-001`） |
| 测试用例集 | R7 | `docs/testing/<域>/<域>-test-cases.md`（如 `card-test-cases.md`；用例编号 `TC-CARD-01-001` 写在用例表） |
| 测试报告 | R7 | `docs/testing/<域>/<域>-tr-vX.Y-<slug>.md`（如 `card-tr-v1.0-round1.md` ↔ `TR-CARD-v1.0`） |
| 缺陷登记（BUG） | R7 | `docs/testing/<域>/<域>-bugs.md`（如 `card-bugs.md`；BUG 编号 `BUG-CARD-001` 写在缺陷表；外部缺陷系统登记于 `docs/README.md` §3） |
| 迭代计划 | R10 | `docs/project/iter-2026-12-iteration-plan.md`（`code` 与 `迭代编号` 同值，如 `ITER-2026-12`） |
| 发布计划与记录 | R8 | `docs/project/v1.0-release-plan.md`（`版本号` 字段填版本号） |
| 值班手册 | R9 | `docs/operations/ops-runbook.md`（固定文件名） |
| 故障复盘 | R9 | `docs/operations/<域>-inc-YYYYMMDD-NN-<slug>.md`（如 `auth-inc-20261223-01.md`；`故障编号` 字段填 `INC-20261223-01`） |
| 安全事件记录 | R9 | `docs/operations/<域>-sec-YYYYMMDD-NN-<slug>.md`（如 `auth-sec-20261223-01.md`；`事件编号` 字段填 `SEC-20261223-01`） |
| 追溯矩阵 | R10 | `docs/00-governance/traceability-matrix.md`（主表 16 列 + 锚点 `traceability-main` + 17 项检查） |
| 设计决策记录 | R10 | `docs/00-governance/design-decisions.md` |
| 项目 kit 版本清单 | R10 | `docs/00-governance/kit-manifest.json`（由 `install-kit.ps1` 维护，禁止手改） |
| 评审报告（REVIEW） | 由 `review-submit` 写入（R10 监督） | `docs/00-governance/reviews/review-YYYYMMDD-NNN-<slug>.md`（编号 `REVIEW-YYYYMMDD-NNN`；禁止手工伪造） |
| 变更请求 | 提出方（`sdlc-change-request` 起草） | `docs/00-governance/changes/cr-YYYYMMDD-NNN-<slug>.md`（编号 `CR-YYYYMMDD-NNN`） |

存放规则：文档默认进仓库 `docs/`，随代码版本管理；只有"多方协作、需要外部评审流转"的文档才登记到外部平台，经 MCP 读写，仓库不保留正文副本（见 `ssot-rules.md` §3.5）。

## 3. 交接信号

下游角色不催人，只看状态位。**签发类受管文档**交付完成须满足：上游 frontmatter `status: effective`（正文摘要行“状态/文档状态”对应为“已生效”）、带完整 `approval` 签发块、与独立 `REVIEW` 报告哈希绑定、上游切片新鲜（未触发 `UPSTREAM-STALE`）；未生效文档不得作为下游实施输入。`status: effective` 与 `approval` 只能由 `.sdlc/actors.yaml` 登记的 `kind: human` 自然人签发人执行 `sdlc-gate approve --signature` 七步校验通过后原子写入（legacy 兼容项目才读 `.sdlc/owners.yaml`；禁止自签、禁止角色代号签字、禁止手改头部“评审/确认”或状态字段）。**非签发类型例外**：TC/BUG 不走 `approve`/`effective` 状态机，TC 上游锁定态为 `reviewed`（兼容 `locked`；严格模式须校验有效人类签名终审卡链；TC 永不 `effective`），BUG 经 `review-card-sign` 锁定为 `reviewed`，DELIVERY/CR 无 `effective` 状态（按编排评审+人类签名终审卡/MR/CR 状态机闭环）；非签发文档未达到对应锁定/确认态不得作为下游实施输入。

| 上游产出 | 生效后解锁的下游动作 | 接收方 |
|---|---|---|
| 需求总纲 | 模块需求编写 | R1 → R1 |
| 模块需求文档 | 特性拆分、技术方案 | R1 → R1、R2 |
| 特性卡（AC 冻结） | 任务拆解、用例设计 | R1 → R6、R7 |
| 技术方案 | 接口/数据库/任务包 | R2 → R3、R4、R6 |
| 接口文档与契约 | 接口实现、契约测试 | R3 → R6、R7 |
| 数据库设计 | 迁移脚本实现 | R4 → R6 |
| 设计稿与标注 | 前端实现 | R5 → R6 |
| 任务包（`status: effective` 生效、`docpack verify` 通过、`write_scope` 非空、无未结清阻塞 CR） | 开工（`exec preflight` 通过 + 切合规分支） | R6 → R6 |
| 交付说明 + MR（lint/trace 0 error，真实 JUnit 证据可追溯） | 评审 | R6 → R2/R3 |
| 测试报告（准出达成） | 发布计划执行 | R7 → R8 |
| 发布记录 | 迭代收尾、矩阵归档 | R8 → R10 |

## 4. 变更请求

下游发现上游文档有问题时使用 `sdlc-change-request` 起草 CR，不直接改上游文档。模板见 `templates/change-request-template.md`，落位 `docs/00-governance/changes/cr-YYYYMMDD-NNN-<slug>.md`。CR 不使用 `status` 字段，而是用 `结论`（`待评审/处理中/已接受待迁移/已完成/已拒绝`）与 `提出方确认`（`待确认/已确认`）表达状态机；`结论` 为 `待评审/处理中/已接受待迁移`，或 `结论: 已完成` 但 `提出方确认` 未变为 `已确认` 时均属于**未结清 CR**，会触发 `EXEC-CR-GATE` 阻断范围内开工。

| 提出方 | 目标文档 | 问题 | 影响 | 处置结果 |
|---|---|---|---|---|
| | | | | |

处置规则：被请求方接受后自行修改源文档、运行 `docpack refresh`（或 `docpack build`）刷新下游任务包生成区、走独立评审与 `approve` 重新签发，并将 CR `结论` 与 `提出方确认` 按状态机闭环；不接受（`结论: 已拒绝`）须写明理由。提出方在 CR 结清且下游引用区刷新前不得按新假设开发。

时限：阻塞开工的变更请求 1 个工作日内答复，非阻塞的 3 个工作日内答复；逾期由 R10 升级到项目负责人协调。

## 5. 越界判定

| 现象 | 判定 | 处理 |
|---|---|---|
| 同一文件出现两个责任人的提交 | 越界 | 回退非所有者提交，改为变更请求 |
| 两个文档对同一字段描述不一致 | 违反单一事实源 | 按 `ssot-rules.md` 的现象表定位权威源，非权威方删除该内容改为引用 |
| 下游文档复制上游正文 | 副本 | 删除正文，改引用 + 快照 |
| 任务包 A 编写区出现上游正文 | 越界 | 移入生成区或删除，改引用 |
| PRD / MOD / FEAT 中出现表结构、字段、接口、协议、服务、缓存、事务、异常码 | 越界（需求侧零技术内容） | 删除并移交 R2/R3/R4，需求侧只保留业务口径 |
| 技术方案中出现需求条款的重新表述 | 违反单一事实源 | 删除表述，改为引用 MOD/FEAT 编号 |
| 仓库内出现外部平台文档的正文副本 | 违反单一事实源 | 删除副本，只留登记链接与修订时间 |

## 变更记录

| 版本 | 更新时间 | 更新人 | 变更内容 | 批准人 |
|---|---|---|---|---|
| v0.1 | 2026-12-21 | — | 初始版本：角色清单、所有权、交接信号、变更请求 | — |
| v0.2 | 2026-12-21 | — | 默认存放改为仓库 docs/，外部平台经 MCP 登记；补缺陷、设计决策、评审报告所有权与 CR 时限 | — |
| v0.3 | 2026-12-21 | — | 补项目 kit 版本清单归属；故障复盘路径与 docs/README §4 对齐为 `auth-inc-20261223-01.md` | — |
| v0.4 | 2026-12-22 | — | 明确 Agent 不是写者，可在授权技能范围内起草与自动填充，写者只做关键判断、评审确认并签字，文档状态变更由已登记自然人签发器 approve 执行 | — |
| v0.5 | 2026-12-22 | — | 统一故障复盘与安全事件文件命名为小写域前缀：`auth-inc-20261223-01.md` 与 `auth-sec-20261223-01.md` | — |
| v0.6 | 2026-12-23 | 项目负责人 | 对齐头部版本并明确状态变更由 approve 签发器执行 | 项目负责人 |
| v0.7 | 2026-12-24 | R10 项目负责人 | 修正 §2 存放路径与文件名示例符合 v2 filePattern/idFromFile；§3 交接信号明确 approve 唯一签发链；§4 明确 CR 状态机与未结清判定；修复 v0.5/v0.6 表格行格式 | R10 项目负责人 |
| v0.8 | 2026-12-25 | R10 项目负责人 | 对齐 v3.0.0：ITER 示例改 `iter-2026-12-iteration-plan.md`（`ITER-2026-12`）；规则一区分 effective 仅 approve 写入、deprecated 按 CR 由写者更新（Agent 不得写状态） | R10 项目负责人 |
| v0.9 | 2026-12-25 | R10 项目负责人 | 交接信号补非签发类型例外：TC/BUG 不走 approve/effective 状态机（TC 上游锁定态 `reviewed`/`locked`，严格模式校验有效人类签名终审卡链、永不 effective；BUG `reviewed`；DELIVERY/CR 按编排评审+人类签名终审卡闭环），未达对应状态不得作为下游实施输入 | R10 项目负责人 |
