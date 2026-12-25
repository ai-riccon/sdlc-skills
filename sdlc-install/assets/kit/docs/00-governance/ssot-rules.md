# 单一事实源规则

**状态**：已生效
**版本**：v0.13
**责任人**：R10 项目负责人
**更新时间**：2026-12-25

## 1. 问题与结论

任务包要"作为完整 Agent 上下文"，天然倾向把需求、接口、DDL 抄进来；抄进来就有两份正文，改一处漏一处。结论：

> **事实只有一份，写在它的归属文档里；任务包里的正文是构建产物，不是事实。**

文档默认放在仓库 `docs/` 内，与代码同版本管理；确需放在飞书等外部平台的，在 `docs/README.md` §3 登记，正文不入仓库，通过 MCP 读写。任务包拆成三层：A 编写区（Agent 起草，R6 确认签字）、B 引用区（Agent 起草，机器校验，R6 确认）、C 生成区（工具生成，禁手改）。Agent 只读任务包即可拿到完整上下文，而事实的唯一来源仍是各角色的源文档。凡 Agent 能依据上游文档、模板与脚本完成的内容均由 Agent 自动起草与填充；人工只做关键判断、评审确认与签发决定（写入 effective 状态统一由 approve 签发器完成）。

## 2. 事实归属表

同一个事实在全项目只有一处定义，其余位置只能引用编号或生成快照。

| 事实 | 唯一权威位置 | 其他文档的正确写法 |
|---|---|---|
| 项目背景、总范围、全局规则、模块清单与依赖 | 需求总纲 PRD 第 1–7 章 | 引用 PRD 编号 |
| 模块内背景、范围、角色、流程 | 模块需求文档 3–6 章 | 引用 MOD 编号 |
| 权限矩阵、业务非功能指标、业务信息与留痕 | 模块需求文档 9–11 章 | 引用条款号 |
| 功能需求（FR） | 特性卡 §4 | 引用 FR 编号 |
| 单特性业务规则（BR）、状态流转、验收标准（AC） | 特性卡 §5、§6 | 引用 BR/AC 编号 |
| 跨特性模块级业务规则 | 模块需求文档 §7（编号 BR-<域>-00-<NN>） | 引用编号 |
| 限界上下文、服务划分、数据主权、聚合边界、一致性策略 | 技术方案 4、5 章（决策细节在 ADR） | 引用 TD/ADR 编号 |
| 表清单、表用途、数据主权、架构级容量/保留/分区约束、表间参照关系基线 | 技术方案 §6 | 注明"逐表设计前评估与字段/索引见 DB-xxx" |
| 逐表设计前评估（用途细化、容量估算、核心查询、保留期限、参照关系）、字段名、类型、索引、DDL、回滚脚本 | 数据库设计文档 §1–§7 | 引用 DB 编号；细化或差异记录在 DB §1，突破 TD §6 基线须走 CR |
| 接口项编号（IF/MSG）、用途、提供方、调用方、兼容性基线 | 技术方案 §7 | 接口文档声明覆盖的 IF 编号并维护 `IF → API + operationId` 映射 |
| 接口路径、字段、错误码、幂等声明、契约 | 接口文档 + 契约文件 | 引用 API 编号 |
| 页面、状态、文案、令牌、标注 | 设计稿与标注文档 | 引用 UIUX 编号 |
| 用例、执行结果、缺陷 | 用例集 + 测试报告 + 缺陷清单 | 引用 TC/BUG 编号 |
| 发布顺序、灰度、开关、回滚执行步骤 | 发布计划与记录 | 技术方案只写"发布约束" |
| 迭代范围、优先级、工时 | 迭代计划 | 引用版本号 |
| 交付状态（开发完成/评审通过/测试通过/可发布） | 追溯矩阵 | 任务包只列判据，不写状态 |
| 编号分配 | 文档索引第 5 节 | 引用编号 |
| 任务拆解与范围 | 任务包 A 编写区 | 其他文档不写任务清单 |

### 2.1 最容易冲突的边界

