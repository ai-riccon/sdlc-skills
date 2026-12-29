# REVIEW.md — PR 审查策略

本文件是 PR/代码审查（自动独立 Critic 与人工审查共用）的项目策略 seed，首次安装后归项目所有，升级不覆盖。审查基于当前改动与可核对证据；构建、lint、类型检查、CI 等机器门禁须先通过，审查聚焦门禁无法判定的正确性问题。

## 审查通过条件（passes）

一项改动须同时满足以下全部条件，任一失败即阻断（blocking）：

1. 计划与规格符合性：实现与已确认计划（`.sdlc/plans/` 任务计划）、TASK `write_scope`、AC、接口与表结构契约一致；计划外文件已在 DELIVERY §3 登记偏差。
2. 缺陷与回归：问题有可复现证据；边界、异常、并发、幂等与既有行为回归已处理并有对应验证。
3. 安全：无明文凭据/敏感数据入库或入日志；认证授权、输入校验、越权与脱敏符合 `secure-development` 规范强制条款。
4. 测试充分性：存在绑定 AC 的真实测试与 JUnit 证据，先红后绿；覆盖正向、边界、异常、权限；不得删除或弱化既有测试迁就实现。
5. 领域规范：按改动涉及领域核对 `docs/standards/` 强制条款（编码、接口、数据库、前端、测试、发布/运维）并引用条款编号。

## 分级：Important vs Nit

- Important（须修复，阻断合并）：正确性缺陷、规格/契约偏离、安全风险、回归、证据缺失或伪造、测试失效或覆盖缺口、领域规范"必须"级违反。
- Nit（不阻断，可后置）：命名、可读性、局部结构建议、非关键重构；须可执行，不得与 Important 混计；同一问题在本次改动出现 3 处及以上可按 Important 处理。
- 每条 finding 须含：位置（文件:行或章节）、问题、证据、修改方向（suggestion）。

## 不报告（Do not report）

- 格式化、空白、import 排序等可由 formatter 自动修复的问题；
- lint、静态检查、类型检查、CI 已覆盖且已通过的问题；
- 生成文件（模板、契约副本、`dist/`、`sdlc-gate.cjs`、TASK §3 生成区）的样式或手工修改建议；生成物被手改按正确性问题报告；
- 纯风格偏好（与项目既有约定或规范条款无关的个人偏好）；
- 本次改动未触及的存量问题（除非改动使其成为正确性风险，另行登记）。

## 机器可读 severity tally 约定

审查报告（`critic-report/v1` 或 PR 摘要）末尾附单行 JSON 统计，便于聚合：

```json
{"severity_tally":{"blocker":0,"major":0,"minor":0},"important":0,"nit":0,"verdict":"pass"}
```

- 严重度沿用 `contracts/review/review.json`：blocker/major 阻断，minor 不阻断；Important 对应 blocker+major，Nit 对应 minor。
- verdict 仅在 Important=0 且阻断全部关闭时为 pass；存在阻断为 revise，无 finding 为 pass。

## 证据可信度字段（v4.1）

`review submit` 按项目 `.sdlc/review-policy.json`（默认强制会话隔离、规范条款与抽样复跑）校验报告证据字段，缺失或不实即拒绝且不写审查记录：

- `critic_session`：`session_id` + `isolated: true`，且必须与作者会话（`--author-session` / `SDLC_AUTHOR_SESSION`）不同。
- `standards_checked[]`：逐条列出实际核对的规范（`standard` 为仓库内真实文件、`clause` 为可在该文件内命中的条款）、`verdict`（`compliant`/`deviation`/`not-applicable`）与 `evidence`。
- `verification_runs[]`（DELIVERY）：抽样复跑的命令、`exit_code`（必须为 0）与摘要。
- `manual_review`（策略 `requireManualReview=true` 时）：人工复核记录。

字段模板由 `review pack` 输出并要求原样带回；不得由作者代填 Critic 会话或复跑结果。

## 回流闭环

每类问题反复出现时，不只修当前 PR：回填 `CLAUDE.md` 常见错误区、补充 `docs/standards/` 规范条款或 `docs/00-governance/changes/` CR、新增或修订评测用例，并在后续审查中复核。
