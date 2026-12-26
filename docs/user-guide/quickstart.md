# 快速开始（v4.0）

> 读完能做什么：装好技能包与项目 kit，触发 `sdlc-*` 技能从 0 走到交付，并理解门禁与自动独立 Critic 的用法。

## 1. 环境与安装

前提：Node.js ≥ 20、PowerShell 7+（`pwsh`）、Git。安装前不需要任何角色、团队或密钥配置。

```powershell
# 1) 安装 16 个技能到 ~/.agents/skills（-Target 可改目录；-Check 只读校验；-Force 备份覆盖）
pwsh -NoProfile -File install.ps1 -Force
pwsh -NoProfile -File install.ps1 -Check

# 2) 初始化项目 kit（创建模板/规范/契约副本/门禁、kit-manifest.json 与 .sdlc/constitution.yaml）
pwsh -NoProfile -File sdlc-install/scripts/install-kit.ps1 -Action init -ProjectRoot <项目目录>

# 3) 可在项目目录核对版本与 G0 基座
Push-Location <项目目录>
node docs/00-governance/scripts/sdlc-gate.cjs version --json
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G0
Pop-Location
```

- `install-kit.ps1` 支持 `-Action init|check|upgrade`、`-BackupConflicts` 与 `-Json`。
- 详细语义与退出码见 [cli-reference.md](cli-reference.md) §8。
- 不需要创建人员名单、角色、公钥、审计锚点或引擎配置文件；`.sdlc/constitution.yaml` 是唯一项目级基线。
- 不同 Agent 工具的接入见 `adapters/README.md`；接入层只影响技能发现，不改变工作流。

## 2. 人类怎么用：只触发 skill

人类负责触发技能、提供业务信息与决策；脚本、门禁、测试与修复循环由技能 / Agent 自动执行。无需手工运行修改命令或配置授权。

| 阶段 | 触发技能 | 典型输入 | 主要产出 |
|---|---|---|---|
| G0 初始化 | `sdlc-install` | 项目根、升级诉求 | kit、`.sdlc/constitution.yaml` |
| 需求澄清（可选） | `sdlc-grilling` | 模糊想法、边界问题 | 澄清结论与问题清单 |
| G1 需求 | `sdlc-to-requirements` | 业务目标与场景 | PRD、MOD、FEAT |
| G2 设计 | `sdlc-to-tech-design` / `sdlc-to-api` / `sdlc-to-database` / `sdlc-to-uiux` | 上游需求 | TD、ADR、API+OpenAPI、DB、UIUX |
| G3 任务与测试设计 | `sdlc-to-tasks` / `sdlc-to-testing` | 上游设计 | TASK、TP、TC |
| G4–G5 实现 | `sdlc-implement`（内联 TDD，或 `sdlc-test-driven-development`） | TASK、AC、契约 | 代码、测试、DELIVERY、JUnit |
| G6 测试执行 | `sdlc-test-execution` | 可测构建、TP/TC | TR、BUG、回归记录 |
| G7 发布与运维 | `sdlc-to-release` / `sdlc-to-operations` | TR、部署架构 | RELEASE、ITER、RUNBOOK、INCIDENT、SECURITY |
| G8 复盘与改进 | `sdlc-governance` | 上线结果与证据 | 追溯核对、复盘与改进项 |
| 全程变更 | `sdlc-change-request` | 上游矛盾或变更诉求 | CR 与修订跟踪 |

说明：没有 TASK 任务包不得开始编码；纯后端/批处理不建 UIUX，不改表不建 DB，无接口变更不建 API，无架构取舍不写 ADR。

## 3. 产出 21 类文档

- 模板位于 `docs/00-governance/templates/`（21 份，由 Codegen 生成，禁止手改）；索引见 `templates/README.md`。
- 落位目录与文件名规则见项目内 `docs/README.md` 的「21 类交付物入口」。
- TASK 任务包声明上游引用后，由 `sdlc-to-tasks` 自动执行 `docpack build` 生成 §3 切片；禁止手改生成区。
- 评估缺口或依赖变更时，用 `sdlc-change-request` 自上而下修订，不反向修改上游迁就下游。

## 4. 结果正确性门禁与自动独立 Critic

结论：每个技能在产出或修改后自动运行对应门禁并记录真实退出码；退出码 `0` 通过、`1` 规则或审查阻断、`2` 环境/参数错误。

| 阶段 | 自动执行的命令（示例） | 通过标准 |
|---|---|---|
| G0 | `stage-check --phase G0` | kit 基座与 `.sdlc/constitution.yaml` 完整 |
| G1 | `lint --path <PRD/MOD/FEAT>`、`stage-check --phase G1` | 0 error，需求无技术细节，AC 可测 |
| G2 | `lint --path <TD/ADR/API/DB/UIUX>`、`stage-check --phase G2` | 模板/契约一致，API 与 OpenAPI 匹配 |
| G3 | `docpack build/verify --task <TASK>`、`lint`、`trace`、`stage-check --phase G3` | 切片新鲜、引用与编号一致 |
| G4 | `docpack verify --task <TASK>` | TASK 就绪可开工 |
| G5 | `lint --path <DELIVERY> --junit .sdlc/evidence/*.xml`、`trace --junit`、`stage-check --phase G5 --task <TASK>` | 代码/测试/DELIVERY/JUnit/Critic 齐全 |
| G6 | `trace --junit <xml>`、`stage-check --phase G6` | TR、BUG（如有缺陷）、全量 JUnit、回归记录齐全 |
| G7 | `lint`、`trace`、`stage-check --phase G7` | RELEASE/ITER/RUNBOOK 齐全 |
| G8 | `trace`、`stage-check --phase G8` | REVIEW 复盘/审查记录、上线验证与改进项齐全 |

自动独立 Critic 流程（技能内自动完成，人类无需派发或签名）：

1. 技能调用 `review pack --file <文档>` 生成只读审查材料（当前快照与检查项）。
2. 技能派生只读、全新上下文的 Critic 子会话，只审查结果正确性（内容、一致性、可测性、可追溯、安全、测试证据、代码缺陷）。
3. Critic 输出 `critic-report.json`（含 target/target_hash/verdict/findings）；技能调用 `review submit` 校验并记录。
4. 阻断级 findings 全部修复后重新运行门禁与 Critic；未实际执行的检查不得写为通过。

完整命令参数、退出码与常见 `rule_id` 见 [cli-reference.md](cli-reference.md)。

## 5. 常见问题与下一步

- 安装 kit 报 replace 冲突（exit 2）：确认后加 `-BackupConflicts` 重新执行，旧文件备份到 `.sdlc-backup/`。
- 升级 kit：先 `pwsh -NoProfile -File install.ps1 -Force` 更新技能包，再 `install-kit.ps1 -Action upgrade -ProjectRoot <项目>`。
- 需要理解内部结构或扩展规则/模板/技能：见 [architecture.md](../architecture.md) 与 [maintainers.md](../maintainers.md)。
