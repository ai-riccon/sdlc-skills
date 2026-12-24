# 0→1 工具无关演示

`run-demo.mjs` 只依赖 Node.js >= 20 与仓库内 `sdlc-install` / `sdlc-gate`，不调用任何 Agent 工具或外部模型。它在系统临时目录初始化沙箱并自动清理，不会改动仓库文件。

```powershell
node examples/0to1-demo/run-demo.mjs
```

演示覆盖：角色启动边界（`ROLE-UNAUTHORIZED-SKILL`）、评审派发能力探测（默认 `prompt_only`）、语义 `converge` 缺口与 append-only 修复任务、返工指标折叠（`H/W/FPY/LPH`，无基线不宣称 100×）、`migrate --to v3 --dry-run` 迁移就绪计划。

不同 Agent 工具接入方式见 [adapters/README.md](../../adapters/README.md)，角色最小权限技能包见 [scripts/install-role-bundle.ps1](../../scripts/install-role-bundle.ps1)。