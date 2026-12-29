# 仓库维护与测试指南（v4.0）

> 读完能做什么：按目录找到源码/生成物/kit/测试，按正确顺序运行构建、测试与零漂移验证，并按扩展清单新增规则、模板、技能或 kit 资产。

## 1. 仓库布局

| 路径 | 内容 |
|---|---|
| `contracts/` | 单一事实源：`meta.json`、`docs/{types,section-specs,matrix}.json`、`conventions/`、`api/`、`db/`、`uiux/`、`security/`、`grilling/`、`readability/`、`review/`、`workflow/phases.json`、`rules.json` |
| `tools/codegen/` | Codegen：`tools/codegen/generate.mjs`、`tools/codegen/check-consistency.mjs` 与 `tools/codegen/lib/*.mjs`（模板、SKILL、契约一致性） |
| `tools/gate/` | 门禁 TypeScript 源码 `tools/gate/src/`、构建脚本 `tools/gate/scripts/build.mjs`、测试 `tools/gate/test/`、打包 `tools/gate/package.json` |
| `sdlc-install/` | 项目 kit `sdlc-install/assets/kit/`、`sdlc-install/assets/kit-policy.json`、安装脚本 `sdlc-install/scripts/install-kit.ps1` |
| `sdlc-*/` | 16 个技能的 `sdlc-*/SKILL.md`（生成物） |
| `scripts/` | 开发验证脚本：`scripts/verify-all.mjs`、`scripts/verify-kit.ps1`、`scripts/test-pack.ps1`、`scripts/check-docs.mjs`、`scripts/check-rule-registry.mjs`、`scripts/verify-dist-src.mjs`、`scripts/verify-supply-chain.mjs`、`scripts/sync-kit-contracts.mjs` |
| `docs/` | 人类文档：用户指南、架构、维护；文档地图在 `docs/README.md` |
| `install.ps1` | 技能包安装器（16 个 `sdlc-*` 技能 → 技能目录） |
| `adapters/`、`examples/`、`evals/` | 宿主接入说明、0→1 端到端示例、验证口径说明（旧流程评测已删除） |

## 2. 构建链

```text
contracts/ ──tools/codegen/generate.mjs──► kit 模板 + templates/README.md + sdlc-*/SKILL.md + manifest/kit-policy 版本
tools/gate/src/** ──tools/gate/scripts/build.mjs──► tools/gate/dist/sdlc-gate.cjs + src.sha256
                                                  └──► sdlc-install/assets/kit/docs/00-governance/scripts/sdlc-gate.cjs
contracts/ ──scripts/sync-kit-contracts.mjs──► sdlc-install/assets/kit/contracts/**（只读镜像一致）
```

```powershell
cd tools/gate
npm ci
npm run typecheck
npm run build
cd ../..
node tools/codegen/generate.mjs
node tools/codegen/generate.mjs --check
node tools/codegen/check-consistency.mjs
node scripts/sync-kit-contracts.mjs --check
```

- `tools/gate/dist/` 与 `node_modules/` 不入库；kit 内 `sdlc-gate.cjs` 与 kit `contracts/` 镜像入库。
- 版本号只在 `contracts/meta.json` 修改，其余位置由 Codegen/构建/校验保持一致。
- 修改 `tools/gate/src/**` 后必须运行 `node tools/gate/scripts/build.mjs`，产物与 `src.sha256` 一并更新；不得只改 `.cjs` bundle。

## 3. 测试布局与运行

行为导向测试位于 `tools/gate/test/`（Node 内置 `node:test`，不依赖外部网络或付费 LLM）：

