---
name: sdlc-to-requirements
description: 按契约编写/修订 PRD、MOD、FEAT，保证不越技术层、FR/AC 可测可追溯。写需求、拆模块或写验收标准时触发；不写接口与表结构。
version: "4.0.0"
---

# 需求三件套编写（PRD / MOD / FEAT）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：新建或修订 PRD、MOD、FEAT；补充 GBR/BR/FR/AC、业务规则与权限矩阵；把 sdlc-grilling 澄清结论落成正式需求。
- 不触发：写接口契约（用 sdlc-to-api）；写表结构/索引（用 sdlc-to-database）；拆开发任务（用 sdlc-to-tasks）。
- 触发者：任何人或 Agent 在需要时直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：业务诉求、访谈结论与上游需求文档（PRD → MOD → FEAT）。
- 交付物：PRD（需求总纲）、MOD（模块需求）、FEAT（特性卡）。
- 模板入口（`docs/00-governance/templates/` 下由 Codegen 生成，禁止手改）：
  - PRD：`docs/00-governance/templates/requirement-outline-template.md`（落位 `docs/requirements/`；文件名 `^prd-\d{3}-[a-z0-9-]+\.md$`；编号 `PRD-\d{3}`；必填：无额外必填字段）
  - MOD：`docs/00-governance/templates/module-requirement-template.md`（落位 `docs/requirements/`；文件名 `^[a-z0-9-]+-mod\.md$`；编号 `MOD-[A-Z][A-Z0-9]{1,15}`；必填：所属总纲）
  - FEAT：`docs/00-governance/templates/feature-card-template.md`（落位 `docs/requirements/`；文件名 `^[a-z0-9]+-feat-\d{2}-[a-z0-9-]+\.md$`；编号 `FEAT-[A-Z][A-Z0-9]{1,15}-\d{2}`；必填：所属模块）
- 契约与规范入口：`contracts/docs/types.json`、`contracts/docs/section-specs.json`、`contracts/conventions/id-patterns.json`、`contracts/api/contract.json`、`contracts/db/database.json`、`contracts/uiux/states.json`、`contracts/security/p0-overrides.json`、`contracts/security/secrets.json`、`contracts/grilling/questions.json`、`docs/standards/`（按领域）。

**需求硬约束**：
- 编号与文件名符合 `contracts/conventions/id-patterns.json` 且编号域一致（如 `prd-100-auth.md` ↔ `PRD-100`）。
- AC 可测：前提、操作、预期具体可观测；预期禁止模糊词（“正常”、“正确”、“符合预期”、“无异常”、“运行良好”、“友好提示”）；`对应 FR` 引用已定义 FR，每条 FR 至少 1 条 AC。
- H2 标题与顺序与模板一致；禁止占位符、全 `—` 假行与模板指引句残留；开放问题如实保留。
- 需求层禁止技术实现细节（SQL DDL/DML 语句、REST 接口路径/方法绑定、缓存 Key / Redis 键设计、物理字段类型/长度定义、超时毫秒/秒参数设定、代码类名后缀（Service/Controller/Mapper/Repository）、物理数据库表名（t_xxx 命名）、技术协议/中间件/性能指标实现选型词）；业务术语与权限矩阵全文一致并可核对。

## 3. 工作方式

1. 人类负责触发本 skill、提供业务信息与确认决策；本 skill 直接用 `node` / `pwsh` 执行脚本、门禁与修复循环。
2. 编写或修改前核对上游、模板与契约；禁止编造编号、引用、测试结果或证据；不明确处向用户确认或记入开放问题。
3. 产出或修改后运行正确性门禁与独立 Critic 命令（按需选择，均记录真实退出码）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <PRD/MOD/FEAT 路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G1
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <交付物路径> --json
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <交付物路径> --report <critic-report.json>
```

- 自动独立 Critic（单轮）：用 `review pack --file <交付物路径> --json` 取 target_hash/6 维度/内容，交只读、新上下文 Critic 子会话按 `contracts/review/review.json` 输出 `critic-report/v1` JSON（findings 含 severity/summary/evidence/suggestion），只报正确性问题，不逐字挑剔；再 `review submit --file <交付物路径> --report <critic-report.json>` 校验并记录 `.sdlc/reviews/<hash16>.json`。
- 阻断（blocker/major）必须修复，修复后重新 pack+submit 验证（可对原 findings 做 1 次针对性复检）；无阻断直接通过；每个交付物最多 1 轮独立 Critic（+至多 1 次复检），禁止无上限新开轮次；G5 `stage-check` 需 DELIVERY 的 `.sdlc/reviews` 通过记录，文档类交付物同样走该流程留证。
- 文档简洁聚焦：只写本层决策/契约/可验证内容，不复述上游全文与重复表格，不添加无消费者章节（保留模板必需章节与全部交付物要求）。
- trace 指引：维护 `docs/00-governance/traceability-matrix.md`（17 项结论为「是/不适用」并有依据、主表/证据行完整；可委派 sdlc-governance），按阶段解释：G1–G4 尚无 JUnit（或早期无 TC）时 `TRACE-COVERAGE-JUNIT` 覆盖项 exit 1 属预期，如实报告不阻断；G5 起 TC↔AC↔JUnit 映射必须清零。
- 质量优先：门禁或 Critic 报错必须修复；不得修改门禁、契约、模板生成物、删除失败测试或伪造证据。

## 4. 交付与自检

- 交付内容：改动与摘要、已执行命令及退出码、证据路径与证据等级（实测 / 静态核验 / 未验证）、遗留问题与下一步。
- 未实际执行的检查不得写为通过；不得宣称流程性签发或流程已完成；模板与契约生成物不得手改。
- 全部阻断问题修复并复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
