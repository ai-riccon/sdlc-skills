// Contract-driven generator for the 16 SKILL.md files (5 sections, <= 6KB UTF-8).
// Every hard constraint (ID regexes, template files, filePatterns, H2 titles, required fields,
// API envelope/idempotency/error-code, DB logical-delete, UIUX 10 states, Rubric IDs, fuzzy words,
// escape-attribution enums, owners.yaml path, pack/kit/template versions) comes from contracts/.

const M = {
  'sdlc-grilling': {
    cn: '对抗式需求访谈（Grilling）',
    description: '在需求模糊、口径不一、边界与异常不清时对用户进行高压追问澄清，逼出可验证业务口径。当用户说“帮我想清楚需求/拷问方案/把需求问透”时触发；不直接起草正式规格文档。',
    trig: ['需求口径含糊、角色权限或状态分支不清', '写 PRD/MOD/FEAT 前的需求预澄清', '用户明确要求 sdlc-grilling / 对抗式需求拷问 / 追问挑战假设'],
    notTrig: ['直接按已明确上游写 PRD/MOD/FEAT（用 sdlc-to-requirements）', '写代码或跑测试（用 sdlc-implement / sdlc-test-driven-development）'],
    role: ['只提问、质疑假设、暴露矛盾与未决边界，输出访谈结论', '用户原始想法、草稿或 PRD 草案（只读）', 'sdlc-to-requirements（接收澄清结论与待入 open-questions 项）', '不替用户拍板商业决策；不编造阈值或权限；答不上来的必须记开放问题'],
    ctxMode: 'plain',
    refs: [],
    clarify: false,
    ctxNotes: ['以对话访谈为主，不批量加载模板与编码规则；只读草稿或上游相关段落。', '新想法尚无 FEAT 时直接运行基础命令，禁止编造编号；复盘已有特性时可加 `--feature <已存在FEAT编号>` 抽取上游角色/规则关键节作对照底稿。'],
    owned: [],
    rules: [
      '访谈顺序：资金精度与口径 → 角色权限 → 状态全分支与回退 → 并发/重复提交 → 失败补偿 → 留痕审计。',
      '按设计树分轮提问：每轮只问前置已定且当前可答的 frontier 问题，整轮编号列出并每题给推荐答案（用户答“是”即接受）；等回答后再推下一轮，依赖未决问题留到后续轮。',
      '事实自己查（文件/环境/工具），不向用户索要可查到的事实；决策由用户拍板；未闭环项记开放问题，用户确认共识前不执行。',
    ],
    gates: ['访谈纪要不走规格门禁；结论移交 sdlc-to-requirements 后统一执行 sdlc-gate lint。'],
    review: 'none',
  },
  'sdlc-test-driven-development': {
    cn: '测试驱动开发（TDD）',
    description: '编码阶段按“先写失败测试(红)→最小实现(绿)→重构”推进，用例绑定 AC 并产出真实 JUnit XML 证据。当用户要求写代码、修 BUG、按任务包实现或 TDD 时触发；不写需求/设计文档。',
    trig: ['已有允许编码的 TASK 任务包，需要写实现代码', '修 BUG 需先写复现失败测试', '用户明确要求 TDD'],
    notTrig: ['写需求规格（用 sdlc-to-requirements）', '拆任务包（用 sdlc-to-tasks）'],
    role: ['在 write_scope 内实现代码与测试，让每个 AC 有真实断言与运行证据', 'TASK 生成区切片 + 现有测试框架', 'sdlc-implement（交付说明）；sdlc-test-execution（执行报告）', '禁改测试期望迎合错实现；禁删失败测试；禁越 write_scope 或改门禁脚本'],
    ctxMode: 'task',
    refs: [],
    clarify: false,
    ctxNotes: ['先运行 `docpack verify` 确认任务包快照有效；编码切片已内嵌在 TASK 第 3 节，下方 `context build` 补充写路径与快照纪律。'],
    owned: [],
    rules: [
      '铁律：无失败测试不写生产代码。先写一个最小失败测试并实跑确认因缺功能而失败（红）→ 最小实现到全绿 → 重构保持全绿；先写的生产代码须删除重来。',
      '测试名/注解绑定 AC（如 `@Tag("AC-AUTH-01-01")`），测试验证真实行为（避免只测 mock）；门禁从测试代码与 JUnit XML 取证，文档字符串不算覆盖，禁删失败测试。',
      '分支须符合 `branchPattern`（`feat/<域>/TASK-...` 或 `fix/<域>/TASK-...`）并与 `--task` 一致。',
      '`trace --junit <XML>` 校验真实 passed 且 0 failure/error，未跑测试不能通过 `TRACE-COVERAGE-JUNIT`。',
    ],
    gates: [
      'node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK编号>',
      'node docs/00-governance/scripts/sdlc-gate.cjs exec preflight --branch <当前分支名> --task <TASK编号> --run <Run Lease id> --role R6 --actor <actor-id>',
      'node docs/00-governance/scripts/sdlc-gate.cjs trace --junit <JUnit XML路径> --commit <sha> --require-provenance --require-ci',
    ],
    review: 'code',
  },
  'sdlc-install': {
    cn: 'SDLC 套件安装与迁移（sdlc-install）',
    description: '负责 sdlc-skills 安装/升级检查与项目 kit 初始化、受控升级、备份和 v2.0 迁移。当用户要求安装/升级技能包、初始化项目模板门禁或迁移旧文档时触发；不写业务文档。',
    trig: ['初始化项目 kit（init）', '升级 pack/kit 或处理版本锁 INSTALL-VERSION-LOCK', '执行旧项目到 v2.0 契约的迁移'],
    notTrig: ['起草 PRD/API 等业务规格（用 sdlc-to-*）', '手改 status: effective 或代签（绝对禁止）'],
    role: ['执行官方安装脚本、kit 初始化/预检/迁移并保护本地自定义配置', '仓库 contracts/ 与 sdlc-install/assets/kit（kit 唯一事实源）', '全部 SDLC 技能（依赖安装后的版本锁与 bundle）', '绝不伪造 actors.yaml 姓名或代跑 approve；未确认迁移的破坏性升级不写盘（exit 3）'],
    ctxMode: 'install',
    refs: [],
    clarify: false,
    ctxNotes: ['安装升级以文件哈希、manifest 与脚本退出码为准，无需注入业务规则卡片；规范同步用 `sync-standards`（默认 dry-run，`--write` 才落盘且防缩水）。'],
    owned: [],
    rules: [
      '技能安装：`install.ps1`（`-Target` 指定目录、`-Check` 只读校验且目标缺失/为空按差异 exit 1、`-Force` 覆盖前备份到 `<Target>/.sdlc-backup/`）；各 SKILL.md version 须与 manifest.yaml 一致。',
      'kit 初始化：`install-kit.ps1 -Action init -ProjectRoot <根>`；仅 replace 类同名差异冲突未加 `-BackupConflicts` → exit 2 且零写入；managed 永远合并托管块保留本地内容，living 永不覆盖，seed 保留本地。',
      'kit 升级：`install-kit.ps1 -Action upgrade`。遇破坏性升级（主版本或 templateVersion 变化）未加 `-ApplyMigration` → 不写文件并 **exit 3**；加 `-ApplyMigration` 自动备份并跑 `migrate --write`。',
      'install-kit 退出码：0=成功且 lint 无 error；1=check 发现版本/replace 文件/managed 块漂移；2=环境错/未初始化/init 冲突；3=需后续动作（预检未迁移、迁移后仍有 lint error 或待真人重新签发）。',
      '`AGENTS.md` 只合并 `SDLC-KIT:MANAGED` 托管块，完整保留 `PROJECT:CUSTOM` 块与外部自定义；未改动的 obsolete kit 文件移入备份 `obsolete/`，本地改过的保留。',
      '迁移诚实：`migrate` 幂等（二次 `--write` 零字节变化）；旧“已生效”无 v2 签发的文档退回 `in_review`，原签署存入 `legacy_review`（`legacy_unverified: true`），绝不伪造 approval。',
    ],
    gates: [
      'pwsh ./install.ps1 -Target <目标skills目录> -Check',
      'pwsh <skills目录>/sdlc-install/scripts/install-kit.ps1 -Action check -ProjectRoot <项目根>',
      'node docs/00-governance/scripts/sdlc-gate.cjs lint --repo-root <项目根>',
    ],
    review: 'none',
  },
  'sdlc-governance': {
    cn: 'SDLC 治理与追溯（sdlc-governance）',
    description: '维护追溯矩阵、角色词典与例外治理，组织隔离 Critic 评审并输出质量度量看板（不代写业务规格内容）。当用户要求检查追溯矩阵、审计评审独立性、统计 self-review 占比或算 EDD 时触发。',
    trig: ['全库追溯矩阵 17 项检查、孤立/幽灵编号排查', '组织独立评审（review-prepare / review-submit）', 'actors.yaml 登记审计、CR/BUG 归因闭环与质量度量'],
    notTrig: ['代写某份 PRD/API/DB 正文（交对应领域技能）', '替真人签发或批准 CR 结论'],
    role: ['维护追溯图、角色与评审纪律，组织独立 Critic 与度量', '全量受管文档受管字段、`.sdlc/actors.yaml`、角色登记表', '全体 SDLC 技能与项目负责人', '追溯只认 frontmatter 与受管表格字段，正文备注提及编号不算追溯；禁把活文档口头“是”当证据'],
    ctxMode: 'skill',
    refs: ['governance-guide.md'],
    clarify: false,
    ctxNotes: ['下方 `context build` 装配治理评审语义规则与机器规则索引；可用 `--tags security,traceability` 聚焦专题。'],
    owned: [],
    rules: [
      '追溯矩阵 `docs/00-governance/traceability-matrix.md` 固定 16 列（末列「证据」）、锚点 `traceability-main`、17 项检查精确匹配且结论只能「是/不适用」。',
      '`REVIEW` 报告由 `review-submit` 工具生成（`review_mode` 为 `independent` 或 `self-review`），禁止手拼独立评审报告。',
      '度量用 `sdlc-gate metrics`：基线 `--freeze-baseline` 冻结后哈希防篡改（篡改 exit 3）；区分 `dataSource`（`synthetic`/`pilot`/`measured`）；FR 数 <200 必须报告 Wilson 95% CI 上限且声明未达统计显著，严禁宣称已实测 100 倍。',
    ],
    gates: [
      'node docs/00-governance/scripts/sdlc-gate.cjs lint --all --repo-root .',
      'node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .',
      'node docs/00-governance/scripts/sdlc-gate.cjs metrics --input .sdlc/metrics-input.json --out docs/00-governance/quality-metrics.md --write',
    ],
    review: 'governance',
  },
  'sdlc-to-requirements': {
    cn: '需求三件套编写（PRD / MOD / FEAT）',
    description: '按契约编写/修订 PRD、MOD、FEAT，保证不越技术层、角色已登记、FR/AC 可测可追溯。写需求/拆模块/写 AC 时触发；不写接口/表。',
    trig: ['新建/修订 PRD、MOD、FEAT', '补充 GBR/BR/FR/AC 与权限矩阵', '把 sdlc-grilling 访谈结论落成正式需求'],
    notTrig: ['写接口契约（用 sdlc-to-api）', '写表 DDL/索引（用 sdlc-to-database）', '拆开发任务（用 sdlc-to-tasks）'],
    role: ['编写 L1 PRD → L2 MOD → L3 FEAT 与 GBR/BR/FR/AC 定义', '业务诉求、访谈结论、已生效上游需求（PRD→MOD→FEAT）', 'sdlc-to-tech-design、sdlc-to-uiux、sdlc-to-tasks', '需求层禁写 SQL、`/v1/`、缓存 Key、字段类型/长度/超时、Service/Controller 类名（`REQ-LAYERING-AST`）'],
    ctxMode: 'skill',
    refs: ['domain-guide.md', 'grilling-questions.md'],
    clarify: true,
    ctxNotes: ['`context build` 获取需求 P0 与上游；写前按 `domain-guide.md` §2/§4 判粒度/阶段/多迭代。'],
    owned: ['PRD', 'MOD', 'FEAT'],
    rules: [
      '编号与文件名按 `contracts/conventions/id-patterns.json` 且编号域一致（如 `prd-100-auth.md` ↔ `PRD-100`）。',
      'AC 可测（`LINT-AC-TESTABLE`）：前提/操作非空；预期禁模糊词（{fuzzy}），写可观察状态/返回值；`对应 FR` 引用已定义 FR，每条 FR 至少 1 条 AC。',
      'H2 标题/顺序与模板一致；禁全 `—` 假行、`<...>` 与占位符。',
      'MOD `所属总纲` 指向有效 PRD；FEAT `所属模块` 指向域一致的 MOD（`MOD-AUTH` ↔ `FEAT-AUTH-...`）。',
      '需求故事化与可度量：PRD 写可度量目标与用户故事，FEAT §1 写用户故事与成功标准（指标=阈值）；每条 AC 独立可验收。',
    ],
    gates: [
      'node docs/00-governance/scripts/sdlc-gate.cjs lint --path <PRD/MOD/FEAT 路径>',
      'node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .',
    ],
    review: 'independent',
  },
  'sdlc-to-tech-design': {
    cn: '技术方案与 ADR 编写（TD / ADR）',
    description: '把已生效需求转成技术方案（TD：边界、领域/数据模型、接口项登记、非功能与安全）及 ADR。写技术方案/系统设计/ADR 时触发。',
    trig: ['编写/修订 TD 技术方案', '重大选型编写 ADR', '为 API/DB/TASK 提供上游设计'],
    notTrig: ['写 OpenAPI YAML 细节（用 sdlc-to-api）', '写完整建表设计（用 sdlc-to-database）', '拆任务（用 sdlc-to-tasks）'],
    role: ['设计模块边界、领域/数据模型、IF 接口项登记与非功能安全方案', '已生效 PRD/MOD/FEAT（`对应需求` 指向真实编号）', 'sdlc-to-api（IF 须在 TD 登记）、sdlc-to-database、sdlc-to-tasks', '禁引未定义需求/AC；开放问题未闭环禁称“全部关闭”；禁设计绕过 P0 安全红线的后门'],
    ctxMode: 'skill',
    refs: ['domain-guide.md', 'grilling-questions.md'],
    clarify: true,
    ctxNotes: ['`context build --feature <FEAT编号>` 获取接口语义、IF 登记、ADR 取舍与上游关键节。'],
    owned: ['TD', 'ADR'],
    rules: [
      '接口清单 `if-registry`：TD 第 7 章显式定义 `IF-` 接口项；下游 API 的 `接口项编号` 只能引用 TD 已登记的 IF（`API-IF-IN-TD`）。',
      '开放问题诚实（`SEM-OPEN-ISSUE-HONESTY`）：开放问题表仍有 open 项时，正文/评审/交付须如实声明，禁写“全部关闭”。',
      '三级等保、预付卡/支付牌照、资金安全、数据脱敏与凭据保护为 P0 不可覆盖红线；禁写真实密钥（`SEC-CRED-SCAN`）。',
    ],
    gates: [
      'node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TD 或 ADR 路径>',
      'node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .',
    ],
    review: 'independent',
  },
  'sdlc-to-api': {
    cn: '接口契约编写（API 与 OpenAPI）',
    description: '编写统一信封/幂等/六位错误码的 API 文档与 OpenAPI 3.1：Markdown 与 YAML 一致、camelCase、接口项在 TD 登记。写接口时触发；不写需求/DDL。',
    trig: ['新建/修订 API 文档与 `.openapi.yaml`', '定义请求/响应、错误码、分页与幂等', '把 TD 接口项落成 OpenAPI'],
    notTrig: ['写业务需求/AC（用 sdlc-to-requirements）', '写建表 DDL（用 sdlc-to-database）'],
    role: ['定义 REST API + OpenAPI 3.1 与消息契约', '已生效 FEAT/TD（`接口项编号` 来自 if-registry）', '后端实现/前端联调/契约测试（sdlc-implement）', '禁改信封字段/类型、Idempotency-Key 放 body、文档与 YAML 不一致'],
    ctxMode: 'skill',
    refs: ['domain-guide.md', 'grilling-questions.md'],
    clarify: true,
    ctxNotes: ['`context build` 获取接口 P0 与上游；OpenAPI 落位 `docs/design/**/*.openapi.yaml` 自动扫描。'],
    owned: ['API'],
    rules: [
      '信封：{envelope}；成功 code=0，业务错六位（`{errPat}`）；`data` 为 `object|null`。',
      '路径：REST 路径须以 `/v<版本号>/` 开头（如 `/v1/cards/{cardNo}/freeze`），资源用小写复数名词，禁 `/api/v1` 双前缀；字段 `{naming}`。',
      '幂等：{methods} 非豁免路径 OpenAPI 声明 `{idemHeader}`（header `required: true`）与 2xx `{replayHeader}`；同键同参返回首次状态码/体且 `{replayHeader}: true`，同键异参报幂等参数不一致码；HTTP 409 仅用于并发/状态冲突，严禁表示幂等重放成功。豁免：{exempt}。',
      '一致性（`API-CONTRACT-MATCH`/`API-IF-IN-TD`）：「文件」指向 `.openapi.yaml`，方法+路径+operationId 与 YAML 一致；错误码列仅 `0` 或已注册六位；`接口项编号` 须 TD 登记且写入 `关联接口项`。',
    ],
    gates: [
      'node docs/00-governance/scripts/sdlc-gate.cjs lint --path <API 文档路径> --openapi <对应 .openapi.yaml>',
      'node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .',
    ],
    review: 'independent',
  },
  'sdlc-to-database': {
    cn: '数据库设计编写（DB）',
    description: '按 MySQL 契约编写数据库设计（表名、字段精度、索引、逻辑删除 delete_token 方案与回滚）。当用户要求设计表结构、数据字典、DDL 或索引时触发。',
    trig: ['新建/修订 DB 数据库设计文档', '设计表、字段类型精度、索引与唯一约束', '给出迁移回滚与保留策略'],
    notTrig: ['写 HTTP 接口契约（用 sdlc-to-api）', '写业务 AC（用 sdlc-to-requirements）'],
    role: ['负责表结构、资金 DECIMAL 精度、索引并发兜底与生命周期', '已生效 TD 数据模型与 FEAT 数据需求', 'sdlc-implement（迁移脚本）、DBA', '禁 `t_`/`tb_` 表前缀；逻辑删除唯一索引禁直接用 `is_deleted`；禁明文凭据落盘'],
    ctxMode: 'skill',
    refs: ['domain-guide.md', 'grilling-questions.md'],
    clarify: true,
    ctxNotes: ['运行 `context build` 获取唯一约束兜底 P0 规则与上游数据需求切片。'],
    owned: ['DB'],
    rules: [
      '表名正则 `{tablePat}`，禁止 {forbidPrefix} 前缀。',
      '逻辑删除方案 A：`is_deleted TINYINT UNSIGNED NOT NULL DEFAULT 0` + `delete_token BIGINT UNSIGNED NOT NULL DEFAULT 0`（未删恒 0，删除写主键 id）；唯一索引建 `UNIQUE(biz_key..., delete_token)`，保证多次删建同名业务键不冲突（`DB-LOGIC-DELETE`）。',
      '金额以 `BIGINT` 存最小货币单位整数（如分）并配三位币种字段（如 `CNY`），与 API/前端整数口径一致，禁用浮点；时间字段注明时区。',
    ],
    gates: [
      'node docs/00-governance/scripts/sdlc-gate.cjs lint --path <DB 文档路径>',
      'node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .',
    ],
    review: 'independent',
  },
  'sdlc-to-uiux': {
    cn: 'UI/UX 设计规格编写（UIUX）',
    description: '编写界面信息架构、交互/视觉标注、文案清单与 10 种界面状态规格。写 UI 规格/交互说明/状态稿清单时触发；不生成海报图片。',
    trig: ['编写 UIUX 设计规格', '补齐加载/空态/异常/权限/长文本状态表', '定义文案与字段展示映射'],
    notTrig: ['生成海报/插画（用图像生成工具）', '写接口路径或表结构（用 sdlc-to-api / sdlc-to-database）'],
    role: ['设计信息架构、交互流程、标注、10 状态与文案映射', '已生效 FEAT（填 `对应特性`、`对应需求`）', '前端开发（sdlc-implement）与测试走查', '禁删改 10 状态列名；不适用须写具体原因而非留空或全 `—`；禁私造上游未定义角色'],
    ctxMode: 'skill',
    refs: ['design-guidance.md', 'domain-guide.md', 'grilling-questions.md'],
    clarify: true,
    ctxNotes: ['`context build --feature <FEAT编号>` 获取 10 状态真实性 P0 规则、术语一致性与上游 FEAT 切片。'],
    owned: ['UIUX'],
    rules: [
      '强制 10 状态列（`contracts/uiux/states.json`）：{uiuxStates}。',
      '异常文案与 API 错误码语义一致，不暴露堆栈/SQL；展示字段与契约 camelCase 字段有明确映射。',
      '卡号/手机号等敏感展示写明掩码规则，符合三级等保与数据安全 P0 红线。',
    ],
    gates: [
      'node docs/00-governance/scripts/sdlc-gate.cjs lint --path <UIUX 文档路径>',
      'node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .',
    ],
    review: 'independent',
  },
  'sdlc-to-tasks': {
    cn: '任务包拆解与生成区构建（TASK）',
    description: '把已生效需求/设计拆成原子 TASK：定义 write_scope、§2 需读章节并用 docpack 生成上游切片生成区。拆任务/构建或刷新任务包时触发；不编码。',
    trig: ['从已生效 FEAT/TD/API/DB 拆 TASK', '运行 `docpack build/refresh/verify`', '定义 write_scope 与完成判据'],
    notTrig: ['上游未生效时直接放行正式编码（`TASK-UPSTREAM-NOT-EFFECTIVE` 拦截）', '手改生成区或替上游改 AC'],
    role: ['负责任务粒度、§2 引用与章节声明、write_scope 与开发任务清单', '已生效 FEAT/MOD/PRD 及必要 TD/API/DB', 'sdlc-implement 与 sdlc-test-driven-development', '禁手改 `SDLC:GENERATED` 生成区；禁把上游快照表行当 TASK 自定义编号；禁声明无关上游'],
    ctxMode: 'task',
    refs: ['domain-guide.md', 'grilling-questions.md'],
    clarify: true,
    ctxNotes: ['新建用 `--feature <FEAT编号>`/省略（仓库尚无该 TASK 时勿传 `--task`，仅修订已有 TASK 才传）；先起草保存 TASK 文件再 `docpack build/verify --path <TASK 路径>`；`--allow-draft-upstream` 仅限测试沙箱，正式门禁强制上游生效。'],
    owned: ['TASK'],
    rules: [
      '固定 10 H2（无「例外登记」）：任务说明、引用区、生成区（工具写入禁手改）、开发任务清单、实现约束、自测要求、依赖与风险、完成判据、开放问题、变更记录；无版本摘要行。',
      '`write_scope` 双声明一致非空；`exec` 按它拦截越界写（`EXEC-SCOPE-GATE`）。',
      '按可独立验证的垂直闭环切片（前后端/DB 同场景贯通）；`blocked_by` 声明须先完成实现的 TASK 编号（空 `[]` 可开工），未满足由 `exec preflight` 报 `EXEC-TASK-BLOCKED`。',
      '§2 `task-refs`「需读章节」只写选择器（`§7`、`§4, §6`、`7-9`、`全文`），勿写中文标题；强制 **ctx 行声明 == §2 声明 == 生成快照章节集合**（`TASK-SLICE-SET-MATCH`）。',
      '切片哈希只校验被引用 `slice_sha256`：未引用章节改动或 CRLF 差异不误报，被引切片改动须 `docpack refresh`。',
    ],
    gates: [
      'node docs/00-governance/scripts/sdlc-gate.cjs docpack build --path <TASK 路径>',
      'node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --path <TASK 路径>',
      'node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TASK 路径>',
    ],
    review: 'independent',
  },
  'sdlc-implement': {
    cn: '按任务包编码实现（sdlc-implement）',
    description: '按已就绪 TASK 执行代码实现、分支规范、write_scope 守卫与 JUnit 证据绑定，并编写交付说明（DELIVERY）。当用户要求按任务开发、实现功能、提交变更或写交付说明时触发。',
    trig: ['按 TASK 编码实现功能', '编码前后执行分支/CR/write_scope 守卫（`exec`/`check-diff`）', '编写 DELIVERY 交付说明'],
    notTrig: ['擅改 PRD/FEAT 业务口径（走 CR 交 sdlc-change-request）', '手改任务生成区或自批生效'],
    role: ['按任务包快照与 write_scope 交付代码、测试与证据，写 DELIVERY', 'TASK（docpack 校验通过）+ 已生效 FEAT/TD/API/DB', 'sdlc-test-execution 与评审签发人', '禁改门禁脚本/模板/AGENTS 托管块/actors.yaml；未结 CR 禁编码（`EXEC-CR-GATE`）；禁编造证据'],
    ctxMode: 'task',
    refs: ['implementation-guide.md'],
    clarify: false,
    ctxNotes: ['生成区已内嵌所需切片；确需时才读 §2 白名单文件，上游变动须刷新。', 'JUnit 必须存于 `.sdlc/evidence/*.xml`（否则 G5/G6 无法发现）；交付后 `context complete --run <IMPL_RUN_ID> --artifact <路径>`。'],
    owned: ['DELIVERY'],
    rules: [
      '**必须由 prompt 指定 TASK 编号或路径**；未指定时只读列候选并停止请用户指定，禁自动选或默认开工；仅补交付说明须核对任务包/代码/提交/验证事实。',
      '分支匹配 `{branchPat}`（示例 `{branchExample}`）且与 `--task` 一致（`EXEC-BRANCH-GATE`）。',
      '改动须在 `write_scope` 内，托管禁改区（门禁/模板/规范/脚本/actors.yaml/AGENTS.md 等）一律拦截（`EXEC-SCOPE-GATE`）；未结清 CR 报 `EXEC-CR-GATE` 阻断编码。',
      'DELIVERY 固定 H2 含「2. 逐章自检结果」（填真实门禁退出码/测试证据）与「6. Agent 参与情况」（如实披露 AI 范围）。',
    ],
    gates: [
      'node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK编号>',
      'node docs/00-governance/scripts/sdlc-gate.cjs exec preflight --branch <当前分支名> --task <TASK编号> --run <Run Lease id> --role R6 --actor <actor-id>',
      'node docs/00-governance/scripts/sdlc-gate.cjs lint --path <DELIVERY 路径> --junit .sdlc/evidence/junit.xml --commit <sha> --require-provenance --require-ci',
      'node docs/00-governance/scripts/sdlc-gate.cjs context complete --run <IMPL_RUN_ID> --artifact .sdlc/evidence/junit.xml',
    ],
    review: 'code',
  },
  'sdlc-to-testing': {
    cn: '测试计划与用例设计（TP / TC）',
    description: '编写测试计划（TP）与测试用例（TC），把用例精确绑定 FR/AC/接口项编号，覆盖正向、边界、异常与权限场景。当用户要求写测试计划或用例时触发。',
    trig: ['编写 TP / TC 测试设计文档', '为 AC 设计正向/反向/边界用例', '制定准入准出与数据准备方案'],
    notTrig: ['执行测试出报告（用 sdlc-test-execution）', '降低需求 AC 标准以迁就实现（禁止）'],
    role: ['设计可机器核对关联 AC 的测试用例集', '已生效 FEAT（FR/AC）与 TD/API 契约', 'sdlc-test-execution（按 TC 执行）', '禁编不存在 AC 当覆盖证据（`TRACE-GRAPH-FIELDS-ONLY`）；禁只测正常路径'],
    ctxMode: 'skill',
    refs: ['domain-guide.md', 'grilling-questions.md'],
    clarify: true,
    ctxNotes: ['运行 `context build` 获取测试真实断言规则与上游验收标准切片。'],
    owned: ['TP', 'TC'],
    rules: [
      '编号正则：TP `{TP}`、TC `{TC}`。TC 表「用例编号」「关联验收标准」列由机器解析进追溯图；幽灵 AC 被 `TRACE-ORPHAN-MATRIX` 拦截。',
      '每条核心 AC 有用例覆盖，含正常流、边界（阈值 ±1、空/超长）、无权限与并发冲突。',
      '测试数据禁真实个人信息与真实密钥样式（`SEC-CRED-SCAN`）。',
    ],
    gates: [
      'node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TP/TC 路径>',
      'node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .',
    ],
    review: 'independent',
  },
  'sdlc-test-execution': {
    cn: '测试执行与缺陷归因（TR / BUG）',
    description: '按 TC 执行测试并产出 TR 与 BUG，用真实 JUnit XML 绑定 AC，落实归因与 48h 回流。执行测试/出测试报告/登记缺陷时触发。',
    trig: ['执行测试写 TR / 登记 BUG', '用 JUnit XML 核验 AC 覆盖与准出结论', '对下游暴露缺陷做根因归因与回流'],
    notTrig: ['未运行测试或无 JUnit 就写“已通过”', '上游根因 BUG 无规则回流证据就关闭'],
    role: ['保证测试记录真实、TR 准出结论可靠、BUG 归因回流闭环', 'TC、JUnit XML 报告、被测实现', 'sdlc-to-release（凭 TR 准出决定上线）', '禁把 failed/未跑测试写成通过；BUG 关闭禁留「待归因」；禁删归因字段逃避回流'],
    ctxMode: 'skill',
    refs: ['execution-guide.md', 'result-docs-guide.md'],
    clarify: false,
    ctxNotes: ['`context build` 装配归因回流 P0 与证据纪律。'],
    owned: ['TR', 'BUG'],
    rules: [
      '编号：TR `{TR}`、BUG `{BUG}`；TR 状态受 `TRACE-TR-RELEASE-STATE` 校验（草稿/非准出不得发布）。',
      'JUnit 证据（`TRACE-COVERAGE-JUNIT`）：`trace --junit <XML>` 须存在绑定 AC 的 passed 且 0 failure/error。',
      '逃逸归因（CR/BUG 必填）：`root_cause_stage`（{stages}）、`escaped_upstream_doc`、`should_gate_have_caught`（{catchEnum}）；未关闭填 `{pending}`，关闭时 `yes|semantic` 须以 `gate_improvement_ref` 关联改进项（`yes`→新规则+变异测试 PR；`semantic`→新 Rubric+Golden Eval PR）。',
      '48h SLA：根因确认后 48 小时内合入新规则/Rubric 与回归用例，固化为永久资产。',
    ],
    gates: [
      'node docs/00-governance/scripts/sdlc-gate.cjs lint --path <TR 或 BUG 路径> --junit <JUnit XML路径>',
      'node docs/00-governance/scripts/sdlc-gate.cjs trace --junit <JUnit XML路径>',
    ],
    review: 'independent',
  },
  'sdlc-to-release': {
    cn: '发布计划与上线准出（RELEASE）',
    description: '编写发布计划/发布单（RELEASE），核对上游 TR 准出结论、CR 结清、回滚预案与上线检查。当用户要求制定发布计划、上线准出说明时触发。',
    trig: ['编写 RELEASE 发布计划', '上线前核验矩阵 17 项、TR 结论、CR 与回滚预案', '制定灰度步骤与值守分工'],
    notTrig: ['编写测试报告（用 sdlc-test-execution）', '写值班手册（用 sdlc-to-operations）'],
    role: ['组织发布范围、灰度步骤、回滚预案与准出核验', '已生效且准出通过的 TR、ITER 迭代信息', 'sdlc-to-operations 与发布负责人', 'TR 草稿或非准出通过禁放行；未结 CR 不得默认豁免；P0 安全问题不得特批'],
    ctxMode: 'skill',
    refs: [],
    clarify: false,
    ctxNotes: ['运行 `context build` 获取发布治理规则与上游关键结论切片。'],
    owned: ['RELEASE', 'ITER'],
    rules: [
      '编号正则：RELEASE `{RELEASE}`、ITER `{ITER}`。`TRACE-TR-RELEASE-STATE` 强制 TR 有效且结论为通过。',
      '上线门禁 `pre-release` 须 0 error；追溯矩阵 17 项检查结论须全为「是/不适用」。',
      '回滚预案写明触发指标、执行人；不可逆 DDL 写前向修复策略。',
    ],
    gates: [
      'node docs/00-governance/scripts/sdlc-gate.cjs lint --path <RELEASE 路径>',
      'node docs/00-governance/scripts/sdlc-gate.cjs pre-release --repo-root .',
    ],
    review: 'independent',
  },
  'sdlc-to-operations': {
    cn: '运维与安全运营文档（RUNBOOK / INCIDENT / SECURITY）',
    description: '编写运行手册（RUNBOOK）、故障事件报告（INCIDENT）与安全合规说明（SECURITY），保证应急步骤可执行、权限最小与凭据零泄漏。当用户要求写运维手册、复盘或安全合规文档时触发。',
    trig: ['写 RUNBOOK 值班 SOP / 应急预案', '写 INCIDENT 故障复盘与改进项', '写 SECURITY 权限/等保/安全方案'],
    notTrig: ['上线发布计划（用 sdlc-to-release）', '记录软件 BUG 单（用 sdlc-test-execution）'],
    role: ['编写值守规程、告警处置、应急恢复步骤与安全控制映射', 'RELEASE 方案与 TD 非功能/安全设计', '运维团队与审计合规检查', '禁贴生产密码/Token/私钥/完整连接串；高危操作须审批复核与回滚步骤'],
    ctxMode: 'skill',
    refs: [],
    clarify: false,
    ctxNotes: ['运行 `context build --tags security` 获取安全红线、防提示词注入与最小权限规则。'],
    owned: ['RUNBOOK', 'INCIDENT', 'SECURITY'],
    rules: [
      '编号正则：SECURITY `{SECURITY}`、INCIDENT `{INCIDENT}`；RUNBOOK 遵循模板 filePattern。',
      'MCP 隔离（`SEC-MCP-ISOLATION`）：禁止 `autoApprove`/`trust: true` 或工具通配符 `*` 全放行，只许显式最小只读白名单。',
      '凭据红线（`SEC-CRED-SCAN`）：真实样式密钥/password 赋值即 error；`${ENV_NAME}`、`your-xxx` 等占位值不误报。',
    ],
    gates: [
      'node docs/00-governance/scripts/sdlc-gate.cjs lint --path <RUNBOOK/INCIDENT/SECURITY 路径>',
      'node docs/00-governance/scripts/sdlc-gate.cjs lint --rules SEC-CRED-SCAN,SEC-MCP-ISOLATION',
    ],
    review: 'independent',
  },
  'sdlc-change-request': {
    cn: '变更申请与结清（CR）',
    description: '发起与处置变更申请单（CR），记录问题、影响、建议与结论，控制未结清 CR 对编码和生效的阻塞。当用户要求提需求/设计变更、写 CR 或处理 CR 阻塞时触发。',
    trig: ['对已生效/评审中文档提正式变更', '填写 CR 结论与提出方确认', '上游变更需刷新下游前发 CR'],
    notTrig: ['绕过 CR 直改已生效正文（触发 `GATE-EFFECTIVE-TAMPERED`）', '写普通开发任务包（用 sdlc-to-tasks）'],
    role: ['记录 CR 问题、影响面、处置方案与结清状态', '被变更文档（`目标文档`、`目标章节` 必填）', 'sdlc-governance 与责任人；未结清 CR 阻塞 `exec`（`EXEC-CR-GATE`）', '未确认不得伪造「已完成」；属上游逃逸缺陷须落实归因与回流'],
    ctxMode: 'skill',
    refs: [],
    clarify: false,
    ctxNotes: ['运行 `context build` 获取变更与规则回流纪律卡片。'],
    owned: ['CR'],
    rules: [
      'CR 编号正则 `{CR}`；文件 `{crFilePat}`；必填 `目标文档`、`目标章节`、`提出方（角色/姓名）`、`提出时间`、`期望处置期限`。',
      '若目标属于提出方当前角色自有文档或目标内容其实正确（仅理解偏差）→ 不走 CR 并停止说明；同一目标已有未结同主题 CR 不重复新建。',
      '初始 `结论`=`待评审`、`提出方确认`=`待确认`（可通过 lint）。`exec` 对未结清 CR 拦截（`EXEC-CR-GATE`）：`结论` 为 `待评审`/`处理中`/`已接受待迁移` 即未结清；`结论`=`已完成` 但 `提出方确认` 非 `已确认` 同样未结清（`已拒绝` 须留拒绝理由）。',
      'CR 状态枚举取自 `status-machines.json` `cr` 配置；下游暴露的上游根因变更同步补齐逃逸归因三字段与 48h 回流。',
    ],
    gates: [
      'node docs/00-governance/scripts/sdlc-gate.cjs lint --path <CR 路径>',
      'node docs/00-governance/scripts/sdlc-gate.cjs exec branch --branch <当前分支名>',
    ],
    review: 'independent',
  },
};