| 文件 | 覆盖 |
|---|---|
| `tools/gate/test/cli.test.mjs` | `version`/`--version`/`--help`、保留命令、已删命令与未知/缺值参数 fail-closed（exit 2 `GATE-ARGS-UNKNOWN`）、空项目/缺路径/未识别文档环境错误 |
| `tools/gate/test/lint-rules.test.mjs` | 干净 22 类文档正例；模板指引/占位零容忍、章节/表锚点/模板版本/必填字段、ID 一致性/格式/唯一、AC 可测与模糊词、可读性、需求分层、API/DB、安全扫描、TASK 写域、类型未识别、受管文档多层嵌套目录分类、人类可读文本模式 |
| `tools/gate/test/docpack-trace-review.test.mjs` | docpack build/verify/refresh、上游变更、手改生成区、过滤参数持久化、缺失上游、`slice_focus: focused` 自动聚焦（UIUX 页面/API 接口/DB 表相关保留、无关裁剪与体积统计、无字段存量保持全量兼容）；trace 矩阵 17 项/覆盖/JUnit 正负例、孤立特性/状态/图谱；review pack 与 submit 的 minor 通过、blocker/major 阻断、schema/哈希过期/verdict 自洽、`--recheck` 上一轮阻断材料、周期 `attempts` 历史/无效提交不计数/旧记录兼容 |
| `tools/gate/test/stage-e2e.test.mjs` | 单人 + 多 Agent 同模式 G0–G8 全流程（22 类文档含 TASKLIST、docpack、JUnit、Critic、无角色/签批配置/字段）；各阶段缺交付物、文档错误、缺/坏 JUnit、G1–G8 阶段交付物缺/阻断/过期 Critic 记录（TASKLIST 活文档豁免）、G3 缺 TASKLIST、G5 任务未完成、G6 AC 未测试通过等负例 |
| `tools/gate/test/open-questions.test.mjs` | `STAGE-OPEN-QUESTIONS`：G1/G2 未关闭开放问题 exit 1、关闭/不适用后通过、REVIEW 待确认项不误判、G0 有文档同样扫描 |
| `tools/gate/test/lineage-tasklist.test.mjs` | `LINEAGE-ARCHIVE-TRACE`（PRD/MOD/FEAT 等替代版本正例与归档/CR/版本/change-map 负例、旧 TASK 归档切片解析）与 `TASKLIST-CONSISTENCY`（含同目录、task-order 执行顺序/依赖/并行/缺行/占位负例、共享 AC 多任务、开发/测试事实、进度计数与双向索引）及 G3/G5/G6 阻断 |
| `tools/gate/test/sharding.test.mjs` | 大规模项目分片：TASKLIST 根总览 + 与任务包同目录的明细分片（多 FEAT/多 TASK）正例与漏列/幽灵/计数/跨分片重复/漏覆盖/缺进度/错用总览/多清单无总览根负例，G3/G5/G6 聚合；追溯矩阵根 17 项 + `traceability/` 分片索引与主表聚合正例及索引漏列/幽灵/计数/FEAT 重复/漏覆盖/检查项缺失负例 |
| `tools/gate/test/direction-impact.test.mjs` | 自上而下门禁：`CR-IMPACT-SYNC` 无变更文档不误报、FEAT/TD 替代/新增文档与 `change-impact` 覆盖全部关联文档正例，缺表/缺列/漏依赖/假已同步/依据占位/幽灵文档/非 TASKLIST 活文档更新/新增误用/变更传递链/ Git 基线实际修改与“核对无需修改”冲突/旧 CR 后续替代版本继承来源不追溯重算负例；`change impact --file <CR>` 自动列出变更文档、关联文档与缺失行；`BASELINE-IMMUTABLE` Git 基线原地修改拦截与替代版本+原样归档正例；`TRACE-DIRECTION` 干净项目/TC→TP/同级 FEAT 正例与 TASK §2 引用 TC/TP/TR/BUG/DELIVERY/RELEASE/非受管路径（lint+docpack）、API/MOD/DELIVERY 下游引用、CR/REVIEW/TASKLIST 豁免用例 |
| `tools/gate/test/source-health.test.mjs` | `tools/gate/src` 无旧流程模块/术语、契约 v4 最小形态、kit 卫生（仅 `sdlc-gate.cjs`、无旧模板/规范残留）、受管文档子文件夹 `pathMatchers` 契约（单域/多层嵌套、非分组类型不扩展、TASKLIST/task-list-scope/项目分组/BUG 周期）、kit 文档/规范/AGENTS/技能/模板分片与目录策略同步、16 SKILL 新约束（grilling/TDD/定稿归档/任务清单/拆分粒度/目录与分片策略）、规则登记含 `LINEAGE-ARCHIVE-TRACE` 与 `TASKLIST-CONSISTENCY`、已删旧脚本/评测资产不存在 |
| `tools/gate/test/helpers/sandbox.mjs` | 共享夹具：临时目录真实 `install-kit.ps1 -Action init`、按 v4 模板渲染 22 类干净文档（含已完成状态 TASKLIST 与通过 TC 证据）、OpenAPI、追溯矩阵、JUnit、Critic 报告、克隆沙箱与清理 |

