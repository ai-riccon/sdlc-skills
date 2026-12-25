---
name: sdlc-implement
description: 按已就绪 TASK 执行代码实现、分支规范、write_scope 守卫与 JUnit 证据绑定，并编写交付说明（DELIVERY）。当用户要求按任务开发、实现功能、提交变更或写交付说明时触发。
version: "3.0.0"
---

# 按任务包编码实现（sdlc-implement）

> pack 3.0.0/kit 3.0.0/模板 v2.1；硬约束见 `contracts/` 与 `sdlc-gate`。

## 1. 触发与不触发边界

- 触发：按 TASK 编码实现功能；编码前后执行分支/CR/write_scope 守卫（`exec`/`check-diff`）；编写 DELIVERY 交付说明。
- 不触发：擅改 PRD/FEAT 业务口径（走 CR 交 sdlc-change-request）；手改任务生成区或自批生效。

## 2. 角色与上下游职责边界

- 主责：按任务包快照与 write_scope 交付代码、测试与证据，写 DELIVERY
- 启动授权：仅 R6 可执行；权限唯一事实源 `contracts/roles/permissions.json`，越权由 `context build` 拒绝并零写盘。
- 上游：TASK（docpack 校验通过）+ 已生效 FEAT/TD/API/DB
- 下游：sdlc-test-execution 与评审签发人
- 红线：禁改门禁脚本/模板/AGENTS 托管块/actors.yaml；未结 CR 禁编码（`EXEC-CR-GATE`）；禁编造证据
- 状态：只写 `draft`（`in_review` 由评审工具写；`reviewed` 仅 TC/BUG 经 `review-card-sign` 写）；禁手写 effective/reviewed、代签、改摘要行。

## 3. 上下文装配（唯一入口）

项目根执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-implement --role R6 --actor <actor-id> --task <TASK编号>
```

- 生成区已内嵌所需切片；确需时才读 §2 白名单文件，上游变动须刷新。
- JUnit 必须存于 `.sdlc/evidence/*.xml`（否则 G5/G6 无法发现）；交付后 `context complete --run <IMPL_RUN_ID> --artifact <路径>`。
- **必读 references**：`references/implementation-guide.md`（先读相关章节）。
- P0 全注入；非 P0 按相关性在 1200 token 内裁剪（`--max-tokens` 调，省略见 `omittedNonP0Ids`）。

**执行前门禁（不通过仅报阻断原因与待澄清问题，不写文件）**：
- **意图范围**：不明先只读排查，唯一可推断时列依据并**经用户确认才写**；多候选或无法推断即停，**不明确不写文件**。
- **冲突阶段**：核对编号/路径/状态/归属与上游生效；已生效目标先判阶段（开发前/开发中/验收后），矛盾即停；下游不改上游，变更走 CR。
- **规范上下文**：先读 `docs/standards/AGENTS.md` 与必读 `references/`，核对上游生效；不足/未生效即停列缺口，**禁编造/推测**。

## 4. 产出契约与模板入口

模板在 `docs/00-governance/templates/`（Codegen 生成，禁手改）：

- DELIVERY：`delivery-note-template.md`（`^[a-z0-9-]*delivery[a-z0-9-]*\.md$|^[a-z0-9-]*交付说明[a-z0-9-]*\.md$`；docs/tasks/；必填：任务包、分支、提交范围）

**硬约束要点**：
- **必须由 prompt 指定 TASK 编号或路径**；未指定时只读列候选并停止请用户指定，禁自动选或默认开工；仅补交付说明须核对任务包/代码/提交/验证事实。
- 分支匹配 `^(feat|fix)\/[a-z][a-z0-9-]*\/(TASK-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{2})(?:-[a-z0-9-]+)?$`（示例 `feat/auth/TASK-AUTH-02-01`）且与 `--task` 一致（`EXEC-BRANCH-GATE`）。
- 改动须在 `write_scope` 内，托管禁改区（门禁/模板/规范/脚本/actors.yaml/AGENTS.md 等）一律拦截（`EXEC-SCOPE-GATE`）；未结清 CR 报 `EXEC-CR-GATE` 阻断编码。
- DELIVERY 固定 H2 含「2. 逐章自检结果」（填真实门禁退出码/测试证据）与「6. Agent 参与情况」（如实披露 AI 范围）。
- TDD（内联）：本会话按 `sdlc-test-driven-development` 红-绿-重构，无需先单独启动。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs exec preflight --branch <当前分支名> --task <TASK编号> --run <Run Lease id> --role R6 --actor <actor-id>
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <DELIVERY 路径> --junit .sdlc/evidence/junit.xml --commit <sha> --require-provenance --require-ci
node docs/00-governance/scripts/sdlc-gate.cjs context complete --run <IMPL_RUN_ID> --artifact .sdlc/evidence/junit.xml
```

- **退出码**：0 通过；1 规则违规；2 环境/参数/版本锁（INSTALL-VERSION-LOCK 升 kit）或未知参数；3 待后续动作。
- **执行后自检与规范 review（必做）**：记录命令/退出码/证据等级；对照规范/模板/references 逐项判定「符合/不适用/存在例外」+条款号+证据；「必须」不符先修正，否则登记例外并停交接；未执行禁写通过。
- **改动清单与漂移检查（必做）**：列出增删改文件与摘要，核对落实/位置/无冲突重复遗漏及文档/脚本/版本/测试/引用一致；涉 Git/发布核对工作区/提交/远端；漂移如实说明并处理，未处理停交接，**不得称已完成**。
- **交付**：状态动作、改动清单与漂移结论、自检退出码、评审要点、待确认项；不得代签。

代码与证据闭环：

- 代码与测试经 MR + CI 门禁（`lint` / `trace --junit <JUnit XML>` / `exec preflight`）全绿后由人工评审合入，不走 `approve`。
- `DELIVERY`（无 `code`/`status`/`version`）随代码 MR 提交，必须走 §6 编排评审并经非作者人类 `review-card-payload → 离线签名 → review-card-sign` 签终审卡后配 `lint --path` + MR 闭环；不走 `approve`。

## 6. 独立评审

- 产出 DELIVERY 不走 `approve`（`review-pack`/`approve` 拒绝）；须走编排评审链 `review-self → review-prepare → review-submit → review-card → review-card-payload → 离线签名 → review-card-sign`，再按 §5 走 MR + CI。
- TASK 等受管文档评审须用对应起草技能（如 `sdlc-to-tasks`）租约，不得以本技能或 DELIVERY 租约代评（`EXEC-LEASE-REQUIRED`）。
