# 快速开始（Quickstart）

## 1. 环境

Node.js >= 20、PowerShell 7+（`pwsh`）、Git。无需任何特定 Agent 工具或宿主 hook；不同 Agent 工具的接入面见 [adapters/README.md](../../adapters/README.md)。

## 2. 安装技能包与项目 kit

```powershell
# 仓库根目录：安装 16 个技能到本机 Agent 技能目录（备份旧版本后覆盖）
pwsh -NoProfile -File install.ps1 -Force

# 新项目初始化（临时目录验证时用 -ProjectRoot）
pwsh -NoProfile -File sdlc-install/scripts/install-kit.ps1 -Action init -ProjectRoot D:\work\demo-app

# 已有 v2.0 项目升级：先备份，再升级
pwsh -NoProfile -File sdlc-install/scripts/install-kit.ps1 -Action upgrade -ProjectRoot D:\work\demo-app
```

## 3. 团队首次配置（建议在项目根，严格模式基座）

严格模式下 G0 与 `exec preflight` 需要以下治理文件齐备、可解析且由人类提交基线（缺一会 fail-closed）：

1. 参考 `docs/00-governance/governance-seeds/actors.yaml.template` 创建 `.sdlc/actors.yaml`：每人 `id/name/roles/public_key`（SSH/GPG 公钥，`kind: human`；Agent 单独登记 `kind: agent` 且 `signer_for` 为空）。
2. `.sdlc/config.yaml`：`install-kit init` 默认生成 `strict: true` 与 `audit_anchor: external`。审计锚点必须显式二选一：设置 `SDLC_AUDIT_ANCHOR_FILE` 指向仓库外不可写路径（CI 产物/远端，`audit push` 成功时会更新该锚点），或把配置显式改为 `audit_anchor: not_configured` 并填写非空 `audit_anchor_reason` 书面豁免；否则 G0/preflight 按 `AUDIT-ANCHOR-POLICY` 拒绝。legacy 兼容必须由 R10 显式写 `strict: false` + 非空 `strict_reason`。
3. 复制 `docs/00-governance/governance-seeds/constitution.yaml.template` 为 `.sdlc/constitution.yaml`，填写项目级原则与红线（不能为空或仅注释；G0 与 preflight 的 Constitution Check 会校验）。
4. 参考 `runners.yaml.template` 写 `.sdlc/runners.yaml`：默认 `prompt_only`；只有已验证可创建独立只读会话的 runner 才声明 `subagent_dispatch`。
5. 治理种子基线：未跟踪且内容等于模板/`init` 默认值的种子可被门禁识别豁免；一旦填写真实身份/公钥或修改 `strict`/审计锚点策略，必须由人类提交进版本库，否则 `exec preflight` 会判受保护越界。建议将 `.sdlc/` 运行时目录加入 `.gitignore`（gate 独占工具产物；非账本类产物若被跟踪，gate 合法写入后需先提交基线才能通过 preflight）。
6. 基座自检：

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G0
```

7. 团队就绪自检（试点/推广前，在 sdlc-skills 仓库根执行；新项目默认 `audit_anchor: external` 需先按 [ci-audit-anchor.md](ci-audit-anchor.md) 配置仓库外锚点并 bootstrap）：

```powershell
node scripts/check-pilot-readiness.mjs --project-root D:\work\demo-app --require-external-anchor
```

命令会检查 strict/锚点/宪法/actors 公钥与 R1–R10 覆盖、逐文档类型校验非作者签发可行性（ITER 需 ≥2 名活跃 R10），并提示 `prompt_only` 人工派发与 CI 锚点前置。

## 4. 按角色启动任务

```powershell
# R1 需求负责人启动需求编写：--output 传的是受管文档类型（prd/mod/feat），不是输出文件路径
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-requirements --role R1 --actor licon --output prd

# 仅当仓库已存在该 FEAT 时，才可加 --feature FEAT-XXX 让上下文聚焦该特性（新项目先从 PRD → MOD → FEAT 逐级起草）
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-requirements --role R1 --actor licon --output feat --feature FEAT-AUTH-01

