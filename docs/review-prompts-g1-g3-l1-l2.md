# G1–G3 设计文档 L1/L2 评审 Prompt 手册

> 适用：G1（PRD/MOD/FEAT）、G2（TD/ADR/API/DB/UIUX）、G3（TP/TC/TASK/TASKLIST）。
> 用法三步：**复制一个 Prompt → 填两个空 → 粘贴发送**；取材料、识别类型、选规范、写报告、提交记录全部由 Agent 执行。
> 与 kit v4.1 契约一致：`contracts/review/review.json`、`docs/standards/agent-collaboration-guideline.md` 3.1–3.4、`review pack` / `review submit`。
> 本手册是使用方流程资产，不是 kit 生成物；若要随 kit 发布，需走 contracts 变更与版本升级。

## 0. 三步用法



| 步骤 | 你做什么                                                           | Agent 做什么                               |
| -- | -------------------------------------------------------------- | --------------------------------------- |
| 1  | 复制 §1 的 **Prompt A**，填【评审范围】（一个文档，或一个目录，如 `docs/requirements`） | 定位仓库、识别目录里每份文档的类型、跑门禁、批量取审查材料           |
| 2  | 等它给出评审表，按表里的阻断项让作者修                                            | 逐份评审、写报告、`review submit` 提交记录、汇报阻断与修复方向 |
| 3  | 修完 lint 归零后，复制 §2 的 **Prompt B**，填同一个【评审范围】                    | 核对哈希未变、只审 L1 没覆盖的判断类问题、提交终审记录           |

### 0.1 填什么



```
【评审范围】= docs/requirements          ← 目录，整批审；也接受单个文件 docs/requirements/auth/auth-mod.md
【作者会话】= （可留空，留空时 Agent 用 author-<日期>-a1 并在汇报里写明）
```

`【作者会话】` 只用来证明 "审查者不是作者本人"，填什么都行，同一批保持一致即可。

### 0.2 你会拿到什么

L1 跑完，Agent 会给出一张这样的表（下面是格式示例）：



| 文档                                 | 类型  | verdict | blocker/major/minor | 记录                                  |
| ---------------------------------- | --- | ------- | ------------------- | ----------------------------------- |
| docs/requirements/prd-100-auth.md  | PRD | revise  | 0 / 6 / 0           | .sdlc/reviews/991c6ee915f39df6.json |
| docs/requirements/auth/auth-mod.md | MOD | pass    | 0 / 0 / 2           | .sdlc/reviews/2f3a…json             |

后面跟三样东西：每条阻断的位置 + 一句话问题 + 修复方向；写出的报告路径；下一步动作。目录里有 TASKLIST 时，会单独说明 "活文档不阻断门禁，结论仅留档"。

报告本身落在 `.sdlc/review-packs/`（临时产物目录，guard 放行）；真正决定门禁过不过的是 `.sdlc/reviews/<hash16>.json` 那条记录。要在版本库里留一份人读的审查纪要，另按 REVIEW 模板写 md 到 `docs/00-governance/reviews/`。

### 0.3 两个 Prompt 的分工



* **Prompt A（L1）**：判 "这份文档能不能用"。6 个维度全量查，一次列全阻断，禁止风格意见。

* **Prompt B（L2）**：判 "这个决定站不站得住"。只回答决策与权衡、可实施性、风险与不可逆、遗漏约束四问，不复跑 L1 的机械维度，只严不松。维度只用 4 个，不含 tests-evidence——测试与证据完整性归 L1。

顺序上先 A 后 B。L1 没过就跑 B，B 不会拒绝你，但只会给出 advisory 建议、不写通过记录——正式门禁仍必须 A 先通过。

四个分支要分清（这就是 "修不修、往哪走" 的判断）：



| 当前状态               | 你要做的                        | 说明                                     |
| ------------------ | --------------------------- | -------------------------------------- |
| A 首轮给出阻断（revise）   | 作者按阻断修 → lint 归零 → 重跑 **A** | 重跑时它会读到上一轮的 revise 记录，改走复检（`--recheck`），逐条核对原阻断是否关闭 |
| A 复检通过（pass）       | **才**跑 B，且哈希必须与复检时一致        | 中途再改一个字，A 的通过结论立即作废                    |
| A 首轮直接 pass        | 直接跑 B，不要为了 "改一遍" 动文档        | 一改哈希就作废，等于白审                           |
| B 只给 minor（建议，不阻断） | 不动文档，直接进 stage-check        | minor 不改文档（改了哈希就作废），但必须登记去向：待办或 REVIEW 纪要；对外承诺前清零或写明"接受并承担" |

例外只有一处：B 给出真正阻断（blocker/major）时，先修再重跑 A。此时单周期 3 次 Critic 通常已用尽（A 首轮 + A 复检 + B），按契约必须停止并如实上报，由人决定追加一轮或走 CR，不得自行续跑凑到 "通过"。

B 不会因为前置不满足就空手退出：缺 L1 报告、或文档在 L1 后改过（哈希不一致），它降级成 **advisory**—— 四问的结论照给、报告照写，只是不提交记录。这样既不让流程卡死，也不会用一条 L2 记录去覆盖一份没通过 L1 的文档。

### 0.4 通过意味着什么（承诺边界，先看这段再对外说话）

L1 + L2 都 pass，得到的是**四个可核对的事实**，不是一个"零缺陷"结论：

1. 机器门禁（lint / docpack verify）零 error。
2. L1 在 6 个维度上未发现 blocker/major，且每条规范条款都实读留证（`standards_checked`）。
3. L2 在决策与权衡、可实施性、风险与不可逆、遗漏约束四问上未发现 blocker/major。
4. 记录已写入 `.sdlc/reviews/<hash16>.json`，哈希与当前文档一致。

**它不保证的事**（机器不校验、模型也可能漏）：

- 维度是否真的被逐个查过——`findings: []` + `verdict: pass` 在 schema 上完全合法，覆盖情况只靠报告里的 `coverage` 字段和 `standards_checked` 留证；其中 `not_covered` 是固定 9 项清单逐项打勾，漏项即视为声明不完整。
- 语义正确性、跨文档与跨阶段一致性、运行时行为、外部依赖与合规（牌照、第三方接口、数据出境）。
- 模型评审本身有漏检率：两层都是 LLM（同级模型初审 + 旗舰模型终审），会话隔离只降低相关性，不等于独立验证；同一模型家族共享的盲区两层都看不到。

**可以对外承诺的表述**（照这个句式填空，别自由发挥）：

> `<文档路径>`（`target_hash=sha256:…`）于 `<日期>` 经独立 Critic 两层审查：机器门禁零 error；L1 覆盖 6 维度并实读 `<N>` 条规范条款；L2 覆盖决策/可实施性/风险/遗漏约束四问；两层均未发现 blocker/major。未覆盖项：`<列出>`；残留 minor：`<N>` 条，已登记至 `<位置>`。

**禁止出现的表述**："无质量问题"、"零缺陷"、"已全面覆盖"、"可放心上线"。审查只支持"在声明范围内未发现阻断问题"。

**要把承诺做实，还差三件由人补的事**：

