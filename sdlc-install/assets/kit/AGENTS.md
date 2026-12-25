# AGENTS.md

本文件是 Agent 在本仓库工作的唯一入口。它只规定四件事：规范在哪、文档放哪、按什么顺序读、一次任务装哪些上下文。规范内容以 `docs/standards/` 为准，本文件不复述。

## 一、规范库

| 内容 | 位置 | 说明 |
|---|---|---|
| 研发规范（17 份） | `docs/standards/` | 随 kit 分发的规范副本（加 `AGENTS.md` 索引共 18 个 .md），随仓库版本管理，整体替换式升级 |
| 规范清单与任务映射 | `docs/standards/AGENTS.md` | **每个任务先读这一份**：规范清单、读取优先级、任务类型与章节映射 |

## 二、文档存放

文档**默认放在本仓库 `docs/` 内**，与代码同版本管理。确需放在飞书等外部平台的文档，在 `docs/README.md` §3 登记；正文只在外部平台，仓库不保存副本，读写一律通过 **MCP**（如飞书文档 MCP），不得用浏览器抓取或手工导出。

| 目录 | 内容 |
|---|---|
| `docs/requirements/` | L1 需求总纲、L2 模块需求文档、L3 特性卡 |
| `docs/design/<域>/` | 技术方案、ADR、接口文档与契约、数据库设计、UI/UX 设计稿与标注 |
| `docs/tasks/<域>/<特性>/` | 任务包、交付说明 |
| `docs/testing/<域>/` | 测试计划、用例集、测试报告、缺陷清单 |
| `docs/project/` | 迭代计划、发布计划与记录 |
| `docs/operations/` | 值班手册、故障复盘、安全事件 |
| `docs/00-governance/` | 所有权矩阵、单一事实源规则、追溯矩阵、设计决策记录、变更请求、审计/评审报告、脚本、模板、示例 |
| `docs/standards/` | 规范副本 |

各文档的写者、路径见 `docs/00-governance/ownership-matrix.md`；事实归属见 `docs/00-governance/ssot-rules.md`。

## 三、读取顺序

1. 读 `docs/standards/AGENTS.md` 第二、三节，确定本任务触发的规范与章节。
2. 读《Agent 协作与使用规约》第 2–5 章与附录 B（P0，每任务必读）。
3. 起草或编码前运行上下文装配 `node docs/00-governance/scripts/sdlc-gate.cjs context build --skill <技能名> --role <角色> --actor <自然人id> [--output <受管类型>] [--feature <FEAT编号>|--task <TASK编号>]` 获取本技能规则卡与上游切片（多输出技能严格模式必须显式 `--output`；新建 TASK 时仓库尚无该 TASK，不得传 `--task`，改用 `--feature` 或省略，先起草保存 TASK 文件再 `docpack build/verify`；`--task` 仅用于修订已有 TASK）；读任务包 §2 `table:task-refs` 的「需读章节」列声明的上游选择器（已内嵌于 §3 生成区的直接读生成区）。注意：任务包按当前固定 H2 组织，应读规范由 `docs/standards/AGENTS.md` + `context build` 决定。
4. 冲突时按 `docs/standards/AGENTS.md` 第二节的优先级判定。

## 四、任务起点

开发类任务的唯一入口是任务包，位于 `docs/tasks/<功能域>/<特性>/`。没有任务包不得开工；任务包 §2 引用区中的上游文档须为 ctx.docs 内受治理文档并处于契约状态：一般须「已生效」（`effective`），TC 为 `reviewed`/`locked`（严格模式须有效人类签名终审卡链、永不 `effective`），仅精确匹配的例外补偿 TASK 对其 target 豁免 `effective`，BUG 等非签发类型按契约状态（不走 `approve`/`effective` 状态机）。

任务包采用三层结构（详见 `docs/00-governance/ssot-rules.md` 第 3 节）：

