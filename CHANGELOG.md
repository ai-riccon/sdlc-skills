# Changelog

本文件记录 `sdlc-skills` 技能包的版本变更；README 仅保留项目介绍与使用说明。

## v1.3.1

- **ADR 修订边界**：`adr-template.md`（模板 v1.4）新增不编号的 `## 变更记录` 与修订边界说明：仅编辑性澄清可递增 ADR 次版本并登记变更记录；决策实质变更必须新建 ADR 替代原 ADR，不得改写已采纳决策。`technical-design-standard.md` §5.2/§5.3、`sdlc-to-tech-design` 技能与领域指南同步明确 ADR 生命周期与评审要求；模板章节保持 §1–§6，存量 ADR 不因新增章节被 `doc-lint` 强制报错。
- **模板实例化自检门禁**：`scripts/test-pack.ps1` 新增“21 份模板实例化后全部通过 `doc-lint -Strict`”测试组，按文档类型填入合法头部与编号、生成配套 OpenAPI 契约后运行严格 lint；并增加 ADR 变更记录、ADR 缺版本负向断言、TD §4.2 自动化校验与任务包 §6 自检项断言。测试总数升至 22 组。
- **模块边界自动化校验强制化**：`technical-design-template.md`（模板 v1.4）§4.2 移除“或评审清单”，要求模块依赖规则必须落地自动化架构/依赖测试（ArchUnit、Spring Modulith 或等价方案）；`technical-design-standard.md` §4.5、`sdlc-to-tech-design`/`sdlc-to-tasks`/`sdlc-implement` 技能与指南、任务包模板 §6 自检表与附录检查清单同步要求；任务包 §6 必须记录模块依赖自动化测试命令与退出码，未执行不得写通过。
- **记录与文档**：`design-decisions.md`（v1.4）新增 DD-25（ADR 修订边界与模块边界自动化校验）、DD-26（全模板实例化自检）；`templates/README.md`（v1.6）同步 TD/ADR/任务包模板版本至 v1.4、登记变更记录并补充 ADR 变更记录说明。
- **升级步骤（从 v1.3.0 / kit 1.2.0 升级）**：
  1. 技能包：`pwsh install.ps1 -Force`（旧技能自动备份到 `<Target>/.sdlc-backup/<时间>/`），再运行 `pwsh install.ps1 -Check` 应退出 0。
  2. 项目 kit：`pwsh sdlc-skills/sdlc-install/scripts/install-kit.ps1 -Action upgrade -ProjectRoot <项目根>`；`replace` 类（模板、脚本、规范）自动更新；`seed` 文件（`AGENTS.md`、`README.md`、`docs/README.md`、kit `README.md` 等）如有本地改动会保留并列出冲突，由 Agent 生成差异与建议合并稿、R10 确认签字；`living` 文件（`traceability-matrix.md`、`design-decisions.md`）不被覆盖，可按模板合并 DD-25/DD-26。
  3. 已有项目文档无需重写：新增的 ADR 模板变更记录章节不编号，存量 ADR 不强制回填；若已有 ADR 涉及决策实质变更，须新建 ADR 替代；若 TD §4.2 曾以“评审清单”代替自动化校验，须补充架构/依赖测试并在相关任务包 §6 与交付说明记录命令和退出码。
  4. 升级后运行 `doc-lint.ps1 -Strict`、`check-traceability.ps1 -Strict`；模板更新后使用新模板起草的文档按 v1.4 填写头部；受影响任务包按需 `docpack.ps1 refresh` 后重跑 `verify`。
- **影响范围**：变更模板 `adr-template.md`、`technical-design-template.md`、`task-pack-template.md`（均升至 v1.4）与模板索引；变更规范 `technical-design-standard.md`；变更技能 `sdlc-to-tech-design`、`sdlc-to-tasks`、`sdlc-implement` 及对应参考指南；新增测试用例并更新版本文件、README 与 CHANGELOG。兼容性：存量文档不强制迁移；新门禁仅对新增/修订文档与任务包交付生效，不引入技能安装方式变化。

## v1.3.0

