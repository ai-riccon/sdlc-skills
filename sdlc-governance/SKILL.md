---
name: sdlc-governance
description: 维护追溯矩阵、角色词典与例外治理，组织隔离 Critic 评审并输出质量度量看板（不代写业务规格内容）。当用户要求检查追溯矩阵、审计评审独立性、统计 self-review 占比或算 EDD 时触发。
version: "2.0.0"
---

# SDLC 治理与追溯（sdlc-governance）

> 契约生成 pack 2.0.0/kit 2.0.0/模板 v2.0；硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：全库追溯矩阵 17 项检查、孤立/幽灵编号排查；组织独立评审（review-pack / review-submit）；owners.yaml 登记审计、CR/BUG 归因闭环与质量度量。
- 不触发：代写某份 PRD/API/DB 正文（交对应领域技能）；替真人签发或批准 CR 结论。

## 2. 角色与上下游职责边界

- 主责：维护追溯图、角色与评审纪律，组织独立 Critic 与度量
- 上游：全量受管文档受管字段、`.sdlc/owners.yaml`、角色登记表
- 下游：全体 SDLC 技能与项目负责人
- 红线：追溯只认 frontmatter 与受管表格字段，正文备注提及编号不算追溯；禁把活文档口头“是”当证据
- 状态：只写 `draft`（`in_review` 由 `review-submit` 写入）；禁手写 `effective`、代签、改头部摘要行。

## 3. 上下文装配（唯一入口）

项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-governance
```

- 下方 `context build` 装配治理评审语义规则与机器规则索引；可用 `--tags security,traceability` 聚焦专题。
- **必读 references**：`references/governance-guide.md`（先读相关章节）。
- P0 全注入；非 P0 按相关性在 1200 token 内裁剪（`--max-tokens` 调，省略见 `omittedNonP0Ids`）。

**执行前门禁（任一不通过仅报阻断原因与待澄清问题，不写文件）**：
- **意图范围**：操作/目标/范围不明先只读排查，唯一可推断时列依据并**请用户确认后才写**；多候选或无法推断即停；**不明确不写文件**。
- **冲突阶段**：核对编号/路径/状态/归属与上游生效；已生效目标先判阶段（开发前/开发中/验收后），矛盾即停，不默认开发前；下游不改上游，变更走 CR。
- **规范上下文**：先读 `docs/standards/AGENTS.md` 与必读 `references/`，确认初始化并核对上游；不足或上游未生效即停列缺口，**禁编造/推测**。

## 4. 产出契约与模板入口

- 不直接产出受管业务规格文档；评审报告由 `review-submit` 自动生成。角色登记：`.sdlc/roles.yaml`，签发白名单：`.sdlc/owners.yaml`。

**硬约束要点**：
- 追溯矩阵 `docs/00-governance/traceability-matrix.md` 固定 16 列（末列「证据」）、锚点 `traceability-main`、17 项检查精确匹配且结论只能「是/不适用」。
- `REVIEW` 报告由 `review-submit` 工具生成（`review_mode` 为 `independent` 或 `self-review`），禁止手拼独立评审报告。
- 度量用 `sdlc-gate metrics`：基线 `--freeze-baseline` 冻结后哈希防篡改（篡改 exit 3）；区分 `dataSource`（`synthetic`/`pilot`/`measured`）；FR 数 <200 必须报告 Wilson 95% CI 上限且声明未达统计显著，严禁宣称已实测 100 倍。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --all --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs metrics --input .sdlc/metrics-input.json --out docs/00-governance/quality-metrics.md --write
```

- **退出码**：0 通过；1 规则违规；2 环境/参数/版本锁（`INSTALL-VERSION-LOCK` 升 kit）或未知参数；3 待后续动作（迁移确认等）。
- **执行后自检与规范 review（必做）**：跑完门禁，记录命令/退出码/证据等级（实测/推断/猜测）；对照开工前规范条款、模板与 `references/` 清单逐项判定「符合/不适用/存在例外」+条款号+证据；「必须」不符先修正，否则例外登记并停交接；未执行禁写通过。
- **改动清单与漂移检查（必做）**：列出新增/修改/删除文件及摘要，核对已落实、位置正确、无冲突/重复/遗漏，文档/脚本/版本/测试/引用一致；涉 Git/发布核对工作区/提交/远端；漂移如实说明并处理，未处理列待处理并停交接，**不得称已完成**。
- **交付**：状态动作、改动清单与漂移结论、自检退出码、评审要点、待确认项、下一步（独立评审→真人 `approve`）；不得改 `effective`/代签/改评审结论。

隔离 Critic 与真人签发（唯一链；仅  适用，其他类型拒绝且零写盘）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs review-pack --file <文档路径> --mode independent --reviewer <独立模型标识>
node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <文档路径> --report <critic-result.json>
node docs/00-governance/scripts/sdlc-gate.cjs approve --file <文档路径> --signer <.sdlc/owners.yaml登记的姓名或id>
```

- Critic（独立只读产出 critic-result.json）：`verdict` 为 pass/fail/unknown（unknown 阻断）；`review-submit` 重算：P0 fail/unknown 或无效例外 P1 fail→不通过，仅有效例外 P1 fail→有条件通过，全 pass→通过；Rubric 全覆盖 context `rubric_ids` 与 SEM-ROLE-REGISTRY。
- 禁作者 `self-review` 冒充 `independent`；`approve` 校验真人白名单（非角色码/非作者）、门禁 0 error、报告与正文哈希绑定后写 `approval`。
- 生效后改正文报 `GATE-EFFECTIVE-TAMPERED`；上游变更报 `UPSTREAM-STALE`，走 CR/重评重签。