| 区 | 负责角色与确认方式 | 内容 | Agent 可否操作 |
|---|---|---|---|
| A 编写区（§1、§4–§9） | R6 开发负责人（Agent 起草，R6 确认） | 目标、范围、允许/禁止操作、任务清单、实现约束、自测口径、风险 | 可起草并填齐可推导内容；Agent 只写 `draft`，不得执行 `approve`/`review-card-sign` 或代填评审/签发人 |
| B 引用区（§2 `table:task-refs`） | R6 确认，机器校验 | 上游编号、来源、仓库相对定位路径、`需读章节`（只写选择器如 `§4, §7`/`全文`，不写中文标题）；`版本`/`状态`/`校验值` 由 `docpack build` 自动回填 | 可起草 `引用的文档`/`来源`/`定位`/`需读章节`；改 `需读章节` 后必须重跑 `docpack build`，否则 `verify` 报三方集合不一致 |
| C 生成区（§3） | 工具 `node docs/00-governance/scripts/sdlc-gate.cjs docpack build`（`docpack.ps1` 为 v2.0 兼容薄包装） | 抽取的规则、功能需求、验收标准、接口、数据结构、设计约束、界面文案正文 | **否**（仅脚本写入，禁止手改） |

**分工原则**：凡 Agent 能依据上游文档、模板与脚本完成的工作（模板填充、编号/路径/版本/章节提取、A 编写区起草、§2 引用声明、清单与统计、运行校验与自检），均由 Agent 自动完成；人工只做关键判断、评审确认与签发决定（写入 `effective` 状态与 `approval` 签名块统一由 `.sdlc/actors.yaml` 登记的 `kind: human` 真人执行 `sdlc-gate approve --signature` 完成；Agent 不得自行运行 `approve` 或手工改状态字段）。

**正常情况下只需读任务包。** §3 生成区已含全部必要上下文。仅当需要确认快照以外的细节时，才按 §2 引用区追加上游文档。

任务包 `docpack build` 前置条件是 §2 引用的上游为 ctx.docs 内受治理文档且处于契约状态：一般须 `status: effective`，TC 引用需 `reviewed`（兼容 `locked`；严格模式还须有效人类签名终审卡链；TC 永不 `effective`），仅精确匹配的例外补偿 TASK 对其 target 豁免 `effective`，BUG 等其他非签发类型按契约状态（不走 `approve`/`effective` 状态机）；默认拒绝草稿上游，拒绝须加 `--allow-draft-upstream` 且仅限草稿拼装场景。开工（写码）前必须依次通过：`node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK编号>`（核验切片哈希与上游 `effective`；兼容写法 `pwsh docs/00-governance/scripts/docpack.ps1 -Action verify -Path <任务包路径>`）与 `node docs/00-governance/scripts/sdlc-gate.cjs exec preflight --task <TASK编号> --branch <当前分支名> --base <基线分支> --run <Run Lease id> --role R6 --actor <自然人id>`（核验未结清 CR、分支命名、写域与上游生效），任一非 0 退出即停止并报告。

## 五、跨源引用的校验

| 来源 | 引用区必填 | 校验方式 |
|---|---|---|
| 仓库（默认） | `引用的文档`（编号或相对路径）+ `定位`（仓库相对路径）+ `需读章节`（选择器） | `docpack build` 按切片抽取生成区，并回填 `版本`、`状态`（中文如“已生效”）与 `校验值`（该行所选切片 `slice_sha256` 升序排序、以换行拼接后的整串 SHA-256 前 12 位 hex——不是全文哈希；仅校验被引用切片，不受无关章节或 CRLF 差异误伤）；禁止手算全文哈希填入 |
| 外部平台（MCP） | 链接或 token + 版本 + 状态 + 章节 | 先经 MCP 拉取并校验 metadata（owner/source_uri/revision/content_sha256/fetched_at/ttl_seconds/key_id/signature，`source_uri` 须等于引用定位，TTL 1–604800 秒，key_id 须命中 `.sdlc/mcp-trust.json` 信任根；信任根结构与 canonical 签名规则见 `docs/00-governance/ssot-rules.md` §3.6），再按缓存正文切片计算上述 12 位切片组校验值；裸修订时间不得作为校验值 |

外部平台引用（`定位` 以 `mcp:`、`http(s)://` 或 `external:` 开头）的正文须先通过 MCP 拉取并缓存到真实固定路径 `.sdlc/cache/mcp/<sha256(loc)前16位>.md` 与同名 `.meta.json`（由工具按该路径查找缓存；metadata 8 字段、`source_uri` 必须等于引用定位、TTL 1–604800 秒、metadata 签名按去除 `signature` 后的 canonical JSON 用 `.sdlc/mcp-trust.json` 验签，详见 `docs/00-governance/ssot-rules.md` §3.6；缺缓存、metadata 非法或超出 TTL 报 `TASK-SLICE-SET-MATCH` 解析失败），再由 `sdlc-gate.cjs docpack build` 包裹 `<untrusted_external_source>` 隔离标签写入任务包 §3 生成区；缓存目录与信任根 `.sdlc/mcp-trust.json` 为受保护路径，缓存不提交 Git、不作为事实来源。

