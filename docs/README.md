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

- 契约与模板单一事实源是 `contracts/`；生成物（21 份模板、16 份 `SKILL.md`、版本元数据）由 `tools/codegen/` 生成，禁止手改。
- 门禁唯一实现是 `tools/gate/src/`，构建为单文件 `docs/00-governance/scripts/sdlc-gate.cjs` 并同步进 kit。
- 项目 kit 的唯一事实源是 `sdlc-install/assets/kit/`，策略清单是 `sdlc-install/assets/kit-policy.json`。
- 命令参数与退出码只写在 `cli-reference.md`；其它文档只写最短示例并链接本页。

## 术语

| 术语 | 说明 |
|---|---|
| kit | 安装到业务项目的交付基座：模板、规范、契约副本、门禁脚本与追溯矩阵 |
| 门禁（`sdlc-gate`） | 确定性 CLI：检查文档与交付结果正确性 |
| 自动独立 Critic | 技能自动派生的只读、全新上下文审查子会话，只审查正确性 |
| 受管文档 | 按 `contracts/docs/types.json` 纳管的 21 类文档 |
| G0–G8 | 阶段编号：初始化、需求、设计、任务、实现、测试、发布、运维、复盘 |
| docpack | 任务包上游切片生成与校验机制 |
| JUnit 证据 | 归档到 `.sdlc/evidence/*.xml` 的真实测试结果 |
