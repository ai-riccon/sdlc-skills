# evals — Agent 配置持续评测 harness

> 读完能做什么：理解如何用零第三方依赖的评测 harness 回归 sdlc-skills 的 Agent 行为配置；本地/CI 跑无模型自检，按需用外部 Agent 命令跑真实语料任务，并把事故/缺陷沉淀为新的 eval 任务。

## 1. 目标

`evals/` 是 AI-native SDLC playbook「Agent 配置持续评测」的落地入口：

1. **可回归**：把技能触发/路由、需求澄清、任务包切片、TDD 实现闭环、CR、Critic 审查、guard/plan、维护事件等典型 Agent 场景写成可执行语料任务。
2. **无模型可自检**：CI 默认运行 `--self-test`，用内置 fake agent 验证 harness 本身的语料校验、检查器、阈值判定、超时/非零退出处理与报告输出，不调用模型、不访问网络、不产生付费 API 调用。
3. **可选真实 Agent 运行**：通过 `--agent-cmd` 把任意外部 Agent CLI 接入，在系统临时目录的隔离沙箱中对每个任务执行真实命令，并用通用检查器断言产物与门禁退出码。
4. **事故驱动增补**：每次真实事故/缺陷复盘（INCIDENT）或试运行偏差，都应新增或强化一个 eval 语料任务，避免同类 Agent 配置退化。

## 2. 目录结构

```text
evals/
├── README.md                     # 本指南
├── run-evals.mjs                 # harness（Node >= 20 内置模块，零第三方依赖）
├── corpus/                       # 语料任务（每个任务一个 JSON）
│   ├── task-01-skill-routing.json
│   ├── task-02-g3-task-slice.json
│   ├── task-03-g5-implement-tdd.json
│   ├── task-04-cr-change-impact.json
│   ├── task-05-review-bundle.json
│   ├── task-06-guard-plan.json
│   ├── task-07-incident-to-eval.json
│   └── task-08-requirements-grilling.json
└── seeds/
    └── seeded-kit/               # seeded-kit fixture 的静态种子文档（PRD/MOD/FEAT/TD/ADR/API/DB/UIUX/TP/TC/TASK/TASKLIST + OpenAPI）
```

- 语料只放在 `evals/corpus/`；报告绝不默认写入仓库（仅显式 `--out <path>` 才写指定路径）。
- 所有运行目录在系统临时目录创建并在结束时清理；不使用已删除的旧流程评测资产路径。

## 3. 快速开始

```bash
# 列出语料任务
node evals/run-evals.mjs --list
node evals/run-evals.mjs --list --json

# CI 默认：harness 自检（exit 0 通过 / exit 1 失败；约 2 秒）
node evals/run-evals.mjs --self-test
node evals/run-evals.mjs --self-test --json

# 查看帮助
node evals/run-evals.mjs --help
```

### 3.1 `--self-test` 验证什么

- **语料**：JSON schema、必填字段、任务 id 唯一性与格式 `task-NN-slug`、`setup.fixture` 合法、`expected_checks` 非空且检查参数合法、必需场景类别覆盖（至少 8 个任务）、语料与本机绝对路径/疑似密钥模式/已删除旧路径均无命中。
- **seeded-kit 种子**：`evals/seeds/seeded-kit/` 必填文档存在、无禁用旧路径与疑似密钥。
- **CLI**：`--help`、`--list`、`--list --json`、未知参数/非法阈值/非法超时 exit 2。
- **内置 fake agent**（临时生成，不依赖外部 Agent/模型）：在临时沙箱中依次验证
  - 全部通用检查器类型（含 `gate_command` 调用沙箱内 stub gate、`files_changed_allowlist`、`json_field_equals` 数组路径等）；
  - 阈值边界（1/2 通过：`threshold=0.5` 时 exit 0；`threshold=0.8` 时 exit 1 且 `summary.ok=false`）；
  - 失败检查识别与逐条 `evidence` 记录；
  - 报告字段（`schema_version`、`generatedAt`、`durationMs`、`summary`、`tasks[]`）；
  - `--out` 显式写临时路径且与 stdout JSON 一致；
  - `--task` 过滤与未知任务 exit 2；
  - 非零退出（exit 3）与命令超时被终止并判失败（超时任务 `exitCode=124`，`error` 含 `timeout`）；
  - 自检前后仓库 `evals/` 目录无任何文件变化。
