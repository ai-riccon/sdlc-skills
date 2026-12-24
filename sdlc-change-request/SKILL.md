---
name: sdlc-change-request
description: 发起与处置变更申请单（CR），记录问题、影响、建议与结论，控制未结清 CR 对编码和生效的阻塞。当用户要求提需求/设计变更、写 CR 或处理 CR 阻塞时触发。
version: "2.1.3"
---

# 变更申请与结清（CR）

> 契约生成 pack 2.1.3/kit 2.1.3/模板 v2.1；硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：对已生效/评审中文档提正式变更；填写 CR 结论与提出方确认；上游变更需刷新下游前发 CR。
- 不触发：绕过 CR 直改已生效正文（触发 `GATE-EFFECTIVE-TAMPERED`）；写普通开发任务包（用 sdlc-to-tasks）。

## 2. 角色与上下游职责边界

- 主责：记录 CR 问题、影响面、处置方案与结清状态
- 启动授权：仅 R1 / R2 / R3 / R4 / R5 / R6 / R7 / R8 / R9 / R10 可在新会话执行本技能；角色权限唯一事实源为 `contracts/roles/permissions.json`，越权由 `context build` 拒绝并零写盘。
- 上游：被变更文档（`目标文档`、`目标章节` 必填）
- 下游：sdlc-governance 与责任人；未结清 CR 阻塞 `exec`（`EXEC-CR-GATE`）
- 红线：未确认不得伪造「已完成」；属上游逃逸缺陷须落实归因与回流
- 状态：CR 无 `status`/`version`：只写「结论」「提出方确认」枚举；上游生效写入由 `approve` 完成。

## 3. 上下文装配（唯一入口）

项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-change-request --role <R1|R2|R3|R4|R5|R6|R7|R8|R9|R10>
```

- 运行 `context build` 获取变更与规则回流纪律卡片。
- P0 全注入；非 P0 按相关性在 1200 token 内裁剪（`--max-tokens` 调，省略见 `omittedNonP0Ids`）。

**执行前门禁（任一不通过仅报阻断原因与待澄清问题，不写文件）**：
- **意图范围**：操作/目标/范围不明先只读排查，唯一可推断时列依据并**请用户确认后才写**；多候选或无法推断即停；**不明确不写文件**。
- **冲突阶段**：核对编号/路径/状态/归属与上游生效；已生效目标先判阶段（开发前/开发中/验收后），矛盾即停，不默认开发前；下游不改上游，变更走 CR。
- **规范上下文**：先读 `docs/standards/AGENTS.md` 与必读 `references/`，确认初始化并核对上游；不足或上游未生效即停列缺口，**禁编造/推测**。

## 4. 产出契约与模板入口

模板在 `docs/00-governance/templates/`（Codegen 生成，禁手改）：

- CR：`change-request-template.md`（`^cr-\d{8}-\d{3}.*\.md$`；docs/00-governance/changes/；必填：目标文档、目标章节、提出方（角色/姓名）、提出时间、期望处置期限）

**硬约束要点**：
- CR 编号正则 `CR-\d{8}-\d{3}`；文件 `^cr-\d{8}-\d{3}.*\.md$`；必填 `目标文档`、`目标章节`、`提出方（角色/姓名）`、`提出时间`、`期望处置期限`。
- 若目标属于提出方当前角色自有文档或目标内容其实正确（仅理解偏差）→ 不走 CR 并停止说明；同一目标已有未结同主题 CR 不重复新建。
- 初始 `结论`=`待评审`、`提出方确认`=`待确认`（可通过 lint）。`exec` 对未结清 CR 拦截（`EXEC-CR-GATE`）：`结论` 为 `待评审`/`处理中`/`已接受待迁移` 即未结清；`结论`=`已完成` 但 `提出方确认` 非 `已确认` 同样未结清（`已拒绝` 须留拒绝理由）。
- CR 状态枚举取自 `status-machines.json` `cr` 配置；下游暴露的上游根因变更同步补齐逃逸归因三字段与 48h 回流。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <CR 路径>
node docs/00-governance/scripts/sdlc-gate.cjs exec --branch <当前分支名>
```

- **退出码**：0 通过；1 规则违规；2 环境/参数/版本锁（`INSTALL-VERSION-LOCK` 升 kit）或未知参数；3 待后续动作（迁移确认等）。
- **执行后自检与规范 review（必做）**：跑完门禁，记录命令/退出码/证据等级（实测/推断/猜测）；对照开工前规范条款、模板与 `references/` 清单逐项判定「符合/不适用/存在例外」+条款号+证据；「必须」不符先修正，否则例外登记并停交接；未执行禁写通过。
- **改动清单与漂移检查（必做）**：列出新增/修改/删除文件及摘要，核对已落实、位置正确、无冲突/重复/遗漏，文档/脚本/版本/测试/引用一致；涉 Git/发布核对工作区/提交/远端；漂移如实说明并处理，未处理列待处理并停交接，**不得称已完成**。
- **交付**：状态动作、改动清单与漂移结论、自检退出码、评审要点、待确认项、下一步（独立评审→真人 `approve`）；不得改 `effective`/代签/改评审结论。

治理交付边界：

- 本技能不产出需签发的业务规格；按角色权限执行 `stage-check`、`handoff`、`rework`、`converge` 与规则审计；不得代替人类签发。

## 6. 独立评审

1. `review-self --file <路径> --role <角色>`：自检（不替代独立评审）。
2. `review-prepare --file <路径> --skill <技能> --role <角色>`：runner 隔离可验证才自动派发新会话子 Agent，否则停下交人类按 `review-prompt.md` 派发。
3. `review-submit --file <路径> --report <结果> --role <角色>`：不通过按 findings 整改重评，3 轮 `REVIEW-ROUND-LIMIT` 升级 R2/R10；目标变更 `REVIEW-RESULT-STALE`。
4. accept 后 `review-card` 生成终审卡，非作者且具签发角色的人类 `approve`（高风险加核验/双签）。