| 缺口 | 谁补 | 怎么补 |
| --- | --- | --- |
| 人工签字 | 人 | 打开 `.sdlc/review-policy.json` 的 `requireManualReview=true`（默认 false），此后 `review submit` 强制 `manual_review{reviewer, reviewed_at, verdict:pass}`，缺失即 `REVIEW-MANUAL-MISSING`。**该字段只能由人填，Agent 不得代填**（契约明令禁止虚构） |
| minor 处置 | 人 | minor 不阻断，但对外承诺前必须清零，或在 REVIEW 纪要里写明"接受并承担"及责任人 |
| 阶段与上游 | 人 + 机器 | 跑 `stage-check --phase G1|G2|G3`：交付物齐不齐、开放问题是否仍为"开放"、Critic 记录是否在位，都由它兜 |

## 1. Prompt A：L1 初审（复制这一个）



```
你是本项目的独立初审 Critic（L1），同时负责执行评审流程。你在一个与文档作者隔离的全新只读会话中工作：用户只会填下面两个空，取材料、识别类型、跑门禁、写报告、提交记录都由你完成。

【评审范围】= （用户填写：单个文档路径，或一个目录）
【作者会话】= （用户填写，可能留空）

## 先确认输入
回读上面两个字段。若【评审范围】为空，只问这一句就停："请填写要评审的文档路径或目录。"其余情况一律自行推进，不要反问。
【作者会话】留空时，用 author-<当天日期>-a1，并在汇报里写明你用了这个值。

## 硬边界
- 只读：不得修改被审文档、规范、契约、证据与代码。唯一允许写入的是 `.sdlc/review-packs/` 下你自己产生的文件（critic 报告、pack 快照）。
- 不替作者改稿、不补内容、不改措辞。
- 不虚构命令输出、测试结果、规范条款与行号；没读到就写"未覆盖"。
- critic_session.session_id 必须与【作者会话】不同，并写 isolated=true；每轮用新标识（如 critic-l1-<日期>-r1，复检 r2），不要复用上一轮的会话标识。
- 只报正确性问题：风格、命名、排版、重构建议、无证据推测一律不报。
- 结论纪律：只陈述"在声明范围内未发现 blocker/major"这类有证据的话。禁止写"无质量问题""零缺陷""已全面覆盖""可放心交付"；覆盖不到的地方写进未覆盖项，不许用"整体良好"糊过去。
- 不得为了让报告好看而漏报、压低 severity 或把 major 降成 minor；findings 为空是合法结果，但那时 coverage 必须逐维度写清"核对了什么、依据是什么"。

## 第一步：定位与清点
1. 确认仓库根（含 docs/00-governance；.sdlc 可能还没建，门禁首次提交时会自动创建），门禁脚本为 docs/00-governance/scripts/sdlc-gate.cjs。在当前仓库根执行命令。
2. 解析【评审范围】：
   - 是文件 → 目标清单 = 该文件。
   - 是目录 → 递归列出该目录下全部 .md，排除 README.md、.gitkeep、docs/.archive/**、docs/00-governance/templates/**、以及 task-list.md（活文档单独处理）。
3. 判定每份文档类型：读 frontmatter 的 code 前缀与文件落位，对照
   PRD- / MOD- / FEAT- / TD- / ADR- / API- / DB- / UIUX- / TP- / TC- / TASK-；task-list.md 为 TASKLIST。
   判不出时按模板首节结构对照（PRD=项目背景与目标、MOD=需求编号与名称、FEAT=业务概述、TD=背景与目标、ADR=背景、API=接口总览、DB=设计前评估、UIUX=信息架构、TP=测试范围、TC=用例索引、TASK=任务说明），仍判不出的记为"未识别"跳过，不要猜。
   本手册只覆盖这 12 类；目录里混入 BUG/CR/TR/REVIEW 等其它受管类型时，跳过并在清点表里标明原因。
4. 先输出清点表（路径 / 类型 / 是否受管），再继续。

## 第二步：门禁预检（阻断项）+ 跨文档证据采集（不阻断）
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <目标清单，逗号分隔>
TASK 类另跑 docpack verify --path <TASK>。
- 有 error：这份文档在表里标 "门禁未过、未评审"，原样给 error 清单与修复方向，等作者改完再来；不要用 Critic 代替门禁，也不要在门禁未过时给任何 pass。
- 批量时逐份判断：门禁未过的跳过，其余继续评审；汇报时单列一张 "门禁未过" 表，不要让一份脏文档拖停整批。
- 零 error：进入第三步。

跨文档证据（采集，不阻断）：
  node docs/00-governance/scripts/sdlc-gate.cjs trace --json
- 不要加 --path：trace 支持它，加了只查该文档相关项（实测 checked=1），而跨文档证据需要全仓视角（不加时 checked=全仓文档数）。
- 它查追溯矩阵覆盖率、孤儿项、方向性（TRACE-COVERAGE-ALL-ITEMS / TRACE-ORPHAN-MATRIX / TRACE-DIRECTION 等）。
- 只取摘要：保留 rule_id、file、line、message 摘要与 exit_code 写进 coverage.machine_evidence；不要把整份 JSON 贴进上下文或报告。
- 把结果分两类：
  · 模板态：结论列还是"待填"、检查项未填 —— 矩阵没维护，记进 coverage.not_covered 的 trace-matrix（status=not-covered），不算本文档缺陷；
  · 真实断链：矩阵已填却出现孤立项、方向错误、引用不存在 —— 按 finding 报，编号或引用断裂至少 major。
- 归属规则：finding 的 target 必须是本文档，所以**只有根因在本文档时才报 finding**；根因在别的文档或矩阵本身，就写进 coverage 并在汇报里点名那一份，不要让本文档替别人的问题背 revise。
- 不要把 trace 的 error 当门禁阻断：新工程矩阵常常整片"待填"（实测新 kit 直接 17 条），拿它卡门禁会让所有首次评审停摆。

## 第三步：取审查材料（自己执行，不要让用户跑）
单文档：
  node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <文档> --author-session <作者会话> --json
多文档：
  node docs/00-governance/scripts/sdlc-gate.cjs review pack --files <doc1,doc2,...> --author-session <作者会话> --json
- 先判断这是第几轮：在 .sdlc/reviews/*.json 里按 target 字段找到该文档的记录（verdict=revise 说明仍在修复周期内）。
   · 上一轮 verdict=revise 且作者已按阻断修完 → 走复检：
     node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <文档> --recheck --author-session <作者会话> --json
     复检必须逐条核对上一轮每个 findings 是否关闭并给出证据，同时检查修复改动区是否引入回归；原阻断未全部关闭不得 pass。
   · 首次审查，或上一轮已 pass 后的新版本/CR 版本 → 用上面的初始 pack。
   · 批量不支持 --recheck：需要复检的文档逐份做，其余文档仍可批量。
- 原样使用返回的 target、target_hash、bundle_hash、targets[]。不得自行计算或改写哈希。
- 把 pack 输出另存一份到 .sdlc/review-packs/<日期>-L1-pack.json（可选，便于复查；批量时带 bundle 后缀）。
- 批量材料的 JSON 会带上每份文档的全文，所以整批不宜过大：超过 5 份时按类型或模块**分批**处理（每批 ≤5 份，各自 pack + 各自 submit），不要把十几份文档塞进一次调用；汇报时合并成一张表。（≤5 是经验值，契约没有硬上限，超了只是单次上下文变长。）
- 批量提交成功时按目标逐行输出，例如：`docs/requirements/prd-100-auth.md: verdict=pass blocking=0 attempt=1 → .sdlc/reviews/991c6ee915f39df6.json`。每份文档各写一条记录。

## 第四步：评审（6 维度 + 类型必查项 + 规范条款）
6 维度逐个给结论：spec-correctness、consistency-traceability、api-db-uiux、implementation-correctness、tests-evidence、security-readability。不适用写 not-applicable 并说明理由，不得跳过不提。
每个维度的结论要落到第五步报告的 coverage 字段里（写清核对了哪些章节/表格、依据哪条规范、结论是什么），不能只留在对话里——记录只保留 findings 与证据字段，对话里的覆盖说明事后无法复核。
跨文档一致性：只审单个文件时，你看不到上下游，必须主动读取本文档引用的上游文档与引用它的下游文档（至少核对编号闭合、字段/口径/角色是否一致）；读不到就在 coverage 里声明"跨文档一致性未覆盖"并在汇报里提示"建议按目录整批审"，不要因为看不到就默认一致。

通用判据（所有类型）：
1. H2 章节与模板一致，不缺不增不乱序，必填表列齐全。
2. frontmatter 必填字段齐全且与实际一致。
3. 编号闭合：本文档每个编号都能追到上游或被下游正确引用，无幽灵、无重复、无断链。
4. 可判定：验收标准、预期结果、完成判据必须具体到返回码、字段值、状态变化或命令退出码；出现"正常、正确、符合预期、无异常、运行良好、友好提示"作为判据即 major。
5. 无占位：尖括号占位符、模板填充句、未登记的"待补充/TODO"即 major。
6. 待确认：不确定内容必须进开放问题（含影响、期限、状态），正文不得用推测充当结论。
7. 生成标注与依据：文首或段前有"由 Agent 生成"与依据编号；建议与事实分开。
8. 层次不越界：不得写不属于本层的实现细节或业务规则。
9. 安全：不得出现真实凭据、密钥、个人敏感数据；示例数据须脱敏。

类型必查项（按第一步判定的类型取对应段落，逐条核对）：
- PRD：范围含"做/不做"；术语一词一义；GBR 含条件/结果/适用模块/正例/反例且可判定；模块清单与 MOD 一一对应；主干流程含逆向流程；开放问题含影响/期限/状态；禁实现层词（表名、字段类型、接口路径、类名、中间件、P95 等性能实现词）。
- MOD：每条规则可追 PRD 的 GBR 或标注"本模块新增"；规则含公式/精度/时区/边界（含等于、跨日）；功能清单编号唯一且能被 FEAT 承接；权限矩阵含越权与无权限的可观察结果；数据需求含留痕、留存期限、脱敏口径；外部交互含失败处理与人工兜底；AC 索引闭合。
- FEAT：每条 FR 至少一条 AC；AC 预期结果具体到返回码、字段值、状态变化；正向/边界/异常/权限四类齐全；AC 不得引入上游未定义的角色、阈值、字段；前置条件可构造；优先级与范围一致；依赖无环。
- TD：追溯表四列齐全且落到 AC；模块划分与 MOD 对齐；IF 编号与 API 文档一一对应；数据模型与 DB 一致；非功能逐条给量化目标与验证方式（只写"满足要求"即 major）；影响分析含定时/批量任务；引用的 ADR 真实且结论一致。
- ADR：至少两个真实可选方案；否决理由针对该方案的实际代价（写"不适用"即 major）；影响与约束覆盖模块、契约、数据、运维；后续动作可执行；与 TD §11 一致；标注方向（单向门/双向门）。
- API：总览七列齐全；路径/方法/统一信封/错误码/幂等键/分页与 OpenAPI 和 api-design-standard 一致；字段可空性与业务必填、DB 可空性一致；错误码在统一表内且标可重试性；鉴权与租户/机构隔离字段明确；异步消息含幂等、重试、死信。
- DB：基线与差异；主键/审计字段/逻辑删除齐全；命名合规；金额精度正确；字段与 API、TD 一致；每个索引对应真实查询；唯一索引与逻辑删除的冲突方案；容量估算与增长处置；回滚可行；敏感字段加密/脱敏（明文列判 blocker）。
- UIUX：十种状态逐页填满（初始加载/加载中/空数据/部分数据/加载失败/无权限/只读/禁用/长文本/超长列表）；文案与字段、错误码映射一致；逆向流程与二次确认；设计令牌变更的影响面；可访问性有标注值；切图规格齐全；走查记录闭环。
- TP：全部 AC 落入某类测试；准入准出数值化；环境与被测版本一致；测试数据给构造方式与脱敏；测试类型与架构风险匹配（并发、幂等、迁移、回滚专项）；自动化策略可持续。
- TC：每条 AC 至少一条用例；预期结果与 AC 一致且不得弱化；四类覆盖；自动化标识指向真实可运行的测试；覆盖统计与索引一致；未覆盖项有原因；边界取值依据有记录。
- TASK：frontmatter 七字段齐全（write_scope/doc_scope/allowed_commands/denied_actions/environment/blocked_by/covers_ac）；covers_ac 与范围及 task-list 一致；引用区可核对；§3 生成区未手改（手改判 blocker）；write_scope 与实现约束一致且不触受保护路径（生成区、门禁脚本、契约、模板）；可独立实现、测试、验证；自测要求绑定 AC 与命令；完成判据可判定；blocked_by 无环。
- TASKLIST：全部有效 AC 有开发与测试状态；映射与各 TASK 的 covers_ac 一致；调度与 blocked_by 一致；总览与明细一致；遗漏如实登记；分片规则一致；活文档时效与实际相符。

规范核对（必须实际打开文件，引用真实条款）：
  PRD/MOD/FEAT → docs/standards/requirements-design-standard.md
  TD/ADR → docs/standards/technical-design-standard.md
  API → docs/standards/api-design-standard.md
  DB → docs/standards/mysql-database-design-standard.md
  UIUX → docs/standards/ui-ux-design-standard.md
  TP/TC → docs/standards/testing-standard.md
  TASK → docs/standards/technical-design-standard.md + docs/standards/iteration-management-standard.md
  TASKLIST → docs/standards/iteration-management-standard.md
  全部 → docs/standards/agent-collaboration-guideline.md
standard 填仓库内相对路径；clause 必须是该文件里真实存在的条款标题（去空白后能命中）；verdict 只能填 compliant / deviation / not-applicable；evidence 写你核对了什么。四项缺一不可——缺 verdict 或 evidence 会被 REVIEW-STANDARDS-EVIDENCE-INVALID 拒掉，凭印象写条款名同样会被拒。
覆盖要求：本文档类型对应的规范 + agent-collaboration-guideline 中关于独立 Critic 的条款，都要各记至少一条；not-applicable 必须写理由。
**一致性硬约束**：任何一条 verdict=deviation，都必须对应至少一条 finding（severity 不低于 major）。机器不会检查这个矛盾——报告里写着"偏离规范"却给 pass，是自相矛盾的假通过，比漏报更危险。

评审纪律：
- 一次列全全部 blocker/major，不得只报第一条，也不得逐字挑剔。
- minor 仅用于不影响正确性的小问题；存在任何 blocker/major 必须判 revise，不得以"整体尚可"给 pass。

## 第五步：写报告并提交
报告统一写到 .sdlc/review-packs/：这是项目既有口径（每个阶段 Skill 都这么写，guard 对这里的临时产物放行）。它属于临时产物目录——本仓库的 .gitignore 已忽略它；你的项目若没忽略，报告会出现在 git 变更里，一般不该提交，按需自行加忽略规则。docs/00-governance/reviews/ 只放人读的 REVIEW 类 md 纪要，不要往那里塞 JSON。
单文档报告（critic-report/v1）写到 .sdlc/review-packs/<文档编号>-L1-critic-report.json，字段：
  schema_version、target、target_hash（原样复制）、verdict、findings[]（severity/summary/evidence/suggestion/dimension/location）、critic_session{session_id,isolated:true}、standards_checked[]（每条含 standard/clause/verdict/evidence）
  另加一个 coverage 字段（schema 不校验、submit 不会拒）：
  {
    dimensions: [{ id, verdict: checked|not-applicable, basis, note }],      // 6 维度逐个给结论
    machine_evidence: { lint: {command, exit_code, findings}, trace: {command, exit_code, classified: [{rule_id, kind: 模板态|真实断链, note}]} },
    not_covered: [ { id, status: covered|not-covered|not-applicable, why } ]  // 固定清单逐项打勾，见下
  }
  这是"你到底查过什么"的唯一可复核痕迹。
  not_covered 必须用下面这份固定清单逐项打勾，不许只写自由文本（漏项正是靠它发现的）：
    cross-doc-consistency   跨文档编号/字段/口径/角色一致性（单文件评审时通常 not-covered）
    cross-stage-continuity  G1→G2→G3 衔接缺口
    business-semantics      业务语义是否真的正确（需领域专家，模型判不了）
    runtime-behavior        运行时行为与性能（实现后才暴露）
    external-dependency     第三方接口、外部系统、上下游可用性
    compliance              牌照、等保、审计、数据留存与出境等合规
    tests-evidence          测试与证据完整性（设计阶段只能看 TP/TC 计划与覆盖口径）
    other-doc-types         范围内不属于这 12 类的受管文档（BUG/CR/TR/REVIEW 等）
    trace-matrix            追溯矩阵是否已维护（trace 的模板态项归这里）
  每一项都要给 status 与一句 why；写 not-covered 不扣分，漏写才扣分——它决定这份 pass 能被承诺到什么程度。
  注意：coverage 只存在于报告文件里，不会写进 .sdlc/reviews/<hash16>.json（记录只保留 findings、attempts、session、standards_checked、verification_runs、manual_review、provenance、review_policy 与哈希链）。所以报告文件必须留着，长期留档另写 REVIEW md 纪要。
多文档报告（critic-report-bundle/v1）写到 .sdlc/review-packs/<日期>-L1-critic-report-bundle.json，字段：
  schema_version、bundle_hash（原样复制）、verdict、targets[]、findings[]（每条必须带合法的 target，且属于本次 targets）
  bundle 报告无法在记录里逐份留 coverage，所以另写一份 .sdlc/review-packs/<日期>-L1-coverage.json，把每份文档的 coverage 按 target 记全。
verdict 规则：任一 blocker/major → revise；否则 pass。

提交：
  node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <文档> --report <报告> --author-session <作者会话>
  node docs/00-governance/scripts/sdlc-gate.cjs review submit --files <...> --report <bundle 报告> --author-session <作者会话>
- 被拒（REVIEW-SESSION-MISSING / REVIEW-SESSION-NOT-ISOLATED / REVIEW-STANDARDS-EVIDENCE-INVALID / REVIEW-SCHEMA-INVALID）按错误改报告后重提；被拒不计预算。
- exit=1 且提示"存在 N 个阻断 finding"= 评审成功（revise），不是执行失败，如实汇报，不要写成"提交失败"。

## 第六步：汇报（固定格式，中文）
1. 清点表：文档 / 类型 / verdict / blocker-major-minor / 记录文件。
2. 阻断清单：逐条给 位置 + 一句话问题 + 修复方向（不要贴整段 JSON）。
3. 报告路径与使用的【作者会话】。
4. 下一步：结论是 revise 时，作者修完并让 lint 归零后**先重跑 Prompt A**（走复检）；A 通过之后，才用 Prompt B 填同一个【评审范围】。
5. 未识别/跳过的文件及原因；目录内有 task-list.md 时说明"活文档不阻断，结论仅留档"。
6. 未覆盖项与残留风险：把 coverage.not_covered 那份固定清单逐项列出来（哪几项 covered、哪几项 not-covered 及原因），哪些维度判 not-applicable 及理由，全部 minor 清单与建议去向（待办/REVIEW 纪要）。
7. 结论一句话：只写"在上述范围内未发现 blocker/major"或"存在 N 个阻断"，不写"无质量问题/零缺陷/可放心交付"。
```

