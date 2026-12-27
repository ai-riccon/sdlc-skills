# 0→1 端到端示例（v4.0）

> 读完能做什么：在系统临时目录跑通一次完整的单人 + 多 Agent 0→1 交付门禁闭环，看到无角色、无签批也能通过 G0–G8，且错误结果会被准确拦截。
> 下一步：运行 `node examples/0to1-demo/run-demo.mjs`；真实接入见 [adapters/README.md](../../adapters/README.md) 与 [quickstart.md](../../docs/user-guide/quickstart.md)。

## 运行

只依赖 Node.js ≥ 20、PowerShell 7+（`pwsh`）与仓库内 `install-kit.ps1` / `sdlc-gate.cjs`，不调用任何 Agent 工具或外部模型；在临时沙箱执行并自动清理，不改仓库文件，不触碰 `riccon-rbac` 等真实项目。

```powershell
node examples/0to1-demo/run-demo.mjs
```

成功时退出码 `0`，逐项打印 `[PASS]` 并以 `[DEMO PASS] N 项断言全部通过（单人 + 多 Agent 同模式；无角色、无签批、无签名）` 结束；任一断言失败退出码 `1` 并打印 `[DEMO FAIL]`。

## 它证明什么

1. 真实执行 `sdlc-install/scripts/install-kit.ps1 -Action init` 初始化项目 kit，生成 `.sdlc/constitution.yaml` 与 kit 基座。
2. 按 v4 模板契约生成 22 类干净文档（原 21 类不删减：PRD/MOD/FEAT/TD/ADR/API/DB/UIUX/TP/TC/TASK/DELIVERY/TR/BUG/ITER/RELEASE/RUNBOOK/INCIDENT/SECURITY/CR/REVIEW + 新增 TASKLIST `docs/tasks/task-list.md` 活清单）及 API 绑定的 OpenAPI 3.1 契约。
3. 跑通 `docpack build/verify`、`lint`、`trace --junit`、`review pack` → `review submit` 与 `stage-check --phase G0..G8`。
4. 验证 22 类文档 frontmatter 不含 `status`/`review`/`approval`/`signature` 等流程字段，项目不存在 `actors/owners/roles` 等角色配置。
5. 用负向样例证明结果正确性门禁有效：AC 预期写成模糊词命中 `LINT-AC-TESTABLE`；缺少 G8 交付物命中 `STAGE-CHECK-GATE`。

同一项目产物与门禁流程对「一名人类完成」和「人类 + 多个 Agent 分工」完全一致：人类只触发 skill、提供业务信息与决策；脚本、门禁、测试与自动独立 Critic 由技能 / Agent 执行。
