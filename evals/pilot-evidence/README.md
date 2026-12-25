# evals/pilot-evidence（推广证据目录）

本目录用于归档推广/试点前置的 7 项真实证据，文件清单、字段门槛与示例见
[docs/user-guide/pilot-evidence-archive.md](../../docs/user-guide/pilot-evidence-archive.md)。

当前状态：**尚未采集（0/7）**。运行：

```powershell
node scripts/check-promotion-evidence.mjs            # 报告状态
node scripts/check-promotion-evidence.mjs --require  # 推广前置门：未齐备时 exit 1
```

约束：

- 禁止把 `evals/reports/`、`evals/fixtures/` 中的模拟/合成报告改标为真实证据；
- 每份证据的 `pack_version` 必须等于当前 `contracts/meta.json` 的 `packVersion`；
- 校验器只检查文件存在性、结构、门槛与版本，不证明内容真实；推广前由 R10/独立评审人抽查原始记录与 CI 产物。
