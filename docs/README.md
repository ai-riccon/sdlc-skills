# sdlc-skills 文档索引

> **谁该读**：第一次进仓库、想找"该读哪份文档"的人，以及要新增或修改文档的维护者。
> **读完能做什么**：按身份找到入口文档；知道每类事实的唯一事实源，避免重复抄写。
> **下一步**：安装与最短闭环见 [quickstart.md](user-guide/quickstart.md)；维护纪律见 [CONTRIBUTING.md](../CONTRIBUTING.md)。

门禁命令、角色边界与评审动作以 `contracts/` 与 `tools/gate` 为唯一事实源；本页只做索引，不重复正文。

## 1. 我该读哪份文档

结论：按身份选一行入口；需要命令细节时一律回到 cli-reference。

| 身份或目标 | 入口 |
|---|---|
| 第一次安装或升级 | [README.md](../README.md) · [quickstart.md](user-guide/quickstart.md) |
| 查命令、参数、退出码 | [cli-reference.md](user-guide/cli-reference.md) |
| 按角色照做 | [role-playbooks/](user-guide/role-playbooks/) |
| 升级 v2.0 到 v2.1 或 v2.1 到 v3.0 | [v2-to-v2.1.md](migration/v2-to-v2.1.md) · [v2.1-to-v3.0.md](migration/v2.1-to-v3.0.md) |
| 技术负责人看完整设计 | [详细设计与全流程使用说明](design/sdlc-skills-detailed-design-and-usage-guide.md) |
| 评估推广边界与前置 | [adoption-boundaries.md](user-guide/adoption-boundaries.md) |
| 配置 CI 外部锚点 | [ci-audit-anchor.md](user-guide/ci-audit-anchor.md) |
| 采集推广证据 | [pilot-evidence-archive.md](user-guide/pilot-evidence-archive.md) |
| 查组织拍板结论 | [org-decisions-v2.1.md](governance/org-decisions-v2.1.md) |
| 先跑一遍 0→1 流程 | [0→1 离线演示](../examples/0to1-demo/README.md) |
| 看 v3.0.0 变更与剩余风险 | [v3.0.0 发布报告](reports/sdlc-skills-v3.0.0-release-report.md) |
| 看 2.1.0 历史证据 | [实施报告](reports/archive/sdlc-skills-v2.1.0-implementation-report.md) |
| 改模板、契约或门禁代码 | [CONTRIBUTING.md](../CONTRIBUTING.md) · [evals/README.md](../evals/README.md) |
| 接入不同 Agent 工具 | [adapters/README.md](../adapters/README.md) |

## 2. 目录分层

结论：先记住 4 个入口目录，其余按需查。

| 路径 | 内容 |
|---|---|
| `README.md`、`CHANGELOG.md` | 安装、升级与版本说明 |
| `docs/user-guide/` | 操作指南：quickstart、cli-reference、边界、锚点、证据与 10 份角色手册 |
| `docs/design/` | 详细设计与全流程使用说明（含示例 prompt） |
| `docs/migration/`、`docs/governance/`、`docs/reports/` | 升级指南、组织拍板记录、发布报告；`archive/` 为历史快照 |
| `contracts/`、`tools/gate/src/` | 单一事实源与确定性门禁实现 |
| `evals/`、`examples/0to1-demo/` | 评测与工具无关的 0→1 演示 |
| `sdlc-install/`、`sdlc-*/` | 安装器与 kit 快照、16 个技能 |

## 3. 新团队阅读顺序

结论：先边界后操作，先沙箱后接入。

1. 读 [adoption-boundaries.md](user-guide/adoption-boundaries.md) §6（评审与签发边界）。
   再读 [quickstart.md](user-guide/quickstart.md) §6（阶段节点）。
2. 用 `scripts/install-role-bundle.ps1 -Role R1 -TargetDir <dir>` 为每个角色生成最小技能包，并确认 ≥2 名 R10 与兼岗矩阵。
3. 在沙箱跑 [0→1 离线演示](../examples/0to1-demo/README.md)：先 `run-demo.mjs`，再 `run-full-flow.mjs`；夹具签批不替代生产真人。
4. 接入团队仓库前读 [adapters/README.md](../adapters/README.md)，确认工具属于自动派发还是 prompt-only 通道。
5. 试点前跑 `check-pilot-readiness.mjs --require-external-anchor` 与 `check-promotion-evidence.mjs --require`；当前真实证据 0/7。

## 4. 文档地图与唯一事实源

结论：同一事实只写在唯一事实源文档，其它文档只写"一句话 + 链接"；新增文档必须在此登记类型与事实源。

