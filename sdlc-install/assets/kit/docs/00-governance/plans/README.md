# 实现计划（task-plan/v1）与活动任务约定

> 非受管文档：本目录（`docs/00-governance/plans/`）是维护/流程辅助 seed，不属于 22 类受管交付物，不执行受管文档 frontmatter/模板校验；不替代 TASK、DELIVERY、CR 等受管文档。

## 1. 目的

在编码前用文件级计划固定本次任务要改的文件、步骤、风险/回滚与验证命令，形成“先计划、后实现、G5 可核对”的闭环：

1. 人类与 Agent 先明确 `task`、`mode`、`files`、验证方式，并由人类确认后再编码。
2. 实现期间 OpenCode guard 依据计划、TASK `write_scope`/`doc_scope` 与 `.sdlc/active-task.json` 执行写域护栏。
3. G5 校验计划存在性/合法性、证据哈希与代码 diff 一致性，偏差须在 DELIVERY §3 登记。

## 2. 文件位置与创建

- 计划文件路径：`.sdlc/plans/<TASK编号>.json`（例如 `.sdlc/plans/TASK-AUTH-02-01.json`）。
- 从模板复制并按实际任务填写：`docs/00-governance/plans/task-plan-template.json`（`schema_version: task-plan/v1`）。
- 计划由 `sdlc-implement` 在实现前与人类确认；实现完成后计划内容参与审查证据哈希，审查后修改计划会使已有审查记录失效。

## 3. 字段说明

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `schema_version` | 是 | 固定 `task-plan/v1` |
| `task` | 是 | TASK 编号（如 `TASK-AUTH-02-01`），须与 TASK 文档 frontmatter `code` 一致 |
| `mode` | 是 | `feature` 或 `bugfix`；`bugfix` 启用既有测试保护 |
| `files` | 是 | 计划修改/新增的文件路径（项目相对路径，可含 glob）；实际改动应被计划覆盖，且被 TASK `write_scope`/`doc_scope` 覆盖 |
| `steps` | 是 | 实现步骤（如先失败测试→最小实现→运行 JUnit 与门禁） |
| `risks` | 建议 | `risk`/`mitigation`/`rollback` 列表 |
| `verification` | 是 | `command`/`expected`/`evidence` 列表；`evidence` 指向真实证据文件，JUnit 建议使用任务独立路径 `.sdlc/evidence/<TASK>-junit.xml` |
| `new_test_files` | 否（`bugfix` 常用） | 仅 `mode=bugfix` 时允许新建的测试文件路径列表；只允许当前尚不存在的文件创建，既有测试文件禁止修改 |

### 证据约定（JUnit 路径与目录创建）

- 每个 TASK 使用独立 JUnit 路径 `.sdlc/evidence/<TASK编号>-junit.xml`（如 `.sdlc/evidence/TASK-AUTH-02-01-junit.xml`），并在计划 `verification[].evidence` 中声明（模板示例见 `task-plan-template.json`）。G5 只绑定计划声明的 XML 文件，新增/改写其他任务的 JUnit 不会使本任务 `evidence_hash` 失效。
- 计划未声明任何 `.xml` 证据时（存量/旧计划兼容），G5 回退扫描 `.sdlc/evidence/*.xml` 全部 XML。
- 运行 Node 内置 JUnit reporter 前必须先创建 `.sdlc/evidence` 目录，否则写入报告会因目录不存在失败（ENOENT）：
  - PowerShell：`New-Item -ItemType Directory -Force .sdlc/evidence | Out-Null`
  - shell：`mkdir -p .sdlc/evidence`
  - 或在测试脚本内：`fs.mkdirSync('.sdlc/evidence', { recursive: true })`
- 计划声明了 XML 证据但文件不存在时 G5 阻断（`G5-EVIDENCE-STALE`），须真实运行测试生成该 XML 或修正计划声明后再审查/提交。

### `bugfix` 模式口径

