# 快速开始

> **谁该读**：第一次接触 sdlc-skills 的开发、项目经理、测试与治理负责人。
> **读完能做什么**：装好技能包与项目 kit，配好治理基座，跑通一次 G3→G5 的最小闭环。
> **下一步**：命令全量参数见 [cli-reference.md](cli-reference.md)；角色与评审边界见 [adoption-boundaries.md](adoption-boundaries.md)。

## 1. 环境与安装

结论：只需 Node.js ≥ 20、PowerShell 7+（`pwsh`）、Git；不依赖任何特定 Agent 工具或宿主 hook。

```powershell
pwsh -NoProfile -File install.ps1 -Force                      # 装 16 个技能到本机技能目录（备份后覆盖）
pwsh -NoProfile -File sdlc-install/scripts/install-kit.ps1 -Action init -ProjectRoot D:\work\demo-app
pwsh -NoProfile -File sdlc-install/scripts/install-kit.ps1 -Action upgrade -ProjectRoot D:\work\demo-app   # 已有 v2.0 项目先备份
```

不同 Agent 工具的接入面见 [adapters/README.md](../../adapters/README.md)。

## 2. 团队首次配置（严格模式基座）

结论：下面 5 项齐备并由人类提交基线后，G0 与 `exec preflight` 才放行；缺一项就 fail-closed。

| # | 对象 | 关键内容 | 缺了会怎样 |
|---|---|---|---|
| 1 | `.sdlc/actors.yaml` | 每人 `id/name/roles/public_key`；Agent 用 `kind: agent` 且 `signer_for` 为空 | 无合法签名人 |
| 2 | `.sdlc/config.yaml` | 默认 `strict: true`、`audit_anchor: external` | 报 `AUDIT-ANCHOR-POLICY` |
| 3 | `.sdlc/constitution.yaml` | 真实 `project`、项目原则、P0 红线 | 占位值被 G0 拒绝 |
| 4 | `.sdlc/runners.yaml` | 默认 `prompt_only`；实测可开独立只读会话才写 `subagent_dispatch` | 评审降级失效 |
| 5 | 基线提交 | 填真实身份/公钥或改 `strict`/锚点后必须人类提交 | preflight 判越界 |