| 边界 | 划分方式 | 违规示例 |
|---|---|---|
| 模块需求文档「外部交互需求」 vs 接口文档 | 需求只写"需要什么能力、谁调用、同步还是异步"；字段、错误码、幂等只在接口文档 | 需求文档出现请求参数表 |
| 技术方案的接口清单 vs 接口文档 | 技术方案 §7 只登记 `IF-`/`MSG-` 编号、用途、提供方、调用方、新增/修改与兼容性；接口文档声明覆盖的 IF 并维护到 API 文档与 operationId 的映射；下游在 TD 范围内设计，接口能力缺失走 CR | 技术方案提前填 `API-` 编号、契约文件名或字段表 |
| 技术方案的"数据模型" vs 数据库设计 | 技术方案 §6 定义表清单、用途、主权与架构约束基线；逐表设计前评估五项、字段、索引、DDL 在数据库设计；DB §1 引用基线并记录细化/差异 | 技术方案与 DB 文档各写一份五项；或技术方案直接贴建表语句 |
| 技术方案的"发布方案" vs 发布计划 | 技术方案写设计约束（顺序依赖、是否必须灰度、回滚要求）；执行步骤与时间窗在发布计划 | 发布计划里重写回滚设计理由 |
| 需求总纲/模块需求文档/特性卡 vs 技术文档 | PRD/MOD/FEAT 只写业务语言；表名、字段、接口、协议、服务、缓存、事务、异常码一律不写 | 特性卡写"t_card 增加 status 字段" |
| 模块需求文档 §7 vs 特性卡 §5 | 跨特性规则写 L2（BR-<域>-00-<NN>）；单特性规则写 L3（BR-<域>-<NN>-<NN>） | 同一规则两处都写 |

## 3. 任务包三层结构

```text
┌─ A 编写区（Agent 起草，R6 确认签字）
│    目标、范围、允许/禁止操作、应读规范、任务清单、实现约束、自测口径、风险
├─ B 引用区（Agent 起草、机器校验，R6 确认）
│    每份上游文档：ID + 来源 + 定位 + 版本 + 状态 + 章节 + 校验值
└─ C 生成区（工具生成，禁止手改）
     把 B 指向的章节正文抽出来内嵌，带来源标记与校验值
```

### 3.1 引用区格式

文档默认在仓库；外部平台（如飞书）登记后通过 MCP 读取。引用区必须标明来源与对应的校验值。

| 引用的文档 | 来源 | 定位 | 版本 | 状态 | 需读章节 | 校验值 |
|---|---|---|---|---|---|---|
| PRD-001 | 仓库 | `docs/requirements/PRD-001-<项目>.md` | v1.0 | 已生效 | 2、5、6 | `a1b2c3d4e5f6`（切片组哈希前 12 位 hex） |
| FEAT-CARD-01 | 仓库 | `docs/requirements/card/card-feat-01-<主题>.md` | v1.0 | 已生效 | 4、5、6 | `9a8b7c6d5e4f`（切片组哈希前 12 位 hex） |
| MOD-CARD | 外部(MCP) | 飞书 token `wikcnXxxx…` | v1.2 | 已生效 | 7、11 | `7c8d9e0f1a2b`（metadata 校验后按缓存正文切片计算） |
| API-CARD-001 | 仓库 | `docs/design/card/card-api-001-<主题>.md` | v1.1 | 已生效 | 2.1 | `1234abcd5678`（切片组哈希前 12 位 hex） |
| DB-CARD-001 | 仓库 | `docs/design/card/card-db-001-<主题>.md` | v1.0 | 已生效 | 3.1、4 | `0f1e2d3c4b5a`（切片组哈希前 12 位 hex） |

校验值：对每行所选切片 `slice_sha256`（规范化切片正文 SHA-256）升序排序、以 `\n` 拼接后整体 SHA-256 的前 12 位 hex（**不是全文哈希**；签名/审批/评审证据哈希仍使用完整 SHA-256（64 位 hex））。外部平台文档先用缓存 metadata（owner/source_uri/revision/content_sha256/fetched_at/ttl_seconds/key_id/signature）校验签名、归属、获取时间与 TTL，`key_id` 须命中 `.sdlc/mcp-trust.json` 信任根，过期或 metadata 不合法即视为未验证并阻断构建；metadata 通过后同样按缓存正文切片计算上述 12 位校验值，裸修订时间不得作为校验值。不涉及的引用行整行删除。