- guard 识别测试文件：路径含 `test/`、`tests/`、`__tests__/` 目录段，或文件名匹配 `*.test.*`、`*.spec.*`。
- 已存在的测试文件一律拒绝 `write`/`edit`/`patch`；仅允许 `new_test_files` 中列出且当前尚不存在的文件创建。
- 需要调整既有测试时，应与人类确认改为 `feature` 计划或拆分任务，不得绕过 guard 篡改测试证据。

## 4. `active-task.json` 约定

实现阶段开始、计划经人类确认后，由 `sdlc-implement` 写入 `.sdlc/active-task.json`：

```json
{
  "task": "TASK-AUTH-02-01",
  "plan": ".sdlc/plans/TASK-AUTH-02-01.json"
}
```

- `plan` 可省略；省略时 guard 默认读取 `.sdlc/plans/<task>.json`。
- 任务完成或失败退出后清理 `.sdlc/active-task.json`；运行期间 guard 拒绝直接改写该控制文件，避免绕过写域校验。
- 存在 active-task 时，guard 对 `write`/`edit`/`patch` 只允许：计划 `files`、计划 `new_test_files`、TASK frontmatter `write_scope`/`doc_scope`，以及 `.sdlc/plans/`、`.sdlc/grilling/`、`.sdlc/triage/` 等受控工具目录；`.sdlc/evidence/` 与 `.sdlc/reviews/` 由门禁/审查命令生成，`write`/`edit` 工具写入仍受全局保护拒绝。
- 不存在 `.sdlc/active-task.json`（如需求/设计/任务拆解等文档阶段）时不启用动态写域与 bugfix 规则，仅执行全局护栏（受保护路径、敏感文件、TASK 生成区、危险命令），避免误伤正常文档编辑。

### 并行执行约定（单工作区单 active-task）

- `.sdlc/active-task.json` 是当前工作区的单例控制文件；guard 写域与 G5 证据均按当前工作区的 active-task/计划与 git diff 收集。**同一工作区不得同时运行多个并行 TASK**。
- 需要并行执行 `task-order` 中同执行顺序的可并行任务时，二选一：
  1. **串行执行**：按 `task-order` 逐个完成 TASK，每个任务先通过验收/审查并提交后再开始下一个；
  2. **独立 git worktree + 新会话**：为每个并行 TASK 创建独立 git worktree 并在各自新会话中执行，各自维护独立的 `.sdlc/active-task.json`、`.sdlc/plans/<TASK>.json`、写域与独立 JUnit 文件；合并后由协调者统一更新共享 `task-list.md`。
- 明确禁止在单一工作区同时写共享 `task-list.md`、同时改写 `.sdlc/active-task.json` 或交叉写入其他任务的 `.sdlc/evidence/<TASK>-junit.xml`。

## 5. G5 校验口径

`stage-check --phase G5 --task <TASK编号>` 会核对：

1. `.sdlc/plans/<TASK编号>.json` 存在且为合法 `task-plan/v1`（否则 `TASK-PLAN-MISSING`）；
2. 审查材料/记录中的 `delivery_evidence` 哈希与当前代码 diff、计划、计划声明的 JUnit 证据（无 XML 声明时回退 `.sdlc/evidence/*.xml`）一致，且声明的 XML 文件真实存在（否则 `G5-EVIDENCE-STALE`）；Git 模式下验收后提交到分支不会使已通过证据失效：复核按审查记录冻结的 `changed_files` 集合重新计算代码/计划/JUnit 内容哈希，提交后篡改已审查代码、JUnit、计划或审查后新增代码文件仍判 `G5-EVIDENCE-STALE`；
3. 实际改动文件均在计划 `files`、TASK `write_scope`/`doc_scope` 与允许的 `.sdlc` 目录内，且未触碰受保护路径（否则 `TASK-SCOPE-DIFF`）；
4. 实现与计划一致，计划外改动已在 DELIVERY §3 登记偏差（否则 `TASK-PLAN-MISMATCH`）。

门禁失败时必须修复计划/代码/证据后重跑，不得手改 `.sdlc/reviews/`、`.sdlc/evidence/`、模板、契约或门禁脚本。

