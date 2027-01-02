# Agent 工具接入说明（v4.0）

> 读完能做什么：把 `sdlc-skills` 接到任意能加载技能并执行命令行的 Agent 工具，并理解自动独立 Critic 的接入方式与边界。

## 1. 最小接入条件

`install.ps1` 把 17 个 `sdlc-*` 技能安装到技能目录；`install-kit.ps1` 把项目 kit 安装到业务项目。只要宿主工具满足以下条件即可使用，无需修改技能正文或配置角色/签批（`sdlc-triage` 自动派发额外依赖宿主具备创建独立子会话、完成通知与续派能力；不具备时降级为手动 Prompt 模式）：

1. 能发现并加载 `sdlc-*/SKILL.md`（按宿主约定放置技能目录）。
2. 能读写项目工作区，并执行 `node`（Node.js ≥ 20）与 `pwsh`（PowerShell 7+）命令。
3. 能在需要时派生只读、全新上下文的子会话/子 Agent；若不能，可由人类在新会话中充当独立 Critic 会话（见 §3）。

```powershell
# 1) 安装技能到宿主可发现的技能目录（默认 ~/.agents/skills）
pwsh -NoProfile -File install.ps1 -Target <技能目录> -Force
pwsh -NoProfile -File install.ps1 -Target <技能目录> -Check

# 2) 在业务项目根初始化 kit（模板/规范/契约副本/门禁/AGENTS.md/.sdlc/constitution.yaml）
pwsh -NoProfile -File sdlc-install/scripts/install-kit.ps1 -Action init -ProjectRoot <项目目录>

# 3) 让 Agent 会话先读项目根 AGENTS.md，再按触发词加载对应 sdlc-* SKILL.md
node docs/00-governance/scripts/sdlc-gate.cjs version --json
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G0
```

- 不需要人员名单、角色表、公钥/签名、审批卡片、执行器配置或审计链配置；`.sdlc/constitution.yaml` 是项目级唯一基线。
- 项目内 `AGENTS.md` 含 kit 托管块（随升级合并）与 `PROJECT:CUSTOM` 项目自定义块；可让 Agent 在会话开始时先读它和 `docs/standards/AGENTS.md`。
- 技能自身负责调用 `node docs/00-governance/scripts/sdlc-gate.cjs lint|docpack|trace|stage-check|review` 并依据真实退出码修复。

## 2. 常见宿主提示

具体发现路径以宿主当前版本文档为准；核心能力只通过「技能目录 + 文件 + CLI」与宿主耦合。执行期 guard hooks 以 **OpenCode 为首选接入**：kit seed 自带 `.opencode/plugins/sdlc-guard.js`、`.opencode/opencode.json` 权限 seed 与 `.sdlc/guard-policy.json`，阻断受保护路径/敏感文件/越界写/bugfix 既有测试篡改/危险命令（详见 [`adapters/opencode/README.md`](opencode/README.md)）；Claude Code hooks 作为后续可选适配，不在本轮优先范围。

| 宿主 | 技能放置 | 项目入口 | 说明 |
|---|---|---|---|
| Claude Code | `pwsh -File install.ps1 -Target <skills 目录> -Force`（个人或项目技能目录） | `AGENTS.md` / `CLAUDE.md` | 子会话可执行独立只读 Critic 审查；hooks 适配后续可选 |
| Codex | 按宿主约定指定 `-Target <技能目录>` | 项目根 `AGENTS.md` | 会话先读 `AGENTS.md` 再加载触发技能 |
| Cursor | 用 `-Target` 安装到宿主可读技能目录 | 项目规则与 `AGENTS.md` | 门禁由本地 `sdlc-gate.cjs` 执行 |
| OpenCode（hooks/guard 首选接入） | `install.ps1 -Target <宿主技能目录>` 或符号链接 | 项目根 `AGENTS.md` + `.opencode/opencode.json` | kit 自带 `sdlc-guard` 插件与权限 seed；V2 hook 主路径 + V1 `server()` 兜底；接入说明见 [`adapters/opencode/README.md`](opencode/README.md) |
| 其他 Agent | 任何可加载 `SKILL.md` 并执行命令行的宿主 | 项目根 `AGENTS.md` | 无专用适配器也可运行全部门禁 |

