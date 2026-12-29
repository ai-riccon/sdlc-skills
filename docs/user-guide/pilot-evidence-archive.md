# 试点证据归档（pilot evidence archive）

本文档归档 2026-12-29 的真实试点结论，并说明其证据边界。原始记录随仓库一并保留：

- [试点执行日志](../plans/2026-12-29-pilot-log.md)（逐阶段会话、命令、退出码、结论与回滚）
- [试点简报](../plans/2026-12-29-pilot-brief.md)
- [试点协议](../plans/2026-12-29-pilot-protocol.md)（验收规则与回滚约定）
- [试点目标](../plans/GOALS.md)

## 1. 试点范围

- 项目：单人 Node.js + SQLite 书签小工具（试点仓库 `sdlc-pilot`），1 人驱动多 Agent（OpenCode 会话）。
- 范围：G0–G8 全流程，含 22 类受管文档、docpack、trace、独立 Critic、证据与计划、发布与回滚演练。
- 版本：试点时 pack/kit 为 `4.0.0`（模板 `v4.0`）。

## 2. 关键数据

| 阶段 | 关键事实 |
|---|---|
| G0 | init 新建 87 个 kit 文件；`stage-check --phase G0` exit 0；guard 真实写入探针被 `GUARD-PROTECTED-PATH` 拒绝且未落盘 |
| G1 | 首轮 Critic 4 major + 3 minor（AC 幂等冲突、标签边界、页面状态与 MOD 不符、持久化/健康/traceId 未入链），修复后新 Critic 复检 pass |
| G2 | 5 份设计文档；首轮 Critic 9 major + 2 minor；CR-20261229-001 走替代版本与归档流程，归档文件与 Git 基线逐字节一致 |
| G3 | 31 条 TC；首轮 Critic 6 major + 2 minor，其中 2 项属 sdlc-skills 自身缺陷（JUnit 证据收集范围、并行执行证据隔离） |
| G5 | 两个并行 TASK；后端 34/34 测试通过；前端三轮实现 + 四轮 Critic，累计 17 条 findings（含"自称满足但未实现"的超时/行数/隐藏模态层） |
| G6 | 首轮被 `BASELINE-IMMUTABLE` 拦截（工具缺陷，修复后重跑）；全量 JUnit 76 testcase、31 条 TC 标识、0 fail/0 skip；12 项真实浏览器走查 + 12 张截图 |
| G7 | 真实发布启动冒烟与 SQLite 备份/回滚演练（备份 24,576B，恢复后哈希一致，缺失备份 exit 1 不覆盖库）；首轮 Critic 4 major + 6 minor |
| G8 | 上线冒烟证据齐备；Critic 三轮（含"报告 20/20 与实际 21 条记录不符"的事实级拦截）；最终 G0–G8 全部 exit 0 |

最终快照：21/21 审查记录 pass、blocking 0、超 64KB 的任务包 0、2/2 DELIVERY 均为 reviewedPassed + 带 evidence_hash + 带计划。

## 3. 试点暴露并修复的 8 类 sdlc-skills 缺陷

1. guard shell 误报（读取/执行门禁脚本被当作受保护写入）— `9c13f70`
2. 并行任务共享活文档 `task-list.md` 被判写域重叠 — `90f1593`
3. JUnit 证据收集范围与计划声明不一致 — `a9d5a94`
4. `.sdlc/evidence` 目录与并行证据隔离约定缺失 — `1de5f2a`
5. 任务包体积根因（整段复制上游，128–135KB）→ 任务上下文编译器 + `covers_ac` + `TASK-CONTEXT-INCOMPLETE` + 64KB 预算 — `586fe0e` + `45d09f8`
6. G5 验收提交后 `evidence_hash` 失效（Git 基线取 HEAD）— `e975355`
7. G6 测试结果回填被基线冻结拦截 — `500cd46`
8. 技能/规范口径与规则不一致的若干文档同步问题（随上述提交一并修复）

## 4. 结论

- **成立**：流程能真实拦截事实级缺陷，而非形式通过；独立 Critic 在"作者自检声称满足但未实现"时仍能发现 blocker/major；证据、计划与哈希绑定使 G5 具备可复核性。
- **不成立/未验证**：样本仅 1 个、单人、Node.js + SQLite；未覆盖 Java 后端、多团队并行、生产规模分片与长期演进（多迭代 CR/归档累积）。

## 5. 与 4.1.0 的关系（重要）

试点记录产生于 4.0.0，**不含** 4.1.0 新增的会话隔离、规范条款引用与抽样复跑字段。因此：

- 按 4.1.0 默认策略（`sessionIsolation=enforce` 等），试点时期的审查记录在 `stage-check` 时会因缺证据被拦截；这是预期行为，不是数据损坏。
- 4.1.0 的证据可信度加固（`REVIEW-SESSION-*`、`REVIEW-STANDARDS-EVIDENCE-INVALID`、`REVIEW-VERIFICATION-RUNS-MISSING`、`REVIEW-RECORD-TAMPERED`）正是针对试点中"Critic 报告无法验真"这一评审结论补齐的；`report` 的 integrity 段可统计历史记录的证据覆盖率。
- 过渡办法见 [v4.0 → v4.1 升级说明](../migration/v4.0-to-v4.1.md)。
