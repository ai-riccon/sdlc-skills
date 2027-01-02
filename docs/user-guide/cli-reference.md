# CLI 参考（sdlc-gate v4.1）

> 读完能做什么：查到 v4 保留命令的用途、参数、退出码、示例与常见 `rule_id`，并知道旧命令已删除。

## 1. 调用方式与退出码

统一入口：`node docs/00-governance/scripts/sdlc-gate.cjs <命令> [子命令] [选项]`（项目根执行；开发态可用 `node tools/gate/dist/sdlc-gate.cjs`）。

| 退出码 | 含义 | 典型场景 |
|---|---|---|
| 0 | 通过 | 检查无阻断、Critic 无阻断 findings、命令成功 |
| 1 | 结果不正确或审查阻断 | `lint` / `docpack` / `trace` / `stage-check` 命中 error；`review submit` 报告非法或存在阻断 findings |
| 2 | 环境或参数错误 | 未知命令/参数、值参数缺值、`GATE-ENV-NO-DOCS`、`GATE-ENV-UNRECOGNIZED`、`GATE-ARGS-UNKNOWN`、`GATE-ENV-INTERNAL`、Node.js 版本过低（< 20） |

通用约定：

- 支持 `--json` 的命令输出单一 JSON 对象（`ok`、`exitCode` 等），退出码不变。
- `--repo-root <dir>` 指定项目根目录；省略时从当前目录向上查找 `.git` 或 `docs/00-governance`。
- 未知命令、未知参数与已删除命令一律 fail-closed（exit 2），不会静默忽略。
- 仅保留 9 组命令：`version`、`lint`、`docpack`、`trace`、`stage-check`、`review`、`change impact`（变更影响自动计算辅助）、`archive`（受控归档）、`report`（只读结果观测）。

## 2. version

用途：打印 pack / kit / 模板版本，用于确认项目 kit 与技能包一致。

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs version
node docs/00-governance/scripts/sdlc-gate.cjs version --json
node docs/00-governance/scripts/sdlc-gate.cjs --version --json   # 等价别名
```

- 参数：仅可选 `--json`。
- 输出：`packVersion`、`kitVersion`、`templateVersion`（v4.1.0 为 `4.1.0` / `4.1.0` / `v4.0`）。
- 退出码：`0` 成功；`2` 参数错误。

## 3. lint

用途：受管文档结构与内容正确性检查（模板/编号/占位/AC 可测/需求分层/API/DB/安全/切片等）。

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs lint --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/requirements/auth/auth-mod.md
node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/design/auth/auth-api-001-card.md --json
```

