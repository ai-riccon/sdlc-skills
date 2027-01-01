# SDLC v4.0 文档模板索引

> 本目录 22 份 Markdown 模板与模板索引由 tools/codegen/generate.mjs 依据 contracts/ 自动生成，模板版本 v4.0，包版本 4.1.0；原 21 类交付物不删减，新增 TASKLIST 活清单模板。禁止手工修改生成物；调整契约请改 contracts/ 后重新运行 Codegen。

## 使用规则

1. 按示例落位路径列所示的规范目录与文件名复制模板，替换示例编号、业务内容与 `code`，保持文件名与编号一致；受管文档子文件夹划分（域/服务/模块分层、任务清单与任务包同目录、追溯矩阵根单例、归档镜像原相对路径、单域小型兼容）以项目内 `docs/README.md` 为准。
2. 保持 H2 章节标题与顺序与模板一致；frontmatter 保留 `code`（适用类型）、`version`、`title`、`template_version` 与领域关联字段，不添加流程性字段。
3. 示例表格行已满足正确性静态检查；填写正文时不得保留模糊词（如“正常、正确、符合预期、无异常、运行良好、友好提示”作为 AC 预期结果）或尖括号占位符。
4. TASK 任务包在声明上游引用后必须执行 `sdlc-gate docpack build` 生成 §3 上下文并运行 `lint` 校验；新模板 frontmatter 填 `covers_ac`（FEAT AC 编号数组，与 task-list 映射一致）并默认 `slice_focus: focused`，docpack 按任务范围做紧凑语义投影：仅保留任务相关 AC/FR/规则/接口/表/页面/约束并去重去噪，同时以 §2 需读章节为硬上界（支持 `§4.2` 等小数子章节，未声明章节不进入投影）；头部输出来源清单，输出 generatedBytes/contextCoverage/contextBytesBySource；生成区软预算 64KB，超限须收窄需读章节或拆分任务，不得删必需上下文；`TASK-CONTEXT-INCOMPLETE` 与 `TASK-SLICE-SET-MATCH` 须清零；存量 TASK 无 `slice_focus` 字段时保持原全量切片兼容，旧 `slice_focus: focused` 任务须 `docpack refresh` 重建紧凑上下文。
5. 文档与代码的正确性由 `lint`、`docpack`、`trace`、`stage-check` 与独立 Critic 审查校验；模板只定义交付物结构、领域字段与示例数据。
6. 变更记录章节的 `<!-- table:change-map -->` 表：初始版本保留空表；仅替代/修订版本（frontmatter 含 `替代文档`）填写，变更类型取 沿用/新增/修改/废止，每行填写 编号/对象、原归属版本、原编号/对象、说明。已定稿并提交的受管文档不得原地改写：无冲突新增只建新文档/新编号且原文档不变；冲突或已实现变更须新建新文件名（保留编号段使 code 与文件名编号一致，不覆盖原路径），将原文档原样归档到 docs/.archive/ 下 YYYYMMDD 日期目录的原相对路径，并在新文档 frontmatter 标注 `version`、`原文档版本`、`变更来源`、`替代文档`，在 change-map 表逐项标注新旧结构化定义（由 LINEAGE-ARCHIVE-TRACE 校验）。
7. TASKLIST 活文档须与任务包同目录（任务包平铺 docs/tasks 时用 docs/tasks/task-list.md；任务包在 docs/tasks/业务域目录（可再按服务分层）时用同目录 task-list.md）；内容包括任务执行顺序与并行调度（同执行顺序可并行、依赖取自 blocked_by）、进度总览、全部有效 AC 开发/测试状态与任务执行索引，开发与测试完成后及时更新；`TASKLIST-CONSISTENCY` 校验一致性，G3/G5/G6 要求存在且一致；多任务目录/上千任务按项目 `docs/README.md`「大规模项目分片与归档策略」使用根 `清单模式: 总览` + `task-list-index` 并列明细分片（同一 FEAT 全部 AC 同分片）。
8. CR 的 §2 影响 使用 `change impact --file CR路径` 自动计算本 CR 实际变更文档与全部被引用关联文档，并在 `change-impact` 表逐项登记 关系（本CR修订/下游/同级/新增）与处置（已同步/新增/活文档更新/核对无需修改/不适用）及依据验证证据；`CR-IMPACT-SYNC` 校验全部关联文档覆盖、处置与 Git 基线实际 diff 自洽（核对无需修改/不适用 与实际改写冲突即报错；旧 CR 不因后续替代版本继承 `变更来源` 被追溯重算），`BASELINE-IMMUTABLE` 校验原地改写与归档原文一致。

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
| TASKLIST | task-list-template.md | v4.0 | docs/tasks/task-list.md | （无额外必填字段） |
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
