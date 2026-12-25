# sdlc-skills 文档索引

本页是仓库内文档的总入口（索引化，不重复正文）。先读本页选择路径，再进入对应文件；所有门禁命令、角色边界与评审动作以 `contracts/` 与 `tools/gate` 为唯一事实源。

## 1. 我该读哪份文档？

| 你的身份 / 目标 | 入口 | 说明 |
|---|---|---|
| 第一次安装或升级 kit | [README.md](../README.md) · [quickstart.md](user-guide/quickstart.md) · [CONTRIBUTING.md](../CONTRIBUTING.md) | 5 分钟安装、治理基座（actors/config/constitution/runners/锚点）、最小 0→1 闭环 |
| 查常用命令/参数/退出码 | [cli-reference.md](user-guide/cli-reference.md) | `sdlc-gate` v3.0.0 常用命令、关键参数、规则与退出码（含 v3.0.0 破坏性变更）；其余命令用 `sdlc-gate --help` 查看（以当前实现为准） |
| 按角色照着手册执行 | [role-playbooks/](user-guide/role-playbooks/) | R1–R10 全部 10 份角色手册（可启动 skill/签发范围/门禁命令） |
| 从 v2.0 升级 / 从 v2.1 升级到 v3.0 | [v2-to-v2.1.md](migration/v2-to-v2.1.md) · [v2.1-to-v3.0.md](migration/v2.1-to-v3.0.md) | 备份、升级、破坏性变更处理、回滚与 v3 就绪预演（v3.0.0 仍无 writer） |
| 技术部门负责人 / 流程设计者 | [详细设计与全流程使用说明](design/sdlc-skills-detailed-design-and-usage-guide.md) · [落地边界与推广前置](user-guide/adoption-boundaries.md) | 完整设计、16 技能逐项规格、脚本、G0–G8 操作、权限边界、示例 prompt 与假设清单 |
| 评估推广边界/最小团队/声明性字段/异栈适配 | [落地边界与推广前置](user-guide/adoption-boundaries.md) | 最小团队与 ITER 双 R10 约束、15 个 declarative-only 字段（`obligations` 提示）、技术栈适配清单与真实试点证据要求 |
| 配置 CI 外部审计锚点 | [CI 外部锚点配置](user-guide/ci-audit-anchor.md) | GitHub Actions / GitLab CI 仓库外锚点持久化、`--init-anchor` bootstrap、排障 |
| 采集与校验真实试点/推广证据 | [试点与推广证据归档规范](user-guide/pilot-evidence-archive.md) | 7 项真实证据字段门槛、语义质量人工抽样、`check-promotion-evidence.mjs --require` |
| 查 v2.1 组织拍板结论 | [v2.1 组织拍板记录](governance/org-decisions-v2.1.md) | 角色/签批/strict/基线/工具绑定/例外审批/评审阈值与 adapter 白名单的已生效默认 |
| 按角色最小权限安装技能 | [quickstart.md](user-guide/quickstart.md) §4 | `scripts/install-role-bundle.ps1` 读取 `permissions.json`，只复制该角色可启动的 skill |
| 想先跑一遍 0→1 流程 | [0→1 离线演示](../examples/0to1-demo/README.md) | 不绑定 Agent 工具；`run-demo.mjs` 演示 5 项能力（角色越权、评审能力探测、converge 缺口、返工指标、v3 预演）；`run-full-flow.mjs` 跑完整 G0–G8 沙箱全链（人类签发用测试夹具密钥） |
| 查看 v3.0.0 变更清单/验证结果/剩余风险 | [v3.0.0 发布报告](reports/sdlc-skills-v3.0.0-release-report.md) | 初始提交 `3966608` 历史记录 + 2026-12-25 评审整改工作区实测、当前未提交/未合并/未打 tag 状态与剩余风险 |
| 查看 2.1.0 历史落实证据 | [实施报告](reports/archive/sdlc-skills-v2.1.0-implementation-report.md) · [v2.1 自动评测报告](../evals/reports/v21-eval-report.json) | 2.1.0 阶段落实记录（历史快照，当前测试/评测以 CHANGELOG 与 `evals/reports/` 为准） |
| 修改模板 / 契约 / 门禁代码 | [CONTRIBUTING.md](../CONTRIBUTING.md) · [evals/README.md](../evals/README.md) | 单一事实源、禁止手改生成物、评测与变异测试口径 |
| 接入不同 Agent 工具 | [adapters/README.md](../adapters/README.md) | 技能安装面接入、prompt-only 派发、子 Agent 自动派发适配器与安全边界 |