测试原则：每个保留规则至少正例（不误报）+ 反例（命中精确 `rule_id` 与分支消息）；负例不得只看退出码；不得伪造 JUnit、审查结果或通过状态。夹具在系统临时目录运行并自动清理，不触碰真实 `~/.agents/skills` 或外部项目。

```powershell
# 类型检查与完整行为测试
cd tools/gate
npx tsc --noEmit
node --test --test-concurrency=1 test/*.test.mjs
npm test
cd ../..

# 一键验证
node scripts/verify-all.mjs             # 静态：codegen --check、check-consistency、check-docs、check-rule-registry、
                                        # sync-kit-contracts --check、verify-dist-src、verify-supply-chain、verify-kit
node scripts/verify-all.mjs --full      # 静态 + typecheck + 行为测试 + 0to1-demo
node scripts/verify-all.mjs --release   # --full + test-pack.ps1

# 独立入口
pwsh -NoProfile -File scripts/verify-kit.ps1
pwsh -NoProfile -File scripts/test-pack.ps1      # 安装器/kit init/check/upgrade/UTF-8/旧资产缺失黑盒回归
node examples/0to1-demo/run-demo.mjs             # 单人 + 多 Agent 0→1 端到端示例（含负例拦截）
node scripts/check-docs.mjs
node scripts/verify-supply-chain.mjs
```

- `scripts/test-pack.ps1` 在临时目录黑盒执行：verify-kit、全仓 `.ps1` 语法解析、dist↔kit 一致性、`install.ps1 -Target/-Force/-Check` 与安装记录/UTF-8、`install-kit.ps1 init -Json`/重复 init/冲突预检与备份/check 漂移/upgrade 修复与 living/seed/managed 保留、bundle version 与已删命令 fail-closed、旧脚本/旧 kit 文件不存在。
- `examples/0to1-demo/run-demo.mjs` 真实调用已构建 bundle 与 `install-kit.ps1`，不修改仓库文件，结束自动清理临时目录。

## 4. 扩展清单

### 4.1 新增文档类型

1. 在 `contracts/docs/types.json` 增加类型（template、roots、filePattern、requiredFields、h2、tables 等）；在 `contracts/docs/section-specs.json` 增加逐节规范。
2. 如有编号，更新 `contracts/conventions/id-patterns.json`；涉及追溯矩阵则更新 `contracts/docs/matrix.json`。
3. 在 `tools/codegen/lib/templates.mjs` 补充示例落位/正文（不得含流程字段与术语）。
4. 运行 `node tools/codegen/generate.mjs`、`node tools/codegen/generate.mjs --check` 与 `node tools/codegen/check-consistency.mjs`。
5. 按需补充规则行为测试与 `docs/README.md` / kit `docs/README.md` 说明；类型数（当前 22：原 21 类交付物不删减 + 新增 TASKLIST 活清单）与技能数（当前 16）由校验脚本约束。`docs/requirements`、`docs/design`、`docs/tasks`、`docs/testing` 的 `pathMatchers` 需保持支持域/服务/模块多层嵌套（任务清单与任务包同目录；多任务目录根总览+明细分片、矩阵分片由 doc-model 加载、`project/` 支持年份/版本子目录、`operations/`/CR/REVIEW 支持分组、RUNBOOK 根单例），调整目录匹配或分片规则时同步 kit `docs/README.md`、规范与 `lint-rules`/`source-health`/`sharding` 测试。

### 4.2 新增或修改规则