### 3.2 生成区格式

生成区用注释界定，边界内禁止手工编辑。统一语法：

```markdown
<!-- ctx:begin source=FEAT-CARD-01 v=1.0 §4,§5,§6 sha256=9a8b7c6d5e4f -->
（此处为抽取的需求正文）
<!-- ctx:end -->
```

外部平台来源：

```markdown
<!-- ctx:begin source=MOD-CARD v=1.2 §7,§11 origin=external platform=feishu token=wikcnXxxx… sha256=7c8d9e0f1a2b -->
（MCP 拉取、metadata 校验并转换后的正文）
<!-- ctx:end -->
```

### 3.3 构建与校验

统一入口为 `node docs/00-governance/scripts/sdlc-gate.cjs docpack <build|refresh|verify> --task <TASK编号>`：

| 动作 | 命令 | 失败表现 |
|---|---|---|
| 生成任务包 | `node docs/00-governance/scripts/sdlc-gate.cjs docpack build --task <TASK编号>` | 缺引用、哈希不符、源文档未生效 |
| 开工前校验 | `node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK编号>` | 任一引用不满足契约：非外部引用统一权威解析，路径型/code型/定位/link 若同时给出须全部指向同一 `ctx.docs` 受治理文档（不匹配/非受治理/伪造/未 `reviewed` TC fail-closed，切片只来自真实受治理文档；TC 编号空/`—` 定位按编号回退，编号须真实存在于目标 TC 且大小写无关，显式定位不匹配仍拒）；上游状态一般须 `effective`，TC 为 `reviewed`/`locked`（严格模式须有效人类签名终审卡链、永不 `effective`；手改 reviewed 被拒；显式 legacy 仅按历史状态兼容、不做机器验签），仅精确匹配的例外补偿 TASK 对其 target 豁免 `effective`，BUG 等非签发类型按契约状态（不走 `approve`/`effective` 状态机）；外部 metadata/TTL/信任根签名校验不合法或 12 位切片组校验值不匹配即非零退出 |
| 上游变更后 | `node docs/00-governance/scripts/sdlc-gate.cjs docpack refresh --task <TASK编号>` | 生成区 diff 非空时需 R6 确认后再提交 |

外部平台文档：先通过 MCP 拉取并转 Markdown，连同 metadata 写入 `.sdlc/cache/mcp/<sha256(loc)前16位>.md` 与同名 `.meta.json`（含 owner、source_uri、revision、content_sha256、fetched_at、ttl_seconds、key_id、signature）；脚本先校验 metadata（`key_id` 须命中信任根 `.sdlc/mcp-trust.json`）再读正文，并按缓存正文切片计算 12 位切片组校验值。缓存与信任根为受保护路径；缓存是构建输入，不提交、不作为事实来源。

校验不通过不得开工，这与《文档与知识管理规范》2.2 的门禁要求一致：没有生效文档不得进入下一步。

> **G5 与 legacy 边界（v3.0.0）**：G5 DELIVERY 人类签名终审卡在 strict 与 legacy 均强制校验（`validateOrchestratedState` 校验 `state`/`result`/`request`/`prompt`/`review-card`/`state.human_signature` 与当前目标哈希绑定并验签；legacy 项目仍需 `.sdlc/actors.yaml` 或 legacy `.sdlc/owners.yaml` 登记带非占位 `public_key` 的非作者 human）；显式 legacy（`strict:false`+`strict_reason`）仅 G3（TC）/lint（TC/BUG）/docpack（引用 TC）对 TC/BUG 上游按历史状态兼容、不做机器验签。G5/G6 的 `.sdlc/evidence/*.xml` 证据先做原始 XML 词法/良构扫描（不先全局删标签再拼接）：注释/CDATA/处理指令(PI)/DOCTYPE 仅合法位置跳过，标签内/属性内插入即拒（split-tag/非法构造 fail-closed），DOCTYPE 仅 prolog 根前一次且支持 `[ ... ]` 内部子集；PI 伪 testcase 不计有效，CDATA/注释/PI 文本中的 `<failure>` 不误报；须为良构 XML 且实际解析出 ≥1 个 testcase（注释/CDATA/PI/属性中的伪 testcase、未闭合标签、空 suite 均不算有效）；failure/error/skipped 按 local-name（最后一个 `:` 之后）识别，任意数量/前导冒号 QName 前缀同样拒绝；provenance 仍仅 XML 自报字段校验（非密码学证明）。重新执行 `review-card` 会递增卡内 `card_generation` 并改变 `card_sha256`，使旧人类签名失效（当前状态内；本地整仓回滚仍属 R15 本地信任边界）。

