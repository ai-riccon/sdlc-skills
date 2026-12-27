# Changelog

本文件记录 `sdlc-skills` 技能包的版本变更。v4.0.0 为不兼容重构版本；v3 及更早版本历史已移除，请查看 Git 历史（`git log` / `git show`）。

## v4.0.0（2026-12-26）

结果正确性门禁最小核心版本（不兼容重构）。

### 破坏性变更

- 单一模式：取消最小团队、角色权限、签批/终审卡、交接与租约、例外与审计锚点、返工度量、试点推广与可读性试点等流程机制；不再生成相关配置、脚本或状态目录。
- CLI 仅保留 `version`、`lint`、`docpack`、`trace`、`stage-check`、`review pack|submit` 6 组命令；其余流程化命令删除后返回 exit 2 `GATE-ARGS-UNKNOWN`。
- 删除向下兼容能力与旧版迁移工具：旧参数别名、旧配置模板、旧包装脚本与迁移文档不再保留；`--version`/`-V` 仅作为 `version` 的普通别名。
- 版本升级为 `4.0.0` / `templateVersion: v4.0`；保留 22 类文档模板（原 21 类交付物不删减 + 新增 TASKLIST 活清单）与 G0–G8 阶段产出，模板与技能清除流程字段。

### 修复与加固

- 契约单一事实源：`contracts/` 经 Codegen 生成 22 份模板（原 21 类交付物不删减 + 新增 TASKLIST 活清单）、模板索引、16 份 `SKILL.md` 与版本元数据，`--check` 零漂移；全部模板 frontmatter 增加 `version: v1.0` 并在变更记录章节提供空 `change-map` 版本归属标注表。
- 定稿变更与归档：已通过阶段门禁并提交的受管文档/任务包为定稿基线，不得原地改写；无冲突新增只建新文档/新编号（已定稿 PRD/MOD 清单视为版本基线快照，新 MOD/FEAT/TD/API/DB/UIUX/TASK 无需回写旧 PRD/MOD，以 `变更来源: CR-...`、CR 新增文档清单、追溯矩阵与 `docs/tasks/task-list.md` 纳入整体追溯）；冲突或已实现变更新建替代版本（新文件名保留编号段+原文档原样归档到 `docs/.archive/YYYYMMDD/原相对路径`+`version`/`原文档版本`/`变更来源`/`替代文档`+`change-map` 沿用/新增/修改/废止标注表），PRD/MOD/FEAT 同等适用。归档文档单独加载（不参与活动索引/矩阵/评审），`LINEAGE-ARCHIVE-TRACE` 校验；`docpack` 支持旧 TASK §2 原定位解析归档旧版本切片；CR `目标文档` 允许命中归档编号。
- 人类可读任务清单：新增 `TASKLIST` 模板与活文档 `docs/tasks/task-list.md`（全部有效 AC 开发/测试状态、进度总览、自下而上任务索引 TASK→AC→FR→FEAT→MOD），`TASKLIST-CONSISTENCY` 校验覆盖/状态/计数/双向索引与真实 DELIVERY/TC/TR 证据（共享 AC 多任务按已交付事实要求 `开发完成/开发中`）；G3/G5（`--task`）/G6 阶段门禁要求 TASKLIST 存在、lint 且完成任务/全部 AC 测试通过/不适用。
- 拆分粒度与多服务映射：`sdlc-to-requirements`/`sdlc-to-tech-design`/`sdlc-to-tasks`、模板 §1/§5 文案及相关规范补充 PRD 按业务域/产品线、MOD 按业务能力/限界上下文（只归一个 PRD）、FEAT 可独立验收（约 ≤15–20 条 AC、只属一个 MOD）、微服务部署单元由 TD/ADR 映射 1..N 个 MOD 且每服务数据主权、TASK 垂直切片通常单服务/部署单元/模块 write_scope 与跨服务 `blocked_by`/集成验证指引。
- 门禁按领域拆分并显著瘦身：共 24 个 TS 源文件、6,948 行；登记且引擎发射规则 38 条，覆盖模板/占位/可读性、编号一致性、AC 可测、需求分层、API/OpenAPI、DB 逻辑删除、安全扫描、TASK 切片、追溯/JUnit、定稿归档链、任务清单一致性、阶段检查与审查结果。
- 轻量自动独立 Critic：`review pack` 输出目标哈希与 6 维审查材料，`review submit` 校验 `critic-report/v1`、目标哈希与阻断 findings，并记录 `critic-result/v1` 供 G5 阶段检查。
- 安装器与 kit 加固：`install.ps1` / `install-kit.ps1` 统一 UTF-8 输出与 `-Json`，安装记录含版本、文件哈希与 `sourceCommit`，kit 支持 init/check/upgrade、冲突备份与 living/seed/managed 自定义保留；kit 契约镜像、dist bundle 与 kit bundle 校验一致，移除参考文档目录与旧流程资产。
- 测试与验证改为行为导向：5 个测试文件覆盖 CLI 参数、lint 规则正反例、docpack/trace/review、G0–G8 端到端单人/多 Agent 流程与源码健康；`verify-all` 聚合成静态一致性、类型检查、行为测试与 0→1 示例。

### 验证结果

- `node tools/codegen/generate.mjs --check`：41 个生成产物（22 份模板 + README + 16 份 SKILL + 版本元数据）零漂移；`node tools/codegen/check-consistency.mjs`：0 违规。
- `node tools/gate/scripts/build.mjs`：自包含 bundle 生成（`sdlc-gate.cjs` 975,729 字节）；`verify-dist-src`、`verify-supply-chain`（10/10）与 `verify-kit.ps1` 通过。
- `cd tools/gate && npx tsc --noEmit` exit 0；`node --test --test-concurrency=1 test/*.test.mjs`：60/60 通过（约 79s，新增 `lineage-tasklist.test.mjs`）。
- `node scripts/verify-all.mjs --full`：11/11 步通过，含 typecheck、60 项测试与 0→1 demo 22 项断言全通过。
- `pwsh -NoProfile -File scripts/test-pack.ps1`：12/12 通过；`node examples/0to1-demo/run-demo.mjs`：22 项断言通过（约 5s）。
- `node scripts/check-docs.mjs`：活动文档 11 份、链接 40 个与仓库路径引用 152 个，阻断 0。

### 剩余风险

- v4.0 为不兼容重构：旧版项目需重装技能包并按 v4 模板重建/归档文档，不提供自动迁移或向下兼容。
- 文档与实现的语义正确性仍依赖自动独立 Critic 与人工判断；机器门禁只验证可机检的结构、一致性、可追溯性与证据格式。
- JUnit XML 等本地证据验证结构、测试通过与 AC/TC 映射，不构成运行环境或执行过程的密码学证明；自动 Critic 需宿主提供只读新上下文子会话（不支持时由人类在独立会话执行）。