# 只有对应角色允许的 skill/单据类型才能启动；越权返回 ROLE-UNAUTHORIZED-SKILL / ROLE-UNAUTHORIZED-DOC
```

每个角色只安装自己的技能包，避免误触发其他角色 skill：

```powershell
pwsh -NoProfile -File scripts/install-role-bundle.ps1 -Role R1 -TargetDir D:\tmp\sdlc-role-R1
pwsh -NoProfile -File scripts/install-role-bundle.ps1 -Role R6 -TargetDir D:\tmp\sdlc-role-R6
```

## 5. 关键命令链（0→1 最小闭环）

> 前置条件：以下命令在项目根执行；已完成 §2–§3 的治理基座，并且 TASK 引用的上游文档按 G0–G3 阶段已生效。严格模式下 `exec preflight` 还要求 TASK 已生效、`docpack verify` 通过、处于合规分支并持有绑定该 TASK 的 R6 实现 Run Lease。一次 run 只能绑定一个角色/技能/输出类型，换目标需重新 `context build`。

### G3 任务包（TASK）：`sdlc-to-tasks` 租约

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-tasks --role R6 --actor zhaomin --output task --task TASK-AUTH-02-01
node docs/00-governance/scripts/sdlc-gate.cjs docpack build --task TASK-AUTH-02-01
node docs/00-governance/scripts/sdlc-gate.cjs review-self --file docs/tasks/TASK-AUTH-02-01.md --role R6 --actor zhaomin
# 默认 prompt_only：review-prepare 返回 exit 3 表示必须停下交人类新会话派发 Critic，回传 critic-result.json 后用 review-submit 提交
node docs/00-governance/scripts/sdlc-gate.cjs review-prepare --file docs/tasks/TASK-AUTH-02-01.md --skill sdlc-to-tasks --role R6 --actor zhaomin --run <TASK_RUN_ID>
node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file docs/tasks/TASK-AUTH-02-01.md --report critic-result.json --role R10 --actor <评审派发自然人>
node docs/00-governance/scripts/sdlc-gate.cjs review-card --file docs/tasks/TASK-AUTH-02-01.md
node docs/00-governance/scripts/sdlc-gate.cjs approve --file docs/tasks/TASK-AUTH-02-01.md --signer <非作者人类> --role R6 --signature <sig>
```

### G4 开工门禁（R6 实现）：`sdlc-implement` 租约

```powershell
git checkout -b feat/auth/TASK-AUTH-02-01
# 实现技能产出类型为 DELIVERY；租约必须绑定当前 TASK（与上面 TASK 评审的 sdlc-to-tasks 租约分开）
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-implement --role R6 --actor zhaomin --task TASK-AUTH-02-01 --output delivery
node docs/00-governance/scripts/sdlc-gate.cjs exec preflight --task TASK-AUTH-02-01 --run <IMPL_RUN_ID> --role R6 --actor zhaomin --branch feat/auth/TASK-AUTH-02-01
```

### G5 实现与交付：MR + CI 闭环

```powershell
# 代码/测试/DELIVERY 在 write_scope 内（DELIVERY 不走 review-submit/approve）
node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/tasks/<DELIVERY 路径> --junit <JUnit XML 路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --junit <JUnit XML 路径>
```

说明：TASK 的评审必须使用 `sdlc-to-tasks` 签发的租约；`sdlc-implement`/DELIVERY 只走 MR 与 CI（`lint`/`trace`/`exec preflight`），不得用 `sdlc-implement` 租约评审 TASK，也不得对 DELIVERY 调 `review-submit`/`approve`（工具拒绝）。

## 6. 验证安装与自检

```powershell
pwsh -NoProfile -File scripts/verify-kit.ps1
node tools/codegen/check-consistency.mjs
node examples/0to1-demo/run-demo.mjs          # 5 项能力演示（角色隔离/评审能力探测/converge/返工指标/v3 预演）
node examples/0to1-demo/run-full-flow.mjs     # 完整 G0–G8 0→1 全流程沙箱演练（人类签发用测试夹具密钥，生产必须真人）
node scripts/verify-all.mjs                    # 一键静态一致性校验（加 --full 跑测试/评测，--release 另跑变异+test-pack）
node scripts/check-promotion-evidence.mjs      # 推广证据现状（当前应如实显示 0/7；真实试点采集后 --require 才通过）
```

遇到失败：先看 `rule_id` 与 `fix` 字段；同一 TASK/rule 连续失败 3 次会触发 `EXEC-RETRY-LIMIT`，须 `sdlc-gate retry resolve --task ... --rule ... --decision <CR/TASK>` 决策后重试。
