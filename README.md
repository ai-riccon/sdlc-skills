# sdlc-skills v3.0.0

技术部门用一套 **Agent 工具无关** 的契约与确定性门禁，驱动任意 Agent 完成软件从 0 到 1 交付：角色可验证、任务启动可拒绝、阶段可交接、关键节点可独立评审、交付物可读可追溯、返工可度量。

## 快速入口

| 我想… | 先读 |
|---|---|
| 5 分钟安装并跑通第一次 | [docs/user-guide/quickstart.md](docs/user-guide/quickstart.md) |
| 查全部 CLI 命令与退出码 | [docs/user-guide/cli-reference.md](docs/user-guide/cli-reference.md) |
| 按角色只安装允许的 skill | [docs/user-guide/role-bundles-and-demo.md](docs/user-guide/role-bundles-and-demo.md) |
| 理解 R1–R10、评审与签批 | [docs/user-guide/roles-and-review-v2.1.md](docs/user-guide/roles-and-review-v2.1.md) |
| 评估推广边界/最小团队/声明性字段/异栈适配 | [docs/user-guide/adoption-boundaries.md](docs/user-guide/adoption-boundaries.md) |
| 从 v2.0 升级到 v2.1 | [docs/migration/v2-to-v2.1.md](docs/migration/v2-to-v2.1.md) |
| 了解 v2.1 → v3.0 升级与破坏性变更 | [docs/migration/v2.1-to-v3.0.md](docs/migration/v2.1-to-v3.0.md) |
| 接 Claude Code/Codex/Cursor/OpenCode 等 | [adapters/README.md](adapters/README.md) |
| 运行工具无关 0→1 演示 | [examples/0to1-demo/README.md](examples/0to1-demo/README.md) | `run-demo.mjs` 5 项能力演示；`run-full-flow.mjs` 完整 G0–G8 全链沙箱演练 |
| 参与维护/改契约/跑评测 | [CONTRIBUTING.md](CONTRIBUTING.md) · [docs/README.md](docs/README.md) |
| 看 v3.0.0 变更清单/验证结果/剩余风险 | [docs/reports/sdlc-skills-v3.0.0-release-report.md](docs/reports/sdlc-skills-v3.0.0-release-report.md) |
| 看 2.1.0 落实与验证证据 | [docs/reports/sdlc-skills-v2.1.0-implementation-report.md](docs/reports/sdlc-skills-v2.1.0-implementation-report.md) |

## 30 秒版本

```powershell
# 1) 安装技能包
pwsh -NoProfile -File install.ps1 -Force
# 2) 初始化项目 kit（已有项目先备份，使用 -Action upgrade）
pwsh -NoProfile -File sdlc-install/scripts/install-kit.ps1 -Action init -ProjectRoot <你的项目>
# 3) 项目内跑门禁（安装后脚本位于 docs/00-governance/scripts/）
node <你的项目>/docs/00-governance/scripts/sdlc-gate.cjs check
# 4) 按角色安装最小技能包（示例：R6 开发实现负责人）
pwsh -NoProfile -File scripts/install-role-bundle.ps1 -Role R6 -TargetDir D:\tmp\sdlc-role-R6
```

## 核心边界

- **角色**：`contracts/roles/permissions.json` 是唯一事实源；R1–R10 只能启动自己 `allowed_start_skills` 范围内的 skill，越权 fail-closed（`ROLE-UNAUTHORIZED-SKILL` / `ROLE-SIGNER-NOT-ALLOWED`）。
- **评审**：作者 `review-self` 仅自检；随后由已验证 runner 自动派发独立会话子 Agent，或输出 `review-prompt.md` 停下交人类派发；主 Agent 按 findings 整改（≤3 轮）；最终 `approve` 必须由非作者人类签名（严格模式拒绝 Agent 环境签批）。
- **阶段与证据**：G0–G8 阶段门 + handoff 哈希交接；JUnit 必须绑定 commit/CI；CR 关闭必须有落地与传播证据；`converge` 不得以 checkbox 当完成证据。
- **可读性**：12 维 `contracts/readability/standard.json` + 逐章节 `contracts/docs/section-specs.json` + 一页 `review-card`。
- **返工度量**：`R=W/H`、`FPY`、`LPH`、Wilson 95% 上限与冻结基线；无 measured 基线时 `claimedRework100xSupported=false`，不虚报 1/100。
- **版本**：当前 `3.0.0`，`templateVersion=v2.1`（模板契约未变，既有文档 `template_version` 继续有效）。v3.0.0 相对 v2.1.6 的破坏性变更、升级步骤与 v3.1 延后项见 [docs/migration/v2.1-to-v3.0.md](docs/migration/v2.1-to-v3.0.md)；`migrate --to v3` 仍只提供 dry-run 就绪预演（`--write` fail-closed，writer 计划在 v3.1）。

## 文档索引与目录

完整文档地图见 [docs/README.md](docs/README.md)。主要目录：`contracts/`（单一事实源）、`tools/gate/`（门禁实现与测试）、`sdlc-install/`（安装器与 kit）、`sdlc-*/`（16 个技能）、`evals/`（Golden/v2.1 评测）、`examples/0to1-demo/`、`adapters/`、`docs/`。

升级/影响范围与兼容说明见 [CHANGELOG.md](CHANGELOG.md) 与迁移文档。