- **文档边界（自上而下单一事实源）**：TD §6 只保留表清单、数据主权与架构级约束基线，不写逐表五项/字段/索引/DDL；DB §1 引用 TD §6 基线并记录逐表五项细化/差异，已批准表内的字段/索引归 R4；新增/删除表、改变数据主权或突破基线须先 CR 修订 TD/ADR。TD §7 改用稳定 `IF-<域>-<NN>`/`MSG-<域>-<NN>`，不再预填 API 编号、契约文件名或字段表；API 文档头部声明 `关联接口项`，§1 建 `IF → API + operationId` 映射，`doc-lint` 强制校验。新增/更新 `technical-design-standard.md`、`mysql-database-design-standard.md`、`api-design-standard.md`、TD/DB/API 模板，并新增 TD §4 架构视图（系统上下文/容器、模块依赖规则、运行与部署约束、关键运行链路、扩展接入边界）与风险/依赖、例外字段。
- **需求侧**：MOD 不预留下游原型链接/设计稿路径，界面交互要求写业务口径，原型/UIUX 由 R5 产出并回链 MOD/FEAT；不涉及章节可预填“不涉及（理由）”。FEAT §6 增加 `对应 FR` 列，强制每条 FR 至少被一条 AC 覆盖、每条 AC 必填对应 FR，禁止 AC 预期结果出现“正常/正确/符合预期”；§7 删除“被依赖特性”，只维护单边依赖，新增 `build-dependency-index.ps1` 生成反向索引。同步更新 `requirements-design-standard.md`、MOD/FEAT 模板与 `sdlc-to-requirements`。
- **治理与评审**：新增 `review-report-template.md`（评审编号 `REVIEW-<域>-<NNN>`、证据等级、发现处置、独立性声明、完成门禁），`doc-lint` 纳入 `reviews/` 扫描并强制校验头部字段与独立性声明；所有受治理文档“评审/确认”只允许 `待评审` 或 `<姓名> <YYYY-MM-DD> <通过|有条件通过|不通过>`，已生效/已采纳不得仍为待评审。`check-traceability.ps1` 新增 `-RequireComplete`，把矩阵 §2 覆盖完成度与引用结构校验分开输出。`ssot-rules.md`、`ownership-matrix.md`、`traceability-matrix.md`、`design-decisions.md`（DD-20~DD-24）、`agent-collaboration-guideline.md`（文档级一次性 Agent 标注；新增 5.6 上下游单向变更、5.7 验证证据与完成门禁）、kit `AGENTS.md`、`docs/README.md` 同步。
- **技能统一**：14 个 `sdlc-*` 技能的规范符合性 review 均要求证据等级与“未执行不得写通过”；`sdlc-governance` 补评审报告与 `-RequireComplete`/反向依赖索引；`sdlc-to-uiux`、`sdlc-to-tasks`、`sdlc-implement` 等标注口径改为整份文档文首一次性标注。
- **测试与发布**：`verify-kit.ps1` 更新为模板 21 / 脚本 7；`test-pack.ps1` 增加新契约与负向用例（共 21 组全部通过）；版本升至 pack 1.3.0、kit 1.2.0。`sync-standards.ps1` 的 `-Source` 改为必填（不再内置本机路径）；`sdlc-implement` 去除本机绝对路径示例；kit 文档计数修正为“17 份规范 + AGENTS.md 索引（共 18 个 .md）”。
- **其他校验收紧**：`doc-lint` 增加 API §1 映射表的 `接口项编号` / `operationId` 列与逐行核对（缺少列/operationId 或映射缺失均报错）；`评审/确认` 不再接受未经签名的“待确认”；已生效 FEAT 若 §4 无有效 FR 或 §6 无效 AC 也报错；`check-traceability -RequireComplete` 在矩阵缺少 §2 可判定检查项时失败。
- **升级步骤（从 v1.2.1 / kit 1.1.8 升级）**：
  1. 技能包：`pwsh install.ps1 -Force`（旧技能自动备份到 `<Target>/.sdlc-backup/<时间>/`），再运行 `pwsh install.ps1 -Check` 应退出 0。
  2. 项目 kit：`pwsh sdlc-skills/sdlc-install/scripts/install-kit.ps1 -Action upgrade -ProjectRoot <项目根>`；replace 类（模板/脚本/规范）自动更新，`seed` 文件（`AGENTS.md`、`README.md`、`docs/README.md`、`ssot-rules.md`、`ownership-matrix.md`、`templates/README.md`）若有本地改动会保留并列冲突，由 Agent 生成差异与建议合并稿、R10 确认签字；`traceability-matrix.md` 与 `design-decisions.md` 为 living 文件不被覆盖，可按模板手工合并新增章节。
  3. 旧项目迁移：旧文档中裸 `通过` 的评审/确认需补为 `<姓名> <YYYY-MM-DD> <通过|有条件通过|不通过>`（由本人确认）；旧 FEAT 补 `对应 FR` 列并补全 FR↔AC 覆盖、替换模糊 AC 预期结果；旧 TD §7 补 `IF-`/`MSG-` 编号并移除预填的 API 编号/契约文件名/字段表；旧 API 文档补头部 `关联接口项`、§1 `接口项编号` 与 `operationId` 列；旧 DB 文档补 §1 对 TD §6 基线的引用与差异；`reviews/` 下历史评审报告补头部字段与独立性声明（或移入归档目录）。
  4. 迁移后运行 `doc-lint.ps1 -Strict` 与 `check-traceability.ps1 -Strict`（发布前加 `-RequireComplete`），受影响任务包执行 `docpack.ps1 refresh` 后重跑 `verify`；升级 `docs/standards/` 后无需重新安装技能，但引用新模板/新门禁的文档需重新评审签字。