## 2. 文档分层

```text
README.md / CHANGELOG.md              面向使用者的安装、升级与版本说明
docs/README.md                        本索引
docs/user-guide/                      操作指南（快速开始/角色/评审/技能包/落地边界/10 份角色手册）
docs/design/                          详细设计与全流程使用说明（含 16 技能规格与示例 prompt）
docs/reports/                         v3.0.0 发布报告；archive/ 为历史快照归档（不随版本更新）
docs/governance/                      组织拍板记录
docs/migration/                       迁移说明（v2→v2.1、v2.1→v3.0 升级与破坏性变更）
contracts/                            单一事实源（角色权限、规则、评审、可读性、阶段）
tools/gate/src/                       确定性门禁实现
evals/                                Golden / v2.1 专项评测与报告
examples/0to1-demo/                   工具无关的 0→1 演示与全流程入口
sdlc-install/                         安装器与 kit 快照（kit 内 docs 为项目侧交付）
```

## 3. 阅读顺序（新团队落地）

1. 读 [落地边界](user-guide/adoption-boundaries.md) §6 的评审与签发边界，以及 [quickstart](user-guide/quickstart.md) §7 的阶段与评审节点速查；角色可启动技能以 `contracts/roles/permissions.json` 与对应角色手册为准。
2. 用 `scripts/install-role-bundle.ps1 -Role R1 -TargetDir <dir>` 为每个角色生成最小技能包，不同角色不共享可写工作副本；按 [落地边界](user-guide/adoption-boundaries.md) 确认 ≥2 名 R10 与兼岗矩阵。
3. 按 [0→1 离线演示](../examples/0to1-demo/README.md) 在沙箱跑通：先 `node examples/0to1-demo/run-demo.mjs`（5 项能力），再 `node examples/0to1-demo/run-full-flow.mjs`（完整 G0–G8 全链；夹具签批不替代生产真人）。
4. 接入团队仓库前，先阅读 [adapters/README.md](../adapters/README.md) 确认你的 Agent 工具属于自动派发还是 prompt-only 通道，并核对 [落地边界](user-guide/adoption-boundaries.md) 的真实证据前置条件。
5. 试点/推广前运行 `node scripts/check-pilot-readiness.mjs --project-root <项目> --require-external-anchor` 与 `node scripts/check-promotion-evidence.mjs --require`；当前真实证据为 0/7（如实缺失，不得用模拟报告替代）。

## 4. 文档地图与唯一事实源

规则：同一事实只写在“唯一事实源”文档，其它文档只允许“一句话 + 链接”。新增文档必须在下表登记类型与事实源。

