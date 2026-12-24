---
name: sdlc-to-requirements
description: 按契约编写/修订 PRD、MOD、FEAT，保证不越技术层、角色已登记、FR/AC 可测可追溯。写需求/拆模块/写 AC 时触发；不写接口/表。
version: "2.0.0"
---

# 需求三件套编写（PRD / MOD / FEAT）

> 契约生成 pack 2.0.0/kit 2.0.0/模板 v2.0；硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：新建/修订 PRD、MOD、FEAT；补充 GBR/BR/FR/AC 与权限矩阵；把 sdlc-grilling 访谈结论落成正式需求。
- 不触发：写接口契约（用 sdlc-to-api）；写表 DDL/索引（用 sdlc-to-database）；拆开发任务（用 sdlc-to-tasks）。

## 2. 角色与上下游职责边界

- 主责：编写 L1 PRD → L2 MOD → L3 FEAT 与 GBR/BR/FR/AC 定义
- 上游：业务诉求、访谈结论、已生效上游需求（PRD→MOD→FEAT）
- 下游：sdlc-to-tech-design、sdlc-to-uiux、sdlc-to-tasks
- 红线：需求层禁写 SQL、`/v1/`、缓存 Key、字段类型/长度/超时、Service/Controller 类名（`REQ-LAYERING-AST`）
- 状态：只写 `draft`（`in_review` 由 `review-submit` 写入）；禁手写 `effective`、代签、改头部摘要行。

## 3. 上下文装配（唯一入口）

项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-requirements
```

- `context build` 获取需求 P0 与上游；写前按 `domain-guide.md` §2/§4 判粒度/阶段/多迭代；角色须登记。
- **必读 references**：`references/domain-guide.md`、`references/grilling-questions.md`（先读相关章节）。
- P0 全注入；非 P0 按相关性在 1200 token 内裁剪（`--max-tokens` 调，省略见 `omittedNonP0Ids`）。

**执行前门禁（任一不通过仅报阻断原因与待澄清问题，不写文件）**：
- **意图范围**：操作/目标/范围不明先只读排查，唯一可推断时列依据并**请用户确认后才写**；多候选或无法推断即停；**不明确不写文件**。
- **冲突阶段**：核对编号/路径/状态/归属与上游生效；已生效目标先判阶段（开发前/开发中/验收后），矛盾即停，不默认开发前；下游不改上游，变更走 CR。
- **规范上下文**：先读 `docs/standards/AGENTS.md` 与必读 `references/`，确认初始化并核对上游；不足或上游未生效即停列缺口，**禁编造/推测**。
- **澄清前置**：新建/实质修订前按 `sdlc-grilling` 与 `references/grilling-questions.md` 分轮澄清并给推荐结论，确认后才写；未决项记开放问题。

## 4. 产出契约与模板入口

模板在 `docs/00-governance/templates/`（Codegen 生成，禁手改；落位 `docs/requirements/`）：

- PRD：`requirement-outline-template.md`（`^prd-\d{3}-[a-z0-9-]+\.md$`；必填：需求负责人）
- MOD：`module-requirement-template.md`（`^[a-z0-9-]+-mod\.md$`；必填：所属总纲、需求负责人）
- FEAT：`feature-card-template.md`（`^[a-z0-9]+-feat-\d{2}-[a-z0-9-]+\.md$`；必填：所属模块、需求负责人）

**硬约束要点**：
- 编号与文件名按 `contracts/conventions/id-patterns.json` 且编号域一致（如 `prd-100-auth.md` ↔ `PRD-100`）。
- AC 可测（`LINT-AC-TESTABLE`）：前提/操作非空；预期禁模糊词（“正常”、“正确”、“符合预期”、“无异常”、“运行良好”、“友好提示”），写可观察状态/返回值；`对应 FR` 引用已定义 FR，每条 FR 至少 1 条 AC。
- H2 标题/顺序与模板一致；禁全 `—` 假行、`<...>` 与占位符。
- MOD `所属总纲` 指向有效 PRD；FEAT `所属模块` 指向域一致的 MOD（`MOD-AUTH` ↔ `FEAT-AUTH-...`）。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <PRD/MOD/FEAT 路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
```

- **退出码**：0 通过；1 规则违规；2 环境/参数/版本锁（`INSTALL-VERSION-LOCK` 升 kit）或未知参数；3 待后续动作（迁移确认等）。
- **执行后自检与规范 review（必做）**：跑完门禁，记录命令/退出码/证据等级（实测/推断/猜测）；对照开工前规范条款、模板与 `references/` 清单逐项判定「符合/不适用/存在例外」+条款号+证据；「必须」不符先修正，否则例外登记并停交接；未执行禁写通过。
- **改动清单与漂移检查（必做）**：列出新增/修改/删除文件及摘要，核对已落实、位置正确、无冲突/重复/遗漏，文档/脚本/版本/测试/引用一致；涉 Git/发布核对工作区/提交/远端；漂移如实说明并处理，未处理列待处理并停交接，**不得称已完成**。
- **交付**：状态动作、改动清单与漂移结论、自检退出码、评审要点、待确认项、下一步（独立评审→真人 `approve`）；不得改 `effective`/代签/改评审结论。

隔离 Critic 与真人签发（唯一链；仅 PRD / MOD / FEAT 适用，其他类型拒绝且零写盘）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs review-pack --file <文档路径> --mode independent --reviewer <独立模型标识>
node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <文档路径> --report <critic-result.json>
node docs/00-governance/scripts/sdlc-gate.cjs approve --file <文档路径> --signer <.sdlc/owners.yaml登记的姓名或id>
```

- Critic（独立只读产出 critic-result.json）：`verdict` 为 pass/fail/unknown（unknown 阻断）；`review-submit` 重算：P0 fail/unknown 或无效例外 P1 fail→不通过，仅有效例外 P1 fail→有条件通过，全 pass→通过；Rubric 全覆盖 context `rubric_ids` 与 SEM-ROLE-REGISTRY。
- 禁作者 `self-review` 冒充 `independent`；`approve` 校验真人白名单（非角色码/非作者）、门禁 0 error、报告与正文哈希绑定后写 `approval`。
- 生效后改正文报 `GATE-EFFECTIVE-TAMPERED`；上游变更报 `UPSTREAM-STALE`，走 CR/重评重签。
