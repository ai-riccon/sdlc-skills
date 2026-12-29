# AI-native SDLC 优化实施方案（2026-12-29）

> 依据：`The AI-native SDLC playbook` 评审结论。目标是在不破坏 v4 单一模式、结果正确性优先、无角色/签批/流程状态机的前提下，把 `sdlc-skills` 从“咨询式 skill + 事后门禁”升级为“执行期确定性护栏 + 证据绑定 + 行为评测 + 维护闭环”。

## 1. 范围与约束

### 1.1 交付目标

1. **证据绑定与确定性写域校验**：G5 审查记录绑定代码 diff、计划、JUnit 哈希；`write_scope`/`doc_scope`、受保护路径、计划偏差可机器校验。
2. **执行期护栏（OpenCode 优先接入）**：提供 OpenCode 项目级插件 `.opencode/plugins/sdlc-guard.js`（V2 插件 API：`ctx.tool.hook("execute.before")` / `ctx.shell.hook("create.before")` 等）与 `.opencode/opencode.json` 权限 seed、`adapters/opencode/` 接入说明；阻断受保护路径、越界写、修复期篡改既有测试、凭据读取与高风险命令；宿主无关核心不受影响。Claude Code hooks 作为后续可选适配，不在本轮优先范围。
3. **Plan-first 实现计划**：`.sdlc/plans/<TASK>.json` 文件级计划（文件、步骤、风险/回滚、验证命令与期望结果），实现前由人类确认；G5 校验计划与 diff 一致性。
4. **Agent 配置持续评测**：`evals/` 提供语料、可执行 runner（无模型 self-test + 可选外部 Agent 命令）、阈值门禁与报告；CI 可运行。
5. **上下文经济**：技能不再强制整份读取规范，改为按 `docs/standards/AGENTS.md` 映射按任务类型/章节加载；压缩 kit `AGENTS.md` 托管块；新增精炼 `CLAUDE.md` 项目记忆模板。
6. **PR 评审闭环**：kit seed `REVIEW.md`、PR/CI 模板、Critic 不报告边界；`review pack --files` 支持变更集批量审查并写入每文档哈希记录。
7. **并行调度安全**：`TASKLIST-CONSISTENCY` 校验同执行顺序任务 `write_scope`/`doc_scope` 不重叠；适配/worktree 运行约定。
8. **维护闭环与轻量入口**：意向模板（intent）、事件/缺陷改进项承接指引、周期扫描/triage 记录模板、小修复快车道（不降低 TDD/Critic/门禁）。
9. **发布与 CI 模板**：kit seed GitHub/GitLab gate workflow、回滚演练证据字段、环境分层与生产动作边界说明。
10. **轻量结果观测**：新增 `report` 命令，从 `.sdlc/reviews` 与 TASK/docpack 聚合首轮通过率、轮次、finding 分布、TASK 体积与证据覆盖；不引入审批/角色/流程状态机。
11. **试点全流程验证**：在独立试点项目通过真实新会话逐阶段执行全部技能，验收不通过即回滚并由 subagent 修复 sdlc-skills 后重跑；记录全部真实结果。

### 1.2 兼容与版本决策

- **版本保持** `4.0.0` / `templateVersion: v4.0`：不新增 23 类受管文档、不修改任何既有模板 H2 与必填表列；新增能力以可选 seed、CLI 参数/命令、证据字段与模板补充说明形式落地，避免存量受管文档基线失效。
- **既有 TASK 兼容**：`slice_focus` 行为不变；新增计划文件 `.sdlc/plans/*.json` 只要求新交付的 DELIVERY 具备。
- **既有 G5 审查记录**：新证据绑定要求适用于 DELIVERY；测试/示例夹具按新规则生成。旧记录若缺失 evidence 字段需重新 `review pack/submit`（将在 CHANGELOG 说明）。
- **CLI 扩展**：`review pack|submit` 增加 `--files` 批量模式；新增 `report` 命令（保留命令从 7 组扩展为 8 组），所有未知命令/参数保持 fail-closed。
- **不新增受管文档类型**：新增模板/指引放在 `docs/00-governance/plans/`、`docs/00-governance/seed/`、`.claude/`、kit 根 seed 等非受治目录，避免 `LINT-TYPE-UNRECOGNIZED`。

## 2. 关键接口设计

### 2.1 `.sdlc/plans/<TASK-code>.json`（task-plan/v1）

```json
{
  "schema_version": "task-plan/v1",
  "task": "TASK-AUTH-02-01",
  "mode": "feature",
  "files": ["src/main/java/auth/CardFreezeHandler.java", "src/test/java/auth/CardFreezeHandlerTest.java"],
  "steps": ["写失败测试并确认红", "实现最小代码至绿", "运行 JUnit 与门禁"],
  "risks": [{"risk": "并发冻结竞态", "mitigation": "唯一约束+事务", "rollback": "回退提交"}],
  "verification": [{"command": "mvn -q test", "expected": "全部测试通过", "evidence": ".sdlc/evidence/junit.xml"}]
}
```

