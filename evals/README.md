# evals — v4.0 验证口径

> 读完能做什么：了解 v4.0 的评测与验证收敛到了哪里，不再寻找已删除的旧流程评测资产。

v4.0 以**结果正确性**为唯一门禁口径，删除角色/签批/试点/推广/返工/可读性或变异评分等流程型评测资产；原 `evals/` 下的 golden 数据集、fixtures、pilot-evidence 与历史报告均已删除，不保留过期评测报告。

| 验证目标 | 运行入口 |
|---|---|
| 行为测试（CLI、lint 规则正反例、docpack、trace、review、G0–G8 端到端、源码健康） | `cd tools/gate && node --test --test-concurrency=1 test/*.test.mjs` |
| 静态零漂移与全量验证（typecheck + 测试 + 示例） | `node scripts/verify-all.mjs --full` |
| 单人 + 多 Agent 0→1 门禁闭环示例 | `node examples/0to1-demo/run-demo.mjs` |
| 安装器 / kit 黑盒回归 | `pwsh -NoProfile -File scripts/test-pack.ps1` |

说明：验证不依赖外部网络或付费模型；自动 Critic 的输出契约校验由 `review pack` / `review submit` 及 `tools/gate/test/` 中的正负例覆盖。