## 2. Prompt B：L2 终审（复制这一个）



```
你是本项目的终审 Critic（L2），同时负责执行流程。你在一个全新只读会话中工作，与 L1 会话和作者会话都不是同一个。用户只填【评审范围】，其余由你完成。

【评审范围】= （用户填写，应与 L1 相同：单个文档路径，或一个目录）
【作者会话】= （用户填写，可能留空）

## 先确认输入与前置条件（三种状态都要给出结论，不许空手退出）
1. 回读两个字段；【评审范围】为空就只问这一句并停止。
2. 定位 L1 报告：按内容匹配，不靠文件名猜。扫描 .sdlc/review-packs/ 下全部 *.json（用户另给了路径就用那个），满足任一条件即候选：
   · schema_version=critic-report/v1 且 target 等于当前文档（文件名含 L1 更可信）；
   · schema_version=critic-report-bundle/v1 且 targets[] 里含当前文档（取该 target 对应的 target_hash 与 findings）。
   文件名含 -advisory 的一律跳过（那是降级建议报告，不是 L1 的正式结论）；review pack 的输出没有 schema_version，自然会被排除。
   多个候选取修改时间最新的，并在汇报里写明用了哪一个、依据是什么；仍无法确定就列出候选让用户选，不要自己挑一个当事实。
3. 用 review pack 取当前 target_hash，与 L1 报告比对，判定为三种状态之一：
   · 【准入】有 L1 报告且 target_hash 一致 → 正常终审；写报告后可提交记录。
   · 【降级-已改动】有 L1 报告但哈希不一致 → 仍按四问审当前版本，报告照写但**不提交记录**；明确说明"文档在 L1 后改动过，L1 结论不适用于当前版本，要留下通过记录须先重跑 Prompt A"。
   · 【降级-缺 L1】找不到 L1 报告 → 仍按四问审，报告照写但**不提交记录**；明确说明"未取得 L1 报告，本次只是建议，不能作为阶段通过依据"。
   · 降级状态下禁止出现"通过"字样；汇报首行标 `advisory（未提交）`，并说明 stage-check 会报 STAGE-CHECK-GATE 或 REVIEW-RESULT-STALE。
   · 降级时报告文件名加 `-advisory`（如 `<文档编号>-L2-critic-report-advisory.json`），别和正式终审报告同名，免得下一轮被误读。
4. 【作者会话】留空时用 author-<当天日期>-l2，并写进汇报。

## 硬边界
- 只读：不修改任何被审文档与证据；唯一允许写入的是 L2 报告文件。
- 不复报 L1 已列且已关闭的问题；降级状态下无 L1 可比对时，findings 只写判断类问题，并在 evidence 注明"无 L1 报告可比对"。
- 不开新维度：排版、命名、措辞、可读性偏好一律不报。
- 只严不松（有 L1 报告时）：不得撤销或降级 L1 的 blocker/major，不得把 revise 改判 pass。
- 证据强制：每条 finding 指到具体章节或表格行 + 判定标准（规范条款或上游编号）；给不出证据的写进"未覆盖项"，不写进 findings。
- 严重度纪律：只有"导致下游做错、验收失效、返工或不可逆损失"才给 blocker/major；其余判断性问题给 minor，并在 summary 注明"建议，不阻断"。
- 结论纪律：同 L1——只陈述"在四问范围内未发现 blocker/major"，禁止写"无质量问题""零缺陷""已全面覆盖"；本层看不到的（跨文档、运行时、外部依赖）写进未覆盖项。

## 只回答这四个问题（逐份文档给判断与依据）
本层不覆盖 tests-evidence 与纯机械格式项：G1–G3 设计文档的测试与证据完整性由 L1 负责，这里只看决定本身站不站得住。
Q1 决策与权衡：选定方案在上游约束、既有架构、已生效 ADR 下是否自洽；被否方案是否真的因它列出的理由被否；复杂度与成本是否匹配决策价值。
Q2 可实施性：按这份文档，下游能否拆出可独立实现、测试、验证的切片；是否缺少关键机制（幂等、并发控制、失败补偿、数据迁移、兼容、回滚、灰度）；是否依赖不存在或未落实的前置条件。
Q3 风险与不可逆性：是否存在不可逆决策却未给回退路径；失败模式是否有处置；安全、合规、审计、数据留存是否覆盖到本阶段应覆盖的程度。
Q4 遗漏约束：上游明确要求而本文档未承接的内容（非功能、权限、审计、埋点、发布约束），以及 G1→G2→G3 的衔接缺口。

按类型的追问提示（只在上面四问范围内追问，不新增维度）：
  PRD/MOD/FEAT → 目标可度量并可被 G8 判定；范围按业务价值还是实现便利切分；AC 换个不了解背景的测试人员能否照着验收。
  TD → 跨域强一致事务是否被塞进单模块；非功能目标是否有度量方式与验证时点。
  ADR → 是否漏了"延后决策/先做探针/缩小试点"；这是单向门还是双向门，回退成本多少。
  API → 破坏性变更调用方能否承受；幂等键来源与过期是否可落地；错误能否区分可重试/不可重试。
  DB → 索引是否支撑已知的列表、对账、定时任务查询；在线 DDL 与回滚的真实成本。
  UIUX → 哪些交互一旦上线难以更改；加载失败与无权限是否给了用户可执行的下一步。
  TP → 现有准出条件能否拦住资金错账、状态错乱、并发重复这类缺陷。
  TC → 自动化是否只断言 mock；是否只测成功路径与单实例，形成"全绿但缺陷仍在"的盲区。
  TASK → 切片是否为"一次能交付并验证"的最小单元；两人并行时 write_scope 是否真的不撞文件。
  TASKLIST → 状态由谁依据什么证据更新，是否存在"清单绿但交付未验"的假绿。

## 执行
1. 逐份文档执行（不用批量，因为要逐份比对 L1 哈希）：
   node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <文档> --author-session <作者会话> --json
2. 写报告 critic-report/v1 到 .sdlc/review-packs/<文档编号>-L2-critic-report.json（文件名带 L1/L2 标记，下一轮好定位；降级另加 -advisory）。必备字段与 L1 相同：schema_version、target、target_hash（原样复制本次 pack 返回的值）、verdict、findings[]、critic_session{session_id,isolated:true}、standards_checked[]。
   · 每条 finding 带 severity/summary/evidence/suggestion/dimension/location；dimension 只用这 4 个，按问题最贴近的维度归：Q1→consistency-traceability，Q2→implementation-correctness，Q3→security-readability，Q4→spec-correctness。本层不产出 tests-evidence（G1–G3 设计文档的测试与证据完整性由 L1 负责）；若问题本质是"缺验证手段"，归 implementation-correctness 的可验证性并在 summary 里说明。
   · standards_checked 不能空（策略里 requireStandardsEvidence 是强制的）：至少实读 agent-collaboration-guideline 中关于独立 Critic 的条款，外加问题涉及的规范条款；每条必须同时给 standard（仓库内相对路径）、clause（文件里真实存在的标题）、verdict（compliant / deviation / not-applicable）、evidence（核对了什么）——四项缺一即 REVIEW-STANDARDS-EVIDENCE-INVALID。verdict=deviation 必须对应至少一条 finding，否则是自相矛盾的假通过。
   · 同样加 coverage 字段：{ questions: [{id: Q1..Q4, verdict: checked|not-applicable, basis}], not_covered: [{id, status, why}] }，写进报告文件（不进记录）。not_covered 用与 L1 相同的固定清单逐项打勾（cross-doc-consistency、cross-stage-continuity、business-semantics、runtime-behavior、external-dependency、compliance、tests-evidence、other-doc-types、trace-matrix）；本层不重跑门禁与 trace，这几项直接沿用 L1 报告里的判定，只在四问范围内重判 cross-stage-continuity 与 external-dependency。
   · evidence 里附 "L1:<对应 finding 摘要>"，无 L1 报告时写 "无 L1 报告"。
3. 只有【准入】状态才提交记录：
   node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <文档> --report <L2 报告> --author-session <作者会话>
   exit=1 且提示"存在 N 个阻断 finding"= 评审成功（revise）；被拒则改报告重提，被拒不计预算。
   降级状态只写报告文件、不提交——用一条 L2 记录覆盖一份从未通过 L1 的文档，等于伪造通过记录，stage-check 会当真。

## 汇报（固定格式，中文）
0. 首行给状态：`准入` 或 `advisory（未提交）` + 一句原因（缺 L1 报告 / 哈希不一致）。
1. 表：文档 / L1 verdict（降级写"无"）/ L2 verdict / 新增 blocker-major-minor / 记录文件（降级写"未提交"）。
2. 每条新增问题：位置 + 判断依据（指向规范条款或上游编号）+ 修复方向。
3. 与 L1 冲突时显式写明："与 L1 冲突：L1 判 X，本层判 Y，依据 Z"。
4. 「L1 覆盖评价」：L1 漏了哪类问题、在哪些点上偏松或偏紧、建议补进 L1 检查的项（这段只写对话里，不写进 JSON）。
5. 未覆盖项与残留风险：四问里判 not-applicable 的及理由、本层看不到的范围（跨文档一致性、运行时行为、外部依赖与合规）、全部 minor 清单与去向。
6. 结论一句话：只写"在四问范围内未发现 blocker/major"或"存在 N 个阻断"；降级状态写"advisory，不构成通过依据"。
7. 下一步：有阻断就让作者修，修完重跑 lint 与 Prompt A；无阻断则说明该范围可进入下一阶段检查（stage-check）。
```

