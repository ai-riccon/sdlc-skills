// Contract-driven generator for the 16 v4.0 SKILL.md files (4 minimal sections, < 6KB UTF-8).
// Focused on result correctness and the automatic independent Critic loop only.

const SKILLS = {
  'sdlc-triage': {
    standards: ["document-knowledge-management","requirements-design","testing"],
    title: '问题研判、流程路由与调度（sdlc-triage）',
    description: '在用户不知道该用哪个 sdlc-* 技能或流程、或反馈性质不明时，先只读核实事实并判定类型（BUG/需求/变更/UIUX 优化/运维等），必要时用 sdlc-grilling 澄清；经用户确认后转为调度者创建独立新会话派发、监控、验收并交付。已明确目标技能或任务类型时不触发。',
    triggers: ['不知道应执行哪个 sdlc-* 技能或流程', '反馈性质不明，需先判定是 BUG、新需求、需求变更、UIUX 优化、发布运维、治理或安装问题', '需要按研判结论派发独立会话、监控完成、验收并向用户交付'],
    notTriggers: ['用户已明确指定某个 sdlc-* 技能或任务类型（直接使用该技能）', '未核实事实就凭用户措辞直接登记 BUG/CR 或直接改代码/文档', '要求跳过门禁、独立 Critic、TDD 或用户必须决策的检查点'],
    inputs: '用户原始反馈或诉求、项目仓库（`docs/` 受管文档、门禁与测试证据、Git 状态）、已有 BUG/CR/TR/TASK 与 `.sdlc/grilling/` 记录；澄清答复与用户对确认包的确认。',
    outputs: '非受管研判与调度记录（`.sdlc/triage/<id>.json` 与报告）、确认包；用户确认后创建/续派独立子会话、监控验收并向用户交付汇总；不直接产出受管文档。',
    owned: [],
    rules: [
      '先按项目事实核实：只读核对 `docs/` 受管文档（需求/设计/任务/测试/CR/发布）、Git 状态与只读门禁（`version`、`stage-check`、`lint`、`docpack verify`、`report --json`、已有 CR 的 `change impact`），记录命令/退出码/证据；不得仅凭措辞定性或编造；核实阶段不得向 `docs/` 或 `.sdlc/` 写临时文件。',
      '事实不清或属业务口径时调用 skill 工具加载并执行 `sdlc-grilling`，向用户提问并落盘 `.sdlc/grilling/`；只问分类必需口径，区分已核实事实与用户决定；不代替下游必做的 grilling。',
      '分类与路由：实现背离现有规格→BUG（小修复快车道：`sdlc-test-execution`→`sdlc-change-request`→`sdlc-to-tasks`→`sdlc-implement`→回归）；规格缺口/变更→`sdlc-change-request` 并按需加载 `sdlc-to-requirements`/`sdlc-to-tech-design`/`sdlc-to-api`/`sdlc-to-database`/`sdlc-to-uiux`；新能力→`sdlc-to-requirements`；UI/UX 优化在规格内按 BUG，规格变更走 CR + `sdlc-to-uiux`；发布/故障→`sdlc-to-operations`（必要时 `sdlc-to-release`）；追溯/一致性→`sdlc-governance`；安装→`sdlc-install`；无法判定继续澄清。凡 CR/需求/API/UIUX 变更涉及 AC 或测试口径，链路须含 `sdlc-to-testing`；`sdlc-test-execution` 只按 TC 执行并回填结果/TR/BUG，不新增或修改 TC 设计。',
      '先输出确认包：事实与证据、分类、每步主技能/依赖/目录、预期交付、验收命令与标准、须由用户决策的检查点与 CR/替代版本/重开 G6/G7；未获用户明确确认前禁止创建任何子会话或派发任务，路线或范围变化须重新确认；不代替下游 grilling 答复或 TASK 计划确认。',
      '确认后本会话转为调度者，状态记入 `.sdlc/triage/<id>.json`；只创建/续派独立会话、转发与监控、只读验收与汇报，不直接改代码或受管文档，不写 `.sdlc/reviews`/`.sdlc/evidence`，不绕过 guard、门禁或 Critic。',
      '派发契约：每个子会话只执行一个主技能，prompt 写明技能名、目标、输入、硬约束、预期交付与固定回报（status=done|needs_user|blocked|failed、交付物、命令/退出码/证据、Critic 记录、待用户问题、遗留项）；实现类子会话须加载 `sdlc-test-driven-development`；默认串行单工作区，仅 task-order 允许时并行并使用独立 git worktree/会话与独立计划/JUnit，禁止同工作区并发写共享 task-list；CR 首次落盘只登记影响，替代版本落盘后须更新该 CR 处置并过 CR-IMPACT-SYNC，CR 闭环前不得单独提交基线。',
      '监控与用户检查点：等待宿主完成通知而非空转轮询；子会话返回 needs_user 时把问题原样转交用户、等待答复后续派同一会话或新会话并带入已有产物与答复，不代答；grilling、TASK 计划确认、发布/运维事实等必须由用户决策；失败、上游缺口或需新增 CR 时暂停并请用户确认路线，不擅自扩范围。',
      '验收与重派：每步完成后独立只读验收——核对门禁真实退出码、交付物/JUnit/DELIVERY/Critic 记录与当前版本一致、Git diff/写域合法且未改受保护路径或生成区、满足确认包标准与用户答复；未验证写 notChecked，不得写成通过；每步最多 1 次纠正性重派（新会话携失败清单），仍失败则 blocked 上报；禁止无限循环或借重派绕过 Critic 预算。',
      '宿主能力与降级：自动派发依赖宿主创建独立会话、完成通知与结果/续派能力；宿主不具备时降级手动模式，输出可复制 Prompt 并说明，不得假装已派发、已监控或已验收。',
      '最终交付：全部步骤验收通过后向用户汇总改动、真实命令与退出码、证据路径、Critic 结果、未验证项、遗留风险与下一步；报告写 `.sdlc/triage/<id>-report.md`（非受管）。',
    ],
    gapGuard: '发现上游矛盾/缺口或涉及定稿基线变更时，先记录事实并纳入确认包，由对应阶段主技能按 sdlc-change-request 处理；本 skill 不代写上游或受管文档，不反向改写上游。',
    rulesTitle: '研判与调度硬约束',
    commands: [
      '{gate} version --json',
      '{gate} lint --path <相关文档路径>',
      '{gate} stage-check --phase <G0..G8>',
      '{gate} report --repo-root . --json',
    ],
    gateNote: '只做只读研判与调度；子会话各自按对应技能执行门禁、独立 Critic 与证据留证。',
    upstream: '用户原始诉求、项目仓库事实与现有受管文档/证据',
    precondition: 'none',
    unlock: '确认包获用户确认后进入调度者派发、监控与验收；交付后解锁对应受影响阶段的后续技能',
  },

  'sdlc-grilling': {
    standards: ["requirements-design"],
    title: '对抗式需求访谈（Grilling）',
    description: '对用户高压追问澄清需求与设计口径，逼出可验证结论；也是需求/设计类技能强制加载的澄清前置。当需求模糊、口径不一、边界或异常不清或用户要求 grilling 时触发；不直接起草正式规格文档。',
    triggers: ['需求/设计口径含糊，边界、异常、并发、权限或失败分支不清', '被 sdlc-to-requirements/tech-design/api/database/uiux 强制加载作澄清前置', '用户明确要求 grilling / 对抗式追问 / 挑战假设'],
    notTriggers: ['直接编写正式 PRD/MOD/FEAT 或设计文档（澄清后交 sdlc-to-* 落盘）', '编写代码或执行测试（用 sdlc-implement / sdlc-test-driven-development）'],
    inputs: '用户原始诉求、草稿或上游文档；上游开放问题表与 `.sdlc/grilling/` 已有记录；待澄清的边界、异常、并发与验收口径。',
    outputs: '访谈结论、用户答复记录与可验证口径（可落盘 `.sdlc/grilling/<date>-*.md|json`）；回填开放问题结论/状态；不直接产出受管业务文档。',
    owned: [],
    rules: [
      '被需求/设计类技能强制加载的澄清器：直接向用户提问，一次聚焦阻塞问题并给推荐答案；记录用户答复并回填开放问题结论/状态（已关闭/已解决/已确认/不适用）；不直接写业务受管文档（澄清记录可落盘）。',
      '按 frontier 分轮提问：每轮只问前置已定且当前可答的问题，编号列出并给推荐答案；回答后再推下一轮，依赖未决项留到后续轮。',
      '访谈顺序：目标与成功指标 → 范围与非目标 → 业务规则与状态分支 → 并发/重复提交/失败补偿 → 留痕与安全 → 验收口径。',
      '可查事实先自行从文件、环境或工具核对，不向用户索要；商业或业务决策由用户确认；答不上来的记未决项，不编造阈值或结论。',
    ],
    rulesTitle: '访谈约束',
    commands: [],
    gateNote: '访谈本身不走文档门禁；本技能无受管交付物时不执行 review，结论写入受管文档后由对应技能执行 lint 与 review pack/submit 留证。',
    upstream: '用户原始诉求/草稿/上游文档与待澄清事项（无需上游 stage-check）',
    precondition: 'none',
    unlock: '澄清结论落盘 `.sdlc/grilling/` 后解锁 sdlc-to-requirements 与设计类技能（sdlc-to-tech-design/api/database/uiux）；未决项继续澄清',
  },

  'sdlc-test-driven-development': {
    standards: ["testing","java-backend-coding","frontend-coding","secure-development"],
    title: '测试驱动开发（TDD）',
    description: '可被 sdlc-implement 默认加载执行的编码铁律：先写失败测试(红)→最小实现(绿)→重构，用例绑定 AC 并产出真实 JUnit XML 证据。写代码、修 BUG、按任务包实现或 TDD 时触发；不写需求/设计文档。',
    triggers: ['已有就绪 TASK 任务包，需要实现代码', '修复 BUG 前先写复现失败测试', 'sdlc-implement 编码前强制加载执行或用户要求 TDD'],
    notTriggers: ['编写需求或设计文档（用 sdlc-to-requirements 等）', '拆解任务包（用 sdlc-to-tasks）'],
    inputs: '通过 docpack verify 的 TASK 任务包（§3 compact 任务上下文与 §2 引用）、现有测试框架/构建命令与绑定 AC 的验收口径。',
    outputs: '生产代码、自动化测试、红/绿执行证据与真实 JUnit XML 证据（不直接产出受管文档）。',
    owned: [],
    rules: [
      '可被 sdlc-implement 默认加载执行；开始编码前必须调用 skill 工具加载本技能并真实按本规则执行，不得只在文字中声明 TDD。',
      '铁律：无失败测试不写生产代码。先写最小失败测试并实跑确认因缺功能失败（红）→ 最小实现至全绿（绿）→ 重构保持全绿；保留红/绿执行证据与 JUnit XML。',
      '测试名或注解绑定 AC（如 `@Tag("AC-AUTH-01-01")`）；断言真实验证行为而非只测 mock；不得删除失败测试或改期望迎合实现。',
      '只在任务 write_scope 允许路径内改动；超范围先更新任务包或提交变更申请；不得改门禁脚本或模板。',
      '测试断言禁止模糊词（{fuzzy}），预期写具体状态值、结果码或字段变化；仅以真实执行结果与 JUnit XML 作为证据。',
      '证据文件：运行 JUnit 前确保 `.sdlc/evidence` 目录存在；每个 TASK 使用独立文件 `.sdlc/evidence/<TASK>-junit.xml` 并写入计划 `verification[].evidence`（G5 只绑定计划声明 XML，防多任务失效）；优先在计划/写域内测试配置产出独立报告，构建配置属他 TASK 写域时不得越界修改，可基于真实执行产生的 Surefire/JUnit 报告聚合为任务独立 XML，不得虚构用例/结果，未执行不得写通过。',
    ],
    rulesTitle: 'TDD 约束',
    commands: [
      '{gate} docpack verify --task <TASK编号>',
      '{gate} trace --junit .sdlc/evidence/<TASK>-junit.xml',
    ],
    gateNote: '本技能不直接产出受管文档；代码与测试证据随 sdlc-implement 的 DELIVERY 走 lint 与 review pack/submit 留证。',
    upstream: '通过 `docpack verify` 的就绪 TASK、上游切片与现有测试/构建命令（G3/G4 已通过）',
    precondition: 'clarify',
    unlock: '红/绿证据与 JUnit 归档后解锁 sdlc-implement 完成 DELIVERY（G5）与 sdlc-test-execution 的 TR（G6）',
  },

  'sdlc-install': {
    standards: ["document-knowledge-management"],
    title: 'SDLC 套件安装与项目初始化（sdlc-install）',
    description: '负责 sdlc-skills 安装、升级检查与项目 kit 初始化、受控升级、备份和自定义扩展预留。当用户要求安装/升级技能包、初始化项目模板与门禁或检查 kit 一致性时触发；不写业务文档。',
    triggers: ['初始化项目 kit（init）', '升级技能包或 kit、核对版本一致性', '检查 kit 漂移与冲突备份处理'],
    notTriggers: ['起草 PRD/API 等业务规格（用 sdlc-to-*）', '手改门禁脚本或生成模板绕过检查'],
    inputs: 'sdlc-skills 技能包目录、目标项目根目录与项目既有 kit 配置。',
    outputs: '安装/升级后的 kit（模板、规范、契约副本、门禁脚本）、项目基础配置（如 .sdlc/constitution.yaml）与版本/校验结果。',
    owned: [],
    rules: [
      '本 skill 直接使用 node / pwsh 执行安装与升级脚本，不要求用户手动复制文件或逐步执行中间命令。',
      '技能安装：`pwsh ./install.ps1 -Target <技能目录> [-Check]`；省略 `-Check` 才写入，覆盖前由脚本按策略备份。',
      'kit 初始化/升级：`pwsh <技能目录>/sdlc-install/scripts/install-kit.ps1 -Action init|upgrade|check -ProjectRoot <项目根>`；升级保留项目活文档与自定义区，冲突按脚本备份策略处理。',
      '版本事实源：`contracts/meta.json`、`manifest.yaml`、`sdlc-install/assets/kit-policy.json` 与 kit 契约副本保持一致（pack/kit 版本与模板版本以 `contracts/meta.json` 为准）；init/升级后运行版本、kit 一致性与 G0 阶段门禁校验。',
      '初始化后尚无受管文档时 `lint --repo-root .` 返回 exit 2 `GATE-ENV-NO-DOCS` 属预期，待首个受管文档后生效。',
      'init/升级完成后的必做门禁：`stage-check --phase G0` 必须真实执行并交付退出码与证据（G0 退出技能为本 skill）；升级后还须运行受影响文档的 lint 校验。',
    ],
    rulesTitle: '安装与升级约束',
    commands: [
      'pwsh ./install.ps1 -Target <目标技能目录> -Check',
      'pwsh <技能目录>/sdlc-install/scripts/install-kit.ps1 -Action check -ProjectRoot <项目根>',
      '{gate} version',
      '{gate} lint --repo-root <项目根>',
      '{gate} stage-check --phase G0',
    ],
    gateNote: '本技能不直接产出受管文档；无受管交付物时 review 命令不适用。',
    upstream: 'sdlc-skills 技能包与目标项目根（G0 初始化前无上游交付物，需准备 constitution 配置）',
    precondition: 'none',
    unlock: 'init/升级且 `stage-check --phase G0` 通过后解锁 G1：sdlc-grilling 与 sdlc-to-requirements',
  },

  'sdlc-governance': {
    standards: ["document-knowledge-management","requirements-design","technical-design","testing","release-management","version-control"],
    title: 'SDLC 治理与结果审计（sdlc-governance）',
    description: '维护需求追溯矩阵与跨文档一致性，执行结果正确性审计并复核独立 Critic 发现（不代写业务规格内容）。当用户要求检查追溯矩阵、排查孤立或错误引用、核对文档与交付结果一致性时触发。',
    triggers: ['全库追溯矩阵与双向检查、孤立或幽灵编号排查', '跨文档一致性核对与交付证据审计', '整理独立审查发现与复检结论（REVIEW）'],
    notTriggers: ['代写某份 PRD/API/DB 正文（交对应领域技能）', '修代码或执行测试（交实现/测试技能）'],
    inputs: '全库受管文档、追溯矩阵 `docs/00-governance/traceability-matrix.md`、任务清单 task-list.md（与任务包同目录；多任务目录为根总览+各目录明细分片）、门禁与测试证据。',
    outputs: '追溯矩阵更新与一致性/结果审计报告（含任务清单一致性核对）；独立审查报告（REVIEW 模板）如实记录发现与复检结果。',
    owned: ['REVIEW'],
    rules: [
      '追溯只认 frontmatter 与受管表格中的编号/字段关系，正文备注提及编号不算追溯证据。',
      '追溯矩阵固定 {matrixCols} 列（末列「证据」）、锚点 `{matrixAnchor}`，{matrixChecks} 项双向检查结论只能填「{matrixVerdicts}」并写明核验依据。',
      '一致性核对：编号、章节、接口项、测试用例、测试报告、发布计划与缺陷相互引用有效，无孤立或幽灵编号；规范与契约值一致。',
      '结果审计：lint / docpack / trace / stage-check 证据必须来自真实执行与当前版本，未执行不得视为通过；发现阻断问题须修复并复检。',
      '审计并维护任务清单 task-list.md（与任务包同目录；多任务目录为根总览+各目录明细分片）：第 2 节 task-order 执行顺序/并行调度（同号可并行、依赖与 TASK blocked_by 一致、可并行任务与调度说明人类可读）、有效 AC/状态与 DELIVERY/TC/TR 证据一致、自下而上索引一致；总览索引计数与分片一致；追溯矩阵按根 17 项检查+根分片索引+各分片主表核查 FEAT 恰好一次覆盖；审计 CR-IMPACT-SYNC（可用 change impact --file <CR>）与 TRACE-DIRECTION；TASKLIST-CONSISTENCY、LINEAGE-ARCHIVE-TRACE、CR-IMPACT-SYNC、BASELINE-IMMUTABLE、TRACE-DIRECTION 清零。',
      '结果观测：可运行 `node docs/00-governance/scripts/sdlc-gate.cjs report [--json]` 只读查看审查通过率/轮次、finding 分布、TASK 体积与证据覆盖；观测不新增门禁、不写文件。',
    ],
    gapGuard: '审计发现上游矛盾/缺口只记录问题并提请 sdlc-change-request 由对应领域 skill 修订，不直接改业务规格文档。',
    rulesTitle: '治理约束',
    commands: [
      '{gate} lint --repo-root .',
      '{gate} trace --repo-root .',
      '{gate} stage-check --phase G8',
      '{gate} report [--json]',
    ],
    upstream: '受审阶段受管文档、`traceability-matrix.md`、真实门禁与 JUnit 证据（G1–G7 产物；G8 需 TR/RELEASE）',
    unlock: '矩阵与审计/REVIEW 通过后解锁 G8 复盘收尾、发布前核对与下一迭代 CR 变更',
  },

  'sdlc-to-requirements': {
    standards: ["requirements-design","document-knowledge-management"],
    title: '需求三件套编写（PRD / MOD / FEAT）',
    description: '按契约编写/修订 PRD、MOD、FEAT，不越技术层、FR/AC 可测可追溯；写需求、拆模块或验收标准时触发，不写接口与表结构。',
    triggers: ['新建/修订 PRD/MOD/FEAT', '补 GBR/BR/FR/AC/权限', '落盘 grilling 结论'],
    notTriggers: ['接口（sdlc-to-api）', '表结构（sdlc-to-database）', '拆任务（sdlc-to-tasks）'],
    inputs: '业务诉求、澄清结论与上游需求；意向输入可参考 `docs/00-governance/seed/intent-template.md`（非受管文档）。',
    outputs: 'PRD/MOD/FEAT。',
    owned: ['PRD', 'MOD', 'FEAT'],
    grilling: true,
    rules: [
      '编号/文件名/目录符合 id-patterns 与 docs/README.md 子文件夹策略（域/模块分组，小型可平铺；归档镜像），域一致（prd-100-auth.md↔PRD-100）。',
      'AC 可测：前提/操作/预期可观测，禁模糊词（types.json fuzzyWords）；`对应 FR` 引用已定义 FR，每条 FR≥1 条 AC。',
      '模板一致；禁占位符/假行/指引句；开放问题经 grilling 回填，未关闭不交付。',
      '需求层禁技术细节（SQL/接口/字段等，见 req-layering.json）；术语/权限一致。',
      'PRD/MOD/FEAT 定稿不得原地改写：无冲突新增只建新文档/新编号（旧 PRD/MOD 清单为基线快照无需回写；新文档写 `变更来源: CR-...` 经 CR/矩阵/task-list 纳入追溯，新 FEAT 声明 所属模块/所属总纲，新 MOD 声明 所属总纲）；冲突走 `sdlc-change-request` 出替代版本（新文件名保留编号段；原文档用 `archive` 命令原样归档 docs/.archive/YYYYMMDD/原相对路径；change-map 变更标注表），同等适用，`LINEAGE-ARCHIVE-TRACE` 清零。',
      '拆分：PRD 按业务域/产品线拆多个（不按技术层/微服务拆），各含范围/模块清单/全局规则；MOD 按限界上下文拆且只归一个 PRD（所属总纲）；微服务为部署单元，由 TD/ADR 映射 1..N 个 MOD，不按 Controller/Service/DAO 拆；FEAT 只属一个 MOD、可独立验收（约 ≤15–20 条 AC，不跨端/服务）；规则只写一次，依赖写表；编号唯一由矩阵/task-list 覆盖。',
    ],
    gapGuard: '既有需求基线矛盾/缺口须改已定稿 PRD/MOD/FEAT 时：先按 sdlc-change-request 发起 CR，再新建替代/新增文档并过门禁与独立 Critic；不得原地改写。',
    rulesTitle: '需求约束',
    commands: [
      '{gate} lint --path <需求路径>',
      '{gate} trace --repo-root .',
      '{gate} stage-check --phase G1',
      '{gate} archive --file <原文档路径> --date YYYYMMDD',
    ],
    upstream: 'G0 stage-check 通过、grilling 记录与需求编号',
    unlock: 'G1 完成且 G1 stage-check 通过，解锁 G2/G3',
  },

  'sdlc-to-tech-design': {
    standards: ["technical-design","api-design","mysql-database-design","secure-development","operations-observability","release-management","java-backend-coding","frontend-coding"],
    title: '技术方案与 ADR 编写（TD / ADR）',
    description: '把需求转成技术方案（TD：边界、领域/数据模型、接口项登记、非功能与安全）及 ADR。写技术方案、系统设计或架构决策时触发。',
    triggers: ['编写或修订 TD 技术方案', '重大选型编写 ADR', '为 API/DB/UIUX/TASK 提供上游设计'],
    notTriggers: ['写 OpenAPI YAML 细节（用 sdlc-to-api）', '写完整建表设计（用 sdlc-to-database）', '拆任务（用 sdlc-to-tasks）'],
    inputs: 'PRD/MOD/FEAT 与相关约束；`对应需求` 指向真实需求编号。',
    outputs: 'TD 技术方案与 ADR。',
    owned: ['TD', 'ADR'],
    grilling: true,
    rules: [
      '接口清单 `if-registry`：TD §7 登记 `IF-` 接口项；下游 API 的 `关联接口项` 只能引用已登记项。',
      '需求追溯 `trace-map`：每条业务规则可定位到需求编号与关键验收标准，不引用不存在的编号。',
      '开放问题须经 sdlc-grilling 回填结论/状态（已关闭/已解决/已确认/不适用）；未决项不得写成既定事实；安全、资金、数据与凭据红线不得静默降级。',
      'ADR 记录背景、可选方案、选定方案、被否决原因、影响约束与后续动作；决策理由与替代方案可核对。',
      'TD/ADR 定稿提交后不得原地改写：无冲突新增只建新文档；冲突或已实现变更走 `sdlc-change-request` 产出替代版本（新文件名；原文档用 `archive` 命令原样归档 docs/.archive/YYYYMMDD/原相对路径；change-map 变更标注表），`LINEAGE-ARCHIVE-TRACE` 清零。',
      '中大型/微服务须在 TD/ADR 说明服务边界/部署单元、模块（限界上下文）到服务映射、每服务数据主权（不共享）、交互与一致性取舍；可独立部署服务各自 TD/API/DB/ADR（域/服务编号），不混放多服务；拆分/通信/事务取舍记 ADR；目录按 docs/README.md 子文件夹策略落位 docs/design/<domain>/[<service>/]，归档镜像。',
    ],
    gapGuard: 'PRD/MOD/FEAT 矛盾或缺口须先按 sdlc-change-request 发起 CR 并加载对应上游 skill（sdlc-to-requirements）修订、过 G1 门禁与独立 Critic 后再同步 TD/ADR；不得直接改需求文档。',
    rulesTitle: '设计硬约束',
    commands: [
      '{gate} lint --path <TD/ADR 路径>',
      '{gate} trace --repo-root .',
      '{gate} stage-check --phase G2',
      '{gate} archive --file <原文档路径> --date YYYYMMDD',
    ],
    upstream: 'G1 PRD/MOD/FEAT 齐备且 `stage-check --phase G1` 通过、开放问题关闭、sdlc-grilling 澄清完成',
    unlock: 'G2 TD/ADR 完成并 `stage-check --phase G2` 通过，解锁 sdlc-to-api、sdlc-to-database、sdlc-to-uiux 与 G3 sdlc-to-testing/tasks',
  },

  'sdlc-to-api': {
    standards: ["api-design","technical-design","secure-development"],
    title: '接口契约编写（API 与 OpenAPI）',
    description: '编写统一信封/幂等/六位错误码的 API 文档与 OpenAPI 3.1：Markdown 与 YAML 一致、camelCase、接口项在 TD 登记。写接口时触发；不写需求与表结构。',
    triggers: ['新建或修订 API 文档与 `.openapi.yaml`', '定义请求/响应、错误码、分页与幂等语义', '把 TD 接口项落成 OpenAPI 契约'],
    notTriggers: ['写业务需求或 AC（用 sdlc-to-requirements）', '写建表 DDL（用 sdlc-to-database）'],
    inputs: 'FEAT/TD（`关联接口项` 必须来自 if-registry）与安全约束。',
    outputs: 'API 文档（api-doc-template.md）与同目录 OpenAPI 3.1 契约文件。',
    owned: ['API'],
    grilling: true,
    rules: [
      '外层信封：{envelope}；成功 `code=0`，业务错误码符合 `{errPat}`，`data` 可为 null；禁用别名 {aliases}。',
      '路径符合 `{pathPat}`，字段命名 `{naming}`；禁止 `/api/v1` 双前缀与 snake_case 字段；分页用 `{pageParam}`/`{sizeParam}`。',
      '幂等：{methods} 非豁免路径在 OpenAPI 声明 `{idemHeader}`（header，required: true）与 2xx `{replayHeader}`；同键同参返回首次状态码与响应体并带 `{replayHeader}: {replayValue}`；HTTP 409 仅表示冲突，不表示幂等重放成功；豁免关键字：{exempt}。',
      '文档与 `.openapi.yaml` 的方法/路径/operationId/错误码一致；金额以最小货币单位整数传递。',
      '已定稿并提交的 API 文档不得原地改写：无冲突新增只建新文档/新编号且原文档不变；冲突或已实现变更走 `sdlc-change-request` 产出替代版本（新文件名；原文档与 OpenAPI 用 `archive` 命令原样归档 docs/.archive/YYYYMMDD/原相对路径；change-map 变更标注表），`LINEAGE-ARCHIVE-TRACE` 清零。',
      '目录按 docs/README.md 子文件夹策略落位 docs/design/<domain>/[<service>/] 与 TD 同目录，`.openapi.yaml` 同目录；归档镜像原路径。',
    ],
    gapGuard: 'FEAT/TD/DB 契约缺口须先按 sdlc-change-request 发起 CR 并加载对应上游 skill（sdlc-to-requirements/sdlc-to-tech-design/sdlc-to-database）修订、过上游门禁与独立 Critic 后再写 API；不得直接改上游或只在本层补造契约。',
    rulesTitle: '接口硬约束',
    commands: [
      '{gate} lint --path <API 文档路径> --openapi <对应 .openapi.yaml>',
      '{gate} trace --repo-root .',
      '{gate} stage-check --phase G2',
      '{gate} archive --file <原文档或 OpenAPI 路径> --date YYYYMMDD',
    ],
    upstream: 'G1 FEAT 与 G2 TD/ADR（`stage-check --phase G2` 前置通过、接口项已登记）、开放问题关闭、sdlc-grilling 澄清完成',
    unlock: 'API 完成且 `stage-check --phase G2` 通过，解锁 sdlc-to-uiux（字段/错误码）、sdlc-to-testing 与 sdlc-to-tasks',
  },

  'sdlc-to-database': {
    standards: ["mysql-database-design","technical-design","secure-development"],
    title: '数据库设计编写（DB）',
    description: '按 MySQL 契约编写数据库设计（表名、字段精度、索引、逻辑删除 delete_token 方案与回滚）。当用户要求设计表结构、数据字典、DDL 或索引时触发。',
    triggers: ['新建或修订 DB 数据库设计文档', '设计表、字段类型精度、索引与唯一约束', '给出迁移回滚与保留策略'],
    notTriggers: ['写 HTTP 接口契约（用 sdlc-to-api）', '写业务 AC（用 sdlc-to-requirements）'],
    inputs: 'TD 数据模型与 FEAT 数据需求；`所属技术方案` 指向真实 TD。',
    outputs: 'DB 数据库设计文档（含表结构、字段、索引、回滚与保留策略）。',
    owned: ['DB'],
    grilling: true,
    rules: [
      '表名匹配 `{tablePat}`，禁止前缀 {forbiddenPrefix}；字段命名 snake_case。',
      '逻辑删除：`is_deleted TINYINT UNSIGNED NOT NULL DEFAULT 0` + `delete_token BIGINT UNSIGNED NOT NULL DEFAULT 0`（未删除恒 0，删除写入主键或全局唯一值）；业务唯一索引包含 `delete_token`。',
      '金额默认 `BIGINT` 存最小货币单位整数并配三位大写币种字段，禁止 FLOAT/DOUBLE；确需 DECIMAL 须在 ADR 记录精度与舍入依据。',
      '时间字段注明时区；字段类型/索引/保留期限/回滚步骤一致；不得写入真实凭据或个人敏感数据。',
      '已定稿并提交的 DB 文档不得原地改写：无冲突新增只建新文档/新编号且原文档不变；冲突或已实现变更走 `sdlc-change-request` 产出替代版本（新文件名；原文档用 `archive` 命令原样归档 docs/.archive/YYYYMMDD/原相对路径；change-map 变更标注表），`LINEAGE-ARCHIVE-TRACE` 清零。',
      '目录按 docs/README.md 子文件夹策略落位 docs/design/<domain>/[<service>/]（每服务独立 DB 不混放），归档镜像原路径。',
    ],
    gapGuard: 'TD 数据模型/FEAT 数据需求缺口须先按 sdlc-change-request 发起 CR 并加载对应上游 skill（sdlc-to-requirements/sdlc-to-tech-design）修订、过上游门禁与独立 Critic 后再写 DB；不得直接改上游文档。',
    rulesTitle: '数据库硬约束',
    commands: [
      '{gate} lint --path <DB 文档路径>',
      '{gate} trace --repo-root .',
      '{gate} stage-check --phase G2',
      '{gate} archive --file <原文档路径> --date YYYYMMDD',
    ],
    upstream: 'G1 需求与 G2 TD 数据模型（`stage-check --phase G2` 前置通过）、开放问题关闭、sdlc-grilling 澄清完成',
    unlock: 'DB 设计完成并 `stage-check --phase G2` 通过，解锁 sdlc-to-tasks（数据任务）、sdlc-to-testing 与 sdlc-implement（切片）',
  },

  'sdlc-to-uiux': {
    standards: ["ui-ux-design","frontend-coding","api-design"],
    title: 'UI/UX 设计规格编写（UIUX）',
    description: '编写界面信息架构、交互/视觉标注、文案清单与 10 种界面状态规格。写 UI 规格、交互说明或状态稿清单时触发；不生成海报图片。',
    triggers: ['编写 UIUX 设计规格', '补齐加载/空态/异常/无权限/长文本等 10 种状态', '定义界面文案与字段展示映射'],
    notTriggers: ['生成海报或插画（用图像生成工具）', '写接口路径或表结构（用 sdlc-to-api / sdlc-to-database）'],
    inputs: 'FEAT（`对应需求`、`对应特性`）与 API 字段/错误码契约。',
    outputs: 'UIUX 界面交互规范（含结构、标注、文案与状态表）。',
    owned: ['UIUX'],
    grilling: true,
    rules: [
      '强制 10 状态列：{uiuxStates}；不适用时写明具体原因，不得删列或改列名。',
      '交互、文案与上游 FEAT、API 字段及错误码语义一致；显示字段与 camelCase 契约有明确映射。',
      '异常文案不暴露堆栈或 SQL；卡号、手机号等敏感展示写明掩码规则。',
      '可访问性标注、设计令牌变更与切图资源可核对。',
      '已定稿并提交的 UIUX 文档不得原地改写：无冲突新增只建新文档/新编号且原文档不变；冲突或已实现变更走 `sdlc-change-request` 产出替代版本（新文件名；原文档用 `archive` 命令原样归档 docs/.archive/YYYYMMDD/原相对路径；change-map 变更标注表），`LINEAGE-ARCHIVE-TRACE` 清零。',
      '目录按 docs/README.md 子文件夹策略落位 docs/design/<domain>/[<service>/]，归档镜像原路径。',
    ],
    gapGuard: 'FEAT/API 字段或错误码缺口须停止本层定稿，先按 sdlc-change-request 发起 CR 并加载对应上游 skill（sdlc-to-requirements/sdlc-to-api/sdlc-to-tech-design）修订、过上游门禁与独立 Critic 后再同步 UIUX；不得在本 skill 内直接改 API/需求/技术方案。',
    rulesTitle: 'UI/UX 硬约束',
    commands: [
      '{gate} lint --path <UIUX 文档路径>',
      '{gate} trace --repo-root .',
      '{gate} stage-check --phase G2',
      '{gate} archive --file <原文档路径> --date YYYYMMDD',
    ],
    upstream: 'G1 FEAT 与 G2 TD/API 字段及错误码（G2 前置 `stage-check` 通过）、开放问题关闭、sdlc-grilling 澄清完成',
    unlock: 'UIUX 完成并 `stage-check --phase G2` 通过，解锁 sdlc-to-testing（界面用例）与 sdlc-to-tasks',
  },

  'sdlc-to-tasks': {
    standards: ["requirements-design","technical-design","testing","document-knowledge-management"],
    title: '任务包拆解与生成区构建（TASK）',
    description: '把需求/设计拆成原子 TASK：定义 write_scope、§2 需读章节并用 docpack 生成上游切片生成区。拆任务、构建或刷新任务包时触发；不编码。',
    triggers: ['从 FEAT/TD/API/DB 拆解 TASK', '运行 docpack build/refresh/verify', '维护与任务包同目录的 task-list.md'],
    notTriggers: ['直接写代码（用 sdlc-implement / sdlc-test-driven-development）', '手改生成区或改上游验收标准', '编写 TP/TC（用 sdlc-to-testing）'],
    inputs: 'FEAT/MOD/PRD 与必要的 TD/API/DB/UIUX 文档（含 FEAT AC 范围）。',
    outputs: 'TASK 任务包与同目录 TASKLIST 活清单 task-list.md（含执行顺序与并行调度）。',
    owned: ['TASK', 'TASKLIST'],
    rules: [
      'H2 与模板一致；禁手改 `SDLC:GENERATED`；`write_scope` 双声明一致非空；旧 TASK 不改写。',
      '§2 仅允许 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX 上游（禁止引用 TC/TP/TR/BUG/DELIVERY/RELEASE/ITER；测试口径取自 FEAT 的 FR/AC，不嵌入测试结果；TRACE-DIRECTION 清零）；声明版本/需读章节/校验值，章节填具体号/最小范围（支持 §N.M），禁全文。',
      '新 TASK 的 covers_ac 为 FEAT AC 数组并与 task-list 一致；focused 时 docpack build/refresh 生成 §3 compact 投影（按需投影去噪，头部清单与 generatedBytes/contextCoverage/contextBytesBySource），软预算 64KB，超限收窄或拆分；verify 后 TASK-CONTEXT-INCOMPLETE 与 TASK-SLICE-SET-MATCH 清零，不伪造校验值；无 slice_focus 存量兼容全量。',
      '写域自洽：write_scope 须与 §4 步骤/验收自洽，覆盖全部文件及共享集成点（路由、布局、导航、状态/请求模块、构建与证据输出配置）；确需他 TASK 承接时当前 TASK 引用承接 TASK 编号/衔接点，承接 TASK §4 步骤/§7 风险落项，禁口头遗留或仅 DELIVERY 登记；JUnit/证据路径须与构建配置一致并写明产出/聚合口径。',
      'TASK 拆分粒度：按可独立交付/端到端验证的垂直切片拆分；同一功能/同一 FEAT 的前端、后端、数据库迁移与测试必须在同一 TASK（同一服务/部署单元 write_scope 同含前后端），禁止按技术层或前端/后端拆 TASK；仅跨独立部署单元/微服务按服务拆并用 blocked_by/集成验证衔接；超 64KB/过大先收窄需读章节，仍超限按同 FEAT 内聚 AC 子集拆且每片端到端、AC 不重叠；平台基座可前置；allowed_commands/write_scope 匹配技术栈，禁照搬他端命令。',
      '目录按 docs/README.md 子文件夹策略：TASK/DELIVERY 放 tasks/域[服务]；任务清单与任务包同目录（平铺根 docs/tasks/task-list.md；多任务根总览+各目录明细分片）；归档原路径。',
      '维护同目录 task-list.md（TASKLIST）：§2 task-order（同序可并行、依赖取 blocked_by、可并行列同号、调度说明、相对链接）、§3 进度、§4 有效 AC 行（共享 AC 列全部 TASK）、§5 任务索引 TASK→AC→FR→FEAT→MOD；无遗漏/幽灵，TASKLIST-CONSISTENCY 清零；总览根四表空并用 task-list-index 分片。',
      '先核对上游开放问题全部关闭；未决停下直接向用户提问澄清并回填结论/状态，不得带未关闭开放问题继续。',
      '任务计划与并行：TASK §4 写明编码前创建 `.sdlc/plans/<TASK编号>.json`（模板 `docs/00-governance/plans/task-plan-template.json`）并写 `.sdlc/active-task.json`、计划经人类确认；同序并行任务 write_scope/doc_scope 互不重叠；`.sdlc/active-task.json` 与 G5 diff 证据为单工作区单例：同工作区并行 TASK 须串行或各用独立 git worktree/会话与独立 active-task/plan/JUnit，禁止同工作区并发修改共享 task-list；task-order 可并行仅指依赖/写域允许，不要求同目录并发。',
      'G3 双技能边界：仅产出 TASK/TASKLIST，禁止加载 sdlc-to-testing 或代写 TP/TC；缺 TP/TC 仅报告待补项，不扩展本会话；前端 TASK 必须保留 UIUX 引用，不得删上游引用或降覆盖规避门禁/预算告警，遇缺陷停报。',
    ],
    gapGuard: '上游章节/接口项缺口或矛盾须先按 sdlc-change-request 发起 CR 并加载对应上游 skill 修订、过上游门禁与独立 Critic 后重新 docpack build/refresh；不得改上游迁就。',
    rulesTitle: '任务包硬约束',
    trace: true,
    commands: [
      '{gate} docpack build --path <TASK 路径>',
      '{gate} docpack verify --path <TASK 路径>',
      '{gate} lint --path <TASK 或 task-list 路径>',
    ],
    upstream: 'G1/G2 文档齐备且 `stage-check --phase G2` 通过、TD/API/DB/UIUX 就绪、上游开放问题全部关闭',
    unlock: '本 skill 的 TASK/TASKLIST 与独立 sdlc-to-testing 的 TP/TC 均完成并 `stage-check --phase G3` 通过，解锁 G4/G5 sdlc-implement（含 TDD）与 sdlc-test-execution',
  },

  'sdlc-implement': {
    standards: ["java-backend-coding","frontend-coding","secure-development","testing"],
    title: '按任务包编码实现（sdlc-implement）',
    description: '按就绪 TASK 执行代码实现、遵循 write_scope 约束、运行测试并绑定 JUnit 证据，编写交付说明（DELIVERY）。当用户要求按任务开发、实现功能或交付变更时触发。',
    triggers: ['按 TASK 编码实现功能', '编码后核对改动范围、运行测试与记录证据', '编写 DELIVERY 交付说明'],
    notTriggers: ['擅改 PRD/FEAT 业务口径（走 sdlc-change-request）', '手改任务生成区或绕过门禁'],
    inputs: 'TASK（docpack 校验通过；§3 compact 任务上下文与 §2 引用）、现有代码库。',
    outputs: '生产代码、自动化测试、JUnit 证据与 DELIVERY 交付说明。',
    owned: ['DELIVERY'],
    rules: [
      '必须由请求指定 TASK 编号或路径；未指定时只读列出候选并请用户指定，禁止自动选默认开工。',
      '实现前运行 `docpack verify --task <TASK编号>`（`TASK-CONTEXT-INCOMPLETE` 清零）并核对 frontmatter `covers_ac`；默认只读 §3 compact 生成区，缺信息按 §2 引用定位追读或 refresh，不得凭记忆补写；生成区超 64KB 须收窄或拆分，不得删必需上下文；只在 `write_scope` 允许路径改动，超出范围先更新任务包或提交变更申请。',
      '计划先行（plan-first）：编码前按 `docs/00-governance/plans/README.md` 创建/确认 `.sdlc/plans/<TASK>.json`（task-plan/v1，模板 `docs/00-governance/plans/task-plan-template.json`，含文件/步骤/风险/验证），计划须人类确认；写 `.sdlc/active-task.json`（task/plan 路径），完成或失败后清理；计划文件须在 write_scope 内，计划外文件在 DELIVERY §3 登记偏差。',
      '执行期护栏：OpenCode guard 等宿主插件保护受保护路径、`.sdlc/reviews`、`.sdlc/evidence`、TASK §3 生成区与越界写（bugfix 模式保护既有测试），不得绕过；宿主未启用时仍按同等约束自律。',
      '【强制 TDD】开始编码前必须调用 skill 工具加载 `sdlc-test-driven-development` 并真实按其执行（先写失败测试→最小实现→重构，保留红/绿证据与 JUnit），禁止只在文字中写“内联 TDD”而不加载；`sdlc-change-request` 触发的修复同样先写失败复现测试；测试绑定 AC，真实 JUnit XML 归档 `.sdlc/evidence/`。',
      '证据文件：运行 JUnit 前确保 `.sdlc/evidence` 目录存在；每个 TASK 使用独立文件 `.sdlc/evidence/<TASK>-junit.xml` 并写入计划 `verification[].evidence`（G5 只绑定计划声明 XML，防多任务失效）。',
      '证据生成：优先在计划/写域内测试配置产出独立 JUnit；构建配置属其他 TASK 写域时不得越界修改，可基于真实测试执行产生的 Surefire/JUnit 报告聚合为 `.sdlc/evidence/<TASK>-junit.xml` 并在 DELIVERY §3 明确登记偏差；聚合仅限真实用例/结果，不得虚构/改写，未执行不得写通过。',
      '单工作区约束：`.sdlc/active-task.json` 与 G5 git diff 证据为单工作区单例；同工作区多并行 TASK 须串行（每个验收提交后再下一个）或各用独立 git worktree/会话与独立 active-task/plan/JUnit，禁止同工作区并发修改共享 task-list；task-order 可并行仅指依赖/写域允许，不要求同目录并发。',
      'DELIVERY 按模板记录改动摘要/逐章自检（含适用编码/安全规范强制条款核对及真实命令与退出码）/偏差与处理/遗留清单/验证记录与 Agent 参与情况；§5 绑定 `.sdlc/evidence` JUnit XML、代码 diff 证据哈希与独立 Critic 记录（见 `REVIEW.md`）；不得改写门禁或模板。',
      'G5 完成后更新同目录 task-list.md（多任务更新含该 TASK 明细分片，总览根空明细表）：本任务覆盖 AC 行若为关联最后未交付任务则标 开发状态=开发完成，否则开发中；同步任务索引交付说明/提交/证据与进度计数；不得伪造；TASKLIST-CONSISTENCY 与 stage-check --phase G5 --task <TASK编号> 必须通过。',
      '下游不改上游；上游变更经 CR 替代版本与 change-impact 登记同步下游/同级，CR-IMPACT-SYNC、BASELINE-IMMUTABLE 与 TRACE-DIRECTION 清零；不重写旧 TASK。',
    ],
    gapGuard: '发现上游/TASK 口径缺口须先按 sdlc-change-request 发起 CR 并由对应上游 skill 修订/重出任务包，过门禁与独立 Critic 后再继续；不得直接改上游、旧 TASK 或越 write_scope。',
    rulesTitle: '实现硬约束',
    commands: [
      '{gate} docpack verify --task <TASK编号>',
      '{gate} lint --path <DELIVERY 路径> --junit .sdlc/evidence/<TASK>-junit.xml',
      '{gate} trace --junit .sdlc/evidence/<TASK>-junit.xml',
      '{gate} stage-check --phase G5 --task <TASK编号>',
    ],
    upstream: '`stage-check --phase G3`/G4 通过、`docpack verify` 通过、TASK 已由请求指定、上游开放问题关闭',
    unlock: 'G5 交付、JUnit 与独立 Critic 通过并 `stage-check --phase G5` 通过，解锁 G6 sdlc-test-execution 与 G7 sdlc-to-release',
  },

  'sdlc-to-testing': {
    standards: ["testing","secure-development","java-backend-coding","frontend-coding"],
    title: '测试计划与用例设计（TP / TC）',
    description: '编写测试计划（TP）与测试用例（TC），把用例精确绑定 FR/AC 与接口项，覆盖正向、边界、异常与权限场景。当用户要求写测试计划或用例时触发。',
    triggers: ['编写 TP / TC 测试设计文档', '为 AC 设计正向、边界、异常与权限用例', '制定准入准出与测试数据准备方案'],
    notTriggers: ['执行测试并产出报告（用 sdlc-test-execution）', '降低需求 AC 标准以迁就实现', '拆解 TASK/TASKLIST（用 sdlc-to-tasks，独立主技能会话）'],
    inputs: 'FEAT（FR/AC）与 TD/API/DB 契约（可按任务 §3 compact 上下文定位相关契约）。',
    outputs: 'TP 测试计划与 TC 测试用例集。',
    owned: ['TP', 'TC'],
    rules: [
      '编号符合契约（TP / TC）；TC 表「用例编号」「关联验收标准」由机器解析追溯，引用 AC 必须真实存在。',
      '每条核心 AC 有用例覆盖，包含正常流、边界（阈值 ±1、空/超长）、无权限与并发冲突场景。',
      '预期结果写具体状态、结果码或字段值，禁止模糊词（{fuzzy}）；测试数据不得含真实个人信息或真实密钥样式。',
      '未覆盖项如实说明原因与风险；先核对上游开放问题全部关闭，遇未决停下直接向用户提问澄清并回填结论/状态，不得带未关闭开放问题继续；测试环境、数据准备与证据路径可复现执行；运行 JUnit 前确保 `.sdlc/evidence` 目录存在，证据按 TASK 独立命名 `.sdlc/evidence/<TASK>-junit.xml` 并写入计划 `verification[].evidence`。',
      '目录按 docs/README.md 子文件夹策略：TP/TC/TR/BUG 放 docs/testing/<domain>/[<service>/]（单域小型 testing/<domain>/），按 FEAT 拆 TC、按版本出 TR；归档镜像原路径。',
      'G3 双技能边界：本 skill 仅产出 TP/TC，禁止加载 sdlc-to-tasks 或代写 TASK/TASKLIST；G3 门禁缺 TASK/TASKLIST 仅如实报告为待补项（由独立 sdlc-to-tasks 会话补齐），不得扩展本会话。',
    ],
    gapGuard: 'FEAT/AC 或 TD/API/DB 口径缺口须先按 sdlc-change-request 发起 CR 并由对应上游 skill 修订、过上游门禁与独立 Critic 后再写 TP/TC；不得降低 AC 标准或直接改上游。',
    rulesTitle: '测试设计硬约束',
    commands: [
      '{gate} lint --path <TP/TC 路径>',
      '{gate} trace --repo-root .',
    ],
    upstream: 'G1 FEAT/AC 与 G2 TD/API/DB 齐备且 `stage-check --phase G2` 通过、上游开放问题全部关闭',
    unlock: '本 skill 的 TP/TC 与独立 sdlc-to-tasks 的 TASK/TASKLIST 均完成并 `stage-check --phase G3` 通过，解锁 sdlc-implement（TDD 绑定 AC）与 sdlc-test-execution',
  },

  'sdlc-test-execution': {
    standards: ["testing","secure-development","document-knowledge-management"],
    title: '测试执行与缺陷登记（TR / BUG）',
    description: '按 TC 执行测试并产出 TR 与 BUG，用真实 JUnit XML 绑定 AC，记录缺陷根因分析与回归结果。当用户要求执行测试、出测试报告或登记缺陷时触发。',
    triggers: ['按 TC 执行测试并编写 TR / 登记 BUG', '用 JUnit XML 核验 AC 覆盖与准出建议', '记录缺陷根因分析与回归验证'],
    notTriggers: ['未运行测试或无 JUnit 就写通过', '在未授权或生产环境执行写操作测试'],
    inputs: 'TP、TC、JUnit XML 报告与被测实现。',
    outputs: 'TR 测试报告与 BUG 缺陷登记。',
    owned: ['TR', 'BUG'],
    rules: [
      '只记录真实执行结果；无真实 JUnit XML 与退出码不得写通过；缺陷与遗留风险如实保留。',
      '证据文件：运行 JUnit 前确保 `.sdlc/evidence` 目录存在；每个 TASK 使用独立文件 `.sdlc/evidence/<TASK>-junit.xml` 并写入计划 `verification[].evidence`（G5 只绑定计划声明的 XML，防止多任务互相使 evidence 失效）。',
      '`trace --junit <XML>` 核验 AC 绑定、passed 且无 failure/error；失败用例关联缺陷或明确环境/数据原因；G6 使用对应 TASK 的独立 JUnit 文件。',
      'TR 记录被测版本、执行范围、环境、统计、缺陷与覆盖情况；准出建议与证据一致。',
      'BUG 记录缺陷编号、严重级别、关联需求或用例、复现步骤、根因阶段分析、修复与回归验证；根因未确认时标记「待分析」。',
      '执行后更新与任务包同目录的 task-list.md 对应 AC 行 测试状态=测试通过/测试失败、证据与进度总览；多任务目录时聚合/更新包含对应 AC 的明细分片（总览根保持空明细表）；仅真实通过才写测试通过，否则如实标测试失败/阻塞；G6 要求全部有效 AC 开发完成/测试通过或不适用且 TASKLIST-CONSISTENCY 清零。',
      '目录按 docs/README.md 子文件夹策略：TR/BUG 放 docs/testing/<domain>/[<service>/]（单域小型兼容现布局），归档镜像原路径。',
      '测试执行只允许更新 TC 结果/证据、TR/BUG、任务清单 task-list.md 测试状态与矩阵等活文档；不得修改/刷新 TASK 或其它上游文档（不得用 docpack refresh 回改 TASK 迁就 TC 变更）；发现 TASK 切片引用下游测试文档或失效，报告 TRACE-DIRECTION 缺陷而非刷新上游。',
    ],
    gapGuard: '发现 TC/AC/上游口径矛盾须登记 BUG 或按 sdlc-change-request 发起 CR，由对应上游 skill 修订过门禁与独立 Critic；不得直接改上游或刷新 TASK。',
    rulesTitle: '测试执行硬约束',
    commands: [
      '{gate} lint --path <TR 或 BUG 路径> --junit .sdlc/evidence/<TASK>-junit.xml',
      '{gate} trace --junit .sdlc/evidence/<TASK>-junit.xml',
      '{gate} stage-check --phase G6',
    ],
    upstream: 'G3 TP/TC、G5 实现/DELIVERY/JUnit 与独立 Critic 通过（`stage-check --phase G5` 通过）、开放问题关闭',
    unlock: 'G6 TR/BUG 完成并 `stage-check --phase G6` 通过，解锁 G7 sdlc-to-release 与 sdlc-to-operations',
  },

  'sdlc-to-release': {
    standards: ["release-management","iteration-management","testing","operations-observability","secure-development","requirements-design","version-control"],
    title: '发布计划与上线检查（RELEASE / ITER）',
    description: '编写发布计划（RELEASE）与迭代计划（ITER），核对上游 TR 结论、回滚预案与上线检查。当用户要求制定发布计划、迭代计划或上线检查说明时触发。',
    triggers: ['编写 RELEASE 发布计划', '上线前核对测试报告结论、范围与回滚预案', '编写 ITER 迭代计划'],
    notTriggers: ['编写测试报告（用 sdlc-test-execution）', '编写运维手册（用 sdlc-to-operations）'],
    inputs: 'TR 测试报告、特性/任务包/模块信息与迭代范围。',
    outputs: 'RELEASE 发布计划与 ITER 迭代计划。',
    owned: ['RELEASE', 'ITER'],
    rules: [
      'RELEASE 版本号符合 `{RELEASE}`；发布范围表列出特性、模块、测试报告与任务包，TR 结论须为通过且范围无未验证项。',
      '发布步骤、灰度或特性开关、配置与数据库变更、回滚触发条件与步骤、发布前后验证点必须具体可执行；RELEASE §6 回滚方案须含可执行回滚命令、最近演练日期/环境与证据路径。',
      '发布前检查列出真实门禁命令与退出码；不可逆 DDL 写明前向修复策略。',
      'ITER 记录目标、范围与优先级、工作量、排期、风险、完成标准与收尾事实。',
    ],
    gapGuard: 'TR/FEAT/TASK 缺口或未验证项不得写成通过；须先按 sdlc-change-request 澄清/修订上游并过其门禁与独立 Critic 后再更新 RELEASE/ITER。',
    rulesTitle: '发布硬约束',
    commands: [
      '{gate} lint --path <RELEASE/ITER 路径>',
      '{gate} trace --repo-root .',
      '{gate} stage-check --phase G7',
    ],
    upstream: 'G6 TR 通过且 `stage-check --phase G6` 通过、FEAT/TASK/JUnit 证据齐备、开放问题关闭',
    unlock: 'G7 RELEASE/ITER 完成并 `stage-check --phase G7` 通过，解锁 sdlc-to-operations（RUNBOOK/INCIDENT/SECURITY）与 G8 sdlc-governance 复盘',
  },

  'sdlc-to-operations': {
    standards: ["operations-observability","secure-development","release-management","document-knowledge-management"],
    title: '运维与安全运营文档（RUNBOOK / INCIDENT / SECURITY）',
    description: '编写运行手册（RUNBOOK）、故障复盘（INCIDENT）与安全事件记录（SECURITY），保证应急步骤可执行、最小权限与凭据零泄漏。当用户要求写运维手册、故障复盘或安全事件文档时触发。',
    triggers: ['编写 RUNBOOK 值班规程与应急预案', '编写 INCIDENT 故障复盘与改进项', '编写 SECURITY 安全事件处置与合规记录'],
    notTriggers: ['编写发布计划（用 sdlc-to-release）', '登记软件缺陷（用 sdlc-test-execution）'],
    inputs: 'RELEASE 发布方案、TD 非功能与安全设计、运维与事件事实。',
    outputs: 'RUNBOOK 运维手册、INCIDENT 故障复盘与 SECURITY 安全事件记录。',
    owned: ['RUNBOOK', 'INCIDENT', 'SECURITY'],
    rules: [
      'RUNBOOK 包含系统概览、环境、值班与告警处置、常用操作、故障处理流程和外部依赖；命令可执行，危险操作有回滚与确认步骤。',
      'INCIDENT 记录影响、时间线、根因、处置过程、改进项与需沉淀知识；改进项须写承接类型/编号（CR/FEAT/BUG/规范条款/TC/评测用例）与验证状态；需沉淀知识写明落到规范/项目记忆/规则/评测用例。',
      'SECURITY 记录事件概述、时间线、根因与影响范围、处置、改进项与合规记录；证据与结论可核对。',
      '凭据零泄漏：不写生产密码、Token、私钥或完整连接串；使用环境变量或明确占位说明，遵循最小权限。',
      '周期扫描/triage 记录参考 `docs/00-governance/seed/scan-triage-template.md`（非受管文档）。',
    ],
    gapGuard: '上游发布/设计缺口须按 sdlc-change-request 修订上游并过门禁与独立 Critic；本 skill 只记录真实执行与验证事实，不得自行改上游或伪造证据。',
    rulesTitle: '运维与安全硬约束',
    commands: [
      '{gate} lint --path <RUNBOOK/INCIDENT/SECURITY 路径>',
      '{gate} stage-check --phase G8',
    ],
    upstream: 'G7 RELEASE/ITER 与 G2 TD 非功能/安全设计齐备（G6/G7 校验通过）、开放问题关闭',
    unlock: 'RUNBOOK/INCIDENT/SECURITY 完成并 `stage-check --phase G7` 通过，解锁上线执行与 G8 sdlc-governance 复盘/改进',
  },

  'sdlc-change-request': {
    standards: ["requirements-design","document-knowledge-management","version-control","technical-design","api-design","mysql-database-design","ui-ux-design","testing","secure-development"],
    title: '变更申请与处置（CR）',
    description: '发起与处置变更申请单（CR），记录问题、影响、建议与处理结论，保持变更目标与验证证据可追溯。当用户要求提出变更、修订受管文档或记录变更处置时触发。',
    triggers: ['对受管文档提出变更', '记录问题/影响/建议与结论', '改上游先记变更范围'],
    notTriggers: ['直接改目标文档不记变更（纯笔误除外）', '写普通任务包（sdlc-to-tasks）'],
    inputs: '目标文档、变更依据与影响范围。',
    outputs: 'CR 变更申请单。',
    owned: ['CR'],
    rules: [
      'CR 编号 `{CR}`、文件名 `cr-YYYYMMDD-NNN-*.md`；必填目标文档/章节/提出时间；正文保持模板 4 节只写本层事实：§1 问题、§2 change-impact（先 `{gate} change impact --file <CR>` 自动计算变更/关联文档与缺失行，再登记关系与处置及依据证据）、§3 方案取舍、§4 结论/遗留项；归档/替代/frontmatter/change-map/证据由门禁自动校验，不重复抄写。',
      '自上而下：下游发现上游矛盾/缺口先 CR 修订上游过上游门禁，再同步下游/同级；禁反向改写上游。范围不清/开放问题未关闭先加载 `sdlc-grilling` 澄清（未答复前不写正式文档）；定稿基线不得原地改写（矩阵/task-list 活文档与 G6 TC 结果/证据回填除外，测试设计变更仍须 CR），原地改写由 `BASELINE-IMMUTABLE` 阻断。补审缺 Critic 文档只读留证；revise 须按 CR 替代版本，不得借补审原地改基线。',
      '新增（不冲突）只建新文档/新编号（写 `变更来源:CR-...`），原文档不动、旧清单为基线快照无需回写；经 CR、矩阵与 task-list 纳入追溯（新 FEAT 声明 所属模块/所属总纲，新 MOD 声明 所属总纲）；替代（冲突/已实现）新建新文件名（保留编号段与 code，不覆盖原路径），原文档用 `archive` 命令原样归档 `docs/.archive/YYYYMMDD/原相对路径`（不得直接写归档目录，命令见命令块）。',
      '替代文档 frontmatter 必含 version（异于原版本）、原文档版本、变更来源（≥1 CR）、替代文档；变更记录放 change-map 变更标注表（编号/对象、原归属版本、变更类型 沿用/新增/修改/废止、原编号/对象），旧定义逐项注去向；PRD/MOD/FEAT 同适用。',
      '处置：旧 TASK 不改不删（归档旧切片）；新建 TASK 承接新版并 docpack build；同步矩阵与 task-list（新增/修改 AC 行重置 未开始/未测试）；重跑门禁与 Critic；`change impact --file <CR>` 核对全部关联文档已评估，`CR-IMPACT-SYNC` 按 Git 基线实际 diff 核对处置（核对无需修改/不适用却被实际修改即报错）；`LINEAGE-ARCHIVE-TRACE`、`TASKLIST-CONSISTENCY`、`CR-IMPACT-SYNC`、`BASELINE-IMMUTABLE`、`TRACE-DIRECTION` 清零。',
      '同主题未处理 CR 复用或说明；无需变更写依据并关闭；仅写 CR 不实施不算完成。CR 首次落盘按实际登记 change-impact（待替代目标可处置=不适用并写后续计划），替代版本落盘后须在同一 CR 更新实际处置并重跑 change impact；CR 闭环前不得单独提交基线，已提交 CR 不原地改写，由新 CR 承接。旧 CR 保持历史快照，可由后续 CR 引用/关闭遗留项；旧 CR 不因后续替代版本继承 `变更来源` 被追溯重算（`CR-IMPACT-SYNC` 以最新 CR 为准，旧 CR 由 `BASELINE-IMMUTABLE` 锁定）。',
      '目录按 `docs/README.md` 子文件夹策略（域/服务/模块分组，小型兼容；任务清单与任务包同目录、多任务根总览+明细分片；矩阵根固定；归档镜像）。',
      '小修复快车道：无规格变化的小 BUG/事故修复按 BUG/CR 记录 + 失败复现测试 + diff 评审 + DELIVERY 走精简链路（不重走全量上游文档），仍须 TDD、独立 Critic、门禁与 BASELINE-IMMUTABLE；规格/接口/表结构变化不走快车道。',
    ],
    gapGuard: '修订上游须加载对应领域 skill（sdlc-to-requirements/sdlc-to-tech-design/sdlc-to-api/sdlc-to-database/sdlc-to-uiux）执行并过其门禁与独立 Critic；两者均须独立 Critic 通过记录，不得只写 CR 或由下游代写上游；CR 必须评估全部关联文档影响（change impact --file CR 自动计算，CR-IMPACT-SYNC 按基线实际 diff 校验）。',
    rulesTitle: '变更硬约束',
    commands: [
      '{gate} change impact --file <CR 路径> --json',
      '{gate} lint --path <CR 路径>',
      '{gate} trace --repo-root .',
      '{gate} archive --file <原文档路径> --date YYYYMMDD',
    ],
    upstream: '目标文档现行版本、变更依据与下游清单（上游已通过）',
    unlock: '处置并重跑门禁后解锁对应阶段（需求→sdlc-to-requirements；代码修复→sdlc-implement+TDD）',
  },
};