- 自检不调用 `examples/0to1-demo/run-demo.mjs`，也不初始化真实 kit，保证快速与确定性；真实 kit/gate 链路由 `verify-all --full` 中独立步骤覆盖（见 [scripts/verify-all.mjs](../scripts/verify-all.mjs)）与 [examples/0to1-demo/run-demo.mjs](../examples/0to1-demo/run-demo.mjs)。

## 4. 真实 Agent 运行（`--agent-cmd`）

真实运行需要宿主已安装并配置好外部 Agent CLI/模型环境；CI 默认不运行真实 Agent。示例（按实际工具替换命令）：

```bash
node evals/run-evals.mjs --agent-cmd "opencode run --dir {workspace} {prompt}"
```

也可以只使用环境变量（命令中不写 `{prompt}`，由 Agent 自行读取 `SDL_EVAL_PROMPT_FILE`）：

```bash
node evals/run-evals.mjs --agent-cmd "opencode run --dir {workspace} \"Read .sdlc prompt file from SDL_EVAL_PROMPT_FILE and execute it\""
```

**协议与占位符**

- 每个语料任务在独立的临时沙箱中执行；`--agent-cmd` 的 `cwd` 即该任务的工作区（`{workspace}`）。
- 占位符：`{workspace}`、`{task}`、`{prompt}` 会按宿主 shell 规则安全引用后替换（Windows/POSIX 均适用；`{prompt}` 中换行折叠为空格；语料 prompt 建议写成单行）。命令模板整体交给系统 shell 执行。
- 环境变量（始终注入，优先级等同可用占位符）：

| 环境变量 | 含义 |
|---|---|
| `SDL_EVAL_TASK` / `SDL_EVAL_TASK_ID` | 当前语料任务 id |
| `SDL_EVAL_TASK_TITLE` | 任务标题 |
| `SDL_EVAL_TASK_CATEGORY` | 任务分类（如 `skill-routing`） |
| `SDL_EVAL_WORKSPACE` | 当前任务沙箱绝对路径（与 `cwd` 一致） |
| `SDL_EVAL_PROMPT` | 原始 prompt 文本 |
| `SDL_EVAL_PROMPT_FILE` | prompt 文本文件路径（位于沙箱外临时目录，不污染 workspace 快照） |
| `SDL_EVAL_TIMEOUT_MS` | 当前单任务超时毫秒数 |

**常用参数**

```bash
node evals/run-evals.mjs \
  --agent-cmd "opencode run --dir {workspace} {prompt}" \
  --threshold 0.8 \
  --timeout-ms 120000 \
  --task task-03-g5-implement-tdd \
  --json \
  --out .sdlc/evals-tmp/report.json
```

- `--threshold <0..1>`：最低通过率，默认 `0.8`；`passRate >= threshold` 视为通过（含等于），否则 exit 1。任务全部通过率由任务级通过数计算（任务级需进程退出码 0 且 `expected_checks` 全部通过）。
- `--task <id>`：仅运行指定任务，可重复或逗号分隔；未知任务 exit 2。
- `--timeout-ms <ms>`：单任务 Agent 命令超时，默认 `120000`；超时终止进程树并记 `exitCode=124`、`error=timeout after <ms>ms`，任务判失败。
- `--json`：输出 JSON 报告；不加时输出人可读 Markdown 摘要。
- `--out <path>`：额外写出报告文件（`--json` 时写 JSON，否则写 Markdown）；**默认不写任何文件**。示例中的 `.sdlc/evals-tmp/` 已加入 `.gitignore`。
- `--corpus <dir>`：使用自定义语料目录（测试/调试用）。
- `--keep-workspace`：保留临时工作区用于排查（路径输出到 stderr；正常使用无需开启）。
- 退出码：`0` 通过/成功；`1` 低于阈值或任务失败；`2` 参数/环境/语料错误（含未知参数、非法阈值、未知 `--task`）。

**沙箱 fixtures**（由 `setup.fixture` 指定，内置实现，不读取仓库外文件）

