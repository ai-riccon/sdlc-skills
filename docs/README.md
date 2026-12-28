# sdlc-skills 文档地图

本页只做索引与事实源登记，不重复正文。
命令与退出码以 [cli-reference.md](user-guide/cli-reference.md) 为准；架构与扩展以 [architecture.md](architecture.md) 为准。

## 阅读入口

| 目标 | 入口 |
|---|---|
| 第一次安装并跑通 0→1 | [README.md](../README.md) · [quickstart.md](user-guide/quickstart.md) |
| 查命令、参数、退出码、rule_id | [cli-reference.md](user-guide/cli-reference.md) |
| 理解目标架构与扩展方式 | [architecture.md](architecture.md) |
| 维护、构建、测试与零漂移检查 | [maintainers.md](maintainers.md) · [CONTRIBUTING.md](../CONTRIBUTING.md) |
| 接入 Agent 工具与 Critic 子会话 | [adapters/README.md](../adapters/README.md) |
| 跑通单人 + 多 Agent 0→1 示例 | [examples/0to1-demo/README.md](../examples/0to1-demo/README.md) |
| 了解 v4 验证口径与入口 | [evals/README.md](../evals/README.md) |
| 版本历史 | [CHANGELOG.md](../CHANGELOG.md) |

## 文档地图

| 文档 | 类型 | 唯一事实源 |
|---|---|---|
| `docs/README.md` | 文档地图与索引 | 本文件 |
| `docs/user-guide/quickstart.md` | 操作指南 | `docs/user-guide/cli-reference.md` |
| `docs/user-guide/cli-reference.md` | 命令参考 | `tools/gate/src/cli.ts` |
| `docs/architecture.md` | 架构与扩展指南 | `contracts/` 与 `tools/` |
| `docs/maintainers.md` | 维护与测试指南 | `scripts/` 与 `tools/` |
| `adapters/README.md` | Agent 工具接入与 Critic 接入说明 | `tools/gate/src/cli.ts` 与 `manifest.yaml` |
| `examples/0to1-demo/README.md` | 端到端 0→1 示例说明 | `examples/0to1-demo/run-demo.mjs` |
| `evals/README.md` | v4 验证口径与入口 | `scripts/verify-all.mjs` 与 `tools/gate/test/` |

## 事实源约定

- 契约与模板单一事实源是 `contracts/`；生成物（22 份模板：原 21 类交付物不删减 + 新增 TASKLIST 活清单、16 份 `SKILL.md`、版本元数据）由 `tools/codegen/` 生成，禁止手改。
- 门禁唯一实现是 `tools/gate/src/`，构建为单文件 `docs/00-governance/scripts/sdlc-gate.cjs` 并同步进 kit。
- 项目 kit 的唯一事实源是 `sdlc-install/assets/kit/`，策略清单是 `sdlc-install/assets/kit-policy.json`。
- 拆分与定稿变更口径：大型/多微服务项目按业务域拆多个 PRD/MOD/FEAT/TD/API/DB/UIUX/TASK（编号全库唯一，由追溯矩阵与 `docs/tasks/task-list.md` 统一覆盖）；受管文档子文件夹划分策略见 kit [docs/README.md](../sdlc-install/assets/kit/docs/README.md)「受管文档子文件夹划分策略」与「大规模项目分片与归档策略」（需求/设计/任务/测试按域/服务/模块子目录，task-list 与追溯矩阵根入口固定；上千任务用根总览 `清单模式: 总览` + `task-list-index` + 明细分片、矩阵主表可拆 `traceability/` 分片 + 根 `traceability-index`；`project/`/`operations/`/CR/REVIEW 可按年份/迭代/发布分组，RUNBOOK 根单例、BUG 可周期拆分、`error-codes.yaml` 不拆分，归档镜像原相对路径，单域小型兼容现有布局）；已定稿文档的清单为基线快照，新增模式无需回写旧 PRD/MOD，冲突变更按替代版本新文件名+归档原文档到 `docs/.archive/YYYYMMDD/原相对路径`+`change-map` 变更标注表处理；定稿基线不得原地改写（`BASELINE-IMMUTABLE` 按 Git 基线阻断）；变更自上而下且 CR 为轻量历史快照：下游发现上游矛盾/缺口先 CR 修订上游并关闭上游门禁再同步下游/同级，CR §2 `change-impact` 必须评估全部关联文档（先 `change impact --file <CR>` 自动计算变更文档、全部被引用关联文档与缺失行，再逐项登记关系/处置/依据；`CR-IMPACT-SYNC` 校验覆盖与 Git 基线实际 diff 自洽，不追溯旧 CR 的后续替代版本）；已提交但缺 Critic 的存量文档只读补审留证，revise 须走 CR 替代版本；TASK §2 仅引用上游需求/设计文档（禁止 TC/TP/TR/BUG/DELIVERY/RELEASE/ITER 等下游文档，测试口径取自 FEAT FR/AC），其他文档仅校验显式上游声明字段与指定关系表、普通目录/对照/证据表格引用不误判，`TRACE-DIRECTION` 清零。
- 命令参数与退出码只写在 `cli-reference.md`；其它文档只写最短示例并链接本页。

## 术语

| 术语 | 说明 |
|---|---|
| kit | 安装到业务项目的交付基座：模板、规范、契约副本、门禁脚本与追溯矩阵 |
| 门禁（`sdlc-gate`） | 确定性 CLI：检查文档与交付结果正确性 |
| 自动独立 Critic | 技能自动派生的只读、全新上下文审查子会话，只审查正确性 |
| 受管文档 | 按 `contracts/docs/types.json` 纳管的 22 类文档（原 21 类交付物 + TASKLIST 活清单）；已定稿文档被替代时原样归档到 `docs/.archive/YYYYMMDD/原相对路径`，新替代版本用 `change-map` 变更标注表 |
| G0–G8 | 阶段编号：初始化、需求、设计、任务、实现、测试、发布、运维、复盘 |
| docpack | 任务包上游切片生成与校验机制 |
| JUnit 证据 | 归档到 `.sdlc/evidence/*.xml` 的真实测试结果 |