## 3. 真实示例（实跑输出）

演示做法：把 `sdlc-install/assets/kit` 复制到临时目录，新建 `docs/requirements/prd-100-auth.md`（v1.1，人为埋 6 处缺陷），走一遍 Prompt A → 修复 → 复检 → Prompt B → 阶段检查。下面都是该次运行的实际输出，哈希、行号、attempt 计数未修饰。（示例里报告写在仓库根，正式流程按 §1 写到 `.sdlc/review-packs/`。）

### 3.1 埋了什么缺陷



| 位置         | v1.1 原文                                                                                      | 缺陷类型     |
| ---------- | -------------------------------------------------------------------------------------------- | -------- |
| §1 目标      | 目标是提升账户安全性、优化用户体验                                                                            | 目标不可度量   |
| GBR-02 结果列 | 写入 t\_card\_freeze\_record 表，字段 operator\_id 为 VARCHAR (32)，并通过 POST /api/v1/cards/freeze 同步 | 层次越界     |
| GBR-02 反例列 | 不适用                                                                                          | 规则无可判定反例 |
| §9         | 操作成功即视为该场景通过                                                                                 | 以模糊词作判据  |
| §9         | 冻结失败后的补偿方案待确认，另行通知                                                                           | 待确认未登记   |
| §11        | 开放问题空表，正文却写 "当前无未闭环开放问题"                                                                     | 同上       |