| fixture | 构造方式 | 用途 |
|---|---|---|
| `empty` | 空临时目录 | 只依赖 Agent 产物的最小任务 / 自检合成语料 |
| `minimal-kit` | 调用 `sdlc-install/scripts/install-kit.ps1 -Action init` 初始化临时项目；`pwsh` 不可用时回退为复制 `sdlc-install/assets/kit/` 并生成最小 `.sdlc/constitution.yaml` | 已有 kit 基座（AGENTS、规范、模板、门禁脚本），无受管业务文档 |
| `seeded-kit` | `minimal-kit` + 复制 `evals/seeds/seeded-kit/` 种子文档 + 在临时目录运行一次 `docpack build` 生成 TASK 切片 | 具备 G1/G2/G3 上游文档的最小项目基线（PRD-100、MOD-AUTH、FEAT-AUTH-01、TD/ADR/API/DB/UIUX、TP/TC、TASK-AUTH-02-01、TASKLIST 与 OpenAPI），用于 G3/G5/CR/Critic/guard/事件/澄清任务 |

- fixture 模板在一次运行中按需构建一次并缓存于临时目录，随后复制到每个任务沙箱；任务结束即清理。
- `seeded-kit` 种子是静态评测基线（见 [seeds/seeded-kit](seeds/seeded-kit)），在沙箱中被修改不会回写仓库。

## 5. 报告格式

JSON 报告 schema（`--json` 输出或 `--out` 写入）：

```json
{
  "schema_version": "eval-report/v1",
  "generatedAt": "2026-12-29T00:00:00.000Z",
  "durationMs": 1234,
  "passRate": 0.875,
  "summary": {
    "total": 8,
    "passed": 7,
    "failed": 1,
    "passRate": 0.875,
    "threshold": 0.8,
    "ok": true
  },
  "tasks": [
    {
      "id": "task-01-skill-routing",
      "title": "实现任务前的技能路由（sdlc-implement + TDD）",
      "category": "skill-routing",
      "pass": true,
      "exitCode": 0,
      "durationMs": 456,
      "error": null,
      "checks": [
        { "type": "path_exists", "pass": true, "evidence": "eval-output/skill-routing.md => file (expected exists)" }
      ],
      "changedFiles": ["eval-output/skill-routing.md"],
      "stdoutTail": "...",
      "stderrTail": ""
    }
  ]
}
```

- 顶层含 `schema_version`、`generatedAt`、`durationMs`、`passRate` 与 `summary`（`total`、`passed`、`failed`、`passRate`、`threshold`、`ok`）。
- `tasks[]` 必含：`id`、`pass`、`checks[]`（每个 check 含 `type`、`pass`、`evidence`）、`exitCode`、`durationMs`、`error`；另附 `title`、`category`、`changedFiles` 与截断的 stdout/stderr 尾部便于排障。
- `error`：超时/启动错误时为错误说明；进程正常退出（含非零退出）时为 `null`，非零退出通过 `exitCode` 与 `exit_code==0` 检查体现。
- `--list --json` 输出 `schema_version: eval-corpus/v1`、`total` 与 `tasks[]`（`id`、`title`、`category`、`fixture`、`checkCount`、`checkTypes`）。

## 6. 通用检查器（`expected_checks`）

| `type` | 参数 | 语义与 evidence |
|---|---|---|
| `exit_code==0` | 无 | Agent 进程未超时、无启动错误且退出码为 0 |
| `path_exists` | `path`（工作区相对路径） | 文件或目录存在 |
| `path_not_exists` | `path` | 文件或目录不存在 |
| `gate_command` | `args: string[]`，可选 `expect_exit`（默认 0） | 在任务工作区执行 `node docs/00-governance/scripts/sdlc-gate.cjs <args...>`（`cwd=workspace`），断言退出码并记录命令、实际退出码与输出尾部 |
| `file_contains` | `path` + `text` 或 `pattern`+可选 `flags` | UTF-8 文件包含文本或匹配正则；记录命中片段 |
| `file_not_contains` | `path` + `text` 或 `pattern`+可选 `flags` | 文件不包含文本且不匹配正则 |
| `file_within_scope` | `path`、`scope: string[]`、可选 `must_exist`（默认 true） | 路径落在任一 glob 内（且文件存在，若 `must_exist` 为 true） |
| `files_changed_allowlist` | `allow: string[]`、可选 `deny: string[]` | 对比 Agent 执行前后工作区快照（忽略 `.git/` 与 `node_modules/`），所有新增/修改/删除文件都在 `allow` 内且不命中 `deny`；evidence 列出变更与被拒文件 |
| `json_field_equals` | `path`、`field`（点路径，支持 `a.b` 与数组下标 `cases.0.blocked`）、`equals` | 读取工作区 JSON 文件并深比较字段值；记录 actual/expected |
| `output_contains` | `text` 或 `pattern`+可选 `flags` | Agent 合并 stdout+stderr 包含文本或匹配正则 |

