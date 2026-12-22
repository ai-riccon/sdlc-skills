# 模板索引

**状态**：已生效
**版本**：v1.4
**责任人**：R10 项目负责人
**更新时间**：2026-12-22

使用方式：复制对应模板到目标目录并按 `docs/README.md` §4 命名；**不要在模板上直接写正文**。修改模板须经 R10，递增模板头部"模板版本"，并在本文件"变更记录"登记（本文件是模板变更记录的单一事实源）。

## 1. 模板清单

| 模板 | 模板版本 | 产出文档 | 编号 | 写者 | 存放（`docs/` 下） |
|---|---|---|---|---|---|
| `requirement-outline-template.md` | v1.1 | 需求总纲（L1） | PRD-<NNN> | R1 | `requirements/` |
| `module-requirement-template.md` | v1.1 | 模块需求文档（L2） | MOD-<域> | R1 | `requirements/<域>/` |
| `feature-card-template.md` | v1.1 | 特性卡（L3） | FEAT-<域>-<NN> | R1 | `requirements/<域>/` |
| `technical-design-template.md` | v1.2 | 技术方案 | TD-<域>-<NNN> | R2 | `design/<域>/` |
| `adr-template.md` | v1.2 | 架构决策记录 | ADR-<NNNN> | R2 | `design/<域>/` |
| `api-doc-template.md` | v1.0 | 接口文档（配 `openapi-skeleton.yaml`） | API-<域>-<NNN> | R3 | `design/<域>/` |
| `db-design-template.md` | v1.0 | 数据库设计 | DB-<域>-<NNN> | R4 | `design/<域>/` |
| `uiux-spec-template.md` | v1.1 | UI/UX 设计稿与标注 | UIUX-<域>-<NNN> | R5 | `design/<域>/` |
| `task-pack-template.md` | v1.3 | 任务包（L4） | TASK-<域>-<NN>-<NN> | R6 | `tasks/<域>/<特性>/` |
| `delivery-note-template.md` | v1.2 | 交付说明 | 同任务包 | R6 | `tasks/<域>/<特性>/` |
| `test-plan-template.md` | v1.2 | 测试计划 | TP-<域>-<NNN> | R7 | `testing/<域>/` |
| `test-case-template.md` | v1.0 | 测试用例集 | TC-<域>-<NN>-<NNN> | R7 | `testing/<域>/` |
| `test-report-template.md` | v1.3 | 测试报告 | TR-<域>-<版本> | R7 | `testing/<域>/` |
| `bug-registry-template.md` | v1.0 | 缺陷登记清单 | BUG-<域>-<NNN> | R7 | `testing/<域>/` |
| `iteration-plan-template.md` | v1.2 | 迭代计划 | v<版本> | R10 | `project/` |
| `release-plan-template.md` | v1.2 | 发布计划与记录 | v<版本> | R8 | `project/` |
| `ops-runbook-template.md` | v1.0 | 值班手册 | — | R9 | `operations/` |
| `incident-review-template.md` | v1.2 | 故障复盘 | INC-<YYYYMMDD>-<NN> | R9 | `operations/` |
| `security-incident-template.md` | v1.2 | 安全事件记录 | SEC-<YYYYMMDD>-<NN> | R9 | `operations/` |
| `change-request-template.md` | v1.0 | 变更请求 | CR-<YYYYMMDD>-<序号> | 提出方 | `00-governance/changes/` |
| `openapi-skeleton.yaml` | v1.0 | 接口契约骨架（非独立文档） | 随 API 编号 | R3 | 与接口文档同目录 |

## 2. 头部字段约定

- 每份模板头部按文档类型约定字段。通用字段包括：编号（任务包/报告/请求/故障/事件使用各自编号）、状态（适用时）、版本（适用时）、责任人/负责人/写者、评审/确认、更新时间（适用时）、模板版本。使用时不删字段；"评审/确认"未填视为未生效。
- 各类模板的差异以模板正文为准：任务包用"文档状态"；交付说明与变更请求不设状态/版本；ADR 使用"决策人/决策日期/替代关系"；缺陷登记清单使用"适用域/维护人"；ops-runbook 无编号。`doc-lint.ps1` 按文档类型校验必需字段。

## 3. 占位符约定

- `<...>`：使用时要替换，不得保留在生效文档中（引用区不涉及的整行删除）。
- `___`（2 个以上独立下划线）：待确认或签字位；Agent 应先依据上游文档与脚本预填可推导内容（无法推断写“待确认”），人工只做关键判断、确认或签字。`<版本>__<描述>.sql` 等文件名约定不属于占位符。
- "（待确认）"（《Agent 协作与使用规约》5.4）：写"待确认"表示尚无结论，不得用推测填充。

## 4. 模板版本与文档变更记录

- **模板版本**：以模板头部"模板版本"及本文件 §1 清单为准；模板的每次修改在本文件末尾"变更记录"登记，不写入模板正文的产出文档变更记录。
- **产出文档的变更记录**：模板末尾的 `## 变更记录`（技术方案为 `## 15. 变更记录`，模块需求为 `## 18. 变更记录`）是产出文档自身的版本历史，保留 `v0.1 初始版本` 示例行；文档修订时追加，不记录模板版本变化。
- **修订既有文档**：不强制回填新模板版本；新文档使用当前模板版本；既有文档因变更修订时可同步升级模板版本并在其变更记录说明。

## 变更记录

| 版本 | 更新时间 | 更新人 | 变更内容 | 批准人 |
|---|---|---|---|---|
| v1.0 | 2026-12-21 | — | 初始版本：19 份模板与契约骨架索引 | — |
| v1.1 | 2026-12-21 | — | 新增 `bug-registry-template.md`（《测试规范》10.1 十项字段），模板总数 20 | — |
| v1.2 | 2026-12-22 | — | 特性卡补多迭代交付口径、迭代计划区分任务包完成与 FEAT 验收；任务包声明同一 FEAT 可多任务包跨迭代；UIUX 补对应特性；测试报告补 TP/TC 引用；发布计划补 TR 引用；故障复盘与安全事件补关联发布/特性/任务包及矩阵 §4 改进项追溯 | — |
| v1.3 | 2026-12-22 | R10 项目负责人 | 明确 Agent 负责起草与自动填充可推导内容，人工只做关键判断、确认与签字；同步任务包、交付说明、测试报告、ADR、技术方案、测试计划等模板口径 | R10 项目负责人 |
| v1.4 | 2026-12-22 | — | 模板版本统一在头部与本节索引登记；清理误写入产出文档变更记录的模板版本行；§2 头部字段约定改按模板类型说明；统一双下划线占位符为 `___`；ADR 示例状态改"已采纳"；发布计划 §6/§7/§10 对齐《发布与变更管理规范》与 `sdlc-to-release`；事故模板编号改 `INC/SEC-<YYYYMMDD>-<NN>` 并补关闭时间/复盘完成时间；统一故障/安全事件文件命名 | — |