- 参数：`--path <文件或目录>`（可重复或逗号分隔；省略时扫描全仓受管文档）、`--all`、`--openapi <yaml>`、`--junit <xml>`、`--repo-root <dir>`、`--json`。
- 行为：只读；检查模板版本、H2 章节、表格列、占位符、编号唯一与一致性、AC 模糊词、可读性填充句、安全凭据扫描、需求侧技术泄漏、API/OpenAPI 契约匹配、DB 逻辑删除索引、TASK 切片/上下文覆盖一致性（`TASK-CONTEXT-INCOMPLETE`）、定稿变更/归档链（`LINEAGE-ARCHIVE-TRACE`）、基线不可变（`BASELINE-IMMUTABLE`，Git 仓库中对比基线检测原地改写与归档原文一致性）、任务清单一致性（`TASKLIST-CONSISTENCY`）、CR 影响同步（`CR-IMPACT-SYNC`）与结构化引用方向（`TRACE-DIRECTION`）等。TASK frontmatter `write_scope`/`doc_scope`（含 glob）显式声明的非受管辅助 Markdown（位于 `docs/` 受治理目录）不报 `LINT-TYPE-UNRECOGNIZED`，不计入 22 类受管文档、不要求模板章节/Critic/追溯，但仍执行密钥扫描；未被任何活动 TASK 声明的受治理目录未知文档仍报原错。
- 输出（`--json`）：`ok`、`exitCode`、`command`、`checkedCount`、`findings`（每项含 `rule_id`、`severity`、`file`、`line`、`message`）等。
- 退出码：`0` 无 error；`1` 存在 error 级 finding；`2` 参数/环境错误（如 `GATE-ENV-NO-DOCS`）。
- 常见 `rule_id`：
  - 环境与参数：`GATE-ENV-NO-DOCS`、`GATE-ENV-UNRECOGNIZED`、`GATE-ARGS-UNKNOWN`、`GATE-ENV-INTERNAL`
  - 结构与类型：`LINT-TYPE-UNRECOGNIZED`（TASK `write_scope`/`doc_scope` 显式声明的非受管辅助交付物除外）、`LINT-FRONTMATTER-SCHEMA`、`LINT-SECTIONS-EXACT`
  - 模板与占位：`LINT-TEMPLATE-VERSION`、`LINT-TABLE-ALL-NOT-FIRST`、`LINT-PLACEHOLDER-ZERO`（尖括号占位符与真实下划线占位符如 `__TODO__`/`____` 零容忍；路径/文件名/代码标识符中的合法双下划线如 `V1__BaselineSchema.java`、`__tests__/`、`__init__.py` 不误报）、`DOC-FILLER-ZERO`
  - 编号与内容：`LINT-ID-CONSISTENCY`、`LINT-ID-REPO-UNIQUE`、`LINT-ID-FORMAT-NO-SKIP`、`LINT-AC-TESTABLE`、`DOC-READABILITY`
  - 领域契约：`REQ-LAYERING-AST`、`API-OPENAPI-PARSE`、`API-CONTRACT-MATCH`、`API-IF-IN-TD`、`DB-LOGIC-DELETE`
  - 安全：`SEC-CRED-SCAN`、`SEC-MCP-ISOLATION`
  - 任务上下文与切片：`TASK-SLICE-SET-MATCH`、`TASK-UPSTREAM-MISSING`、`TASK-WRITE-SCOPE`、`TASK-CONTEXT-INCOMPLETE`（focused 任务范围 AC/FR/规则/端点/表/页面覆盖与 `covers_ac` 合法性）
  - 定稿变更与清单：`LINEAGE-ARCHIVE-TRACE`（替代版本/归档/CR 来源/`change-map` 标注与新旧结构化定义覆盖）、`TASKLIST-CONSISTENCY`（任务清单与任务包同目录、task-order 执行顺序/并行/依赖顺序、同执行顺序任务 `write_scope`/`doc_scope` 不重叠（write/write、doc/doc、交叉；共享活文档 `task-list.md`/`task-list-*.md`/`traceability-matrix.md`/`traceability-*.md` 与 `docs/00-governance/traceability/**` 在 doc_scope 中允许并行任务重合，宽泛 glob 仍保守按重叠处理）、覆盖/状态/计数/双向索引，含多任务目录总览索引与明细分片聚合）
  - 变更与方向：`BASELINE-IMMUTABLE`（Git 基线 diff：已提交受管文档原地修改、删除/移走未原样归档或归档不一致即阻断；仅 TASKLIST/矩阵活文档、TC 执行回填与 TASK 仅 §3 生成区/§2 校验值机器刷新豁免）、`CR-IMPACT-SYNC`（CR 评估全部关联文档：`change impact --file <CR>` 自动计算实际变更与关联文档/缺失行；`change-impact` 处置与变更来源/证据自洽且与基线 diff 冲突即报错；与 `BASELINE-IMMUTABLE` 同口径，TASK 仅 §3 生成区/§2 校验值机器刷新不视为 CR 实际改写；旧 CR 不被后续替代重追溯；无变更文档 CR 不强制）、`TRACE-DIRECTION`（禁下游/执行/记录文档作上游或切片：TASK §2 仅允许 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX；其他类型仅校验显式字段与指定关系表，普通目录/对照/证据表格引用不误判）
  - 追溯：`TRACE-GRAPH-FIELDS-ONLY`、`TRACE-ORPHAN-MATRIX`、`TRACE-COVERAGE-JUNIT`
  - 追溯（续）：`TRACE-TR-RELEASE-STATE`、`TRACE-COVERAGE-ALL-ITEMS`
  - 阶段与审查：`STAGE-CHECK-GATE`、`STAGE-OPEN-QUESTIONS`、`REVIEW-SCHEMA-INVALID`、`REVIEW-BLOCKING-FINDINGS`、`REVIEW-RESULT-STALE`
  - G5 证据绑定（`stage-check --phase G5 --task` 发射）：`G5-EVIDENCE-STALE`、`TASK-SCOPE-DIFF`、`TASK-PLAN-MISSING`、`TASK-PLAN-MISMATCH`
  - 规则全集与严重级别以 `contracts/rules.json` 为准（共 53 条）；`report` 不新增规则。

## 4. docpack