function escCell(s) {
  return String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

export function renderSkillMarkdown(skillName, contracts) {
  const { meta, types, typesDoc, idp, api, db, uiux, rulesDoc, roles, status, permissions } = contracts;
  const m = M[skillName];
  if (!m) throw new Error(`未知技能名：${skillName}`);

  const map = {
    PRD: idp.PRD || '', MOD: idp.MOD || '', FEAT: idp.FEAT || '', FR: idp.FR || '', GBR: idp.GBR || '', AC: idp.AC || '',
    TP: idp.TP || '', TC: idp.TC || '', TR: idp.TR || '', BUG: idp.BUG || '', CR: idp.CR || '', ITER: idp.ITER || '',
    RELEASE: idp.RELEASE || '', SECURITY: idp.SECURITY || '', INCIDENT: idp.INCIDENT || '',
    envelope: (api.envelope?.fields || []).map(f => `\`${f.name}\`(${f.type})`).join('、'),
    errPat: api.errorCode?.pattern || '',
    pathRule: api.pathRule || '', pathPat: api.pathPattern || '',
    naming: typeof api.namingConvention === 'string' ? api.namingConvention : JSON.stringify(api.namingConvention),
    methods: (api.idempotency?.appliesToMethods || []).join('/'),
    idemHeader: api.idempotency?.headerName || 'Idempotency-Key',
    replayHeader: api.idempotency?.replayHeader || 'Idempotent-Replay',
    exempt: (api.idempotency?.exemptPathKeywords || []).join('、'),
    tablePat: db.tableNamePattern || '',
    forbidPrefix: (db.forbiddenTablePrefixes || []).map(x => '`' + x + '`').join('、'),
    uiuxStates: (uiux.states || []).join('、'),
    fuzzy: (typesDoc.fuzzyWords || []).map(w => `“${w}”`).join('、'),
    taskH2: (types.TASK?.h2 || []).map(x => x).join('、'),
    stages: (typesDoc.escapeAttribution?.rootCauseStageEnum || []).join('/'),
    catchEnum: (typesDoc.escapeAttribution?.shouldGateHaveCaughtEnum || []).join('/'),
    pending: typesDoc.escapeAttribution?.pendingValue || '待归因',
    branchPat: status.branchPattern || '', branchExample: status.branchExample || '',
    crFilePat: types.CR?.filePattern || '',
  };
  const fill = (s) => String(s).replace(/\{([A-Za-z0-9_]+)\}/g, (whole, k) => (Object.prototype.hasOwnProperty.call(map, k) ? map[k] : whole));

  const ownersRel = '.sdlc/actors.yaml';
  const legacyOwnersRel = roles.projectOwnersFile || '.sdlc/owners.yaml';
  const rolesRel = roles.projectRolesFile || '.sdlc/roles.yaml';
  const gate = 'node docs/00-governance/scripts/sdlc-gate.cjs';
  const skillPerm = permissions?.skills?.[skillName];
  const startRoles = skillPerm?.allowed_start_roles || [];
  const roleHint = startRoles.length === 1 ? startRoles[0] : `<${startRoles.join('|')}>`;
  const defaultRole = startRoles[0] || 'R10';
  const outputTypes = (skillPerm?.output_types || []).map(x => String(x).toLowerCase());
  const outputFlag = outputTypes.length > 1 ? ` --output <${outputTypes.join('|')}>` : '';

  const L = [];
  L.push('---');
  L.push(`name: ${skillName}`);
  L.push(`description: ${m.description}`);
  L.push(`version: "${meta.packVersion}"`);
  L.push('---');
  L.push('', `# ${m.cn}`, '');
  L.push(`> pack ${meta.packVersion}/kit ${meta.kitVersion}/模板 ${meta.templateVersion}；硬约束见 \`contracts/\` 与 \`sdlc-gate\`。`);
  L.push('');

  // 1
  L.push('## 1. 触发与不触发边界', '');
  L.push(`- 触发：${m.trig.join('；')}。`);
  L.push(`- 不触发：${m.notTrig.join('；')}。`);
  L.push('');

  // 2
  L.push('## 2. 角色与上下游职责边界', '');
  L.push(`- 主责：${m.role[0]}`);
  L.push(`- 启动授权：仅 ${startRoles.join(' / ') || '(无)'} 可执行；权限唯一事实源 \`contracts/roles/permissions.json\`，越权由 \`context build\` 拒绝并零写盘。`);
  L.push(`- 上游：${m.role[1]}`);
  L.push(`- 下游：${m.role[2]}`);
  L.push(`- 红线：${m.role[3]}`);
  const statusRule = skillName === 'sdlc-change-request'
    ? 'CR 无 `status`/`version`：只写「结论」「提出方确认」枚举；上游生效写入由 `approve` 完成。'
    : '只写 `draft`（`in_review` 由评审工具写；`reviewed` 仅 TC/BUG 经 `review-card-sign` 写）；禁手写 effective/reviewed、代签、改摘要行。';
  L.push(`- 状态：${statusRule}`);
  L.push('');

  // 3
  L.push('## 3. 上下文装配（唯一入口）', '', '项目根执行：', '', '```bash');
  const baseCmd = `${gate} context build --skill ${skillName} --role ${roleHint} --actor <actor-id>${outputFlag}`;
  if (m.ctxMode === 'task') {
    if (skillName === 'sdlc-to-tasks') L.push(`${baseCmd} --feature <FEAT编号>`);
    else L.push(`${baseCmd} --task <TASK编号>`);
  } else if (m.ctxMode === 'plain') {
    L.push(baseCmd);
  } else if (['sdlc-to-api', 'sdlc-to-tech-design', 'sdlc-to-database', 'sdlc-to-uiux'].includes(skillName)) {
    L.push(`${baseCmd} --feature <FEAT编号>`);
  } else {
    L.push(baseCmd);
  }
  L.push('```', '');
  for (const n of m.ctxNotes) L.push(`- ${n}`);
  if (m.refs?.length) L.push(`- **必读 references**：${m.refs.map(r => `\`references/${r}\``).join('、')}（先读相关章节）。`);
  L.push('- P0 全注入；非 P0 按相关性在 1200 token 内裁剪（`--max-tokens` 调，省略见 `omittedNonP0Ids`）。');
  L.push('');
  L.push('**执行前门禁（不通过仅报阻断原因与待澄清问题，不写文件）**：');
  L.push('- **意图范围**：不明先只读排查，唯一可推断时列依据并**经用户确认才写**；多候选或无法推断即停，**不明确不写文件**。');
  L.push('- **冲突阶段**：核对编号/路径/状态/归属与上游生效；已生效目标先判阶段（开发前/开发中/验收后），矛盾即停；下游不改上游，变更走 CR。');
  if (m.refs?.length) {
    L.push('- **规范上下文**：先读 `docs/standards/AGENTS.md` 与必读 `references/`，核对上游生效；不足/未生效即停列缺口，**禁编造/推测**。');
  } else {
    L.push('- **规范上下文**：先读 `docs/standards/AGENTS.md` 与适用规范条款（本技能无内置 references 目录），核对上游生效；不足/未生效即停列缺口，**禁编造/推测**。');
  }
  if (m.clarify) L.push('- **澄清前置（内联）**：按 sdlc-grilling 与 `references/grilling-questions.md` 分轮澄清给推荐结论，确认后写；无需先启动 sdlc-grilling，未决项记开放问题。');
  L.push('');

  // 4
  L.push('## 4. 产出契约与模板入口', '');
  if (m.owned.length) {
    const ownSpecs = m.owned.map(t => ({ t, spec: types[t] })).filter(x => x.spec);
    const rootsAll = ownSpecs.map(x => (x.spec.roots || []).join('、'));
    const sameRoot = rootsAll.length > 1 && rootsAll.every(r => r === rootsAll[0]);
    L.push(`模板在 \`docs/00-governance/templates/\`（Codegen 生成，禁手改${sameRoot ? `；落位 \`${rootsAll[0]}\`` : ''}）：`, '');
    for (const { t, spec } of ownSpecs) {
      const roots = (spec.roots || []).join('、');
      const req = Object.keys(spec.requiredFields || {}).join('、') || '通用字段';
      L.push(`- ${t}：\`${String(spec.template).split('/').pop()}\`（\`${spec.filePattern || ''}\`；${sameRoot ? '' : roots + '；'}必填：${req}）`);
    }
    L.push('');
  } else {
    L.push(`- 不直接产出受管业务规格文档；评审报告由 \`review-submit\` 自动生成。业务角色词典：\`${rolesRel}\`（仅需求业务角色）；研发人员/签发人注册表：\`${ownersRel}\`（执行授权来自 \`contracts/roles/permissions.json\`，严格模式唯一事实源；仅 legacy 兼容项目使用 \`${legacyOwnersRel}\`）。`, '');
  }
  L.push('**硬约束要点**：');
  for (const r of m.rules) L.push(`- ${fill(r)}`);
  if (skillName === 'sdlc-to-uiux') {
    L.push('- 设计基线输入：内置 `references/design-guidance.md`（必须参考）与可选 `ui-ux-pro-max` 设计基线库；提问与字段参考 `references/grilling-questions.md` 和 `references/domain-guide.md`。');
  }
  if (skillName === 'sdlc-implement') {
    L.push('- TDD（内联）：本会话按 `sdlc-test-driven-development` 红-绿-重构，无需先单独启动。');
  }
  if (skillName === 'sdlc-to-database') {
    L.push('- 上游业务约束歧义时不自行拍板：先内联澄清（sdlc-grilling 方法）；仍无法确认再回流需求层/CR，不得自行定表结构约束。');
  }
  L.push('');

  // 5
  L.push('## 5. 门禁、隔离评审与真人签发', '', '门禁自检：');
  const cmdGates = m.gates.filter(g => /^(node|pwsh|powershell|#)\s/.test(String(g).trim()));
  const noteGates = m.gates.filter(g => !/^(node|pwsh|powershell|#)\s/.test(String(g).trim()));
  if (cmdGates.length) { L.push('', '```bash'); for (const g of cmdGates) L.push(g); L.push('```'); }
  L.push('');
  for (const n of noteGates) L.push(`- 门禁说明：${n}`);
  L.push('- **退出码**：0 通过；1 规则违规；2 环境/参数/版本锁（INSTALL-VERSION-LOCK 升 kit）或未知参数；3 待后续动作。');
  const refCheckPhrase = m.refs?.length ? '模板/references' : '模板/适用规范条款（本技能无内置 references）';
  L.push(`- **执行后自检与规范 review（必做）**：记录命令/退出码/证据等级；对照规范/${refCheckPhrase} 逐项判定「符合/不适用/存在例外」+条款号+证据；「必须」不符先修正，否则登记例外并停交接；未执行禁写通过。`);
  L.push('- **改动清单与漂移检查（必做）**：列出增删改文件与摘要，核对落实/位置/无冲突重复遗漏及文档/脚本/版本/测试/引用一致；涉 Git/发布核对工作区/提交/远端；漂移如实说明并处理，未处理停交接，**不得称已完成**。');
  const emitsDeliverable = (m.owned && m.owned.length > 0) || ['sdlc-implement', 'sdlc-test-execution', 'sdlc-test-driven-development'].includes(skillName);
  if (skillName === 'sdlc-implement' || skillName === 'sdlc-test-execution') {
    L.push('- **交付**：状态动作、改动清单与漂移结论、自检退出码、评审要点、待确认项；不得代签。');
  } else {
    const nextStep = emitsDeliverable ? '签发型→approve；非签发型→§6 签终审卡' : '无自有签发文档；按本节交付边界移交';
    L.push(`- **交付**：状态、改动清单与漂移结论、自检退出码、评审要点、待确认项、下一步（${nextStep}）；不得改 effective/代签/改评审结论。`);
  }

  if (m.review === 'independent' || m.review === 'governance') {
    const sigOwned = m.owned.filter(t => types[t] && types[t].requiresApprovalSignature !== false);
    if (sigOwned.length > 0) {
      L.push('', `隔离评审、整改与真人签发见 §6（仅 ${sigOwned.join(' / ')} 走 approve，其他类型拒绝且零写盘）。`);

    const nonSigNotes = {
      TC: '`TC` 不走 `approve`：编排评审 accept 后须非作者人类 `review-card → review-card-payload → 离线签名 → review-card-sign` 才锁定 `reviewed`（严格模式 G3/lint/docpack 校验签名链，永不 `effective`）；`review-pack`/`approve` 拒绝。',
      BUG: '`BUG` 不走 `approve`：可走编排 `review-submit`（非必须），accept 后须非作者人类 `review-card → review-card-payload → 离线签名 → review-card-sign` 才锁定 `reviewed`（严格模式 lint 校验签名链）；关闭行须逃逸归因+`gate_improvement_ref`，禁标 `effective`。',
    };
    for (const t of m.owned.filter(x => types[x] && types[x].requiresApprovalSignature === false)) {
      if (nonSigNotes[t]) L.push(`- ${nonSigNotes[t]}`);
    }
    } else if (m.owned.length > 0) {
      L.push('', '交付边界：', '');
      L.push('- `CR`（requiresApprovalSignature=false）无 `status`/`version`，不走 `review-pack`/`approve`（工具拒绝）；编排 `review-submit` 可用非必须（accept 后须 `review-card → review-card-payload → 离线签名 → review-card-sign` 进入 `cr_closure`，签名不改 CR status）；按 §4 的结论/提出方确认状态机与 §5 `lint`/`exec`（`EXEC-CR-GATE`）闭环。');
    } else {
      L.push('', '治理交付边界：', '');
      L.push('- 本技能不产出需签发的业务规格；按角色权限执行 `stage-check`、`handoff`、`rework`、`converge` 与规则审计；不得代替人类签发。');
    }
  } else if (m.review === 'code') {
    L.push('', '代码与证据闭环：', '');
    L.push('- 代码与测试经 MR + CI 门禁（`lint` / `trace --junit <JUnit XML>` / `exec preflight`）全绿后由人工评审合入，不走 `approve`。');
    if (skillName === 'sdlc-implement') {
      L.push('- `DELIVERY`（无 `code`/`status`/`version`）随代码 MR 提交，必须走 §6 编排评审并经非作者人类 `review-card-payload → 离线签名 → review-card-sign` 签终审卡后配 `lint --path` + MR 闭环；不走 `approve`。');
    }
  } else {
    L.push('', '交付边界：', '');
    L.push(`- 本技能交付辅助成果，移交对应规格技能或项目负责人；不得自行签发任何正式文档为已生效（签发一律由 ${ownersRel} 登记的 kind: human 真人在独立评审通过后执行 \`approve --signature\`）。`);
  }

  // 6. Review / closure guidance conditioned on owned document types (signable vs non-signable)
  if (emitsDeliverable) {
    L.push('', '## 6. 独立评审', '');
    const ownedTypes = (m.owned || []).filter(t => types[t]);
    const sigTypes = ownedTypes.filter(t => types[t].requiresApprovalSignature !== false);
    const nonSigTypes = ownedTypes.filter(t => types[t].requiresApprovalSignature === false);
    const codeSkill = ['sdlc-implement', 'sdlc-test-execution', 'sdlc-test-driven-development'].includes(skillName);
    if (sigTypes.length > 0) {
      const sigList = sigTypes.join(' / ');
      const sigNote = nonSigTypes.length > 0 ? `（仅 ${sigList} 走 approve）` : '';
      L.push(`1. \`review-self --file <路径> --role <角色> --actor <作者>\`${sigNote}：自检，不替代独立评审。`);
      L.push(`2. \`review-prepare --file <路径> --skill ${skillName} --role <角色> --actor <作者> --run <本技能租约>\`：runner 验证通过才派发，否则停下交人类按 \`.sdlc/reviews/<code>/prompt-rN.md\`。`);
      L.push('3. `review-submit --file <路径> --report <结果> --role <评审角色> --actor <派发人>`：不通过按 findings 整改；3 轮 `REVIEW-ROUND-LIMIT` 升级 R2/R10；目标变更 `REVIEW-RESULT-STALE`。');
      if (nonSigTypes.length > 0) {
        L.push('4. `accept` 后 `review-card` 生成终审卡：签发型非作者人类 `approval-payload → 离线签名 → approve`；非签发型 `review-card-payload → 离线签名 → review-card-sign`（Agent 拒绝/零写盘；TC/BUG 签后写 `reviewed`）。');
      } else {
        L.push('4. accept 后 `review-card` 生成终审卡，非作者授权人类 `approve`（双签为组织可选，非机器强制）。');
      }
      if (nonSigTypes.length > 0) {
        if (nonSigTypes.includes('TC')) {
          L.push('- `TC` 不走 `approve`：编排评审 accept 后须 `review-card → review-card-payload → 离线签名 → review-card-sign` 才锁 `reviewed`（严格模式 G3/lint/docpack 校验签名链）；`review-pack`/`approve` 拒绝。');
        }
        if (nonSigTypes.includes('BUG')) {
          L.push('- `BUG` 不走 `approve`：可走编排 `review-submit`（非必须），accept 后须 `review-card → review-card-payload → 离线签名 → review-card-sign` 才锁 `reviewed`；`review-pack`/`approve` 拒绝。');
        }
      }
    } else if (codeSkill) {
      const produced = ownedTypes.length ? ownedTypes.join(' / ') : '代码与测试';
      if (skillName === 'sdlc-implement') {
        L.push(`- 产出 ${produced} 不走 \`approve\`（\`review-pack\`/\`approve\` 拒绝）；须走编排评审链 \`review-self → review-prepare → review-submit → review-card → review-card-payload → 离线签名 → review-card-sign\`，再按 §5 走 MR + CI。`);
        L.push('- TASK 等受管文档评审须用对应起草技能（如 `sdlc-to-tasks`）租约，不得以本技能或 DELIVERY 租约代评（`EXEC-LEASE-REQUIRED`）。');
      } else {
        L.push(`- 产出 ${produced} 不走 \`approve\`；由 §5 的 MR + CI（\`lint\`/\`trace --junit\`/\`exec preflight\`）验证证据。`);
      }
    } else {
      const produced = ownedTypes.length ? `产出 ${ownedTypes.join(' / ')} 均为` : '';
      L.push(`- 本技能${produced}非签发类型，不走 \`review-pack\`/\`approve\`；编排 \`review-submit\` 可用非必须（accept 后须 \`review-card → review-card-payload → 离线签名 → review-card-sign\` 闭环，不进入 approve；Agent 环境拒绝）；按 §5 门禁与角色边界闭环。`);
    }
  }
  return L.join('\n').replace(/\r?\n/g, '\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}
