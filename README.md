# sdlc-skills

> **谁该读**：技术部门全员，尤其是第一次接触本项目的项目经理、需求、设计、开发、测试与治理角色。
> **读完能做什么**：5 分钟装好技能包与项目 kit，知道命令、角色边界、升级说明分别去哪查。
> **下一步**：先跑「30 秒版本」，再按「快速入口」跳到对应文档。

> 发布状态：`v3.0.0` 位于 `release/v3.0.0` 分支，待合并 `main` 与打 `pack-v3.0.0` tag 后才视为已发布。

## 这是什么

一句话：技术部门用一套 **Agent 工具无关** 的契约与确定性门禁，驱动任意 Agent 完成软件从 0 到 1 交付。

六个可验证承诺：角色可验证、任务启动可拒绝、阶段可交接、关键节点可独立评审、交付物可读可追溯、返工可度量。

## 快速入口

按目的跳转，每行只指向一份主文档。

| 我想… | 先读 |
|---|---|
| 5 分钟安装并跑通第一次 | [docs/user-guide/quickstart.md](docs/user-guide/quickstart.md) |
| 查常用 CLI 命令与退出码 | [docs/user-guide/cli-reference.md](docs/user-guide/cli-reference.md) |
| 按角色只安装允许的 skill | [docs/user-guide/quickstart.md](docs/user-guide/quickstart.md) §4 |
| 理解 R1–R10、评审与签批 | [docs/user-guide/adoption-boundaries.md](docs/user-guide/adoption-boundaries.md) · [docs/user-guide/role-playbooks/](docs/user-guide/role-playbooks/) |
| 评估推广边界、最小团队、声明性字段、异栈适配 | [docs/user-guide/adoption-boundaries.md](docs/user-guide/adoption-boundaries.md) |
| 从 v2.0 升级到 v2.1 | [docs/migration/v2-to-v2.1.md](docs/migration/v2-to-v2.1.md) |
| 了解 v2.1 → v3.0 升级与破坏性变更 | [docs/migration/v2.1-to-v3.0.md](docs/migration/v2.1-to-v3.0.md) |
| 接 Claude Code / Codex / Cursor / OpenCode 等 | [adapters/README.md](adapters/README.md) |
| 运行工具无关 0→1 演示 | [examples/0to1-demo/README.md](examples/0to1-demo/README.md) |
| 参与维护、改契约、跑评测 | [CONTRIBUTING.md](CONTRIBUTING.md) · [docs/README.md](docs/README.md) |
| 看 v3.0.0 变更清单、验证结果与剩余风险 | [docs/reports/sdlc-skills-v3.0.0-release-report.md](docs/reports/sdlc-skills-v3.0.0-release-report.md) |
| 看 2.1.0 落实与验证证据 | [docs/reports/archive/sdlc-skills-v2.1.0-implementation-report.md](docs/reports/archive/sdlc-skills-v2.1.0-implementation-report.md) |

参数全集以命令行帮助输出为准；文档只收录常用与关键参数。

## 30 秒版本

四步：装技能包 → 初始化项目 kit → 在项目内验证 → 按角色装最小技能包。

```powershell
# 1) 安装技能包
pwsh -NoProfile -File install.ps1 -Force
# 2) 初始化项目 kit（已有项目先备份，使用 -Action upgrade）
pwsh -NoProfile -File sdlc-install/scripts/install-kit.ps1 -Action init -ProjectRoot <你的项目>
# 3) 在项目内验证安装（bundle 以 cwd/--repo-root 定位项目；全新项目无受管文档时 check 按设计 exit 2 GATE-ENV-NO-DOCS）
Push-Location <你的项目>
node docs/00-governance/scripts/sdlc-gate.cjs --version --json
# 创建首份受管文档后，按文档校验：
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <文档路径>
Pop-Location
# 4) 按角色安装最小技能包（示例：R6 开发实现负责人）
pwsh -NoProfile -File scripts/install-role-bundle.ps1 -Role R6 -TargetDir D:\tmp\sdlc-role-R6
```

## 核心边界

完整边界以 [docs/user-guide/adoption-boundaries.md](docs/user-guide/adoption-boundaries.md) 为准；本页只列 5 条。

1. **角色与权限**：唯一事实源是 `contracts/roles/permissions.json`。
   越权启动在写盘前拒绝（`ROLE-UNAUTHORIZED-SKILL` / `ROLE-SIGNER-NOT-ALLOWED`）。
2. **评审与签发**：作者自检不等于独立评审。签发类由非作者人类 `approve`；非签发类（DELIVERY/TC/BUG/CR）由非作者人类签终审卡。Agent 不能签发。
3. **阶段与证据**：G0–G8 阶段门 + handoff 哈希交接。JUnit 归档 `.sdlc/evidence/*.xml`，仅 XML 自报 provenance，非密码学证明。
4. **例外与可读性**：例外须 R10 人类签名并绑定补偿任务哈希。可读性按 RD-01…RD-12 与 12 维语义评审。
5. **返工与版本**：返工 `R=W/H`，无 measured 基线不得宣称 1/100。
   `templateVersion=v2.1` 未变，既有文档继续有效；`migrate --to v3` 仍只提供 dry-run（writer 计划 v3.1）。

## 目录与文档

先看 [docs/README.md](docs/README.md) 的完整文档地图；升级与兼容说明见 [CHANGELOG.md](CHANGELOG.md) 与迁移文档。

| 目录 | 内容 |
|---|---|
| `contracts/` | 单一事实源（角色权限、文档契约、错误码） |
| `tools/gate/` | 门禁实现与测试 |
| `sdlc-install/` | 安装器与项目 kit |
| `sdlc-*/` | 16 个技能 |
| `evals/` | Golden 与 v2.1 评测 |
| `examples/0to1-demo/`、`adapters/`、`docs/` | 演示、工具适配、文档 |