### 3.4 为什么快照不算副本

三条判据同时成立才算合规快照：

1. **无手工编辑**：生成区由工具写入，git 历史中没有人工改动该区块的提交。
2. **可追溯**：每块带源文档 ID、版本、章节、校验值，能反查。
3. **可重建**：删掉全部生成区后，一条命令能原样恢复；恢复结果与提交一致。

只满足其中一条的实现（例如人工粘贴后加一行"来源"）仍算副本。

### 3.5 外部平台文档（MCP）

登记在 `docs/README.md` §3 的文档，正文只在外部平台。四条约束：

| 约束 | 做法 |
|---|---|
| 读写方式 | 一律通过 MCP（飞书文档 MCP、飞书多维表格 MCP 等）读取与写入；不得用浏览器抓取或手工导出，不得在仓库保存正文副本 |
| 版本判定 | 以 metadata（owner/source_uri/revision/content_sha256/fetched_at/ttl_seconds/key_id/signature）校验与缓存正文切片组校验值为准；外部原始修订时间不得作为校验值 |
| 状态与版本 | 缓存 Markdown 头部状态必须为 `effective`（中文摘要“已生效”；ADR 可写“已采纳”）、版本必须与引用区一致；metadata 必须包含上述字段且 `key_id` 命中 `.sdlc/mcp-trust.json`，过期/不匹配即构建失败 |
| 编号判定 | 外部文档头部的编号与版本必须与引用区一致；没有编号的视为未生效 |
| 失效处理 | MCP 拉取失败、无权限、文档被删除时，构建直接失败并报告，不得使用上次缓存继续开工 |

> 信任根 `.sdlc/mcp-trust.json` 的完整 JSON 结构、metadata 8 字段、canonical 排序去空格 JSON 与 Ed25519/rsa-sha256 验签规则见 §3.6；紧急例外记录见 §3.7。

### 3.6 MCP 信任根与 metadata 签名规范（`.sdlc/mcp-trust.json`，可实施 schema）

外部来源 metadata 存放在 `.sdlc/cache/mcp/<sha256(loc)前16位>.meta.json`（与同名 `.md` 缓存正文配对），信任根固定在受保护路径 `.sdlc/mcp-trust.json`（缺失即拒绝采信）。`docpack build/verify` 按以下规则逐项校验，任一失败都使构建失败（`TASK-SLICE-SET-MATCH`），不得降级使用缓存。

**信任根 JSON 结构**：

```json
{
  "keys": {
    "feishu-ed25519-01": {
      "publicKeyPem": "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA...\n-----END PUBLIC KEY-----\n"
    },
    "feishu-rsa-01": {
      "publicKeyPem": "-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A...\n-----END PUBLIC KEY-----\n",
      "algorithm": "rsa-sha256"
    }
  }
}
```

- `keys.<key_id>.publicKeyPem` 必填，为 PEM 公钥；`keys.<key_id>.algorithm` 可选：缺省按 Ed25519 验签（`crypto.verify(null, payload, publicKeyPem, sig)`），`"rsa-sha256"` 按 `crypto.verify('sha256', payload, publicKeyPem, sig)` 验签。
- metadata 的 `key_id` 必须命中 `keys` 中某个键，且对应项有非空 `publicKeyPem`。

**metadata 必填 8 字段**（`.meta.json`）：

| 字段 | 要求 |
|---|---|
| `owner` | 非空字符串，外部文档责任人 |
| `source_uri` | 非空字符串，且必须 **严格等于** 引用行的定位 `loc`（如 `mcp:feishu:doc:wikcnXxxx` 或 `https://...`） |
| `revision` | 非空字符串（供人审计，不替代哈希） |
| `content_sha256` | 缓存 Markdown 正文 UTF-8 字节的 SHA-256 小写 64 位 hex，可带 `sha256:` 前缀（比较时去掉前缀） |
| `fetched_at` | 可被 `Date.parse` 解析的 ISO 时间 |
| `ttl_seconds` | 数值且 `1 <= ttl_seconds <= 604800`（最长 7 天）；当前时间不得超过 `fetched_at + ttl_seconds*1000`，过期必须重新拉取 |
| `key_id` | 非空字符串，命中信任根 `keys` |
| `signature` | base64 编码的签名（覆盖下述 canonical 载荷） |