1. 在 `tools/gate/src/rules/` 对应模块（如 `lineage.ts` 的 `LINEAGE-ARCHIVE-TRACE`、`baseline.ts` 的 `BASELINE-IMMUTABLE`、`tasklist.ts` 的 `TASKLIST-CONSISTENCY`、`cr-impact.ts` 的 `CR-IMPACT-SYNC`、`direction.ts` 的 `TRACE-DIRECTION`、`open-questions.ts` 的阶段级 `STAGE-OPEN-QUESTIONS`）实现规则；在 `contracts/rules.json` 注册 `id`、`severity`、`tier`、`exitCode`、`title`（当前 41 条）。
2. 在 `tools/gate/test/` 添加正反例（覆盖具体分支消息与 `rule_id`）；不得加入仅检查角色/审批/流程的规则。
3. 重新构建 bundle（`node tools/gate/scripts/build.mjs`）并同步 kit；运行 `node scripts/check-rule-registry.mjs` 与测试。
4. 如属常用规则，更新 `docs/user-guide/cli-reference.md` 的常见 `rule_id`。

### 4.3 新增或修改技能

1. 更新 `manifest.yaml` 的 `skills:` 列表（`sdlc-` 前缀）；当前 Codegen 校验 16 个技能，新增/删除时同步调整 `tools/codegen/generate.mjs` 与相关校验脚本。
2. 在 `tools/codegen/lib/skills-md.mjs` 更新技能文案、输入/产出与门禁命令；禁止手改 `sdlc-*/SKILL.md`。
3. 运行 `node tools/codegen/generate.mjs` 与 `--check`；确认每个 `SKILL.md` < 8192 字节并通过一致性检查。

### 4.4 新增或修改 kit 文件

1. 生成物通过 Codegen 产出；静态资产（`sdlc-install/assets/kit/docs/standards/`、模板辅助文件等）直接在 `sdlc-install/assets/kit/` 维护。
2. 更新 `sdlc-install/assets/kit-policy.json`（`replacePrefixes`、`livingFiles`、`managedBlockFiles`），不引用已删除文件。
3. 如模板/契约变化，通过 `node scripts/sync-kit-contracts.mjs` 同步 `sdlc-install/assets/kit/contracts/` 并重建 bundle。
4. 运行 `pwsh -NoProfile -File scripts/verify-kit.ps1`、`node tools/codegen/generate.mjs --check`、`node scripts/verify-all.mjs --full`。

## 5. 零漂移检查清单

- `node tools/codegen/generate.mjs --check` exit 0（模板/README/SKILL/版本元数据零漂移）。
- `node tools/codegen/check-consistency.mjs` exit 0（契约结构、模板字段、技能引用、版本一致）。
- `node tools/gate/scripts/build.mjs` 后 `node scripts/verify-dist-src.mjs` 与 `pwsh -NoProfile -File scripts/verify-kit.ps1` 通过（dist ↔ kit ↔ src 一致）。
- `node scripts/sync-kit-contracts.mjs --check` 通过；`node scripts/verify-supply-chain.mjs` 通过（版本、SKILL、bundle、隔离、旧流程残留、CHANGELOG v4.0.0、lockfile、无开发机路径/明文私钥）。
- `node scripts/check-docs.mjs` 阻断 0（活动文档存在、相对链接/仓库路径有效、大小宽松上限内）。
- 临时目录黑盒：
  - `install.ps1 -Target <临时目录> -Force` 后 `-Check` exit 0，安装记录 `.sdlc-skills-install.json` 含版本/哈希/来源 commit/branch/dirty 且 UTF-8 无替换字符。
  - `install-kit.ps1 -Action init -ProjectRoot <临时目录> -Json` exit 0 且 stdout 为纯 JSON；重复 init exit 2；`-Action check` exit 0；升级修复 replace 漂移并保留 living/seed/managed 自定义。
- `node scripts/verify-all.mjs --full` 与 `pwsh -NoProfile -File scripts/test-pack.ps1` 全绿；`git status --porcelain` 无临时文件/生成物漂移。

## 6. 相关文档

- 架构与扩展：[architecture.md](architecture.md)
- 贡献流程：[CONTRIBUTING.md](../CONTRIBUTING.md)
- 命令参考：[cli-reference.md](user-guide/cli-reference.md)
- 宿主接入：[adapters/README.md](../adapters/README.md)
- 验证口径：[evals/README.md](../evals/README.md)