| 文档 | 类型 | 唯一事实源 |
|---|---|---|
| `README.md` | 入口索引 | — |
| `docs/README.md` | 索引与术语表 | — |
| `docs/user-guide/quickstart.md` | 操作指南 | `cli-reference.md` |
| `docs/user-guide/cli-reference.md` | 命令参考 | `tools/gate/src/cli.ts` |
| `docs/user-guide/adoption-boundaries.md` | 边界 SSOT | `contracts/` |
| `docs/user-guide/role-playbooks/` | 角色手册（派生） | `contracts/roles/permissions.json` |
| `docs/user-guide/ci-audit-anchor.md` | 操作指南 | `cli-reference.md` |
| `docs/user-guide/pilot-evidence-archive.md` | 规范 SSOT | `scripts/check-promotion-evidence.mjs` |
| `docs/migration/` | 升级指南 | `CHANGELOG.md` |
| `docs/design/` | 设计说明 | `contracts/` 与 `sdlc-*/SKILL.md` |
| `docs/governance/org-decisions-v2.1.md` | 决策记录 | 本文件 |
| `docs/reports/` | 发布报告 | `CHANGELOG.md` 与 `evals/reports/` |
| `docs/reports/archive/` | 归档快照，不随版本更新 | — |
| `CONTRIBUTING.md` | 维护纪律 | `contracts/` |
| `adapters/README.md` | 接入说明 | `contracts/` |
| `evals/README.md` | 评测说明 | `evals/run-golden-eval.mjs` |
| `examples/0to1-demo/README.md` | 演示说明 | `examples/0to1-demo/run-demo.mjs` |
| `sdlc-*/SKILL.md` | 生成物，禁止手改 | `tools/codegen/lib/skills-md.mjs` |
| `sdlc-*/references/` | 技能参考（手写） | 对应 `SKILL.md` 与契约 |
| `sdlc-install/assets/kit/` | 交付 kit（部分生成物） | `contracts/` |

## 5. 事实—文档对照（防漂移）

结论：下表 8 类事实只能出现在唯一事实源，其余文档按"允许写法"处理；重复范围由本表约束。

| 事实 | 唯一事实源 | 其它文档允许的写法 |
|---|---|---|
| 角色、技能与签发权限 | `contracts/roles/permissions.json` | 角色手册 `## 可启动 skill`（门禁校验），其余只链接 |
| 评审、签发、strict、legacy、锚点语义 | `adoption-boundaries.md` | 一句话加链接 |
| 命令、参数、退出码 | `cli-reference.md` | quickstart 只写最短闭环 |
| 阶段门与评审节点 | `contracts/workflow/phases.json` | 手册与 quickstart 只写本阶段要做什么 |
| 最小团队、声明性字段、异栈、推广前置 | `adoption-boundaries.md` | 一句话加链接 |
| 试点证据 7 项 | `pilot-evidence-archive.md` | 一句话加链接 |
| 0→1 演示 | `examples/0to1-demo/README.md` | 一句话加链接 |
| 可读性标准 | `contracts/readability/standard.json` | 只引用 RD 编号与阈值 |

## 6. 术语表

结论：术语首次出现时按此表给一句话定义；新术语在此登记，不在其它文档各自解释。

| 术语 | 一句话定义 |
|---|---|
| kit | 安装到业务项目的治理基座：规范、模板、脚本与契约只读副本 |
| 门禁（`sdlc-gate`） | 确定性 CLI：校验、评审、签发、阶段门与度量 |
| SSOT | 单一事实源：同一事实只在一处定义 |
| 生成物 | 由 `tools/codegen` 从契约生成的文件，禁止手改 |
| strict / legacy | 严格模式 / 显式历史兼容模式（`strict:false` 加 `strict_reason`） |
| 签发类 / 非签发类 | 走 `approve` 的类型 / 走 `review-card-sign` 的 DELIVERY、TC、BUG、CR |
| 终审卡（review-card） | 一页人类终审材料：决策、证据表、风险与未决项 |
| Run Lease | 一次角色任务启动的租约，由 `context build` 生成 |
| handoff | 阶段间的哈希交接记录 |
| 受治理文档 | 由门禁纳管、带 frontmatter 与状态的文档 |
| G0–G8 | 阶段门：初始化、需求、设计、任务、实现、测试、发布、运维、复盘 |
| RD-01…RD-12 | 可读性标准条款编号 |

## 7. 文档门禁（机器可检）

结论：改完人类文档跑 `node scripts/check-docs.mjs`（只读）；阻断项必须清零，告警项按需处理。

- 阻断：行宽 > 120 字符、单段 > 3 句或 > 200 字符、长度预算超限且未登记例外、禁用完成语、独占一行的模板填充句、未在 §4 登记的新文档、kit 规范「## 目录」缺失或与二级章节不一致。
- 告警：孤儿文档、≥80 字符长句跨文档重复、H2 首块无结论词、模糊词、选读文档行宽、活跃文档单元 > 14。
- 链接与路径有效性由 `tools/codegen/check-consistency.mjs` 负责，本门禁不重复实现。
- 预算例外登记在脚本 `BUDGET_EXCEPTIONS`，必须写明取舍理由，收敛后删除。