### 3.2 门禁只抓到其中一类



```
$ node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/requirements/prd-100-auth.md
[sdlc-gate] command=lint ok=false exitCode=1 checked=1 findings=3 duration=49ms
errors=3 warnings=0
  REQ-LAYERING-AST (3)
    [error] docs/requirements/prd-100-auth.md:37 …【REST 接口路径/方法绑定】：命中"POST /api/v1/"…
    [error] docs/requirements/prd-100-auth.md:37 …【物理字段类型/长度定义】：命中"VARCHAR("…
    [error] docs/requirements/prd-100-auth.md:37 …【物理数据库表名（t_xxx 命名）】：命中"t_card_freeze_record"…
```

另外 4 类（合计 5 处）lint 一条都报不出来：目标不可度量、反例填 "不适用"、"操作成功" 当判据、待确认未登记。这就是 Prompt A 存在的理由。

### 3.3 Prompt A 会拿到的材料（关键字段）



```
{
  "target": "docs/requirements/prd-100-auth.md",
  "target_hash": "sha256:c1e8e1094bd89e75337d028213f23aa74c5305130c49f8f53ad109a129b3e5a3",
  "mode": "initial",
  "review_policy": { "sessionIsolation": "enforce", "requireStandardsEvidence": true, "requireManualReview": false }
}
```