用途：按任务范围生成与校验 TASK §3 compact 上下文（语义投影）及 §2 引用校验值。

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs docpack build --path docs/tasks/auth-task-02-01-freeze.md
node docs/00-governance/scripts/sdlc-gate.cjs docpack refresh --task TASK-AUTH-02-01
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task TASK-AUTH-02-01 --json
```

- 子命令：
  - `build`：按 §2 引用、§2 需读章节硬上界与任务范围写入 §3 生成区并回填校验值；新模板 TASK frontmatter 填 `covers_ac`（FEAT AC 编号数组，支持逗号/区间；与 task-list 映射一致）并默认 `slice_focus: focused`。需读章节支持 `§N`、`§N.M` 小数子章节与 `N-M` 区间；focused 投影不会包含未声明章节（以 §2 为硬上界），应声明最少必要章节。focused 做任务范围驱动的语义投影（优先 `covers_ac`，回退 task-list/正文/所属 FEAT；无法确定维度保守回退全部）：PRD/MOD/FEAT/TD/ADR/API/DB/UIUX 仅保留实现必需 AC/FR/规则/契约/约束并去重去噪，使用紧凑区块标记 + 头部来源清单（doc/path/version/包含与省略章节/哈希）；输出 generatedBytes/contextCoverage/contextBytesBySource，软预算 64KB（>64KB `sizeWarning` 提示收窄需读章节或拆分任务，不得删必需上下文）；`TASK-CONTEXT-INCOMPLETE` 校验覆盖（`covers_ac` 非法或上游不存在亦报错）。存量 TASK 无 `slice_focus` 保持原全量切片兼容；旧 `slice_focus: focused` 任务须 `refresh` 重建紧凑上下文。
  - `refresh`：与 build 同路径，用于上游变化或旧 focused 任务升级后刷新。
  - `verify`：只读核验切片与校验值一致、上游可用/新鲜、生成区未被手改、任务范围覆盖（`TASK-CONTEXT-INCOMPLETE`）与过滤参数一致；省略子动作默认 `verify`；输出单包生成区/总计字节、覆盖摘要与 64KB 体积提示。
- 参数：
  - `--path <TASK 路径>` 或 `--task <TASK 编号>`（省略时处理全部 TASK）。
  - 可选 slice 过滤：`--filter-fr` / `--filter-ac` / `--filter-module` / `--clear-filter`。
  - 通用：`--repo-root <dir>`、`--json`。
- 约束：TASK §2 引用的上游必须存在，且仅允许 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX 上游文档（引用 TC/TP/TR/BUG/DELIVERY/RELEASE/ITER 等下游测试/发布/记录文档时 build/refresh/verify 报 `TRACE-DIRECTION` 并拒绝；测试口径请引用 FEAT 的 FR/AC）；禁止手改 §3 生成区与 §2 校验值。
  - `verify` 的过滤参数须与上次 build/refresh 持久化的 `slice_filter` 一致。
  - 归档解析：`docs/.archive/**/*.md` 单独加载为 `archivedDocs`（不参与活动 lint），按去掉 `docs/.archive/YYYYMMDD/` 后的原相对路径分类；活动文档未命中时按原相对路径（或后缀）回退匹配归档。旧 TASK §2 原路径定位时解析归档旧版本切片（哈希有效，旧 TASK 无需改/归档）；新替代文档用新路径。
  - 编号引用与路径定位同时存在且路径命中归档旧版本（同 `code`）时优先路径定位的归档文档；仅按编号引用时优先活动文档。
- 输出（`--json`）：`ok`、`exitCode`、`command`、`writeMode`、`tasks`、`findings`。
  - `tasks` 每项含 `file`、`ok`、`generatedBytes`/`generatedKB`/`totalBytes`/`totalKB`、`sizeWarning`（生成区 >64KB 时提示收窄或拆分任务）、`contextCoverage`、`contextBytesBySource`（按来源字节分解）及 `written`/`changed`/`sliceCount` 或 `error`；verify 变体含 `findingCount`。
- 退出码：`0` 成功/一致；`1` 切片不一致/上游缺失/手改或覆盖缺失；`2` 未找到目标 TASK（`GATE-ENV-NO-DOCS`）或参数错误。
- 常见 `rule_id`：`TASK-SLICE-SET-MATCH`、`TASK-UPSTREAM-MISSING`、`TASK-WRITE-SCOPE`、`TASK-CONTEXT-INCOMPLETE`、`TRACE-DIRECTION`（TASK §2 引用了下游/非受管文档）。

## 5. trace

用途：追溯矩阵、17 项覆盖检查、引用有效性与 JUnit 测试证据校验。

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root . --junit .sdlc/evidence/junit.xml --json
```

- 参数：`--repo-root <dir>`、`--path <文件或目录>`（限定检查范围）、`--junit <xml>`、`--json`。
  - `--junit <xml>`：校验 JUnit 良构、存在实际 testcase、全部通过、与 TC/AC 映射。