**canonical 签名载荷**：取 metadata 对象**去掉 `signature` 字段**后的值，递归按键名升序排序、无任何多余空白的 `stableJson`（等价实现：原始值 `JSON.stringify`；数组 `[a,b]` 保序；对象 `{` + 排序后的 `JSON.stringify(key)+':'+stableJson(value)` 以 `,` 拼接 + `}`），再取 UTF-8 字节。示例（字段按字母序）：

```json
{"content_sha256":"sha256:0f1e2d3c4b5a...64hex","fetched_at":"2026-12-25T02:00:00Z","key_id":"feishu-ed25519-01","owner":"R10 项目负责人","revision":"rev-42","source_uri":"mcp:feishu:doc:wikcnXxxx","ttl_seconds":3600}
```

**签名与验签注意**：

- 签名 `signature` 为对上述 canonical UTF-8 字节签名的 **base64**：Ed25519 使用 `crypto.sign(null, payload, privateKey).toString('base64')`（验签 `crypto.verify(null, payload, publicKeyPem, Buffer.from(signature, 'base64'))`）；`rsa-sha256` 使用 `crypto.sign('sha256', payload, privateKey).toString('base64')`。
- 签名后不得再改 metadata 任一字段（包括 `fetched_at`/`ttl_seconds`/`content_sha256`），否则验签失败；`JSON.stringify` 默认按插入顺序序列化，**不能**直接当 canonical 值，必须使用上述键排序去空格的 `stableJson`。
- 完整 `.meta.json` 示例：

```json
{
  "owner": "R10 项目负责人",
  "source_uri": "mcp:feishu:doc:wikcnXxxx",
  "revision": "rev-42",
  "content_sha256": "sha256:0f1e2d3c4b5a...64hex",
  "fetched_at": "2026-12-25T02:00:00Z",
  "ttl_seconds": 3600,
  "key_id": "feishu-ed25519-01",
  "signature": "<base64 Ed25519 signature over canonical payload>"
}
```

- 密钥轮换：在 `.sdlc/mcp-trust.json` 增加新 `key_id` 并保留未过期缓存所需的旧 key；删除旧 key 会使使用它的缓存全部验签失败。信任根与缓存均为受保护路径，缓存不提交 Git、不作为事实来源；当前口径下不提供新增的信任根管理子命令，由 R10 人工维护受保护文件。

### 3.7 紧急例外记录（`.sdlc/exceptions/<id>.json`，v3.0.0）

