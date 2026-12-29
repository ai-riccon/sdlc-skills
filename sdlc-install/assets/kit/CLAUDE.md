# CLAUDE.md

项目级 Agent 速记（seed，首次安装后归项目所有，升级不覆盖）。与 `AGENTS.md` 分工：`AGENTS.md` 托管块是 kit 规则、门禁命令与强制口径的事实源；本文件只记录本项目特有的入口、真实命令和常见错误，不复制托管块内容。规范按 `docs/standards/AGENTS.md` 映射选读；审查策略见 `REVIEW.md`。

## 1. 项目入口与架构索引

- 项目说明：`README.md`；文档布局/落位/子文件夹策略：`docs/README.md`。
- 门禁入口与契约：`docs/00-governance/scripts/sdlc-gate.cjs`、`contracts/`；项目原则与安全红线：`.sdlc/constitution.yaml`。
- 架构边界：按项目填写模块/服务/部署单元、关键目录、依赖与外部服务入口。
- 领域约定：按项目填写编码、接口、数据库、前端、测试与运维的关键约定索引（指向 `docs/standards/` 对应章节）。
- 计划与证据：任务计划 `.sdlc/plans/`（task-plan/v1）、活动任务 `.sdlc/active-task.json`、证据 `.sdlc/evidence/`、审查记录 `.sdlc/reviews/`。
- 审查策略与证据可信度：`.sdlc/review-policy.json`（seed，默认 `sessionIsolation=enforce`）；`review submit` 须带 `--author-session <id>`（或 `SDLC_AUTHOR_SESSION`），Critic 报告须含 `critic_session`、`standards_checked[]` 与 DELIVERY 的 `verification_runs[]`，字段级说明见 `REVIEW.md`「证据可信度字段（v4.1）」。

## 2. 常用命令

| 目的 | 项目命令（替换为真实命令） |
| --- | --- |
| 构建 | `（构建命令）` |
| 测试 | `（测试命令，输出 JUnit XML 到 .sdlc/evidence/）` |
| 代码检查/格式化 | `（lint/format/typecheck 命令）` |
| 文档门禁 | `node docs/00-governance/scripts/sdlc-gate.cjs lint --path 文档路径` |
| 阶段门禁 | `node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G0..G8 [--task TASK编号]` |

未执行的命令不得写成通过；记录真实命令、退出码与证据路径。

## 3. 架构与约定索引

- 需求/设计：`docs/requirements/`、`docs/design/`；任务与交付：`docs/tasks/`；测试：`docs/testing/`。
- 变更：冲突或已实现变更走 `sdlc-change-request` 与 CR 替代版本（归档到 `docs/.archive/YYYYMMDD/原相对路径`）。
- 术语与边界按项目补充，避免与 `docs/README.md` 重复维护多份事实。

## 4. 常见错误沉淀（PROJECT 维护）

每次复发即追加一条：现象 → 根因 → 正解/检查点 → 适用路径；同源问题反复出现时同步回 `REVIEW.md`、`docs/standards/` 规范条款或评测用例。

- 示例：任务完成/失败后未清理 `.sdlc/active-task.json` → 后续任务误读陈旧计划 → 结束前清理并核对计划文件。
- 示例：测试未先红后绿或未归档 JUnit XML → 证据链缺失 → 先写失败复现测试并保留 `.sdlc/evidence/` 证据。