const TRACE_NOTE = '- trace：维护 `docs/00-governance/traceability-matrix.md` 17 项按阶段填「是/不适用」+证据（未到填不适用+依据），主表/证据行完整；G1–G4 仅缺 TC/JUnit 的 `TRACE-COVERAGE-JUNIT` 可 exit 1，其余清零；G5 起 TC↔AC↔JUnit 清零。';
const TRACE_NOTE_GOV = '- trace：维护追溯矩阵 17 项按阶段填「是/不适用」+证据、主表/证据行完整；G1–G4 仅缺 TC/JUnit 的 `TRACE-COVERAGE-JUNIT` 可 exit 1，其余清零；G5 起 TC↔AC↔JUnit 清零。';

function escCell(s) {
  return String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

export const SKILL_STANDARDS = Object.fromEntries(
  Object.entries(SKILLS).map(([name, meta]) => [name, [...(meta.standards || [])]]),
);

export function renderSkillMarkdown(skillName, contracts) {
  const { meta, types, typesDoc, idp, api, db, uiux, matrix, reqLayering } = contracts;
  const m = SKILLS[skillName];
  if (!m) throw new Error(`未知技能名：${skillName}`);
  if (!m.upstream || !m.unlock) throw new Error(`技能 ${skillName} 缺少上游/上下文门禁映射（upstream/unlock）`);
  const gate = 'node docs/00-governance/scripts/sdlc-gate.cjs';

  const map = {
    fuzzy: (typesDoc.fuzzyWords || []).map((w) => `“${w}”`).join('、'),
    layerLabels: (reqLayering?.patterns || []).map((p) => p.label).join('、'),
    matrixCols: String(matrix.mainColumns.length),
    matrixAnchor: matrix.mainTableAnchor,
    matrixChecks: String(matrix.checks21.length + matrix.checks22.length),
    matrixVerdicts: matrix.requireCompleteVerdicts.join(' / '),
    envelope: (api.envelope?.fields || []).map((f) => `\`${f.name}\`(${f.type})`).join('、'),
    aliases: (api.envelope?.forbiddenAliases || []).map((a) => '`' + a + '`').join('、'),
    errPat: api.errorCode?.pattern || '',
    pathPat: api.pathPattern || '',
    naming: typeof api.namingConvention === 'string' ? api.namingConvention : JSON.stringify(api.namingConvention),
    methods: (api.idempotency?.appliesToMethods || []).join('/'),
    idemHeader: api.idempotency?.headerName || 'Idempotency-Key',
    replayHeader: api.idempotency?.replayHeader || 'Idempotent-Replay',
    replayValue: api.idempotency?.replayHeaderValue || 'true',
    exempt: (api.idempotency?.exemptPathKeywords || []).join('、'),
    pageParam: api.pagination?.pageParam || 'pageNum',
    sizeParam: api.pagination?.sizeParam || 'pageSize',
    tablePat: db.tableNamePattern || '',
    forbiddenPrefix: (db.forbiddenTablePrefixes || []).map((x) => '`' + x + '`').join('、'),
    uiuxStates: (uiux.states || []).join('、'),
    RELEASE: idp.RELEASE || '',
    CR: idp.CR || '',
  };
  const fill = (s) => String(s).replace(/\{([A-Za-z0-9_]+)\}/g, (whole, k) => (Object.prototype.hasOwnProperty.call(map, k) ? map[k] : whole));

  const L = [];
  L.push('---');
  L.push(`name: ${skillName}`);
  L.push(`description: ${m.description}`);
  L.push(`version: "${meta.packVersion}"`);
  L.push('---');
  L.push('', `# ${m.title}`, '');
  L.push(`> pack ${meta.packVersion} / kit ${meta.kitVersion} / 模板 ${meta.templateVersion}；契约 \`contracts/\`；门禁 \`${gate}\`。`);
  L.push('');

  // 1
  L.push('## 1. 触发与不触发边界', '');
  L.push(`- 触发：${m.triggers.join('；')}。`);
  L.push(`- 不触发：${m.notTriggers.join('；')}。`);
  L.push('- 任何人或 Agent 可直接触发本 skill，无需授权或额外配置。');
  L.push('');

  // 2
  L.push('## 2. 输入、交付物与模板入口', '');
  L.push(`- 输入：${m.inputs}`);
  L.push(`- 交付物：${m.outputs}`);
  if (m.owned.length) {
    L.push('- 模板入口（`docs/00-governance/templates/`，生成物禁止手改）：');
    for (const t of m.owned) {
      const spec = types[t];
      if (!spec) continue;
      const roots = (spec.roots || []).join('、');
      const req = Object.keys(spec.requiredFields || {}).join('、') || '无';
      const codeInfo = spec.codePatternKey && idp[spec.codePatternKey]
        ? `；编号 \`${idp[spec.codePatternKey]}\``
        : (spec.fixedCode ? `；固定 code \`${spec.fixedCode}\`` : '');
      L.push(`  - ${t}：\`docs/00-governance/templates/${spec.template}\`（\`${roots}\`${codeInfo}；必填：${req}）`);
    }
  } else {
    L.push('- 模板入口：本 skill 不直接产出受管文档；涉及受管文档时使用对应领域技能的模板。');
  }
  const stds = Array.isArray(m.standards) ? m.standards : [];
  if (!stds.length) throw new Error(`技能 ${skillName} 缺少必读规范映射（standards）`);
  L.push(`- **必读规范（先实际读取 \`docs/standards/<名>-standard.md\`）**：按 \`docs/standards/AGENTS.md\` 任务类型映射只读适用规范与章节（不整篇加载），核心强制条款不得跳过，缺失或未读适用章节即停。候选规范：${stds.join('、')}；契约入口 \`contracts/\`。`);
  L.push('');
  L.push(`**${m.rulesTitle}**：`);
  for (const r of m.rules) L.push(`- ${fill(r)}`);
  if (m.gapGuard) L.push(`- **上游缺口处理**：${fill(m.gapGuard)}`);
  L.push('');

  // 3
  L.push('## 3. 工作方式', '');
  const precondition = m.precondition || 'gate';
  if (precondition === 'none') {
    L.push(`**上游/上下文门禁**：本 skill 无上游 stage-check 前置（${m.upstream}）；只核对模板/契约/规范齐备，开放问题由本 skill 或 \`sdlc-grilling\` 澄清并登记结论/状态（STAGE-OPEN-QUESTIONS）；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；完成后解锁：${m.unlock}。`);
  } else if (precondition === 'clarify') {
    L.push(`**上游/上下文门禁**：开始前核对「${m.upstream}」与模板/契约/规范齐备；开放问题须经 \`sdlc-grilling\` 澄清或登记结论/状态（STAGE-OPEN-QUESTIONS），不得把未决项写成既定事实；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；补齐后解锁：${m.unlock}。`);
  } else if (precondition === 'gate') {
    L.push(`**上游/上下文门禁**：核对「${m.upstream}」、stage-check 通过、开放问题关闭（STAGE-OPEN-QUESTIONS）、模板/契约/规范齐备；不满足即停，不写/不改任何交付物，列出缺失项与需补充信息；解锁：${m.unlock}。`);
  } else {
    throw new Error(`技能 ${skillName} 的 precondition 非法：${precondition}`);
  }
  L.push('');
  if (m.grilling) {
    L.push('**强制澄清前置（grilling）**：先调用 skill 工具加载并真实执行 `sdlc-grilling`，向用户提问并记录答复落盘 `.sdlc/grilling/`，回填开放问题结论/状态（已关闭/已解决/已确认/不适用）后方可写文档；未答复前禁写文档，未关闭开放问题不得交付或进入下一阶段。');
    L.push('');
  }
  L.push('人类触发后本 skill 用 `node`/`pwsh` 自动执行脚本、门禁与修复循环；禁编造编号/引用/测试结果/证据，不明确处向用户确认并回填开放问题；产出/修改后运行门禁与独立 Critic（记退出码）：');
  L.push('');
  const gateScriptRel = 'docs/00-governance/scripts/sdlc-gate.cjs';
  if (m.commands.length) {
    L.push('```pwsh');
    L.push(`$GATE = "${gateScriptRel}"`);
    for (const c of m.commands) L.push(fill(c).replaceAll('{gate}', 'node $GATE'));
    L.push('```');
    L.push('');
    L.push(`- 命令块为 PowerShell 7；bash 下把首行 \`$GATE\` 改为 \`GATE\`。`);
  } else {
    L.push('- 本 skill 不执行门禁命令（访谈本身不走文档门禁）；结论写入受管文档后由对应领域技能执行门禁与独立 Critic 留证。');
  }
  if (m.gateNote) L.push(`- 门禁说明：${m.gateNote}`);
  if (m.owned.length) {
    L.push('- Critic：`review pack --file <交付物> --json`（批量 `--files` 出 `critic-report-bundle/v1`）取材料；`--author-session` pack 仅标注、submit 强制；交只读新子会话按 `contracts/review/review.json` 出 `critic-report/v1`/bundle（含 `critic_session`/`standards_checked`，DELIVERY 加 `verification_runs`，可含 `coverage`），prompt 用仓库相对路径、报告写 `.sdlc/review-packs/`；`review submit` 记入 `.sdlc/reviews/<hash16>.json`（`coverage` 写入并计哈希链）；每轮新建会话，不得复用上一轮会话上下文。');
    L.push('- 预算（每周期）：1 轮全量 + ≤1 次复检（`review pack --recheck`）；修复引入新阻断可级联 1 次（总≤3）；无效提交不计，通过/新版本/CR 重置；超限停报、禁写通过；`stage-check` 核对本阶段交付物 `.sdlc/reviews` 通过记录（缺/过期/阻断即阻断；TASKLIST 活文档除外）。');
  } else {
    L.push('- 本 skill 无受管交付物：不执行 `review pack`/`review submit`；其产出的受管文档由对应领域技能执行 lint 与独立 Critic 留证。');
  }
  if (m.owned.length) L.push('- 文档简洁：只写本层决策/契约/可验证内容，不复述上游/重复表。');
  if (m.trace === true || m.commands.some((c) => c.includes('trace'))) {
    L.push(skillName === 'sdlc-governance' ? TRACE_NOTE_GOV : TRACE_NOTE);
  }
  L.push('- 质量优先：门禁或 Critic 报错须修复；不得改门禁/契约/模板、删失败测试或伪造证据。');
  L.push('');

  // 4
  L.push('## 4. 交付与自检', '');
  L.push('- 交付：改动摘要、命令/退出码、证据与等级（实测/静态核验/未验证）、遗留与下一步；阻断修复复检通过后结束；超限或无法完成如实报告；未执行不得写通过；生成物不得手改。');
  return L.join('\n').replace(/\r?\n/g, '\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}