- **编号契约**：`EX-YYYY-NNN`（`contracts/conventions/id-patterns.json#EXCEPTION = EX-\d{4}-\d{3}`，如 `EX-2026-001`）；旧的日期拼接式编号已被拒绝（`EXCEPTION-INVALID`）。新记录落盘 `.sdlc/exceptions/<exception_id>.json`，固定 `schema_version: exception/v2.1`（非法/篡改即 `EXCEPTION-INVALID`）。
- **必填字段**：`schema_version`、`exception_id`、`target`、`file_sha256`、`compensating_task`、`compensating_task_code`、`compensating_task_sha256`、`emergency_type`、`reason`、`granted_by`、`granted_by_id`、`granted_role`、`created_at`、`expires_at`、`compensating_review_by`、`allow_effective`、`status`、`signature`（与 `contracts/conventions/status-machines.json#exception.requiredFields` 一致）。
- **签名载荷**：`SDLC-EXCEPTION-v2\n` + 排序键规范化 JSON 一行，绑定 `exception_id`/`target`/`file_sha256`/`compensating_task`/`compensating_task_code`/`compensating_task_sha256`/`emergency_type`/`expires_at`/`compensating_review_by`/`reason`/`granted_by`/`granted_by_id`/`granted_role`/`created_at`/`allow_effective`/`status`。登记人必须是 `.sdlc/actors.yaml` 中登记的 `kind: human`、`active=true`、含 `R10` 与非占位 `public_key` 的自然人；**strict 与 legacy 均强制 `--signature` 验签**，未签名、无公钥或伪造签名均不能创建或通过校验。
- **有效期与状态**：有效期最长 7 天（`expires_at - created_at <= 7d`）；仅 `status: active` 且未过期可用；`allow_effective` 为布尔值，只有签名绑定 `allow_effective=true` 的例外才可满足开放问题放行/`allow_effective` 语义。
- **补偿任务确定性绑定**：补偿评审任务 `docs/tasks/ex/ex-task-<NN>-<NN>-compensating-review.md`（`TASK-EX-<NN>-<NN>`）由 `exception-payload`/`exception create` 共用同一构建路径生成（变更记录日期固定由 `created_at` 按 +08:00 派生，不读取当前时钟）；经 `docpack refresh` 生成最终字节后计算 `compensating_task_sha256` 并写入记录与签名载荷，`create` 落盘时校验实际文件哈希一致。`exception-payload --json` 输出含 `compensating_task_sha256` 与签名 `payload`；`create` 必须显式 `--id --task-code --created-at` 并与签名时完全一致（缺失 exit 2）。
- **失效条件**（任一成立即旧例外失效，`exception verify` / `isExceptionValid` / `isExceptionUsable` / `exec scope` 均拒绝）：目标文档内容变化（当前 `computeContentHash(target) !== file_sha256`）、篡改任一签名控制字段或 `status`、`schema_version` 非 `exception/v2.1`、已过期/非 active、`compensating_task` 路径不等于 `TASK-EX-<NN>-<NN>` 派生路径、补偿任务文件缺失或其 frontmatter `code`/`exception_id` 与记录不一致、**补偿任务文件内容字节哈希不等于 `compensating_task_sha256`（任务正文/状态/变更记录被改，包含 docpack refresh 改写任务字节）**。目标或补偿任务内容变化后须恢复或重新登记，旧签名不可复用。
- **补偿任务豁免**：无论目标文档为 `draft`/`reviewed`/`effective`，该补偿 TASK 均可通过 `lint --path` 与 `docpack verify --path`（仅该例外登记且精确匹配的 `compensating_task`/`compensating_task_code` 对其 `target` 的引用行豁免“上游必须 effective”）。
- **CLI 参数**：`exception-payload --file <doc> --actor <R10> --expires <ISO> --compensating-review <ISO> --reason <原因> [--id EX-YYYY-NNN] [--task-code TASK-EX-NN-NN] [--created-at <ISO>] [--type <emergency_type>] [--allow-effective] [--json]`（未传 `--id/--task-code/--created-at` 时自动分配并在 `--json` 输出 metadata，建议显式传三者以便与 `create` 一致）；`exception create ... --id EX-YYYY-NNN --task-code TASK-EX-NN-NN --created-at <ISO> --signature <sig>` 三者**必填且必须与签名时完全一致**（缺失 exit 2）。
- **Agent 环境拒绝**：`exception create`/`exception-payload` 与 `approve`/`review-card-payload`/`review-card-sign` 共用项目级检测（`SDLC_AGENT_RUN`、内置 Agent 变量、`.sdlc/config.yaml#agent_env_vars` 追加变量）；**strict 与 legacy 全模式**返回 `EXCEPTION-AGENT-FORBIDDEN`/`APPROVAL-AGENT-FORBIDDEN` 且零写盘。
- **legacy 边界**：strict 模式只认 `.sdlc/exceptions/<id>.json`，完全禁用 legacy `docs/00-governance/exceptions.md`（该文件已纳入 `protectedPaths`，改写被 `EXEC-SCOPE-GATE` 拦截）；仅显式 legacy 项目（`strict: false` + 非空 `strict_reason`）兼容读取该 md 行，且严格校验：状态仅 `有效`/`active`、到期日为真实合法日历日期（未过期）、`批准人`/`登记人` 非空非占位非角色码、`allow_effective` 严格为 `true`/`TRUE`/`是`（其余如 `待确认`/`已关闭`/`9999-99-99`/角色码均拒绝）。新项目一律使用 `.sdlc/exceptions/<id>.json`。`--expires`/`--compensating-review` 是 ISO 日期时间，不是 TASK 编号。

