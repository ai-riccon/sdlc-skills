---
name: sdlc-to-tasks
description: 把已生效需求/设计拆成原子 TASK：定义 write_scope、§2 需读章节并用 docpack 生成上游切片生成区。拆任务/构建或刷新任务包时触发；不编码。
version: "2.0.0"
---

# 任务包拆解与生成区构建（TASK）

> 契约生成 pack 2.0.0/kit 2.0.0/模板 v2.0；硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：从已生效 FEAT/TD/API/DB 拆 TASK；运行 `docpack build/refresh/verify`；定义 write_scope 与完成判据。
- 不触发：上游未生效时直接放行正式编码（`TASK-UPSTREAM-NOT-EFFECTIVE` 拦截）；手改生成区或替上游改 AC。

## 2. 角色与上下游职责边界

- 主责：负责任务粒度、§2 引用与章节声明、write_scope 与开发任务清单
- 上游：已生效 FEAT/MOD/PRD 及必要 TD/API/DB
- 下游：sdlc-implement 与 sdlc-test-driven-development
- 红线：禁手改 `SDLC:GENERATED` 生成区；禁把上游快照表行当 TASK 自定义编号；禁声明无关上游
- 状态：只写 `draft`（`in_review` 由 `review-submit` 写入）；禁手写 `effective`、代签、改头部摘要行。

## 3. 上下文装配（唯一入口）

项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-tasks --task <TASK编号>
```

- `context build --task <TASK编号>` 或 `--feature <FEAT编号>` 获取任务边界与快照规则；`--allow-draft-upstream` 仅限测试沙箱，正式门禁强制上游生效。
- **必读 references**：`references/domain-guide.md`、`references/grilling-questions.md`（先读相关章节）。
- P0 全注入；非 P0 按相关性在 1200 token 内裁剪（`--max-tokens` 调，省略见 `omittedNonP0Ids`）。

**执行前门禁（任一不通过仅报阻断原因与待澄清问题，不写文件）**：
- **意图范围**：操作/目标/范围不明先只读排查，唯一可推断时列依据并**请用户确认后才写**；多候选或无法推断即停；**不明确不写文件**。
- **冲突阶段**：核对编号/路径/状态/归属与上游生效；已生效目标先判阶段（开发前/开发中/验收后），矛盾即停，不默认开发前；下游不改上游，变更走 CR。
- **规范上下文**：先读 `docs/standards/AGENTS.md` 与必读 `references/`，确认初始化并核对上游；不足或上游未生效即停列缺口，**禁编造/推测**。
- **澄清前置**：新建/实质修订前按 `sdlc-grilling` 与 `references/grilling-questions.md` 分轮澄清并给推荐结论，确认后才写；未决项记开放问题。

## 4. 产出契约与模板入口

模板在 `docs/00-governance/templates/`（Codegen 生成，禁手改）：

- TASK：`task-pack-template.md`（`^[a-z0-9][a-z0-9-]*task-[a-z0-9-]+\.md$`；docs/tasks/；必填：所属特性、所属模块）

**硬约束要点**：
- 固定 10 H2（无「例外登记」）：任务说明、引用区、生成区（工具写入禁手改）、开发任务清单、实现约束、自测要求、依赖与风险、完成判据、开放问题、变更记录；无版本摘要行。
- `write_scope` 双声明一致非空（frontmatter 数组 + `write-scope` 表）；`exec` 按它拦截越界写（`EXEC-SCOPE-GATE`）。
- §2 `task-refs`「需读章节」只写选择器（`§7`、`§4, §6`、`7-9`、`全文`），勿写中文标题；强制 **ctx 行声明 == §2 声明 == 生成快照章节集合**（`TASK-SLICE-SET-MATCH`）。
- 切片哈希只校验被引用 `slice_sha256`：未引用章节改动或 CRLF 差异不误报，被引切片改动须 `docpack refresh`。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs docpack build --path <TASK 路径>
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --path <TASK 路径>
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TASK 路径>
```

- **退出码**：0 通过；1 规则违规；2 环境/参数/版本锁（`INSTALL-VERSION-LOCK` 升 kit）或未知参数；3 待后续动作（迁移确认等）。
- **执行后自检与规范 review（必做）**：跑完门禁，记录命令/退出码/证据等级（实测/推断/猜测）；对照开工前规范条款、模板与 `references/` 清单逐项判定「符合/不适用/存在例外」+条款号+证据；「必须」不符先修正，否则例外登记并停交接；未执行禁写通过。
- **改动清单与漂移检查（必做）**：列出新增/修改/删除文件及摘要，核对已落实、位置正确、无冲突/重复/遗漏，文档/脚本/版本/测试/引用一致；涉 Git/发布核对工作区/提交/远端；漂移如实说明并处理，未处理列待处理并停交接，**不得称已完成**。
- **交付**：状态动作、改动清单与漂移结论、自检退出码、评审要点、待确认项、下一步（独立评审→真人 `approve`）；不得改 `effective`/代签/改评审结论。

隔离 Critic 与真人签发（唯一链；仅 TASK 适用，其他类型拒绝且零写盘）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs review-pack --file <文档路径> --mode independent --reviewer <独立模型标识>
node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <文档路径> --report <critic-result.json>
node docs/00-governance/scripts/sdlc-gate.cjs approve --file <文档路径> --signer <.sdlc/owners.yaml登记的姓名或id>
```

- Critic（独立只读产出 critic-result.json）：`verdict` 为 pass/fail/unknown（unknown 阻断）；`review-submit` 重算：P0 fail/unknown 或无效例外 P1 fail→不通过，仅有效例外 P1 fail→有条件通过，全 pass→通过；Rubric 全覆盖 context `rubric_ids` 与 SEM-ROLE-REGISTRY。
- 禁作者 `self-review` 冒充 `independent`；`approve` 校验真人白名单（非角色码/非作者）、门禁 0 error、报告与正文哈希绑定后写 `approval`。
- 生效后改正文报 `GATE-EFFECTIVE-TAMPERED`；上游变更报 `UPSTREAM-STALE`，走 CR/重评重签。
