# 测试设计领域指南（R7）

## 1. 模板、路径与编号

| 文档 | 模板 | 路径 | 编号 | 前置 |
|---|---|---|---|---|
| 测试计划 | `test-plan-template.md` | `docs/testing/<域>/<域>-tp-<NNN>-<主题>.md` | `TP-<域>-<NNN>` | MOD（及目标 FEAT）已生效 |
| 测试用例集 | `test-case-template.md` | `docs/testing/<域>/<域>-feat-<NN>-test-cases.md` | `TC-<域>-<NN>-<NNN>` | FEAT 已生效（AC 冻结） |

- TR 测试报告（`docs/testing/<域>/<域>-tr-<版本>.md`）与 BUG 缺陷登记（`docs/testing/<域>/<域>-bugs.md`，或 §3 登记的外部缺陷系统）由 `sdlc-test-execution` 编写与维护，不在本技能范围。
- **粒度**：TP 按域/版本/迭代一份；TC 按 FEAT 一份覆盖全部 AC；不按用例拆 TC，不混多特性。

## 2. 硬性规则

- **覆盖要求**：每条 AC 至少一条用例；每条 BR 有正例与反例用例；每条用例关联 FR/AC（或作为 BUG 回归用例关联 BUG），无对应对象的用例必须说明目的；设计方法（等价类、边界值、状态迁移、条件组合、异常注入）必须留下 §3 记录。
- **Agent 禁止**：编造测试范围、用例结果或覆盖统计；代替 R7 决定准出；修改他人文档；改文档状态为已生效/已废弃。
- **上游变更（规范 4.6）**：FEAT/MOD/设计经批准变更后，同步 TP 覆盖映射、受影响 TC 与设计方法记录；已生效 TP/TC 按版本规则退回草稿并重审；通知 R6/R8；TC 未同步前 `sdlc-test-execution` 应停止执行。TR/BUG 的更新与新报告由 `sdlc-test-execution` 负责。
- **执行接口**：执行测试、录入真实执行结果、编写 TR/BUG、登记缺陷与回归验证均使用 `sdlc-test-execution`；本技能不执行测试、不写执行记录与结果文档。
- **CR**：目标为 TP/TC 的 CR 由 R7 给结论并按流程修订；不编辑 CR 文件（提出方更新 §4）。目标为 TR/BUG 的 CR 转 `sdlc-test-execution`。

## 3. 评审检查清单

- [ ] 模板章节齐全（TP §1–§9 / TC §1–§5），头部字段完整，编号路径正确，状态=草稿。
- [ ] TP：范围、测试类型、需求覆盖映射（AC 逐条有对应）、环境、准入/准出、风险齐全。
- [ ] TC：八项要素齐全；五类设计方法记录完整；覆盖统计与未覆盖项明确；AC 全覆盖；正反例/并发/金额权益场景齐全。
- [ ] 未决项标“待确认”；`node docs/00-governance/scripts/sdlc-gate.cjs lint` 返回 0。