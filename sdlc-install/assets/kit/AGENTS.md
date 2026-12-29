# AGENTS.md

本文件是 Agent 在本仓库工作的入口。规范以 `docs/standards/` 为准，检查逻辑以 `docs/00-governance/scripts/sdlc-gate.cjs` 与 `contracts/` 为准。

<!-- SDLC-KIT:MANAGED:BEGIN version="4.0.0" -->
## SDLC 门禁托管区（由 sdlc-kit 自动维护，禁止手改）

- 套件版本：pack 4.0.0 / kit 4.0.0 / 模板 v4.0
- 交付物：22 类文档模板位于 `docs/00-governance/templates/`（原 21 类交付物不删减 + 新增 TASKLIST 活清单；由 Codegen 生成，禁止手改）；文档默认存放在 `docs/` 内，与代码同版本管理。
- 多文档与微服务拆分：中大型/多微服务项目可按业务域/产品线拆多个 PRD/MOD/FEAT/TD/API/DB/UIUX/TASK 文档（PRD 按业务域、MOD 按业务能力/限界上下文、FEAT 可独立验收且约 ≤15–20 条 AC；一个 TASK 是垂直切片，通常只覆盖一个微服务/部署单元/模块的 write_scope），编号全库唯一，由追溯矩阵与任务清单 `task-list.md`（与任务包同目录；多任务目录含根总览与明细分片）统一覆盖；拆分粒度见 `docs/standards/requirements-design-standard.md` 2.4 与 `technical-design-standard.md` 4.6。
- 文档子文件夹划分：按 `docs/README.md`「受管文档子文件夹划分策略」落位需求/设计/任务/测试文档：`requirements/<domain>/[<module>/]`、`design/<domain>/[<service>/]`、`tasks/<domain>/[<service>/]`、`testing/<domain>/[<service>/]`（域/服务/模块分组，单域小型项目兼容现有布局）；任务清单 `task-list.md` 与任务包同目录（任务包平铺 `docs/tasks/` 时用 `docs/tasks/task-list.md`；任务包在 `docs/tasks/<domain>/[<service>/]` 时用同目录 `task-list.md`；多任务目录根 `docs/tasks/task-list.md` 仅作总览）；`docs/00-governance/traceability-matrix.md` 固定根目录单例；`docs/project/` 与 `docs/operations/` 项目级平铺；归档镜像原相对路径 `docs/.archive/YYYYMMDD/原相对路径`（含所有子目录）；编号/文件名与 `code` 推导不随目录变化。
- 大规模项目分片：任务清单小项目与任务包同目录（平铺根用 `docs/tasks/task-list.md`；域目录用同目录 `task-list.md`，缺省/`清单模式: 明细`）；存在多个任务目录或上千任务时，根 `docs/tasks/task-list.md` 用 `清单模式: 总览` + §3 `task-list-index` 索引表（`task-order`/`task-progress`/`task-checklist`/`task-index` 保持空表），各任务目录维护与任务包同目录的明细分片（`docs/tasks/<domain>/[<service>/]task-list.md` 或 `task-list-<scope>.md`，`清单模式: 明细`，同一 FEAT 全部 AC 必须在同一分片，G5/G6 聚合全部分片）；追溯矩阵 17 项检查固定根 `docs/00-governance/traceability-matrix.md`，大项目主表可拆至 `docs/00-governance/traceability/<domain>/[<service>/]traceability-matrix.md` 或 `traceability-<scope>.md`，根加 `traceability-index` 索引且 FEAT 在根+分片恰好一次覆盖（见 `docs/README.md`「大规模项目分片与归档策略」）。`docs/project/`（ITER/RELEASE）与 `docs/operations/`（INCIDENT/SECURITY）、CR/REVIEW 可按年份/迭代/发布分组，RUNBOOK 保持根单例 `ops-runbook.md`；`docs/00-governance/error-codes.yaml` 项目级单文件不拆分；BUG 可按周期 `<period>-bugs.md` 拆分。
- 自上而下与影响同步：下游不得反向改写上游；下游发现上游矛盾/缺口须先按 `sdlc-change-request` 发起 CR 并加载对应领域技能（sdlc-to-requirements/tech-design/api/database/uiux）修订上游，过上游门禁与独立 Critic 后再同步下游/同级，不得由下游代写上游。CR 采用轻量流程：§2 `change-impact` 必须评估全部关联文档——先运行 `change impact --file <CR>` 自动计算实际变更文档、全部被引用关联文档与缺失行，再逐项登记 关系（本CR修订/下游/同级/新增）与处置（已同步/新增/活文档更新/核对无需修改/不适用）及依据；`CR-IMPACT-SYNC` 自动校验关联文档覆盖、变更来源/处置与 Git 基线实际 diff（处置=核对无需修改/不适用 却被实际修改即报错）、不追溯旧 CR 的后续替代版本；`BASELINE-IMMUTABLE` 校验已提交基线文档不得原地改写、删除/移走须原样归档到 `docs/.archive/YYYYMMDD/原相对路径` 且归档内容与基线一致；结构化引用须满足 `TRACE-DIRECTION`：禁止下游/执行/记录文档成为上游依赖或任务切片（TASK §2 task-refs 仅允许 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX，禁止 TP/TC/TR/BUG/DELIVERY/RELEASE/ITER 等；测试口径引用 FEAT 的 FR/AC，TASK 不嵌入可变测试结果；测试执行不得修改或刷新 TASK 迁就 TC 结果变更）；各类型显式上游声明字段与指定关系表（trace-map/dependency/test-cases 关联验收标准/bug-list 关联需求或用例/release-scope）须指向允许上游类型，普通目录/对照/证据表格引用不误判；`TRACE-DIRECTION` 清零。
- 定稿基线禁止原地改写：已通过阶段门禁并提交的受管文档/任务包不得原地改写；无冲突新增只建新文档/新编号且原文档不变（已定稿 PRD/MOD 的模块清单、功能需求清单/验收标准索引视为该版本基线快照，新增 MOD/FEAT/TD/API/DB/UIUX/TASK 无需回写旧 PRD/MOD，新文档以 `变更来源: CR-...`、CR 新增文档清单、追溯矩阵与任务清单纳入整体追溯，新 FEAT 声明 `所属模块`/`所属总纲`，新 MOD 声明 `所属总纲`）；冲突或已实现变更经 `sdlc-change-request` 新建替代文件（保留原编号段与 `code`，不覆盖原路径），原文档原样归档到 `docs/.archive/YYYYMMDD/原相对路径`，新文档 frontmatter 标 `version`/`原文档版本`/`变更来源`/`替代文档`，并在变更记录章节 `change-map` 变更标注表逐项标注 沿用/新增/修改/废止 与原归属版本（`LINEAGE-ARCHIVE-TRACE` 校验）；活文档仅 `docs/00-governance/traceability-matrix.md` 与任务清单 `task-list.md`（与任务包同目录；多任务目录含根总览与明细分片）可随进度更新（PRD、MOD、FEAT 同等适用）。已提交但缺 Critic 的存量文档补审：先只读 `review pack`/Critic/`review submit`；verdict=pass 仅留证；若 revise/blocking 不得以补审为名原地修改基线，须按 CR 新建替代版本并归档原文档。CR 文档本身为历史快照，旧 CR 不因后续替代版本继承 `变更来源` 被追溯重写；后续 CR 引用/关闭旧 CR 遗留项。
- 任务清单 `task-list.md`（TASKLIST 模板，须与任务包同目录）：第 2 节 `task-order` 给出任务执行顺序与并行调度（同执行顺序可并行、依赖任务与 TASK frontmatter `blocked_by` 一致、可并行任务与调度说明人类可读供开发调度 Agent，任务包列可链同目录任务包文件）；第 3 节进度总览计数；第 4 节全部有效 AC 的开发状态（未开始/开发中/开发完成/阻塞/不适用）与测试状态（未测试/测试中/测试通过/测试失败/阻塞/不适用）；第 5 节自下而上任务索引 TASK→AC→FR→FEAT→MOD；第 6 节遗漏与差异。由 `sdlc-to-tasks` 初始化、`sdlc-implement` 在 G5 后更新开发状态与交付证据、`sdlc-test-execution` 更新测试状态与证据、`sdlc-governance` 审计；`TASKLIST-CONSISTENCY` 校验同目录、执行顺序/并行/依赖顺序、覆盖与状态证据一致，G3/G5/G6 `stage-check` 要求存在且一致。
- 工作顺序：先读模板、规范与契约 → 产出或修改文档与代码 → 运行正确性门禁（零 error）→ 自动独立 Critic 只读审查（初始 `review pack` → Critic → `review submit`；阻断修复后 `review pack --recheck` → Critic → `review submit`）→ 预算内通过或超限停止上报 → 交付。
- 任务起点：开发类任务以 TASK 任务包（`docs/tasks/` 下）为入口，开发人员按与任务包同目录的 `task-list.md` §2 `task-order` 调度 Agent；编码前运行 `docpack verify`，严格按 `write_scope` 改动。TASK 切片在新模板 `slice_focus: focused` 下由 `docpack build/refresh` 按任务范围聚焦，保留通用规则/任务关联/跨模块约束并输出 `generatedBytes`（>200KB 须收窄或拆任务），不得为减体积删任务必需上下文；存量 TASK 无 `slice_focus` 保持全量切片兼容旧基线，重出任务包须设置 `slice_focus: focused`。
- 开放问题门禁：任一阶段存在未关闭开放问题（状态非已关闭/已解决/已确认/不适用等明确关闭值，或结论为空/待确认/待定/待讨论/占位）不得算完成、不得进入下一阶段；`stage-check` 以 `STAGE-OPEN-QUESTIONS` exit 1 机器阻断，须先经 `sdlc-grilling` 向用户澄清并回填结论/关闭状态后重跑。
- 强制澄清前置：需求/设计类技能（sdlc-to-requirements/tech-design/api/database/uiux）开始必须先调用 skill 工具加载并真实执行 `sdlc-grilling`，交互式直接向用户提问、记录答复并落盘 `.sdlc/grilling/`，回填开放问题结论/状态；用户未答复前禁止写/改正式文档，存在未关闭开放问题不得交付。
- 强制 TDD：`sdlc-implement` 开始编码前必须调用 skill 工具加载并真实执行 `sdlc-test-driven-development`（先失败测试→最小实现→重构，保留红/绿执行证据与 JUnit XML）；`sdlc-change-request` 触发的修复同样适用，禁止只在文字中声明 TDD。
- 必读规范：每个技能开始前必须实际读取其 `SKILL.md`「必读规范」列出的 `docs/standards/<名>-standard.md`；缺失或未读取即停止、不写/不改交付物。DELIVERY 逐章自检须含适用编码/安全规范强制条款核对、偏差与遗留。
- 上游/上下文门禁：所有技能开始前核对上游交付物齐备、上游 `stage-check` 通过、无未关闭开放问题、模板/契约/规范上下文充分；任一不满足立即停止、不写/不改任何交付物，列出缺失项与需用户补充信息；上游补齐后提示已解锁的本技能及下游操作/技能。
- 正确性门禁（在项目根执行；所有脚本由 Agent / skill 自动执行，人类只需触发 skill 并提供业务信息）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs version
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <文档路径>
node docs/00-governance/scripts/sdlc-gate.cjs docpack build|refresh|verify --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root . [--junit <xml>]
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G0..G8 [--task <TASK编号>]
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <文档> --json
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <文档> --recheck --json
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <文档> --report <critic-report.json>
node docs/00-governance/scripts/sdlc-gate.cjs change impact --file <CR> --json
```

- 自动独立 Critic（默认每审查周期 1 轮全量 + 至多 1 次阻断复检，预算定义见 `contracts/review/review.json` 的 `reviewBudget`）：每个交付物先用适用机器门禁跑至零 error，再用 `review pack --file <文档> --json` 取 target_hash/6 维度/内容，交只读、全新上下文 Critic 子会话按 `contracts/review/review.json` 输出 `critic-report/v1` JSON（首轮一次列全全部 blocker/major findings，findings 含 severity/summary/evidence/suggestion，只报正确性问题，不逐字挑剔），再 `review submit --file <文档> --report <critic-report.json>` 校验并记录 `.sdlc/reviews/<hash16>.json`（含当前周期 `attempts` 历史）；无阻断直接通过，minor 不触发复检。阻断（blocker/major）必须全部修复并重跑机器门禁后，用 `review pack --file <文档> --recheck --json` 取上一轮阻断 findings 与当前哈希，交全新只读 Critic 逐条核对原 findings 关闭并检查修复改动区回归，再 `review submit`；原阻断未全部关闭直接不通过；复检确认原阻断全关但发现修复引入的新阻断，可针对新阻断级联复检 1 次（单周期 Critic 调用总数≤3 次），原阻断未关闭不消耗级联例外。仅通过 schema 与当前 target_hash 校验并写入记录的有效提交计数，`REVIEW-SCHEMA-INVALID`、哈希过期或文件缺失等拒绝提交不计；上次结果 pass 后的新版本、CR 变更或新迭代开启新周期并重置预算，同一周期内修复不重置。预算用尽仍阻断须停止自动循环，保持未通过并如实报告剩余 findings、已尝试修复与所需信息，不得写通过，由人决定追加一轮或走 CR/重做；禁止无上限新开轮次；初始审查、复检与级联复检每轮均须派生全新只读 Critic 子会话，不得复用上一轮子会话上下文。Critic 不修改文件；`stage-check` 按阶段核对本阶段交付物（G1 PRD/MOD/FEAT；G2 TD/ADR/API/DB/UIUX；G3 TP/TC/TASK；G4 TASK；G5 DELIVERY；G6 TR/BUG；G7 RELEASE/ITER/RUNBOOK/SECURITY；G8 REVIEW/INCIDENT/CR；TASKLIST 活文档除外）的 `.sdlc/reviews` 通过记录，缺失/过期/阻断即阻断。
- trace/lint 预期：`trace` 要求 `docs/00-governance/traceability-matrix.md` 17 项结论按阶段填写「是/不适用」并附证据（未到阶段填不适用+当前阶段依据）、主表/证据行完整；G1–G4 仅缺 TC/JUnit 的 `TRACE-COVERAGE-JUNIT` exit 1 可预期，`TRACE-COVERAGE-ALL-ITEMS` 等待填核对项/孤立特性/引用错误必须清零；G5 起 TC↔AC↔JUnit 必须清零；初装空仓 `lint --repo-root .` 返回 exit 2 `GATE-ENV-NO-DOCS` 属预期，待首个受管文档后生效。
- Windows 中文编码：读取中文文件优先 UTF-8（`Get-Content -Encoding UTF8` 或专用读文件工具），写文件用 UTF-8 无 BOM；`install.ps1`/`install-kit.ps1` 输出已强制 UTF-8。
- 原则：结果正确性优先；门禁或 Critic 报错必须修复，不得修改门禁、契约或模板生成物，不得跳过测试、伪造证据或删除失败用例。
- 禁止手改：`docs/00-governance/templates/`、`docs/00-governance/scripts/sdlc-gate.cjs`、`contracts/` 与 TASK §3 生成区（由 `docpack build` 写入）。
- 项目原则与安全红线登记在 `.sdlc/constitution.yaml`；禁止明文凭据与敏感数据入库。
- 文档头保留 `code`（适用类型）、`version`、`title`、`template_version` 与领域关联字段，不添加流程字段；未执行的检查不得写成通过。
<!-- SDLC-KIT:MANAGED:END -->

<!-- PROJECT:CUSTOM:BEGIN -->
项目自定义约定写在此处，升级 kit 永不触碰本区块。
<!-- PROJECT:CUSTOM:END -->
