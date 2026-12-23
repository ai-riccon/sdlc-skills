# 文档索引

**状态**：已生效
**版本**：v0.8
**责任人**：R10 项目负责人
**更新时间**：2026-12-23

## 1. 存放原则

- 文档**默认放在本仓库 `docs/` 内**，与代码同版本管理，是唯一事实源。
- 确需放在飞书等外部平台的文档（如多方协作评审），在 §3 外部平台登记表登记；正文只在外部平台，仓库不保存副本。读写一律通过 **MCP**（飞书文档 MCP、飞书多维表格 MCP 等），不走浏览器抓取或手工导出。
- 同一功能域的文档放同一目录（《文档与知识管理规范》3.1）。
- 规范库 `docs/standards/` 是独立副本，整体替换式升级（见 §9）。

## 2. 目录结构

```text
<repo>/
├── AGENTS.md                          # Agent 唯一入口
├── README.md                          # 仓库说明
└── docs/
    ├── README.md                      # 本文件
    ├── standards/                     # 规范库（17 份规范 + AGENTS.md 索引）
    ├── 00-governance/
    │   ├── ownership-matrix.md        # 所有权矩阵
    │   ├── ssot-rules.md              # 单一事实源规则
    │   ├── traceability-matrix.md     # 追溯矩阵（含交付状态）
    │   ├── design-decisions.md        # 设计决策记录
    │   ├── kit-manifest.json          # kit 版本与文件哈希（sdlc-install 维护）
    │   ├── changes/                   # 变更请求 CR
    │   ├── reviews/                   # 审计与评审报告
    │   ├── scripts/                   # docpack / doc-lint / doc-inventory / check-* / sync-standards / build-dependency-index
    │   └── templates/                 # 模板与示例骨架
    ├── requirements/                  # L1 需求总纲、L2 模块需求文档、L3 特性卡
    │   └── <域>/
    ├── design/<域>/                   # 技术方案、ADR、接口+契约、数据库设计、UI/UX
    ├── tasks/<域>/<特性>/              # 任务包、交付说明
    ├── testing/<域>/                  # 测试计划、用例集、测试报告、缺陷清单
    ├── project/                       # 迭代计划、发布计划与记录
    ├── operations/                    # 值班手册、故障复盘、安全事件
    └── examples/                      # 填写示例
```

`<域>` 为业务域英文短码（如 `card`、`trade`、`account`）。

## 3. 外部平台登记（默认空）

| 文档 | 编号 | 平台 | 链接 / token | 责任人 | 状态 | 最近同步修订时间 |
|---|---|---|---|---|---|---|
| （无：全部文档默认在仓库 `docs/` 内） | — | — | — | — | — | — |

规则：只登记正文在外部平台的文档；未登记的文档不得作为依据；每次引用前通过 MCP 取最新修订时间回填到引用区校验值。

## 4. 文档清单

写者以 `00-governance/ownership-matrix.md` 为唯一来源，状态以 `00-governance/traceability-matrix.md` 为唯一来源，本表不重复。

| 文档 | 模板 | 路径（默认仓库 `docs/` 下） |
|---|---|---|
| 需求总纲（L1） | `requirement-outline-template.md` | `requirements/PRD-<NNN>-<项目>.md` |
| 模块需求文档（L2） | `module-requirement-template.md` | `requirements/<域>/<域>-mod.md` |
| 特性卡（L3） | `feature-card-template.md` | `requirements/<域>/<域>-feat-<NN>-<主题>.md` |
| 技术方案 | `technical-design-template.md` | `design/<域>/<域>-td-<NNN>-<主题>.md` |
| 架构决策记录 | `adr-template.md` | `design/<域>/<域>-adr-<NNNN>-<主题>.md` |
| 接口文档与契约文件 | `api-doc-template.md` | `design/<域>/<域>-api-<NNN>-<主题>.md` + `.openapi.yaml` |
| 数据库设计 | `db-design-template.md` | `design/<域>/<域>-db-<NNN>-<主题>.md` |
| 设计稿与标注 | `uiux-spec-template.md` | `design/<域>/<域>-uiux-<NNN>-<主题>.md` |
| 任务包（L4） | `task-pack-template.md` | `tasks/<域>/<特性>/<域>-feat-<NN>-task-<NN>-<主题>.md` |
| 交付说明 | `delivery-note-template.md` | 同任务包目录 |
| 测试计划 | `test-plan-template.md` | `testing/<域>/<域>-tp-<NNN>-<主题>.md` |
| 测试用例集 | `test-case-template.md` | `testing/<域>/<域>-feat-<NN>-test-cases.md` |
| 测试报告 | `test-report-template.md` | `testing/<域>/<域>-tr-<版本>.md`（后续轮次 `-r<NN>`） |
| 缺陷清单 | `bug-registry-template.md` | `testing/<域>/<域>-bugs.md` |
| 迭代计划 | `iteration-plan-template.md` | `project/<版本>-iteration-plan.md` |
| 发布计划与记录 | `release-plan-template.md` | `project/<版本>-release-plan.md` |
| 值班手册 | `ops-runbook-template.md` | `operations/ops-runbook.md` |
| 故障复盘 | `incident-review-template.md` | `operations/<域>-inc-<YYYYMMDD>-<NN>-<主题>.md` |
| 安全事件记录 | `security-incident-template.md` | `operations/<域>-sec-<YYYYMMDD>-<NN>-<主题>.md` |
| 变更请求 | `change-request-template.md` | `00-governance/changes/CR-<YYYYMMDD>-<序号>.md` |
| 治理文件 | — | `00-governance/{ownership-matrix,ssot-rules,traceability-matrix,design-decisions}.md` |
| 审计/评审报告 | `review-report-template.md` | `00-governance/reviews/<日期>-<主题>.md` |

