# 任务包领域指南（R6）

## 1. 模板、路径与编号

| 文档 | 模板 | 路径 | 编号/命名 | 前置 |
|---|---|---|---|---|
| 任务包（L4） | `task-pack-template.md` | `docs/tasks/<域>/<特性>/<域>-task-<NN>-<NN>-<主题>.md` | `TASK-<域>-<NN>-<NN>`（前 NN 为特性号，后 NN 为该特性内任务序号，两位递增） | FEAT 已生效 + 所需设计文档已生效（TC 引用需 `reviewed` 锁定；严格模式须有效人类签名终审卡链） |

- 编号取现有最大 +1，不复用；一个任务包 1–3 人日、可被一人或一次 Agent 会话完成。
- **粒度**：一个任务包只属一个 FEAT，交付一个可独立验证的任务单元；不按文件/函数拆，也不把多特性/独立验收任务塞入同包。同一 FEAT 可拆多个任务包；跨多个迭代时由 R10 在迭代计划安排不同任务包，任务包完成不代表 FEAT 已验收，不得为排期要求 R1 拆 FEAT。缺陷修复包任务类型=缺陷修复，关联 BUG 编号，§1 写复现与回归要求。
- **边界**：单元/集成测试代码由 R6 在 `sdlc-implement` 按 TDD 编写；TP/TC 测试设计文档归 R7（`sdlc-to-testing`），TR/BUG 测试结果文档归 R7（`sdlc-test-execution`）；交付说明由 R6 在 `sdlc-implement` 实现与自检完成后编写，本技能不写交付说明；任务包 §6 只写自测口径。
- **变更**：开工前仅文字澄清→`refresh`+`verify`+R6 确认；范围/AC/接口/DB/UIUX 实质变化→退回草稿、`build`/`verify`、重审；已交付/已合并后不改写旧任务包/旧交付说明，另开任务包或缺陷修复包。未开工取消按已确认 CR 由写者标 `deprecated` 并注明原因/替代包。
- **CR**：阻塞本包的未结清 CR 不得开工：`结论` 为 `待评审`/`处理中`/`已接受待迁移`，或 `结论` 为 `已完成` 但 `提出方确认` 非 `已确认`（含 §4 结论为空/未处置记录）；R6 不编辑 CR 文件，由提出方记录。

## 2. 三层结构与脚本分工

| 区 | 章节 | 维护方式 |
|---|---|---|
| A 编写区 | §1、§4–§7、§9（任务说明、开发任务清单、实现约束、自测要求、依赖与风险、开放问题） | Agent 依据上游与澄清自动起草；R6 确认关键范围/拆分/约束 |
| B 引用区 | §2 `table:task-refs` | Agent 自动起草引用 ID/来源/定位/需读章节；R6 确认引用选择；版本、状态、校验值由 `docpack build` 回填 |
| C 生成区 | §3（`<!-- SDLC:GENERATED:BEGIN --> ... <!-- SDLC:GENERATED:END -->` 内的 `ctx:begin/end` 切片块） | 只能由 `sdlc-gate.cjs docpack build/refresh` 写入，禁止手改 |

- 常用命令（在仓库根执行；Agent 负责运行并汇报退出码与 diff 摘要；`docpack.ps1` 为兼容薄包装）：
  - `node docs/00-governance/scripts/sdlc-gate.cjs docpack build --path <任务包路径>`（或 `--task <TASK编号>`）：首次生成/强制重建 §3 并回填 §2 校验值。
  - `node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --path <任务包路径>`：开工前校验（引用已生效、TC 引用为 `reviewed` 且严格模式校验有效人类签名终审卡链、`TC-<域>-NN-NNN` 编号型引用须目标文档严格词边界含该编号、校验值一致、生成区与源一致；手改 reviewed TC 被拒）。
  - `node docs/00-governance/scripts/sdlc-gate.cjs docpack refresh --path <任务包路径>`：上游变更后刷新生成区与校验值；Agent 汇总 diff，R6 确认关键差异后提交。
  - `node docs/00-governance/scripts/sdlc-gate.cjs lint --path <任务包路径>   # 必须 exit 0`：头部/章节/占位符检查。