- **影响范围**：新增技能脚本 `build-dependency-index.ps1` 与评审报告模板；变更 TD/DB/API/需求规范与 7 份模板、`agent-collaboration-guideline`（5.1/5.6/5.7）、kit `AGENTS.md`、治理规则（ssot/ownership/traceability/design-decisions）、`doc-lint`/`check-traceability`/`sync-standards`；不兼容变化：旧项目评审/确认裸“通过”、无 `对应 FR` 列的旧 FEAT、未声明 `IF-` 的旧 API、旧格式评审报告会在 `doc-lint -Strict` 失败；可沿用既有技能调用方式，无需改安装路径。

## v1.2.1

- 新增《Agent 协作与使用规约》5.5“改动清单与漂移检查”必须级条款：每次任务完成必须列出全部新增、修改、删除文件并核对改动已落实、无冲突/重复/遗漏、相关文档/脚本/版本号/测试/引用一致且无漂移；涉及版本库或发布时核对 Git 工作区、提交与远端状态；发现漂移或未同步项须如实说明并处理，无法处理时列为待处理并停止交接；附录 B 增加对应禁止事项。
- kit `AGENTS.md` §七、`docs/standards/AGENTS.md` 固定规则同步写入该要求；14 个 `sdlc-*` 技能的自检与输出交接统一增加“改动清单与漂移检查（必须执行）”以及文件清单与检查结论要求；`test-pack.ps1` 增加契约断言。
- README 共同门禁同步更新；版本升至 1.2.1，kit 升至 1.1.8。

## v1.2.0

- 优化 `sdlc-to-uiux`：新增内置 `references/design-guidance.md`，提炼产品类型设计方向、设计规则优先级、令牌与可访问性要求、交付前检查清单；`grilling-questions.md` 与 `domain-guide.md` 同步补充设计基线确认与评审要求。
- 支持可选外部 `ui-ux-pro-max` 作为设计基线输入端：需求与架构生效后，可用其生成候选 design-system，经 R5/用户确认后写入 UIUX 文档；禁止在仓库执行 `--persist` 生成第二事实源，未安装时使用内置指南不阻断流程；不预装该技能、不增加 Python 依赖。
- 新增 `THIRD-PARTY-NOTICES.md` 记录设计指南参考来源与 MIT 许可；README、`test-pack.ps1` 同步更新；版本升至 1.2.0，kit 版本保持 1.1.7。

## v1.1.13

- 14 个 `sdlc-*` 技能的执行前门禁统一补齐：先按 `docs/standards/AGENTS.md` 第二、三节判定触发规范，读取《Agent 协作与使用规约》第 2–5 章与附录 B，并读取对应领域规范触发章节。
- 14 个 `sdlc-*` 技能的执行后自检统一补齐“规范符合性 review”：逐项给出「符合 / 不适用 / 存在例外」、条款编号与证据；为 `sdlc-install`、`sdlc-governance`、`sdlc-to-tasks` 补齐独立自检步骤，`sdlc-implement` 增加统一的规范符合性 review 条款。
- `manifest.yaml` 与 `kit-policy.json` 版本同步至 1.1.13，README 共同门禁同步更新；`test-pack.ps1` 增加规范读取与规范符合性 review 契约断言。

