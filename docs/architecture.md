# 架构与扩展指南（v4.0）

> 读完能做什么：理解 v4 的单一事实源、门禁、技能与自动独立 Critic 如何协作，并知道如何新增文档类型、规则、技能与模板。

## 1. 目标与原则

- **单一模式**：不分档、无最小团队与角色配置；一个人或多人搭配任意数量 Agent 均可完成 0→1 交付。
- **交付物不删减**：保留 21 类文档模板与 G0–G8 阶段产出要求。
- **结果正确性门禁**：只检查内容、结构、一致性、可测性、可追溯性、API/DB/UIUX 规范、安全与测试证据，不检查流程合规。
- **轻量自动独立 Critic**：技能自动派生只读新上下文审查正确性；无签名、终审卡、轮次限制或人工派发。
- **人类只触发 skill**：人类提供业务信息与决策；所有脚本、门禁、修复循环由 skill / Agent 执行。
- **零漂移**：契约 → Codegen → 模板/技能/kit 单向生成，禁止手改生成物。

## 2. 总体架构

```text
contracts/  (single source of truth: docs types, section specs, matrix, id patterns,
             api/db/uiux/security, workflow phases, rules, review schema, meta)
   │
   ├── tools/codegen/generate.mjs ──► kit docs/00-governance/templates/*.md (21)
   │                                  kit docs/00-governance/templates/README.md
   │                                  sdlc-*/SKILL.md (16)
   │                                  manifest.yaml / kit-policy.json version sync
   │
   └── tools/gate/src/*.ts ──► tools/gate/scripts/build.mjs
                                └──► single-file bundle sdlc-gate.cjs
                                     └──► sdlc-install/assets/kit/docs/00-governance/scripts/sdlc-gate.cjs
sdlc-install/assets/kit/ + install-kit.ps1 ──► target project (templates, standards,
                                                contracts mirror, gate, manifest, .sdlc/constitution.yaml)
sdlc-*/SKILL.md ──► agent triggers skill ──► gate commands (lint/docpack/trace/stage-check/review)
                                              └──► auto independent Critic (read-only fresh context)
```

## 3. 单一事实源与生成链

| 来源 | 生成物/用途 | 生成器 |
|---|---|---|
| `contracts/docs/types.json`、`section-specs.json` | 21 份文档模板、模板索引、SKILL 模板入口 | `tools/codegen/generate.mjs` |
| `tools/codegen/lib/skills-md.mjs` | 16 份 `SKILL.md` | `tools/codegen/generate.mjs` |
| `contracts/meta.json` | `manifest.yaml` 与 `kit-policy.json` 版本号、`templateVersion` | `tools/codegen/generate.mjs` |
| `tools/gate/src/**` | 自包含 `sdlc-gate.cjs`（dist 与 kit 同步） | `tools/gate/scripts/build.mjs` |
| `sdlc-install/assets/kit/**` + `kit-policy.json` | 项目 kit 安装/检查/升级 | `sdlc-install/scripts/install-kit.ps1` |
| `contracts/rules.json` | 规则注册表（ID、严重级别、说明） | 人工维护 + `scripts/check-rule-registry.mjs` 校验 |

规则：任何口径只改 `contracts/` 或 `tools/` 源码；不得手改模板、`SKILL.md`、kit 内 bundle 或契约副本。

## 4. 门禁模块（`sdlc-gate`）

| 模块 | 命令 | 职责 |
|---|---|---|
| 版本 | `version [--json]` | 输出 pack / kit / 模板版本 |
| 内容规则 | `lint` | 模板结构、编号唯一、占位零容忍、AC 可测、需求分层、API/DB 契约、安全扫描、上游新鲜度 |
| 切片 | `docpack build\|refresh\|verify` | TASK §2 引用与 §3 生成区切片一致性 |
| 追溯 | `trace` | 矩阵、覆盖检查、引用有效性与 JUnit 证据 |
| 阶段 | `stage-check --phase G0..G8` | 阶段产出完整性与正确性核对；`STAGE-OPEN-QUESTIONS` 阻断任何阶段的未关闭开放问题 |
| 审查 | `review pack` / `review submit` | 自动独立 Critic 的只读评审材料与结果校验 |