## 4. 冲突消解

| 现象 | 权威判定 | 处置 |
|---|---|---|
| 特性卡与模块需求文档规则不一致 | 特性卡更具体，以特性卡为准 | 模块需求文档删除重复描述，改引用 |
| 接口文档与契约文件不一致 | 契约文件为准 | 同 MR 修正接口文档（《接口设计规范》8.2） |
| 数据库设计文档与实际表结构不一致 | 实际结构为准 | 当次发布前修正文档（《MySQL 数据库设计规范》13.3） |
| 技术方案与 ADR 不一致 | ADR 记录最终决策 | 技术方案更新并标注 ADR 编号 |
| 任务包生成区与源文档不一致 | 源文档为准 | 重新生成，不得手改生成区 |
| 追溯矩阵与各文档不一致 | 各文档为准 | R10 更新矩阵，并在矩阵变更记录写明来源 |
| 设计稿与实现不一致 | 设计稿为准，除非走变更 | R5 确认后更新设计稿 |
| 下游文档发现上游缺口/错误或超出上游基线 | 上游文档为准 | 下游不得直接改上游；由下游提出 CR，上游先修订并重新生效，再刷新下游 |

### 4.1 上下游单向变更

变更流只能自上而下：下游只修改本角色职责范围内的文档，不得为适配实现或下游设计反向修改所依赖的上游文档。下游在已批准的上游基线内可自主细化（如 DB 在 TD §6 已批准表内定义字段/索引、API 在 TD §7 已列接口项内定义契约）；需要突破基线（新增/删除表、改变数据主权、增删接口能力、改变上游约束）时，必须先提交变更请求，由上游写者修订并重新评审生效，再刷新下游文档或任务包。上游文档不提前绑定下游编号、契约文件名、测试用例编号或任务包编号，也不预留下游待补链接。

## 5. 反模式清单

| 反模式 | 后果 | 正确做法 |
|---|---|---|
| 任务包里手抄 AC 表格 | 改需求后任务包过期，Agent 按旧 AC 开发 | 引用区填 AC 编号，生成区抽取 |
| 模块需求文档写接口字段表 | 与接口文档双写，联调时对不上 | 只写用途与方向 |
| 技术方案贴建表语句 | 与迁移脚本漂移 | 引用 DB 编号 |
| 测试计划里描述需求 | 需求变更后计划失真 | 引用特性卡 |
| 多人在同一文件追加段落 | 版本冲突、责任不清 | 写在各自文档，用引用串联 |
| 用"最终版""修订版"命名 | 无法判断哪份有效 | 版本号 + 状态位 |
| 在仓库留一份外部文档的正文"备份" | 第二事实源 | 只登记链接与 metadata 摘要，经 MCP 读 |
| 下游为对齐实现反向修改上游文档 | 破坏审批链与事实边界 | 提交 CR，先改上游并重新生效，再刷新下游 |
| 上游文档预留下游 API 编号、契约文件名、原型链接 | 上游被下游进度绑定，形成回环 | 上游只给稳定 IF 项或约束，下游维护映射与引用 |

## 6. 与规范的关系

本文件不新增强制要求，只落实以下条款的可操作方式：单一权威与禁止副本（《文档与知识管理规范》1.3、3.3）、契约与实现同 MR（《接口设计规范》8.2）、文档与结构一致（《MySQL 数据库设计规范》13.3）、缺失文档阻断（《文档与知识管理规范》2.2）、Agent 只读指定范围（《Agent 协作与使用规约》3.2）。

## 变更记录