**阻断条件**：任一引用状态不满足契约（一般须"已生效"；TC 为 `reviewed`/`locked` 且严格模式须具备有效人类签名终审卡链、永不 `effective`；仅精确匹配的例外补偿 TASK 对其 target 豁免 `effective`；BUG 等非签发按契约状态，不走 `approve`/`effective` 状态机）、路径型/code型引用与定位/link 未指向同一 `ctx.docs` 受治理文档（不匹配/非受治理/伪造编号/未 reviewed TC fail-closed，切片只来自真实受治理文档）、校验值或 metadata 不一致、生成区为空、存在未处置的变更请求，任一成立即停止并报告，不得自行推断补齐。

## 六、编号与命名

需求总纲、模块、特性、功能需求、业务规则、验收标准、技术方案、接口、ADR、任务包、用例、缺陷、变更请求的编号由对应角色分配，见 `docs/README.md` 第 5 节。Agent 不得自行新增、重排或合并编号；缺少编号在任务包"§9 开放问题"中提出。

## 七、输出与标注

1. Agent 生成的内容必须标注「由 Agent 生成」并写明依据：整份文档由 Agent 起草时只在文首或头部一次性标注（例如 `> 由 Agent 生成 · 起草依据：… · 复核见头部“评审/确认”`），不得逐节重复标注或逐节设置人工补签位；人工文档中夹入 Agent 生成段落时，只在该段前标注，行内用 `〔AI〕`。经责任人复核后才能作为依据（《Agent 协作与使用规约》5.1、5.2）。
2. 代码交付必须附交付说明，含改动摘要、逐章自检、例外清单、遗留清单（《Java 后端编码规范》10.4、《前端编码规范》13.3）。
3. 不确定的内容标注"待确认"，不得以推测填充需求、参数或结论（5.4）。
4. 不得在外部平台与仓库文档之间搬运正文；需要联动时改引用与快照。
5. 需求侧文档（PRD / MOD / FEAT）不得出现表名、字段、接口路径、协议、服务、缓存、中间件、错误码等技术内容；提交前运行 `node docs/00-governance/scripts/sdlc-gate.cjs lint --path <需求文档>`（REQ-LAYERING-AST；`check-req-layering.ps1` 为 v2.0 兼容薄包装），命中即退回需求负责人修改。
6. 每次任务完成必须列出全部新增、修改、删除文件并检查改动已落实到位、无任何漂移（文档、脚本、版本号、测试、生成物、相互引用及 Git 工作区/远端一致性，如适用）；存在漂移或未同步项须如实说明并处理，不得声称已完成（《Agent 协作与使用规约》5.5）。
7. 变更流只能自上而下：下游不得反向修改所依赖的上游文档；发现上游缺口/错误或需突破上游基线，必须提交变更请求，待上游修订并重新生效后再刷新下游；上游文档不提前绑定下游编号、路径或待补链接（5.6）。
8. 任何“通过/完成”结论必须附实际执行的命令/检查项、退出码或结果、文件/章节与证据等级（实测/推断/猜测）；新增/修改校验须有可失败的负向用例；未执行/未覆盖不得写成通过。评审方式在 `review.mode` 中如实区分（`independent` / `self-review`），交付说明或自审报告中如实披露自审事实，禁止把 `self-review` 表述为独立评审（`self-review` 不能支撑 `approve` 签发）（5.7）。

## 八、禁止事项

按《Agent 协作与使用规约》附录 B 执行，与本仓库直接相关的七条：

