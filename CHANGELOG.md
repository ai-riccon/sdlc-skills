# Changelog

本文件记录 `sdlc-skills` 技能包的版本变更。v4.0.0 为不兼容重构版本；v3 及更早版本历史已移除，请查看 Git 历史（`git log` / `git show`）。

## v4.0.0（2026-12-26）

结果正确性门禁最小核心版本（不兼容重构）。

### 破坏性变更

- 单一模式：取消最小团队、角色权限、签批/终审卡、交接与租约、例外与审计锚点、返工度量、试点推广与可读性试点等流程机制；不再生成相关配置、脚本或状态目录。
- CLI 仅保留 `version`、`lint`、`docpack`、`trace`、`stage-check`、`review pack|submit` 6 组命令；其余流程化命令删除后返回 exit 2 `GATE-ARGS-UNKNOWN`。
- 删除向下兼容能力与旧版迁移工具：旧参数别名、旧配置模板、旧包装脚本与迁移文档不再保留；`--version`/`-V` 仅作为 `version` 的普通别名。
- 版本升级为 `4.0.0` / `templateVersion: v4.0`；保留 21 类文档模板与 G0–G8 阶段产出，模板与技能清除流程字段。

### 修复与加固

- 契约单一事实源：`contracts/` 经 Codegen 生成 21 份模板、模板索引、16 份 `SKILL.md` 与版本元数据，`--check` 零漂移。
- 门禁按领域拆分并显著瘦身：共 21 个 TS 源文件、5,471 行（重构前 15,426 行，下降约 64.5%）；登记且引擎发射规则 35 条，覆盖模板/占位/可读性、编号一致性、AC 可测、需求分层、API/OpenAPI、DB 逻辑删除、安全扫描、TASK 切片、追溯/JUnit、阶段检查与审查结果。
- 轻量自动独立 Critic：`review pack` 输出目标哈希与 6 维审查材料，`review submit` 校验 `critic-report/v1`、目标哈希与阻断 findings，并记录 `critic-result/v1` 供 G5 阶段检查。
- 安装器与 kit 加固：`install.ps1` / `install-kit.ps1` 统一 UTF-8 输出与 `-Json`，安装记录含版本、文件哈希与 `sourceCommit`，kit 支持 init/check/upgrade、冲突备份与 living/seed/managed 自定义保留；kit 契约镜像、dist bundle 与 kit bundle 校验一致，移除参考文档目录与旧流程资产。
- 测试与验证改为行为导向：5 个测试文件覆盖 CLI 参数、lint 规则正反例、docpack/trace/review、G0–G8 端到端单人/多 Agent 流程与源码健康；`verify-all` 聚合成静态一致性、类型检查、行为测试与 0→1 示例。

### 验证结果

- `node tools/codegen/generate.mjs --check`：40 个生成产物零漂移；`node tools/codegen/check-consistency.mjs`：0 违规。
- `node tools/gate/scripts/build.mjs`：自包含 bundle 生成（`sdlc-gate.cjs` 911,465 字节）；`verify-dist-src`、`verify-supply-chain`（10/10）与 `verify-kit.ps1` 通过。
- `cd tools/gate && npx tsc --noEmit` exit 0；`node --test --test-concurrency=1 test/*.test.mjs`：45/45 通过（约 49s）。
- `node scripts/verify-all.mjs --full`：11/11 步通过（约 57s），含 45 项测试与 0→1 demo 22 项断言全通过。
- `pwsh -NoProfile -File scripts/test-pack.ps1`：12/12 通过（约 17s）；`node examples/0to1-demo/run-demo.mjs`：22 项断言通过（约 5s）。
- `node scripts/check-docs.mjs`：活动文档 11 份、链接 40 个与仓库路径引用 150 个，阻断 0。

### 剩余风险

- v4.0 为不兼容重构：旧版项目需重装技能包并按 v4 模板重建/归档文档，不提供自动迁移或向下兼容。
- 文档与实现的语义正确性仍依赖自动独立 Critic 与人工判断；机器门禁只验证可机检的结构、一致性、可追溯性与证据格式。
- JUnit XML 等本地证据验证结构、测试通过与 AC/TC 映射，不构成运行环境或执行过程的密码学证明；自动 Critic 需宿主提供只读新上下文子会话（不支持时由人类在独立会话执行）。
