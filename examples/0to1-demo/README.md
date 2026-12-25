# 0→1 工具无关演示

> **谁该读**：想先看效果再决定是否采用的人，以及需要验证门禁闭环的 R10 与 CI 负责人。
> **读完能做什么**：跑通 5 项能力演示与完整 G0–G8 沙箱演练，知道演示与真实签批的区别。
> **下一步**：先跑 `run-demo.mjs`，再跑 `run-full-flow.mjs`；接入真实工具见 [adapters/README.md](../../adapters/README.md)。

两个脚本只依赖 Node.js >= 20 与仓库内 `sdlc-install` / `sdlc-gate`，不调用任何 Agent 工具或外部模型。

它们在系统临时目录初始化沙箱并自动清理，不会改动仓库文件。

```powershell
# 5 项能力演示：角色越权拒绝、评审派发能力探测、converge 缺口、返工指标、v3 迁移预演
node examples/0to1-demo/run-demo.mjs

# 完整 G0–G8 0→1 全链沙箱演练（阶段门/handoff/独立评审/人类签发夹具/前置门禁，报告写入 evals/reports/full-flow-audit.json）
node examples/0to1-demo/run-full-flow.mjs
```

## 演示覆盖

与脚本实际输出逐项对应：

- `run-demo.mjs` 覆盖角色启动边界（`ROLE-UNAUTHORIZED-SKILL`）与评审派发能力探测（默认 `prompt_only`）。
- 它还覆盖语义 `converge` 缺口与 append-only 修复任务。
- 返工指标折叠为 `H/W/FPY/LPH`，无基线不宣称 100×。
- 最后一节是 `migrate --to v3 --dry-run` 迁移就绪计划。
- `run-full-flow.mjs` 调用仓库 `scripts/run-full-flow-sim.mjs`，在干净沙箱跑完整 G0–G8 全流程。
- 其中临时人类签批使用测试夹具密钥，仅用于验证门禁闭环；**生产必须由真实人类私钥完成**。

## 相关入口

- 不同 Agent 工具接入方式：[adapters/README.md](../../adapters/README.md)
- 角色最小权限技能包：[scripts/install-role-bundle.ps1](../../scripts/install-role-bundle.ps1)
- 推广边界：[adoption-boundaries.md](../../docs/user-guide/adoption-boundaries.md)