- Gate 按领域拆分为内容规则、docpack、trace、review、阶段检查与 CLI。
- 输出统一含 `ok`、`exitCode`、`findings`（`rule_id`/`severity`/`file`/`line`/`message`）。
- 退出码：`0` 通过；`1` 规则/审查阻断；`2` 环境、参数或版本锁错误。
- 阶段产出定义在 `contracts/workflow/phases.json`；文档结构与领域约束在 `contracts/docs/*.json` 与领域契约。
- 阶段门禁统一执行 `STAGE-OPEN-QUESTIONS`：任一受治理文档的开放问题表存在未关闭行（状态非明确关闭值或结论为空/待定/占位）即 error exit 1，G0（有文档时）至 G8 均阻断；须先经 `sdlc-grilling` 向用户澄清并回填结论/状态。
- 技能默认前置：需求/设计类技能强制加载并真实执行 `sdlc-grilling` 后才写正式文档；`sdlc-implement` 编码前强制调用 skill 工具加载并真实执行 `sdlc-test-driven-development`；所有技能执行上游/上下文门禁，上游不足即停止并提示需补充项，上游补齐后提示已解锁本技能及下游操作。

## 5. 技能与自动独立 Critic

- 交付主线技能（全部 `sdlc-` 前缀）：
  - `sdlc-grilling`、`sdlc-to-requirements`、`sdlc-to-tech-design`、`sdlc-to-api`、`sdlc-to-database`、`sdlc-to-uiux`
  - `sdlc-to-tasks`、`sdlc-implement`、`sdlc-test-driven-development`、`sdlc-to-testing`、`sdlc-test-execution`
  - `sdlc-to-release`、`sdlc-to-operations`
- 支撑技能：`sdlc-change-request`、`sdlc-governance`、`sdlc-install`。

每个技能的固定工作方式（由 Codegen 注入 `SKILL.md`）：

1. 人类触发 skill，提供业务信息、上游文档与决策。
2. 技能读取模板/规范/契约，起草或修改文档与代码，并运行对应 gate 命令记录真实退出码。
3. 技能自动调用 `review pack --file <文档>` 输出只读审查材料，并派生全新上下文的只读 Critic 子会话。
   - Critic 只审查正确性并输出 `critic-report.json`（`critic-report/v1`）。
4. 技能调用 `review submit --file <文档> --report <critic-report.json>` 校验并记录到 `.sdlc/reviews/`。
   - 阻断 findings 修复后重新门禁与 Critic，直至无阻断后交付。
5. 技能在交付说明或响应中列出改动文件、执行命令与退出码、证据路径、遗留问题与未验证范围。

Critic 最小契约：

- 报告使用 `critic-report/v1`：`schema_version`、`target`、`target_hash`、`verdict`、`findings`。
- finding 含 `severity`（blocker/major/minor）、`summary`、`evidence`、`suggestion`，可附 `dimension` 与 `location`。
- 存在 blocker/major 时 `verdict=revise`；无阻断时为 `pass`。
- Critic 不修改文件，不复用作者自检结论作为通过依据；无签名、卡片、人工派发或轮次状态机。

## 6. 交付物与阶段产出

- 21 类文档：
  - PRD、MOD、FEAT、TD、ADR、API、DB、UIUX、TASK、DELIVERY、TP、TC。
  - TR、BUG、ITER、RELEASE、RUNBOOK、INCIDENT、SECURITY、CR、REVIEW（合计 21 类）。
- 模板与索引在 kit `docs/00-governance/templates/`（21 份）。
- 文档正面字段只保留 `code`（适用类型）、`title`、`template_version` 与领域关联字段；不含状态机、作者/评审/签发块。
- G0–G8 产出与 `contracts/workflow/phases.json` 一致：
  - G0：kit 与 `.sdlc/constitution.yaml`；G1：PRD/MOD/FEAT；G2：TD/ADR（按需 API/DB/UIUX）。
  - G3：TP/TC/TASK；G4：TASK 就绪；G5：代码/测试/DELIVERY/JUnit/Critic 结果。
  - G6：TR/BUG/全量 JUnit/回归记录；G7：RELEASE/ITER/RUNBOOK（按需 SECURITY）。
  - G8：REVIEW 复盘记录/上线验证/改进项（按需 INCIDENT/CR）。
