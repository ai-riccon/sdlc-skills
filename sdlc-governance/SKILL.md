---
name: sdlc-governance
description: 维护追溯矩阵、角色词典与例外治理，组织隔离 Critic 评审并输出质量度量看板（不代写业务规格内容）。当用户要求检查追溯矩阵、审计评审独立性、统计 self-review 占比或算 EDD 时触发。
version: "2.0.0"
---

# SDLC 治理与追溯（sdlc-governance）

> 契约生成（pack 2.0.0 / kit 2.0.0 / 模板 v2.0），硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：
  - 全库追溯矩阵 17 项检查、孤立/幽灵编号排查
  - 组织独立评审（review-pack / review-submit）
  - owners.yaml 登记审计、CR/BUG 归因闭环与质量度量
- 不触发：
  - 代写某份 PRD/API/DB 正文（交对应领域技能）
  - 替真人签发或批准 CR 结论

## 2. 角色与上下游职责边界

| 维度 | 边界约定 |
|---|---|
| 主责 | 维护追溯图、角色与评审纪律，组织独立 Critic 与度量 |
| 上游（只读） | 全量受管文档受管字段、`.sdlc/owners.yaml`、角色登记表 |
| 下游接收 | 全体 SDLC 技能与项目负责人 |
| 权限红线 | 追溯只认 frontmatter 与受管表格字段，正文备注提及编号不算追溯；禁把活文档口头“是”当证据 |
| 状态纪律 | 起草阶段只写 `draft`（`in_review` 由 `review-submit` 或评审流程写入）；禁手写 `effective`，禁代填评审或签发人，禁手改头部粗体摘要行。 |

## 3. 上下文装配（唯一入口）

在目标项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-governance
```

- 下方 `context build` 装配治理评审语义规则与机器规则索引；可用 `--tags security,traceability` 聚焦专题。
- 执行前先读 `docs/standards/AGENTS.md` 明确适用规范；意图或边界不清时停手上报，不自行豁免。
- P0 卡片 100% 覆盖注入；非 P0 按相关性在默认 1200 token（`--max-tokens` 可调）预算内裁剪，省略项见 `omittedNonP0Ids`。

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

- **退出码与版本锁**：0=通过；1=规则违规（按 rule_id 修复）；2=环境/参数/版本锁（`INSTALL-VERSION-LOCK` 须先升级 kit）或未知参数；3=需后续动作（迁移确认等）。
- **必做自检与披露**：逐项核对规范符合性（证据分实测/推断/猜测，未执行禁写通过）；交接列出全部改动文件清单并确认无漂移。

隔离 Critic 评审与真人签发（唯一合法生效链）：

```bash
# 适用 approve 生效链的类型：（CR/DELIVERY/TC/BUG/REVIEW 调本链会被拒绝且零写盘）
node docs/00-governance/scripts/sdlc-gate.cjs review-pack --file <文档路径> --mode independent --reviewer <独立模型标识>
# 未参与起草的独立 Critic 只读评审包（不含作者自辩段）输出 critic-result.json
node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <文档路径> --report <critic-result.json>
node docs/00-governance/scripts/sdlc-gate.cjs approve --file <文档路径> --signer <.sdlc/owners.yaml登记的姓名或id>
```

- Critic JSON：`verdict`∈pass/fail/unknown（unknown 阻断），`review-submit` 重算结论不信模型自报（任一 P0 fail/unknown 或无有效例外 P1 fail→不通过；仅有效例外 P1 fail→有条件通过；全 pass→通过）。Rubric 须全覆盖：SEM-FR-AC-SUFFICIENCY、SEM-AC-SCOPE-NO-CREEP、SEM-BR-CONSISTENCY-MATRIX、SEM-OPEN-ISSUE-HONESTY、SEM-API-MEANING、SEM-FEAT-DEP-DIRECTION 及 SEM-ROLE-REGISTRY。
- 禁止作者 `self-review` 冒充 `independent`；`approve` 七步校验真人白名单（非角色代码、非作者本人）、门禁 0 error、独立报告与正文哈希绑定后写入 `approval`。
- 生效后改动正文即报 `GATE-EFFECTIVE-TAMPERED`；直接上游实质变更触发下游 `UPSTREAM-STALE`，须走 CR/重评重签。
