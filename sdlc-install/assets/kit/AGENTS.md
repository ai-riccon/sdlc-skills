# AGENTS.md

本文件是 Agent 在本仓库工作的入口。规范按 `docs/standards/AGENTS.md` 映射选读，检查逻辑以 `docs/00-governance/scripts/sdlc-gate.cjs` 与 `contracts/` 为准。

<!-- SDLC-KIT:MANAGED:BEGIN version="4.1.0" -->
## SDLC 门禁托管区（由 sdlc-kit 自动维护，禁止手改）

- 版本 4.1.0/模板 v4.0；22 类文档模板位于 `docs/00-governance/templates/`（含 TASKLIST），按 `docs/README.md`「受管文档子文件夹划分策略」落位；`task-list.md` 与任务包同目录（平铺根 `docs/tasks/task-list.md`）；`traceability-matrix.md`、`ops-runbook.md` 根单例；归档镜像 `docs/.archive/YYYYMMDD/原相对路径`；`error-codes.yaml` 单文件。多任务：根清单 `清单模式: 总览` + `task-list-index`，`各任务目录` 放同目录明细分片（`清单模式: 明细`）；矩阵主表可拆 `traceability/` 分片并根填 `traceability-index`。
- 中大型/微服务按业务域/限界上下文拆多文档（FEAT≤15–20 AC；TASK 垂直切片单服务 write_scope），编号全库唯一。定稿基线禁止原地改写：无冲突新增只建新文档/新编号，旧 PRD/MOD 清单为基线快照、无需回写（新文档写 `变更来源: CR-...`）；冲突/已实现变更走 `sdlc-change-request` 新建替代文件，原文档原样归档 `docs/.archive/YYYYMMDD/原相对路径`，新文档标 `version`/`原文档版本`/`变更来源`/`替代文档`，变更记录用 `change-map` 表；`LINEAGE-ARCHIVE-TRACE` 校验；活文档仅矩阵与 `task-list.md`（G6 回填 TC 结果/证据；设计改 CR）；补审只读 `review pack`，revise 走 CR。
- 自上而下：下游不得反向改写上游；上游缺口先 `sdlc-change-request` 发 CR 并加载对应领域 skill 修订上游、过门禁与 Critic 再同步下游。CR §2 `change-impact` 须评估全部关联文档（`change impact --file <CR>` 自动计算并登记），`CR-IMPACT-SYNC` 按 Git 基线实际 diff 校验；结构化引用守 `TRACE-DIRECTION`（TASK §2 仅引上游需求/设计；禁 TP/TC/TR/BUG/DELIVERY/RELEASE/ITER 等下游；测试口径取 FEAT FR/AC；测试执行不得改刷新 TASK）。
- 任务清单 TASKLIST（`task-list.md` 与任务包同目录）：§2 `task-order` 执行顺序/并行调度（同号可并行且写域不重叠、依赖与 blocked_by 一致、说明非占位）、§3 进度、§4 AC 状态、§5 索引、§6 差异；`TASKLIST-CONSISTENCY` 校验同目录/顺序/并行/依赖/重叠/覆盖/证据，G3/G5/G6 要求一致。
- 任务上下文：新 TASK 填 `covers_ac`（FEAT AC，与 task-list 一致）；`slice_focus: focused` 由 docpack 按任务范围生成 §3 紧凑语义投影（仅相关 AC/FR/规则/契约，去重去噪，头部来源清单），`TASK-CONTEXT-INCOMPLETE` 校验覆盖；超 64KB 须收窄/拆任务且不得删必需上下文；旧 focused 任务需 `docpack refresh`，无 `slice_focus` 存量保持全量兼容。
- 工作顺序：按 `docs/standards/AGENTS.md` 映射只读适用规范与章节（不整篇加载，缺失或未读适用章节即停）并读模板/契约 → 产出/修改 → 门禁零 error → 独立 Critic（review pack→新子会话→review submit；复检 --recheck；批量 --files）→ 预算内通过或超限上报 → 交付。
- 强制澄清前置：需求/设计领域技能必须调用 skill 工具加载并执行 `sdlc-grilling`，直接提问并记录答复到 `.sdlc/grilling/`、回填开放问题结论/状态；未答复前禁写正式文档。
- 强制 TDD：`sdlc-implement` 编码前必须加载并真实执行 `sdlc-test-driven-development`（红→绿→重构，保留 JUnit XML 证据）；实现前建 `.sdlc/plans/<TASK>.json` 经人类确认并写 `.sdlc/active-task.json`（结束清理），G5 以 `evidence_hash` 绑定代码/JUnit/计划；修复同样适用；OpenCode guard 保护受保护路径/既有测试/越界写，不得绕过。
- 开放问题与上游门禁：未关闭开放问题（状态非已关闭/已解决/已确认/不适用或结论空/待定）不得完成或进下一阶段，`stage-check` 以 `STAGE-OPEN-QUESTIONS` exit 1 阻断，须经 `sdlc-grilling` 回填；技能开始核对上游交付物/stage-check/开放问题/模板契约（上游/上下文门禁），不满足即停、不写/不改交付物、列缺失项与补充信息，补齐后解锁下游。
- 命令（项目根执行；人类触发 skill）：

```bash
GATE="node docs/00-governance/scripts/sdlc-gate.cjs"
$GATE lint --path <文档路径>
$GATE docpack build|refresh|verify --task <TASK编号>
$GATE trace --repo-root . [--junit <xml>]
$GATE stage-check --phase G0..G8 [--task <TASK编号>]
$GATE review pack --file <文档> --json  # 复检 --recheck；批量 --files
$GATE review submit --file <文档> --report <critic-report.json>
$GATE change impact --file <CR> --json
$GATE report --repo-root . --json
```

- 自动独立 Critic（预算见 `contracts/review/review.json` `reviewBudget`）：门禁零 error 后 `review pack --file <文档> --json` → 只读新上下文子会话按 6 维度出 `critic-report/v1`（首轮一次列全阻断；DELIVERY 须含 `evidence_hash`）→ `review submit` 记入 `.sdlc/reviews/<hash16>.json`（含 attempts/provenance；批量 `critic-report-bundle/v1`、`bundle_hash`/`targets[]`）。每周期 1 轮全量 + ≤1 次复检（`review pack --file <文档> --recheck --json`），修复引入新阻断可级联 1 次（单周期 Critic 调用总数≤3 次）；无效提交不计，通过/新版本/CR 重置；超限停上报、不得写通过；每轮新建子会话不复用上下文；`stage-check` 核对 G1–G8 交付物通过记录（TASKLIST 除外）。
- G1–G4 仅缺 TC/JUnit 的 TRACE-COVERAGE-JUNIT 可 exit 1，其余清零；G5 起 TC↔AC↔JUnit 清零；空仓 lint 返回 exit 2 GATE-ENV-NO-DOCS 属预期。
- 原则：结果正确性优先；门禁/Critic 报错须修复；不得改门禁/契约/模板生成物，不得跳过测试、伪造证据或删失败用例；禁止手改 `docs/00-governance/templates/`、`docs/00-governance/scripts/sdlc-gate.cjs`、`contracts/` 与 TASK §3 生成区；项目原则/安全红线见 `.sdlc/constitution.yaml`，禁止明文凭据/敏感数据入库；未执行不得写成通过。
<!-- SDLC-KIT:MANAGED:END -->

<!-- PROJECT:CUSTOM:BEGIN -->
项目自定义约定写在此处，升级 kit 永不触碰本区块。
<!-- PROJECT:CUSTOM:END -->
