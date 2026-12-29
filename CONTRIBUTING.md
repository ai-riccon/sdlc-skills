# 贡献与维护指南（v4.1.0）

> 读完能做什么：知道 v4 的修改边界、生成链、构建与零漂移检查、测试纪律和提交要求。

## 1. 环境与初始化构建

环境要求：Node.js ≥ 20、PowerShell 7+（`pwsh`）、Git。换行遵循 `.gitattributes`（`* text=auto eol=lf`）。

```powershell
Set-Location tools/gate
npm ci
npm run typecheck
npm run build
Set-Location ../..
```

- `npm run build` 生成 `tools/gate/dist/sdlc-gate.cjs` 等 bundle，并同步到 kit；`dist/` 与 `node_modules/` 不入库。
- `sdlc-install/assets/kit/docs/00-governance/scripts/sdlc-gate.cjs` 是入库产物，修改 `src/` 后必须构建同步并一并提交。
- 单一事实源是 `contracts/`；所有生成物禁止手改；`sdlc-install/assets/kit/` 是项目 kit 的唯一事实源。
- 不得重新引入已删除的流程机制（角色权限、签批、终审卡、交接、租约、例外、审计锚点、试点/度量等），清单见 [docs/architecture.md](docs/architecture.md) §7 与 [CHANGELOG.md](CHANGELOG.md)。

## 2. 修改边界

| 你想改什么 | 改哪里 | 禁止做什么 |
|---|---|---|
| 文档类型、H2、表头、filePattern、必填字段、模糊词 | `contracts/docs/types.json`、`section-specs.json` | 手改生成模板；在测试里另写一套正则 |
| 机器规则 ID、严重级别、描述 | `contracts/rules.json` + `tools/gate/src/rules/*.ts` | 增删规则不登记注册表；保留仅查流程合规的规则 |
| 22 份模板（原 21 类 + TASKLIST）、模板 README、16 份 `SKILL.md`、版本元数据 | `contracts/` 与 `tools/codegen/lib/*.mjs`，再跑 `generate.mjs` | 手改模板、`SKILL.md`、版本字段 |
| 编号正则、AC 分层、需求侧技术泄漏词 | `contracts/conventions/*.json` | 在 `src/` 硬编码另一套口径 |
| API/DB/UIUX/安全契约 | `contracts/api/`、`db/`、`uiux/`、`security/` | 在模板写死冲突口径 |
| 门禁逻辑（lint/docpack/trace/stage-check/review/report/证据绑定/CLI） | `tools/gate/src/**/*.ts`，再跑 `tools/gate/scripts/build.mjs` | 只改 `.cjs` bundle 不改 TS；恢复已删除命令 |
| kit 静态资产与策略（含 OpenCode guard/plans/seed/CLAUDE/REVIEW/CI seed） | `sdlc-install/assets/kit/**`、`sdlc-install/assets/kit-policy.json` | 修改生成物；引用已删除文件；覆盖已有 `.opencode/opencode.json` |
| 行为评测语料与 harness | `evals/corpus/*.json`、`evals/run-evals.mjs`、`evals/README.md` | 默认提交评测报告；跳过 `--self-test` |
| 安装器 | `install.ps1`、`sdlc-install/scripts/install-kit.ps1` | 恢复旧流程配置/退出码或引入旧版迁移/兼容逻辑；破坏 UTF-8 输出与 `-Json` |
| 人类可读文档（`README.md`、`docs/**`、`CONTRIBUTING.md`） | 直接编辑；新增 `docs/**` 须在 `docs/README.md` 文档地图登记 | 另造第二套文档检查；重复抄写命令参数与事实 |

## 3. 改完必做的构建与零漂移检查

```powershell
node tools/codegen/generate.mjs
node tools/codegen/generate.mjs --check
node tools/codegen/check-consistency.mjs
node tools/gate/scripts/build.mjs
node scripts/verify-all.mjs
pwsh -NoProfile -File scripts/verify-kit.ps1
node scripts/check-docs.mjs
node scripts/verify-supply-chain.mjs
```

- 契约/模板/技能/版本元数据：`generate.mjs --check` 与 `check-consistency.mjs` 必须零漂移。
- 门禁 bundle：`build.mjs` 后 dist 与 kit 内 `sdlc-gate.cjs` 哈希一致；不得只改一边。
- kit：模板 22 份（原 21 类交付物不删减 + 新增 TASKLIST 活清单）、规范 18 个 `.md`（17 份规范 + `AGENTS.md`）、技能 16 个、脚本仅 `sdlc-gate.cjs`。
- `scripts/test-pack.ps1` 与 `examples/0to1-demo/run-demo.mjs` 在临时沙箱中验证安装器、模板、门禁与端到端闭环；提交前以实际脚本输出为准，不得把未执行的检查写为通过。

## 4. 测试纪律

- 测试布局：`tools/gate/test/*.test.mjs` 为行为导向测试（契约、规则正反例、证据/计划/guard/evals 与端到端核心命令及自动 Critic）。
- 每个保留规则至少一组正例（不误报）与反例（命中精确 `rule_id` 与分支消息）；删除规则时同步删除其测试与评测夹具。
- 测试不得跳过、注释或放宽断言来迁就缺陷；不得伪造 JUnit/审查结果；修复后重跑受影响测试。
- 行为评测：运行 `node evals/run-evals.mjs --self-test`（`verify-all --full` 已含 `evals-self-test`）；事故复盘沉淀为新语料或强化检查器。
- 开发验证入口：`node scripts/verify-all.mjs --full`（静态 + 类型检查 + 测试 + 0→1 demo + evals 自检）与 `pwsh -NoProfile -File scripts/test-pack.ps1`。
- 细节见 [docs/maintainers.md](docs/maintainers.md)。

## 5. 版本号同步位置

`contracts/meta.json` 是版本单一事实源（v4.1.0 / v4.0）。以下位置必须一致：

1. `contracts/meta.json`：`packVersion`、`kitVersion`、`templateVersion`、`minNodeMajor`。
2. `manifest.yaml`：`version`、`kitVersion`（以及 `skills:` 列表，若增删技能）。
3. `sdlc-install/assets/kit-policy.json`：`packVersion`、`kitVersion`、`templateVersion`、文件策略列表。
4. `tools/gate/package.json` 与 `package-lock.json` 根 `version`。
5. `CHANGELOG.md` 当前版本段落；`scripts/verify-supply-chain.mjs` 会核对。

## 6. 提交、分支与发布

1. 在开发分支（如 `release/<version>`）提交，不直接改 `main`。
2. 提交前确认 `git status --porcelain` 无临时文件、`node_modules/`、`tools/gate/dist/` 或未同步生成物。
3. 提交信息说明变更范围、实际执行的命令与退出码、未验证范围；改动文件清单与实际一致。
4. 发布 tag 命名 `pack-v<packVersion>`（如 `pack-v4.1.0`）；打 tag 与推送由有权限的维护者执行。
5. 新增/修改文档后确认 `docs/README.md` 文档地图已登记，链接与路径有效。

## 7. 相关文档

- 架构与扩展指南：[docs/architecture.md](docs/architecture.md)
- 维护与测试细节：[docs/maintainers.md](docs/maintainers.md)
- 仓库文档地图：[docs/README.md](docs/README.md)
- 版本变更：[CHANGELOG.md](CHANGELOG.md)
