# SDLC v4.0 文档模板索引

> 本目录 21 份 Markdown 模板与模板索引由 tools/codegen/generate.mjs 依据 contracts/ 自动生成，模板版本 v4.0，包版本 4.0.0。禁止手工修改生成物；调整契约请改 contracts/ 后重新运行 Codegen。

## 使用规则

1. 按示例落位路径列所示的规范目录与文件名复制模板，替换示例编号、业务内容与 `code`，保持文件名与编号一致。
2. 保持 H2 章节标题与顺序与模板一致；frontmatter 保留 `code`（适用类型）、`title`、`template_version` 与领域关联字段，不添加流程性字段。
3. 示例表格行已满足正确性静态检查；填写正文时不得保留模糊词（如“正常、正确、符合预期、无异常、运行良好、友好提示”作为 AC 预期结果）或尖括号占位符。
4. TASK 任务包在声明上游引用后必须执行 `sdlc-gate docpack build` 生成切片快照，再运行 `lint` 校验。
5. 文档与代码的正确性由 `lint`、`docpack`、`trace`、`stage-check` 与独立 Critic 审查校验；模板只定义交付物结构、领域字段与示例数据。

## 模板索引

| 类型 | 模板文件 | 模板版本 | 示例落位路径（含文件名规则） | 必填扩展字段 |
| --- | --- | --- | --- | --- |
| PRD | requirement-outline-template.md | v4.0 | docs/requirements/prd-100-auth.md | （无额外必填字段） |
| MOD | module-requirement-template.md | v4.0 | docs/requirements/auth/auth-mod.md | 所属总纲 |
| FEAT | feature-card-template.md | v4.0 | docs/requirements/auth/auth-feat-01-login.md | 所属模块 |
| TD | technical-design-template.md | v4.0 | docs/design/auth/auth-td-001-design.md | 对应需求 |
| ADR | adr-template.md | v4.0 | docs/design/auth/auth-adr-0001-monolith.md | 所属模块、关联技术方案 |
| API | api-doc-template.md | v4.0 | docs/design/auth/auth-api-001-card.md | 关联接口项、所属技术方案 |
| DB | db-design-template.md | v4.0 | docs/design/auth/auth-db-001-card.md | 所属技术方案 |
| UIUX | uiux-spec-template.md | v4.0 | docs/design/auth/auth-uiux-001-login.md | 对应需求、对应特性 |
| TASK | task-pack-template.md | v4.0 | docs/tasks/auth-task-02-01-freeze.md | 所属特性、所属模块 |
| DELIVERY | delivery-note-template.md | v4.0 | docs/tasks/auth-delivery.md | 任务包、提交范围 |
| TP | test-plan-template.md | v4.0 | docs/testing/auth/auth-tp-001-plan.md | 对应需求、被测版本 |
| TC | test-case-template.md | v4.0 | docs/testing/auth/auth-test-cases.md | 特性、被测版本 |
| TR | test-report-template.md | v4.0 | docs/testing/auth/auth-tr-v1.0.0.md | 被测版本 |
| BUG | bug-registry-template.md | v4.0 | docs/testing/auth/auth-bugs.md | 适用域 |
| ITER | iteration-plan-template.md | v4.0 | docs/project/2026-iter-01-iteration-plan.md | 迭代编号 |
| RELEASE | release-plan-template.md | v4.0 | docs/project/v1-0-0-release-plan.md | 版本号 |
| RUNBOOK | ops-runbook-template.md | v4.0 | docs/operations/ops-runbook.md | （无额外必填字段） |
| INCIDENT | incident-review-template.md | v4.0 | docs/operations/20261223-inc-01.md | 故障编号 |
| SECURITY | security-incident-template.md | v4.0 | docs/operations/20261223-sec-01.md | 事件编号 |
| CR | change-request-template.md | v4.0 | docs/00-governance/changes/cr-20261223-001.md | 目标文档、目标章节、提出时间 |
| REVIEW | review-report-template.md | v4.0 | docs/00-governance/reviews/review-20261223-001-prd-100.md | 目标文档 |
