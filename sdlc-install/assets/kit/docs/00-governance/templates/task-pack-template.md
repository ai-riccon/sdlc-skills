---
code: TASK-AUTH-02-01
template_version: v4.0
version: v1.0
title: 卡片冻结接口实现任务包
所属特性: FEAT-AUTH-01
所属模块: MOD-AUTH
write_scope:
  - "src/main/java/auth/**"
  - "src/test/java/auth/**"
doc_scope:
  - "docs/tasks/**"
allowed_commands:
  - npm test
  - node --test
  - mvn -q test
  - gradle test
denied_actions:
  - production-deploy
  - credential-access
  - force-push
  - protected-path
  - db-destructive
environment: local-dev-container
blocked_by: []
covers_ac:
  - AC-AUTH-01-01
slice_focus: focused
---

# 卡片冻结接口实现任务包

## 1. 任务说明

<!-- section-spec purpose="本节用于记录 TASK 中「任务说明」的事实与结论。" required="本节事实/结论、依据与引用（文档编号+章节）、可核对证据或未验证说明" good="TASK 的该节写明具体编号、条件、可观察结果/约束与证据位置（如 TASK-示例 对应章节）。" bad="只写“已按上游完成”“详见设计文档”或留空，无编号、无判定条件、无证据。" -->
本任务包交付卡片冻结能力的实现与自测，按第 2 节声明的上游引用、frontmatter 中的 `covers_ac`（本任务覆盖的 FEAT 验收标准）与 write_scope/doc_scope/allowed_commands/denied_actions/environment 执行；一个 TASK 是按功能端到端可独立实现、测试与验证的垂直切片：同一功能/同一 FEAT 的后端、前端、数据库迁移与测试放在同一 TASK（同一服务/部署单元 write_scope 同时声明前后端路径），不得按技术层或前端/后端拆成多个 TASK；仅跨独立部署单元/微服务才按服务拆每服务一个 TASK 并用 blocked_by 与集成验证任务衔接；单 TASK 超 64KB 或过大先收窄需读章节，仍超限按同一 FEAT 内聚 AC 子集拆且每片仍端到端、AC 不重叠；平台基座可单独前置；超出范围须记录偏差并更新任务包引用。

## 2. 引用区（上游引用与章节声明）

<!-- section-spec purpose="声明任务包引用的上游文档、版本、需读章节与校验值，供 docpack 生成切片快照。" required="引用的文档、来源、定位、版本、需读章节、校验值" good="TASK 的该节写明具体编号、条件、可观察结果/约束与证据位置（如 TASK-示例 对应章节）。" bad="只写“已按上游完成”“详见设计文档”或留空，无编号、无判定条件、无证据。" -->
引用区声明上游文档与需读章节，用于追溯校验与缺信息时追读；`slice_focus: focused` 时 §3 由 docpack 按任务范围（frontmatter `covers_ac` 与任务正文）做语义投影，仅保留实现必需的 AC/FR/规则/契约/约束并去重去噪，不是逐字复制上游全文；§2 需读章节是投影的硬上界（支持具体小数子章节，如 `2.3、4.2`），未声明章节不会进入投影，应填任务最少必要章节（禁止用全文/宽范围声明规避收窄）；提交实现前须确认上游切片已由 docpack build 刷新且校验值一致。

<!-- table:task-refs -->

| 引用的文档 | 来源 | 定位 | 版本 | 需读章节 | 校验值 |
| --- | --- | --- | --- | --- | --- |
| MOD-AUTH | 上游模块需求文档 | docs/requirements/auth/auth-mod.md | v1.0 | §7 | — |

## 3. 生成区（工具写入，禁止手改）

