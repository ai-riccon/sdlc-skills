# v3 → v4 升级说明

`v4.0.0` 是不兼容重构版本：移除角色、签批、审批卡、流程状态机与审计锚点，改为"结果正确性"导向的最小核心；`v4.1.0` 在此基础上补齐证据可信度与 CI 门禁（见 [v4.0 → v4.1](v4.0-to-v4.1.md)）。v3 及更早版本历史已从仓库移除，请用 `git log` / `git show` 查阅。

## 1. 变化概览

| 维度 | v3 | v4 |
|---|---|---|
| 流程模型 | 角色 + 签批 + 审批卡 + 流程状态机 | 无角色/无签批；G0–G8 阶段产出 + 独立 Critic 记录 |
| 文档类型 | 21 类交付物 | 21 类交付物不删减 + 新增 TASKLIST 活清单 = 22 类模板 |
| 门禁命令 | 含 `approve` / `review-card` / `context` / `handoff` / `metrics` / `migrate` | `v4.0.0` 保留 6 组（`version`/`lint`/`docpack`/`trace`/`stage-check`/`review`），`v4.1.0` 新增 `change impact` 与 `report`（当前共 8 组）；已删命令返回 exit 2 `GATE-ARGS-UNKNOWN` |
| 规则 | 流程合规 + 内容规则混合 | 53 条结果正确性规则（P0 43 / P1 10；`pack-v4.0.0` 标签为 40 条），登记于 `contracts/rules.json` |
| 单一事实源 | 多份配置 | `contracts/`（文档类型、章节规范、编号、API/DB/UIUX/安全、阶段产出、规则注册、审查契约） |
| 证据 | 弱绑定 | DELIVERY 绑定 `delivery-evidence/v1`、`evidence_hash`、任务计划 `.sdlc/plans/<TASK>.json`、JUnit XML、Critic 记录哈希链 |

## 2. 升级步骤

1. **备份**：完整备份项目仓库与既有 kit 目录（`docs/00-governance/`、`docs/standards/`、`.sdlc/`）。
2. **安装技能包**：`pwsh ./install.ps1 -Target <技能目录>`（先用 `-Check` 预检）。
3. **升级 kit**：`pwsh <技能目录>/sdlc-install/scripts/install-kit.ps1 -Action upgrade -ProjectRoot <项目根>`；`replace` 前缀（`contracts/`、`docs/00-governance/templates/`、`docs/00-governance/scripts/`、`docs/standards/`、`.opencode/plugins/`）会被覆盖，冲突按脚本备份策略处理；活文档与 `AGENTS.md` 的 `PROJECT:CUSTOM` 区块保留。
4. **清理 v3 资产**（v4 不再承载）：`governance-seeds/`、`ownership-matrix.md`、`ssot-rules.md`、`design-decisions.md`、`error-codes.yaml`、`templates/review-prompt.md`、旧 `.ps1` 包装脚本（`doc-lint.ps1`、`doc-inventory.ps1`、`check-traceability.ps1`、`check-req-layering.ps1`、`docpack.ps1`、`build-dependency-index.ps1`、`sync-standards.ps1`）与 `sdlc-context.cjs`。
5. **文档去流程字段**：受管文档 frontmatter 不得再出现 `status` / `review` / `approval` / `signature` / `signer` / `author` / `reviewer` / `review_mode` / `review_decision` / `reviewer_kind` / `review_round` / `approval_status` / `handoff` / `lease` 等字段（0→1 示例脚本会校验）。
6. **重建派生数据**：`docpack build`（或 `refresh`）与 `trace`，确认无 `TASK-CONTEXT-INCOMPLETE`、`TRACE-DIRECTION`、`LINEAGE-ARCHIVE-TRACE` 阻断。
7. **门禁校验**：`stage-check --phase G0` 必须 exit 0；随后按项目进度逐阶段执行 G1–G8。

## 3. 不可自动迁移的部分

- 签批记录、角色矩阵、审计锚点文档：v4 不承载，需由团队决定归档为普通文档或移出仓库。
- 审批结论与流程状态：需转换为 CR（`docs/00-governance/changes/`）或 REVIEW（`docs/00-governance/reviews/`）文档，并补齐 `change-impact` 与追溯矩阵。
- v3 的评测/试点脚本与旧流程回归脚本已删除；如需回归，使用 `examples/0to1-demo/run-demo.mjs`、`evals/run-evals.mjs --self-test` 与 `node scripts/verify-all.mjs --full`。

## 4. 校验清单

- `pwsh -NoProfile -File scripts/verify-kit.ps1`（仓库侧 kit 快照自检）
- `node scripts/verify-supply-chain.mjs`（版本、SKILL、bundle、隔离自包含、旧流程残留、CHANGELOG、lockfile）
- 项目侧：`node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G0 --repo-root .`
