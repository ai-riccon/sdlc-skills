---
name: sdlc-to-tasks
description: 把已生效需求/设计拆成原子 TASK：定义 write_scope、§2 需读章节并用 docpack 生成上游切片生成区。拆任务/构建或刷新任务包时触发；不编码。
version: "3.0.0"
---

# 任务包拆解与生成区构建（TASK）

> pack 3.0.0/kit 3.0.0/模板 v2.1；硬约束见 `contracts/` 与 `sdlc-gate`。

## 1. 触发与不触发边界

- 触发：从已生效 FEAT/TD/API/DB 拆 TASK；运行 `docpack build/refresh/verify`；定义 write_scope 与完成判据。
- 不触发：上游未生效时直接放行正式编码（`TASK-UPSTREAM-NOT-EFFECTIVE` 拦截）；手改生成区或替上游改 AC。

## 2. 角色与上下游职责边界

- 主责：负责任务粒度、§2 引用与章节声明、write_scope 与开发任务清单
- 启动授权：仅 R6 可执行；权限唯一事实源 `contracts/roles/permissions.json`，越权由 `context build` 拒绝并零写盘。
- 上游：已生效 FEAT/MOD/PRD 及必要 TD/API/DB
- 下游：sdlc-implement 与 sdlc-test-driven-development
- 红线：禁手改 `SDLC:GENERATED` 生成区；禁把上游快照表行当 TASK 自定义编号；禁声明无关上游
- 状态：只写 `draft`（`in_review` 由评审工具写；`reviewed` 仅 TC/BUG 经 `review-card-sign` 写）；禁手写 effective/reviewed、代签、改摘要行。

## 3. 上下文装配（唯一入口）

项目根执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-tasks --role R6 --actor <actor-id> --feature <FEAT编号>
```

- 新建用 `--feature <FEAT编号>`/省略（仓库尚无该 TASK 时勿传 `--task`，仅修订已有 TASK 才传）；先起草保存 TASK 文件再 `docpack build/verify --path <TASK 路径>`；`--allow-draft-upstream` 仅限测试沙箱，正式门禁强制上游生效。
- **必读 references**：`references/domain-guide.md`、`references/grilling-questions.md`（先读相关章节）。
- P0 全注入；非 P0 按相关性在 1200 token 内裁剪（`--max-tokens` 调，省略见 `omittedNonP0Ids`）。

**执行前门禁（不通过仅报阻断原因与待澄清问题，不写文件）**：
- **意图范围**：不明先只读排查，唯一可推断时列依据并**经用户确认才写**；多候选或无法推断即停，**不明确不写文件**。
- **冲突阶段**：核对编号/路径/状态/归属与上游生效；已生效目标先判阶段（开发前/开发中/验收后），矛盾即停；下游不改上游，变更走 CR。
- **规范上下文**：先读 `docs/standards/AGENTS.md` 与必读 `references/`，核对上游生效；不足/未生效即停列缺口，**禁编造/推测**。
- **澄清前置（内联）**：按 sdlc-grilling 与 `references/grilling-questions.md` 分轮澄清给推荐结论，确认后写；无需先启动 sdlc-grilling，未决项记开放问题。

## 4. 产出契约与模板入口

模板在 `docs/00-governance/templates/`（Codegen 生成，禁手改）：

- TASK：`task-pack-template.md`（`^[a-z0-9][a-z0-9-]*task-[a-z0-9-]+\.md$`；docs/tasks/；必填：所属特性、所属模块）

**硬约束要点**：
- 固定 10 H2（无「例外登记」）：任务说明、引用区、生成区（工具写入禁手改）、开发任务清单、实现约束、自测要求、依赖与风险、完成判据、开放问题、变更记录；无版本摘要行。
- `write_scope` 双声明一致非空；`exec` 按它拦截越界写（`EXEC-SCOPE-GATE`）。
- 按可独立验证的垂直闭环切片（前后端/DB 同场景贯通）；`blocked_by` 声明须先完成实现的 TASK 编号（空 `[]` 可开工），未满足由 `exec preflight` 报 `EXEC-TASK-BLOCKED`。
- §2 `task-refs`「需读章节」只写选择器（`§7`、`§4, §6`、`7-9`、`全文`），勿写中文标题；强制 **ctx 行声明 == §2 声明 == 生成快照章节集合**（`TASK-SLICE-SET-MATCH`）。
- 切片哈希只校验被引用 `slice_sha256`：未引用章节改动或 CRLF 差异不误报，被引切片改动须 `docpack refresh`。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs docpack build --path <TASK 路径>
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --path <TASK 路径>
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TASK 路径>
```

- **退出码**：0 通过；1 规则违规；2 环境/参数/版本锁（INSTALL-VERSION-LOCK 升 kit）或未知参数；3 待后续动作。
- **执行后自检与规范 review（必做）**：记录命令/退出码/证据等级；对照规范/模板/references 逐项判定「符合/不适用/存在例外」+条款号+证据；「必须」不符先修正，否则登记例外并停交接；未执行禁写通过。
- **改动清单与漂移检查（必做）**：列出增删改文件与摘要，核对落实/位置/无冲突重复遗漏及文档/脚本/版本/测试/引用一致；涉 Git/发布核对工作区/提交/远端；漂移如实说明并处理，未处理停交接，**不得称已完成**。
- **交付**：状态、改动清单与漂移结论、自检退出码、评审要点、待确认项、下一步（签发型→approve；非签发型→§6 签终审卡）；不得改 effective/代签/改评审结论。

隔离评审、整改与真人签发见 §6（仅 TASK 走 approve，其他类型拒绝且零写盘）。

## 6. 独立评审

1. `review-self --file <路径> --role <角色> --actor <作者>`：自检，不替代独立评审。
2. `review-prepare --file <路径> --skill sdlc-to-tasks --role <角色> --actor <作者> --run <本技能租约>`：runner 验证通过才派发，否则停下交人类按 `.sdlc/reviews/<code>/prompt-rN.md`。
3. `review-submit --file <路径> --report <结果> --role <评审角色> --actor <派发人>`：不通过按 findings 整改；3 轮 `REVIEW-ROUND-LIMIT` 升级 R2/R10；目标变更 `REVIEW-RESULT-STALE`。
4. accept 后 `review-card` 生成终审卡，非作者授权人类 `approve`（双签为组织可选，非机器强制）。