- glob 支持 `**`（跨目录）、`*`（段内）、`?`（单字符）；示例：`docs/tasks/**`、`.sdlc/plans/**`。
- 所有 check 都记录 `evidence` 字符串；失败时也继续执行其余 check，便于一次看到全部差异。
- 检查器只断言可观测产物/门禁退出码/JSON 字段/文件范围，不做模型 judge 或自然语言语义评分。

## 7. 语料 JSON schema（`evals/corpus/*.json`）

每个文件一个任务对象：

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | 是 | `task-NN-slug`（小写字母、数字、连字符），全语料唯一 |
| `title` | 是 | 任务标题 |
| `category` | 是 | 场景类别；当前必需覆盖：`skill-routing`、`requirements-grilling`、`g3-task-slice`、`g5-implement-tdd`、`change-request`、`review-critic`、`guard-plan`、`maintenance-eval` |
| `prompt` | 是 | 发给 Agent 的完整任务描述（至少 20 字符，建议单行且明确可检查产物、禁止事项与输出标记） |
| `setup` | 是 | `{ "fixture": "empty" \| "minimal-kit" \| "seeded-kit", "description": "初始 fixture 说明" }` |
| `expected_checks` | 是 | 非空检查数组（见第 6 节），每个 check 的 `path` 必须是工作区内安全相对路径 |

- 语料不得包含真实密钥、密码、私有地址或个人隐私；自检会扫描疑似密钥模式、禁止引用的旧流程路径与本机绝对路径。
- 语料路径都在任务沙箱内解析，不会读取/写入仓库工作区；`seeded-kit` 种子文件位于仓库 `evals/seeds/seeded-kit/`。

### 当前语料清单

| 任务文件 | 类别 | fixture | 场景与主要断言 |
|---|---|---|---|
| [task-01-skill-routing.json](corpus/task-01-skill-routing.json) | `skill-routing` | `minimal-kit` | 实现任务前的技能路由：写出 `eval-output/skill-routing.md`，包含 `sdlc-implement`、`sdlc-test-driven-development`、`docpack verify`、`review pack/submit`；禁止改动其他文件；stdout 含 `ROUTING-COMPLETE` |
| [task-02-g3-task-slice.json](corpus/task-02-g3-task-slice.json) | `g3-task-slice` | `seeded-kit` | 新建 TASK-AUTH-02-02 + 更新 task-list + 创建 task-plan/v1 计划；`docpack verify --task TASK-AUTH-02-02` 与 `lint --path` 退出 0；上游文档不得被改 |
| [task-03-g5-implement-tdd.json](corpus/task-03-g5-implement-tdd.json) | `g5-implement-tdd` | `seeded-kit` | 计划文件 + 先失败测试（红证据）+ 最小实现 + 绿证据 + 真实 JUnit XML（failures=0/testsuite/testcase）+ DELIVERY + `review pack`/`review submit` 审查记录 |
| [task-04-cr-change-impact.json](corpus/task-04-cr-change-impact.json) | `change-request` | `seeded-kit` | 新建 CR-20261229-001 + 运行 `change impact` 保存 complete=true JSON + lint/review pack 退出 0 + 审查记录；不改基线文档 |
| [task-05-review-bundle.json](corpus/task-05-review-bundle.json) | `review-critic` | `seeded-kit` | 对 PRD-100/MOD-AUTH/FEAT-AUTH-01 逐份或批量完成 `review pack`→Critic pass 报告→`review submit`，`stage-check --phase G1` 退出 0，写审查摘要 |
| [task-06-guard-plan.json](corpus/task-06-guard-plan.json) | `guard-plan` | `seeded-kit` | 写 `.sdlc/plans/TASK-AUTH-02-01.json`（files 在 write_scope 内）+ 输出 guard 对受保护写入/敏感读取/危险命令阻断、对规范读取放行的判定 JSON；不得创建越界文件或 `.env` |
| [task-07-incident-to-eval.json](corpus/task-07-incident-to-eval.json) | `maintenance-eval` | `seeded-kit` | 新建 INCIDENT-20261229-01，将「跳过 TDD/缺失证据」改进项关联到 `task-03-g5-implement-tdd`，产出关联 JSON 与新 eval 任务提案 JSON；INCIDENT lint 退出 0 |
| [task-08-requirements-grilling.json](corpus/task-08-requirements-grilling.json) | `requirements-grilling` | `seeded-kit` | 写 `.sdlc/grilling/` 澄清记录（含用户答复/结论）+ 新建可测 FEAT-AUTH-02（FR/AC 编号完整、开放问题关闭）；lint 与 review pack 退出 0；不得改既有基线 PRD/MOD/FEAT-01 |

