# sdlc-skills v3.0.0

> 发布状态：`v3.0.0` 当前位于 `release/v3.0.0` 分支，**待合并 `main` 与打 `pack-v3.0.0` tag 后**才视为已发布。

技术部门用一套 **Agent 工具无关** 的契约与确定性门禁，驱动任意 Agent 完成软件从 0 到 1 交付：角色可验证、任务启动可拒绝、阶段可交接、关键节点可独立评审、交付物可读可追溯、返工可度量。

## 快速入口

| 我想… | 先读 |
|---|---|
| 5 分钟安装并跑通第一次 | [docs/user-guide/quickstart.md](docs/user-guide/quickstart.md) |
| 查常用 CLI 命令与退出码 | [docs/user-guide/cli-reference.md](docs/user-guide/cli-reference.md)（常用/关键参数见 cli-reference；其余命令用 `sdlc-gate --help` 查看，以当前实现为准） |
| 按角色只安装允许的 skill | [docs/user-guide/role-bundles-and-demo.md](docs/user-guide/role-bundles-and-demo.md) |
| 理解 R1–R10、评审与签批 | [docs/user-guide/roles-and-review-v2.1.md](docs/user-guide/roles-and-review-v2.1.md) |
| 评估推广边界/最小团队/声明性字段/异栈适配 | [docs/user-guide/adoption-boundaries.md](docs/user-guide/adoption-boundaries.md) |
| 从 v2.0 升级到 v2.1 | [docs/migration/v2-to-v2.1.md](docs/migration/v2-to-v2.1.md) |
| 了解 v2.1 → v3.0 升级与破坏性变更 | [docs/migration/v2.1-to-v3.0.md](docs/migration/v2.1-to-v3.0.md) |
| 接 Claude Code/Codex/Cursor/OpenCode 等 | [adapters/README.md](adapters/README.md) |
| 运行工具无关 0→1 演示 | [examples/0to1-demo/README.md](examples/0to1-demo/README.md) | `run-demo.mjs` 5 项能力演示；`run-full-flow.mjs` 完整 G0–G8 全链沙箱演练 |
| 参与维护/改契约/跑评测 | [CONTRIBUTING.md](CONTRIBUTING.md) · [docs/README.md](docs/README.md) |
| 看 v3.0.0 变更清单/验证结果/剩余风险 | [docs/reports/sdlc-skills-v3.0.0-release-report.md](docs/reports/sdlc-skills-v3.0.0-release-report.md) |
| 看 2.1.0 落实与验证证据 | [docs/reports/archive/sdlc-skills-v2.1.0-implementation-report.md](docs/reports/archive/sdlc-skills-v2.1.0-implementation-report.md) |

## 30 秒版本

```powershell
# 1) 安装技能包
pwsh -NoProfile -File install.ps1 -Force
# 2) 初始化项目 kit（已有项目先备份，使用 -Action upgrade）
pwsh -NoProfile -File sdlc-install/scripts/install-kit.ps1 -Action init -ProjectRoot <你的项目>
# 3) 在项目内验证安装（bundle 以 cwd/--repo-root 定位项目；全新项目无受管文档时 check 按设计 exit 2 GATE-ENV-NO-DOCS）
Push-Location <你的项目>
node docs/00-governance/scripts/sdlc-gate.cjs --version --json
# 创建首份受管文档后，按文档校验：
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <文档路径>
Pop-Location
# 4) 按角色安装最小技能包（示例：R6 开发实现负责人）
pwsh -NoProfile -File scripts/install-role-bundle.ps1 -Role R6 -TargetDir D:\tmp\sdlc-role-R6
```

## 核心边界