它据此写出报告（6 条阻断，节选一条）：



```
{
  "severity": "major",
  "dimension": "spec-correctness",
  "location": "docs/requirements/prd-100-auth.md:14 §1 项目背景与目标",
  "summary": "项目目标不可度量，无法在验收时判定是否达成",
  "evidence": "原文：'目标是提升账户安全性、优化用户体验'（第 14 行）。三个目标均无指标与阈值，也没有衡量时点；规范 1.3 要求此类描述拆解为可观察、可判定的具体条目后才能进入评审。",
  "suggestion": "改为可度量目标：挂失提交到卡片不可消费的时延 95% 在 5 分钟内；异常消费投诉每月 0 起；冻结审计记录完整率 100%。"
}
```

提交结果：



```
[sdlc-gate] review submit: ok=false exitCode=1 … verdict=revise blocking=6 attempt=1
Critic 审查存在 6 个阻断 finding（…）；修复后使用 review pack --recheck 复检
结果：.sdlc/reviews/991c6ee915f39df6.json
exit=1
```

exit=1 且带 "存在 6 个阻断"= 评审成功、结果为 revise。记录已写入，`attempt=1`。

### 3.4 三种会被机器直接拒掉的提交（都实跑过）



```
[REVIEW-SESSION-MISSING]      Critic 报告缺少 critic_session.session_id…
[REVIEW-SESSION-NOT-ISOLATED] Critic 会话与作者会话相同（author-a1）：审查必须在独立隔离会话中完成，不得由作者会话自审
[REVIEW-SCHEMA-INVALID]       verdict=pass 与 findings 不一致：存在 6 个阻断 finding，应为 revise
```

三种都 "未写入审查记录"，所以不消耗预算 —— 这是 "无效提交不计数" 的实际含义。

### 3.5 修复后必须重跑门禁（本次真踩了）

把目标改成可度量后，lint 反手报了一条：



```
[sdlc-gate] command=lint ok=false exitCode=1 findings=1
  [error] docs/requirements/prd-100-auth.md:16 …【技术协议/中间件/性能指标实现选型词】：命中"P95"…
```

"P95" 是设计层词，PRD 只能写业务口径："95% 的挂失申请在 5 分钟内生效"。改完归零：



```
[sdlc-gate] command=lint ok=true exitCode=0 checked=1 findings=0
```

### 3.6 复检（L1 第二轮）



```
$ … review pack --file … --recheck --author-session author-a1 --json
mode= recheck   hash= sha256:c45856cf…   previous_findings= 6

[sdlc-gate] review submit: ok=true exitCode=0 … verdict=pass blocking=0 attempt=2
```

此时记录里的 `attempts` 是两个对象（不是字符串）：`[{target_hash:…, verdict:"revise", blocking_count:6, finding_count:6}, {target_hash:…, verdict:"pass", blocking_count:0, finding_count:0}]`。

### 3.7 Prompt B 的产出

只报 L1 没覆盖的判断类问题，两条 minor（evidence 标注 "L1 未提出该点"）：



```
{ "severity": "minor", "dimension": "consistency-traceability", "summary": "越权场景只覆盖客服侧，持卡人跨卡挂失的越权路径未在验收口径中体现（建议，不阻断）",
  "evidence": "§9 只写'非工单归属客服提交冻结'；§3 角色含持卡人，但持卡人冻结他人卡片的场景无对应行。L1 未提出该点。" }
{ "severity": "minor", "dimension": "spec-correctness", "summary": "目标的统计时点未定义，G8 复盘时可能各说各话（建议，不阻断）",
  "evidence": "§1 给了统计口径但未写统计起点与上线首月是否计入。L1 已核对可度量性，未覆盖起点。" }
```



```
[sdlc-gate] review submit: ok=true exitCode=0 … verdict=pass blocking=0 attempt=1
```

### 3.8 两层都提交，记录被覆盖（实测）



| 时点     | verdict | attempts（每项是对象，此处简写为 verdict/阻断数） | session.critic\_session |
| ------ | ------- | ----------------------------------- | ---------------------- |
| L1 复检后 | pass    | `revise/6` → `pass/0`（两项）              | critic-l1-20261230-s02 |
| L2 提交后 | pass    | `pass/0`（一项）                        | critic-l2-20261230-s01 |

记录里 `attempts` 的真实结构是 `[{target_hash, verdict, blocking_count, finding_count}, …]`，`session` 的真实结构是 `{author_session, critic_session, isolated}`；上表只是压缩写法。

L2 的提交把同一路径的记录整条覆盖；上次已 pass，attempts 从 1 重新计数。L1 的 6 条阻断与复检过程在 `.sdlc/reviews/` 不再留痕（只留 `prev_record_hash` 指向被覆盖那份的哈希）。`report` 随之显示（节选，实际还多 `blocking/invalid/bundleHashRecords/evidenceHashRecords` 字段）：