不涉及的文档类型在表中保留行并写"不涉及"，不得删除行（《文档与知识管理规范》2.1）。

## 5. 编号与命名

| 层级 / 对象 | 编号模式 | 示例 | 分配人 |
|---|---|---|---|
| 需求总纲（L1） | `PRD-<NNN>` | `PRD-001` | R1 |
| 模块需求文档（L2） | `MOD-<域>` | `MOD-CARD` | R1 |
| 特性卡（L3） | `FEAT-<域>-<NN>` | `FEAT-CARD-01` | R1 |
| 功能需求（FR） | `FR-<域>-<NN>-<NN>` | `FR-CARD-01-01` | R1 |
| 业务规则（BR） | `BR-<域>-<NN>-<NN>`（跨特性：`BR-<域>-00-<NN>`） | `BR-CARD-01-01` | R1 |
| 验收标准（AC） | `AC-<域>-<NN>-<NN>` | `AC-CARD-01-01` | R1 |
| 任务包（L4） | `TASK-<域>-<NN>-<NN>` | `TASK-CARD-01-01` | R6 |
| 技术方案 / 架构决策 | `TD-<域>-<NNN>` / `ADR-<NNNN>` | `ADR-0001` | R2 |
| 技术方案接口项 / 消息项 | `IF-<域>-<NN>` / `MSG-<域>-<NN>` | `IF-CARD-01` | R2 |
| 接口 / 数据库设计 | `API-<域>-<NNN>` / `DB-<域>-<NNN>` | `API-CARD-001` | R3 / R4 |
| 审计/评审报告 | `REVIEW-<域>-<NNN>` | `REVIEW-CARD-001` | R10 / 评审人 |
| 设计稿 | `UIUX-<域>-<NNN>` | `UIUX-CARD-001` | R5 |
| 用例 / 缺陷 | `TC-<域>-<NN>-<NNN>` / `BUG-<域>-<NNN>` | `TC-CARD-01-001` | R7 |
| 测试计划 / 测试报告 | `TP-<域>-<NNN>` / `TR-<域>-<版本>` | `TP-CARD-001` | R7 |
| 变更请求 | `CR-<YYYYMMDD>-<序号>` | `CR-20261221-001` | 提出方 |
| 故障复盘 / 安全事件 | `INC-<YYYYMMDD>-<NN>` / `SEC-<YYYYMMDD>-<NN>` | `INC-20261221-01` | R9 |

规则：

- 编号一经分配不复用、不改号；作废的保留并标"已废弃"。
- 文件名用小写英文与连字符，只含编号主体与主题，不含版本号与"最终版"字样（变更请求文件按编号大写 `CR-<YYYYMMDD>-<序号>.md`；TR 后续轮次允许 `-r<NN>` 后缀）。
- 编号只申请不复用；跨模块引用同一编号，不新造编号。
- 需求侧编号只有 PRD / MOD / FEAT / FR / BR / AC 六种；`SPEC` 层已废除。

## 6. 版本、状态与变更

| 文档状态 | 含义 | 谁改 |
|---|---|---|
| 草稿 | 编写中，不具约束力 | 写者 |
| 评审中 | 已提交评审，等待结论 | 写者 |
| 已生效 | 可被下游引用 | 写者 |
| 已废弃 | 被新版本或新文档替代 | 写者 |

- 版本号：小版本修订 `v1.0 → v1.1`（澄清、更正）；结构性修改或范围变化 `v1.0 → v2.0`（须重新评审）。
- 版本号是文档级，不写进文件名。
- 逐文档的评审/确认记录写在模板头部"评审/确认"字段，格式仅允许 `待评审`（草稿/评审中）或 `<姓名> <YYYY-MM-DD> <通过|有条件通过|不通过>`；已生效/已采纳文档不得仍为待评审。跨文档的专项审计/评审使用 `review-report-template.md` 记录在 `reviews/`，须含独立性声明、实际执行证据与发现处置，不替代各文档头部的评审/确认。
- 变更流必须自上而下：下游文档不得反向修改上游；发现上游缺口/越界必须先走变更请求，待上游重新生效后再刷新下游。上游文档不提前绑定下游编号、路径或待补链接。