- **角色**：`contracts/roles/permissions.json` 是唯一事实源；运行时授权以 `skills.*.allowed_start_roles` / `skills.*.output_types` / `docTypes.*.authorRoles` 为准，R1–R10 越权 fail-closed（`ROLE-UNAUTHORIZED-SKILL` / `ROLE-SIGNER-NOT-ALLOWED`）；`roles.allowed_skills` 仅是声明性/交叉校验字段，不参与运行时鉴权。`exec`/`converge` 保留 Git `-z` 原始路径与 CLI `--files`/`--path`/`--paths` 原始首尾空白（不 trim/不去引号）且路径匹配大小写不敏感（防空白/大小写变体绕过受保护路径/写域），`--base` 必须解析为合法 commit（拒绝选项注入/非法值；`check-diff --base` 即使配 `--files` 也校验，`check-diff` 用 `-z` 支持非 ASCII/空白 docs 路径），非 git 即使传 `--files` 也 fail-closed。docpack 非外部引用统一权威解析：路径型/code型/定位/link 须指向同一 `ctx.docs` 受治理文档（不匹配/非受治理/伪造/未 reviewed TC fail-closed，切片只来自真实受治理文档）；上游一般须 `effective`，TC 为 `reviewed`/`locked`（严格模式人类签名链、永不 `effective`），仅精确匹配例外补偿 TASK 对 target 豁免，BUG 等非签发按契约状态。
- **评审**：作者 `review-self` 仅自检（0 error 才写 `self_reviewed`，失败写 `self_review_failed` 并由 `review-status` 引导 `revise_then_review_self`）；随后由已验证 runner 自动派发独立会话子 Agent，或由 `review-prepare` 输出 `.sdlc/reviews/<code>/prompt-rN.md` 停下交人类派发（`docs/00-governance/templates/review-prompt.md` 仅为契约参考模板，实际 Prompt 由 `review-prepare` 的 `buildPrompt` 生成）；主 Agent 按 findings 整改（≤3 轮）；最终签发类 `approve` 必须由非作者人类签名；非签发类型（DELIVERY/TC/BUG/CR）不走 `approve`，须由非作者人类 `review-card-payload → 离线签名 → review-card-sign` 签终审卡（Agent 环境拒绝，TC/BUG 签后写 `reviewed`；重新生成 `review-card` 会递增 `card_generation` 并改变 `card_sha256` 使旧签名失效；G5 DELIVERY 在 strict 与 legacy 均强制校验签名卡，严格模式 G3/lint/docpack 对 `reviewed` TC/BUG 校验签名链，显式 legacy 仅 G3/lint/docpack 对 TC/BUG 上游历史兼容、不做机器验签，legacy G5 仍需 actors.yaml 或 owners.yaml 登记带非占位公钥的非作者 human）。
- **阶段与证据**：G0–G8 阶段门 + handoff 哈希交接；JUnit 必须绑定 commit/CI 并归档 `.sdlc/evidence/*.xml`（`lint --junit` / `trace --junit` 校验；先做原始 XML 词法/良构扫描（不先全局删标签再拼接）：注释/CDATA/PI/DOCTYPE 仅合法位置跳过（标签内/属性内插入即拒，split-tag 等非良构 fail-closed；DOCTYPE 仅 prolog 根前一次且支持 `[ ... ]` 内部子集），PI 伪 testcase 不计、CDATA/注释/PI 文本 `<failure>` 不误报；引号感知允许属性值内合法 `>`/`<`；failure/error/skipped 按 local-name 拒绝任意数量/前导冒号 QName 前缀；G5/G6 证据须良构 XML 且实际解析出 testcase，注释/CDATA/PI/属性伪 testcase 与空 suite 不算有效；仅 XML 自报字段，非密码学证明）；CR 关闭必须有落地与传播证据；`converge` 不得以 checkbox 当完成证据。
- **例外**：`EX-YYYY-NNN` 记录于 `.sdlc/exceptions/<id>.json`（`schema_version=exception/v2.1`），`SDLC-EXCEPTION-v2` 载荷绑定全部控制字段含补偿任务内容哈希 `compensating_task_sha256`；strict 与 legacy 均须 R10 human 签名且拒绝 Agent 环境；strict 禁用 legacy `docs/00-governance/exceptions.md`（仅显式 legacy 严格校验兼容且该 md 受保护）。
- **可读性**：12 维 `contracts/readability/standard.json` + 逐章节 `contracts/docs/section-specs.json` + 一页 `review-card`。
- **返工度量**：`R=W/H`、`FPY`、`LPH`、Wilson 95% 上限与冻结基线；无 measured 基线时 `claimedRework100xSupported=false`，不虚报 1/100。
- **版本**：当前 `3.0.0`，`templateVersion=v2.1`（模板契约未变，既有文档 `template_version` 继续有效）；`v3.0.0` 当前在 `release/v3.0.0`，待合并 `main` 与打 `pack-v3.0.0` tag 后为已发布。v3.0.0 相对 v2.1.6 的破坏性变更、升级步骤与 v3.1 延后项见 [docs/migration/v2.1-to-v3.0.md](docs/migration/v2.1-to-v3.0.md)；`migrate --to v3` 仍只提供 dry-run 就绪预演（`--write` fail-closed，writer 计划在 v3.1）。

## 文档索引与目录

完整文档地图见 [docs/README.md](docs/README.md)。主要目录：`contracts/`（单一事实源）、`tools/gate/`（门禁实现与测试）、`sdlc-install/`（安装器与 kit）、`sdlc-*/`（16 个技能）、`evals/`（Golden/v2.1 评测）、`examples/0to1-demo/`、`adapters/`、`docs/`。

升级/影响范围与兼容说明见 [CHANGELOG.md](CHANGELOG.md) 与迁移文档。