| 版本 | 更新时间 | 更新人 | 变更内容 | 批准人 |
|---|---|---|---|---|
| v0.1 | 2026-12-21 | — | 初始版本：事实归属、三层结构、快照判据、冲突消解 | — |
| v0.2 | 2026-12-21 | — | 默认存放改为仓库 docs/，外部平台经 MCP；统一 ctx 语法与校验值口径；补 FR 与跨特性规则归属 | — |
| v0.3 | 2026-12-22 | — | 任务包 A/B 区改为 Agent 起草、R6 确认；补充"能由 Agent 自动完成的绝不交给人工，人工只做关键判断、评审、签字与状态变更"分工原则 | — |
| v0.4 | 2026-12-22 | — | `docpack.ps1` 校验核验源文档头部状态必须为"已生效"、源文档版本与引用区一致，不依赖引用行自述 | — |
| v0.5 | 2026-12-22 | — | §3.5 补充外部平台缓存 Markdown 的状态与版本核验要求；ADR 源文档状态允许"已采纳" | — |
| v0.6 | 2026-12-23 | — | 明确 TD §6 与 DB 设计、TD §7（IF/MSG）与 API 文档的单一事实源边界；新增上下游单向变更规则与反模式 | — |
| v0.7 | 2026-12-25 | R10 项目负责人 | 对齐 v3.0.0：校验值统一为所选切片 `slice_sha256` 排序拼接后整体 SHA-256 前 12 位 hex（非全文哈希）；外部来源 metadata 增加 owner/key_id/signature 与 `.sdlc/mcp-trust.json` 信任根、缓存路径 `.sdlc/cache/mcp/` 与 12 位切片组校验值；删除裸修订时间作为校验值口径 | R10 项目负责人 |
| v0.8 | 2026-12-25 | R10 项目负责人 | 第二轮整改：补 §3.6 `.sdlc/mcp-trust.json` 结构、metadata 8 字段/TTL/canonical 排序去空格 JSON/Ed25519 与 rsa-sha256/base64 签名可实施 schema 与示例；补 §3.7 紧急例外 `EX-YYYY-NNN`、`SDLC-EXCEPTION-v2` 签名载荷、必填字段、失效条件、补偿任务与 legacy 兼容口径；删除历史旧例外载荷描述 | R10 项目负责人 |
| v0.9 | 2026-12-25 | R10 项目负责人 | 第三轮整改：§3.7 增加 `schema_version=exception/v2.1`、`compensating_task_sha256` 确定性派生与任务内容哈希绑定/篡改失效；strict 禁用 legacy `docs/00-governance/exceptions.md`（受保护），仅显式 legacy 严格校验兼容；Agent 环境 strict/legacy 全拒；§3.3 TC 引用锁定严格模式校验人类签名终审卡链 | R10 项目负责人 |
| v0.10 | 2026-12-25 | R10 项目负责人 | 第四轮整改同步：§3.3 明确 G5 DELIVERY 人类签名终审卡在 strict 与 legacy 均强制（legacy 仅 G3/lint/docpack 对 TC/BUG 上游按历史状态兼容不验签）、TC 编号引用须真实存在且大小写不敏感；§3.7 `exception-payload` 亦拒 Agent 环境、`SDLC-EXCEPTION-v2` 目标键为 `target` | R10 项目负责人 |
| v0.11 | 2026-12-25 | R10 项目负责人 | 第五轮收尾整改同步：§3.3 明确 TC 编号引用上游判定与切片共用同一真实 TC 解析（非 TC/定位不符/伪造编号 fail-closed）；G5/G6 JUnit 证据须良构 XML+实际 testcase，坏标签支持任意数量/前导冒号 QName 前缀 | R10 项目负责人 |
| v0.12 | 2026-12-25 | R10 项目负责人 | 第六轮终审收尾整改同步：§3.3 统一路径型/code型引用与定位/link 权威解析至同一 `ctx.docs` 受治理文档，补上游状态例外（TC reviewed/locked、例外补偿 target 豁免、BUG 等非签发按契约）；§3.3 G5 注补 JUnit 统一清洗注释/CDATA/PI/DOCTYPE 与 PI 伪 testcase/CDATA 假 failure 边界 | R10 项目负责人 |
| v0.13 | 2026-12-25 | R10 项目负责人 | 第七轮终审收尾整改同步：§3.3 G5 注更新为原始 XML 词法/良构扫描（不先全局删标签再拼接；注释/CDATA/PI/DOCTYPE 仅合法位置跳过，标签内/属性内插入或 split-tag 即拒；DOCTYPE 仅 prolog 根前一次且支持内部子集；PI 伪 testcase 不计、CDATA/注释/PI 中 `<failure>` 不误报、任意 QName 坏标签仍拒；provenance 仍 XML 自报） | R10 项目负责人 |