## 6. 任务上下文（compact）与 G5 计划口径

- 新 TASK 在 frontmatter 填写 `covers_ac`（FEAT 验收标准编号数组，支持逗号/顿号列表与 `AC-X-01-01..16`、`~`、`至` 区间，需与 `task-list.md` 映射一致）；默认 `slice_focus: focused`。`docpack build|refresh` 按任务范围做确定性语义投影：仅保留任务相关 AC/FR/规则/API 端点/DB 表/UIUX 页面与状态文案令牌/技术安全约束，去重去噪并以紧凑 manifest+短 marker 写入 §3；生成区软预算 64KB（`sizeWarning` 会提示最大来源与收窄/拆分建议，不得删除必需上下文换体积）。**压缩时禁止截断或删减固定契约表与步骤**：UIUX 十状态表必须保留全部状态列与完整单元格原文（不得按句子/子句裁剪），并保留未保存表单 `beforeunload`、校验顺序/幂等重试/提示时长说明、删除按钮缺失编号与可访问名称规则、视觉稿 §3 与标注规则 §4.1；DB 变更与回滚 §8.1–§8.3 必须保留全部编号步骤、命令、验证与证据要求（不得在 `；` 或编号处截断），并保留单表参照关系；TD 必须保留 §6.1 表清单与数据主权、§6.2 架构约束基线（含 `snake_case`↔`camelCase` 映射、逻辑删除保留）与 §8.1 威胁建模安全约束（含日志超 4KB 截断、静态目录不开放列目录、异常捕获后进程继续服务、幂等不落库与单表归属），前端任务可采用保留同等约束语义的紧凑约束投影；API 必须保留状态码、幂等/重放请求响应头与请求/响应/错误字段；FEAT 必须保留任务范围 AC/FR 行。允许的去重仅限重复叙述/非约束性说明与无关条目（如 TD 追溯重复 FEAT、已引用 API 时省略 TD 接口清单、已引用 PRD/MOD 时 FEAT 规则映射仅保留规则 ID、前端任务精简 API 长篇编号步骤与非前端 TD/ADR 条目），且 manifest 的 `sections`/`omitted` 必须与实际投影章节在 H2/H3 粒度一致，不得声明已包含实际缺失的章节。覆盖校验按来源锚点核对 AC/FR 规则行、端点、表、页面、UI 状态、必需章节与契约锚点（状态表原文/摘要/重试/beforeunload、API 状态码与幂等头/字段、DB DDL/索引/回滚、TD 安全与数据约束、FEAT AC/FR 行），缺失或 manifest 与实际不符照常报 `TASK-CONTEXT-INCOMPLETE`。
- `covers_ac` 缺失时按同目录 `task-list.md`、TASK 正文 AC 区间、所属 FEAT 全部 AC 依次回退；`covers_ac` 非法或在所属上游不存在、以及任务必需 AC/FR/规则/端点/表/UI 状态未收入时，`docpack build|refresh|verify` 与 `lint` 报 `TASK-CONTEXT-INCOMPLETE`（P0/exit 1）。上游文档变更（含仅排除章节变化）与手改 §3 由 `TASK-SLICE-SET-MATCH` 拦截，必须 `docpack refresh` 恢复；禁止手改生成区。存量 TASK 无 `slice_focus` 保持旧全量切片格式不变。
- 上述 compact 上下文只影响 §3 生成内容，不改变 `.sdlc/plans/` 实现计划契约：`task-plan/v1` 字段、`.sdlc/active-task.json`、计划/代码/JUnit 证据绑定与 G5 的 `TASK-PLAN-*`/`G5-EVIDENCE-STALE`/`TASK-SCOPE-DIFF` 校验口径不变。模板中 `context` 仅为提示说明（记录任务包/`covers_ac`/验证方式），G5 校验忽略未约定字段；如人类确认的计划需要更新，仍按第 2/4 节与 G5 证据哈希约定重新确认并重跑审查。