1. 不得自行新增、删除、变更需求，不得自行确定优先级（《需求设计规范》2.3）。
2. 不得自行选定架构方案，不得引入未经评审的依赖或服务（《技术方案设计规范》7.2）。
3. 不得为使检查通过而禁用规则、跳过用例、修改测试迁就缺陷（《Java 后端编码规范》1.4、《测试规范》11.2）。
4. 不得手改任务包 §3 生成区或 §2 校验值（生成区仅由 `sdlc-gate.cjs docpack build` 写入；§2 引用由 `sdlc-to-tasks` 起草、R6 确认），不得直接编辑他人负责的文档；发现问题走变更请求（`docs/00-governance/ownership-matrix.md` 第 4 节）。
5. 不得手工把文档 `status` 改为 `effective`/`deprecated`、不得代填 `approval` 或执行 `approve`，也不得为 CR 添加 `status` 字段；`status: effective` 只能由真人运行 `approve` 写入，`reviewed`（TC/BUG）只能由 `review-card-sign` 在非作者人类完成终审卡签名后写入（Agent 环境拒绝；不得手改 `reviewed`），`deprecated` 按已确认 CR 结论由写者更新并过 lint/trace，不删除受管文档（《文档与知识管理规范》8.2）。
6. 不得反向修改所依赖的上游文档以迁就下游，不得在上游文档提前写死下游编号/路径/产物（5.6）。
7. 不得在未实际执行检查、无命令/文件/数字证据时宣称“通过/完成”，不得把自审冒充独立评审（5.7）。

## 修订记录

| 版本 | 更新时间 | 更新人 | 变更内容 | 批准人 |
|---|---|---|---|---|
| v0.1 | 2026-12-21 | — | 初始版本（位于 docs/ 内） | — |
| v1.0 | 2026-12-21 | — | 移至项目根目录；规范库改为 `docs/standards/`；文档按"是否与代码原子更新"分置仓库与飞书；补跨源校验 | — |
| v2.0 | 2026-12-21 | — | 默认存放改为仓库 docs/，外部平台经 MCP 登记；任务包小节号更新为 §1.5/§2/§3；补 Agent 标注格式与需求侧零技术内容门禁 | — |
| v2.1 | 2026-12-22 | — | 任务包 A 手写区改为 A 编写区（Agent 起草、R6 确认）；B 引用区由 Agent 起草、机器校验；明确 Agent 承担可自动完成工作，人工只做关键评审、签字与状态变更；修正 §八第 4 条 | — |
| v2.2 | 2026-12-23 | — | §七新增改动文件清单与落实/漂移检查（《Agent 协作与使用规约》5.5） | — |
| v2.3 | 2026-12-23 | — | §七改文档级 Agent 标注，移除逐节补签；新增上下游单向变更与验证证据/完成门禁；补 §八禁止事项 | — |
| v2.4 | 2026-12-24 | R10 项目负责人 | 移除不存在的任务包 §1.5 与 `gate check --stage` 命令引用；明确 `context build`、`exec preflight`、`docpack build/verify` 真实行为与切片组哈希算法；修正 MCP 缓存真实路径与 CR/TC/BUG/DELIVERY 不走 approve 的边界 | R10 项目负责人 |
| v3.0 | 2026-12-25 | R10 项目负责人 | 签发人注册表统一为 `.sdlc/actors.yaml`（`approve --signature`）；`docpack`/`req-layering` 入口改为 `sdlc-gate.cjs`（`.ps1` 保留为 v2.0 兼容薄包装）；托管区评审链改为 review-self → review-prepare → review-submit → review-card → approve；统一 MCP 缓存 `.sdlc/cache/mcp/` 与信任根 `.sdlc/mcp-trust.json`、校验值 12 位切片组口径、Constitution Check 边界与严格模式命令参数 | R10 项目负责人 |
| v3.1 | 2026-12-25 | R10 项目负责人 | 第四轮整改同步托管区：accepted 未生成卡 next_action 分签发型/非签发型；G5 DELIVERY 人类签名终审卡在 strict 与 legacy 均强制（legacy 仅 G3/lint/docpack 对 TC/BUG 上游历史兼容不验签，且 legacy G5 需 actors.yaml 或 owners.yaml 带非占位公钥的非作者 human）；`exec` 路径大小写不敏感、`--base` 合法 commit 校验、非 git 即使传 `--files` 也 fail-closed；JUnit 命名空间前缀 failure/error/skipped 拒绝、provenance 引号感知；`review-card` 重生成改变 `card_sha256` 使旧签名失效 | R10 项目负责人 |
| v3.2 | 2026-12-25 | R10 项目负责人 | 第五轮收尾整改同步托管区：`exec`/`converge` 保留 Git `-z` 原始路径（不 trim 首尾空白/不去引号）；docpack TC 引用上游与切片共用真实 TC 解析（非 TC/定位不符/伪造编号 fail-closed）；JUnit 坏标签任意数量/前导冒号 QName 前缀拒绝、G5/G6 证据须良构 XML+实际 testcase；`check-diff --base` 即使配 `--files` 也校验；`converge --file` 与 `exception-payload --type` help 同步 | R10 项目负责人 |
| v3.3 | 2026-12-25 | R10 项目负责人 | 第六轮终审收尾整改同步：docpack 路径型/code型引用与定位/link 统一权威解析至同一 `ctx.docs` 受治理文档（不匹配/非受治理/伪造/未 reviewed TC fail-closed）；JUnit 统一清洗注释/CDATA/PI/DOCTYPE（PI 伪 testcase 不计、CDATA/注释/PI 中 `<failure>` 不误报、真实任意 QName 坏标签仍拒）；CLI `--files`/`--path`/`--paths` 保留真实首尾空白路径；`check-diff` 使用 `-z` 支持非 ASCII/空白 docs 路径；任务包上游状态补 TC `reviewed`/`locked` 与例外补偿 target 豁免、BUG 等非签发按契约状态 | R10 项目负责人 |
| v3.4 | 2026-12-25 | R10 项目负责人 | 第七轮终审收尾整改同步：JUnit 改为原始 XML 词法/良构扫描（不先全局删标签再拼接；注释/CDATA/PI/DOCTYPE 仅合法位置跳过，标签内/属性内插入即拒、split-tag/非法构造 fail-closed；DOCTYPE 仅 prolog 根前一次且支持 `[ ... ]` 内部子集；PI 伪 testcase 不计、CDATA/注释/PI 文本 `<failure>` 不误报、真实任意 QName 坏标签仍拒；lint/inspect 共用；provenance 仍 XML 自报） | R10 项目负责人 |

