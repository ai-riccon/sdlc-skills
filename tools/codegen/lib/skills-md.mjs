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
    ctxNotes: ['本技能以对话访谈为主，不批量加载规格模板与编码规则；只读用户草稿或上游相关段落。', '新想法尚无 FEAT 时直接运行下方基础命令即可，禁止编造编号；复盘已有特性时可附加 `--feature <已存在的FEAT编号>` 抽取上游角色/规则关键节作对照底稿。'],
    owned: [],
    rules: ['访谈顺序：资金精度与口径 → 角色权限 → 状态全分支与回退 → 并发/重复提交 → 失败补偿 → 留痕审计。', '未闭环项写入正式文档开放问题表（open），禁止默认“应该没问题”。'],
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
    ctxNotes: ['先运行 `docpack verify` 确认任务包快照有效；编码切片已内嵌在 TASK 第 3 节。', '下方 `context build` 补充写路径边界、真实断言与快照纪律规则。'],
    owned: [],
    rules: ['测试名/注解绑定 AC 编号（如 `@Tag("AC-AUTH-01-01")`），门禁从测试代码与 JUnit XML 提取证据，文档字符串不算覆盖。', '分支须符合 `branchPattern`（`feat/<域>/TASK-...` 或 `fix/<域>/TASK-...`）并与 `--task` 一致。', '`trace --junit <XML>` 校验真实 passed 且 0 failure/error，未跑测试不能通过 `TRACE-COVERAGE-JUNIT`。'],
    gates: [
      'node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK编号>',
      'node docs/00-governance/scripts/sdlc-gate.cjs exec --branch <当前分支名> --task <TASK编号>',
      'node docs/00-governance/scripts/sdlc-gate.cjs trace --junit <JUnit XML路径>',
    ],
    review: 'code',
  },
  'sdlc-install': {
    cn: 'SDLC 套件安装与迁移（sdlc-install）',
    description: '负责 sdlc-skills 安装/升级检查与项目 kit 初始化、受控升级、备份和 v2.0 迁移。当用户要求安装/升级技能包、初始化项目模板门禁或迁移旧文档时触发；不写业务文档。',
    trig: ['初始化项目 kit（init）', '升级 pack/kit 或处理版本锁 INSTALL-VERSION-LOCK', '执行旧项目到 v2.0 契约的迁移'],
    notTrig: ['起草 PRD/API 等业务规格（用 sdlc-to-*）', '手改 status: effective 或代签（绝对禁止）'],
    role: ['执行官方安装脚本、kit 初始化/预检/迁移并保护本地自定义配置', '仓库 contracts/ 与 sdlc-install/assets/kit（kit 唯一事实源）', '全部 SDLC 技能（依赖安装后的版本锁与 bundle）', '绝不伪造 owners.yaml 姓名或代跑 approve；未确认迁移的破坏性升级不写盘（exit 3）'],
    ctxMode: 'install',
    ctxNotes: ['安装升级以文件哈希、manifest 与脚本退出码为准，无需注入业务规则卡片。', '规范同步用 `sync-standards`（默认 dry-run，`--write` 才落盘且防缩水）。'],
    owned: [],
    rules: [
      '技能安装：`install.ps1`（`-Target` 指定目录、`-Check` 只读校验、`-Force` 覆盖前备份到 `<Target>/.sdlc-backup/`）；强制校验各 SKILL.md version 与 manifest.yaml 一致。',
      'kit 初始化：`install-kit.ps1 -Action init -ProjectRoot <根>`；同名不同内容未加 `-BackupConflicts` → exit 2 且零写入。',
      'kit 升级：`install-kit.ps1 -Action upgrade`。遇破坏性升级（主版本或 templateVersion 变化）未加 `-ApplyMigration` → 不写文件并 **exit 3**；加 `-ApplyMigration` 自动备份并跑 `migrate --write`。',
      'install-kit 退出码：0=成功且 lint 无 error；1=check 发现版本/replace 文件/managed 块漂移；2=环境错/未初始化/init 冲突；3=需后续动作（预检未迁移、迁移后仍有 lint error 或待真人重新签发）。',
      '`AGENTS.md` 只合并 `SDLC-KIT:MANAGED` 托管块，完整保留 `PROJECT:CUSTOM` 块与用户外部自定义；`living`（追溯矩阵、设计决策、error-codes.yaml）永不覆盖；未改动的 obsolete kit 文件移入备份 `obsolete/`，本地改过的保留。',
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
    trig: ['全库追溯矩阵 17 项检查、孤立/幽灵编号排查', '组织独立评审（review-pack / review-submit）', 'owners.yaml 登记审计、CR/BUG 归因闭环与质量度量'],
    notTrig: ['代写某份 PRD/API/DB 正文（交对应领域技能）', '替真人签发或批准 CR 结论'],
    role: ['维护追溯图、角色与评审纪律，组织独立 Critic 与度量', '全量受管文档受管字段、`.sdlc/owners.yaml`、角色登记表', '全体 SDLC 技能与项目负责人', '追溯只认 frontmatter 与受管表格字段，正文备注提及编号不算追溯；禁把活文档口头“是”当证据'],
    ctxMode: 'skill',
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
    description: '按契约起草/修订 PRD（总纲）、MOD（模块需求）与 FEAT（特性卡），保证业务规则不越技术层、角色已登记、FR/AC 可测可追溯。当用户要求写需求、拆模块或写 AC 时触发；不写 OpenAPI 或 SQL 表结构。',
    trig: ['新建/修订 PRD、MOD、FEAT', '补充 GBR/BR/FR/AC 与权限矩阵', '把 sdlc-grilling 访谈结论落成正式需求'],
    notTrig: ['写接口契约（用 sdlc-to-api）', '写表 DDL/索引（用 sdlc-to-database）', '拆开发任务（用 sdlc-to-tasks）'],
    role: ['编写 L1 PRD → L2 MOD → L3 FEAT 与 GBR/BR/FR/AC 定义', '业务诉求、访谈结论、已生效上游需求（PRD→MOD→FEAT）', 'sdlc-to-tech-design、sdlc-to-uiux、sdlc-to-tasks', '需求层禁写 SQL、`/v1/` 路径、缓存 Key、字段类型/长度/超时毫秒、Service/Controller 类名（`REQ-LAYERING-AST`）'],
    ctxMode: 'skill',
    ctxNotes: ['写作前先跑 `context build` 获取 AC 充分性、范围不膨胀、开放问题诚实、无环依赖 P0 规则及上游切片。', '角色名必须在上游 MOD 权限矩阵或角色登记表中存在。'],
    owned: ['PRD', 'MOD', 'FEAT'],
    rules: [
      '编号正则：PRD `{PRD}`、MOD `{MOD}`、FEAT `{FEAT}`、FR `{FR}`、GBR `{GBR}`、AC `{AC}`；文件名与编号域一致（如 `prd-100-auth.md` ↔ `PRD-100`）。',
      'AC 可测（`LINT-AC-TESTABLE`）：前提/操作非空；预期结果禁模糊词（{fuzzy}），须写可观察状态/返回值；`对应 FR` 引用本特性已定义 FR，每条 FR 至少被 1 条 AC 覆盖。',
      'H2 标题及顺序与模板完全一致（「变更记录」「例外登记」按该类型模板实际 H2 保留，模板无此节不增）；禁全 `—` 假行（`LINT-TABLE-ALL-NOT-FIRST`）、禁 `<...>` 与占位符（`LINT-PLACEHOLDER-ZERO`）。',
      'MOD `所属总纲` 指向有效 PRD；FEAT `所属模块` 指向域一致的 MOD（`MOD-AUTH` ↔ `FEAT-AUTH-...`）。',
    ],
    gates: [
      'node docs/00-governance/scripts/sdlc-gate.cjs lint --path <PRD/MOD/FEAT 路径>',
      'node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .',
    ],
    review: 'independent',
  },
  'sdlc-to-tech-design': {
    cn: '技术方案与 ADR 编写（TD / ADR）',
    description: '把已生效需求转成技术方案（TD：边界、领域/数据模型、接口项登记、非功能与安全）及 ADR 架构决策记录。当用户要求写技术方案、系统设计或 ADR 时触发。',
    trig: ['编写/修订 TD 技术方案', '重大选型编写 ADR', '为 API/DB/TASK 提供上游设计'],
    notTrig: ['写 OpenAPI YAML 细节（用 sdlc-to-api）', '写完整建表设计（用 sdlc-to-database）', '拆任务（用 sdlc-to-tasks）'],
    role: ['设计模块边界、领域/数据模型、IF 接口项登记与非功能安全方案', '已生效 PRD/MOD/FEAT（`对应需求` 指向真实编号）', 'sdlc-to-api（IF 须在 TD 登记）、sdlc-to-database、sdlc-to-tasks', '禁引未定义需求/AC；开放问题未闭环禁称“全部关闭”；禁设计绕过 P0 安全红线的后门'],
    ctxMode: 'skill',
    ctxNotes: ['运行 `context build --feature <FEAT编号>` 获取接口语义、IF 登记纪律、ADR 取舍准则与上游关键节。'],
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
    description: '编写符合统一信封、幂等与六位错误码契约的 API 文档与 OpenAPI 3.1 文件，保证 Markdown 表与 YAML 一致、字段 camelCase、接口项已在 TD 登记。当用户要求设计接口或写 OpenAPI 时触发。',
    trig: ['新建/修订 API 文档与 `.openapi.yaml`', '定义请求/响应、错误码、分页与幂等', '把 TD 接口项落成 OpenAPI'],
    notTrig: ['写业务需求/AC（用 sdlc-to-requirements）', '写建表 DDL（用 sdlc-to-database）'],
    role: ['定义 REST API Markdown + OpenAPI 3.1 契约与消息契约', '已生效 FEAT 与 TD（`接口项编号` 来自 TD if-registry）', 'sdlc-implement 后端实现、前端联调与契约测试', '禁改响应信封字段/类型；禁把 Idempotency-Key 放 body；禁文档与 YAML 方法/路径/operationId 不一致'],
    ctxMode: 'skill',
    ctxNotes: ['运行 `context build` 获取幂等重放语义、接口业务语义 P0 规则与上游切片。', 'OpenAPI 文件落位 `docs/design/**/*.openapi.yaml`，门禁自动扫描该目录契约文件。'],
    owned: ['API'],
    rules: [
      '信封字段：{envelope}；`code` 为 integer（成功 0，业务错为六位整数，正则 `{errPat}`）；`data` 必须是 `object|null`。',
      '路径：{pathRule}（正则 `{pathPat}`）；字段命名 `{naming}`。',
      '幂等：{methods} 非豁免路径须在 OpenAPI 声明 header `{idemHeader}`（`required: true`）和 2xx 响应头 `{replayHeader}`；同键同参返回首次状态码/响应体并带 `{replayHeader}: true`，同键异参报幂等参数不一致码；HTTP 409 仅用于并发/状态冲突，严禁表示幂等重放成功。豁免词：{exempt}。',
      '一致性（`API-CONTRACT-MATCH` / `API-IF-IN-TD`）：API 文档「文件」列指向 `.openapi.yaml`（如 `docs/design/auth/auth-api-001-card.openapi.yaml`），表内方法+路径+operationId 与 YAML 一致；错误码列只能是 `0` 或已注册六位整数；`接口项编号` 同时写入 `关联接口项` 字段。',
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
    description: '编写界面信息架构、交互/视觉标注、文案清单与 10 种界面状态规格（UIUX）。当用户要求写 UI 规格、交互说明或界面状态稿清单时触发；不用于生成海报图片。',
    trig: ['编写 UIUX 设计规格', '补齐加载/空态/异常/权限/长文本状态表', '定义文案与字段展示映射'],
    notTrig: ['生成海报/插画（用图像生成工具）', '写接口路径或表结构（用 sdlc-to-api / sdlc-to-database）'],
    role: ['设计信息架构、交互流程、标注、10 状态与文案映射', '已生效 FEAT（填 `对应特性`、`对应需求`）', '前端开发（sdlc-implement）与测试走查', '禁删改 10 状态列名；不适用须写具体原因而非留空或全 `—`；禁私造上游未定义角色'],
    ctxMode: 'skill',
    ctxNotes: ['运行 `context build` 获取 UIUX 10 状态真实性 P0 规则、术语一致性与上游 FEAT 切片。'],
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
    description: '把已生效需求与设计拆成原子 TASK 任务包：定义 write_scope 白名单、§2 需读章节声明并用 docpack 生成上游切片生成区。当用户要求拆开发任务、生成或刷新任务包时触发。',
    trig: ['从已生效 FEAT/TD/API/DB 拆 TASK', '运行 `docpack build/refresh/verify`', '定义 write_scope 与完成判据'],
    notTrig: ['上游未生效时直接放行正式编码（`TASK-UPSTREAM-NOT-EFFECTIVE` 拦截）', '手改生成区或替上游改 AC'],
    role: ['负责任务粒度、§2 引用与章节声明、write_scope 与开发任务清单', '已生效 FEAT/MOD/PRD 及必要 TD/API/DB', 'sdlc-implement 与 sdlc-test-driven-development', '禁手改 `SDLC:GENERATED` 生成区；禁把上游快照表行当 TASK 自定义编号；禁声明无关上游'],
    ctxMode: 'task',
    ctxNotes: ['用 `context build --task <TASK编号>` 或 `--feature <FEAT编号>` 获取任务边界与快照规则。', '`--allow-draft-upstream` 仅限测试沙箱；正式编码门禁强制上游已生效。'],
    owned: ['TASK'],
    rules: [
      '固定 10 个 H2（无「例外登记」）：{taskH2}；无版本摘要行（`versionLabel: null`）。',
      '`write_scope` 双声明一致非空（frontmatter 数组 + `write-scope` 表）；`exec` 门禁按它拦截越界写（`EXEC-SCOPE-GATE`）。',
      '§2 `task-refs`「需读章节」只写选择器（如 `§7`、`§4, §6`、`7-9`、`全文`），勿写中文标题。强制 **ctx 行声明 == §2 声明 == 生成快照章节集合**（`TASK-SLICE-SET-MATCH`）。',
      '切片哈希只校验被引用 `slice_sha256`：上游未引用章节改动或 CRLF 差异不误报，被引切片改动须 `docpack refresh`。',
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
    role: ['按任务包快照与 write_scope 交付代码、测试与证据，写 DELIVERY', 'TASK（docpack 校验通过）+ 已生效 FEAT/TD/API/DB', 'sdlc-test-execution 与评审签发人', '禁改门禁脚本/模板/AGENTS.md 托管块/owners.yaml；未结 CR 禁编码（`EXEC-CR-GATE`）；禁编造测试证据'],
    ctxMode: 'task',
    ctxNotes: ['编码前运行 `context build --task <TASK编号>` 装配执行红线与任务切片。', '离线层：生成区已内嵌所需切片；受控追读层：仅在允许且确需核对时读 §2 白名单文件，上游变动须停手刷新。'],
    owned: ['DELIVERY'],
    rules: [
      '分支匹配 `{branchPat}`（示例 `{branchExample}`）且与 `--task` 一致（`EXEC-BRANCH-GATE`）。',
      '改动须在 `write_scope` 内，托管禁改区（门禁/模板/规范/脚本/owners.yaml/AGENTS.md 等）一律拦截（`EXEC-SCOPE-GATE`）。',
      '存在未结清 CR 时报 `EXEC-CR-GATE` 阻断编码。',
      'DELIVERY 固定 H2 含「2. 逐章自检结果」（只填真实门禁退出码、测试报告证据，禁写空话）与「6. Agent 参与情况」（如实披露 AI 生成范围）。',
    ],
    gates: [
      'node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK编号>',
      'node docs/00-governance/scripts/sdlc-gate.cjs exec --branch <当前分支名> --task <TASK编号>',
      'node docs/00-governance/scripts/sdlc-gate.cjs lint --path <DELIVERY 路径> --junit <JUnit XML路径>',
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
    description: '按 TC 执行测试并产出 TR 报告与 BUG 单，用真实 JUnit XML 绑定 AC，落实逃逸归因三字段与 48 小时规则回流。当用户要求执行测试、出测试报告或登记缺陷时触发。',
    trig: ['执行测试写 TR / 登记 BUG', '用 JUnit XML 核验 AC 覆盖与准出结论', '对下游暴露缺陷做根因归因与回流'],
    notTrig: ['未运行测试或无 JUnit 就写“已通过”', '上游根因 BUG 无规则回流证据就关闭'],
    role: ['保证测试记录真实、TR 准出结论可靠、BUG 归因回流闭环', 'TC、JUnit XML 报告、被测实现', 'sdlc-to-release（凭 TR 准出决定上线）', '禁把 failed/未跑测试写成通过；BUG 关闭禁留「待归因」；禁删归因字段逃避回流'],
    ctxMode: 'skill',
    ctxNotes: ['运行 `context build` 装配逃逸归因回流 P0 规则与测试证据纪律。'],
    owned: ['TR', 'BUG'],
    rules: [
      '编号正则：TR `{TR}`、BUG `{BUG}`。TR 状态与发布结论受 `TRACE-TR-RELEASE-STATE` 校验（草稿或非准出通过不能支撑发布）。',
      'JUnit 证据（`TRACE-COVERAGE-JUNIT`）：`trace --junit <XML>` 解析 testcase 与 failure/error/skipped，须存在绑定 AC 的 passed 且 0 failure/error。',
      '逃逸归因字段（CR/BUG 始终必填，关闭前强制正式归因）：`root_cause_stage`（{stages}）、`escaped_upstream_doc`（上游编号）、`should_gate_have_caught`（{catchEnum}）。未关闭可填 `{pending}`；关闭时 `yes|semantic` 必须在 `gate_improvement_ref` 关联改进项（`yes`→新规则+变异测试 PR；`semantic`→新 Rubric+Golden Eval PR）。',
      '48h SLA：上游根因缺陷确认归因后 48 小时内合入新规则/Rubric 与回归用例，把教训固化为永久代码资产。',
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
    ctxNotes: ['运行 `context build` 获取变更与规则回流纪律卡片。'],
    owned: ['CR'],
    rules: [
      'CR 编号正则 `{CR}`；文件 `{crFilePat}`；必填 `目标文档`、`目标章节`、`提出方（角色/姓名）`、`提出时间`、`期望处置期限`。',
      '初始 `结论`=`待评审`、`提出方确认`=`待确认`（可通过 lint）。`exec` 门禁对未结清 CR 拦截（`EXEC-CR-GATE`）：`结论` 为 `待评审`/`处理中`/`已接受待迁移` 即未结清；`结论` 为 `已完成` 但 `提出方确认` 非 `已确认` 同样未结清（`已拒绝` 不属于未结清结论枚举，但须有明确拒绝理由留痕）。',
      'CR 状态枚举取自 `status-machines.json` `cr` 配置；下游暴露的上游根因变更同步补齐逃逸归因三字段与 48h 回流。',
    ],
    gates: [
      'node docs/00-governance/scripts/sdlc-gate.cjs lint --path <CR 路径>',
      'node docs/00-governance/scripts/sdlc-gate.cjs exec --branch <当前分支名>',
    ],
    review: 'independent',
  },
};

function escCell(s) {
  return String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

export function renderSkillMarkdown(skillName, contracts) {
  const { meta, types, typesDoc, idp, api, db, uiux, rulesDoc, roles, status } = contracts;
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

  const ownersRel = roles.projectOwnersFile || '.sdlc/owners.yaml';
  const rolesRel = roles.projectRolesFile || '.sdlc/roles.yaml';
  const gate = 'node docs/00-governance/scripts/sdlc-gate.cjs';

  const L = [];
  L.push('---');
  L.push(`name: ${skillName}`);
  L.push(`description: ${m.description}`);
  L.push(`version: "${meta.packVersion}"`);
  L.push('---');
  L.push('', `# ${m.cn}`, '');
  L.push(`> 契约生成（pack ${meta.packVersion} / kit ${meta.kitVersion} / 模板 ${meta.templateVersion}），硬约束以 \`contracts/\` 与 \`sdlc-gate\` 为准。`);
  L.push('');

  // 1
  L.push('## 1. 触发与不触发边界', '', '- 触发：');
  for (const t of m.trig) L.push(`  - ${t}`);
  L.push('- 不触发：');
  for (const t of m.notTrig) L.push(`  - ${t}`);
  L.push('');

  // 2
  L.push('## 2. 角色与上下游职责边界', '', '| 维度 | 边界约定 |', '|---|---|');
  L.push(`| 主责 | ${escCell(m.role[0])} |`);
  L.push(`| 上游（只读） | ${escCell(m.role[1])} |`);
  L.push(`| 下游接收 | ${escCell(m.role[2])} |`);
  L.push(`| 权限红线 | ${escCell(m.role[3])} |`);
  const statusRule = skillName === 'sdlc-change-request'
    ? 'CR 无 `status`/`version` 字段：只写契约受控的「结论」与「提出方确认」枚举；上游文档生效写入统一由 `approve` 完成。'
    : '起草阶段只写 `draft`（`in_review` 由 `review-submit` 或评审流程写入）；禁手写 `effective`，禁代填评审或签发人，禁手改头部粗体摘要行。';
  L.push(`| 状态纪律 | ${statusRule} |`);
  L.push('');

  // 3
  L.push('## 3. 上下文装配（唯一入口）', '', '在目标项目根目录执行：', '', '```bash');
  const baseCmd = `${gate} context build --skill ${skillName}`;
  if (m.ctxMode === 'task') {
    L.push(`${baseCmd} --task <TASK编号>`);
  } else if (m.ctxMode === 'plain') {
    L.push(baseCmd);
  } else if (['sdlc-to-api', 'sdlc-to-tech-design', 'sdlc-to-database', 'sdlc-to-uiux'].includes(skillName)) {
    L.push(`${baseCmd} --feature <FEAT编号>`);
  } else {
    L.push(baseCmd);
  }
  L.push('```', '');
  for (const n of m.ctxNotes) L.push(`- ${n}`);
  L.push('- 执行前先读 `docs/standards/AGENTS.md` 明确适用规范；意图或边界不清时停手上报，不自行豁免。');
  L.push('- P0 卡片 100% 覆盖注入；非 P0 按相关性在默认 1200 token（`--max-tokens` 可调）预算内裁剪，省略项见 `omittedNonP0Ids`。');
  L.push('');

  // 4
  L.push('## 4. 产出契约与模板入口', '');
  if (m.owned.length) {
    L.push('模板位于 `docs/00-governance/templates/`（Codegen 生成，禁手改生成块）：', '', '| 类型 | 模板文件 | 文件名正则 | 落位目录 | 必填字段 |', '|---|---|---|---|---|');
    for (const t of m.owned) {
      const spec = types[t];
      if (!spec) continue;
      const roots = (spec.roots || []).map(r => r).join('、');
      const req = Object.keys(spec.requiredFields || {}).join('、') || '通用字段';
      L.push(`| ${t} | ${escCell(String(spec.template).split('/').pop())} | \`${escCell(spec.filePattern || '')}\` | ${escCell(roots)} | ${escCell(req)} |`);
    }
    L.push('');
  } else {
    L.push(`- 不直接产出受管业务规格文档；评审报告由 \`review-submit\` 自动生成。角色登记：\`${rolesRel}\`，签发白名单：\`${ownersRel}\`。`, '');
  }
  L.push('**硬约束要点**：');
  for (const r of m.rules) L.push(`- ${fill(r)}`);
  if (skillName === 'sdlc-to-uiux') {
    L.push('- 设计基线输入：内置 `references/design-guidance.md`（必须参考）与可选 `ui-ux-pro-max` 设计基线库；提问与字段参考 `references/grilling-questions.md` 和 `references/domain-guide.md`。');
  }
  if (skillName === 'sdlc-implement') {
    L.push('- TDD 纪律：按 `sdlc-test-driven-development` 技能要求先写失败测试再实现，严格执行红-绿-重构循环。');
  }
  if (skillName === 'sdlc-to-database') {
    L.push('- 上游业务约束歧义时不自行拍板：转交 `sdlc-grilling` 澄清并回流需求层后再定表结构与字段约束。');
  }
  L.push('');

  // 5
  L.push('## 5. 门禁、隔离评审与真人签发', '', '门禁自检：');
  const cmdGates = m.gates.filter(g => /^(node|pwsh|powershell|#)\s/.test(String(g).trim()));
  const noteGates = m.gates.filter(g => !/^(node|pwsh|powershell|#)\s/.test(String(g).trim()));
  if (cmdGates.length) { L.push('', '```bash'); for (const g of cmdGates) L.push(g); L.push('```'); }
  L.push('');
  for (const n of noteGates) L.push(`- 门禁说明：${n}`);
  L.push('- **退出码与版本锁**：0=通过；1=规则违规（按 rule_id 修复）；2=环境/参数/版本锁（`INSTALL-VERSION-LOCK` 须先升级 kit）或未知参数；3=需后续动作（迁移确认等）。');
  L.push('- **必做自检与披露**：逐项核对规范符合性（证据分实测/推断/猜测，未执行禁写通过）；交接列出全部改动文件清单并确认无漂移。');

  if (m.review === 'independent' || m.review === 'governance') {
    L.push('', '隔离 Critic 评审与真人签发（唯一合法生效链）：', '', '```bash');
    const sigOwned = m.owned.filter(t => types[t] && types[t].requiresApprovalSignature !== false);
    L.push(`# 适用 approve 生效链的类型：${sigOwned.join(' / ')}（CR/DELIVERY/TC/BUG/REVIEW 调本链会被拒绝且零写盘）`);
    L.push(`${gate} review-pack --file <文档路径> --mode independent --reviewer <独立模型标识>`);
    L.push('# 未参与起草的独立 Critic 只读评审包（不含作者自辩段）输出 critic-result.json');
    L.push(`${gate} review-submit --file <文档路径> --report <critic-result.json>`);
    L.push(`${gate} approve --file <文档路径> --signer <${ownersRel}登记的姓名或id>`);
    L.push('```', '');
    const rubrics = (rulesDoc.semanticRubrics || []).map(r => r.id).join('、');
    L.push(`- Critic JSON：\`verdict\`∈pass/fail/unknown（unknown 阻断），\`review-submit\` 重算结论不信模型自报（任一 P0 fail/unknown 或无有效例外 P1 fail→不通过；仅有效例外 P1 fail→有条件通过；全 pass→通过）。Rubric 须全覆盖：${rubrics} 及 SEM-ROLE-REGISTRY。`);
    L.push(`- 禁止作者 \`self-review\` 冒充 \`independent\`；\`approve\` 七步校验真人白名单（非角色代码、非作者本人）、门禁 0 error、独立报告与正文哈希绑定后写入 \`approval\`。`);
    L.push('- 生效后改动正文即报 `GATE-EFFECTIVE-TAMPERED`；直接上游实质变更触发下游 `UPSTREAM-STALE`，须走 CR/重评重签。');

    const nonSigNotes = {
      TC: '`TC` 用例集（多行表、无 `code`）不走签发：保持 `draft` 经 MR 评审与 `lint`/`trace` 0 error 闭环，禁标 `effective`。',
      BUG: '`BUG` 缺陷表（多行表、无 `code`）不走签发：按行状态与逃逸归因门禁（关闭行禁待归因、关联 `gate_improvement_ref`）与 MR 评审闭环，禁标文档 `effective`。',
    };
    for (const t of m.owned.filter(x => types[x] && types[x].requiresApprovalSignature === false)) {
      if (nonSigNotes[t]) L.push(`- ${nonSigNotes[t]}`);
    }
  } else if (m.review === 'code') {
    L.push('', '代码与证据闭环：', '');
    L.push('- 代码与测试经 MR + CI 门禁（`lint` / `trace --junit <JUnit XML>` / `exec preflight`）全绿后由人工评审合入，不走 `approve`。');
    L.push('- `DELIVERY`（无 `code`/`status`/`version`）随代码同 MR 提交，靠上方 `lint --path` + MR 评审闭环；禁调 `review-pack`/`review-submit`/`approve`（工具拒绝）。');
  } else {
    L.push('', '交付边界：', '');
    L.push(`- 本技能交付辅助成果，移交对应规格技能或项目负责人；不得自行签发任何正式文档为已生效（签发一律由 ${ownersRel} 登记真人在独立评审通过后执行 \`approve\`）。`);
  }
  return L.join('\n').replace(/\r?\n/g, '\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}
