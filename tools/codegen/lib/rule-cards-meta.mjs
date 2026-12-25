// Rich explanatory metadata (why / bad / good) for the 38 machine rule cards.
// Injected into cards.generated.json for rulebook completeness, while context.ts renders machine cards as a 1-line index
// because sdlc-gate enforces them deterministically (the LLM does not need rule examples to pass a static gate).

export function machineRuleExamples(r, ctx) {
  const { api, status, typesDoc, db } = ctx;
  const fuzzy = typesDoc.fuzzyWords.slice(0, 3).join('、');
  const map = {
    'GATE-ENV-NO-DOCS': {
      why: '防空目录或路径写错导致 lint 零文件通过（假绿）。',
      bad: '对不存在的 docs/typo 目录跑 lint 返回 0 错误并据此放行阶段门禁。',
      good: '确认 docs/requirements 等受管目录下存在真实文档后再运行门禁；环境错误退出码为 2。',
    },
    'GATE-ENV-UNRECOGNIZED': {
      why: '防止命名错误的文件被静默跳过扫描。',
      bad: '把特性卡命名为 my-feature.md 放在需求目录，未被任何类型识别从而绕过 lint。',
      good: `按 types.json 的 filePattern 与 pathMatchers 命名（如 ${'auth-feat-01-login.md'}），显式 --path 不受未识别豁免。`,
    },
    'LINT-FRONTMATTER-SCHEMA': {
      why: '机器靠 frontmatter 判断状态、版本与签发绑定，正文镜像行不一致会导致人与工具看到两个状态。',
      bad: 'frontmatter status: effective，正文却写“状态：草稿”；必填负责人留空。',
      good: '修改 frontmatter 后运行 migrate 或 approve 自动同步摘要行；必填字段（如需求负责人）填真实姓名。',
    },
    'LINT-ID-CONSISTENCY': {
      why: '编号与文件名/所属模块域不一致会破坏跨文档引用解析与目录治理。',
      bad: 'FEAT-AUTH-01 的所属模块写 MOD-PAY，或 AC 编号写成 AC-PAY-01-01。',
      good: 'FEAT-AUTH-01 归属 MOD-AUTH，其 AC 编号统一为 AC-AUTH-01-01 格式，文件名符合该类型 filePattern。',
    },
    'LINT-ID-REPO-UNIQUE': {
      why: '重号会让 review 报告、trace 矩阵和任务切片无法唯一定位目标定义。',
      bad: '两个模块文档都定义 FR-AUTH-01-01，引用方不知道指哪一条。',
      good: '全仓定义型编号（FR/BR/AC/IF/TC 等）只在一处定义，其余地方仅做引用。',
    },
    'LINT-ID-FORMAT-NO-SKIP': {
      why: '宽松正则跳过非法编号会让脏数据流入追溯图。',
      bad: '编号写 FR-1、FEAT_A_1 或“FR-AUTH-01-01（主流程）”附带说明尾巴。',
      good: '编号严格匹配 id-patterns.json（如 FR-AUTH-01-01），说明文字放独立列。',
    },
    'LINT-TEMPLATE-VERSION': {
      why: '旧模板结构与 v2.0 契约不兼容，放任混用会导致评审门禁误判。',
      bad: '文档头部模板版本仍是 v1.2 却尝试用 2.0 门禁签发。',
      good: '先运行 sdlc-gate migrate 将旧文档迁移到 v2.0 模板结构后再签发。',
    },
    'LINT-SECTIONS-EXACT': {
      why: '章节集合漂移使下游脚本按锚点抽取切片时漏章或错位。',
      bad: '漏掉“开放问题”章节，或私增“十二、补充说明”H2 标题破坏精确匹配。',
      good: `严格保留模板规定的 ${'H2 章节序列'}（变更记录、例外登记按契约保留），附加说明放在所属 H2 下的 H3 中。`,
    },
    'LINT-TABLE-ALL-NOT-FIRST': {
      why: '全“—”空表或首行占位会让机器把假行解析为真实需求。',
      bad: '表格首行全填“—”，后续数据行存在；或必填表只有一行全横线。',
      good: 'minRows 要求至少一行的表填写真实数据行；无数据的可空表（如 open-questions minRows=0）直接不写数据行。',
    },
    'LINT-PLACEHOLDER-ZERO': {
      why: '模板占位符残留是最常见的“看似写完实则没写”交付缺陷。',
      bad: '正文残留 `<待补充>`、`<模块名>` 或连续双下划线占位符。',
      good: '所有占位替换为真实业务事实、合法编号或删除该空行；提交前运行 lint 自检。',
    },
    'LINT-AC-TESTABLE': {
      why: '模糊预期无法自动化测试，也无法证明 FR 已实现。',
      bad: `预期结果写“${typesDoc.fuzzyWords[1]}”“${typesDoc.fuzzyWords[0]}”“${typesDoc.fuzzyWords[3]}”，前提或操作为空。`,
      good: `预期结果写具体结果码/字段值/状态迁移（如“返回 code=${api.envelope.successCode}，status 变为 FROZEN”），前提、操作、对应 FR 齐全。`,
    },
    'LINT-REVIEW-INDEPENDENCE': {
      why: '自评报告不能充当独立评审证据，防止作者既当运动员又当裁判员。',
      bad: '把 review_mode 写成 self-review 或 unreviewed 的报告挂到 approval.review.report 用于 approve。',
      good: 'approve 只接受 review_mode=independent 且结论为通过/有条件通过的独立 REVIEW 报告。',
    },
    'LINT-APPROVAL-STATE': {
      why: '状态与签发块不一致会让未走评审的草稿冒充已生效基线。',
      bad: '手工把 status 改成 effective 但不写 approval 签名块，或 deprecated 文档仍声称已签发。',
      good: '只能通过 sdlc-gate approve 将 in_review 文档签发为 effective，由工具写入原子 approval 块。',
    },
    'LINT-SIGNER-HUMAN': {
      why: '角色代码（TO/R1）可被任何 Agent 冒充，不能作为追责依据。',
      bad: 'approval.signer 或评审人字段填 TO、R1、R10 或 PM。',
      good: '填 actors.yaml 已登记的真实自然人姓名或人员 ID（非角色代码），且签发人不能等于 author。',
    },
    'API-OPENAPI-PARSE': {
      why: '语法错误或不符合 3.1 规范的 YAML 会让契约生成器和 Mock 直接崩溃。',
      bad: 'YAML 缩进错乱、openapi 写成 3.0.3 或与 contract 版本不一致、operationId 重复。',
      good: `使用 Codegen 生成的 openapi-skeleton.yaml 作为起点，保持 openapi: ${api.openApiVersion}，operationId 唯一驼峰。`,
    },
    'API-CONTRACT-MATCH': {
      why: '接口字段/幂等/包络不一致会直接引发联调失败与资损重放。',
      bad: `响应返回裸数组或缺少 traceId，幂等键放 query，路径写成 /api/v1/cards，409 描述写重放成功，引用未注册错误码。`,
      good: `路径匹配 ${api.pathPattern}，非豁免写方法带 header ${api.idempotency.headerName} 和 ${api.idempotency.replayHeader} 响应头，四字段包络齐全，业务错误码为已注册六位整数。`,
    },
    'API-IF-IN-TD': {
      why: '接口必须有上游技术方案归属，杜绝无人负责的野接口。',
      bad: 'API 文档关联接口项写 IF-AUTH-01，但 TD 的 if-registry 表中没有该 IF 行定义。',
      good: '先在所属 TD 的 if-registry 表定义 IF 行，再在 API 头部关联接口项与总览接口项编号中引用同一 IF 编号。',
    },
    'DB-LOGIC-DELETE': {
      why: '逻辑删除唯一键冲突是预付卡/账户系统重复数据与脏数据重灾区。',
      bad: `表名带 ${db.forbiddenTablePrefixes.join('或')} 前缀，或 UNIQUE(card_no, is_deleted) 导致删除一次后无法再次新建同卡号记录。`,
      good: `表名匹配 ${db.tableNamePattern}，逻辑删除表同时含 is_deleted 与 delete_token，业务唯一索引为 UNIQUE(card_no, delete_token)。`,
    },
    'TRACE-GRAPH-FIELDS-ONLY': {
      why: '正文散文里提一句“参考了 FEAT-X”不等于真实依赖关系。',
      bad: '只在段落里写“见 FEAT-AUTH-01”，frontmatter 和关联字段没写，追溯图断开。',
      good: '关系只通过契约定义的 frontmatter 字段、upstream 列表与受管表格关联列建立。',
    },
    'TRACE-ORPHAN-MATRIX': {
      why: '矩阵里手工写了不存在的文档编号会造成“看似全覆盖”的假象。',
      bad: '追溯矩阵填了 FEAT-FOO-99，但仓库中没有任何文档定义该编号。',
      good: '矩阵只由真实文档 ID 汇总生成，填写编号前先确保对应文档已存在。',
    },
    'TRACE-COVERAGE-JUNIT': {
      why: '测试通过必须有机器可读执行证据，不能只靠 PPT 或文字声明“已测完”。',
      bad: 'TR 声称全部通过，但仓库无 junit XML 文件或 XML 中有 failures=1。',
      good: '保留 JUnit XML 证据文件并确保 testcase 与 TC/AC 映射一致、failures=0、errors=0。',
    },
    'TRACE-TR-RELEASE-STATE': {
      why: '测试报告未生效或结论不通过时放行发布属于重大质量失控。',
      bad: 'TR 状态仍是 draft 或评审结论为“不通过”，发布计划就引用它上线。',
      good: 'TR 完成独立评审并 approve 为 effective，结论为通过（或有合规例外的不阻塞结论按契约）后再关联发布计划。',
    },
    'TRACE-COVERAGE-ALL-ITEMS': {
      why: '17 项双向追溯检查是发布完整性的结构化清单。',
      bad: '检查项被删减、改名，或结论写“基本完成”“部分”等非“是/不适用”取值。',
      good: '按 matrix.json 保留全部 17 项原文检查项，发布前逐条给出“是”或有充分理由的“不适用”及证据。',
    },
    'REQ-LAYERING-AST': {
      why: '需求层写死技术方案会锁死架构选型并引发上下游冲突。',
      bad: 'PRD/MOD/FEAT 中出现 SELECT ... FROM、POST /v1/...、VARCHAR(32)、超时 3 秒或 XxxService 类名。',
      good: '用纯业务语言描述能力、约束与可观察业务结果，技术选型放到 TD/ADR 层。',
    },
    'EXEC-CR-GATE': {
      why: '带着未决变更开发会把作废的需求当成实现依据。',
      bad: '结论仍写“待评审 / 接受”，提出方确认“待确认”就开始改代码合并。',
      good: 'CR 结论使用受控枚举单值；只有结论为已完成/已拒绝且提出方已确认，或不受未决 CR 影响时才放行执行。',
    },
    'EXEC-BRANCH-GATE': {
      why: '在主干直接改或分支与任务包错位会导致审计与回滚失效。',
      bad: '在 main 上直接提交，或分支写成旧式废弃前缀格式、分支域与 TASK 域不一致。',
      good: `切分支格式如 ${status.branchExample}（正则 ${status.branchPattern}），并保证 docs/tasks 中存在对应 TASK 文档。`,
    },
    'EXEC-SCOPE-GATE': {
      why: 'Agent 越出任务包写域修改公共模块是回归事故主要来源。',
      bad: 'TASK 声明只改 src/auth/**，实际 git diff 包含公共支付模块与数据库迁移脚本。',
      good: '变更文件全部匹配任务包 write_scope glob；确需扩大范围先走 CR 修改任务包并重新签发。',
    },
    'SEC-CRED-SCAN': {
      why: '私钥、Token、密码写入文档或代码仓库一旦提交即视为泄漏。',
      bad: '在示例、评审记录或 frontmatter 里粘贴 sk- 开头的真实密钥、AKIA 密钥或 BEGIN PRIVATE KEY 块。',
      good: '仓库只存放密钥名称与密钥管理服务引用路径；测试密钥通过环境变量注入且不入库。',
    },
    'SEC-MCP-ISOLATION': {
      why: '高权限 MCP 连接器混用会让只读评审或需求 Agent 具备修改生产的能力。',
      bad: 'MCP 配置中给普通需求/评审环境挂载生产数据库写权限、任意 shell 执行或无白名单 HTTP 外发工具。',
      good: '按环境隔离 MCP 配置，只开放当前任务必需的最小权限工具并在白名单中显式声明。',
    },
    'GATE-EFFECTIVE-TAMPERED': {
      why: '已生效文档被悄悄修改而不重审，会让下游基于过期基线实现。',
      bad: 'PRD approve 后直接在正文改了一条业务规则阈值，不同步 content_sha256、不重走评审。',
      good: '生效文档需要修改时先走 CR，由 migrate/review 链路提升版本并重新执行 review-submit 与 approve。',
    },
    'GATE-INVALID-APPROVAL': {
      why: '伪造或损坏的 approval 块会使未评审内容冒充已签发内容。',
      bad: '手工拼接 approval 块但 content_sha256、reviewed_target_sha256 或签名哈希与实际内容不匹配。',
      good: '严格通过 `sdlc-gate approve --file <文档> --signer <姓名>` 生成完整七步校验后的 approval 记录。',
    },
    'UPSTREAM-STALE': {
      why: '上游变更后下游未同步会造成新旧规则混用。',
      bad: 'MOD-AUTH 修改并重新生效后，下游 FEAT-AUTH-01 仍按旧规则验收而不刷新 upstream 记录。',
      good: '上游重新签发后运行 sdlc-gate lint / migrate 或 docpack refresh 识别受影响下游并更新引用后重新评审。',
    },
    'TASK-SLICE-SET-MATCH': {
      why: '任务包快照与声明不一致会让开发依据错误或过期的上游片段。',
      bad: '手工改动第 3 节生成区、改 §2 需读章节不跑 docpack，或生成区 slice_sha256 与上游当前内容不符。',
      good: '修改 task-refs 引用或上游更新后运行 sdlc-gate docpack build / refresh，保证 ctx 行、§2 声明与快照三者集合一致。',
    },
    'TASK-UPSTREAM-NOT-EFFECTIVE': {
      why: '基于草稿上游编码会导致上游改稿后大规模返工。',
      bad: 'PRD/MOD 还是 draft 就构建 TASK 切片并进入代码实现阶段。',
      good: '上游完成 review-pack → review-submit → approve 达到 effective 后，再运行 docpack build（测试专用 --allow-draft-upstream 不得用于正式交付）。',
    },
    'SEM-ROLE-REGISTRY': {
      why: '权限矩阵引用未注册角色会造成越权或漏配权限。',
      bad: '权限矩阵里写“超级VIP审核员”，但 MOD 角色登记表未定义该角色。',
      good: '所有权限矩阵角色必须来自 MOD 头部或角色注册表登记的角色集合。',
    },
    'LINT-GOV-LIVING': {
      why: '治理活文档版本自相矛盾会让审计无法确认现行有效版本。',
      bad: 'ownership-matrix 头部版本 v0.6 而变更记录最后一行是 v0.5，或残留旧状态变更规则。',
      good: '每次修订治理活文档同步头部版本与变更记录末行版本，遵守 approve 签发规则。',
    },
    'INSTALL-VERSION-LOCK': {
      why: '技能包与项目 kit 版本不一致会导致模板与门禁契约错配。',
      bad: '技能包升级到 2.0.0 但项目 kit 还是 1.2.1，直接运行写入门禁。',
      good: '先运行 install-kit.ps1 -Action upgrade 升级项目 kit（必要时 -ApplyMigration），使两侧版本一致后再继续。',
    },
    'LINT-REVIEW-REPORT': {
      why: '评审报告内嵌结论、处置表与门禁表互相矛盾会破坏签发证据可信度。',
      bad: '结论写“通过”但发现项未 fix/reject 关闭，或 §5 门禁核对“是否执行=否”，或内嵌 JSON verdict_summary 与脚本重算不符。',
      good: '使用 review-pack + review-submit 生成报告；发现项处置单选 accept/fix/reject/defer 并附真实证据，verdict_summary 交由脚本重算。',
    },
  };
  return map[r.id] || { why: r.title, bad: '违反契约约束的输入', good: '满足契约约束的合规输入' };
}
