# 快速开始（Quickstart）

## 1. 环境

Node.js >= 20、PowerShell 7+（`pwsh`）、Git。无需任何特定 Agent 工具或宿主 hook。

## 2. 安装技能包与项目 kit

```powershell
# 仓库根目录：安装 16 个技能到本机 Agent 技能目录（备份旧版本后覆盖）
pwsh -NoProfile -File install.ps1 -Force

# 新项目初始化（临时目录验证时用 -ProjectRoot）
pwsh -NoProfile -File sdlc-install/scripts/install-kit.ps1 -Action init -ProjectRoot D:\work\demo-app

# 已有 v2.0 项目升级：先备份，再升级
pwsh -NoProfile -File sdlc-install/scripts/install-kit.ps1 -Action upgrade -ProjectRoot D:\work\demo-app
```

## 3. 团队首次配置（建议在项目根）

1. 参考 `docs/00-governance/governance-seeds/actors.yaml.template` 创建 `.sdlc/actors.yaml`：每人 `id/name/roles/public_key`（SSH/GPG 公钥）。
2. `.sdlc/config.yaml`：`install-kit init` 已默认生成 `strict: true`（fail-closed 角色/签批）；如需 legacy 兼容必须由 R10 显式写 `strict: false` + 非空 `strict_reason`。
3. 参考 `runners.yaml.template` 写 `.sdlc/runners.yaml`：默认 `prompt_only`；只有已验证可创建独立只读会话的 runner 才声明 `subagent_dispatch`。
4. 治理种子基线：`.sdlc/config.yaml` 初始默认值及与模板完全一致的治理种子可由门禁识别豁免；一旦填写真实身份/公钥或修改 `strict`/审计锚点策略，必须由人类提交进版本库，否则 `exec preflight` 会将未提交的治理文件判为受保护越界。建议将 `.sdlc/` 运行时目录加入 `.gitignore`（工具产物由 gate 写入，非账本类产物若被跟踪需提交后才能通过 preflight）。
5. 审计锚点（G0 与 preflight 强制显式选择）：`install-kit init` 默认写入 `audit_anchor: external`，此时需设置 `SDLC_AUDIT_ANCHOR_FILE` 指向仓库外不可写路径（CI 产物/远端，`audit push` 成功时会写入该锚点）；若暂未接入外部存储，必须在 `.sdlc/config.yaml` 显式改为 `audit_anchor: not_configured` 并填写非空 `audit_anchor_reason` 书面豁免，否则 G0/preflight 按 `AUDIT-ANCHOR-POLICY` fail-closed 拒绝。本地 `.sdlc/audit/anchor.json` 不作为信任依据。

## 4. 按角色启动任务

```powershell
# 以 R1 需求负责人启动需求编写（context 会签发 Run Lease 并校验角色/skill/output 类型）
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-requirements --role R1 --actor licon --feature FEAT-AUTH-01 --output docs/requirements/feat-auth-01.md

# 只有对应角色允许的 skill/单据类型才能启动；越权返回 ROLE-UNAUTHORIZED-SKILL / ROLE-UNAUTHORIZED-DOC
```

每个角色只安装自己的技能包，避免误触发其他角色 skill：

```powershell
pwsh -NoProfile -File scripts/install-role-bundle.ps1 -Role R1 -TargetDir D:\tmp\sdlc-role-R1
pwsh -NoProfile -File scripts/install-role-bundle.ps1 -Role R6 -TargetDir D:\tmp\sdlc-role-R6
```

## 5. 关键命令链（0→1 最小闭环）

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs check --all
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G3 --task TASK-AUTH-02-01
node docs/00-governance/scripts/sdlc-gate.cjs docpack build --task TASK-AUTH-02-01
node docs/00-governance/scripts/sdlc-gate.cjs exec preflight --task TASK-AUTH-02-01 --role R6 --actor zhaomin --run <RUN-ID>
node docs/00-governance/scripts/sdlc-gate.cjs review-self --file docs/tasks/TASK-AUTH-02-01.md --role R6 --actor zhaomin
node docs/00-governance/scripts/sdlc-gate.cjs review-prepare --file docs/tasks/TASK-AUTH-02-01.md --skill sdlc-implement --role R6 --actor zhaomin --run <RUN-ID>
# 自动派发，或按生成的 prompt 交人类创建独立会话评审（prompt_only 时 review-prepare exit 3 表示必须停下等待派发）；回传 critic-result.json：
node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file docs/tasks/TASK-AUTH-02-01.md --report critic-result.json --role R7 --actor <评审派发自然人>
node docs/00-governance/scripts/sdlc-gate.cjs review-card --file docs/tasks/TASK-AUTH-02-01.md
node docs/00-governance/scripts/sdlc-gate.cjs approve --file docs/tasks/TASK-AUTH-02-01.md --signer <人类签字人> --signature <sig>
```

## 6. 验证安装与自检

```powershell
pwsh -NoProfile -File scripts/verify-kit.ps1
cd tools/gate; npm test; npm run test:golden
node ../../examples/0to1-demo/run-demo.mjs
```

遇到失败：先看 `rule_id` 与 `fix` 字段；同一 TASK/rule 连续失败 3 次会触发 `EXEC-RETRY-LIMIT`，须 `sdlc-gate retry resolve --task ... --rule ... --decision <CR/TASK>` 决策后重试。