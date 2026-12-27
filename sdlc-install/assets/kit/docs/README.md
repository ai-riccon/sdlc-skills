# 项目文档目录

本目录是项目研发文档的默认存放位置与唯一事实源，与代码同版本管理。文档由对应 `sdlc-*` 技能按模板起草，并通过 `sdlc-gate` 结果正确性门禁与自动独立 Critic 审查。

## 目录布局

```text
<repo>/
├── AGENTS.md                          # Agent 入口（托管块 + 项目自定义块）
├── README.md                          # 仓库说明
├── contracts/                         # 契约只读副本（随 kit 替换）
├── .sdlc/
│   ├── constitution.yaml              # 项目原则与安全红线
│   └── evidence/                      # JUnit 与验证证据归档
└── docs/
    ├── README.md                      # 本文件
    ├── standards/                     # 17 份工程规范 + AGENTS.md 选读索引
    ├── 00-governance/
    │   ├── traceability-matrix.md     # 追溯矩阵（活文档，升级不覆盖）
    │   ├── templates/                 # 21 类模板与模板索引（生成物，禁止手改）
    │   ├── scripts/sdlc-gate.cjs      # 结果正确性门禁（禁止手改）
    │   ├── changes/                   # 变更请求 CR
    │   └── reviews/                   # 审查记录与审查报告
    ├── requirements/                  # PRD（总纲）、MOD（模块）、FEAT（特性）
    ├── design/                        # TD、ADR、API+OpenAPI、DB、UIUX
    ├── tasks/                         # TASK 任务包、DELIVERY 交付说明
    ├── testing/                       # TP、TC、TR、BUG
    ├── project/                       # ITER、RELEASE
    └── operations/                    # RUNBOOK、INCIDENT、SECURITY
```

## 21 类交付物入口

| 类型 | 模板（`00-governance/templates/`） | 默认目录与文件名规则 | 关键必填字段 |
|---|---|---|---|
| PRD | `requirement-outline-template.md` | `requirements/`，`prd-NNN-<slug>.md` | — |
| MOD | `module-requirement-template.md` | `requirements/`，`<domain>-mod.md` | 所属总纲 |
| FEAT | `feature-card-template.md` | `requirements/`，`<domain>-feat-NN-<slug>.md` | 所属模块 |
| TD | `technical-design-template.md` | `design/`，`<domain>-td-NNN-<slug>.md` | 对应需求 |
| ADR | `adr-template.md` | `design/`，`<domain>-adr-NNNN-<slug>.md` | 所属模块、关联技术方案 |
| API | `api-doc-template.md` | `design/`，`<domain>-api-NNN-<slug>.md` + 同目录 `.openapi.yaml` | 关联接口项、所属技术方案 |
| DB | `db-design-template.md` | `design/`，`<domain>-db-NNN-<slug>.md` | 所属技术方案 |
| UIUX | `uiux-spec-template.md` | `design/`，`<domain>-uiux-NNN-<slug>.md` | 对应需求、对应特性 |
| TASK | `task-pack-template.md` | `tasks/`，`<domain>-task-NN-NN-<slug>.md` | 所属特性、所属模块 |
| DELIVERY | `delivery-note-template.md` | `tasks/`，`<domain>-task-NN-NN-delivery.md` | 任务包、提交范围 |
| TP | `test-plan-template.md` | `testing/`，`<domain>-tp-NNN-<slug>.md` | 对应需求、被测版本 |
| TC | `test-case-template.md` | `testing/`，`<domain>-test-cases.md` | 特性、被测版本 |
| TR | `test-report-template.md` | `testing/`，`<domain>-tr-v<X.Y>.md` | 被测版本 |
| BUG | `bug-registry-template.md` | `testing/`，`<domain>-bugs.md` | 适用域 |
| ITER | `iteration-plan-template.md` | `project/`，`<slug>-iteration-plan.md` | 迭代编号 |
| RELEASE | `release-plan-template.md` | `project/`，`<version>-release-plan.md` | 版本号 |
| RUNBOOK | `ops-runbook-template.md` | `operations/`，`ops-runbook.md` | — |
| INCIDENT | `incident-review-template.md` | `operations/`，`<domain>-inc-YYYYMMDD-NN-<slug>.md` | 故障编号 |
| SECURITY | `security-incident-template.md` | `operations/`，`<domain>-sec-YYYYMMDD-NN-<slug>.md` | 事件编号 |
| CR | `change-request-template.md` | `00-governance/changes/`，`cr-YYYYMMDD-NNN-<slug>.md` | 目标文档、目标章节、提出时间 |
| REVIEW | `review-report-template.md` | `00-governance/reviews/`，`review-YYYYMMDD-NNN-<slug>.md` | 目标文档 |

不涉及的文档类型不创建空文档；追溯矩阵对应检查项填写 `不适用` 并写明理由。规范示例落位与模板索引以 `00-governance/templates/README.md` 为准。

## 文档约定

- 命名：文件名小写英文与连字符；`code` 与文件名一致（适用类型）；`template_version: v4.0`；不写流程性字段。
- 结构：H2 标题与顺序、表头与模板一致；禁止占位符、全 `—` 空表与模板指引句残留。
- 编号：编号一经分配不复用、不改号；跨文档引用使用对方编号写入契约声明的字段与关系表。
- 需求侧（PRD/MOD/FEAT）禁止出现表名、字段、接口路径、协议、服务、缓存、中间件等实现细节。
- 变更自上而下：下游不得反向修改上游；上游变化后用 `docpack build|refresh` 刷新 TASK 生成区并复检。
- 归档：废弃文档保留原路径与变更记录（或移入 `docs/.archive/` 并记录替代者），不删除受管文档。
- 开放问题：开放问题表须写明问题、影响、期限、结论与状态；状态填 `已关闭`/`已解决`/`已确认`/`不适用` 等明确关闭值且结论非空。存在未关闭行时 `stage-check` 以 `STAGE-OPEN-QUESTIONS` 阻断，不得交付或进入下一阶段；须先经 `sdlc-grilling` 向用户澄清并回填。

## 门禁与验证

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <文档路径>
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G1
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <文档路径>
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <文档路径> --report <critic-report.json>
```

文档以通过结果正确性门禁与独立 Critic 复检为可用标准；未实际执行的检查不得写成通过。完整命令与退出码见技能包 `docs/user-guide/cli-reference.md`。