- 行为：只从结构化字段、关系表、矩阵抽取追溯边，散文提及不产生合法追溯边；矩阵引用的特性/模块/事件必须真实存在；CR `目标文档` 编号可存在于活动文档或归档文档；同时执行目标范围内文档的 `LINEAGE-ARCHIVE-TRACE`、`BASELINE-IMMUTABLE`、`TASKLIST-CONSISTENCY`、`CR-IMPACT-SYNC` 与 `TRACE-DIRECTION`（`trace --repo-root .` 会覆盖全仓活动文档）。
- 输出（`--json`）：与 `lint` 相同的 GateResult 结构（`ok`、`exitCode`、`checkedCount`、`findings`）。
- 退出码：`0` 无 error；`1` 追溯缺口或 JUnit 证据无效；`2` 环境/参数错误。
- 常见 `rule_id`：
  - `TRACE-GRAPH-FIELDS-ONLY`、`TRACE-ORPHAN-MATRIX`、`TRACE-COVERAGE-JUNIT`
  - `TRACE-TR-RELEASE-STATE`、`TRACE-COVERAGE-ALL-ITEMS`
  - `LINEAGE-ARCHIVE-TRACE`、`BASELINE-IMMUTABLE`、`TASKLIST-CONSISTENCY`、`CR-IMPACT-SYNC`、`TRACE-DIRECTION`

## 6. stage-check