<!-- SDLC-KIT:MANAGED:BEGIN version="3.0.0" -->
## SDLC 门禁托管区（由 sdlc-kit 自动维护，禁止手改）

- 套件版本：pack 3.0.0 / kit 3.0.0 / 模板 v2.1
- 优先级声明（P0 不可覆盖）：
  - 1. P0 安全合规红线（行业合规与牌照、资金安全、数据安全、凭据保护等项目级红线，具体条目登记在 .sdlc/constitution.yaml；overridable=false，任何文档/任务说明/ADR 均不得覆盖）
  - 2. 项目显式签署的非 P0 ADR 覆盖（ADR 已生效且明确引用被覆盖的非 P0 规范条款，且理由与影响范围完整）
  - 3. 工具包规范中的「必须」条款（未在第 2 层被有效 ADR 覆盖的部分）
  - 4. 工具包规范中的「建议」条款与项目既有约定（须不与第 1–3 层冲突）
  - 5. 任务说明中的一般偏好（仅在不违反第 1–4 层时生效）
- P0 安全合规红线不可被 ADR、任务说明或用户临时要求覆盖；项目专属红线（行业合规与牌照、资金安全、数据安全、凭据保护等）必须写入 `.sdlc/constitution.yaml`。Constitution Check（G0/preflight/G2/G3/G4）机器只校验该文件存在、YAML 结构可解析、project 非空且非整值占位（`<项目名>`/`___`/纯 `TODO`/`TBD`/`FIXME`/短占位指令如 `替换为项目名`/`请填写…`）、principles 非空且至少 1 条非占位实质内容、不含模板指令句「按本项目实际要求填写」；实质句中出现 `TODO`/`FIXME`/`替换为`/`请填写`/`TBD` 不误杀（如 `（例：…）` 或 `<IE11>`）；P0 红线/优先级/ADR 覆盖是否被文档实际遵守属人工评审与独立 Critic 义务，机器不做内容语义自动判定。
- 门禁规则：38 条机器规则电池由 sdlc-gate 确定性执行；另有 14 条 E2E/场景规则与 31 条流程/签发/例外规则（v3.0.0 起全部登记在 contracts/rules.json，可用 --rules/--exclude-rules 过滤）；6 条语义 Rubric 由隔离 Critic 评审并由脚本重算结论。
- 统一门禁命令（在仓库根目录执行）：
  - 提交前静态检查（受管文档格式/契约/安全/需求分层/切片一致性）：`node docs/00-governance/scripts/sdlc-gate.cjs lint`（只读全仓默认扫描；`--path <文件>` 指定单文档；未知参数如 `--stage` 返回 exit 2；`--junit` 缺值 exit 2；`--junit x --commit <sha>` 单独传 `--commit` 也触发 provenance 校验，缺 ci/错 commit 报 `TRACE-*`；JUnit XML 先做原始 XML 词法/良构扫描（不先全局删标签再拼接）：注释/CDATA/处理指令(PI)/DOCTYPE 仅在合法位置跳过（标签内/属性内出现即拒，split-tag/非法构造 fail-closed），DOCTYPE 仅允许 prolog 根前一次且支持 `[ ... ]` 内部子集；CDATA/注释/PI 文本中的 `<failure>` 不误报、PI 伪 testcase 不计有效；解析引号感知，testsuite/property 属性值内合法 `>`/`<` 如 `name="x > 0"` 不误拒，未闭合/错配/非良构仍拒绝；failure/error/skipped 按 local-name（最后一个 `:` 之后）识别，任意数量/前导冒号 QName 前缀（如 `<j:failure>`/`<ns:skipped>`/`<a:b:failure>`/`<:skipped>`）同样报 `TRACE-COVERAGE-JUNIT`；G5/G6 证据还要求良构 XML 并实际解析出 ≥1 个 testcase，注释/CDATA/PI/属性里的伪 testcase 或空 suite 不算有效）
  - 追溯与矩阵 17 项覆盖校验：`node docs/00-governance/scripts/sdlc-gate.cjs trace`（可加 `--junit <真实JUnit XML路径>` 核验测试证据；JUnit 证据须在 `.sdlc/evidence/*.xml` 才被 `stage-check G5/G6` 发现）
  - 开工/编码执行门禁（上游契约状态：一般 `effective`；TC `reviewed`/`locked` 且严格模式人类签名终审卡链、永不 `effective`；仅精确匹配的例外补偿 TASK 对其 target 豁免 `effective`；BUG 等非签发类型按契约状态 + 写域 write_scope + 分支规范 + 未结清 CR；变更集合并工作区改动/未跟踪文件并解析 rename 双侧，路径保留 Git `-z` 原始字节；CLI `--files`/`--path`/`--paths` 仅按逗号拆分不 trim 保留真实首尾空白（不能以首尾空白/控制字符或大小写变体绕过受保护路径/写域/工具产物检查）；`exec --base` 必须先经 `git rev-parse --verify --end-of-options <base>^{commit}` 解析为真实 commit（拒绝 `-` 开头选项注入/空值/非法值，失败 fail-closed，且只把解析出的 hash 传给 git diff），再按 `--name-status` 状态码处理 A/R/C/M/D（新增已提交合法工具产物不误报，已跟踪修改/删除/rename 源仍拦截）；`check-diff --base` 即使同时传 `--files` 也先校验 base，`check-diff` 使用 `-z` 原样解析支持非 ASCII/空白 docs 路径；`--files` 不遮蔽其他越界或受保护改动；非 git 项目/无法读取 git status 时即使传 `--files`/`--base` 也 fail-closed 拒绝；`converge` 同样保留真实路径与原始 `--files` 空白；`docs/00-governance/exceptions.md` 为受保护路径）：`node docs/00-governance/scripts/sdlc-gate.cjs exec preflight --task <TASK编号> --branch <当前分支名> --base <基线分支> --run <Run Lease id> --role R6 --actor <自然人id>`
  - 发布准出总门禁（lint + trace 全族与 kit 版本锁，0 error 通过）：`node docs/00-governance/scripts/sdlc-gate.cjs pre-release`（注意：不存在 `gate` 子命令，不得使用 `check-traceability.ps1 -RequireComplete`）
  - 独立评审与签发链（真人签发，禁止自签）：`node docs/00-governance/scripts/sdlc-gate.cjs review-self --file <文档> --role <R#> --actor <作者>` → `node docs/00-governance/scripts/sdlc-gate.cjs review-prepare --file <文档> --skill <技能名> --role <R#> --actor <作者> --run <Run Lease id>` → 独立 Critic（隔离会话或人工派发，只读 `.sdlc/review-packs/`）→ `node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <文档> --report <critic-result.json> [--request <review-request.json>] --role <R#> --actor <评审派发人>` → `node docs/00-governance/scripts/sdlc-gate.cjs review-card --file <文档>` → 人类终审 → `node docs/00-governance/scripts/sdlc-gate.cjs approve --file <文档> --signer <actors.yaml 登记的非作者人类> --role <R#> [--date <YYYY-MM-DD>] --signature <签名文件|base64>`（6 项语义 Rubric 评审报告用 `node docs/00-governance/scripts/sdlc-gate.cjs review-pack --file <文档> --mode independent --reviewer <独立评审模型标识>` → `node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <文档> --report <review-result.json>` 绑定 review.report 证据）
  - 非签发类型（requiresApprovalSignature=false）不走 `approve`：`review-submit accept` 后所有类型先为 `independent_review_passed`，须由非作者人类执行 `review-card → review-card-payload → 离线签名 → review-card-sign`（`SDLC-REVIEW-CARD-v1` 绑定目标/卡/评审链/签字人/角色/日期；Agent 环境两条命令均拒绝；失败零写盘）；仅 TC/BUG 在 `review-card-sign` 成功后写 `status=reviewed`，DELIVERY/CR 不改文档 status；G5 DELIVERY 在 strict 与 legacy 均强制校验人类签名终审卡链（legacy 项目仍需 `.sdlc/actors.yaml` 或 legacy `.sdlc/owners.yaml` 登记带非占位 `public_key` 的非作者 human）；严格模式 G3（TC）/lint（TC/BUG）/docpack（引用 TC）校验人类签名终审卡链（手改 reviewed 被拒；显式 legacy `strict:false`+`strict_reason` 仅 G3/lint/docpack 对 TC/BUG 上游按历史状态兼容、不做机器验签）；重新生成 `review-card` 会递增卡内 `card_generation` 并改变 `card_sha256`，使旧人类签名失效（当前状态内；本地整仓回滚仍属 R15 本地信任边界）；docpack 非外部引用统一权威解析：路径型/code型/定位/link 若同时给出须全部指向同一 `ctx.docs` 受治理文档（不匹配/非受治理/伪造/未 reviewed TC fail-closed，切片只来自真实受治理文档；TC 编号空/`—` 定位按编号回退，显式定位不匹配仍拒；build/verify/lint 同口径）；`review-status` 下一步：自检失败 `revise_then_review_self`；accepted 未生成卡：签发型 `human_final_review_and_approve`、非签发型 `generate_review_card`；`awaiting_human_review` 未签 `sign_review_card`（`human_signature_valid=false`）；签后 DELIVERY `human_mr_review_and_merge`、TC `completed`、BUG `mr_review_and_merge`、CR `cr_closure`；签发型 `human_sign_or_reject`/`approved`→`completed`；仅 `review-pack`/`approve` 对非签发类型被工具拒绝。
  - G5 实现收口：JUnit 证据必须归档到 `.sdlc/evidence/*.xml`（`stage-check G5/G6` 只扫描该目录，需原始 XML 词法/良构扫描（注释/CDATA/PI/DOCTYPE 仅合法位置跳过，标签/属性内插入即拒，DOCTYPE 仅 prolog 根前一次并支持内部子集）后的良构 XML + 实际 testcase + commit + ci=true provenance；PI 伪 testcase 不计，CDATA/注释/PI 内 `<failure>` 不误报）；DELIVERY 与代码提交后执行 `node docs/00-governance/scripts/sdlc-gate.cjs context complete --run <IMPL_RUN_ID> --artifact .sdlc/evidence/junit.xml`；G5 在 strict 与 legacy 均校验 DELIVERY 完整评审链 + 非作者人类签名终审卡（`state`/`result`/`request`/`prompt`/`review-card`/`state.human_signature` 与当前目标哈希一致并验签通过，不只是哈希链）及已完成 R6 Run Lease。
  - 上下文装配（唯一入口）：`node docs/00-governance/scripts/sdlc-gate.cjs context build --skill <技能名> --role <角色> --actor <自然人id> [--output <受管类型>] [--feature <特性编号>|--task <任务编号>]`（新建 TASK 不得传 `--task`，用 `--feature`/省略，先起草保存 TASK 文件再 `docpack build/verify`；`--task` 仅用于修订仓库已有 TASK；多输出技能严格模式必须显式 `--output`；等价 `sdlc-context.cjs build ...`）
- API 契约：OpenAPI 3.1.0，字段 camelCase，外层固定 code/message/data/traceId，幂等头 Idempotency-Key。
<!-- SDLC-KIT:MANAGED:END -->

<!-- PROJECT:CUSTOM:BEGIN -->
项目自定义约定写在此处，升级 kit 永不触碰本区块。
<!-- PROJECT:CUSTOM:END -->
