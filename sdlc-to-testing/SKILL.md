---
name: sdlc-to-testing
description: 编写测试计划（TP）与测试用例（TC），把用例精确绑定 FR/AC/接口项编号，覆盖正向、边界、异常与权限场景。当用户要求写测试计划或用例时触发。
version: "3.0.0"
---

# 测试计划与用例设计（TP / TC）

> pack 3.0.0/kit 3.0.0/模板 v2.1；硬约束见 `contracts/` 与 `sdlc-gate`。

## 1. 触发与不触发边界

- 触发：编写 TP / TC 测试设计文档；为 AC 设计正向/反向/边界用例；制定准入准出与数据准备方案。
- 不触发：执行测试出报告（用 sdlc-test-execution）；降低需求 AC 标准以迁就实现（禁止）。

## 2. 角色与上下游职责边界

- 主责：设计可机器核对关联 AC 的测试用例集
- 启动授权：仅 R7 可执行；权限唯一事实源 `contracts/roles/permissions.json`，越权由 `context build` 拒绝并零写盘。
- 上游：已生效 FEAT（FR/AC）与 TD/API 契约
- 下游：sdlc-test-execution（按 TC 执行）
- 红线：禁编不存在 AC 当覆盖证据（`TRACE-GRAPH-FIELDS-ONLY`）；禁只测正常路径
- 状态：只写 `draft`（`in_review` 由评审工具写；`reviewed` 仅 TC/BUG 经 `review-card-sign` 写）；禁手写 effective/reviewed、代签、改摘要行。

## 3. 上下文装配（唯一入口）

项目根执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-testing --role R7 --actor <actor-id> --output <tp|tc>
```

- 运行 `context build` 获取测试真实断言规则与上游验收标准切片。
- **必读 references**：`references/domain-guide.md`、`references/grilling-questions.md`（先读相关章节）。
- P0 全注入；非 P0 按相关性在 1200 token 内裁剪（`--max-tokens` 调，省略见 `omittedNonP0Ids`）。

**执行前门禁（不通过仅报阻断原因与待澄清问题，不写文件）**：
- **意图范围**：不明先只读排查，唯一可推断时列依据并**经用户确认才写**；多候选或无法推断即停，**不明确不写文件**。
- **冲突阶段**：核对编号/路径/状态/归属与上游生效；已生效目标先判阶段（开发前/开发中/验收后），矛盾即停；下游不改上游，变更走 CR。
- **规范上下文**：先读 `docs/standards/AGENTS.md` 与必读 `references/`，核对上游生效；不足/未生效即停列缺口，**禁编造/推测**。
- **澄清前置（内联）**：按 sdlc-grilling 与 `references/grilling-questions.md` 分轮澄清给推荐结论，确认后写；无需先启动 sdlc-grilling，未决项记开放问题。

## 4. 产出契约与模板入口

模板在 `docs/00-governance/templates/`（Codegen 生成，禁手改；落位 `docs/testing/`）：

- TP：`test-plan-template.md`（`^[a-z0-9]+-tp-\d{3}-[a-z0-9-]+\.md$`；必填：对应需求、被测版本）
- TC：`test-case-template.md`（`^[a-z0-9-]+test-cases\.md$|^[a-z0-9-]+tc-\d+.*\.md$|^[a-z0-9]+-tc-[a-z0-9-]+\.md$`；必填：特性、被测版本）

**硬约束要点**：
- 编号正则：TP `TP-[A-Z][A-Z0-9]{1,15}-\d{3}`、TC `TC-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{3}`。TC 表「用例编号」「关联验收标准」列由机器解析进追溯图；幽灵 AC 被 `TRACE-ORPHAN-MATRIX` 拦截。
- 每条核心 AC 有用例覆盖，含正常流、边界（阈值 ±1、空/超长）、无权限与并发冲突。
- 测试数据禁真实个人信息与真实密钥样式（`SEC-CRED-SCAN`）。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TP/TC 路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
```

- **退出码**：0 通过；1 规则违规；2 环境/参数/版本锁（INSTALL-VERSION-LOCK 升 kit）或未知参数；3 待后续动作。
- **执行后自检与规范 review（必做）**：记录命令/退出码/证据等级；对照规范/模板/references 逐项判定「符合/不适用/存在例外」+条款号+证据；「必须」不符先修正，否则登记例外并停交接；未执行禁写通过。
- **改动清单与漂移检查（必做）**：列出增删改文件与摘要，核对落实/位置/无冲突重复遗漏及文档/脚本/版本/测试/引用一致；涉 Git/发布核对工作区/提交/远端；漂移如实说明并处理，未处理停交接，**不得称已完成**。
- **交付**：状态、改动清单与漂移结论、自检退出码、评审要点、待确认项、下一步（签发型→approve；非签发型→§6 签终审卡）；不得改 effective/代签/改评审结论。

隔离评审、整改与真人签发见 §6（仅 TP 走 approve，其他类型拒绝且零写盘）。
- `TC` 不走 `approve`：编排评审 accept 后须非作者人类 `review-card → review-card-payload → 离线签名 → review-card-sign` 才锁定 `reviewed`（严格模式 G3/lint/docpack 校验签名链，永不 `effective`）；`review-pack`/`approve` 拒绝。

## 6. 独立评审

1. `review-self --file <路径> --role <角色> --actor <作者>`（仅 TP 走 approve）：自检，不替代独立评审。
2. `review-prepare --file <路径> --skill sdlc-to-testing --role <角色> --actor <作者> --run <本技能租约>`：runner 验证通过才派发，否则停下交人类按 `.sdlc/reviews/<code>/prompt-rN.md`。
3. `review-submit --file <路径> --report <结果> --role <评审角色> --actor <派发人>`：不通过按 findings 整改；3 轮 `REVIEW-ROUND-LIMIT` 升级 R2/R10；目标变更 `REVIEW-RESULT-STALE`。
4. `accept` 后 `review-card` 生成终审卡：签发型非作者人类 `approval-payload → 离线签名 → approve`；非签发型 `review-card-payload → 离线签名 → review-card-sign`（Agent 拒绝/零写盘；TC/BUG 签后写 `reviewed`）。
- `TC` 不走 `approve`：编排评审 accept 后须 `review-card → review-card-payload → 离线签名 → review-card-sign` 才锁 `reviewed`（严格模式 G3/lint/docpack 校验签名链）；`review-pack`/`approve` 拒绝。