<!-- section-spec purpose="由 docpack 工具写入上游切片快照与校验值，禁止手工修改。" required="切片快照、切片校验值" good="TASK 的该节写明具体编号、条件、可观察结果/约束与证据位置（如 TASK-示例 对应章节）。" bad="只写“已按上游完成”“详见设计文档”或留空，无编号、无判定条件、无证据。" -->
生成区由 `docpack build` 写入上游上下文投影与校验值，禁止手工修改；`slice_focus: focused` 为任务范围驱动的紧凑语义投影（头部来源清单，覆盖任务相关 AC/FR/规则/接口/表/页面/约束，并受 §2 需读章节硬上界约束），软预算 64KB，超限须收窄需读章节（可精确到 §N.M 子节）或拆分任务；上游变更后重新执行 docpack refresh。

### 机器生成切片快照

<!-- SDLC:GENERATED:BEGIN -->
ctx: 无
<!-- SDLC:GENERATED:END -->

## 4. 开发任务清单

<!-- section-spec purpose="列出 TASK 编码前计划、实现步骤、测试与证据生成步骤，步骤与 write_scope、共享集成点及验收自洽。" required="步骤序号、实现/测试步骤、涉及文件与共享集成点、write_scope 覆盖说明、跨 TASK 承接与衔接点、验证命令与证据输出路径" good="TASK 的 §4 逐步列出文件/共享集成点及 write_scope 覆盖或承接 TASK 编号与验收点，并给出与构建配置一致的 JUnit 输出路径。" bad="§4 要求实现共享路由/布局或生成 JUnit，但 write_scope 未包含相关文件、承接 TASK 未落项，或只写证据路径而无构建配置或聚合口径。" -->
1. 核对 frontmatter `covers_ac`（来自 FEAT AC，与 task-list 映射一致）与任务范围，阅读 §3 紧凑上下文并核对验收标准；缺信息按 §2 引用追读或 docpack refresh，不得臆测。
2. 编码前按 `docs/00-governance/plans/README.md` 创建/确认 `.sdlc/plans/` 下按任务编号命名的计划文件（task-plan/v1，模板 `docs/00-governance/plans/task-plan-template.json`：文件清单、步骤、风险与回滚、验证命令及期望结果；`verification[].evidence` 声明本任务独立 JUnit 文件，如 `.sdlc/evidence/TASK-AUTH-02-01-junit.xml`，运行 JUnit 前创建 `.sdlc/evidence` 目录），经人类确认并写 `.sdlc/active-task.json`；编码/交付完成或失败后清理。
3. 核对每步涉及的全部文件与共享集成点（路由、布局、导航、状态/请求模块、构建与证据输出配置等）均在 write_scope 内；确需后续 TASK 承接时写明承接 TASK 编号/衔接点，承接 TASK §4 步骤/§7 风险必须落项，禁止口头遗留或仅交付时登记。
4. 测试/证据输出路径须与构建配置一致：在 write_scope 允许路径内实现冻结校验与状态迁移并产出任务独立 JUnit；计划外文件登记 DELIVERY §3 偏差。
5. 补充正向、越权与重复提交自测用例并保留执行证据。

## 5. 实现约束

<!-- section-spec purpose="本节用于记录 TASK 中「实现约束」的事实与结论。" required="允许写入路径（glob）、说明" good="TASK 的该节写明具体编号、条件、可观察结果/约束与证据位置（如 TASK-示例 对应章节）。" bad="只写“已按上游完成”“详见设计文档”或留空，无编号、无判定条件、无证据。" -->
write_scope 声明本任务允许写入的路径 glob，并与实现约束表逐项一致；一个任务通常对应同一功能/同一 FEAT 的端到端写入边界，同一服务/部署单元内可同时包含后端与前端目录，禁止按技术层或前端/后端拆成多个 TASK，仅跨独立服务/部署单元时按服务拆分；同仓库多模块且同交付边界时在本节写明边界；不得越界修改其他服务、生成区（§3）、门禁脚本或契约；受保护路径（契约/模板/脚本/证据与审查记录）及修复模式既有测试由执行期 guard 保护，不得绕过。

<!-- table:write-scope -->