## 7. 门禁

| 门禁 | 检查内容 | 检查方式 |
|---|---|---|
| 开工 | 任务包 §2 引用区全部"已生效"且校验值一致；§3 生成区非空且可重建 | `scripts/docpack.ps1 verify <任务包>` |
| 提交 | 需求侧文档无技术内容；模板头部字段与评审/确认格式齐全；FR↔AC 覆盖、接口 IF 映射与评审报告要素符合；文档引用可追溯 | `scripts/check-req-layering.ps1`；`scripts/doc-lint.ps1 -Strict`；MR 模板 |
| 迭代收尾 | 追溯矩阵与受治理文档引用结构闭合；脚本分别报告 §2 覆盖完成度，不把结构通过误认为覆盖通过 | `scripts/check-traceability.ps1 -Strict`；R10 复核 `traceability-matrix.md` §2 |
| 发布前 | 追溯矩阵 §2 覆盖完成度全部为“是/不适用”；上线特性关联 TR 与发布计划 | `scripts/check-traceability.ps1 -RequireComplete`；R10 复核 |
| 合入 | 接口文档与契约文件同 MR；文档与表结构一致；交付/评审结论附实际执行证据 | 评审（《接口设计规范》8.2、《MySQL 数据库设计规范》13.3、《Agent 协作与使用规约》5.7） |
| 提测 | 用例执行完成并有测试报告 | 《测试规范》第 8 章 |
| 上线 | 发布计划已生效，回滚方案就绪 | 《迭代管理与完成标准规范》第 5 章 |

任一不通过不得进入下一环节（《文档与知识管理规范》2.2）。

## 8. 归档

- 废弃文档不删除：保留原路径并在变更记录写明替代者，或移入 `docs/.archive/` 目录并在原文档变更记录写明替代者。
- 变更请求处理完毕后**保留在** `00-governance/changes/` 作为审计记录（不视为废弃文档，不移入 `.archive/`），不在根目录堆放。

## 9. 维护

- 每季度核对一次本索引、目录结构与实际目录。
- 规范升级：由 R10 整体替换 `docs/standards/`（不零散修改），同步检查 `AGENTS.md` 与模板引用；可运行 `scripts/sync-standards.ps1 -Source <规范源目录>` 比对 `docs/standards/` 与规范源目录，`-Apply` 执行整体覆盖。
- 模板升级：`docs/00-governance/templates/` 头部"模板版本"递增，同步更新 `templates/README.md` 索引与变更记录（模板版本的单一事实源）。
- 项目 kit 升级：由 R10 执行技能 `sdlc-install`（技能包 `sdlc-skills`）；kit 自管文件整体更新，本地改动冲突保留，Agent 生成差异与建议合并稿，R10 确认签字后合并；活文档不被覆盖。
- 外部平台文档：每季度通过 MCP 刷新登记表中的修订时间。

## 变更记录

| 版本 | 更新时间 | 更新人 | 变更内容 | 批准人 |
|---|---|---|---|---|
| v0.1 | 2026-12-21 | — | 初始版本：文档清单、编号、状态、门禁 | — |
| v0.2 | 2026-12-21 | — | 仓库/飞书两处存放；新增飞书登记表 | — |
| v0.3 | 2026-12-21 | — | 默认改为仓库 docs/，外部平台经 MCP 登记；删除重复的状态/写者列；补 scripts 与 review 目录 | — |
| v0.4 | 2026-12-21 | — | 增补 doc-inventory / doc-lint 脚本与 kit-manifest 说明；提交门禁加 doc-lint；补 kit 升级维护说明 | — |
| v0.5 | 2026-12-22 | — | 新增 `check-traceability.ps1` 门禁与脚本说明；追溯矩阵升级为双向覆盖并新增事件追溯表（见 `traceability-matrix.md` v0.3） | — |
| v0.6 | 2026-12-22 | — | kit 升级冲突处理调整为 Agent 生成差异与建议合并稿、R10 确认签字 |
| v0.7 | 2026-12-22 | — | 统一故障/安全事件文件命名为小写域前缀；测试报告补多轮次后缀；澄清废弃文档归档与 CR 保留在 `changes/` 的区别；明确模板变更记录以 `templates/README.md` 为单一事实源 | — |
| v0.8 | 2026-12-23 | — | 补评审报告模板、IF/MSG 与 REVIEW 编号；明确评审/确认格式与评审报告证据要求；写入自上而下单向变更；门禁区分结构校验与 `-RequireComplete` 覆盖完成度；补 `build-dependency-index.ps1` | — |