## 3. 自动独立 Critic 接入

每个技能在产出或修改交付物后自动执行：

1. 先运行适用机器门禁至零 error；技能调用 `review pack --file <文档> --json` 生成只读审查材料（目标内容、`target_hash`、6 个审查维度、`critic-report/v1` 输出模板与 `review_budget`）。
2. 宿主用**新会话/只读子 Agent** 读取该材料，只审查结果正确性（规格与验收、一致性可追溯、API/DB/UIUX 契约、实现与任务一致、测试证据真实、安全可读性），首轮一次列全全部 `blocker`/`major` findings，输出 `critic-report.json`（`schema_version: critic-report/v1`，findings 含 `severity`/`summary`/`evidence`/`suggestion`）。
3. 技能执行 `review submit --file <文档> --report <critic-report.json> --json` 校验哈希、Schema 与阻断级（`blocker`/`major`）问题，并将 `critic-result/v1` 记录到 `.sdlc/reviews/`（含当前周期 `attempts` 历史）。存在阻断问题时必须全部修复并重跑门禁，再用 `review pack --file <文档> --recheck --json` 取上一轮阻断 findings 与当前哈希，由全新只读 Critic 逐条核对原 findings 关闭及修复改动区回归后 `review submit`。
4. 若宿主不能派生子会话：由技能把 `review pack`（或 `--recheck`）输出交给人类，在新会话/另一工具中运行 Critic 并把 JSON 报告交回，再执行同样的 `review submit`。无需签名、签卡、角色注册或人工派发状态。
5. v4.1 证据可信度：`review submit` 需带 `--author-session <id>`（或环境变量 `SDLC_AUTHOR_SESSION`），并按项目 `.sdlc/review-policy.json` 校验报告中的 `critic_session`（会话隔离）、`standards_checked[]`（规范条款可在仓库内命中）、DELIVERY 的 `verification_runs[]`（抽样复跑 `exit_code=0`）与记录哈希链；校验失败 exit 1 且不写记录。字段模板由 `review pack` 输出，细节见 [review-reference.md](../docs/user-guide/review-reference.md)。

- 默认预算：每个交付物每个审查周期 1 轮全量 + 至多 1 次阻断复检；复检确认原阻断全关但发现修复引入的新阻断可级联复检 1 次（单周期 Critic 调用≤3 次）；无效提交（schema/哈希/缺失）不计数；通过后的新版本、CR 或新迭代重置周期；预算用尽仍阻断须停止并如实上报，不得写通过，由人决定追加或重做。
- Critic 不修改被审文档；报告与当前文档哈希不一致会被 `review submit` 拒绝，记录过期会被 `stage-check` G5 拒绝；复检需已有上一轮阻断记录，否则 `review pack --recheck` 返回 exit 2。
- 门禁材料是唯一事实源：不得手改模板、契约副本、`sdlc-gate.cjs` 或 TASK §3 生成区；未实际执行的检查不得写成通过。

## 4. 边界说明

- 本地 CLI 只保证**结果正确性**与文件级证据（如 JUnit XML 良构、真实 testcase 且全部通过、AC↔TC 覆盖）；不验证宿主自身的进程隔离能力。
- Critic 隔离依赖宿主的新会话/只读子 Agent 能力或人类在独立会话中执行；`review pack` 给出的目标内容与哈希用于确认审查对象一致。
- 技能安装目录不是安全边界：不存放凭据；禁止把明文密钥、令牌或敏感数据写入受管文档与仓库。安全扫描规则（`SEC-CRED-SCAN`、`SEC-MCP-ISOLATION`）会拦截明文凭据与 MCP 全放行配置。
- 人类只触发 skill、提供业务信息与决策；所有脚本、门禁、测试与修复循环由技能 / Agent 执行。