## v1.1.12

- 修复 `docpack.ps1` 在 Windows CRLF 行尾任务包下无法回填校验值的问题：`build` 回填正则未兼容行尾 `\r`，导致 `verify` 报“校验值格式无效”。
- `test-pack.ps1` 的任务包夹具固定为 CRLF 行尾，覆盖 Windows Git 检出场景。
- kit 1.1.7 同步脚本修复。
## v1.1.11

- 适配独立 GitHub 仓库发布：`verify-kit.ps1` 支持独立仓库模式（kit 快照即唯一事实源），`test-pack.ps1` 不再依赖上级仓库。
- README 命令改为仓库根相对路径；新增 MIT `LICENSE` 与 `.gitignore`。
- README 重整为纯项目介绍与使用说明，版本变更迁移至本文件，开发维护说明迁移至 `CONTRIBUTING.md`。

## v1.1.10

- 自动化测试扩充至 16 组（新增 `sync-standards` 与 14 个 sdlc 技能契约/参考文件自洽检查）。
- 修复 `sync-standards.ps1 -Apply` 会删除目标目录中非 `.md` 文件且空源目录可能清空规范库的缺陷（改为仅管理 `.md`、保留其他文件、空源拒绝执行）。
- kit 1.1.6 同步脚本修复。

## v1.1.9

- 新增自动化回归与负向测试套件 `scripts/test-pack.ps1`（覆盖安装/升级、kit 初始化、docpack、doc-lint、doc-inventory、check-req-layering、check-traceability 与模板不变量）。
- 修复 `check-req-layering` 中英文/中文相邻技术词漏检（如“采用HTTP协议”“响应P95”“t_card表”），改用 ASCII 边界断言。
- kit 1.1.5 同步脚本修复。

## v1.1.8

- 模板版本与产出文档变更记录分离（`templates/README.md` 为模板变更单一事实源）。
- 统一双下划线占位符并收紧 `doc-lint` 检测。
- 发布计划 §6/§7/§10 对齐发布规范与六项检查。
- 故障/安全事件统一为 `INC/SEC-<YYYYMMDD>-<NN>` 与小写域前缀文件名。
- `docpack` 增加源文档头部状态/版本核验。
- `doc-lint`/`doc-inventory` 统一 TASK 编号提取。
- `check-traceability` 排除“不覆盖”否定片段。
- `verify-kit` 增加仓库→kit 反向覆盖检查。
- 同步 `docs/README`、所有权矩阵、单一事实源、设计决策与运维技能措辞。

## v1.1.7

- 统一 Agent 起草、人工只做关键评审签字的口径：任务包 A 编写区（原“A 手写区”）明确由 Agent 起草、R6 确认；B 引用区由 Agent 起草、R6 确认。
- 各技能与模板中“人工核对/人工填写/留待人工”改为 Agent 自检预填、责任人复核签字。
- 测试执行的统计、字段与准出建议草稿由 Agent 自动生成，R7 复核签字、R10 决定。
- seed 冲突由 Agent 生成差异与建议合并稿、R10 确认。

## v1.1.6

- 修复 `docpack.ps1` 生成区前哈希回填越界覆盖生成区内容。
- 修复 `check-traceability.ps1` 任务包编号带层级后缀解析失败及测试报告把“不覆盖特性”误判为覆盖特性的问题。

## v1.1.5

- 全量使用手册与全流程演练。
- 修复 `doc-lint.ps1` 对交付说明误报“缺少状态字段”和“任务包编号重复”的缺陷。

## v1.1.4

- 补多迭代交付口径。
- 补双向追溯（矩阵 v0.3、`check-traceability.ps1`、kit 1.1.0）。

## v1.1.3

- `sdlc-to-testing` 只负责 TP/TC；TR/BUG 迁入 `sdlc-test-execution`；交付说明迁入 `sdlc-implement`。

## v1.1.2

- 补齐拆分粒度、开发中/已交付后变更、CR 单写者与结清、缺陷修复/热修复/回滚/复盘闭环。