- 审计锚点二选一：设 `SDLC_AUDIT_ANCHOR_FILE` 指向仓库外不可写路径，或写 `audit_anchor: not_configured` + 非空 `audit_anchor_reason`。
- legacy 兼容必须由 R10 显式写 `strict: false` + 非空 `strict_reason`。
- Constitution Check 只校验结构与非占位；P0 红线是否被遵守属人工评审义务。
- 建议把 `.sdlc/` 加入 `.gitignore`；被跟踪的非账本产物需先提交基线才能过 preflight。

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G0
node scripts/check-pilot-readiness.mjs --project-root D:\work\demo-app --require-external-anchor
```

- `check-pilot-readiness` 核对 strict/锚点/宪法/公钥、R1–R10 覆盖与非作者签发可行性（ITER 需 ≥2 名活跃 R10）。
- 外部锚点配置见 [ci-audit-anchor.md](ci-audit-anchor.md)。

## 3. 按角色启动任务

结论：只有角色允许的技能与单据类型才能启动；越权在写盘前被拒（`ROLE-UNAUTHORIZED-SKILL` / `ROLE-UNAUTHORIZED-DOC`）。

```powershell
# --output 传受管文档类型（prd/mod/feat），不是输出文件路径；仅仓库已有该 FEAT 时才加 --feature
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-requirements --role R1 --actor licon --output prd
```

### 按角色最小权限安装（可选）

结论：每个角色只装自己允许启动的技能，减少模型误触发；绕过安装目录仍会被 `context build` 拒绝。

```powershell
pwsh -NoProfile -File scripts/install-role-bundle.ps1 -Role R1 -List
pwsh -NoProfile -File scripts/install-role-bundle.ps1 -Role R6 -TargetDir D:\tmp\sdlc-role-R6 -DryRun
pwsh -NoProfile -File scripts/install-role-bundle.ps1 -Role R6 -TargetDir D:\tmp\sdlc-role-R6
```

- 产物是 `<target>/skills/<allowed-skill>/...` 加 `role-bundle.json`（包版本、角色、技能列表、权限摘要、文件 sha256）。
- 每个角色用独立目录；`role-bundle.json` 只是摘要，授权源始终是项目内 `contracts/roles/permissions.json`。
- 任何角色都不安装 `sdlc-install`、`sdlc-governance`（仅 R10 可启动）；升级后重跑同一命令即可，命令幂等。

## 4. 最小闭环：G3 任务包 → G4 开工 → G5 交付

结论：一次 run 只能绑定一个角色/技能/输出类型；换目标必须重新 `context build`。

- 上游须是受治理文档（gate 纳管、带状态）：一般 `effective`，TC 须 `reviewed`（兼容 `locked`，严格模式要人类签名终审卡链，TC 永不 `effective`）。
- 仅精确匹配的例外补偿 TASK 对其 target 豁免；BUG 等非签发类型按契约状态，不走 `approve`。
- 严格模式 preflight 还要求 TASK 已生效、`docpack verify` 通过、分支合规、持有 R6 实现租约。

### G3 任务包（`sdlc-to-tasks` 租约）

```powershell
# 新建 TASK 用 --feature 或省略；--task 只用于修订已有 TASK
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-tasks --role R6 --actor zhaomin --output task --feature FEAT-AUTH-01
# 先按模板起草 TASK（frontmatter code: TASK-AUTH-02-01）并保存为 <TASK 路径>；docpack 需读到该文件
node docs/00-governance/scripts/sdlc-gate.cjs docpack build --path <TASK 路径>
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --path <TASK 路径>
node docs/00-governance/scripts/sdlc-gate.cjs review-self --file <TASK 路径> --role R6 --actor zhaomin
node docs/00-governance/scripts/sdlc-gate.cjs review-prepare --file <TASK 路径> --skill sdlc-to-tasks --role R6 --actor zhaomin --run <TASK_RUN_ID>
node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <TASK 路径> --report critic-result.json --role R10 --actor <评审派发自然人>
node docs/00-governance/scripts/sdlc-gate.cjs review-card --file <TASK 路径>
```

- `docpack` 引用须指向同一 `ctx.docs` 受治理文档；不匹配、非受治理、伪造或引用未 `reviewed` 的 TC 都 fail-closed。
- 默认 `prompt_only`：`review-prepare` 返回 exit 3 表示必须停下，由人类在新会话派发 Critic。
- 回传 `critic-result.json` 后再 `review-submit`；签发与终审卡签名步骤见 [cli-reference.md](cli-reference.md)。

### G4 开工门禁（`sdlc-implement` 租约）

```powershell
git checkout -b feat/auth/TASK-AUTH-02-01
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-implement --role R6 --actor zhaomin --task TASK-AUTH-02-01 --output delivery
node docs/00-governance/scripts/sdlc-gate.cjs exec preflight --task TASK-AUTH-02-01 --run <IMPL_RUN_ID> --role R6 --actor zhaomin --branch feat/auth/TASK-AUTH-02-01
```

实现租约与评审 TASK 的 `sdlc-to-tasks` 租约必须分开，不得用 DELIVERY 租约评审 TASK。

### G5 实现与交付（编排评审 + MR + CI）

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs review-self --file <DELIVERY 路径> --role R6 --actor zhaomin
node docs/00-governance/scripts/sdlc-gate.cjs review-prepare --file <DELIVERY 路径> --skill sdlc-implement --role R6 --actor zhaomin --run <IMPL_RUN_ID>
node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <DELIVERY 路径> --report critic-result.json --role <评审角色> --actor <评审派发自然人>
node docs/00-governance/scripts/sdlc-gate.cjs review-card --file <DELIVERY 路径>
# 非作者人类在可信终端签终审卡；Agent 环境调用被 APPROVAL-AGENT-FORBIDDEN 拒绝
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <DELIVERY 路径> --junit .sdlc/evidence/junit.xml --commit <sha> --require-provenance --require-ci
node docs/00-governance/scripts/sdlc-gate.cjs trace --junit .sdlc/evidence/junit.xml --commit <sha> --require-provenance --require-ci
node docs/00-governance/scripts/sdlc-gate.cjs context complete --run <IMPL_RUN_ID> --artifact .sdlc/evidence/junit.xml
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G5 --task TASK-AUTH-02-01
```

