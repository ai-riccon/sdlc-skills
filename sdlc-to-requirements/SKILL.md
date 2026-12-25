---
name: sdlc-to-requirements
description: 按契约编写/修订 PRD、MOD、FEAT，保证不越技术层、角色已登记、FR/AC 可测可追溯。写需求/拆模块/写 AC 时触发；不写接口/表。
version: "3.0.0"
---

# 需求三件套编写（PRD / MOD / FEAT）

> pack 3.0.0/kit 3.0.0/模板 v2.1；硬约束见 `contracts/` 与 `sdlc-gate`。

## 1. 触发与不触发边界

- 触发：新建/修订 PRD、MOD、FEAT；补充 GBR/BR/FR/AC 与权限矩阵；把 sdlc-grilling 访谈结论落成正式需求。
- 不触发：写接口契约（用 sdlc-to-api）；写表 DDL/索引（用 sdlc-to-database）；拆开发任务（用 sdlc-to-tasks）。

## 2. 角色与上下游职责边界

- 主责：编写 L1 PRD → L2 MOD → L3 FEAT 与 GBR/BR/FR/AC 定义
- 启动授权：仅 R1 可执行；权限唯一事实源 `contracts/roles/permissions.json`，越权由 `context build` 拒绝并零写盘。
- 上游：业务诉求、访谈结论、已生效上游需求（PRD→MOD→FEAT）
- 下游：sdlc-to-tech-design、sdlc-to-uiux、sdlc-to-tasks
- 红线：需求层禁写 SQL、`/v1/`、缓存 Key、字段类型/长度/超时、Service/Controller 类名（`REQ-LAYERING-AST`）
- 状态：只写 `draft`（`in_review` 由评审工具写；`reviewed` 仅 TC/BUG 经 `review-card-sign` 写）；禁手写 effective/reviewed、代签、改摘要行。

## 3. 上下文装配（唯一入口）

项目根执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-requirements --role R1 --actor <actor-id> --output <prd|mod|feat>
```

- `context build` 获取需求 P0 与上游；写前按 `domain-guide.md` §2/§4 判粒度/阶段/多迭代。
- **必读 references**：`references/domain-guide.md`、`references/grilling-questions.md`（先读相关章节）。
- P0 全注入；非 P0 按相关性在 1200 token 内裁剪（`--max-tokens` 调，省略见 `omittedNonP0Ids`）。

**执行前门禁（不通过仅报阻断原因与待澄清问题，不写文件）**：
- **意图范围**：不明先只读排查，唯一可推断时列依据并**经用户确认才写**；多候选或无法推断即停，**不明确不写文件**。
- **冲突阶段**：核对编号/路径/状态/归属与上游生效；已生效目标先判阶段（开发前/开发中/验收后），矛盾即停；下游不改上游，变更走 CR。
- **规范上下文**：先读 `docs/standards/AGENTS.md` 与必读 `references/`，核对上游生效；不足/未生效即停列缺口，**禁编造/推测**。
- **澄清前置（内联）**：按 sdlc-grilling 与 `references/grilling-questions.md` 分轮澄清给推荐结论，确认后写；无需先启动 sdlc-grilling，未决项记开放问题。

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
- 需求故事化与可度量：PRD 写可度量目标与用户故事，FEAT §1 写用户故事与成功标准（指标=阈值）；每条 AC 独立可验收。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <PRD/MOD/FEAT 路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
```

- **退出码**：0 通过；1 规则违规；2 环境/参数/版本锁（INSTALL-VERSION-LOCK 升 kit）或未知参数；3 待后续动作。
- **执行后自检与规范 review（必做）**：记录命令/退出码/证据等级；对照规范/模板/references 逐项判定「符合/不适用/存在例外」+条款号+证据；「必须」不符先修正，否则登记例外并停交接；未执行禁写通过。
- **改动清单与漂移检查（必做）**：列出增删改文件与摘要，核对落实/位置/无冲突重复遗漏及文档/脚本/版本/测试/引用一致；涉 Git/发布核对工作区/提交/远端；漂移如实说明并处理，未处理停交接，**不得称已完成**。
- **交付**：状态、改动清单与漂移结论、自检退出码、评审要点、待确认项、下一步（签发型→approve；非签发型→§6 签终审卡）；不得改 effective/代签/改评审结论。

隔离评审、整改与真人签发见 §6（仅 PRD / MOD / FEAT 走 approve，其他类型拒绝且零写盘）。

## 6. 独立评审

1. `review-self --file <路径> --role <角色> --actor <作者>`：自检，不替代独立评审。
2. `review-prepare --file <路径> --skill sdlc-to-requirements --role <角色> --actor <作者> --run <本技能租约>`：runner 验证通过才派发，否则停下交人类按 `.sdlc/reviews/<code>/prompt-rN.md`。
3. `review-submit --file <路径> --report <结果> --role <评审角色> --actor <派发人>`：不通过按 findings 整改；3 轮 `REVIEW-ROUND-LIMIT` 升级 R2/R10；目标变更 `REVIEW-RESULT-STALE`。
4. accept 后 `review-card` 生成终审卡，非作者授权人类 `approve`（双签为组织可选，非机器强制）。