用途：校验 G0–G8 阶段交付物存在性与结果正确性（阶段定义见 `contracts/workflow/phases.json`）。

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G0 --json
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G5 --task TASK-AUTH-02-01
```

- 参数：`--phase G0..G8`（必填）、`--task <TASK 编号>`（G4/G5 按任务核对时使用）。
  - `--junit <xml>`（默认扫描 `.sdlc/evidence/*.xml`）、`--repo-root <dir>`、`--json`。
- 各阶段检查内容：
  - G0：kit 基座与 `.sdlc/constitution.yaml`；基座含 `contracts/meta.json`、`contracts/docs/types.json`、模板、规范、`sdlc-gate.cjs`。
  - G0 Constitution：结构可解析、`project` / `principles` 非占位。
  - G0 kit 漂移：校验 `docs/00-governance/kit-manifest.json` 中 `policy=replace` 条目的 `kitSha256`，缺失或漂移报 `STAGE-CHECK-GATE`；文本按 LF 规范化字节计算哈希（CRLF/LF 检出差异不误报，二进制原样），全部一致时写入 evidence。
  - G1：PRD、MOD、FEAT；G2：TD、ADR（API/DB/UIUX 条件性不阻断）。
  - G3：TP、TC、TASK 与 TASKLIST（任务清单 task-list.md 必须存在且与任务包同目录，并通过 `TASKLIST-CONSISTENCY`）；G4：TASK 就绪（引用切片/生成区哈希、`write_scope`、lint）。
  - G5：TASKLIST 存在并 lint；DELIVERY（按 `--task` 匹配 `任务包`）、JUnit 证据、已存储且无阻断的 Critic 审查结果。指定 `--task` 时还校验：TASK 在 `task-index`/checklist 且存在活动 DELIVERY（共享 AC 按已交付事实判定 `开发完成/开发中`）；`.sdlc/plans/<TASK>.json` 合法存在（否则 `TASK-PLAN-MISSING`）；审查记录 `evidence_hash` 与当前交付证据一致（否则 `G5-EVIDENCE-STALE`；Git 取基线到工作区/未跟踪改动与代码/JUnit/计划哈希，非 Git 用 `declared`；提交后按记录冻结文件集复核保持稳定；Git 模式下前序任务冻结的代码文件若在后续任务中变化/被删除，仅当全部差异都被其他有效 pass 审查记录的证据快照覆盖（当前同 path+sha256 出现在其 `evidence.code_files[]`，或删除路径出现在其 `changed_files` 且其快照已无该文件；来源记录须 `mode: git` 且自身 `evidence_hash` 等于其 `evidence` 规范化哈希，排除当前记录自身）才视为已被后续已审查任务继承而不报 stale，计划/JUnit 变化与未被覆盖的代码变更仍报 stale；JUnit 仅绑定计划 `verification[].evidence` 声明的 XML（无声明回退 `.sdlc/evidence/*.xml`），缺失即阻断；缺 `evidence_hash` 的旧记录须重新 `review pack`/`submit`）；改动文件在 TASK `write_scope`/`doc_scope` 且不触碰 kit 受保护路径（否则 `TASK-SCOPE-DIFF`；允许 `.sdlc/evidence/`、`.sdlc/plans/`、`.sdlc/reviews/`）；计划外代码文件未在 DELIVERY §3 登记（否则 `TASK-PLAN-MISMATCH`）。
  - G6：TR、TASKLIST（全部活动 FEAT 的全部有效 AC 在 checklist 中存在且 `开发状态` ∈ 开发完成/不适用、`测试状态` ∈ 测试通过/不适用，否则 `STAGE-CHECK-GATE` 列出未完成 AC）、JUnit 证据；BUG 零缺陷时不强制建档。
  - G7：RELEASE、ITER、RUNBOOK（SECURITY 条件性）。
  - G8：REVIEW 质量复盘/审查记录（INCIDENT、CR 条件性）。
  - Critic 覆盖（G1–G8）：按阶段核对本阶段交付物当前哈希的 `.sdlc/reviews` 通过记录：G1 PRD/MOD/FEAT；G2 TD/ADR/API/DB/UIUX；G3 TP/TC/TASK；G4 TASK（指定 `--task` 时只核对指定 TASK）；G5 DELIVERY；G6 TR/BUG；G7 RELEASE/ITER/RUNBOOK/SECURITY；G8 REVIEW/INCIDENT/CR；TASKLIST 活文档除外。缺失报 `STAGE-CHECK-GATE`、过期报 `REVIEW-RESULT-STALE`、阻断报 `REVIEW-BLOCKING-FINDINGS`（消息按阶段编号，如 `G2 要求独立 Critic 审查结果`）。
  - 阶段内命中的文档类型同时运行 `lint` 规则。
  - 开放问题门禁（G0–G8 全阶段，规则 `STAGE-OPEN-QUESTIONS`）：扫描所有受治理文档的 `open-questions` 表；存在未关闭行（状态不属于 `已关闭`/`已解决`/`已确认`/`不适用`/`关闭` 等明确关闭值，或结论为空/仍为 `待确认`/`待定`/`待讨论`/`—`/占位）即报 error 并 exit 1，提示先经 `sdlc-grilling` 向用户澄清并回填结论/关闭状态后重跑；表为空、全部已关闭/不适用或无该表则通过；REVIEW 的「待确认项」章节不误判。
- 输出（`--json`）：`ok`、`exitCode`、`command`、`phase`、`phaseName`、`evidence`、`notChecked`、`findings` 等。
- 基线保护：`BASELINE-IMMUTABLE` 以 `SDLC_BASE_REF`（未设置时按默认基线解析）为比对基线；无 `.git`、无 HEAD 或基线不可解析时不静默跳过，而是在 `notChecked` 中显式标注「基线保护未执行/已降级」。
- 退出码：`0` 阶段交付物齐全且无 error；`1` 缺失或存在阻断问题；`2` 参数/环境错误。
- 常见 `rule_id`：`STAGE-CHECK-GATE`、`STAGE-OPEN-QUESTIONS`、`REVIEW-BLOCKING-FINDINGS`、`REVIEW-RESULT-STALE`、`G5-EVIDENCE-STALE`、`TASK-SCOPE-DIFF`、`TASK-PLAN-MISSING`、`TASK-PLAN-MISMATCH`。
  - 另含 `REVIEW-SCHEMA-INVALID`、`REVIEW-RECORD-TAMPERED`、`TRACE-COVERAGE-JUNIT`、`TASKLIST-CONSISTENCY`、`LINEAGE-ARCHIVE-TRACE`、`BASELINE-IMMUTABLE`、`CR-IMPACT-SYNC`、`TRACE-DIRECTION` 与对应文档的 `lint` 规则。
  - 证据可信度（v4.1）：`REVIEW-SESSION-MISSING`、`REVIEW-SESSION-NOT-ISOLATED`、`REVIEW-STANDARDS-EVIDENCE-INVALID`、`REVIEW-VERIFICATION-RUNS-MISSING`、`REVIEW-MANUAL-MISSING`（`review submit` 侧校验）与 `REVIEW-RECORD-TAMPERED`（记录 `record_hash` 与内容不一致，`stage-check` 侧校验，须重新 `review pack`/`submit`）；`EVIDENCE-JUNIT-META` 为 P1（`junitMetadata=required` 时 JUnit 缺执行时间/CI 运行链接或时间戳非法，默认 `advisory` 不阻断）。

## 7. change impact（变更影响自动计算）

用途：自动计算一个 CR 的实际变更文档与全部被引用关联文档，输出 `change-impact` 缺失评估行，简化 CR 影响分析但不替代语义判断。

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs change impact --file docs/00-governance/changes/cr-20261223-001.md --json
```

- 算法：`targets` 为 CR `目标文档` 解析到的文档（仅参考信息，区分为活动/归档）；`changed` 取活动文档中 `变更来源` 含该 CR 且未被后续 CR 替代的文档（与 `CR-IMPACT-SYNC` 一致，期望处置=已同步/新增）；`related` 取结构化引用图中引用 `changed` 的所有活动下游/同级文档（CR/REVIEW 除外，跳过本 CR 之后新增或已被后续 CR 替代的文档，与门禁覆盖规则一致）；并与 CR §2 `change-impact` 表比对得到 `missing`（缺失行、无有效处置、依据占位、活文档更新误用或与基线实际 diff 冲突导致无效）。
- 输出（`--json`）：`ok`、`exitCode`、`command`、`complete`（变更文档与全部关联文档是否均已有效登记）、`cr`、`cr_code`、`targets`、`changed`（含 `expected` 与 `disposition`）、`related`（含 `disposition` 当前有效处置或 `null`、`relatedTo` 引用来源）、`missing`（含 `kind: changed|related`）、`message`、`findings`。
- 退出码：`0` 报告生成成功（`complete=false` 表示仍需补齐 `missing` 行）；`2` 未找到 CR 文档或参数错误。
- 自动化定位：CR 仍必须评估全部关联文档；本命令负责发现遗漏，`CR-IMPACT-SYNC` 在 `lint`/`trace`/`stage-check` 中硬阻断缺失行、与 Git 基线实际 diff 冲突的 `核对无需修改/不适用` 以及违背 `变更来源` 的处置。

## 8. review pack / review submit

用途：支撑轻量自动独立 Critic：`review pack` 输出只读审查材料，`review submit` 校验并记录 Critic 结果。

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file docs/requirements/auth/auth-mod.md --author-session <作者会话> --json
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file docs/requirements/auth/auth-mod.md --report critic-report.json --author-session <作者会话> --json
```

- 参数：`--file <文档>` 与 `--files <doc1,doc2,...>` 互斥；批量 `--files` 可重复或逗号分隔；`--recheck` 仅支持单文档 `review pack --file`；`--report` 仅用于 `submit`；`--author-session <id>`（回退 `SDLC_AUTHOR_SESSION`）在 `pack` 与 `submit` 均可传：`pack` 用于在材料中标注 `author_session` 并生成会话隔离指令（不校验、不阻断），`submit` 在 `sessionIsolation=enforce` 时必填，缺失即 `REVIEW-SESSION-MISSING` exit 1 且不写审查记录。
- 退出码：`0` 无阻断；`1` 报告非法（`REVIEW-SCHEMA-INVALID`）、证据可信度校验失败或存在阻断 findings（`REVIEW-BLOCKING-FINDINGS`）；`2` 目标/报告不存在、参数错误或批量目标重复（`GATE-ARGS-UNKNOWN`）。
- 报告 Schema、审查记录字段、预算计数、批量 `bundle_hash`/`targets[]` 与证据可信度（会话隔离、规范条款引用、DELIVERY 抽样复跑、记录哈希链、`.sdlc/review-policy.json` 策略）详见 [review-reference.md](review-reference.md)。
- 不要求人工派发、签卡或签名；技能自动派生只读新上下文 Critic 并直接使用结果。

## 9. report（只读结果观测）

用途：从仓库现有记录只读聚合结果观测指标，不写文件、不新增规则或阻断。

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs report --repo-root . --json
```

- 参数：`--repo-root <dir>`、`--json`；不接受位置参数或其他参数（未知参数 fail-closed exit 2）。
- 聚合范围：`.sdlc/reviews/*.json`（审查数、通过/阻断/非法记录、`attempts` 分布、通过率与首轮通过率、finding 维度/严重度分布、`withEvidenceHash`、`bundleHashRecords`/`uniqueBundleHashes`、每条记录摘要）、活动 TASK 生成区体积（复用 docpack 计算字节，>64KB 计数与提示）、DELIVERY 证据与计划覆盖（关联 `.sdlc/reviews` 的 `reviewedPassed`、`evidenceHash`、`.sdlc/plans/<TASK>.json` 是否存在）、受管文档计数（总数/未识别/按类型/CR/TR/BUG）、可选 `.sdlc/evals/summary.json`（须 `schema_version: eval-report/v1`，输出 `passRate`/`ok`/`generatedAt`/`summary`）。
- `--json` 顶层字段：`ok`、`exitCode`、`command:"report"`、`readOnly:true`、`repoRoot`、`durationMs`、`findings`（成功时为空数组）、`reviews`、`tasks`、`deliveries`、`documents`、`evals`、`summary`。
  - `reviews`：`available`、`directory`、`total`、`passed`、`blocking`、`invalidCount`、`totalAttempts`、`attemptsHistogram`（`1`/`2`/`3+`）、`passRate`、`firstPassRate`、`totalFindings`、`findingsByDimension`、`findingsBySeverity`、`withEvidenceHash`、`bundleHashRecords`、`uniqueBundleHashes`、`integrity`（`policy` 快照、`sessionEvidence`/`sessionIsolated`/`standardsEvidence`/`citedClauses`/`verificationRuns`/`manualReview`/`coverageEvidence`/`chained`/`chainBroken`/`unchained`）、`records[]`（`file`/`target`/`verdict`/`passed`/`blocking_count`/`finding_count`/`attempts`/`bundle_hash`/`has_evidence_hash` 及完整性标记 `has_session`/`session_isolated`/`standards_count`/`verification_runs`/`has_manual_review`/`chain_ok`）。
  - `tasks`：`available`、`count`、`averageGeneratedBytes`、`maxGeneratedBytes`、`over64KB`（兼容别名 `over200KB` 同值）、`perTask[]`（`code`/`file`/`generatedBytes`/`totalBytes`/`sizeWarning`/可选 `contextBytesBySource`/`maxSourceCode`/`maxSourceKB`/`coverageComplete`/`error`）。
  - `integrity.coverageEvidence`：含 `coverage` 字段的审查记录数（`review submit` 将报告 `coverage` 写入记录并纳入 `record_hash`）。
  - `deliveries`：`available`、`count`、`reviewedPassed`、`withEvidenceHash`、`withPlan`、`perDelivery[]`（`code`/`file`/`task`/`reviewFile`/`reviewedPassed`/`hasEvidenceHash`/`planExists`/`planPath`）。
  - `documents`：`available`、`total`、`unrecognized`、`byType`、`cr`、`tr`、`bug`；`evals`：`available`、`path`、`schema_version`、`passRate`、`ok`、`generatedAt`、`summary` 或 `reason`；`summary` 为各段关键计数/比率的聚合对象。
- 退出码：`0` 聚合成功（即使无文档/审查记录，`summary` 仍输出且 `ok:true`）；`2` 项目根不存在/不是目录（`GATE-ENV-NO-DOCS`）或内部异常（`GATE-ENV-INTERNAL`），JSON 模式输出 `ok:false`/`exitCode:2`/`rule_id`/`message`。
- 只读保证：不写文件、不修改审查记录/TASK/证据，不参与门禁阻断；`report` 不属于 `lint`/`trace`/`stage-check` 的检查项。

## 10. archive（受控归档）

用途：把 `docs/` 下的定稿文档或关联契约文件（如 OpenAPI）原样移动到 `docs/.archive/YYYYMMDD/原相对路径`，供 CR 替代版本流程使用；在 OpenCode guard 默认保护 `docs/.archive` 写入的情况下由 gate 命令完成受控归档，不绕过保护。

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs archive --file docs/requirements/auth/auth-feat-01-login-session.md --date 20270103
node docs/00-governance/scripts/sdlc-gate.cjs archive --file docs/design/rbac/rbac-api-001-auth.openapi.yaml --date 20270103 --json
```

- 参数：`--file <文档路径>`（必填，项目根内 `docs/` 下普通文件，且不得位于 `docs/.archive/`、模板或脚本目录）、`--date <YYYYMMDD>`（可选，默认当前日期）、`--repo-root <dir>`、`--json`。
- 行为：源文件字节原样复制到归档路径后删除源文件；目标已存在时拒绝覆盖；`--date` 非法、源不存在、越界或非 `docs/` 路径 fail-closed exit 2。
- `--json` 输出：`ok`、`exitCode`、`command:"archive"`、`source`、`archived`、`date`、`bytes`、`sha256`、`message`；失败时含 `rule_id`（`GATE-ARGS-UNKNOWN` 或 `GATE-ENV-NO-DOCS`）与 `message`。
- 退出码：`0` 归档成功；`2` 参数错误或归档失败（`GATE-ARGS-UNKNOWN` / `GATE-ENV-NO-DOCS`）。

## 11. 配套安装器（非 gate 子命令）

```powershell
pwsh -NoProfile -File install.ps1 [-Target <技能目录>] [-Check] [-Force]
pwsh -NoProfile -File sdlc-install/scripts/install-kit.ps1 -Action init|check|upgrade -ProjectRoot <项目> [-BackupConflicts] [-Json]
```

- `install.ps1`：安装 17 个 `sdlc-` 技能到 `~/.agents/skills`（默认）；`-Check` 只读比对；`-Force` 覆盖前备份。
  - `-Check` 退出码：一致 `0` / 差异 `1` / 环境错误 `2`；未加 `-Force` 有差异时跳过并 exit 1。
  - 成功后写 `.sdlc-skills-install.json`：版本字段、`installedAt`、`skills` 哈希与 `source*` 字段。
  - 具体字段：`packVersion`、`kitVersion`、`templateVersion`、`sourceCommit`、`sourceBranch`、`sourceDirty`。
- `install-kit.ps1 -Action init`：复制 kit 文件；同名不同内容的 replace 文件未加 `-BackupConflicts` 时零写入 exit 2。
  - 创建 `.sdlc/constitution.yaml` 与 `docs/00-governance/kit-manifest.json`；成功 exit 0。
  - `-Json` 纯 JSON 输出（`created`、`totalCreated`、`overwritten`、`merged`、`keptSame`、`keptLocal` 等）。
- `-Action check`：缺 manifest exit 2；比对 kit 托管文件哈希与版本；无漂移 exit 0，有漂移 exit 1。
- `-Action upgrade`：更新 replace 文件与托管块（覆盖前备份到 `.sdlc-backup/<时间戳>/`）。
  - 保留 living 与 seed 本地内容；移除本地未改动的旧托管文件（备份后）；写 manifest；成功 exit 0，环境错误 exit 2。

## 12. 已删除的旧命令

以下旧流程命令已全部删除，调用返回 exit 2（未知子命令）：角色/授权/上下文/租约（旧 `context`、`exec`、`handoff`、`runners`）；签批/评审卡（`approve`、`approval-payload`、`review-self`、`review-prepare`、旧 `review-submit`、`review-card*`、`review-pack`、`review-status`、`obligations`）；例外/审计/度量（`exception*`、`audit`、`metrics`、`rework*`、`reflow`、`converge`、`retry`）；其他旧门禁（`check`、`matrix`、`pre-release`、`check-diff`、`inventory`、`dependency-index`、`sync-standards`、`migrate`、`gate`）。

## 12. 定稿变更、归档与 TASKLIST 约定

- 基线：已通过阶段门禁并提交的受管文档/任务包为定稿基线，不得原地改写；活文档仅 `docs/00-governance/traceability-matrix.md` 与任务清单 `task-list.md`（同目录；多目录含根总览+分片）；G6 可原地回填 TC 结果/证据（设计变更仍须 CR）。已定稿 PRD/MOD 清单为快照，不冲突新增 MOD/FEAT/TD/API/DB/UIUX/TASK 不回写旧文档（新文档写 `变更来源: CR-...`，新 FEAT/MOD 声明所属模块或总纲）。
- 替代/修订：新建新文件名（保留原编号段与 `code`、不覆盖原路径），原文档原样归档到 `docs/.archive/YYYYMMDD/原相对路径`（跳过活动校验但保留原文），新文档 frontmatter 含 `version`、`原文档版本`、`变更来源`（活动 CR 编号）、`替代文档`（归档路径）及变更记录章节 `change-map` 表（列：`编号/对象`、`原归属版本`、`变更类型`、`原编号/对象`、`说明`；类型 ∈ 沿用/新增/修改/废止；覆盖新旧结构化定义 AC/FR/BR/GBR/IF/API_ITEM/DB 表名，旧编号不得标新增；无结构化定义文档至少 1 行）。PRD/MOD/FEAT 同等适用，`LINEAGE-ARCHIVE-TRACE` 校验。
- 拆分粒度：按业务域/产品线拆 PRD、按能力/限界上下文拆 MOD（只归一个 PRD）、FEAT 只属一个 MOD（约 ≤15–20 条 AC）；TASK 按功能端到端垂直切片拆分——同一功能/同一 FEAT 的前端、后端、数据库迁移与测试放同一 TASK（同一服务/部署单元 `write_scope` 同时含前后端，`allowed_commands` 匹配技术栈），不得按技术层或前端/后端拆成多个 TASK；仅跨独立部署单元/微服务按服务拆并用 `blocked_by`/集成验证衔接；单 TASK 超 64KB/过大先收窄 §2 需读章节（支持 `§N.M` 小数子节，§2 为 focused 投影硬上界，未声明章节不进入投影），仍超限按同一 FEAT 内聚 AC 子集拆且每片端到端、AC 不重叠；平台基座可单独前置；微服务为部署单元，由 TD/ADR 映射 1..N 个 MOD，每服务数据主权不共享表（不按技术层拆 MOD）。编号全库唯一，由矩阵与任务清单统一覆盖。
- TASKLIST：与任务包同目录维护 `task-list.md`（平铺根 `docs/tasks/task-list.md`；域目录 `task-list.md` 或 `task-list-<scope>.md`；多任务目录根 `清单模式: 总览` + §3 `task-list-index` + 各目录明细分片 `清单模式: 明细`）；开发状态 `未开始/开发中/开发完成/阻塞/不适用`，测试状态 `未测试/测试中/测试通过/测试失败/阻塞/不适用`。§2 `task-order` 列 `执行顺序|任务包|依赖任务|可并行任务|调度说明`：同序可并行、顺序从 1 连续、依赖与 `blocked_by` 一致且更早、说明非占位、任务包可写同目录链接。`TASKLIST-CONSISTENCY` 校验同目录、每活动 TASK 恰一行（缺行/幽灵/重复等报错）、同序任务 `write_scope`/`doc_scope` 不重叠（write/write、doc/doc、交叉；共享活文档 `task-list*.md`/`traceability*.md` 与 `docs/00-governance/traceability/**` 在 doc_scope 豁免，宽泛 glob 保守按重叠处理）、FEAT/AC 覆盖无幽灵、开发/测试状态与活动 DELIVERY/TC/TR 证据一致、进度计数严格一致、`task-index` 与 checklist 双向一致且 FR/FEAT/MOD 推导一致。
