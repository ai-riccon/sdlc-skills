# review pack / review submit 参考

本文档是 [cli-reference.md](cli-reference.md) §8 的展开说明：单文档与批量 Critic 的审查材料、报告 Schema、审查记录、预算计数、证据可信度与退出码。其它命令与全局退出码约定见 [cli-reference.md](cli-reference.md)；审查契约事实源为 `contracts/review/review.json`，策略加载与 fail-safe 事实源为 `tools/gate/src/review-policy.ts`（项目策略文件 `.sdlc/review-policy.json`）。

用途：支撑轻量自动独立 Critic：`review pack` 输出只读审查材料，`review submit` 校验并记录 Critic 结果。

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file docs/requirements/auth/auth-mod.md --author-session <作者会话> --json
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file docs/requirements/auth/auth-mod.md --recheck --author-session <作者会话> --json
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file docs/requirements/auth/auth-mod.md --report critic-report.json --author-session <作者会话> --json
node docs/00-governance/scripts/sdlc-gate.cjs review pack --files docs/requirements/auth/auth-mod.md,docs/design/auth/auth-td-001-design.md --author-session <作者会话> --json
node docs/00-governance/scripts/sdlc-gate.cjs review submit --files docs/requirements/auth/auth-mod.md,docs/design/auth/auth-td-001-design.md --report bundle-report.json --author-session <作者会话> --json
```

## 1. 通用约束

- `--file` 与 `--files` 互斥（单文档或批量二选一）；批量 `--files` 可重复或逗号分隔；`--recheck` 仅支持单文档 `review pack --file`；`--report` 仅用于 `submit`；`--author-session <id>`（回退环境变量 `SDLC_AUTHOR_SESSION`）在 `pack` 与 `submit` 均可传：`pack` 仅用于在材料中标注 `author_session` 并生成会话隔离指令（不校验、不阻断），`submit` 在 `sessionIsolation=enforce` 时必填，缺失即 `REVIEW-SESSION-MISSING` exit 1 且不写审查记录。
- 批量目标重复报 `GATE-ARGS-UNKNOWN`（exit 2）；目标缺失/不在 22 类受管文档内报 `GATE-ENV-NO-DOCS` / `GATE-ENV-UNRECOGNIZED`。
- 不要求人工派发、签卡或签名；技能自动派生只读新上下文 Critic 并直接使用结果。
- review pack 输出与 Critic 报告等临时文件统一写入项目内 `.sdlc/review-packs/`（guard 允许且不会污染受保护路径）；不要写项目外目录：`sdlc-guard` 对工具与 shell 的项目外写入默认拒绝（`GUARD-EXTERNAL-WRITE` / `GUARD-SHELL-EXTERNAL-WRITE`），确需外部目录须在 `.sdlc/guard-policy.json` 的 `allowedExternalWriteRoots` 显式配置绝对目录白名单。

## 2. 证据可信度（v4.1）

- 策略文件 `.sdlc/review-policy.json`（kit seed，升级不覆盖；默认 `sessionIsolation=enforce`、`requireStandardsEvidence=true`、`requireVerificationRuns=true`、`requireManualReview=false`、`junitMetadata=advisory`；字段级 fail-safe 回退并累积 `warnings`）。
- `review pack` 输出 `review_policy` 快照与完整性字段模板/指令；`review submit` 在 schema 校验后执行完整性校验，**失败即 exit 1 且不写审查记录**。
- 报告需含：
  - `critic_session`：`session_id` + `isolated: true`，且不得与作者会话相同 → `REVIEW-SESSION-MISSING` / `REVIEW-SESSION-NOT-ISOLATED`。
  - `standards_checked[]`：`standard` 须为仓库内真实文件、`clause` 去空白后须可在该文件内命中、`verdict` ∈ `compliant`/`deviation`/`not-applicable`、`evidence` 非空 → `REVIEW-STANDARDS-EVIDENCE-INVALID`。
  - DELIVERY 另需 `verification_runs[]` 且 `exit_code === 0` → `REVIEW-VERIFICATION-RUNS-MISSING`；策略要求时需 `manual_review` → `REVIEW-MANUAL-MISSING`。
- 报告可选携带 `coverage`（维度覆盖、`not_covered` 固定清单等），`review submit` 会把报告中的 `coverage` 写入审查记录（单文档直接写入，批量报告按 `coverage[target]`/`coverage.targets[target]` 逐目标写入），并纳入 `record_hash`；`report` 的 `integrity.coverageEvidence` 统计带覆盖证据的记录数。
- 记录写入 `review_policy`/`session`/`standards_checked`/`verification_runs`/`manual_review`/`coverage`（如报告提供）/`prev_record_hash`/`record_hash`（`record_hash` 覆盖除自身外的整条记录）；被手工改写的记录在 `stage-check` 报 `REVIEW-RECORD-TAMPERED`（防改写，不防刻意伪造）。
- JUnit 执行元数据：`junitMetadata=required` 时要求 `testsuite/@timestamp` 或 `<property name="sdlc.executed_at">`（可解析且非未来时间）与 `sdlc.ci_run_url`（http/https），否则 `EVIDENCE-JUNIT-META`；Node 内置 junit reporter 不含 `timestamp`/`property`，故默认 `advisory`。
- 字段级升级与过渡办法见 [v4.0-to-v4.1.md](../migration/v4.0-to-v4.1.md)。

## 3. review pack --file（单文档）

- `review pack --file <文档> [--recheck] [--json]`：输出只读审查材料，不修改文件；文本模式直接打印可交给 Critic 的提示词。
  - 材料含目标路径、类型、标题、`target_hash`、模式（`initial`/`recheck`）、审查维度与标准、输出模板与目标内容；`review_budget` 来自 `contracts/review/review.json`。
  - DELIVERY 目标额外输出 `delivery_evidence`（`delivery-evidence/v1`）与 `evidence_hash`，`report_template` 预置 `evidence_hash`，指令要求审查报告原样带回。
  - `--recheck`：读取既有阻断审查记录，附带 `previous_target_hash` 与上一轮阻断 `previous_findings`，供全新只读 Critic 逐条核对关闭并检查修复改动区回归；无既有记录或上一轮已通过/无阻断时返回 exit 2 `GATE-ENV-NO-DOCS`。
  - `--json` 字段：`ok`、`exitCode`、`command`、`target`、`target_hash`、`doc_type`、`title`、`mode`、`review_budget`、`instructions`、`dimensions`、`severities`、`blocking_severities`、`report_schema`、`report_template`、`target_content`、`findings`、`review_policy`；DELIVERY 另含 `delivery_evidence`、`evidence_hash`；`--recheck` 另含 `previous_target_hash`、`previous_findings`。
  - 退出码：`0` 成功；`2` 文档不存在（`GATE-ENV-NO-DOCS`）、不在 22 类受管文档内（`GATE-ENV-UNRECOGNIZED`）或 `--recheck` 无可用阻断记录。

## 4. review pack --files（批量）

- `review pack --files <doc1,doc2,...>`：批量只读审查材料（文本模式打印 `critic-report-bundle/v1` 材料）。
  - `--json` 字段：`ok`、`exitCode`、`command`、`mode:"bundle"`、`bundle_hash`、`targets[]`、`review_budget`、`dimensions`、`severities`、`blocking_severities`、`report_schema`（`bundleReportSchema`）、`report_template`、`instructions`、`findings`、`review_policy`。
  - `bundle_hash` = 按 `target` 排序后的 `[{target,target_hash}]` 规范化 JSON 的 sha256（`sha256:` 前缀）；任一目标内容变化都会使其过期。`targets[]` 每项含 `target`、`target_hash`、`doc_type`、`title`、`content`，DELIVERY 目标另含 `delivery_evidence`、`evidence_hash`。
  - 批量报告 Schema：`critic-report-bundle/v1`，必填 `schema_version`、`bundle_hash`、`verdict`、`findings`；可选 `targets`（每项 `target`+`target_hash`，建议原样带回）与 `evidence_hashes`（DELIVERY 目标的 `evidence_hash` 映射）。finding 必填 `target`（须精确匹配 `targets[]` 之一）、`severity`、`summary`、`evidence`、`suggestion`，可选 `dimension`、`location`。

## 5. review submit --file（单文档）

- `review submit --file <文档> --report <critic-report.json> [--author-session <id>] [--json]`：校验 Critic 报告并写入审查记录。
  - 报告 Schema：`schema_version` 为 `critic-report/v1`；必填 `target`（文档相对路径）、`target_hash`、`verdict`（`pass`/`revise`）、`findings`；DELIVERY 另必填 `evidence_hash`（须等于当前 `delivery-evidence/v1` 哈希）；可选 `coverage`（写入记录并纳入 `record_hash`）；证据可信度字段见 §2。
  - finding 必填：`severity`（`blocker`/`major`/`minor`）、`summary`、`evidence`、`suggestion`；可选 `dimension`（`spec-correctness`/`consistency-traceability`/`api-db-uiux`/`implementation-correctness`/`tests-evidence`/`security-readability`）、`location`。
  - 阻断规则：`blocker`/`major` 为阻断；有阻断时 `verdict` 必须为 `revise`，否则必须为 `pass`；过期/哈希不符的 `target_hash`、缺失/不符的 `evidence_hash` 与 schema 错误均拒绝（`REVIEW-SCHEMA-INVALID`）。
  - 记录路径：`.sdlc/reviews/<sha256(目标相对路径)前16位>.json`（`critic-result/v1`）；`attempts[]` 记录当前周期内每次有效提交（`target_hash`/`verdict`/`blocking_count`/`finding_count`）；`provenance` 记录 pack/kit/template 版本、gate bundle sha256、Node 版本与时间戳；报告提供 `coverage` 时记录另存 `coverage`；DELIVERY 记录另存 `evidence`、`evidence_hash`。
  - 预算计数：只统计通过 schema、当前 `target_hash`/证据校验与证据可信度校验并写入记录的有效提交；`REVIEW-SCHEMA-INVALID`、哈希过期、文件缺失、完整性校验失败等拒绝提交不计数；上次结果 `pass` 后的下一次提交开启新周期（`attempts` 重置），同一周期内修复不重置；默认 1 轮全量 + 至多 1 次阻断复检，修复引入新阻断可级联 1 次（单周期≤3 次）；用尽仍阻断须停止上报，不得写通过（规则见 `contracts/review/review.json` 的 `reviewBudget`）。
  - `--json` 字段：`ok`、`exitCode`、`command`、`target`、`target_hash`、`verdict`、`blocking_count`、`finding_count`、`attempt`、`result_path`、`evidence_hash`（DELIVERY）、`message`、`findings`、`review_findings`。
  - 退出码：`0` 无阻断 finding；`1` 报告非法（`REVIEW-SCHEMA-INVALID`）、证据可信度校验失败或存在阻断 findings（`REVIEW-BLOCKING-FINDINGS`）；`2` 目标/报告文件不存在或参数错误。阻断时结果仍会记录，修复后须重新 pack + Critic + submit。

## 6. review submit --files（批量）

- `review submit --files <doc1,doc2,...> --report <bundle-report.json> [--author-session <id>] [--json]`：校验 `bundle_hash`、`targets[].target_hash`、`evidence_hashes`（如提供）、finding 的 `target` 归属、schema 与证据可信度；按目标分别写 `.sdlc/reviews/<hash16>.json`（保持单文档格式，附 `bundle_hash`、`bundle_size`、`bundle_targets`，各目标 `verdict`/`blocking_count` 仅统计归属该目标的 findings）。
  - `--json` 字段：`ok`、`exitCode`、`command`、`mode:"bundle"`、`bundle_hash`、`verdict`、`blocking_count`、`finding_count`、`results[]`（每项含 `target`/`target_hash`/`verdict`/`blocking_count`/`finding_count`/`attempt`/`result_path`，DELIVERY 含 `evidence_hash`）、`result_paths`、`message`、`rule_id`、`findings`、`review_findings`。
  - 退出码：`0` 全部目标无阻断；`1` 批量报告非法（`REVIEW-SCHEMA-INVALID`）、证据可信度校验失败或任一目标存在阻断（`REVIEW-BLOCKING-FINDINGS`，仍逐目标写记录）；`2` 目标/报告不存在或参数错误。批量阻断修复后按单文档 `review pack --file <文档> --recheck` 复检。
