---
name: sdlc-implement
description: 按已就绪 TASK 执行代码实现、分支规范、write_scope 守卫与 JUnit 证据绑定，并编写交付说明（DELIVERY）。当用户要求按任务开发、实现功能、提交变更或写交付说明时触发。
version: "2.1.0"
---

# 按任务包编码实现（sdlc-implement）

> 契约生成 pack 2.1.0/kit 2.1.0/模板 v2.1；硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：按 TASK 编码实现功能；编码前后执行分支/CR/write_scope 守卫（`exec`/`check-diff`）；编写 DELIVERY 交付说明。
- 不触发：擅改 PRD/FEAT 业务口径（走 CR 交 sdlc-change-request）；手改任务生成区或自批生效。

## 2. 角色与上下游职责边界

- 主责：按任务包快照与 write_scope 交付代码、测试与证据，写 DELIVERY
- 启动授权：仅 R6 可在新会话执行本技能；角色权限唯一事实源为 `contracts/roles/permissions.json`，越权由 `context build` 拒绝并零写盘。
- 上游：TASK（docpack 校验通过）+ 已生效 FEAT/TD/API/DB
- 下游：sdlc-test-execution 与评审签发人
- 红线：禁改门禁脚本/模板/AGENTS.md 托管块/owners.yaml；未结 CR 禁编码（`EXEC-CR-GATE`）；禁编造测试证据
- 状态：只写 `draft`（`in_review` 由 `review-submit` 写入）；禁手写 `effective`、代签、改头部摘要行。

## 3. 上下文装配（唯一入口）

项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-implement --role R6 --task <TASK编号>
```

- 编码前运行 `context build --task <TASK编号>` 装配执行红线与任务切片。
- 离线层：生成区已内嵌所需切片；受控追读层仅在允许且确需核对时读 §2 白名单文件，上游变动须停手刷新。
- **必读 references**：`references/implementation-guide.md`（先读相关章节）。
- P0 全注入；非 P0 按相关性在 1200 token 内裁剪（`--max-tokens` 调，省略见 `omittedNonP0Ids`）。

**执行前门禁（任一不通过仅报阻断原因与待澄清问题，不写文件）**：
- **意图范围**：操作/目标/范围不明先只读排查，唯一可推断时列依据并**请用户确认后才写**；多候选或无法推断即停；**不明确不写文件**。
- **冲突阶段**：核对编号/路径/状态/归属与上游生效；已生效目标先判阶段（开发前/开发中/验收后），矛盾即停，不默认开发前；下游不改上游，变更走 CR。
- **规范上下文**：先读 `docs/standards/AGENTS.md` 与必读 `references/`，确认初始化并核对上游；不足或上游未生效即停列缺口，**禁编造/推测**。

## 4. 产出契约与模板入口

模板在 `docs/00-governance/templates/`（Codegen 生成，禁手改）：

- DELIVERY：`delivery-note-template.md`（`^[a-z0-9-]*delivery[a-z0-9-]*\.md$|^[a-z0-9-]*交付说明[a-z0-9-]*\.md$`；docs/tasks/；必填：任务包、分支、提交范围）

**硬约束要点**：
- **必须由 prompt 明确指定 TASK 编号或路径**；未指定时仅只读列出候选并立即停止请用户指定，严禁自动选择或“仅一个任务包默认开工”；仅补交付说明不改代码，须核对任务包/代码/提交/验证事实。
- 分支匹配 `^(feat|fix)\/[a-z][a-z0-9-]*\/(TASK-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{2})(?:-[a-z0-9-]+)?$`（示例 `feat/auth/TASK-AUTH-02-01`）且与 `--task` 一致（`EXEC-BRANCH-GATE`）。
- 改动须在 `write_scope` 内，托管禁改区（门禁/模板/规范/脚本/owners.yaml/AGENTS.md 等）一律拦截（`EXEC-SCOPE-GATE`）；存在未结清 CR 时报 `EXEC-CR-GATE` 阻断编码。
- DELIVERY 固定 H2 含「2. 逐章自检结果」（只填真实门禁退出码、测试报告证据，禁空话）与「6. Agent 参与情况」（如实披露 AI 生成范围）。
- TDD：遵循 `sdlc-test-driven-development` 红-绿-重构。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs exec --branch <当前分支名> --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <DELIVERY 路径> --junit <JUnit XML路径>
```

- **退出码**：0 通过；1 规则违规；2 环境/参数/版本锁（`INSTALL-VERSION-LOCK` 升 kit）或未知参数；3 待后续动作（迁移确认等）。
- **执行后自检与规范 review（必做）**：跑完门禁，记录命令/退出码/证据等级（实测/推断/猜测）；对照开工前规范条款、模板与 `references/` 清单逐项判定「符合/不适用/存在例外」+条款号+证据；「必须」不符先修正，否则例外登记并停交接；未执行禁写通过。
- **改动清单与漂移检查（必做）**：列出新增/修改/删除文件及摘要，核对已落实、位置正确、无冲突/重复/遗漏，文档/脚本/版本/测试/引用一致；涉 Git/发布核对工作区/提交/远端；漂移如实说明并处理，未处理列待处理并停交接，**不得称已完成**。
- **交付**：状态动作、改动清单与漂移结论、自检退出码、评审要点、待确认项；不得代签。

代码与证据闭环：

- 代码与测试经 MR + CI 门禁（`lint` / `trace --junit <JUnit XML>` / `exec preflight`）全绿后由人工评审合入，不走 `approve`。
- `DELIVERY`（无 `code`/`status`/`version`）随代码同 MR 提交，靠上方 `lint --path` + MR 评审闭环；禁调 `review-pack`/`review-submit`/`approve`（工具拒绝）。

## 6. 独立评审

1. `review-self --file <路径> --role <角色>`：自检（不替代独立评审）。
2. `review-prepare --file <路径> --skill <技能> --role <角色>`：runner 可验证才自动派发子 Agent，否则停下交人类派发。
3. `review-submit --file <路径> --report <结果> --role <角色>`：不通过按 findings 整改；3 轮升级 R2/R10；目标变更 `REVIEW-RESULT-STALE`。
4. accept 后走 MR 评审合入，不执行 `review-card`/`approve`。
