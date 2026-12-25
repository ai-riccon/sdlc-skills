# 角色最小权限技能包与 0→1 演示（v2.1）

> 目标：不同角色只安装/只执行对应 skill 的任务启动入口；不绑定任何 Agent 工具（Claude Code、Codex、Cursor、OpenCode、豆包工作台等均可按同一契约接入）。

## 1. 为什么需要角色技能包

`contracts/roles/permissions.json` 是角色边界的唯一事实源。每个 skill 声明了 `allowed_start_roles`，每个角色声明了 `allowed_skills`、`allowed_doc_types`、`allowed_actions`、`signer_for` 与 `review_scope`。

如果所有角色安装同一份完整技能包，模型可能误启动不属于本角色的 skill。角色技能包把“逻辑权限”延伸到“物理安装面”：

- R1 的目录只含 `sdlc-to-requirements`、`sdlc-grilling`、`sdlc-change-request`。
- R6 的目录只含 `sdlc-to-tasks`、`sdlc-implement`、`sdlc-test-driven-development`、`sdlc-grilling`、`sdlc-change-request`。
- 任何角色都不包含 `sdlc-install`、`sdlc-governance`（仅 R10 可启动）。
- 即使工具层绕过安装目录，`sdlc-gate context --skill ... --role ... --actor ...` 仍会以 `ROLE-UNAUTHORIZED-SKILL` fail-closed。

## 2. 生成与安装角色技能包

在仓库根目录执行（PowerShell 7+）：

```powershell
# 查看某角色允许启动的 skill 与说明（不写盘）
pwsh -NoProfile -File scripts/install-role-bundle.ps1 -Role R1 -List

# 预览将复制哪些文件
pwsh -NoProfile -File scripts/install-role-bundle.ps1 -Role R6 -TargetDir D:\tmp\sdlc-role-R6 -DryRun

# 实际安装（幂等：重复运行只更新内容有变化的文件）
pwsh -NoProfile -File scripts/install-role-bundle.ps1 -Role R6 -TargetDir D:\tmp\sdlc-role-R6
```

安装结果：

```text
<target>/
  skills/<allowed-skill>/...      只含本角色 allowed_skills 对应的技能目录
  role-bundle.json                包版本、角色、技能列表、权限摘要、文件 sha256 清单
```

注意事项：

- 每个角色使用**独立目录**，不要把多个角色装到同一个 Agent 工作目录；共享可写目录会破坏角色隔离。
- `role-bundle.json` 只记录权限摘要，不作为授权源；门禁始终读取项目内受保护的 `contracts/roles/permissions.json` 或 kit 内置契约。
- 升级技能包后重新运行同一命令即可（幂等）；不要手工编辑 `.gitignore` 或删除 `role-bundle.json` 以绕过校验。

## 3. 不同角色只执行对应 skill 启动任务（权限边界示例）

| 角色 | 允许启动的 skill | 禁止的典型动作 | 门禁拦截 |
|---|---|---|---|
| R1 需求负责人 | `sdlc-to-requirements` 等 | 启动 `sdlc-implement` 写代码 | `ROLE-UNAUTHORIZED-SKILL` |
| R6 开发实现负责人 | `sdlc-to-tasks`、`sdlc-implement`、`sdlc-test-driven-development` | 启动 `sdlc-to-release` 发布 | `ROLE-UNAUTHORIZED-SKILL` |
| R7 测试负责人 | `sdlc-to-testing`、`sdlc-test-execution` | 签发 R1 负责的 PRD | `ROLE-SIGNER-NOT-ALLOWED` |
| R10 治理负责人 | `sdlc-governance`、`sdlc-install` | 代替 R1 起草需求并签自己的稿 | 角色边界 + 作者/签者分离规则 |
| 任意 Agent | 任何 skill | `approve` / `review-card-sign` / 签批 / 改 effective 或 reviewed 状态 / 登记例外 | 所有模式 `APPROVAL-AGENT-FORBIDDEN`（例外 create/payload 为 `EXCEPTION-AGENT-FORBIDDEN`，strict/legacy 均拒） |

完整映射与评审节点见 [roles-and-review-v2.1.md](roles-and-review-v2.1.md)。

## 4. 工具无关 0→1 演示

`examples/0to1-demo/run-demo.mjs` 不调用任何特定 Agent 工具，只使用仓库内 `sdlc-gate` CLI 与最小夹具，演示（与脚本实际行为逐项对应）：

1. 角色越权启动被拒绝，合法角色启动成功；
2. 评审派发能力探测（默认 runner 为 `prompt_only`，不会自动派发）；
3. 语义 `converge` 在任务缺测试/含 TODO 时输出缺口与 append-only 修复任务；
4. 返工指标读取事件流并输出 FPY/LPH（无基线时不宣称 100×）；
5. `migrate --to v3 --dry-run` 仅输出迁移就绪计划，禁止写盘。

运行：

```powershell
node examples/0to1-demo/run-demo.mjs
```

需要完整 0→1 全链路（G0–G8、阶段门、独立评审、人类签发夹具、handoff、前置门禁）时运行：

```powershell
node examples/0to1-demo/run-full-flow.mjs
```

> 说明：完整演练中的人类签批使用临时沙箱夹具密钥以演示门禁闭环，**生产必须由 `actors.yaml` 登记的真实人类私钥完成**；演练脚本只在系统临时目录创建沙箱，结束后删除，不修改仓库文件。