- 引用区规则：不涉及的行整行删除；校验值 = 该行所选切片 `slice_sha256`（规范化切片正文 SHA-256）升序排序、以换行拼接后整体 SHA-256 的前 12 位 hex，**不是全文哈希**（签名/审批/评审证据哈希仍使用完整 SHA-256，64 位 hex）；外部(MCP) 文档先校验 metadata（含 `.sdlc/mcp-trust.json` 信任根）并缓存到 `.sdlc/cache/mcp/<sha256(loc)前16位>.md` 与 `.meta.json`，再按缓存正文切片计算同一口径 12 位校验值，不得用修订时间充当校验值；外部平台未接入/缓存缺失时停止报告，不编造。
- §3 生成区按 §2 的 `需读章节` 选择器抽取上游切片（PRD/FEAT/MOD/TD/API/DB/UIUX 等），以 `ctx:begin/end` 块呈现；纯后端等不涉及界面时无 UIUX 切片，不手改生成区。
- §8 完成判据只读不写结论；交付状态只记 `docs/00-governance/traceability-matrix.md`（R10 维护）。

## 3. 边界

- 任务包不写上游正文（A 区不得出现复制来的 FR/BR/AC 表格），只引用编号并依赖 §3 生成区快照。
- 不修改上游文档；发现上游错误走 `sdlc-change-request`。缺陷修复包引用 BUG 登记的权威编号/级别/状态，不重复判定。
- 分支：默认 `feat/<域>/TASK-<域>-<NN>-<NN>`（在 frontmatter `write_scope`/§1 任务说明写明实际分支）；缺陷/热修复按发布规范 7.1 可从主分支/发布分支创建修复分支，并在 §1 写明实际分支。
- 不写交付说明（由 `sdlc-implement` 按 `delivery-note-template.md` 编写）；不写测试执行记录、TR、BUG。
- 状态：Agent 只写 `draft`，不写/手改状态；新增/修订经 `review-submit` 置 `in_review`，生效只能由非作者授权人类 `approve --signature` 写入 `effective`；`deprecated` 按已确认 CR 由写者更新并经 `lint`/`trace`（Agent 不得写状态）。评审/确认预填 `待评审`，由真人评审/签发更新。

## 4. 评审检查清单

- [ ] 任务包 10 个固定 H2（§1–§9 + 变更记录）齐全；头部字段完整（无版本字段属模板正常；迭代字段以 R10 迭代计划为准，未排期留待确认）；状态由工具/人类按状态机维护（Agent 只写草稿）。
- [ ] §1 任务说明含目标与完成判据、范围、允许/禁止操作、应读规范、交付物等可核对事实；§4 任务颗粒度合理且为可独立验证的垂直闭环切片，不按“先建全部表再写全部接口”横切；frontmatter `blocked_by` 与 §4/§7 的前置 TASK 依赖一致（无前置写 `[]`）。
- [ ] §2 引用均为已生效上游（TC 引用为 `reviewed` 锁定且严格模式具备人类签名终审卡链；编号型引用须真实存在于目标 TC），章节选择器填写正确，无空的引用行；校验值已由 docpack 按 12 位切片组哈希回填。
- [ ] §3 生成区由脚本生成、非空，无人手改动痕迹；纯后端不涉及界面时无 UIUX 切片，不保留不存在的旧子节编号。
- [ ] §5 只写落实约束不重述设计；§6 自测覆盖 AC 场景且不冒充测试用例，并在 TD §4.2 适用时包含模块依赖自动化测试要求；§7 风险/回滚齐全；§8 未写完成结论；§9 未决项标待确认。
- [ ] `node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --path <任务包路径>` 退出码 0；`node docs/00-governance/scripts/sdlc-gate.cjs lint --path <任务包路径>` 退出码 0。
