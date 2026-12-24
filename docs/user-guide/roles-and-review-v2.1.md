# 角色、权限边界与独立评审指南（v2.1）

## 1. 角色与技能启动矩阵（权威源 `contracts/roles/permissions.json`）

| 角色 | 可启动技能（节选） | 可签发文档 | 禁止/边界 |
| --- | --- | --- | --- |
| R1 需求负责人 | `sdlc-to-requirements`、`sdlc-grilling`、`sdlc-change-request` | PRD、MOD、FEAT、UIUX | 不启动架构/实现/发布技能 |
| R2 架构师 | `sdlc-to-tech-design` | TD、ADR、API、DB、TASK | 不代替 R1 签发需求 |
| R3 API 负责人 | `sdlc-to-api` | API | 只在 `--output API` 时启动 |
| R4 数据库负责人 | `sdlc-to-database` | DB | 只在 `--output DB` 时启动 |
| R5 UIUX 负责人 | `sdlc-to-uiux` | UIUX | 只在 `--output UIUX` 时启动 |
| R6 任务/实现负责人 | `sdlc-to-tasks`、`sdlc-implement`、`sdlc-test-driven-development` | TASK（非作者） | 实现阶段不得越界修改受保护路径 |
| R7 测试负责人 | `sdlc-to-testing`、`sdlc-test-execution` | TP、TR | TC 只评审锁定、永不生效 |
| R8 发布负责人 | `sdlc-to-release` | RELEASE（仅 `--output release`） | 不签发需求/架构 |
| R9 运维负责人 | `sdlc-to-operations` | RUNBOOK、INCIDENT、SECURITY | 生产变更需 R9 确认 |
| R10 治理/迭代兜底 | `sdlc-install`、`sdlc-governance`、`sdlc-grilling`、`sdlc-change-request`、`sdlc-to-release --output iter` | ITER、RELEASE、治理兜底 | 不允许启动 `sdlc-to-requirements` |

规则：每个 Agent run 只能一个角色；换角色必须重新 `context build` 获取新 Run Lease；越权在参数校验后、任何写盘前拒绝并返回规则号。严格模式为新项目默认值（`install-kit init` 生成 `.sdlc/config.yaml` `strict: true`）；legacy 逃生口必须显式 `strict: false` + 非空 `strict_reason`。`review-submit --role` 是评审角色，必须命中该技能 `review_roles`，且评审/派发自然人已在 `actors.yaml` 登记；`auto_if_verified` 提交必须有匹配的 gate 侧 dispatch receipt（否则 `REVIEWER-ISOLATION-UNVERIFIED`）。`review-prepare` 在 `prompt_only` 或自动派发失败停下时返回 exit 3（需人工派发动作），自动派发失败会把请求降级为 `prompt_only` 落盘，不得当作成功继续自审。`approve` 在严格模式还要求 `.sdlc/config.yaml` 显式声明 `audit_anchor`（`external` + `SDLC_AUDIT_ANCHOR_FILE`，或 `not_configured` + `audit_anchor_reason`），否则 G0/preflight 按 `AUDIT-ANCHOR-POLICY` 拒绝。
> 最小团队（尤其 ITER 需 ≥2 名 R10 才能满足非作者签发）、15 个声明性字段与推广前置条件见 [adoption-boundaries.md](adoption-boundaries.md)。

## 2. 标准命令序列

```bash
# 0) 角色启动（生成 Run Lease：.sdlc/runs/run-*.yaml）
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-requirements --role R1 --actor <自然人id>

# 1) 作者自检（不是独立评审）
node docs/00-governance/scripts/sdlc-gate.cjs review-self --file <文档> --role R1 --actor <id>

# 2) 生成哈希绑定快照与 Prompt；能力不足则停下交人类
node docs/00-governance/scripts/sdlc-gate.cjs review-prepare --file <文档> --skill sdlc-to-requirements --role R1 --actor <id> --run <run_id>

# 3) 回传独立 Critic 结果（needs_revision/reject 时整改后重新 self→prepare）
node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <文档> --report <critic-result.json> --role R10 --actor <评审派发自然人>

# 4) 一页人类终审卡与人工签发
node docs/00-governance/scripts/sdlc-gate.cjs review-card --file <文档>
node docs/00-governance/scripts/sdlc-gate.cjs approve --file <文档> --signer <actors.yaml 登记的非作者人类> --role R1 --signature <sig>

# 阶段门、交接、收敛与返工指标
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G1
node docs/00-governance/scripts/sdlc-gate.cjs handoff create --phase G0 --from R10 --to R1 --to-skill sdlc-to-requirements --actor <id>
node docs/00-governance/scripts/sdlc-gate.cjs handoff verify
node docs/00-governance/scripts/sdlc-gate.cjs converge --file <文档>
node docs/00-governance/scripts/sdlc-gate.cjs rework
node docs/00-governance/scripts/sdlc-gate.cjs runners capability --skill sdlc-to-requirements
```

## 3. 关键评审节点与人类决策

| 阶段 | 退出技能 | 评审节点 | 人类决策 |
| --- | --- | --- | --- |
| G0 | `sdlc-install` | G0-Review 治理基座确认 | 角色注册、公钥、宪法、strict/双签 |
| G1 | `sdlc-to-requirements` | G1-Review 需求门 | 范围与可测 AC；非作者 R1/R10 签发 |
| G2 | `sdlc-to-tech-design` | G2-Review 架构与契约门 | 跨域联合评审；矩阵角色签发 |
| G3 | `sdlc-to-tasks` | G3-Review 任务就绪与测试设计门 | 测试设计与任务就绪；TP/TASK 签发，TC 锁定 |
| G4 | `sdlc-implement` | G4-Review 自动门禁 | 开工授权；失败由 R2/R6 处理 |
| G5 | `sdlc-implement` | G5-Review 单任务代码评审 | 非作者双轴（Spec+Quality）评审与 MR 合入 |
| G6 | `sdlc-test-execution` | G6-Review 测试准出门 | TR 非作者签发 |
| G7 | `sdlc-to-release` | G7-Review 发布 Go/No-Go | R8 主持、R10 决策、R9 确认 |
| G8 | `sdlc-governance` | G8-Review 上线复盘门 | 改进项 owner 与期限 |

> 评审节点命名统一为 `Gx-Review`（与角色编号 R1–R10 区分，避免歧义）；机器定义见 `contracts/workflow/phases.json` 的 `reviewNode`。

## 4. 可读性与返工口径

- 可读性：RD-01～RD-12；结构分 ≥10/12；语义 Critic 必须通过 ≥11/12 且不得 0 分；无结论摘要、空章节、通用填充句均由 `DOC-READABILITY`/`DOC-FILLER-ZERO` 阻断。
- 一页终审卡必须回答：目标、范围边界、关键约束、如何验收、最大风险/未决项，并附独立评审证据表。
- 返工率：`R_rework = W / H`，目标 `R_post ≤ R_baseline / 100`；未冻结基线、样本不足、Wilson 95% 上限未低于目标或缺少盲审一致性时 `claimedRework100xSupported=false`，不得宣称已达到 1/100。