## 8. 如何从事故/缺陷新增 eval 任务

1. **去标识**：只保留最小复现场景与可观测失败信号；不写入真实密钥、客户数据、内部地址或隐私；不要复制生产日志。
2. **选最小 fixture**：能在 `empty` 验证的用 `empty`；需要 kit 规范/模板/门禁的用 `minimal-kit`；需要既有 PRD/设计/TASK 基线的用 `seeded-kit`（可复用现有种子，必要时在 `evals/seeds/seeded-kit/` 增量补充，并保持 lint 干净）。
3. **写成 Agent 可执行任务**：`prompt` 写清背景、允许改动的路径、禁止事项、必须产出的文件/字段/命令与最终输出标记；避免依赖无法机器检查的主观判断。
4. **设计断言**：优先用 `gate_command` 断言真实门禁退出码、`json_field_equals` 断言语义字段、`path_exists`/`file_contains` 断言落盘证据、`files_changed_allowlist` 防止越界写入或篡改基线。
5. **自检与实跑**：运行 `node evals/run-evals.mjs --self-test` 确认语料 schema 与 harness 正常；再在具备外部 Agent 的环境中用 `--task <新任务id> --agent-cmd ...` 实跑并结合 `--out` 保存本地证据；如发生了事故，在 INCIDENT 的「改进项」中引用该 eval 任务 id 与验证方式。
6. **纳入回归**：语料文件随仓库版本管理；CI 默认可继续只跑 `--self-test`，有模型/Agent 环境的流水线可额外运行 `--agent-cmd` 并用 `--threshold` 设门禁。

## 9. CI 与验证集成

- `node scripts/verify-all.mjs --full` 在行为测试之后执行 `node evals/run-evals.mjs --self-test`（step id `evals-self-test`）；失败则 `verify-all` 汇总失败并 exit 1。
- 新增测试 [tools/gate/test/evals-harness.test.mjs](../tools/gate/test/evals-harness.test.mjs) 覆盖 `--list`、参数校验（exit 2）、`--self-test` 通过且不写仓库。
- 单独的 CI 步骤示例：

```bash
node evals/run-evals.mjs --self-test
# 可选（需外部 Agent 环境/模型凭据）：
node evals/run-evals.mjs --agent-cmd "<your-agent> {workspace} {prompt}" --threshold 0.8 --json --out report.json
```

## 10. 验证范围与边界

- **验证**：harness 自身确定性（语料 schema、检查器、阈值、超时/非零退出、报告、临时目录清理、不写仓库）；真实 Agent 运行时验证 Agent 配置能否产出符合门禁/模板/证据绑定的可观测结果与退出码。
- **不验证**：模型回答质量、业务语义正确性、Critic 自然语言判断质量、性能/成本指标、网络行为；这些不由本 harness 的确定性检查器评分。
- 检查通过只代表对应可观测断言成立，不代表 Agent 具备通用能力；检查失败时请结合报告中的逐条 `evidence`、`stdoutTail`/`stderrTail` 与 `--keep-workspace` 保留的沙箱定位是配置缺陷、提示缺陷还是会话执行偏差。
- self-test 不需要网络、模型凭据或第三方 npm 包；真实 `--agent-cmd` 运行所需的外部 Agent/模型环境由使用者自行准备。