- 研发规范：kit `docs/standards/` 保留 17 份工程规范与 `AGENTS.md` 选读索引，聚焦工程质量与交付要求，去除角色、审批、例外与流程强制表述。

## 7. 已删除机制

v4 彻底删除（不留可选开关）：

- 角色/团队与权限：R1–R10 权限表、角色注册表、公钥/签名、非作者分离、最小团队检查、角色 playbook 与角色技能包。
- 签批与流程编排：文档签批、终审卡、审批载荷/签名、评审轮次状态机、交接单、Run Lease、人工派发 Critic、阶段人工决策节点。
- 例外与审计：例外登记与签名、审计事件链/外部锚点、返工率/度量与基线、试点/推广证据、可读性试点。
- 旧配置与命令：
  - `governance-seeds` 配置模板（成员/执行器/引擎配置）、7 个旧 `.ps1` 包装脚本、`sdlc-context.cjs`。
  - 旧 CLI 命令：`approve`、`review-card*`、`review-self`、`review-prepare`、`context`、`exec` 等。
  - 其余已删除命令清单见 `docs/user-guide/cli-reference.md` §9。
- 仅检查流程合规的规则与流程字段已从 `contracts/` 与模板中移除；v4.0.0 破坏性变更记录见 [CHANGELOG.md](../CHANGELOG.md)。

## 8. 扩展指南

### 8.1 新增/调整文档类型

1. 编辑 `contracts/docs/types.json`（类型键、模板名、roots、filePattern、requiredFields、h2、tables 等）。
   - 在 `contracts/docs/section-specs.json` 补充每节 purpose/required_fields/must_include/validation_rules。
2. 如涉及编号，更新 `contracts/conventions/id-patterns.json`；如涉及追溯矩阵，更新 `contracts/docs/matrix.json`。
3. 运行 `node tools/codegen/generate.mjs` 重新生成模板与模板索引；`tools/codegen/lib/templates.mjs` 中的示例文案/落位按需调整（保持无流程术语）。
4. 运行 `node tools/codegen/generate.mjs --check` 与 `node tools/codegen/check-consistency.mjs` 确认零漂移与结构一致。

### 8.2 新增/修改规则

1. 在 `tools/gate/src/rules/*.ts` 实现或修改规则逻辑，并在 `contracts/rules.json` 登记规则 ID、严重级别、说明。
   - `scripts/check-rule-registry.mjs` 校验规则注册与引擎发射一致。
2. 补充行为测试（正例不误报、反例命中目标 `rule_id`）；避免恢复仅检查流程合规的规则。
3. 重新构建：`node tools/gate/scripts/build.mjs`（同步更新 kit 内 `sdlc-gate.cjs`）。
4. 运行类型检查与验证脚本（见 `docs/maintainers.md`）。

### 8.3 新增/修改技能

1. 在 `manifest.yaml` 的 `skills:` 下登记技能名（`sdlc-` 前缀）；`tools/codegen/generate.mjs` 当前校验技能数为 16，新增时同步调整 Codegen 与校验脚本。
2. 在 `tools/codegen/lib/skills-md.mjs` 补充技能定义（描述、输入、输出、门禁命令），不要手改 `sdlc-*/SKILL.md`。
3. 运行 `node tools/codegen/generate.mjs` 与 `--check`。

### 8.4 新增/调整 kit 文件

1. 动态生成物（模板、`SKILL.md`、版本元数据）改 `contracts/` 或 Codegen 源码；静态质量资产（规范、模板辅助文件）放在 `sdlc-install/assets/kit/`。
2. 同步更新 `sdlc-install/assets/kit-policy.json` 的 `replacePrefixes`、`livingFiles`、`managedBlockFiles`，确保已删除文件不再出现在策略中。
3. 运行 kit 同步/校验脚本与 `node tools/codegen/generate.mjs --check`。

### 8.5 构建与验证命令

```powershell
node tools/codegen/generate.mjs
node tools/codegen/generate.mjs --check
node tools/codegen/check-consistency.mjs
node tools/gate/scripts/build.mjs
node scripts/verify-all.mjs
pwsh scripts/verify-kit.ps1
```

说明：验证脚本按 v4 行为测试运行；完整维护清单与测试布局见 [maintainers.md](maintainers.md)。