- `mode`: `feature` | `bugfix`；`bugfix` 时 guard 默认禁止修改已存在测试文件（只允许计划中 `new_test_files` 指定的新文件）。
- 文件路径必须被 TASK `write_scope` 覆盖（文档/证据/任务清单除外）；G5 实际代码改动文件必须在计划 `files` 内，额外文件需在 DELIVERY §3 登记偏差。
- 计划内容参与 evidence hash；审查后修改计划使审查记录失效。

### 2.2 G5 evidence 绑定

- `review pack` 对 DELIVERY 自动收集 `delivery_evidence`：
  - git 可用时：`base_commit`、`changed_files`（含工作区/未跟踪）、代码文件哈希、JUnit XML 哈希、`plan_hash`；
  - 非 git 回退：DELIVERY `提交范围` + 计划 `files` + 证据文件哈希（`mode: "declared"`）。
  - `evidence_hash` = 规范化 JSON 的 sha256；写入审查材料与 `report_template.evidence_hash`。
- `review submit` 校验 `report.evidence_hash === 当前 evidence_hash`；记录 `.sdlc/reviews/*.json` 保存 `evidence`、`evidence_hash`、`provenance`（pack/kit/template 版本、gate bundle sha256、node 版本、时间）。
- `stage-check G5 --task <TASK>` 校验：
  1. evidence 当前哈希与记录一致（否则 `G5-EVIDENCE-STALE`）；
  2. 改动文件均在 `write_scope`/`doc_scope` + 允许的 `.sdlc/evidence|plans|reviews` 内，且不触碰 kit 受保护路径（否则 `TASK-SCOPE-DIFF`）；
  3. `.sdlc/plans/<task>.json` 存在且合法（否则 `TASK-PLAN-MISSING`），改动与计划一致或偏差已登记（否则 `TASK-PLAN-MISMATCH`）。
- 所有 checklist/证据/测试夹具在 G5 使用真实 JUnit 与计划文件。

### 2.3 批量 Critic（review bundle）

- `review pack --files <doc1,doc2,...>`：输出 `bundle_hash`（各目标 relPath+target_hash 规范排序后的 sha256）、`targets[]`、共同维度/说明、`critic-report-bundle/v1` 报告模板。
- `review submit --files <doc1,doc2,...> --report <bundle-report.json>`：校验 bundle_hash、各 target_hash、finding 的 `target` 归属与 schema；按目标写入既有 `.sdlc/reviews/<hash16>.json`（保留单文档格式，供 `stage-check` 逐文档覆盖校验）；存在阻断则 exit 1 并记录阻断。
- 复检继续使用单文档 `review pack --recheck --file <doc>`（读取该文档记录中的阻断 findings）。

### 2.4 `report` 命令

`node docs/00-governance/scripts/sdlc-gate.cjs report [--repo-root <dir>] [--json]`

- 只读聚合：`.sdlc/reviews/*.json`（审查数、通过/阻断、attempts 分布、finding 维度/严重度）、TASK 生成区体积（复用 docpack 计算字节统计）、DELIVERY/证据/计划覆盖、CR/TR/BUG 计数（来自受管文档索引）。
- 输出同时含 `ok`、`exitCode: 0`、`summary`；不新增规则/阻断，不写文件。

### 2.5 Guard hooks（OpenCode 优先接入）

- OpenCode 项目级插件 seed：`.opencode/plugins/sdlc-guard.js`，零第三方依赖，默认导出 `{ id, setup(ctx), server(...) }`：
  - V2 主路径：`ctx.tool.hook("execute.before", event => ...)` 检查工具调用（`read`/`write`/`edit`/`patch`/`glob`/`grep` 等），违规时 `throw new Error("reason")` 阻断并把原因反馈给模型；`ctx.shell.hook("create.before", event => ...)` 检查 `event.command`/`event.cwd` 危险命令；如 `ctx.permission.hook` 可用则对敏感动作设 `effect="deny"`+`message` 作为第二道防线。
  - 兼容：同一默认导出提供 V1 `server()` 的 `tool.execute.before` 兜底，以兼容不同 OpenCode 版本；以 OpenCode 官方 V2 插件文档（https://opencode.ai/docs/build/plugins/server）为准，不引入外部依赖。
  - 默认策略 + 可选 `.sdlc/guard-policy.json`：受保护路径（`docs/00-governance/templates/`、`docs/00-governance/scripts/`、`contracts/`、`.sdlc/reviews/`、`.sdlc/evidence/`、`docs/.archive/`）、敏感文件读取（`.env*` 除 `.env.example`、`secrets/**`、`*.pem/*.key/*.p12/*.pfx`）、危险 shell 模式（`git push --force*`、`git reset --hard*`、`rm -rf /`、`DROP DATABASE` 等）、TASK §3 生成区被 edit/write 篡改、越界写（读取 `.sdlc/active-task.json` + `.sdlc/plans/<TASK>.json`，仅允许计划/`write_scope`/`doc_scope`/受控 `.sdlc` 目录）、`mode=bugfix` 保护既有测试文件（仅允许计划 `new_test_files` 中尚不存在的新测试）。
  - `sdlc-implement` 开始任务时写 `.sdlc/active-task.json`（`task` + `plan` 路径），完成/失败后清理；guard 无 active-task 时只执行全局保护（不误阻断正常编辑）。
