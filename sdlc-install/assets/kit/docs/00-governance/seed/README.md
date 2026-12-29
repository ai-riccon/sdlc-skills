# 维护与改进 Seed（非受管文档）

> 本目录（`docs/00-governance/seed/`）提供轻量入口模板，不新增 22 类受管文档、不触发受管文档模板/编号校验。外部工单用于收集与讨论，交付事实以受管文档、门禁与独立 Critic 记录为准。

## 1. 文件说明

| 文件 | 用途 | 何时使用 |
| --- | --- | --- |
| `docs/00-governance/seed/intent-template.md` | 改进意向（问题/期望结果/影响/约束/开放问题/来源/作者/日期/状态） | 需求尚模糊、来自反馈/工单/复盘的改进想法；人类接受后进入 G1 并关联 PRD |
| `docs/00-governance/seed/scan-triage-template.md` | 周期扫描/triage 记录（范围/commit/工具版本/发现/置信度/处置/dismissal 原因/后续 CR/TASK/TC/评测用例） | 周期性代码、文档、安全、评测扫描后的分流与闭环 |

使用建议：

1. 复制模板到项目自定义位置（如 `.sdlc/intents/` 或 `docs/00-governance/seed/records/`），按模板填写；如项目已有同类记录格式，可沿用项目格式但保留关键字段。
2. 意向被人类接受后，由 `sdlc-to-requirements` 进入 G1 澄清并产出 PRD/MOD/FEAT，在 intent 中回填关联编号；需要立即小修的已明确缺陷可直接走 CR/TASK，但仍须保持 TDD、门禁与证据要求。
3. 扫描/triage 的“修复”项必须落到其中一种可追溯载体：CR（需求/设计/契约变更）、TASK（实现/缺陷修复）、TC/TP（测试口径）、评测用例（Agent 行为回归）；忽略/误报必须填写 dismissal 原因。
4. 这些模板仅用于记录人类与 Agent 的当前结论，不承载流程流转。

## 2. 外部工单 Source of Truth 与链接约定

- **外部工单系统**（Jira / Linear / GitHub Issues / GitLab Issues 等）是问题提出、讨论与业务状态的 source of truth；**仓库受管文档**（PRD/MOD/FEAT/TD/ADR/API/DB/UIUX/TASK/TASKLIST/TP/TC/TR/BUG/DELIVERY/RELEASE/ITER/RUNBOOK/INCIDENT/SECURITY/CR/REVIEW）是交付范围、契约与验证事实的 source of truth。
- 外部工单不得直接替代受管文档：引用时记录“外部系统:编号 + 稳定链接”，并在受管文档的来源/引用字段中互链；不要把工单全文（尤其含令牌、客户敏感信息）复制进仓库。
- 链接格式建议：`来源: <系统>:<ID> <URL>`（例如 `来源: JIRA:AUTH-123 https://jira.example/browse/AUTH-123`），并在同步记录中写日期或 commit，避免链接漂移。
- 状态差异以仓库门禁/Critic/证据为准；外部工单状态仅作同步参考，不改变交付验收结论，也不要求把受管文档逐字回写外部工单。

### 映射记录模板（可复制到项目自定义文档或 intent/triage 备注）

| 内部编号 | 外部工单 | 标题 | 外部状态 | 同步点（日期/commit） | 备注 |
| --- | --- | --- | --- | --- | --- |
| <PRD-…/CR-…/TASK-…> | <系统:ID + URL> | <标题> | <状态> | <YYYY-MM-DD / commit> | <仅作参考/差异说明> |
