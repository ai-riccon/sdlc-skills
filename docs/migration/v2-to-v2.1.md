# 从 v2.0 升级到 v2.1（v2-to-v2.1）

## 1. 升级前

1. 备份：`git tag pre-sdlc-2.1.0`；复制项目 `.sdlc/`、`docs/` 与现有技能包目录。
2. 确认 Node >= 20、PowerShell 7+。
3. 记录当前门禁结果：`sdlc-gate.cjs check --all`，便于升级后对比新增 finding。

## 2. 升级步骤

```powershell
pwsh -NoProfile -File install.ps1 -Force
pwsh -NoProfile -File sdlc-install/scripts/install-kit.ps1 -Action upgrade -ProjectRoot <项目>
cd <项目>
node docs/00-governance/scripts/sdlc-gate.cjs migrate            # dry-run 查看文档迁移计划
node docs/00-governance/scripts/sdlc-gate.cjs migrate --write    # 人工确认后落盘
node docs/00-governance/scripts/sdlc-gate.cjs check --all
```

## 3. 角色与严格模式

- 参考 `docs/00-governance/governance-seeds/` 的 `actors.yaml.template`、`config.yaml.template`、`runners.yaml.template`。
- `.sdlc/owners.yaml` 可继续在非 strict 项目工作；启用 `.sdlc/actors.yaml` 或 `strict: true` 后：
  - 启动任务必须带 `--role` 与 `--actor`，并签发 Run Lease；
  - 签批必须人类签名（SSH/GPG/PEM 公钥），Agent 环境调用 `approve` 被 `APPROVAL-AGENT-FORBIDDEN` 拒绝；
  - 角色权限来自 `contracts/roles/permissions.json`；旧 `contracts/roles/roles.json` 已删除。
- 默认 runner 为 `prompt_only`：`review-prepare` 会输出 `review-prompt.md` 等待人类在独立会话派发评审；验证支持子 Agent 的 runner 才在 `.sdlc/runners.yaml` 声明自动派发。

## 4. 升级后可能新增的失败（预期纠偏）

| 失败 | 原因 | 处理 |
|---|---|---|
| `INSTALL-VERSION-LOCK` | 项目 kit 仍为 2.0.0 | 先 `install-kit -Action upgrade` |
| `ROLE-UNAUTHORIZED-SKILL` / `ROLE-SIGNER-NOT-ALLOWED` | 角色不在允许列表或签错文档类型 | 由 R10 调整 actor 角色或改用正确角色 |
| `EXEC-LEASE-REQUIRED` | strict 下实现 preflight 缺 R6 Run Lease | 用 `context build --skill sdlc-implement --role R6 --actor ...` 生成租约 |
| `TASK-SLICE-SET-MATCH` | 旧 TASK 切片与上游不一致 | `docpack refresh --task <TASK>` 并复核 |
| 可读性/模板/证据新 finding | 新增强制字段与 RD 规则 | 重跑 `review-pack → 独立评审 → approve`；禁止绕过 |
| `CONVERGE-GAPS-OPEN` | TASK checkbox 缺代码/测试证据 | 修复后 `converge --file <TASK>` 复跑至 `CONVERGE-CLEAN` |
| `EXEC-RETRY-LIMIT` | 同 TASK/rule 连续失败 ≥3 | `retry resolve --task ... --rule ... --decision <CR/TASK>` |

## 5. 回滚

```powershell
git checkout pre-sdlc-2.1.0 -- .
pwsh -NoProfile -File install.ps1 -Force      # 恢复 v2.0 技能包
pwsh -NoProfile -File sdlc-install/scripts/install-kit.ps1 -Action upgrade -ProjectRoot <项目> -KitVersion <2.0.0>
```

回滚后运行 `check --all` 确认与升级前基线一致；`.sdlc/audit` 留存证据不要删除。