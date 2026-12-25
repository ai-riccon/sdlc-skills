# SDLC 2.0 模板目录说明

> 本目录 21 份 Markdown 模板与 openapi-skeleton.yaml 全部由 tools/codegen/generate.mjs 依据 contracts/ 自动生成，模板版本 v2.1，包版本 2.1.6。禁止手工修改生成片段；调整契约请改 contracts/ 后重新运行 Codegen。

## 使用规则

1. 按目标文档类型复制对应模板到示例落位路径列所示的规范目录与文件名，替换示例编号、业务内容与 `code`，保持文件名与编号一致。
2. 模板示例行已满足 sdlc-gate 静态检查；填写正文时不得保留模糊词（如“正常、正确、符合预期、无异常、运行良好、友好提示”作为 AC 预期结果），不得使用尖括号占位符。
3. TASK 任务包在声明上游引用后必须执行 `sdlc-gate docpack build` 生成 §3 切片快照，再运行 `lint` 校验。
4. REVIEW 评审报告必须通过 `sdlc-gate review-pack` → 隔离 Critic → `review-submit` 生成，不得手工伪造评审结论或报告哈希。
5. CR 与 BUG 关闭前必须补齐逃逸归因三字段（root_cause_stage、escaped_upstream_doc、should_gate_have_caught）及门禁回流改进项。
6. 前端接口对接使用同目录 `api-boundary-schema.template.ts`（openapi-typescript 生成类型 + zod 边界校验模板），禁止全局 snake_case/camelCase Map 转换。

## 模板索引

| 类型 | 模板文件 | 模板版本 | 示例落位路径（含文件名规则） | 必填扩展字段 |
| --- | --- | --- | --- | --- |
| PRD | requirement-outline-template.md | v2.1 | docs/requirements/prd-100-auth.md | 需求负责人 |
| MOD | module-requirement-template.md | v2.1 | docs/requirements/auth/auth-mod.md | 所属总纲、需求负责人 |
| FEAT | feature-card-template.md | v2.1 | docs/requirements/auth/auth-feat-01-login.md | 所属模块、需求负责人 |
| TD | technical-design-template.md | v2.1 | docs/design/auth/auth-td-001-design.md | 对应需求、技术负责人 |
| ADR | adr-template.md | v2.1 | docs/design/auth/auth-adr-0001-monolith.md | 所属模块、关联技术方案、决策人 |
| API | api-doc-template.md | v2.1 | docs/design/auth/auth-api-001-card.md | 关联接口项、所属技术方案 |
| DB | db-design-template.md | v2.1 | docs/design/auth/auth-db-001-card.md | 所属技术方案 |
| UIUX | uiux-spec-template.md | v2.1 | docs/design/auth/auth-uiux-001-login.md | 对应需求、对应特性 |
| TASK | task-pack-template.md | v2.1 | docs/tasks/auth-task-02-01-freeze.md | 所属特性、所属模块 |
| DELIVERY | delivery-note-template.md | v2.1 | docs/tasks/auth-delivery.md | 任务包、分支、提交范围 |
| TP | test-plan-template.md | v2.1 | docs/testing/auth/auth-tp-001-plan.md | 对应需求、被测版本 |
| TC | test-case-template.md | v2.1 | docs/testing/auth/auth-test-cases.md | 特性、被测版本 |
| TR | test-report-template.md | v2.1 | docs/testing/auth/auth-tr-v1.0.0.md | 被测版本 |
| BUG | bug-registry-template.md | v2.1 | docs/testing/auth/auth-bugs.md | 适用域 |
| ITER | iteration-plan-template.md | v2.1 | docs/project/2026-iter-01-iteration-plan.md | 迭代编号 |
| RELEASE | release-plan-template.md | v2.1 | docs/project/v1-0-0-release-plan.md | 版本号、发布负责人 |
| RUNBOOK | ops-runbook-template.md | v2.1 | docs/operations/ops-runbook.md | 运维人员 |
| INCIDENT | incident-review-template.md | v2.1 | docs/operations/20261223-inc-01.md | 故障编号、复盘负责人 |
| SECURITY | security-incident-template.md | v2.1 | docs/operations/20261223-sec-01.md | 事件编号、安全负责人 |
| CR | change-request-template.md | v2.1 | docs/00-governance/changes/cr-20261223-001.md | 目标文档、目标章节、提出方（角色/姓名）、提出时间、期望处置期限 |
| REVIEW | review-report-template.md | v2.1 | docs/00-governance/reviews/review-20261223-001-prd-100.md | 评审日期、评审类型、评审范围、评审依据、评审人、目标文档编号 |