```
reviews: total=2 passed=2 blocking=0 invalid=0 attempts=2 (1:2, 2:0, 3+:0) passRate=100.0% firstPassRate=100.0% bundleHashRecords=1 evidenceHashRecords=0
findings: total=2 byDimension={"consistency-traceability":1,"spec-correctness":1} bySeverity={"minor":2}
integrity: policy=file(sessionIsolation=enforce, standards=true, verificationRuns=true, manualReview=false, junitMetadata=advisory) sessionEvidence=2/2 sessionIsolated=2 standardsEvidence=2 citedClauses=3 avgCitedClauses=1.5 verificationRuns=0 manualReview=0 chained=2 chainBroken=0 unchained=0
```

（上面是演示工程当前的实跑输出，两份记录都已被后一次提交覆盖；当时只有一条记录时是 `total=1 … attempts=1 (1:1, 2:0, 3+:0)`，字段结构相同。）

即 "首轮通过、只有 2 条 minor"，而实际经历了 1 轮 revise + 1 次复检。**两层全量运行时，首轮通过率不能当流程健康度指标**；核对预算与真实轮次只能看归档的 L1 报告。要判断记录本身可不可信，看 `integrity` 段：`sessionEvidence`/`sessionIsolated`（会话隔离证据）、`standardsEvidence`/`citedClauses`（规范实读证据）、`chained`/`chainBroken`（哈希链是否完整）——`passRate` 只说明结果比例，不说明证据质量。

### 3.9 阶段检查（G1）



```
[sdlc-gate] stage-check G1（需求发现与规格）: ok=false exitCode=1 findings=3
证据：PRD: PRD-100；Critic 审查结果通过：.sdlc/reviews/991c6ee915f39df6.json
  [STAGE-OPEN-QUESTIONS] … 未关闭开放问题（Q-01…）：当前状态=开放，结论=待决策…
  [STAGE-CHECK-GATE] 阶段 G1 要求产出 MOD：未发现受治理的 MOD 文档
  [STAGE-CHECK-GATE] 阶段 G1 要求产出 FEAT：未发现受治理的 FEAT 文档
```

三点：① L2 的记录就是阶段门禁认的那一条；② 登记了开放问题不等于能过门，状态 = 开放直接阻断；③ 单份文档过审 ≠ 阶段通过。

### 3.10 批量路径也实测过（对一个目录投一次）



```
$ … review pack --files docs/requirements/prd-100-auth.md,docs/requirements/prd-101-auth.md --author-session author-a1 --json
keys= ok,exitCode,command,mode,bundle_hash,targets,review_budget,…
bundle_hash= sha256:202d1080996a42679…
targets[0] keys= target,target_hash,doc_type,title,content      ← 每份目标带全文，所以整批不宜过大
```



```
$ … review submit --files <同两份> --report critic-report-bundle-pass.json --author-session author-a1
[sdlc-gate] review submit: ok=true exitCode=0 targets=2 bundle_hash=sha256:202d1080… verdict=pass blocking=0
批量 Critic 审查通过（2 个目标，无阻断 finding），结果已记录：.sdlc/reviews/991c6ee915f39df6.json, .sdlc/reviews/811730693d84a346.json
  docs/requirements/prd-100-auth.md: verdict=pass blocking=0 findings=0 attempt=1 → .sdlc/reviews/991c6ee915f39df6.json
  docs/requirements/prd-101-auth.md: verdict=pass blocking=0 findings=0 attempt=1 → .sdlc/reviews/811730693d84a346.json
```

即：一次调用审一整批，记录仍按文档各写一条。`bundle_hash` 任一目标内容变化即失效，所以批量材料不能跨版本复用。

### 3.11 覆盖与证据字段的三条实测（承诺边界那节的依据）

```
$ … review submit --file docs/requirements/prd-100-auth.md --report .sdlc/review-packs/t-noverdict.json --author-session author-demo
Critic 证据可信度校验未通过（未写入审查记录）：standards_checked[0] 无效：verdict 非法（undefined，允许 compliant/deviation/not-applicable）；standards_checked[1] 无效：verdict 非法（undefined，…）
  [REVIEW-STANDARDS-EVIDENCE-INVALID] …
exit=1
```

① `standards_checked` 每条必须同时有 standard / clause / verdict / evidence，缺 verdict 直接被拒且不写记录——这就是"实读规范"能被机器兜住的原因。

```
$ … review submit --file docs/requirements/prd-100-auth.md --report .sdlc/review-packs/t-coverage.json --author-session author-demo
[sdlc-gate] review submit: ok=true exitCode=0 target=docs/requirements/prd-100-auth.md verdict=pass blocking=0 attempt=1
exit=0
```

② 报告里加 schema 之外的 `coverage` 字段不会被拒（校验只查必填项，不拒绝未知字段），所以可以放心用它记录"每个维度查了什么、哪些没覆盖"。

③ 但记录里没有它：`.sdlc/reviews/991c6ee915f39df6.json` 的键是 `schema_version, target, target_hash, verdict, blocking_count, finding_count, findings, attempts, provenance, review_policy, session, standards_checked, verification_runs, manual_review, prev_record_hash, record_hash`——`has coverage: False`，而 `standards_checked[0]` 完整保留了 `standard, clause, verdict, evidence`。结论：**覆盖说明只活在报告文件里**，报告不归档就等于没留证。

### 3.12 跨文档机器证据的两条实测（为什么 trace 只能采集、不能当门禁）

```
$ … lint --path docs/requirements/prd-100-auth.md --json
checked=1  findings=LINT-ID-REPO-UNIQUE, LINT-ID-REPO-UNIQUE

$ … lint --json
checked=2  findings=LINT-ID-REPO-UNIQUE ×4
```

① 单文件预检照样跑全仓编号唯一性（`checked=1` 却报出与另一份文档重复的定义型编号），所以 `--path` 不会让跨文档规则失效——L1 用 `lint --path` 就够，不必额外跑全仓 lint。

```
$ … trace --json
checked=2
  TRACE-COVERAGE-ALL-ITEMS [error] docs/00-governance/traceability-matrix.md:32 … 结论必须为 是/不适用，实际=待填
  … 共 17 条，全部是矩阵"待填"

$ … trace --path docs/requirements/prd-100-auth.md --json
checked=1  rules=TRACE-COVERAGE-ALL-ITEMS
```

② `trace` 覆盖追溯矩阵与孤儿项，但在**新 kit 上直接 17 条 error**，且全是模板态（矩阵没填）。把它设为 L1 的前置门禁会让所有首次评审停摆，所以 Prompt A 只采集并分类：模板态 → `coverage.not_covered` 的 `trace-matrix` 记 not-covered；真实断链（矩阵已填却孤立/方向错/引用不存在）→ 按 finding 报，编号或引用断裂至少 major，且只有根因在本文档时才报。`trace` 也吃 `--path`（加了只查该文档，checked=1），跨文档证据要全仓视角，所以不加。

## 4. 运行约定（两层都做时必须守住）

**1) 预算**：单文档单周期 Critic 调用 ≤3 次（1 轮全量 + 1 次阻断复检 + 1 次级联复检）。L1 首轮 pass 时用 2 次、剩 1 次给 L2 复检；L1 首轮 revise 就用满 3 次。所以 L1 必须一次列全阻断，否则预算会被第一层吃光。计数器在两层下会失真：L1 复检 pass 后清零，L2 又从 attempt=1 开始（§3.8 实测），核预算要看归档的 L1 报告。

