# 适用边界与推广前置条件（adoption boundaries）

本文档给出 sdlc-skills（pack 4.1.0 / kit 4.1.0 / 模板 v4.0）的适用边界、推广前置条件与主要风险，供技术部门决定是否在 0→1 项目中推广。结论基于 [试点证据归档](pilot-evidence-archive.md) 与 2026-12-29 的质量评审。

## 1. 定位（先明确它是什么、不是什么）

- **是什么**：文档契约（22 类受管文档）+ 结果正确性门禁（`version` / `lint` / `docpack` / `trace` / `stage-check` / `review` / `change impact` / `archive` / `report` 共 9 组命令，53 条规则）+ 17 个 `sdlc-*` 技能 + G0–G8 阶段产出约束。
- **不是什么**：不是流程合规系统。v4 已移除角色、签批、审批卡、流程状态机与审计锚点；门禁不校验"谁批准了""谁负责"，只校验交付物内容、编号与引用一致、AC 可测、追溯完整、证据存在且未过期。

## 2. 适用边界

| 场景 | 建议 | 依据 |
|---|---|---|
| 单人或小团队的 0→1 交付，文档驱动、有自动化测试（JUnit XML） | 推荐 | 试点为单人 + 多 Agent 的 Node.js + SQLite 项目，G0–G8 全绿 |
| 需要独立 Critic 复核、要求"缺陷被真实拦截"而非形式通过 | 推荐 | 试点 G5-02 三轮实现 + 四轮 Critic，累计 17 条 findings |
| 已有 CI（GitHub Actions / GitLab CI），希望 PR 阶段即拦截 | 推荐 | 4.1.0 起 kit seed 含 G0 与 kit 漂移校验、按变更文档映射阶段 |
| 强合规流程（等保、牌照、签批留痕）需要角色矩阵与审批流 | 不适用（需外接） | v4 已删除签批/角色/审批资产，门禁不承载流程合规 |
| 纯探索性原型、无受管文档、无自动化测试 | 不适用 | `lint` 在无受管文档时返回 `GATE-ENV-NO-DOCS`；证据与追溯链路无法成立 |
| 多团队并行大仓、超大规模分片 | 有条件适用 | 支持 TASKLIST/矩阵分片，但分片治理、目录约定与评审节奏需团队自建，试点未覆盖 |
| 非 Markdown 文档体系（Wiki/Word 为主） | 不适用 | 门禁以受管 Markdown + frontmatter + 契约为输入 |

## 3. 推广前置条件（4.1.0 后）

1. **kit 安装与 G0 通过**：`pwsh <技能目录>/sdlc-install/scripts/install-kit.ps1 -Action init -ProjectRoot <项目根>`，随后 `stage-check --phase G0` 必须 exit 0（含 kit 漂移校验）。
2. **审查策略显式确认**：项目 `.sdlc/review-policy.json`（kit seed，升级不覆盖）默认 `sessionIsolation=enforce`、`requireStandardsEvidence=true`、`requireVerificationRuns=true`、`requireManualReview=false`、`junitMetadata=advisory`。存量项目若暂不具备条件，可临时改为 `off`/`false`，`report` 会如实统计证据缺失覆盖率。
3. **Critic 会话隔离**：作者会话通过 `review submit --author-session <id>` 或环境变量 `SDLC_AUTHOR_SESSION` 传入（`review pack` 亦可传，用于在材料中标注 `author_session` 并生成隔离指令，不校验）；Critic 必须使用不同会话，否则 `REVIEW-SESSION-NOT-ISOLATED` 阻断。
4. **规范条款引用可核对**：Critic 报告 `standards_checked[]` 的 `standard` 必须是仓库内真实文件、`clause` 必须在该文件内可命中，否则 `REVIEW-STANDARDS-EVIDENCE-INVALID` 阻断。
5. **DELIVERY 抽样复跑**：`verification_runs[]` 必填且 `exit_code` 必须为 0，否则 `REVIEW-VERIFICATION-RUNS-MISSING` 阻断。
6. **JUnit 执行元数据**：Node 内置 `--test-reporter=junit` 输出不含 `timestamp`/`property`，因此 `junitMetadata` 默认 `advisory`；若 CI 能注入 `testsuite/@timestamp` 或 `<property name="sdlc.executed_at">` 与 `sdlc.ci_run_url`，可改为 `required` 强制。
7. **CI 基线**：`SDLC_BASE_REF` 指向 PR/MR 基线 sha；未设置或不可解析时门禁不静默跳过，而是在 `notChecked` 中显式标注"基线保护未执行/已降级"。
8. **团队培训**：22 类模板、53 条规则与 G0–G8 阶段产出需一次性培训；`SKILL.md` 受 8KB 上限约束，说明文案精简，细节以 `docs/standards/` 与 `contracts/` 为准。

## 4. 主要风险

| 风险 | 影响 | 缓解 |
|---|---|---|
| 门禁只验结构/一致性/追溯/证据存在性与哈希链，**不验真** Critic 是否真的独立、报告是否编造 | 伪造报告可通过；哈希链防手工改写，不防刻意伪造 | 抽查 `report` 的 integrity 统计；关键项目开启 `requireManualReview` 并保留人工复核记录 |
| v4 是不兼容重构，v3 资产（角色/签批/审计锚点）已删除 | 迁移成本高，历史流程文档需人工取舍 | 见 [v3 → v4 升级说明](../migration/v3-to-v4.md) |
| 真实试点样本仅 1 个（单人 Node.js + SQLite 书签工具） | Java、多团队、生产规模未验证 | 推广前在 1–2 个真实 0→1 项目做限定试点 |
| 存量审查记录缺会话/规范/复跑证据 | 默认策略下 `stage-check` 会阻断 | 策略临时 `off`，或补证据重新评审 |
| 全量门禁与测试有运行成本（行为测试约 160 项，分钟级） | CI 时长增加 | 缓存 Node 依赖；PR 只跑变更映射阶段 + G0 |
| 规则与技能口径可能再次出现矛盾（试点 G6 曾被 `BASELINE-IMMUTABLE` 误拦） | 阻塞真实流程 | 每次升级复核 `CHANGELOG.md` 与升级说明，异常用 `notChecked`/`report` 定位 |

## 5. 建议

在技术部门内按**限定场景试点**推广：选择 1–2 个 0→1、有自动化测试、有 CI 的项目，完整跑通 G0–G8 并保留 `report` 快照；试点结束后依据真实缺陷拦截率、返工成本与评审负担决定是否全量推广。
