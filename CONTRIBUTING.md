# Contributing

## 维护项目 kit 快照

- `sdlc-install/assets/kit/` 是项目 kit 快照：`AGENTS.md`、`README.md`（种子）、`docs/`（规范 17 份 + AGENTS.md 索引、模板 21 份、脚本 7 个、治理文件、示例与目录骨架）。
- 独立仓库模式下 kit 快照即唯一事实源；修改模板、规范、脚本或 kit 治理文件后，须运行：

```powershell
pwsh scripts/verify-kit.ps1
pwsh scripts/test-pack.ps1
```

- 校验项：manifest 与 kit-policy 版本一致；技能清单与目录/frontmatter 对应（16 个，含预装 `grilling` 与 `test-driven-development`）；kit 规范 17 + AGENTS.md 索引（standards/*.md 共 18）/ 模板 21 / 脚本 7；kit 核心种子文件齐全。
- 若在嵌套开发仓库中同步维护：kit 快照须与上级仓库 `docs/` 及 `AGENTS.md` 哈希一致（`README.md` 为 kit 种子豁免），`verify-kit.ps1` 会自动启用镜像比对与反向覆盖检查。
- 预装 `grilling` 与 `test-driven-development` 按来源原样拷贝；`test-driven-development` 含 `SKILL.md` 与 `writing-good-tests.md`，升级时整体同步，不在包内修改。

## 发布检查清单

1. 更新 `manifest.yaml` 与 `sdlc-install/assets/kit-policy.json` 中的版本号并保持一致。
2. 在 `CHANGELOG.md` 记录变更。
3. 运行 `pwsh scripts/verify-kit.ps1` 与 `pwsh scripts/test-pack.ps1`，确保全部通过。
4. 提交并推送 `main` 分支。