| 文档 | 类型 | 唯一事实源 | 允许重复范围 |
|---|---|---|---|
| `README.md` | 入口索引 | — | 30 秒路径 + 5 条边界 |
| `docs/README.md` | 索引 + 术语表 | — | 文档地图、阅读顺序、术语 |
| `docs/user-guide/quickstart.md` | 操作指南 | `cli-reference.md` | 最短闭环命令 |
| `docs/user-guide/cli-reference.md` | 命令参考 | `tools/gate/src/cli.ts` | 命令、参数、退出码 |
| `docs/user-guide/adoption-boundaries.md` | 边界 SSOT | `contracts/` | 评审/签发/strict/legacy/锚点、最小团队、声明性字段、异栈、证据前置 |
| `docs/user-guide/role-playbooks/` | 角色手册（派生） | `contracts/roles/permissions.json` | `## 可启动 skill` 必须与契约一致 |
| `docs/user-guide/ci-audit-anchor.md` | 操作指南 | `cli-reference.md` | CI 锚点配置与排障 |
| `docs/user-guide/pilot-evidence-archive.md` | 规范 SSOT | `scripts/check-promotion-evidence.mjs` | 7 项证据字段门槛 |
| `docs/migration/` | 升级指南 | `CHANGELOG.md` | 升级步骤与破坏性变更 |
| `docs/design/` | 设计说明 | `contracts/` 与 `sdlc-*/SKILL.md` | 设计理由、示例 prompt、假设与待确认 |
| `docs/governance/org-decisions-v2.1.md` | 决策记录 | 本文件 | 已生效组织默认 |
| `docs/reports/` | 发布报告 | `CHANGELOG.md` 与 `evals/reports/` | 变更清单、验证结果、剩余风险 |
| `docs/reports/archive/` | 归档（历史快照） | — | 不随版本更新 |
| `CONTRIBUTING.md` | 维护纪律 | `contracts/` | 单一事实源与修改边界 |
| `adapters/README.md` | 接入说明 | `contracts/` | runner 能力与安全边界 |
| `evals/README.md` | 评测说明 | `evals/run-golden-eval.mjs` | 评测口径与诚实边界 |
| `examples/0to1-demo/README.md` | 演示说明 | `examples/0to1-demo/run-demo.mjs` | 演示步骤 |
| `sdlc-*/SKILL.md` | **生成物，禁止手改** | `tools/codegen/lib/skills-md.mjs` 与 `contracts/` | — |
| `sdlc-*/references/` | 技能参考（手写） | 对应 `SKILL.md` 与契约 | 领域细则 |
| `sdlc-install/assets/kit/` | 交付 kit（部分生成物） | `contracts/` | 规范 18 / 模板 21 / 脚本 7 数量固定 |

## 5. 事实—文档对照表（防漂移）

| 事实 | 唯一事实源 | 其它文档允许的写法 |
|---|---|---|
| 角色—技能—签发权限 | `contracts/roles/permissions.json` | 角色手册 `## 可启动 skill`（门禁校验）；其余只链接 |
| 评审 / 签发 / strict / legacy / 锚点语义 | `docs/user-guide/adoption-boundaries.md` | 一句话 + 链接 |
| 命令、参数、退出码 | `docs/user-guide/cli-reference.md` | quickstart 只写最短闭环；其余用 `--help` |
| 阶段门与评审节点 | `contracts/workflow/phases.json` | 手册与 quickstart 只写“本阶段要做什么” |
| 最小团队 / 声明性字段 / 异栈 / 推广前置 | `docs/user-guide/adoption-boundaries.md` | 一句话 + 链接 |
| 试点证据 7 项 | `docs/user-guide/pilot-evidence-archive.md` | 一句话 + 链接 |
| 0→1 演示 | `examples/0to1-demo/README.md` | 一句话 + 链接 |
| 可读性标准 | `contracts/readability/standard.json` | 只引用 RD 编号与阈值 |

## 6. 术语表

| 术语 | 一句话定义 |
|---|---|
| kit | 安装到业务项目的治理基座：规范、模板、脚本与契约只读副本 |
| 门禁（`sdlc-gate`） | 确定性 CLI：校验、评审、签发、阶段门与度量 |
| SSOT | 单一事实源：同一事实只在一处定义 |
| 生成物 | 由 `tools/codegen` 从契约生成的文件，禁止手改 |
| strict / legacy | 严格模式 / 显式历史兼容模式（`strict:false` + `strict_reason`） |
| 签发类 / 非签发类 | 走 `approve` 的类型 / 走 `review-card-sign` 的 DELIVERY、TC、BUG、CR |
| 终审卡（review-card） | 一页人类终审材料：决策、证据表、风险与未决项 |
| Run Lease | 一次角色任务启动的租约，由 `context build` 生成 |
| handoff | 阶段间的哈希交接记录 |
| G0–G8 | 阶段门：初始化→需求→设计→任务→实现→测试→发布→运维→复盘 |
| RD-01…RD-12 | 可读性标准条款编号 |
