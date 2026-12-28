---
name: sdlc-to-tech-design
description: 把需求转成技术方案（TD：边界、领域/数据模型、接口项登记、非功能与安全）及 ADR。写技术方案、系统设计或架构决策时触发。
version: "4.0.0"
---

# 技术方案与 ADR 编写（TD / ADR）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：编写或修订 TD 技术方案；重大选型编写 ADR；为 API/DB/UIUX/TASK 提供上游设计。
- 不触发：写 OpenAPI YAML 细节（用 sdlc-to-api）；写完整建表设计（用 sdlc-to-database）；拆任务（用 sdlc-to-tasks）。
- 触发者：任何人或 Agent 可直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：PRD/MOD/FEAT 与相关约束；`对应需求` 指向真实需求编号。
- 交付物：TD 技术方案与 ADR。
- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：
  - TD：`docs/00-governance/templates/technical-design-template.md`（`docs/design/`；编号 `TD-[A-Z][A-Z0-9]{1,15}-\d{3}`；必填：对应需求）
  - ADR：`docs/00-governance/templates/adr-template.md`（`docs/design/`；编号 `ADR-\d{4}`；必填：所属模块、关联技术方案）
- **必读规范（先实际读取 `docs/standards/<名>-standard.md`；缺失或未读即停）**：technical-design、api-design、mysql-database-design、secure-development、operations-observability、release-management、java-backend-coding、frontend-coding；契约入口 `contracts/`。

**设计硬约束**：
- 接口清单 `if-registry`：TD §7 登记 `IF-` 接口项；下游 API 的 `关联接口项` 只能引用已登记项。
- 需求追溯 `trace-map`：每条业务规则可定位到需求编号与关键验收标准，不引用不存在的编号。
- 开放问题须经 sdlc-grilling 回填结论/状态（已关闭/已解决/已确认/不适用）；未决项不得写成既定事实；安全、资金、数据与凭据红线不得静默降级。
- ADR 记录背景、可选方案、选定方案、被否决原因、影响约束与后续动作；决策理由与替代方案可核对。
- TD/ADR 定稿提交后不得原地改写：无冲突新增只建新文档；冲突或已实现变更走 `sdlc-change-request` 产出替代版本（新文件名+原文档归档 docs/.archive/YYYYMMDD/原相对路径+change-map 变更标注表），`LINEAGE-ARCHIVE-TRACE` 清零。
- 中大型/微服务须在 TD/ADR 说明服务边界/部署单元、模块（限界上下文）到服务映射、每服务数据主权（不共享）、交互与一致性取舍；可独立部署服务各自 TD/API/DB/ADR（域/服务编号），不混放多服务；拆分/通信/事务取舍记 ADR；目录按 docs/README.md 子文件夹策略落位 docs/design/<domain>/[<service>/]，归档镜像。
- **上游缺口处理**：PRD/MOD/FEAT 矛盾或缺口须先按 sdlc-change-request 发起 CR 并加载对应上游 skill（sdlc-to-requirements）修订、过 G1 门禁与独立 Critic 后再同步 TD/ADR；不得直接改需求文档。

## 3. 工作方式

**上游/上下文门禁**：开始前核对「G1 PRD/MOD/FEAT 齐备且 `stage-check --phase G1` 通过、开放问题关闭、sdlc-grilling 澄清完成」、上游 stage-check 通过、无未关闭开放问题（STAGE-OPEN-QUESTIONS；未关闭须停下向用户提问澄清回填，不得带未关闭问题继续或交付）、模板/契约/规范齐备；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；补齐后提示已解锁：G2 TD/ADR 完成并 `stage-check --phase G2` 通过，解锁 sdlc-to-api、sdlc-to-database、sdlc-to-uiux 与 G3 sdlc-to-testing/tasks。

**强制澄清前置（grilling）**：先调用 skill 工具加载并真实执行 `sdlc-grilling`，向用户提问并记录答复，落盘 `.sdlc/grilling/`，回填开放问题结论/状态（已关闭/已解决/已确认/不适用）后方可写文档；未答复前禁写文档，未关闭开放问题不得交付或进入下一阶段。

1. 人类触发；本 skill 用 `node`/`pwsh` 执行脚本、门禁与修复循环。
2. 禁编造编号、引用、测试结果或证据；不明确处向用户确认并回填开放问题，未关闭不交付。
3. 产出或修改后运行门禁与独立 Critic（记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TD/ADR 路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G2
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <交付物路径> --json
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <交付物路径> --report <critic-report.json>
```

- 自动独立 Critic：`review pack --file <交付物> --json` 取材料，交只读新上下文子会话按 `contracts/review/review.json` 出 `critic-report/v1`，`review submit --file <交付物> --report <critic-report.json>` 校验并记入 `.sdlc/reviews/<hash16>.json`；初始/复检/级联每轮均须新建 Critic 子会话，不得复用上一轮会话上下文。
- 预算（每周期）：1 轮全量（一次列全阻断）+ ≤1 次复检（`review pack --recheck`）；修复引入新阻断可级联 1 次（总≤3）；无效提交不计，通过/新版本/CR 重置；超限仍阻断须停上报、禁写通过；`stage-check` 核对本阶段交付物 `.sdlc/reviews` 通过记录（缺/过期/阻断即阻断；TASKLIST 活文档除外）。
- 文档简洁：只写本层决策/契约/可验证内容，不复述上游全文与重复表格，不加无消费者章节。
- trace 指引：维护 `docs/00-governance/traceability-matrix.md`：17 项按阶段填「是/不适用」+证据（未到阶段填不适用+依据），主表/证据行完整；G1–G4 仅缺 TC/JUnit 的 `TRACE-COVERAGE-JUNIT` 可 exit 1，其余 trace 清零；G5 起 TC↔AC↔JUnit 清零。
- 质量优先：门禁或 Critic 报错须修复；不得改门禁、契约、模板生成物、删失败测试或伪造证据。

## 4. 交付与自检

- 交付：改动摘要、已执行命令与退出码、证据与等级（实测/静态核验/未验证）、遗留问题与下一步。
- 未执行的检查不得写为通过；模板与契约生成物不得手改。
- 全部阻断修复复检通过后再结束；超限或无法完成时如实报告阻断与所需信息。
