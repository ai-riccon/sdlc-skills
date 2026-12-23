# Changelog

本文件记录 `sdlc-skills` 技能包的版本变更；README 仅保留项目介绍与使用说明。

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