| 允许写入路径（glob） | 说明 |
| --- | --- |
| src/main/java/auth/** | 账户冻结与解冻领域逻辑实现代码 |
| src/test/java/auth/** | 账户冻结单元测试与集成测试代码 |

## 6. 自测要求

<!-- section-spec purpose="本节用于记录 TASK 中「自测要求」的事实与结论。" required="本节事实/结论、依据与引用（文档编号+章节）、可核对证据或未验证说明" good="TASK 的该节写明具体编号、条件、可观察结果/约束与证据位置（如 TASK-示例 对应章节）。" bad="只写“已按上游完成”“详见设计文档”或留空，无编号、无判定条件、无证据。" -->
覆盖合法持卡人冻结、无权限冻结、重复冻结三种场景；每条断言给出具体状态值或结果码，禁止仅断言不抛错。
- 模块依赖规则自动化测试（ArchUnit / Spring Modulith 等）须实际执行并在本节记录执行命令、退出码与报告路径，未执行不得写通过。

## 7. 依赖与风险

<!-- section-spec purpose="记录 TASK 依赖与风险，包含上游切片、共享集成点归属、构建/证据输出配置与跨 TASK 承接落项。" required="风险描述、概率/影响、缓解措施、验证方式、跨 TASK 承接编号与落项" good="TASK 的 §7 说明上游切片、共享路由/布局或构建配置由哪个承接 TASK 落项及验收点，并记录证据路径与构建配置的一致性风险。" bad="只写“依赖上游切片”，把共享集成点/构建配置留给口头遗留或只写“后续处理”，承接 TASK 未落项。" -->
依赖上游规则切片校验值保持一致；上游切片更新后必须先执行 docpack refresh 再继续开发。跨 TASK 承接的共享集成点、构建/证据输出配置或接口接线须登记承接 TASK 编号与衔接点，并在承接 TASK §4/§7 落项与验收；未落项不得开工或交付。

## 8. 完成判据（只读）

<!-- section-spec purpose="本节用于记录 TASK 中「完成判据（只读）」的事实与结论。" required="本节事实/结论、依据与引用（文档编号+章节）、可核对证据或未验证说明" good="TASK 的该节写明具体编号、条件、可观察结果/约束与证据位置（如 TASK-示例 对应章节）。" bad="只写“已按上游完成”“详见设计文档”或留空，无编号、无判定条件、无证据。" -->
写域内编译与自测通过、全部 AC 有用例映射、`TASK-CONTEXT-INCOMPLETE` 清零、sdlc-gate 门禁零 error，由正确性门禁与独立 Critic 判定是否达标（本节不手写通过结论）。

## 9. 开放问题

<!-- section-spec purpose="记录 TASK 中「开放问题」的未决事项、影响、期限与状态。" required="序号、问题、影响、期限、结论、状态" good="TASK 的该节写明具体编号、条件、可观察结果/约束与证据位置（如 TASK-示例 对应章节）。" bad="只写“已按上游完成”“详见设计文档”或留空，无编号、无判定条件、无证据。" -->
当前无未闭环开放问题；新增问题须登记影响、期限与状态。

<!-- table:open-questions -->

| 序号 | 问题 | 影响 | 期限 | 结论 | 状态 |
| --- | --- | --- | --- | --- | --- |

## 变更记录

<!-- section-spec purpose="本节用于记录 TASK 中「变更记录」的事实与结论。" required="版本、日期、修改人、变更说明" good="TASK 的该节写明具体编号、条件、可观察结果/约束与证据位置（如 TASK-示例 对应章节）。" bad="只写“已按上游完成”“详见设计文档”或留空，无编号、无判定条件、无证据。" -->
| 版本 | 日期 | 修改人 | 变更说明 |
| --- | --- | --- | --- |
| v0.1 | 2026-12-23 | 李聪 | 初始起草 |

<!-- table:change-map -->

| 编号/对象 | 原归属版本 | 变更类型 | 原编号/对象 | 说明 |
| --- | --- | --- | --- | --- |