四条硬约束（违反会被 `stage-check G5` 或 `lint` 拦下）：

- DELIVERY 是非签发类型：必须走编排评审链 + 人类终审卡签名，不走 `review-pack`/`approve`（工具直接拒绝）。
- JUnit 必须归档到 `.sdlc/evidence/*.xml`，`stage-check G5/G6` 只扫描该目录；缺失、为空、无 testcase、含失败或跳过都报 `TRACE-COVERAGE-JUNIT`。
- 传 `--commit` 会按默认 `requireCi` 校验 provenance；它只是 XML 自报字段，不是密码学证明，真实性由 CI 与 MR 人工核验。
- `stage-check G5` 在 strict 与 legacy 都要求有效评审链、验签通过的人类终审卡（不只是哈希链）、已完成 R6 实现租约、含真实 testcase 的 JUnit。

`review-status` 的 `next_action` 会按类型与状态给出下一步；状态全集与错误码全集见 [cli-reference.md](cli-reference.md)。

## 5. 验证安装与自检

结论：装完先跑这 6 条命令；任何一条失败都先看输出里的 `rule_id` 与 `fix` 字段。

```powershell
pwsh -NoProfile -File scripts/verify-kit.ps1
node tools/codegen/check-consistency.mjs
node examples/0to1-demo/run-demo.mjs       # 5 项能力演示
node examples/0to1-demo/run-full-flow.mjs  # G0–G8 沙箱演练（签发用夹具密钥，生产必须真人）
node scripts/verify-all.mjs                 # 静态一致性；--full 加测试与评测，--release 加变异与 test-pack
node scripts/check-promotion-evidence.mjs   # 推广证据现状，应如实显示 0/7
```

- 同一 TASK/rule 连续失败 3 次触发 `EXEC-RETRY-LIMIT`。
- 须先执行 `sdlc-gate retry resolve --task ... --rule ... --decision <CR/TASK>` 决策，再重试。

## 6. 阶段与评审节点速查

结论：机器定义在 `contracts/workflow/phases.json`（`reviewNode` / `humanDecision`）；评审节点统一叫 `Gx-Review`，与角色编号 R1–R10 区分。

| 阶段 | 退出技能 | 评审节点 | 人类决策 |
|---|---|---|---|
| G0 | `sdlc-install` | G0-Review 治理基座确认 | 角色注册、公钥、宪法、strict 与评审策略 |
| G1 | `sdlc-to-requirements` | G1-Review 需求门 | 范围与可测 AC；非作者 R1/R10 签发 |
| G2 | `sdlc-to-tech-design` | G2-Review 架构与契约门 | 跨域联合评审；矩阵角色签发 |
| G3 | `sdlc-to-tasks` | G3-Review 任务就绪与测试设计门 | TP/TASK 签发；TC 评审并签终审卡后锁定 `reviewed` |
| G4 | `sdlc-implement` | G4-Review 自动门禁 | 开工授权；失败由 R2/R6 处理 |
| G5 | `sdlc-implement` | G5-Review 单任务代码评审 | 编排评审链 + 非作者人类签终审卡 + MR 合入 |
| G6 | `sdlc-test-execution` | G6-Review 测试准出门 | TR 非作者签发 |
| G7 | `sdlc-to-release` | G7-Review 发布 Go/No-Go | R8 主持、R10 决策、R9 确认 |
| G8 | `sdlc-governance` | G8-Review 上线复盘门 | 改进项 owner 与期限 |

G5 的证据要求见 §4；评审与签发的边界见 [adoption-boundaries.md](adoption-boundaries.md) §6。