- OpenCode 权限 seed：`.opencode/opencode.json` 配置 `permissions`（默认 allow，deny 敏感读取/受保护路径编辑/危险 shell；保留 `.env.example` allow），与插件形成双层护栏；不写审批流/角色/流程状态机。
- `adapters/opencode/README.md`：说明 `.opencode/plugins/` 自动发现、插件 API（V2 hook 名称与阻断方式）、guard 策略配置、权限规则、如何实测验证；`adapters/README.md` 同步 OpenCode 为 hooks 首选接入。

## 3. 工作流与 Goal 划分

| Goal | 内容 | 主要文件范围 | 验收标准 |
|---|---|---|---|
| G1 | 证据绑定、plan/scope G5、批量 Critic、新增规则 | `tools/gate/src/review.ts`、`stage.ts`、`cli.ts`、新增 `evidence.ts`、`contracts/rules.json`、相关测试与夹具 | 单测/集成覆盖正负例；G5 旧夹具升级；`review --files` 可批量写记录 |
| G2 | OpenCode guard 插件 + 权限 seed + 适配资产 + CI/维护 seed | `.opencode/plugins/sdlc-guard.js`、`.opencode/opencode.json`、`adapters/opencode/*`、kit seed 模板（intent/scan-triage/CI）、guard 测试 | 模拟 OpenCode V2 hook 正负例通过；kit init 带入插件/权限 seed；不引入审批/角色 |
| G3 | 上下文经济 + skill/template 文案 + 项目记忆 | `tools/codegen/lib/skills-md.mjs`、`templates.mjs`、`contracts/docs/section-specs.json`（不改 H2/必填列）、kit `AGENTS.md`、`CLAUDE.md`/`REVIEW.md` seed、`source-health.test.mjs` | 16 技能 <8192B；AGENTS 托管块显著缩短；零漂移；文档同步 |
| G4 | Evals harness + 语料 + CI 集成 | `evals/`、`scripts/verify-all.mjs`、`docs/README.md`/`.gitignore` | `--self-test` 通过；可选 `--agent-cmd` 真实运行框架可用；CI 可执行 |
| G5 | Gate CLI 集成（report/tasklist overlap）+ 测试/文档更新 | `tools/gate/src/cli.ts`、新增 `report.ts`、`rules/tasklist.ts`、相关测试与 docs | 8 组命令文档/测试一致；并行写域重叠负例被拦截；report 输出可核对 |
| G6 | 全仓文档/契约/模板同步与整体验证 | `README.md`、`docs/*`、`CHANGELOG.md`、`sdlc-install/assets/kit/*` 等 | `sync-kit-contracts`/`generate --check`/`verify-all --full`/`test-pack.ps1` 全绿 |
| G7 | 试点项目全流程真实执行、验收、缺陷回滚修复与重跑 | `D:\Development\sdlc-pilot`（独立仓库），缺陷修复回 `sdlc-skills` | 逐阶段验收记录 + Critic/门禁真实退出码 + 缺陷修复闭环 + 最终全绿 |

执行顺序：G1–G4 并行（文件范围隔离）→ 验收/整合 → G5 → G6 → 本地安装与 G7 试点迭代 → 最终全量回归与交付说明。

## 4. 验收门禁

1. `node tools/codegen/generate.mjs --check` 零漂移。
2. `node scripts/sync-kit-contracts.mjs`（及 `--check`）一致。
3. `node scripts/check-rule-registry.mjs` 通过（新增规则全登记）。
4. `node tools/gate/scripts/build.mjs` 后 `node scripts/verify-all.mjs --full` 全通过。
5. `node scripts/check-docs.mjs` 通过。
6. `pwsh -NoProfile -File scripts/test-pack.ps1` 12/12 通过。
7. 试点项目从 G0 到 G8 真实执行：每阶段 gate 退出码 0、Critic 记录存在、无跳过/伪造证据；记录试点日志与修复迭代。
8. 最终 `git diff --check`、工作区状态、文档/版本一致性检查通过。

## 5. 试点验证协议（G7）

- 试点仓库：`D:\Development\sdlc-pilot`（独立 git 仓库，业务域：轻量“个人书签管理”应用，覆盖需求/设计/API/DB/UIUX/测试/代码/TDD/发布/运维/CR/治理全链路）。
- 人类角色模拟：由 leader 作为人类负责人创建/派发**新的子会话**执行每个技能任务；作者会话负责技能产出与门禁，独立 Critic 会话必须使用全新会话/上下文。
- 验收：leader 在每个任务后独立执行 `docpack verify`、`lint`、`trace`、`stage-check`、`review` 检查及抽查文档/代码；不通过则回滚该任务提交，判断是 sdlc-skills 缺陷还是会话执行偏差：
  - sdlc-skills 缺陷：派 subagent 修复并过我方验收；
  - 会话执行偏差：丢弃当前会话结果，用新会话按技能重跑。
- 记录：维护试点执行日志（命令、退出码、Critic 记录、缺陷、修复 commit、重跑结果），最终汇总到交付说明。