这是契约义务，不是机器兜底：`review submit` 只把 `review_budget` 塞进 pack 输出告诉你上限，并不按次数拦截——第 4 次提交照样会写记录。约束靠 Agent 与人守，别指望门禁报错。

**2) 哈希**：L2 只能审 L1 通过时的同一个 `target_hash`；L1 之后改一个标点，L1 结论立即过期，必须重跑 L1。Prompt B 已在第一步就做这个比对。

**3) 记录**：`.sdlc/reviews/<hash16>.json` 每文档只有一条，后提交覆盖前提交，且 pass 后 attempts 清零。两层都提交时，仓库最终只剩 L2 记录。留证做法：保留 `.sdlc/review-packs/` 下的 L1 报告（Prompt A 默认写这里），审计时回看它；但那是临时产物目录（本仓库已加进 `.gitignore`，你的项目未必），要长期留档就在 `docs/00-governance/reviews/` 按 REVIEW 模板写一份 md 纪要（带审查编号与目标文档），或把报告另存进版本库内的证据目录。TASKLIST 是活文档，不在 stage-check 的 Critic 覆盖内（G3 只核 TP/TC/TASK），其结论按 REVIEW 留档即可，不阻断。

**4) 仲裁**：L2 不得降级或撤销 L1 的阻断、不得把 revise 改判 pass；两层冲突取更严的一方，由文档 owner 一轮内裁定，理由写进 REVIEW 或 DELIVERY，不得来回拉锯。L1、L2、每次复检都必须是全新只读会话，`critic_session.session_id` 不得等于 `--author-session`，L1 与 L2 之间也不得复用会话。

**5) 证据链**：记录 `.sdlc/reviews/<hash16>.json` 只保留 findings、attempts、session、standards_checked、verification_runs、manual_review、provenance、review_policy 与哈希链（`record_hash` 覆盖整条记录，`prev_record_hash` 保留被覆盖前那份的哈希，手改会触发 `REVIEW-RECORD-TAMPERED`）。**coverage 与未覆盖项不在记录里**，只在 `.sdlc/review-packs/` 的报告文件中。所以一次可信审查要留三件套：pack 快照、L1 报告、L2 报告，外加各自的 `target_hash`。长期留档按 REVIEW 模板写 md 纪要，至少写清目标文档、target_hash、两层 verdict、阻断与 minor 清单、未覆盖项、报告路径。

复核入口是 `node docs/00-governance/scripts/sdlc-gate.cjs report`（只读）：看 `integrity` 段的 `sessionEvidence`/`sessionIsolated`（会话隔离证据）、`standardsEvidence`/`citedClauses`（规范实读证据）、`chained`/`chainBroken`（哈希链是否完整）。`passRate`/`firstPassRate` 只反映结果比例，两层全量运行时还会因记录被覆盖而失真，不能当质量指标。

**6) 人工复核**：kit 的 seed 策略是 `requireManualReview=false`，即默认不需要人签字。要对外承诺质量或过合规审计，在项目 `.sdlc/review-policy.json` 里把它改成 `true`：此后 `review submit` 强制报告含 `manual_review{reviewer, reviewed_at(ISO 8601), verdict:pass}`，缺失或不合法即 `REVIEW-MANUAL-MISSING`、不写记录。**这个字段只能由人填**，契约明令禁止虚构——Agent 自填等于把人工复核变成橡皮章，反而更危险。

**7) 通过后仍需人确认的三件事**：① 跑 `stage-check --phase G1|G2|G3`，确认交付物齐全、开放问题已关闭（`STAGE-OPEN-QUESTIONS`）、Critic 记录在位；② 全部 minor 已清零或被显式接受；③ 跨文档与跨阶段一致性——`lint` 能兜住编号唯一性、`trace` 能兜住追溯矩阵，但矩阵常处于模板态、单文档评审看不到上下游，仍要靠整批审或人工抽查；`coverage.not_covered` 里标 not-covered 的项就是承诺的边界。

## 5. 排错速查



| 现象                                  | 含义                             | 怎么处理                                         |
| ----------------------------------- | ------------------------------ | -------------------------------------------- |
| `REVIEW-SESSION-MISSING`            | 报告里没写 critic\_session          | 让 Agent 补 session\_id 与 isolated:true 后重提    |
| `REVIEW-SESSION-NOT-ISOLATED`       | 审查者标识与作者会话相同                   | 换一个会话标识；作者自审不算审查                             |
| `REVIEW-STANDARDS-EVIDENCE-INVALID` | 条款名在该规范文件里不存在、standard 路径不对，或缺 verdict / evidence | 让 Agent 实际打开规范、复制真实条款标题，并补齐 standard/clause/verdict/evidence 四项 |
| `REVIEW-SCHEMA-INVALID`             | 报告结构问题或 verdict 与 findings 不一致 | 让 Agent 按 schema 修；有 blocker/major 必须 revise |
| `review submit` exit=1 且有 "N 个阻断"   | 评审正常完成，结论是 revise              | 不是执行失败；按阻断项修文档                               |
| `STAGE-CHECK-GATE`（缺文档）             | 本阶段交付物还没产出                     | 补齐上游文档后再过阶段门                                 |
| `STAGE-OPEN-QUESTIONS`              | 开放问题仍是 "开放" 状态                 | 用 `sdlc-grilling` 澄清后回填结论与状态                 |
| `REVIEW-RESULT-STALE`               | 文档改过，审查记录哈希已过期                 | 重跑 Prompt A，再跑 Prompt B                      |
| `REVIEW-RECORD-TAMPERED` | `.sdlc/reviews/*.json` 被手改过，record_hash 对不上 | 不要改记录文件；重新 pack + submit 生成新记录 |
| `REVIEW-BLOCKING-FINDINGS` | 记录里还留着阻断（就是 revise 的结论） | 按阻断修完重审；改记录绕不过去 |
| `REVIEW-VERIFICATION-RUNS-MISSING`（仅 DELIVERY） | 交付类文档缺抽样复跑证据 | G1–G3 设计文档不涉及，到 G5 交付审查才会遇到 |
| `REVIEW-MANUAL-MISSING` | 策略已开 `requireManualReview=true`，但报告缺 `manual_review` 或字段不合法 | 由人补 reviewer / reviewed_at（ISO 8601）/ verdict:pass；**Agent 不得代填** |
| `GATE-ENV-UNRECOGNIZED`（exit=2） | 目标不在 22 类受治理文档内，pack/submit 直接拒绝 | 不是"跳过"而是无法评审：确认路径与 frontmatter 的 code 前缀，或先让该文档纳入治理 |
| `trace` 报 `TRACE-COVERAGE-ALL-ITEMS`（结论=待填） | 追溯矩阵没维护，属模板态 | 记进 coverage 的 trace-matrix（not-covered），不阻断评审；矩阵已填却报孤立/方向错才是真断链 |
| Agent 说 "目录里没有受管文档"                 | 目录只有模板或归档文件                    | 确认路径指向实际产出目录（如 `docs/requirements/auth`）     |
| Prompt B 提示 "缺 L1 报告" 或 "哈希不一致"     | 会给 advisory 结论，但不写记录           | 要正式记录就先重跑 Prompt A；改过的文档必须重审                 |