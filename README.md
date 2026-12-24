# sdlc-skills

面向研发团队各角色的 SDLC 技能包：覆盖需求澄清、PRD/MOD/FEAT、技术设计（TD/ADR）、API/OpenAPI、数据库、UIUX、任务包拆解、编码/TDD、测试执行、发布、运维与变更治理。

**当前版本**：pack **`2.0.0`** ｜ kit **`2.0.0`** ｜ 模板契约 **`v2.0`**（版本单一事实源：`contracts/meta.json` 与 `manifest.yaml`）。

v2.0.0 的核心变化是从“文档模板 + 脚本各自为政 + 长提示词自觉执行”升级为**契约单一源 + 确定性门禁引擎 + 上下文装配 + 隔离评审签发 + 四层测试验证**：

- **契约单一源与 CodeGen**：`contracts/` 定义文档类型、章节、表列、编号正则、状态机、38 条机器规则（**30 P0 + 8 P1**）、6 个语义 Rubric、API/DB/UIUX/角色/安全契约；CodeGen 统一生成 **59 个产物**（21 份 `.md` 模板、OpenAPI 骨架、API 边界类型模板、规范补丁块、错误码表、16 份 `SKILL.md` 等），`--check` 保证零漂移。
- **TypeScript 门禁引擎（单文件自包含 bundle）**：所有检查逻辑只实现一次在 `sdlc-gate.cjs`；项目内不再维护两套 PowerShell 检查逻辑，7 个旧 `.ps1` 脚本仅作兼容薄包装转发参数与退出码。
- **技能瘦身与规则卡片上下文装配**：16 个技能的 `SKILL.md` 全部由契约生成且每个 **< 6 KB**，只保留职责边界、契约入口、硬约束摘要与门禁命令；写作时通过 `context build` 按需注入 P0 语义规则卡片（100% 覆盖）与上游切片。
- **隔离评审与真人签发**：Critic 只读剥离自辩段后的评审包，`review-submit` 按 Schema/哈希/原子 item 重算结论并生成评审报告，最终只能由 `.sdlc/owners.yaml` 登记的非起草人执行 `approve` 七步签发为 `effective`。
- **四层测试与供应链审计**：L1 契约测试、L2 38 规则正反例电池、L3 端到端全流程测试、L4 变异测试（当前基线 **149/149 = 100%**，P0 **117/117 = 100%**），加隔离 Critic Golden 数据集、安装/升级黑盒测试、供应链脚本与 GitHub/GitLab CI。

---

## 1. 运行环境要求

- **Node.js >= 20**（`contracts/meta.json` 的 `minNodeMajor: 20`；门禁 bundle 运行与自包含检查都依赖 Node）。
- **安装/升级脚本与仓库开发脚本**：必须使用 **PowerShell 7+（`pwsh`）**（`install.ps1`、`install-kit.ps1`、`verify-kit.ps1` 首行均声明 `#requires -Version 7.0`）。
- **项目内 7 个门禁薄包装 `.ps1`**：声明 `#requires -Version 5.1`，兼容 Windows PowerShell 5.1 与 `pwsh` 7（内部调用 `node`）。
- 下游项目需为 Git 仓库（部分增量命令如 `check-diff` 使用 git；`exec` 分支门禁读取 `--branch` 或当前分支）。

## 2. 快速开始

### 2.1 安装技能包

在 `sdlc-skills` 仓库根目录执行（请用 `pwsh`）：

```powershell
# 1. 安装到指定技能目录（不指定 -Target 时默认为 $HOME/.agents/skills）
pwsh -NoProfile -File ./install.ps1 -Target <你的Agent技能目录>

# 2. 只读检查安装一致性（不修改文件；有漂移/不一致，或目标目录缺失/为空退出 1，一致退出 0）
pwsh -NoProfile -File ./install.ps1 -Target <你的Agent技能目录> -Check
```

`install.ps1` 行为与参数：

- 参数仅三个：`-Target <目录>`、`-Check`、`-Force`。
- 目标目录已存在同名技能且内容不同、未加 `-Force`：**退出 1 且不覆盖**；加 `-Force` 时先把旧技能目录备份到 `<Target>/.sdlc-backup/<时间戳>/<技能名>/` 再覆盖安装。
- `-Check` 遇到目标目录缺失或为空直接按差异处理并 **退出 1**（不再假绿）；发现任何缺失/内容不一致/未退休本包旧目录均退出 1。
- 安装后写入 `<Target>/.sdlc-skills-install.json`，记录 `packVersion` / `kitVersion` / `templateVersion`、安装时间与各技能哈希，供版本锁与漂移核验。
- 用 `-Target` 指定自定义目录时不会写全局 `~/.sdlc-skills`。
- **旧无前缀技能目录安全退休**：自 2.0.0 起 `grilling`、`test-driven-development` 正式改名为 `sdlc-grilling`、`sdlc-test-driven-development`。`install.ps1` 安装时只退休**本包安装过且哈希未改动**的旧目录（按清单哈希核对后移入 `<Target>/.sdlc-backup/<时间戳>/retired/`）；第三方同名技能或被你本地修改过的目录**绝不自动删除/移动**。`-Check` 发现尚未退休的本包旧目录会输出 `[LEGACY]` 并返回退出码 `1`，提示执行一次 `install.ps1 -Target ... -Force` 完成退休。若暂不退休或外部工具仍传旧名，`context build --skill grilling` / `--skill test-driven-development` 也会经 `LEGACY_SKILL_ALIASES` 自动映射为新技能且输出完全一致。

### 2.2 在目标项目初始化 kit

```powershell
# 首次初始化（在目标项目目录或指定 -ProjectRoot）
pwsh -NoProfile -File <技能目录>/sdlc-install/scripts/install-kit.ps1 -Action init -ProjectRoot <项目根>

# 检查项目 kit 是否与已安装技能包一致（漂移退出 1）
pwsh -NoProfile -File <技能目录>/sdlc-install/scripts/install-kit.ps1 -Action check -ProjectRoot <项目根>
```

`install-kit.ps1` 参数：`[-Action init|upgrade|check]`（默认 `check`，也支持位置参数如 `...install-kit.ps1 init`）、`-ProjectRoot`（默认当前目录）、`-BackupConflicts`、`-ApplyMigration`、`-Json`。

- `init` 只把 **`replace` 类**同名不同内容文件视为冲突：不加 `-BackupConflicts` 直接 **exit 2 且零写盘**；加 `-BackupConflicts` 才备份并覆盖 replace 冲突文件。`managed`（`AGENTS.md`）始终合并 `SDLC-KIT:MANAGED` 托管块并保留本地内容，`living` 永不覆盖，`seed` 保留本地文件（均不会因 `init` 被覆盖）。

### 2.3 配置真人签发白名单与角色词典

安装 kit 不会替你生成签发人（Agent 绝不自动补人、绝不代签）。由项目负责人手工创建：

1. **`.sdlc/owners.yaml`**（签发人白名单，必填项：`owners` 列表，每项含 `id`、`name`）：

   ```yaml
   owners:
     - id: wangfang
       name: 王芳
     - id: licong
       name: 李聪
   ```

   - `approve --signer <姓名或id>` 只接受该文件中登记的自然人，且 `id`/`name` 不能是角色代号（正则 `^(TO|R\d{1,2}|[A-Z]{1,5})$`）、不能等于文档 `author`（禁止自签）。

2. **`.sdlc/roles.yaml`**（可选，额外业务角色词典）：

   ```yaml
   roles:
     - 门店运营专员
     - name: 渠道管理员
   ```

   - `roles` 元素既支持字符串，也支持 `{ name: ... }` 对象。
   - **角色词典契约**（`contracts/roles/roles.json`）：项目 `.sdlc/roles.yaml` ∪ MOD 文档 §5 用户角色表 ∪ MOD §11 权限矩阵「角色」列取值（剔除角色代号与表头）。`builtinRoles` 默认为空，**绝不预置“超级管理员”**；如果某个 FEAT 引用了“超级管理员”而它的上游 MOD 未登记该角色，`SEM-ROLE-REGISTRY` 会报错；若 MOD 已登记，则不报错。

---

## 3. 16 个技能一览

所有 16 个 `SKILL.md` 由 `contracts/` 经 CodeGen 生成（版本号 `2.0.0`，单个文件 `< 6144` 字节），包含统一的 5 节结构：触发边界、角色与上下游边界、上下文装配入口、产出契约与硬约束、门禁与评审签发。

| 技能名 | 主要职责 | 主要产出/管理对象 |
|---|---|---|
| `sdlc-grilling` | 需求模糊时的对抗式访谈澄清（只提问与暴露矛盾，不代写正式规格） | 访谈结论（移交需求技能） |
| `sdlc-to-requirements` | 需求三件套编写，需求层禁技术细节 | PRD / MOD / FEAT |
| `sdlc-to-tech-design` | 技术方案与架构决策记录，登记 IF 接口项 | TD / ADR |
| `sdlc-to-api` | API 文档与 OpenAPI 3.1 契约，信封/幂等/六位错误码一致 | API（及 `.openapi.yaml`） |
| `sdlc-to-database` | MySQL 数据库设计、精度与逻辑删除唯一索引方案 | DB |
| `sdlc-to-uiux` | 界面信息架构与强制 10 状态规格 | UIUX |
| `sdlc-to-tasks` | 原子任务包拆解、`write_scope` 与切片生成区构建 | TASK |
| `sdlc-implement` | 按任务包编码、分支/CR/范围守卫与交付说明 | 代码实现 + DELIVERY |
| `sdlc-test-driven-development` | 红-绿-重构 TDD，用例绑定 AC 并产出真实 JUnit XML | 测试代码与 JUnit 证据（另保留参考文件 `writing-good-tests.md`） |
| `sdlc-to-testing` | 测试计划与用例设计，绑定 FR/AC/IF | TP / TC |
| `sdlc-test-execution` | 测试执行报告与缺陷归因回流（逃逸三字段与 48h 回流） | TR / BUG |
| `sdlc-to-release` | 发布计划与上线准出检查 | RELEASE / ITER |
| `sdlc-to-operations` | 运维手册、故障复盘与安全合规说明 | RUNBOOK / INCIDENT / SECURITY |
| `sdlc-change-request` | 变更申请与结清，控制未结清 CR 阻塞编码 | CR |
| `sdlc-governance` | 追溯矩阵、评审组织、例外治理与质量度量 | 追溯/评审治理与 `metrics` |
| `sdlc-install` | 技能安装、kit 初始化/受控升级与 v2.0 迁移 | 安装/升级执行（不写业务规格） |

21 类受治理文档类型模板位于 kit `docs/00-governance/templates/`，由 `contracts/docs/types.json` 契约驱动。

> **技能命名与全流程用法**：16 个技能目录与技能名**全部带 `sdlc-` 前缀**，避免与你的环境里同名第三方技能（如通用 `grilling` 或 `test-driven-development`）冲突。每个技能在什么阶段、由谁执行、执行优先级、输入是什么、输出是什么、用哪些脚本，以及 **16 份可直接复制的六要素最佳实践 Prompt**，全部见下一章 **[§4 软件研发全流程使用指南](#4-软件研发全流程使用指南阶段执行者优先级输入输出与最佳实践-prompt)**。


## 4. 软件研发全流程使用指南（阶段、执行者、优先级、输入输出与最佳实践 Prompt）

本节是日常使用者（人类角色与 Agent）的主操作手册，回答四个问题：**在软件研发哪个阶段用、由谁执行、执行优先级是什么、输入和输出分别是什么**；并给出：

- **§4.1 阶段地图**：S0–S7 八个阶段的先后依赖、并行关系与准出门禁；
- **§4.2 执行优先级与冲突仲裁**：规则五层优先级、动作时序硬约束与技能转交优先级；
- **§4.3 21 类文档速查**：真实模板、示例路径、编号、`filePattern`、必填字段与生效路径；
- **§4.4 16 个 Skill 分工总表**：每个技能的执行者、执行优先级、输入与输出；
- **§4.5 脚本全景说明**：仓库级脚本、项目内 `sdlc-gate.cjs` 全部 **17 个合法子命令**、7 个薄包装 `.ps1` 的完整说明与典型调用示例；
- **§4.6 16 个 Skill 最佳实践 Prompt**：严格遵循任务说明六要素（`【目标】`、`【范围】`、`【允许执行的操作】`、`【禁止执行的操作】`、`【应读取的规范与上下文】`、`【交付物形式与验收门禁】`），可直接复制后替换业务描述使用。

**阅读与执行前必须知道的 5 条全局约定**：

1. **命名统一**：16 个技能目录与 frontmatter `name` 全部带 `sdlc-` 前缀（含内置改造后的 `sdlc-grilling`、`sdlc-test-driven-development`），避免与第三方同名技能冲突。`context build --skill` 仍兼容旧名 `grilling` / `test-driven-development` 输入（内部经 `LEGACY_SKILL_ALIASES` 自动映射为新名并返回新名），但新写 Prompt 与文档一律用新名。
2. **Agent 不是签发人**：Agent 在技能授权范围内起草 `draft` 文档、写代码与测试、运行只读校验脚本、生成评审包、汇总评审结果；**Agent 不得自行执行 `approve`**，不得手写 `status: effective`、不得代填 `approval`、不得手改头部 `**状态**`/`**文档状态**`/`**评审/确认**`/`**评审模式**` 粗体摘要行。`approve` 只能由 `.sdlc/owners.yaml` 登记的**非起草人**自然人（命令 `--signer`）执行（Owner 把 `id` 或 `name` 传给 `--signer` 均可，推荐传姓名与签名摘要一致）。
3. **示例身份与示例域**：本节示例统一使用 `auth`（卡片）业务域，并假设项目 `.sdlc/owners.yaml` 已按 **§2.3** 登记两名自然人：`王芳`（签发人）与 `李聪`（起草人 `author`）；`.sdlc/roles.yaml` 已按需登记业务角色（角色词典还合并 MOD §5 用户角色表与 MOD §11 `role-matrix` 权限矩阵的角色列）。**实际使用时请替换成你项目 `.sdlc/owners.yaml` 里的真实登记人姓名，并保证 `author ≠ signer`。** 独立 Critic 用 `--reviewer` 与 JSON `reviewer_agent_model` 标注未参与起草的独立模型/会话标识。
4. **优先级栏语义**：本指南表格中的“优先级”指**执行顺序上的硬约束级别**（`P0-阻断` = 前置不满足时下游禁止执行，执行门禁本身就会拦截；`P1-顺序` = 流程先后要求但按条件触发；`P2-按需` = 特定场景触发，非每次必经），同时 §4.2 给出规则内容本身的优先级五层。
5. **命令目录**：不带 `node ...` 绝对路径的项目内命令默认在**已安装 kit 的项目根目录**执行（需 Node ≥ 20，bundle 自包含无需项目 `npm install`）；涉及运行效果与覆盖率的“通过/100 倍”结论必须遵守证据等级与统计诚实规则（见 **§11**）。

### 4.1 全流程阶段地图（S0–S7 先后、并行与准出门禁）

```text
S0 环境与治理基座（sdlc-install + 真人白名单 + 追溯矩阵初始登记）
 │
 ▼
S1 需求澄清与规格 ── [按需 sdlc-grilling] → sdlc-to-requirements(PRD→MOD→FEAT) → approve
 │                                      │
 │          （全程任意阶段触发）          ▼ 所有下游上游必须 effective 才能开工
 │          sdlc-change-request ←──── 上游矛盾/变更诉求
 │          (CR 状态机，优先于编码)        │
 │                                      ▼
 │                        S2 技术方案 sdlc-to-tech-design(TD 登记 IF / ADR) → approve
 │                                      │
 │                 ┌────────────────────┼────────────────────┐  （按领域裁剪并行，不必全做）
 │                 ▼                    ▼                    ▼
 │        S3a 接口 sdlc-to-api   S3b 库表 sdlc-to-database   S3c 界面 sdlc-to-uiux
 │        (API + .openapi.yaml)  (DB，不改表可跳过)          (UIUX，纯后端可跳过)
 │                 └────────────────────┼────────────────────┘
 │                                      ▼ （涉及的 S3 契约全部 approve 生效）
 │                 ┌────────────────────┴─────────────────────┐ （两支可并行）
 │                 ▼                                          ▼
 │        S4a 任务拆解 sdlc-to-tasks                  S4b 测试设计 sdlc-to-testing
 │        (上游 effective → docpack build             (TP 走 approve；TC 走 MR + lint/trace)
 │         → TASK 评审 approve → effective)                   │
 │                 │                                          │
 │                 ▼ （TASK effective + docpack verify + exec preflight 全通过）
 │        S5 编码实现 sdlc-implement + sdlc-test-driven-development
 │        （红→绿→重构循环，写域 write_scope 内，真实 JUnit 证据，DELIVERY）
 │                 │
 │                 ▼ （代码 MR 合入 + lint/trace/exec/check-diff 0 error）
 │        S6 测试执行 sdlc-test-execution（执行 TC → TR + BUG 与逃逸归因）
 │        （TR 须 approve 生效且结论为「通过」；缺陷触发 CR/修复回流）
 │                 │
 │                 ▼
 │        S7 发布与运维 sdlc-to-release(RELEASE/ITER → pre-release) → 上线
 │                 └─→ sdlc-to-operations(RUNBOOK 提前就绪；INCIDENT/SECURITY 事件复盘)

 贯穿全程：sdlc-governance（追溯矩阵 17 项检查、独立评审组织、例外登记 EX-YYYY-NNN、metrics 度量）
```

| 阶段 | 执行优先级与先后关系 | 由谁执行（角色 + Agent + 真人分工） | 输入（前置必须满足的条件） | 核心技能与脚本 | 输出交付物 | 出口准入门禁（进入下一阶段的条件） |
|---|---|---|---|---|---|---|
| **S0 环境与治理基座** | **P0-阻断**：一切业务研发第一步；每次升级技能包/kit 后重跑检查 | R10 项目负责人决策；维护者/真人执行安装脚本；Agent 运行只读检查与登记辅助；真人建 `owners.yaml`/`roles.yaml` | 技能包源码或已安装技能目录、Git 项目目录、真人名单与角色清单 | `sdlc-install`；`install.ps1`、`install-kit.ps1`；`sdlc-governance` 建矩阵基线；`lint` | 项目内 kit 21 模板/脚本/规范/托管块、`.sdlc/owners.yaml`、`.sdlc/roles.yaml`、初始 `traceability-matrix.md` | `install.ps1 -Check` 与 `install-kit.ps1 -Action check` 均 exit 0；`owners.yaml` 非空且非角色代号 |
| **S1 需求澄清与规格** | **P0-阻断**：PRD→MOD→FEAT 逐级生效；`sdlc-grilling` 仅 P2 按需前置 | R1 需求负责人定口径；Agent 用 `sdlc-grilling`/`sdlc-to-requirements` 起草；独立 Critic 评审；非作者真人 `approve` | 业务目标、用户场景、合规约束、用户访谈/原型；澄清阶段可无文档 | `sdlc-grilling`（按需）→ `sdlc-to-requirements`；`context build`、`review-pack`、`review-submit`、真人 `approve`；`dependency-index` | `PRD`（如 `PRD-100`）、`MOD`（如 `MOD-AUTH`）、`FEAT`（如 `FEAT-AUTH-01`）及追溯矩阵行 | 目标下游所需的 PRD/MOD/FEAT 均 `status: effective`（`approve` exit 0）；`lint`/`trace` 0 error |
| **S2 技术方案与架构决策** | **P0-阻断**：依赖 S1 目标 FEAT `effective`；ADR 在重大取舍时与 TD 同步或先行 | R2 技术负责人主责（ADR 决策人）；Agent 起草 `TD`/`ADR`；独立 Critic + 非作者真人 `approve` | 已生效 `FEAT`/`MOD` 编号与路径、现有系统约束、外部中间件边界 | `sdlc-to-tech-design`（必要时先用 `sdlc-grilling` 压测方案取舍）；`context build --feature`、`approve` | `TD`（如 `TD-AUTH-001`，§7 `if-registry` 登记 `IF` 项）和按需的 `ADR`（如 `ADR-0001`） | `TD` `effective`；`IF` 编号在 §7 `if-registry` 登记；`API`/`DB` 下游不得越界改 TD 数据/接口边界 |
| **S3 接口 / 库表 / 界面契约** | **P1-顺序（内部并行）**：依赖 S2 TD `effective`；三者之间互不阻塞，按业务领域按需裁剪 | R3 API 负责人、R4 DB 负责人、R5 UIUX 负责人各自主责；Agent 起草；独立 Critic + 真人 `approve` | 已生效 `FEAT` 与 `TD`（含 §7 `IF` 项与 §6 表清单基线）；UIUX 另需错误码语义 | `sdlc-to-api`、`sdlc-to-database`、`sdlc-to-uiux`；各自 `context build --feature` 与 `approve`；`API` 另跑 `--openapi` 校验 | `API`（+ 同目录 `*.openapi.yaml`）、`DB`、`UIUX` | 涉及类型的文档均 `effective`；`API-CONTRACT-MATCH` 与 `DB-LOGIC-DELETE` 0 error；歧义通过 CR 回流上游 |
| **S4 任务拆解与测试设计** | **P0-阻断**：S4a TASK 编码前必须生效；S4b TP/TC 可在 S4a/S5 并行推进，但 S6 执行前必须就绪 | S4a R6 开发负责人确认范围与 `write_scope`；S4b R7 测试负责人确认用例；Agent 起草与 `docpack build`；TASK/TP 由真人 `approve` | 上游已生效的 `FEAT`、`TD`、`API`（涉及接口时）、`DB`（涉及表时）等 `MOD`/设计文档 | S4a `sdlc-to-tasks` + `docpack build`/`verify` + `approve`；S4b `sdlc-to-testing`（`TP` 走 `approve`，`TC` 走 MR） | `TASK` 任务包（如 `TASK-AUTH-02-01`）；`TP`（如 `TP-AUTH-001`）与 `TC` 用例集（如 `TC-AUTH-01-001` 行） | TASK 的 §2 引用上游全部 `effective` 才能 `docpack build`；TASK 经 `approve` 为 `effective`，且 `docpack verify` exit 0 |
| **S5 编码实现与 TDD** | **P0-阻断**：未通过 `docpack verify` 和 `exec preflight` 禁止写码；有未结清 CR 命中范围时编码被拦截 | R6 开发负责人主责；Agent 按 TDD 写测试与实现、跑测试与门禁、写 `DELIVERY`；人类评审人做 MR 评审 | `status: effective` 的 `TASK`、分支名合规、本地开发环境可编译运行 | `sdlc-implement` + `sdlc-test-driven-development`；`docpack verify`、`exec preflight`/`exec`、`check-diff`、`lint`、`trace --junit` | 业务与测试代码、真实 JUnit XML 报告、`DELIVERY` 交付说明（如 `docs/tasks/auth-task-02-01-delivery.md`） | 代码 MR 评审合入（非受保护主分支直接推）；`lint`/`trace --junit`/`exec`/`check-diff` 0 error；`DELIVERY` 走 `lint`+MR 闭环 |
| **S6 测试执行与缺陷闭环** | **P0-阻断（发布前）**：依赖 S5 可测构建与 S4 的 TP/TC；TR 生效是发布准出硬门槛 | R7 测试负责人主责；Agent 执行测试命令、收集 JUnit/缺陷证据、起草 `TR`/`BUG`；独立 Critic + 真人 `approve` 签 `TR` | 已评审/生效的 `TP`、`TC`、被测版本号、可复现测试环境与真实执行结果 | `sdlc-test-execution`；`lint`、`trace --junit <真实JUnit.xml>`、`review-pack`/`review-submit`/`approve`（仅 TR）；缺陷回流用 `sdlc-change-request` | `TR` 测试报告（如 `TR-AUTH-v1.0.0`，结论取 `trReleaseConclusionEnum`）与 `BUG` 缺陷登记（如 `BUG-AUTH-001`） | `TR` `status: effective` 且 `准出结论` 为 `通过`（或绑定有效 `exception_ids` 的 `有条件通过`），矩阵对应行与 `RELEASE` 发布范围匹配（`TRACE-TR-RELEASE-STATE`）；`trace --junit` 关联自动化测试全部 passed（`TRACE-COVERAGE-JUNIT`）；阻断缺陷关闭且逃逸归因合规；无命中范围的未结清 CR |
| **S7 发布准出、上线与运维** | **P0-阻断（上线前）**：`pre-release` 通过才可放行；`RUNBOOK` 首次上线前备好；事件发生后触发运维文档 | R8 发布负责人签 `RELEASE`、R10 维护 `ITER`；R9 运维安全负责人主责 `RUNBOOK`/`INCIDENT`/`SECURITY`；Agent 起草与准出预检；真人 `approve` 与上线审批 | 已生效且结论为「通过」的 `TR`、发布版本号（如 `v1.0.0`）、变更范围与回滚预案、监控/环境信息 | `sdlc-to-release` + `pre-release`；`sdlc-to-operations` + `SEC-MCP-ISOLATION`/`SEC-CRED-SCAN` | `RELEASE`（+ 按需 `ITER`）、更新后的 `RUNBOOK`、事件后的 `INCIDENT`/`SECURITY` | `pre-release` exit 0（lint+trace 全族 0 error 且版本锁一致）；相关发布/运维文档 `effective` |
| **贯穿治理（S0–S7）** | **P1-顺序（门禁伴随）**：每份上游 `approve` 前后维护矩阵与角色/例外；里程碑做度量 | R10 项目负责人 / 治理角色；Agent 起草更新与汇总数据；人类评审人处理例外审批 | 各阶段已登记文档编号、`FR`/`AC`/`TASK`/`TC` 关系、评审记录、实测指标 JSON | `sdlc-governance`；`trace`（含 `TRACE-COVERAGE-ALL-ITEMS` 矩阵 17 项检查表与 `TRACE-ORPHAN-MATRIX` 主表覆盖检查）、`matrix`（与 trace 等价）、`metrics` | 更新后的 `traceability-matrix.md`（16 列、结论「是/不适用」）、`EX-YYYY-NNN` 例外登记、`quality-metrics.md` | `trace` 0 error（主表 16 列与非废弃 FEAT 已登记见 `TRACE-ORPHAN-MATRIX`；矩阵 §2 17 项检查表文本/结论见 `TRACE-COVERAGE-ALL-ITEMS`；正文与表编号引用有效性见 `TRACE-GRAPH-FIELDS-ONLY`）；`metrics` 不篡改基线（篡改 exit 3） |

**避免过度设计的裁剪规则**（与 §4.6 各 Prompt 中的范围条款配合）：

- 纯后端服务/批处理不产出 `UIUX`；不改表/字段/索引不产出 `DB`；不新增或变更对外接口契约不产出 `API`；无跨模块架构取舍不写 `ADR`；小型单模块特性可直接用 `MOD`/`FEAT` 的已生效契约进入 `TD`/`TASK`（仍须满足 `TASK` §2 引用的上游全部 `effective`）。
- **不适用 ≠ 可以乱填**：若某类型文档已创建，其 H2 必须严格等于契约序列（`LINT-SECTIONS-EXACT`）、所有非豁免表不得留全 `—` 假行（`LINT-TABLE-ALL-NOT-FIRST`），不适用状态格写明具体原因。
- **修改已生效文档必须走变更控制**：上游实质变更会触发直接下游 `UPSTREAM-STALE` 与任务包 `TASK-SLICE-SET-MATCH`；不得绕过 CR 直接改上游后悄悄刷下游。

### 4.2 执行优先级与冲突仲裁规则

#### 4.2.1 规则内容本身的五层优先级（高 → 低，来自 `AGENTS.md` 托管块契约）

1. **P0 安全与合规红线（`overridable = false`，不可被 ADR 或任务说明覆盖）**：三级等保、预付卡/支付牌照合规、资金安全、数据安全与个人信息保护、凭据保护、MCP 隔离与幂等防重等。
2. **已生效且明确引用被覆盖非 P0 条款的 ADR**：只有在 `ADR` 已 `effective` 且正文显式写明覆盖哪条**非 P0** 规则时才生效；普通架构偏好不能突破「必须」条款。
3. **工具包规范「必须」条款**：`docs/standards/` 内标注「必须」的规范与 `contracts/` 硬契约（38 条机器规则中的 `error` 级）。
4. **规范「建议」与项目既有约定**：与第 3 层冲突时以「必须」为准；项目自定义写在 `AGENTS.md` 的 `PROJECT:CUSTOM` 或自定义规范文件，不改托管块。
5. **任务说明中的一般偏好**：本任务 Prompt 里的风格、命名偏好、篇幅偏好。**任务说明（Prompt）永远不能豁免前四层**——这正是六要素 Prompt 把禁止事项写死的原因。

#### 4.2.2 动作时序的六条硬优先级（先做什么、卡在哪里必须先解）

1. **环境与版本锁优先于一切业务检查**：Node < 20、`kit-manifest.json` 缺失或与引擎版本不符（`INSTALL-VERSION-LOCK`）、未知命令/参数（含虚构的 `gate check --stage ...`）统一 exit 2。**exit 2 先修命令或环境，不要当成普通 lint 违规去改文档。** 0 受检文档（`GATE-ENV-NO-DOCS`）也返回 exit 2，严禁把空目录 exit 2 当通过。
2. **门禁脚本只读优先**：`lint`/`trace`/`docpack verify`/`check`/`check-diff`/`context build` 均为只读检查；写盘类脚本（`docpack build`、`dependency-index --write`、`sync-standards --write`、`migrate --write`、`metrics --write`）一律先 dry-run/确认再落盘（`docpack build/refresh` 原子写文件除外，按前置规则执行）。
3. **未结清 CR 阻断编码优先于实现进度**：`exec`/`exec preflight` 发现命中当前任务作用域的未结清 CR 报 `EXEC-CR-GATE`（exit 1）。正确动作是先用 `sdlc-change-request` 处置 CR（修改源上游 → `approve` 上游 → 下游重评/`docpack` 刷新 → `结论`/`提出方确认` 闭环），而不是删掉 CR 文件或在 `EXEC` 上绕门禁。
4. **上游生效 → 任务包快照 → 编码授权**：
   - 任务包 `docpack build` 默认要求 §2 引用的上游均 `effective`（`TASK-UPSTREAM-NOT-EFFECTIVE`）；
   - TASK 本身也是 16 类可签发文档之一（`requiresApprovalSignature: true`），要编码必须先让 TASK 走完 `review-pack → review-submit → approve` 变为 `effective`；
   - 编码前必须依次通过只读 `docpack verify`（验切片与上游生效）和 `exec preflight`（验分支、写域、CR、上游）。`--allow-draft-upstream` 只允许草稿拼装/测试沙箱使用，不用于正式开工。
5. **评审签发链不可跳步或逆序**：`review-pack`（生成快照哈希 `target_content_sha256` 与评审包）→ 独立 Critic 只读评审包产出 `critic-result.json` → `review-submit`（重算哈希/Schema/6 Rubric 覆盖/机器 lint 预检并生成 `REVIEW` 报告、回写目标 `review` 绑定与 `version`）→ 真人 `approve`（校验白名单非作者、`independent` 报告、哈希与上游新鲜度、开放问题闭环、SemVer 与变更记录末行一致、全仓模拟 `lint` 0 error 后原子写 `effective`）。任一步拒绝即停，改完源文档后**从 `review-pack` 重新跑**。
6. **受管资产与自证材料保护**：禁止为“过门禁”修改门禁 bundle/脚本、`contracts`/模板、`docs/standards` 规范、`AGENTS.md` 托管块、`.sdlc/owners.yaml`、`.sdlc/metrics-baseline.json`，或伪造 `critic-result.json`/`JUnit XML`；这些属于篡改治理基线（`EXEC-SCOPE-GATE` 与审计直接拦截）。

#### 4.2.3 技能之间的转交与优先级表（避免抢活、越权或重复劳动）

| 场景 / 冲突 | 优先调用 | 不要调用 / 原因 | 转交后必须跟进的闭环 |
|---|---|---|---|
| 新想法模糊、角色/边界互相矛盾、验收口径不一致 | `sdlc-grilling`（先澄清，只产纪要与问题清单） | 不要直接写 PRD/FEAT 正文，也不要强迫无歧义需求先做访谈 | 访谈结论交给 `sdlc-to-requirements` 落正式规格并 `approve` |
| 已生效上游写得不对/漏了业务规则，下游怎么写都别扭 | `sdlc-change-request`（提 CR 并跟踪上游修订） | **不要**让下游技能擅自改上游 `status: effective` 文档（`GATE-EFFECTIVE-TAMPERED`） | CR 处置→上游改源文档并重新 `approve`→下游重评/`docpack build`→CR 闭环 |
| 上游业务规则有歧义但数据库/接口结构又依赖它（如金额舍入、唯一性口径） | 先用 `sdlc-grilling` 澄清业务口径，必要时转 `sdlc-change-request` | 不要在 `sdlc-to-database` / `sdlc-to-api` 里自行发明业务舍入/权限规则 | 上游规格补正并重新生效后再落表结构/接口字段 |
| `TASK` 起草完成后需要生成 §3 快照 | 脚本 `docpack build`（`sdlc-to-tasks` 技能内规定执行） | 无独立 `sdlc-docpack` 技能；也不要手改 §3 `SDLC:GENERATED` 区 | `docpack verify` → TASK `review-pack`/`review-submit`/真人 `approve` |
| 写代码实现与测试 | `sdlc-implement` 负责实现/守卫/`DELIVERY`，`sdlc-test-driven-development` 负责红-绿-重构纪律 | 不要让 `sdlc-test-driven-development` 去写 `approve` 或产业务规格 | MR + `lint`/`trace --junit`/`exec`/`check-diff` 全绿 |
| 测试设计 vs 测试执行出报告 | 设计用 `sdlc-to-testing`（TP/TC）；执行与报告用 `sdlc-test-execution`（TR/BUG） | 不要在执行阶段偷改 AC 标准来让测试“变绿” | 执行结果填回 TC `结果`/`证据` 列，出 `TR` 走 `approve`；缺陷登 `BUG` 并归因 |
| 评审报告写错或要补审 | 重新走 `review-pack` → `review-submit`（自动新建唯一 `REVIEW` 报告） | 不要手工复制 `review-report-template.md` 伪造报告，也不要对已有 `REVIEW` 跑 `approve` | 目标文档 `approve` 时只引用最新绑定且哈希一致的 `review.report` |

### 4.3 21 类文档落位、编号与生效闭环速查表

下表由 `contracts/docs/types.json` 与 `SAMPLE_PLACEMENT` 契约真实数据生成（示例文件名均通过对应 `filePattern` 正则校验，并就是 `L1` 契约测试中的基线落位样本）。文件名必须与 `code`（或由 `idFromFile`/`codeUsesField` 推导的规则）一致，否则触发 `LINT-ID-CONSISTENCY`；H2 必须与契约完全一致（`LINT-SECTIONS-EXACT`），补充说明请用三级标题或正文段落，不要自加 H2。

**表 4.3-A：落位目录/文件名正则、模板、FM 键与负责技能**

| 类型 | 模板文件（`docs/00-governance/templates/`） | 文件名正则 `filePattern` | 落位示例路径 | `code` 与编号字段 | FM 特有键与必填校验 | 主责 Skill |
|---|---|---|---|---|---|---|
| **PRD** | `requirement-outline-template.md` | `^prd-\d{3}-[a-z0-9-]+\.md$` | `docs/requirements/prd-100-auth.md` | `code`<br>示例 `PRD-100` | 模板键：`需求负责人`<br>非空必填校验：`需求负责人` | sdlc-to-requirements（§4.6.4） |
| **MOD** | `module-requirement-template.md` | `^[a-z0-9-]+-mod\.md$` | `docs/requirements/auth/auth-mod.md` | `code`<br>示例 `MOD-AUTH` | 模板键：`所属总纲`、`需求负责人`<br>非空必填校验：`所属总纲`、`需求负责人` | sdlc-to-requirements（§4.6.4） |
| **FEAT** | `feature-card-template.md` | `^[a-z0-9]+-feat-\d{2}-[a-z0-9-]+\.md$` | `docs/requirements/auth/auth-feat-01-login.md` | `code`<br>粗体标签 `特性编号`<br>示例 `FEAT-AUTH-01` | 模板键：`所属模块`、`需求负责人`<br>非空必填校验：`所属模块`、`需求负责人` | sdlc-to-requirements（§4.6.4） |
| **TD** | `technical-design-template.md` | `^[a-z0-9]+-td-\d{3}-[a-z0-9-]+\.md$` | `docs/design/auth/auth-td-001-design.md` | `code`<br>示例 `TD-AUTH-001` | 模板键：`对应需求`、`技术负责人`<br>非空必填校验：`对应需求`、`技术负责人` | sdlc-to-tech-design（§4.6.5） |
| **ADR** | `adr-template.md` | `^[a-z0-9]+-adr-\d{4}-[a-z0-9-]+\.md$` | `docs/design/auth/auth-adr-0001-monolith.md` | `code`<br>示例 `ADR-0001` | 模板键：`所属模块`、`关联技术方案`、`决策人`<br>非空必填校验：`所属模块`、`关联技术方案`、`决策人` | sdlc-to-tech-design（§4.6.5） |
| **API** | `api-doc-template.md` | `^[a-z0-9]+-api-\d{3}-[a-z0-9-]+\.md$` | `docs/design/auth/auth-api-001-card.md` | `code`<br>示例 `API-AUTH-001` | 模板键：`关联接口项`、`所属技术方案`<br>非空必填校验：`关联接口项`、`所属技术方案` | sdlc-to-api（§4.6.6） |
| **DB** | `db-design-template.md` | `^[a-z0-9]+-db-\d{3}-[a-z0-9-]+\.md$` | `docs/design/auth/auth-db-001-card.md` | `code`<br>示例 `DB-AUTH-001` | 模板键：`所属技术方案`<br>非空必填校验：`所属技术方案` | sdlc-to-database（§4.6.7） |
| **UIUX** | `uiux-spec-template.md` | `^[a-z0-9]+-uiux-\d{3}-[a-z0-9-]+\.md$` | `docs/design/auth/auth-uiux-001-login.md` | `code`<br>示例 `UIUX-AUTH-001` | 模板键：`对应需求`、`对应特性`<br>非空必填校验：`对应需求`、`对应特性` | sdlc-to-uiux（§4.6.8） |
| **TASK** | `task-pack-template.md` | `^[a-z0-9][a-z0-9-]*task-[a-z0-9-]+\.md$` | `docs/tasks/auth-task-02-01-freeze.md` | `code`<br>粗体标签 `任务包编号`<br>示例 `TASK-AUTH-02-01` | 模板键：`所属特性`、`所属模块`、`write_scope`<br>非空必填校验：`所属特性`、`所属模块` | sdlc-to-tasks（§4.6.10） |
| **DELIVERY** | `delivery-note-template.md` | `^[a-z0-9-]*delivery[a-z0-9-]*\.md$\|^[a-z0-9-]*交付说明[a-z0-9-]*\.md$` | `docs/tasks/auth-delivery.md` | **无 `code`** | 模板键：`任务包`、`分支`、`提交范围`<br>非空必填校验：`任务包`、`分支`、`提交范围` | sdlc-implement（§4.6.12） |
| **TP** | `test-plan-template.md` | `^[a-z0-9]+-tp-\d{3}-[a-z0-9-]+\.md$` | `docs/testing/auth/auth-tp-001-plan.md` | `code`<br>示例 `TP-AUTH-001` | 模板键：`对应需求`、`被测版本`<br>非空必填校验：`对应需求`、`被测版本` | sdlc-to-testing（§4.6.11） |
| **TC** | `test-case-template.md` | `^[a-z0-9-]+test-cases\.md$\|^[a-z0-9-]+tc-\d+.*\.md$\|^[a-z0-9]+-tc-[a-z0-9-]+\.md$` | `docs/testing/auth/auth-test-cases.md` | **无 `code`** | 模板键：`特性`、`被测版本`<br>非空必填校验：`特性`、`被测版本` | sdlc-to-testing（§4.6.11） |
| **TR** | `test-report-template.md` | `^[a-z0-9]+-tr-.+\.md$` | `docs/testing/auth/auth-tr-v1.0.0.md` | `code`<br>粗体标签 `报告编号`<br>示例 `TR-AUTH-v1.0.0` | 模板键：`被测版本`<br>非空必填校验：`被测版本` | sdlc-test-execution（§4.6.14） |
| **BUG** | `bug-registry-template.md` | `^[a-z0-9-]+bugs\.md$\|^[a-z0-9-]+bug-[a-z0-9-]+\.md$` | `docs/testing/auth/auth-bugs.md` | **无 `code`** | 模板键：`适用域`、`root_cause_stage`、`escaped_upstream_doc`、`should_gate_have_caught`<br>非空必填校验：`适用域` | sdlc-test-execution（§4.6.14） |
| **ITER** | `iteration-plan-template.md` | `^[a-z0-9.-]+-iteration-plan\.md$` | `docs/project/2026-iter-01-iteration-plan.md` | `code` + `迭代编号`（同值）<br>示例 `ITER-2026-01` | 模板键：`迭代编号`<br>非空必填校验：`迭代编号` | sdlc-to-release（§4.6.15） |
| **RELEASE** | `release-plan-template.md` | `^[a-z0-9.-]+-release-plan\.md$` | `docs/project/v1-0-0-release-plan.md` | `code` + `版本号`（同值）<br>粗体标签 `版本号`<br>示例 `v1.0.0` | 模板键：`版本号`、`发布负责人`<br>非空必填校验：`版本号`、`发布负责人` | sdlc-to-release（§4.6.15） |
| **RUNBOOK** | `ops-runbook-template.md` | `^ops-runbook\.md$` | `docs/operations/ops-runbook.md`（固定唯一） | **无 `code`**<br>引擎 fixedCode=`RUNBOOK-OPS` | 模板键：`运维人员`<br>非空必填校验：`运维人员` | sdlc-to-operations（§4.6.16） |
| **INCIDENT** | `incident-review-template.md` | `^[a-z0-9-]*inc-[a-z0-9-]+\.md$\|^[a-z0-9]{8}-inc[a-z0-9-]*\.md$\|inc-.*\.md$` | `docs/operations/20261223-inc-01.md` | `code` + `故障编号`（同值）<br>粗体标签 `故障编号`<br>示例 `INC-20261223-01` | 模板键：`故障编号`、`复盘负责人`<br>非空必填校验：`故障编号`、`复盘负责人` | sdlc-to-operations（§4.6.16） |
| **SECURITY** | `security-incident-template.md` | `^[a-z0-9-]*sec-[a-z0-9-]+\.md$\|sec-.*\.md$` | `docs/operations/20261223-sec-01.md` | `code` + `事件编号`（同值）<br>粗体标签 `事件编号`<br>示例 `SEC-20261223-01` | 模板键：`事件编号`、`安全负责人`<br>非空必填校验：`事件编号`、`安全负责人` | sdlc-to-operations（§4.6.16） |
| **CR** | `change-request-template.md` | `^cr-\d{8}-\d{3}.*\.md$` | `docs/00-governance/changes/cr-20261223-001.md` | `code`<br>粗体标签 `请求编号`<br>示例 `CR-20261223-001` | 模板键：`目标文档`、`目标章节`、`提出方（角色/姓名）`、`提出时间`、`期望处置期限`、`结论`、`提出方确认`、`优先级`、`root_cause_stage`、`escaped_upstream_doc`、`should_gate_have_caught`<br>非空必填校验：`目标文档`、`目标章节`、`提出方（角色/姓名）`、`提出时间`、`期望处置期限` | sdlc-change-request（§4.6.9） |
| **REVIEW** | `review-report-template.md` | `^([a-z0-9-]*review[a-z0-9-]*\|\d{4}-\d{2}-\d{2}-.+)\.md$` | `docs/00-governance/reviews/review-YYYYMMDD-NNN-<slug>.md`<br>（只由 `review-submit` 生成） | `code`<br>粗体标签 `评审编号`<br>示例 `REVIEW-20261223-001` | 模板键：`评审日期`、`评审类型`、`评审范围`、`评审依据`、`评审人`、`目标文档编号`、`review_mode`、`review_decision`<br>非空必填校验：`评审日期`、`评审类型`、`评审范围`、`评审依据`、`评审人`、`目标文档编号` | 由 `review-submit` 自动生成（评审规则见 §4.6.2 / §8） |

**表 4.3-B：生效闭环、摘要标签、精确 H2 与表锚点契约**

| 类型 | 是否走 `approve` | `status`/`version` 标签 | 精确 H2 标题（逐字不可改，含括号后缀） | 表锚点与真实表头列 | 生效 / 闭环方式 |
|---|---|---|---|---|---|
| **PRD** | **是**（16 类之一，`approve` 至 `effective`） | status 标签：`状态`<br>version 标签：`版本` | 13 个：`1. 项目背景与目标`、`2. 范围`、`3. 用户角色与业务场景`、`4. 业务术语表`、`5. 全局业务规则`、`6. 模块清单`、`7. 端到端主干流程`、`8. 业务侧的总体要求`、`9. 验收与发布总体要求`、`10. 依赖与假设`、`11. 开放问题`、`变更记录`、`例外登记` | `rule-list`（6列：编号 / 条件 / 结果 / 适用模块 / 正例 / 反例）<br>`module-list`（4列：模块编号 / 模块名称 / 一句话职责 / 优先级）<br>`open-questions`（7列：序号 / 问题 / 需谁决策 / 期限 / 结论 / 状态 / 例外编号） | 隔离 Critic（`independent`）→ `review-submit` → `approve` 签发为 `effective` |
| **MOD** | **是**（16 类之一，`approve` 至 `effective`） | status 标签：`状态`<br>version 标签：`版本` | 20 个：`1. 需求编号与名称`、`2. 需求负责人`、`3. 背景与目标`、`4. 范围`、`5. 用户角色与场景`、`6. 业务流程`、`7. 业务规则清单`、`8. 功能需求清单`、`9. 非功能需求（业务口径）`、`10. 数据需求（业务信息与留痕）`、`11. 权限矩阵`、`12. 外部交互需求`、`13. 验收标准（索引）`、`14. 依赖与假设`、`15. 统计与埋点需求`、`16. 发布要求`、`17. 开放问题清单`、`18. 变更记录`、`19. 例外登记`、`附录：业务侧评审检查要点` | `rule-list`（6列：编号 / 条件 / 结果 / 公式/精度/时区 / 正例 / 反例）<br>`role-matrix`（4列：角色 / 权限项 / 数据范围 / 说明）<br>`open-questions`（7列：序号 / 问题 / 需谁决策 / 期限 / 结论 / 状态 / 例外编号） | 隔离 Critic（`independent`）→ `review-submit` → `approve` 签发为 `effective` |
| **FEAT** | **是**（16 类之一，`approve` 至 `effective`） | status 标签：`状态`<br>version 标签：`版本` | 9 个：`1. 业务概述`、`2. 前置条件`、`3. 范围`、`4. 功能需求`、`5. 业务规则`、`6. 验收标准`、`7. 依赖关系`、`8. 开放问题`、`变更记录` | `fr-list`（3列：编号 / 功能需求 / 优先级）<br>`acceptance`（6列：编号 / 对应 FR / 前提 / 操作 / 预期结果 / 类型）<br>`dependency`（4列：类型 / 对象 / 说明 / 若变更的影响）<br>`open-questions`（7列：序号 / 问题 / 需谁决策 / 期限 / 结论 / 状态 / 例外编号） | 隔离 Critic（`independent`）→ `review-submit` → `approve` 签发为 `effective` |
| **TD** | **是**（16 类之一，`approve` 至 `effective`） | status 标签：`状态`<br>version 标签：`版本` | 17 个：`1. 背景与目标`、`2. 范围`、`3. 需求追溯`、`4. 模块划分与限界上下文`、`5. 领域模型`、`6. 数据模型`、`7. 接口清单`、`8. 非功能方案`、`9. 对既有功能的影响`、`10. 风险与依赖`、`11. 架构决策记录`、`12. 发布方案`、`13. 工作量估算`、`14. 开放问题`、`15. 变更记录`、`16. 例外登记`、`附录：评审检查清单` | `trace-map`（4列：需求编号 / 业务规则 / 实现归属 / 关键验收标准）<br>`if-registry`（4列：接口项编号 / 用途 / 提供方 / 调用方）<br>`open-questions`（7列：序号 / 问题 / 需谁决策 / 期限 / 结论 / 状态 / 例外编号） | 隔离 Critic（`independent`）→ `review-submit` → `approve` 签发为 `effective` |
| **ADR** | **是**（16 类之一，`approve` 至 `effective`） | status 标签：`状态`<br>version 标签：`版本` | 7 个：`1. 背景`、`2. 可选方案`、`3. 选定方案`、`4. 被否决方案的原因`、`5. 影响与约束`、`6. 后续动作`、`变更记录` | 无表锚点（正文按 H2 与表格组织） | 隔离 Critic（`independent`）→ `review-submit` → `approve` 签发为 `effective` |
| **API** | **是**（16 类之一，`approve` 至 `effective`） | status 标签：`状态`<br>version 标签：`版本` | 6 个：`1. 接口总览`、`2. 接口详情`、`3. 消息契约`、`4. 契约文件`、`例外登记`、`变更记录` | `api-overview`（7列：接口编号 / 接口项编号 / 方法 / 路径 / operationId / 用途 / 状态）<br>`api-response`（4列：字段 / 类型 / 可空 / 说明） | 隔离 Critic（`independent`）→ `review-submit` → `approve` 签发为 `effective` |
| **DB** | **是**（16 类之一，`approve` 至 `effective`） | status 标签：`状态`<br>version 标签：`版本` | 12 个：`1. 设计前评估（基线引用与差异）`、`2. 表清单`、`3. 字段定义`、`4. 索引设计`、`5. 参照关系`、`6. 容量与性能`、`7. 保留期限与归档`、`8. 变更与回滚`、`9. 权限`、`10. 废弃标记`、`例外登记`、`变更记录` | `db-tables`（2列：表名 / 用途）<br>`db-indexes`（4列：索引名 / 表 / 字段 / 类型） | 隔离 Critic（`independent`）→ `review-submit` → `approve` 签发为 `effective` |
| **UIUX** | **是**（16 类之一，`approve` 至 `effective`） | status 标签：`状态`<br>version 标签：`版本` | 10 个：`1. 信息架构`、`2. 交互稿`、`3. 视觉稿`、`4. 标注稿`、`5. 界面文案清单`、`6. 设计令牌变更清单`、`7. 可访问性标注`、`8. 切图与资源`、`9. 走查记录`、`变更记录` | `uiux-states`（11列：页面 / 初始加载 / 加载中 / 空数据 / 部分数据 / 加载失败 / 无权限 / 只读 / 禁用 / 长文本 / 超长列表） | 隔离 Critic（`independent`）→ `review-submit` → `approve` 签发为 `effective` |
| **TASK** | **是**（16 类之一，`approve` 至 `effective`） | status 标签：`文档状态`<br>version 标签：无（FM 无 version） | 10 个：`1. 任务说明（A 编写）`、`2. 引用区（B，Agent 起草、机器校验，R6 确认）`、`3. 生成区（C，工具写入，禁止手改）`、`4. 开发任务清单（A 编写）`、`5. 实现约束（A 编写）`、`6. 自测要求（A 编写）`、`7. 依赖与风险（A 编写）`、`8. 完成判据（只读，不写结论）`、`9. 开放问题（A 编写）`、`变更记录` | `task-refs`（7列：引用的文档 / 来源 / 定位 / 版本 / 状态 / 需读章节 / 校验值）<br>`write-scope`（2列：允许写入路径（glob） / 说明）<br>`open-questions`（7列：序号 / 问题 / 需谁决策 / 期限 / 结论 / 状态 / 例外编号） | 隔离 Critic（`independent`）→ `review-submit` → `approve` 签发为 `effective` |
| **DELIVERY** | **否**（入口拒绝 exit 1 且零写盘） | status 标签：无<br>version 标签：无（FM 无 version） | 7 个：`1. 改动摘要`、`2. 逐章自检结果`、`3. 例外清单`、`4. 遗留清单`、`5. 验证记录`、`6. Agent 参与情况`、`变更记录` | 无表锚点（正文按 H2 与表格组织） | 随代码 MR 评审合入；`lint` 校验结构与分支/任务包一致性（`status`/`version`/`code` 均无） |
| **TP** | **是**（16 类之一，`approve` 至 `effective`） | status 标签：`状态`<br>version 标签：`版本` | 10 个：`1. 测试范围`、`2. 测试类型与覆盖对象`、`3. 需求覆盖映射`、`4. 测试环境与数据`、`5. 进度安排`、`6. 准入条件`、`7. 准出条件`、`8. 风险与应对`、`9. 人员与分工`、`变更记录` | 无表锚点（正文按 H2 与表格组织） | 隔离 Critic（`independent`）→ `review-submit` → `approve` 签发为 `effective` |
| **TC** | **否**（入口拒绝 exit 1 且零写盘） | status 标签：`状态`<br>version 标签：`版本` | 6 个：`1. 用例索引`、`2. 用例详情`、`3. 设计方法记录`、`4. 覆盖统计`、`5. 未覆盖项`、`变更记录` | `test-cases`（8列：用例编号 / 名称 / 类型 / 优先级 / 关联验收标准 / 结果 / 自动化测试标识 / 证据） | 保持 `status: draft` 经 MR 评审；`lint` + `trace`（`TRACE-COVERAGE-JUNIT`）核验 AC 与自动化执行 |
| **TR** | **是**（16 类之一，`approve` 至 `effective`） | status 标签：`状态`<br>version 标签：`版本` | 9 个：`1. 测试范围与被测版本`、`2. 执行环境`、`3. 执行统计`、`4. 缺陷统计`、`5. 需求覆盖情况`、`6. 未覆盖项与风险`、`7. 准出建议`、`8. Agent 参与情况`、`变更记录` | 无表锚点（正文按 H2 与表格组织） | 隔离 Critic（`independent`）→ `review-submit` → `approve` 签发为 `effective` |
| **BUG** | **否**（入口拒绝 exit 1 且零写盘） | status 标签：`文档状态`<br>version 标签：`版本` | 4 个：`1. 缺陷索引`、`2. 缺陷详情`、`3. 缺陷分析`、`变更记录` | `bug-list`（6列：缺陷编号 / 标题 / 严重级别 / 优先级 / 关联需求或用例 / 当前状态） | 保持 `status: draft` 经 MR 维护行级状态；`lint`（`LINT-FRONTMATTER-SCHEMA`）核验 FM 逃逸归因三键与关闭归因 |
| **ITER** | **是**（16 类之一，`approve` 至 `effective`） | status 标签：`状态`<br>version 标签：`版本` | 8 个：`1. 迭代目标`、`2. 范围与优先级`、`3. 工作量估算`、`4. 排期`、`5. 风险`、`6. 完成标准`、`7. 迭代收尾`、`变更记录` | 无表锚点（正文按 H2 与表格组织） | 隔离 Critic（`independent`）→ `review-submit` → `approve` 签发为 `effective` |
| **RELEASE** | **是**（16 类之一，`approve` 至 `effective`） | status 标签：`状态`<br>version 标签：`版本（文档）` | 11 个：`1. 发布范围`、`2. 发布顺序`、`3. 灰度与特性开关`、`4. 配置变更`、`5. 数据库变更执行`、`6. 回滚方案`、`7. 发布前检查`、`8. 执行记录`、`9. 发布后观察`、`10. 复盘`、`变更记录` | `release-scope`（4列：特性 / 模块 / 测试报告 / 任务包） | 隔离 Critic（`independent`）→ `review-submit` → `approve` 签发为 `effective` |
| **RUNBOOK** | **是**（16 类之一，`approve` 至 `effective`） | status 标签：`状态`<br>version 标签：`版本` | 8 个：`1. 系统概览`、`2. 环境`、`3. 值班安排`、`4. 常用操作`、`5. 告警处置`、`6. 故障处理流程`、`7. 外部依赖与联系人`、`变更记录` | 无表锚点（正文按 H2 与表格组织） | 隔离 Critic（`independent`）→ `review-submit` → `approve` 签发为 `effective` |
| **INCIDENT** | **是**（16 类之一，`approve` 至 `effective`） | status 标签：`状态`<br>version 标签：`版本` | 7 个：`1. 影响`、`2. 时间线`、`3. 根因`、`4. 处置过程`、`5. 改进项`、`6. 需沉淀的知识`、`变更记录` | 无表锚点（正文按 H2 与表格组织） | 隔离 Critic（`independent`）→ `review-submit` → `approve` 签发为 `effective` |
| **SECURITY** | **是**（16 类之一，`approve` 至 `effective`） | status 标签：`状态`<br>version 标签：`版本` | 7 个：`1. 事件概述`、`2. 时间线`、`3. 根因与影响范围`、`4. 处置`、`5. 改进项`、`6. 合规记录`、`变更记录` | 无表锚点（正文按 H2 与表格组织） | 隔离 Critic（`independent`）→ `review-submit` → `approve` 签发为 `effective` |
| **CR** | **否**（入口拒绝 exit 1 且零写盘） | status 标签：无<br>version 标签：无（FM 无 version） | 5 个：`1. 问题`、`2. 影响`、`3. 建议`、`4. 处置`、`变更记录` | 无表锚点；模板含键值表（`\| 字段 \| 内容 \|` 或 `\| 项 \| 内容 \|`） | `结论`（待评审/处理中/已接受待迁移/已完成/已拒绝）+ `提出方确认`（待确认/已确认）状态机；`exec cr` 查未结清 |
| **REVIEW** | **否**（入口拒绝；由 `review-submit` 自动写报告） | status 标签：`状态`<br>version 标签：`版本` | 7 个：`1. 评审结论`、`2. 检查证据`、`3. 发现与处置`、`4. 未覆盖项与残余风险`、`5. 完成门禁核对`、`6. 待确认项`、`变更记录` | 无表锚点（正文按 H2 与表格组织） | 禁 `approve`；由 `review-submit` 原子写入并自动绑定到目标文档 `review.report` |

### 4.4 16 个 Skill 分工总表（阶段、执行者、执行优先级、输入与输出）

排序与 **§4.6 最佳实践 Prompt 的编号 1–16 完全一致**。表中“主笔角色”是业务责任归属（见 `docs/00-governance/ownership-matrix.md`），**Agent 在授权范围内代拟草稿并跑机器检查**；“评审/生效”列明确由谁闭环。

| # | Skill（全部 `sdlc-` 前缀） | 阶段 | 执行优先级 / 触发时机 | 由谁执行（主笔角色 + 评审签发） | 输入（必读上游/配置） | 输出（交付物与副作用） | 生效与闭环方式 |
|---|---|---|---|---|---|---|---|
| 1 | `sdlc-install` | S0（升级时再触发） | **P0-阻断**：任何研发活动前先确认 kit 就绪 | 维护者/项目负责人 R10 执行脚本；Agent 做预检与核对；真人维护 `owners.yaml` | 技能包目录、目标项目根、期望模式（init/upgrade/check） | 项目内 kit 文件、托管块合并、`.sdlc-backup/` 备份、迁移报告；不写业务规格 | `install-kit.ps1 -Action check` exit 0、`lint` 0 error；不调用 `approve` |
| 2 | `sdlc-governance` | 贯穿 S0–S7 | **P1-顺序**：上游/任务/用例/发布各节点维护矩阵与组织评审；里程碑度量 | 主责 R10；Agent 起草矩阵/例外汇总与度量报告；真人批准例外并签发治理文档 | 各类型受管文档与关系字段、评审报告、`metrics --input` 指标 JSON、例外申请 | `traceability-matrix.md`（16 列主表 + 17 项检查）、`EX-YYYY-NNN` 例外、角色词典核对、`quality-metrics.md` | 矩阵/`trace` 走 `lint`/`trace` 0 error；不产 `approve` 业务链对象（评审报告由 `review-submit` 生成） |
| 3 | `sdlc-grilling` | S1 前置（或设计受阻时） | **P2-按需**：需求/约束模糊、冲突时优先于写规格；清晰时可跳过 | 主笔 R1（或业务方）；访谈 Agent 提问与对抗追问；用户回答确认；不产正式规格故无需 `approve` | 模糊想法、原始草稿、已有 MOD/FEAT 相关章节、业务约束 | 访谈问题清单、分歧与决策纪要（对话或普通笔记文件，非 21 类受管文档） | 访谈纪要不走 `approve`；移交 `sdlc-to-requirements` 后统一过规格门禁 |
| 4 | `sdlc-to-requirements` | S1 | **P0-阻断**：有清晰输入后执行；PRD→MOD→FEAT 按层级 | 主笔 R1；Agent 起草 PRD/MOD/FEAT；独立 Critic 评审；非本文档 author 的 `owners.yaml` 登记真人 `approve` | 业务目标、访谈纪要、`owners.yaml`/`roles.yaml`（角色词典） | `PRD`、`MOD`（§7 `rule-list` BR、`role-matrix`）、`FEAT`（FR/AC 与正向依赖） | 三类均 `review-pack → review-submit → approve` 至 `effective`；禁写技术实现细节（`REQ-LAYERING-AST`） |
| 5 | `sdlc-to-tech-design` | S2 | **P0-阻断**：目标 FEAT `effective` 后 | 主笔 R2（ADR 决策人）；Agent 起草 TD/ADR；独立 Critic + 非作者真人 `approve` | 已生效 PRD/MOD/FEAT 路径与编号、现有架构与外部依赖约束 | `TD`（§7 `if-registry` 登记 `IF-...` 接口项、§6 表清单基线）与按需 `ADR` | `TD`、`ADR` 均走 `approve` 生效链；`ADR` 覆盖非 P0 必须显式写明被覆盖条款 |
| 6 | `sdlc-to-api` | S3a | **P1-顺序（与 S3b/S3c 并行）**：TD `effective` 且 IF 已登记；不改接口可跳过 | 主笔 R3；Agent 起草 API Markdown 与 `.openapi.yaml`；独立 Critic + 非作者真人 `approve` | 已生效 `FEAT` 与 `TD`（§7 `IF` 项）、`contracts/api/` 信封与错误码 | `API` Markdown（`api-overview` 等）+ 同目录 `*.openapi.yaml`（OpenAPI `3.1.0`） | 走 `approve` 生效链；前置须 `lint`（`API-OPENAPI-PARSE`/`API-CONTRACT-MATCH`/`API-IF-IN-TD`）0 error |
| 7 | `sdlc-to-database` | S3b | **P1-顺序（与 S3a/S3c 并行）**：TD `effective` 后；不改表可跳过 | 主笔 R4；Agent 起草 DDL/索引/回滚；独立 Critic + 非作者真人 `approve` | 已生效 `TD`（§6 数据模型）、`FEAT` 数据留痕需求、TD 表基线 | `DB` 设计文档（表/字段/索引 `db-tables`、`db-indexes`、DDL 代码块） | 走 `approve` 生效链；`DB-LOGIC-DELETE` 与禁 `t_`/`tb_` 前缀门禁 0 error |
| 8 | `sdlc-to-uiux` | S3c | **P1-顺序（与 S3a/S3b 并行）**：FEAT `effective` 后；纯后端可跳过 | 主笔 R5；Agent 起草 IA/交互/10 状态表；独立 Critic + 非作者真人 `approve` | 已生效 `FEAT`、相关 `API` 错误码语义、设计令牌/组件规范 | `UIUX` 设计规格（`uiux-states` 10 状态表、文案与字段映射） | 走 `approve` 生效链；外部 `ui-ux-pro-max` 仅作参考候选，禁 `--persist`/`--force` 写仓库 |
| 9 | `sdlc-change-request` | 全程（变更触发） | **P0-优先于编码**：上游矛盾、已生效文档需变更或缺陷根因在上游时立即提 | 提出方（业务/技术/测试均可）提出，R10 协调流转；Agent 起草 CR 与影响分析；上游写者改上游、上游签发人重签；提出方确认关闭 | 目标文档编号与章节、变更原因/证据、建议方案、优先级与期限 | `CR` 文档（`docs/00-governance/changes/cr-YYYYMMDD-NNN*.md`），`结论` 与 `提出方确认` 字段，以及下游影响清单 | **不走 `approve`**（调用会被拒且零写盘）；按 `结论`/`提出方确认` 状态机与 `lint`/`exec` 闭环 |
| 10 | `sdlc-to-tasks` | S4a | **P0-阻断**：相关上游 `FEAT`/`TD`/`API`/`DB` 已 `effective` 后；编码前 TASK 必须生效 | 主笔 R6；Agent 起草 A 编写区与 §2 引用声明、运行 `docpack build`；独立 Critic + 非作者真人 `approve` | 已生效上游文档（PRD/MOD/FEAT/TD/API/DB）、`write_scope` 目录边界 | `TASK` 任务包（10 固定 H2、§2 `task-refs`、§3 生成快照、`write_scope`） | `docpack build` → `docpack verify` → `review-pack → review-submit → approve` 至 `effective` |
| 11 | `sdlc-to-testing` | S4b（可与 S4a/S5 并行） | **P1-顺序**：已生效 FEAT（AC）后即可设计；S6 测试执行前须完成 | 主笔 R7；Agent 起草 TP 与 TC 表；TP 由独立 Critic + 真人 `approve`，TC 由人类评审人 MR 评审 | 已生效 FEAT（`FR`/`AC`）、`TD`/`API`（接口测试点）、测试环境约束 | `TP`（测试计划）与 `TC`（`test-cases` 表，行级 `TC-...` 绑定 AC） | `TP` 走 `approve` 至 `effective`；`TC` **不走 `approve`**，保持 `draft` 经 MR 评审与 `lint`/`trace` 0 error |
| 12 | `sdlc-implement` | S5 | **P0-阻断**：`TASK` `effective` 且 `docpack verify` 与 `exec preflight` 均 exit 0 才写码 | 主笔 R6；Agent 编码、自测、写 `DELIVERY`；人类评审人做 MR 评审与合入 | 已生效 `TASK`（§3 切片与 `write_scope`）、合规 Git 分支、上游接口/表结构 | 业务代码、`DELIVERY` 交付说明（`docs/tasks/` 下 `*delivery*.md`） | 代码 MR + CI 门禁（`lint`/`trace --junit`/`exec`/`check-diff`）；`DELIVERY` 走 `lint`+MR，**不走 `approve`** |
| 13 | `sdlc-test-driven-development` | S5（伴随编码） | **P0-顺序纪律（S5 内部循环）**：每个实现切片先写失败测试再写实现 | 主笔 R6（与 `sdlc-implement` 协同）；Agent 执行红-绿-重构并产出测试与 JUnit；CI/MR 核验 | 当前 `TASK` 自测要求、`FR`/`AC`/`IF` 契约编号、被测代码接口 | 测试代码（用例绑定 `AC-...`）、真实 JUnit XML 报告、红/绿过程证据记录（供 DELIVERY 引用） | 测试代码与证据随 MR 合入（`trace --junit` 验证 AC 覆盖）；本技能无独立 `approve` 文档 |
| 14 | `sdlc-test-execution` | S6 | **P0-阻断（发布前）**：可测版本与 TP/TC 就绪后执行；发布放行前 TR 必须生效且结论通过 | 主笔 R7；Agent 跑测试命令、收集真实证据、起草 TR/BUG；`TR` 经独立 Critic + 真人 `approve`，`BUG` 走 MR | `TP`/`TC`、被测版本与构建产物、测试环境、JUnit/覆盖率报告、缺陷单 | `TR` 测试报告（`报告编号` 如 `TR-AUTH-v1.0.0`，准出结论）与 `BUG` 缺陷登记表及逃逸归因 | `TR` 走 `approve` 至 `effective`（`TRACE-TR-RELEASE-STATE`）；`BUG` **不走 `approve`**，走 MR + `lint`/`trace` + 行级归因门禁 |
| 15 | `sdlc-to-release` | S7（`ITER` 每个迭代滚动） | **P0-阻断（上线前）**：`TR` 已生效且结论「通过」、无阻断 CR 后出 `RELEASE` 并跑准出 | 主笔 R8（`ITER` 主笔 R10）；Agent 起草发布/迭代计划并跑 `pre-release`；非作者真人 `approve` | 已生效 `TR`、特性/任务清单、发布版本号（如 `v1.0.0`）、变更与回滚方案、配置/DB 变更说明 | `RELEASE`（`code`=`版本号`，文档自身版本在 `version`/`版本（文档）`）与按需 `ITER` | `RELEASE` 与 `ITER` 均走 `approve` 生效链；上线前 `pre-release` 必须 exit 0 |
| 16 | `sdlc-to-operations` | S7（上线前准备 + 事件后触发） | **P0-前置（`RUNBOOK` 首次上线前）/ P2-事件驱动（`INCIDENT`/`SECURITY`）** | 主笔 R9；Agent 起草手册/复盘与合规记录；非作者真人 `approve`；运维负责人执行操作 | 部署架构与环境清单、监控告警平台、值班表、故障/安全事件事实时间线 | `RUNBOOK`（固定文件名 `ops-runbook.md`）、`INCIDENT`（`INC-...`）、`SECURITY`（`SEC-...`） | 三类均走 `approve` 生效链（`RUNBOOK` 编码固定 `RUNBOOK-OPS`）；严守 MCP 隔离与凭据扫描 |

### 4.5 脚本全景说明（阶段、执行者、优先级、输入、输出与典型调用示例）

脚本分三组：**（a）仓库级安装与维护脚本**（只在 `sdlc-skills` 源码仓库或技能安装根执行）、**（b）项目内统一引擎 `sdlc-gate.cjs` / `sdlc-context.cjs` 的 17 个合法子命令**（日常研发门禁主力，路径 `docs/00-governance/scripts/sdlc-gate.cjs`）、**（c）7 个薄包装 `.ps1`**（面向人类与 CI 的参数别名壳，透传引擎退出码）。

通用退出码语义（所有门禁脚本统一）：

- **`0` 通过**：规则零 error（未加 `--fail-on-warn` 时 warn 不阻断，但建议 CI/发布前加）。
- **`1` 规则违规 / 评审签发校验失败 / 非签发类型调了 `approve` 链**：按输出 `findings` 的 `rule_id` 修文档或证据，修完重跑。
- **`2` 环境 / 参数 / 版本锁 / 空跑假绿**：Node < 20、未知子命令、`unknownFlags` 白名单外参数（`GATE-ARGS-UNKNOWN`）、`INSTALL-VERSION-LOCK`、`GATE-ENV-NO-DOCS`（0 篇受治理文档被扫描）、`GATE-ENV-UNRECOGNIZED`（目录下全是无法识别类型的 md）。**遇到 exit 2 永远先查环境与参数，不要改业务文档硬凑。**
- **`3` 需要人工后续动作**：`install-kit.ps1` 升级预检需确认迁移或迁移后仍需人工清理 lint error / 重签；`metrics` 检测到基线哈希被篡改（`baselineUntouched=false`）。

参数纪律（fail-closed）：引擎 `parseArgs` 只接受固定白名单参数，传了白名单以外的 `--xxx`（例如虚构的 `--stage`、`--output-path`、把 `-RequireComplete` 传给裸 CLI）直接 `exit 2`。同时，引擎**没有** `gate` 子命令，也不要写 `gate check --stage requirements` 这类不存在的调用。

#### （a）仓库级安装与维护脚本

| 脚本与位置 | 阶段 | 由谁执行 | 执行优先级 | 输入 | 输出 / 副作用 | 退出码与说明 |
|---|---|---|---|---|---|---|
| `install.ps1`（技能包根） | S0 首次安装 / 每次升级技能包 | 维护者或项目负责人（人工执行；Agent 可协助预检，但安装目标须用户确认） | **P0-第一步**：先于 `install-kit.ps1`；若只更新项目内 kit，单独跑本脚本不够 | 包内 16 个 `sdlc-*` 技能目录与 `sdlc-install/assets/kit`；参数 `-Target <技能根>`（默认 `$HOME\.agents\skills`）、`-Force`、`-Check` | `-Target` 下 16 个技能目录、安装清单 `<Target>\.sdlc-skills-install.json`（含 `packVersion`/`kitVersion`/`templateVersion`、逐文件哈希与 `skillTreeDigests`、技能根外记录 `retiredLegacySkills`） | `0` 成功 / `-Check` 一致；`1` 同名冲突未加 `-Force`、`-Check` 检出漂移或目标目录缺失/为空。见下方冲突与旧目录保护细则 |
| `install-kit.ps1`（`sdlc-install/scripts/`） | S0 初始化 kit、日常 kit 升级、升级后健康检查 | 维护者 / R10（人工确认后执行；Agent 可先跑只读 `-Action check`） | **P0-先于业务写作**：新仓库写规格前必须 init；升级技能包后若 kit 契约/模板/引擎升级，须同步 upgrade kit | 技能包内 `sdlc-install/assets/kit` + `kit-policy.json`、目标 `-ProjectRoot`、开关 `-BackupConflicts`（仅 replace 冲突覆盖）、`-ApplyMigration`、`-Json`、`-Action init\|upgrade\|check` | 项目 `docs/00-governance/`、`docs/standards/`、模板、脚本（含 bundle）、`AGENTS.md` 托管块、`docs/00-governance/kit-manifest.json`（含哈希）、按需备份目录与迁移写入 | `0` 成功 / `check` 一致；`1` `check` 发现受管文件漂移；`2` 环境错误、目标未 init 或 `init` 存在未授权的 `replace` 冲突（managed/living/seed 不覆盖）；`3` 升级预检需确认迁移（加 `-ApplyMigration`）或迁移后仍有 error / 待重签 |
| `scripts/verify-kit.ps1`（仅源码仓） | 维护 / 发布前 | 包维护者、CI | **P1-发布门禁** | 源码仓 `manifest.yaml`（16 技能）与 kit 种子资产 | 只读输出校验报告（16 技能全 `sdlc-` 前缀、无残留无前缀目录、21 模板、7 脚本、18 规范 md、版本一致） | `0` 通过；非 0 失败 |
| `scripts/verify-supply-chain.mjs`（仅源码仓） | 维护 / 发布前 | 包维护者、CI | **P1-发布门禁**：`test-pack.ps1` 与完整测试通过后 | `package.json` 等版本声明、16 `SKILL.md`、`tools/gate/dist` 与 kit bundle、lockfile、CHANGELOG、契约计数 | 只读输出 10 项供应链 JSON 报告（版本一致、SKILL `<6144B`、bundle 哈希同步、AST 外部依赖仅 Node 内置、隔离无 `node_modules` 下 AJV 正反实测、lockfile v3、无开发机绝对路径/私钥、CHANGELOG 段落、契约计数） | `0` 10 项全过；非 0 失败 |
| `scripts/test-pack.ps1`（仅源码仓） | 维护 / 发布前 | 包维护者、CI | **P1-发布门禁** | 源码仓（在系统临时目录自建隔离沙箱，不动真实 `~/.agents/skills`） | 18 组黑盒安装/升级/幂等/冲突备份/旧目录安全退休/`-Check` 探测/薄包装端到端断言结果 | `0` 18 组全过；非 0 有组失败 |
| `tools/codegen/generate.mjs`（仅源码仓） | 修改 `contracts/` 或 CodeGen 源后 | 包维护者 | **P1-契约变更必跑**：改完契约立即运行 | `contracts/**`、`tools/codegen/lib/**` | 默认写盘重生成 59 个 CodeGen 产物（`manifest.yaml`、16 `SKILL.md`、`types.json`、卡片、`docs/00-governance/templates/` 套件镜像、`kit/AGENTS.md` 托管块等）；加 `--check` 只读比对磁盘字节 | 默认/`--check` 一致时 `0`；`--check` 检出漂移非 0。**禁止手改生成产物** |
| `tools/codegen/check-consistency.mjs`（仅源码仓） | 维护 / 提交前 | 包维护者、CI | **P1-门禁** | 上述 CodeGen `--check` + 契约一致性扫描 | 先跑 `generate.mjs --check`，再输出 JSON `{ ok, codegenCheck, violationCount, violations }` | `0` 且 `violationCount=0` 通过；违规 exit 1 |

**`install.ps1` 冲突、覆盖与旧目录安全退休规则（重要，直接回答“升级时旧 `grilling` 怎么办”）**：

- 同名技能目录已存在时，若不在本包清单保护内或用户传了未知目标冲突，默认**拒绝覆盖并退出 1**，需加 `-Force`；`-Force` 覆盖已有技能目录前会先备份到 `<Target>\.sdlc-backup\<时间戳>\<技能名>`。
- 对旧版无前缀的 `grilling`、`test-driven-development` 目录：**绝不盲目删除第三方同名技能**。仅当磁盘文件哈希与旧 `.sdlc-skills-install.json` 记录的安装哈希完全一致（证明是本包安装且本地未改动）时，才将其移动到 `<Target>\.sdlc-backup\<时间戳>\retired\` 安全退休并在新清单 `retiredLegacySkills` 登记；**第三方安装的同名技能或你本地改过的目录原样保留、绝不触碰**，只打印警告提示你自行决定（因为包内新技能已改名为 `sdlc-grilling` / `sdlc-test-driven-development`，不会与无前缀目录冲突，但插件加载器若按目录扫描仍可能同时看到两套）。
- `-Check` 对“确认归属本包但尚未安全退休”的旧目录会报 `[LEGACY]` 并退出 1；对第三方同名目录只告警不判失败。

典型调用示例（Windows PowerShell；`<PACK>` 换成你克隆的 `sdlc-skills` 仓库路径，`<SKILL_TARGET>` 换成你的技能目录）：

```powershell
# 1. 安装或强制升级技能包到指定技能根（覆盖前自动备份已存在技能；旧本包未改目录安全退休到 .sdlc-backup）
pwsh -NoProfile -File <PACK>/install.ps1 -Target <SKILL_TARGET> -Force
#    例如本机标准目录：pwsh -NoProfile -File D:\Development\sdlc-skills\install.ps1 -Target $HOME\.agents\skills -Force

# 2. 只读校验技能根是否与当前包完全一致（CI 与升级验收用；只检查不写入）
pwsh -NoProfile -File <PACK>/install.ps1 -Target <SKILL_TARGET> -Check

# 3. 新项目初始化 kit（在项目目录下执行；--ProjectRoot 也可显式指定）
pwsh -NoProfile -File <SKILL_TARGET>/sdlc-install/scripts/install-kit.ps1 -Action init -ProjectRoot D:\work\my-project -Json

# 4. 升级已有项目的 kit：先预检（可能返回 exit 3 提示需迁移），再加 -ApplyMigration 执行；仅 replace 类冲突被替换前备份，managed 合并、living/seed 保留本地，不因 -BackupConflicts 覆盖本地内容
pwsh -NoProfile -File <SKILL_TARGET>/sdlc-install/scripts/install-kit.ps1 -Action upgrade -ProjectRoot D:\work\my-project
pwsh -NoProfile -File <SKILL_TARGET>/sdlc-install/scripts/install-kit.ps1 -Action upgrade -ProjectRoot D:\work\my-project -BackupConflicts -ApplyMigration

# 5. 升级后检查项目 kit 是否与 manifest 一致（exit 0 = 一致，exit 1 = 有漂移）
pwsh -NoProfile -File <SKILL_TARGET>/sdlc-install/scripts/install-kit.ps1 -Action check -ProjectRoot D:\work\my-project -Json

# 6. （仅包源码维护者）契约改了之后重新生成并做供应链/一致性/安装测试
Set-Location <PACK>
node tools/codegen/generate.mjs
node tools/codegen/check-consistency.mjs
pwsh -NoProfile -File scripts/verify-kit.ps1
node scripts/verify-supply-chain.mjs
pwsh -NoProfile -File scripts/test-pack.ps1
```

#### （b）项目内统一引擎 `sdlc-gate.cjs` 的 17 个合法子命令

调用方式（在项目根目录下执行；`CJS` 指 `docs/00-governance/scripts/sdlc-gate.cjs`，等价也可用同目录 `sdlc-context.cjs` 调 `context`）：

- `node docs/00-governance/scripts/sdlc-gate.cjs <子命令> [子动作] [选项]`
- 加 `--json` 输出结构化 JSON 到 stdout（便于 CI 解析）；加 `--fail-on-warn`（或薄包装 `-Strict`）把 warn 也升级为阻断。
- 所有受 `GATE-ENV-NO-DOCS` 约束的检查类命令（`lint`/`trace`/`check`/`pre-release`/`exec`/`check-diff` 等），如果 `--path` 指向不存在路径、匹配不到任何受治理文档，或不传 `--path` 时全仓扫描到 **0 篇受治理文档**，都会报 `GATE-ENV-NO-DOCS` **exit 2**（拒绝空跑假绿）。
- `lint --rules` / `--exclude-rules` **不能过滤掉强制环境/版本规则**（`GATE-ENV-NO-DOCS`、`GATE-ENV-UNRECOGNIZED`、`INSTALL-VERSION-LOCK` 始终生效）；传入未知 `rule_id` 或未知 `exec` 子动作会 fail-closed 报 `GATE-ENV-UNRECOGNIZED` 并 **exit 2**。

| # | 子命令（及子动作） | 阶段 | 执行优先级 / 时机 | 由谁执行 | 核心参数（只用白名单 flag） | 输入 | 输出 / 写盘副作用与退出码 |
|---|---|---|---|---|---|---|---|
| 1 | `lint` | 全阶段（写文档、评审、合入、发布） | **P0-高频前置**：写/改完任何文档先跑；`review-submit`/`approve` 内部也会预检 | Agent 自检；CI 阻断 | `--path`/`--paths`（可重复）、`--rules`、`--exclude-rules`、`--junit`、`--junit-out`、`--openapi`、`--fail-on-warn`、`--scan-explicit-any`、`--json`、`--out` | 目标 md（或全仓受管文档）、`docs/00-governance/` 契约文件与 OpenAPI YAML | 规则 findings 清单、stdout 汇总、可选 `--junit-out` JUnit XML、`--out` 报告 JSON；只读不写目标文档。`0` 通过 / `1` 有 error（或带 `--fail-on-warn` 有 warn）/ `2` 环境或空跑 |
| 2 | `trace`（别名 `matrix` 完全同引擎映射） | S1–S7 追溯与准出 | **P0-硬门禁**：规格生效后、合入前、发布前；`pre-release` 内含 | Agent 自检、R10 维护矩阵、CI 阻断 | `--path`/`--paths`、`--junit <XML文件或目录>`（引擎 `firstVal` 只取一个 `--junit` 值；传目录时读取该目录直属 `*.xml` 不递归子目录）、`--openapi`、`--fail-on-warn`、`--all`（含 exec 族）、`--out`、`--junit-out`、`--json` | 受管文档、追溯矩阵 `traceability-matrix.md`、（可选）真实 JUnit XML | 5 条 `TRACE-*` 规则的结论（逐条精确含义见表下专框说明）；只读（不写矩阵正文，矩阵由 `sdlc-governance` 更新后本命令只读检查）。退出码同 `lint` |
| 3 | `matrix` | S1–S7 | 与 `trace` 完全等价（`cli.ts` 直接置 `command='trace'`） | 同 `trace` | 同 `trace` | 同 `trace` | 同 `trace`（输出 JSON 中 `command` 标识为 `trace`） |
| 4 | `check` | S1–S6 综合检查 | **P0-合入前**：默认一次跑 `lint` + `trace`；加 `--all` 扩为 `lint` + `trace` + `exec` 三族 | Agent 提交前自检、CI | `--all`、`--branch`、`--task`、`--openapi`、`--fail-on-warn`、`--out`、`--junit-out` | 受管文档、追溯矩阵、Git 分支/任务信息（`--all` 时） | lint+trace（`--all` 时含 exec）合并 findings 与退出码；只读 |
| 5 | `pre-release` | S7 发布准出 | **P0-发布放行硬门禁**：上线前最后一次必须 exit 0 | R8 发布负责人触发、Agent/CI 执行 | `--path`、`--openapi`、`--fail-on-warn`、`--out`、`--junit-out` | 全仓文档、`kit-manifest.json` 版本锁、`traceability-matrix.md`、`TR` 等 | 默认执行 `check`（lint+trace 全族 + 版本锁，如 `INSTALL-VERSION-LOCK`、`TRACE-TR-RELEASE-STATE`）；加 `--all` 额外包含 `exec` 族。只读；退出码 0/1/2 |
| 6 | `exec`（子动作 `cr` / `branch` / `scope` / `upstream` / `preflight` / `all`） | S5 编码前与 S5 过程中 | **P0-写码前硬门禁**：默认子动作 `all`；`preflight` 四组全开，是开工前标准动作 | Agent 每次开工与改代码前自检、CI | 子动作 + `--branch`、`--task`（任务编号或路径）、`--base`（对比基线分支/commit，如 `origin/main`）、`--files`（变更文件路径列表） | 当前 Git 分支、基线 diff 或 `--files`、`CR` 目录文件、任务包 `write_scope` 与上游状态 | `EXEC-CR-GATE`/`EXEC-BRANCH-GATE`/`EXEC-SCOPE-GATE`/`TASK-UPSTREAM-NOT-EFFECTIVE` 等 exec 族 findings；只读，0/1/2 |
| 7 | `docpack`（子动作 `build` / `refresh` / `verify`） | S4 任务拆解后、S5 每次写码前 | **P0-阻断**：TASK 改 §1 或 §2 `需读章节` 后必须 `build`/`refresh`（两者代码路径完全相同）；写码前必须 `verify` | Agent 在 `sdlc-to-tasks`/`sdlc-implement` 中执行 | `--path`（TASK 文件或目录）或 `--task <任务编号>`、`--allow-draft-upstream`（仅限测试/草稿拼装）、`--filter-fr`/`--filter-ac`/`--filter-module`（按行过滤生成切片并持久化到 TASK frontmatter `slice_filter`）、`--clear-filter`（清除持久化过滤） | TASK 文档 A 区、§2 `task-refs`（含 `定位` 与 `需读章节`）与上游文档 | `build`/`refresh`：重算并原子重写 §2 `版本`/`状态`/`校验值` 与 §3 `SDLC:GENERATED` 快照、同步 `write-scope` 表到 FM `write_scope`，并写入/更新 `slice_filter`；`verify`（默认子动作）：只读核对 `TASK-SLICE-SET-MATCH`、切片哈希、`TASK-UPSTREAM-NOT-EFFECTIVE`，且 CLI 传入的过滤参数必须与已持久化 `slice_filter` 一致（不一致 exit 1）。过滤会改变任务包正文/哈希，若 TASK 已 `effective` 须走 CR/重评重签。退出码 0 通过 / 1 不一致 / 2 找不到 TASK、非 build/refresh/verify 子动作或同时传 `--clear-filter` 与过滤参数 |
| 8 | `review-pack` | 所有走 `approve` 类型的评审发起前（16 类） | **P0-评审第一步**：目标定稿准备评审时先生成；源文档或上游改动后须重跑 | Agent 执行，产出给独立 Critic | `--file <目标md>`（或 `--target`）、`--mode independent\|self-review`（默认 `independent`）、`--reviewer <模型标识>`（**必填**，非占位文本）、`--bump patch\|minor\|major\|vX.Y`、`--out-dir <目录>`（默认 `.sdlc/review-packs`） | 目标文档 + 上游文档 + 项目 lint 配置 | 对 16 类可签发类型且目标/输出目录位于仓库内：在内存应用预评审状态（冻结 `signingVersion` 默认 `v1.0`、设置 `review.mode/decision`、写入 `upstream` 快照、向变更记录表追加一行）后算 `target_content_sha256`（内容哈希 `H`：`canonicalHashPayload` 从 frontmatter 中剔除 `status`、`approval`、`upstream` 以及 `review.decision/report/report_sha256`（**`version` 与 `review.mode` 计入哈希**），正文剔除 `**状态**`/`**文档状态**`/`**评审/确认**`/`**评审结论**` 粗体摘要行），剥离自辩节、`<!-- critic-exclude:begin -->...<!-- critic-exclude:end -->` 块与 HTML 注释后，写 `<out-dir>/<code>-<时间戳>-<hash8>.json` 与同名 `.md`。**受保护证据标题（Agent 参与/逐章自检结果/自检结果/完成门禁核对/检查证据）不会被当作自辩剥离**。**不回写目标文档**。缺 `--reviewer`、非法 `--mode` exit 2；对 CR/DELIVERY/TC/BUG/REVIEW 拒绝并 exit 1（零写盘） |
| 9 | `review-submit` | 独立 Critic 交回结果后（16 类） | **P0-评审第二步**：紧跟 `review-pack` 之后；被拒后改完必须重新从 `review-pack` 开始 | 评审协调方（Agent 机械录入，严禁篡改 Critic 裁决）执行 | `--file <目标md>`、`--report <critic-result.json>`（兼容 `--target`、`--rubric-file`）、可选 `--reviewer <评审人标识>` | 目标文档当前状态 + 独立 Critic 按 `REVIEW_RESULT_SCHEMA` 输出的 JSON | 校验：① 当前目标+上游重算哈希 == `target_content_sha256`（不等则 `UPSTREAM-STALE` exit 1）；② JSON Schema（禁多余字段）与 6 个语义 Rubric 覆盖（漏项拒绝）；③ 评审人标识取 `--reviewer` 或 JSON `reviewer_agent_model`：不能为空/占位词/角色或大写短代码（正则 `^(TO\|R\d{1,2}\|[A-Z]{1,5})$`），`independent` 模式下还不能是 `作者本人`/`本人`/`self`（忽略大小写）或去括号备注后等于目标 `author`；④ 脚本独立重算裁决（不信自报 `verdict_summary`）：任一 `unknown` 或任一 `P0 fail` → `不通过`（两者均不可被例外豁免）；否则若有 `P1 fail` 但任一缺少有效已批准 `exception_id` → `不通过`；否则若存在任何 `fail`（全部 P1 fail 均已被有效例外覆盖，或仅有 `P2 fail`）→ `有条件通过`；全 `pass` → `通过`；⑤ 结论非 `不通过` 时目标模拟机器 `lint` 必须 0 error。目标与报告路径必须位于仓库内。通过后回写目标 `version`/`review`/`status`（draft→in_review）并新建 `docs/00-governance/reviews/review-YYYYMMDD-NNN-<slug>.md`（`REVIEW` 报告自身 `status`：通过/有条件通过为 `effective`，否则 `in_review`），两份原子写入、任意一份写盘失败整体回滚，并断言内容哈希不变。退出码 **`0` = 提交受理成功（只要 Schema/覆盖/哈希/模拟 lint 通过就写盘并返回 `reviewDecision`；结论为 `不通过` 时也返回 0，但目标仍是 `in_review`，后续 `approve` 会因结论非 `通过/有条件通过` 拒绝）** / `1` = 提交校验失败（哈希过期、Schema/6 Rubric 未全覆盖、独立性问题、非 `不通过` 时目标 lint 有 error、生成报告自检失败等，全部零写盘）/ `2` = 参数缺失 |
| 10 | `approve` | 16 类可签发文档的生效时刻 | **P0-不可逆门禁（原子可回滚）**：`review-submit` 通过后，由非作者真人执行 | **必须是真人签发人**（`.sdlc/owners.yaml` 登记的姓名或 `id`，且 ≠ `author`） | `--file <目标md>`、`--signer <姓名或id>`、可选 `--date <YYYY-MM-DD>`（默认当天） | 目标文档、绑定的 `REVIEW` 报告（`review.report`）、上游快照、`owners.yaml`、全仓当前文档 | 内部依次执行：定位与 `kit-manifest.json` 版本锁（step0，exit 2）→ 签发人白名单且非作者（step1）→ 计算内容哈希 `H` 并校验评审证据（step3：报告存在且为 REVIEW、要求独立签发的类型 `review.mode` 须 `independent`、结论为 `通过`/`有条件通过`、`reviewed_target_sha256` 与 `report_sha256` 匹配、报告 lint 0 error）→ 上游新鲜度（step4，`UPSTREAM-STALE`；已 `deprecated` 上游移除不报错）→ 开放问题闭环（step5）→ SemVer 与变更记录末行版本一致（step6）→ **step2 全仓模拟签发 lint 预检（含本目标签发生效的 overlay 跑全仓 lint，必须 `exitCode === 0`，因此仓内其它文档有 lint error 也会拦截本次签发）** → step7 原子写入 `status: effective`、真人 `approval`、自动重建头部粗体摘要行、重解析自检（失败回滚）、追加审计日志 `.sdlc/approval-audit.jsonl`。16 类：PRD、MOD、FEAT、TD、ADR、API、DB、UIUX、TASK、TP、TR、ITER、RELEASE、RUNBOOK、INCIDENT、SECURITY。**其余 5 类（CR/DELIVERY/TC/BUG/REVIEW）入口直接拒绝，exit 1 且零写盘** |
| 11 | `migrate` | 老项目升级 v2 / 文档结构治理迁移 | **P1-先 dry-run 后落盘**：`install-kit.ps1 -Action upgrade` 内部也会按需调用 | R10/维护者（人工确认后 `--write`） | `--path`（限定子集，可多次）、`--write`、`--date`、`--json` | 项目内现有 `docs/` 文档 | 默认 **DRY-RUN 只输出不落盘**：打印 `scanned/changed/unchanged/written` 与迁移计划；`--write`（或 `--apply`）实际写盘——补全 frontmatter、迁移旧字段/章节、收敛变更记录，并把无 v2 签发哈希绑定的旧“已生效”诚实退回 `in_review`（`legacy_review.legacy_unverified: true`，绝不伪造 approval，后续须重新评审签发）。退出码：报告 `ok=true` 为 `0`，仍有阻断项为 `1` |
| 12 | `context`（子动作 `build`；或直接 `node .../sdlc-context.cjs build ...`） | S1–S7 每个技能动笔前 | **P1-每次任务开始先装配**：替换“全文灌入”，按技能精准取切片与 P0 卡片 | Agent（各 `sdlc-*` 技能 §3 标准动作） | `--skill <16个技能名之一>`（**必填**）、可选 `--feature <已存在FEAT-...>`、`--task <已存在TASK-...>`、`--tags t1,t2`、`--max-tokens 1200`、`--out <输出md路径>` | 当前项目文档与 `contracts/cards` 规则卡片、`skillBaselines` | 非 `--json` 且未给 `--out` 时默认把 Markdown 上下文包直接输出到 stdout，加 `--out` 时写 Markdown 到指定文件，`--json` 时输出含 `markdown`/`omittedNonP0Ids` 等字段的对象。只读，成功 exit 0。**fail-closed：缺 `--skill`、未知技能、`--feature`/`--task` 不存在一律 exit 2，不再回退默认 `sdlc-coding`**；`p0Injected/p0Coverage` 按真实注入计算 |
| 13 | `inventory` | 任意阶段盘点资产 | **P2-按需**：R10 盘点文档数量/状态/编号时使用 | Agent / R10 / 人工 | 无专有必填参数（支持全局 `--repo-root`、`--out` 等通用参数） | `docs/` 下受管文档 | 生成 Markdown 文档清单；非 `--json` 时输出 Markdown 到 stdout（也可配 `--out <文件>` 落盘清单 md），只读，exit 0 |
| 14 | `dependency-index` | 影响分析与升级前 | **P2-按需（CR 前必用）**：提 CR、迁移或批量重签前查依赖方向 | Agent / R10 | `--write`（不加则 dry-run 不写盘）、`--out <路径>`（指定索引文件落盘位置） | `docs/` 下文档 frontmatter `upstream` 与正文引用 | 文档依赖方向索引（上游 ← 下游）。默认只输出 dry-run 报告与内容预览，`--write` 才写索引文件（`--out` 指定路径，默认路径由引擎决定）。只读模式 exit 0 |
| 15 | `sync-standards` | S0 基座同步、规范更新 | **P1-谨慎写盘**：规范源升级后同步到项目 `docs/standards/`，默认 dry-run | R10 / 维护者人工确认 | `--source-dir <kit的docs/standards>`（兼容 `--source`；缺省查环境变量 `SDLC_KIT_STANDARDS` → `~/.sdlc-skills/current.json` 的 `kitPath`）、`--target-dir`（默认项目 `docs/standards`）、`--write`、`--force-shrink` | 源规范目录 + 项目现有 `docs/standards` | 比对源与目标规范文件差异，输出精确区分 `created` / `updated` / `unchanged` / `obsolete`（目标多余文件仅列入 `obsolete` 报告、不自动删除）；默认 dry-run 只报告，`--write` 只写入实际新增/变更的文件（不会因无变化文件触碰磁盘）；目标文件数缩减超 50% 拒绝防误清空，须显式加 `--force-shrink`。源目录找不到 exit 2；返回 `rep.exitCode` |
| 16 | `check-diff` | S5/S6 MR 合入与增量门禁 | **P0-MR 增量检查**：代码/文档 MR 对基线分支跑增量门禁 | CI Runner / Agent | `--base <基线分支/commit>`（不传由引擎默认）、`--files f1,f2`（显式变更文件）、`--mode check`（默认 check，也可 `lint`）、`--junit <XML>`、`--branch <分支>`、`--junit-out`/`--out` | Git diff（或 `--files`）涉及文档与代码、JUnit XML（若传） | 对变更范围执行 `check`（lint+trace，含 `TRACE-COVERAGE-JUNIT`/`TRACE-COVERAGE-ALL-ITEMS` 等按 `--mode` 裁剪）并支持 `--junit-out`/`--out` 输出报告；**纯代码/配置 MR 不涉及受治理 Markdown 时直接 exit 0，输出 `extra.skippedReason="no-governed-markdown-changes"`**；显式 `--files` 时 DB SQL 扫描仅限指定文件；只读，0/1/2 |
| 17 | `metrics` | S7 复盘与阶段性质量度量 | **P2-按需（里程碑/试点后）**：衡量逃逸率与上下文压缩效果，遵守统计诚实边界 | R10 / 质量负责人 | `--input <metrics-input.json>`（指标数据 JSON）、`--freeze-baseline`（首次冻结基线）、`--write`（写 Markdown 报告）、`--out <输出md路径>` | 指标输入 JSON（结构见下方示例，含 `dataSource`/`baseline`/`escape` 等） | 计算 EDD/100FR 压降比与 Wilson 95% 置信上限、Golden 召回/误报、变异击杀率、上下文装配压降。**只读，不创建 `.sdlc` 目录**；默认只输出 Markdown 报告到 stdout；加 `--write` 才把报告写到 `--out` 指定路径（默认 `docs/00-governance/quality-metrics.md`）。基线首次 `--freeze-baseline` 写入 `.sdlc/metrics-baseline.json` 并记 `sha256`/`frozenAt`。退出码：`baselineUntouched=false`（基线被篡改）→ **3**；其余正常计算（即使统计样本不足未达宣称门槛）→ **0**（看报告中 `claimed100xSupported` 布尔值） |

> **`trace` 族 5 条规则的源码级精确含义**（均取自 `tools/gate/src/rules/trace.ts`，避免与字面猜测混淆）：
> 1. **`TRACE-GRAPH-FIELDS-ONLY`**：结构化表（如 FEAT 依赖关系表的对象）与**正文散文（非表格、非注释）中的编号字面量**（`PRD/MOD/FEAT/FR/AC/TD/ADR/API/DB/TASK/TP/TC/TR/BUG` 等前缀，`CR` 和 `EX` 除外）若指向库中不存在的编号：`status: effective` 文档报 **error**；`draft`/`in_review` 文档且格式合法时降为 **warning**（加 `--fail-on-warn` 同样阻断！）。
> 2. **`TRACE-ORPHAN-MATRIX`**：追溯矩阵文件必须存在、主表（锚点 `traceability-main`）必须含全部 **16 个契约列名**、主表「特性」列不能引用不存在的 FEAT，且**范围内所有非 `deprecated` 的 `FEAT` 都必须作为结构化行出现在主表「特性」列**（漏登一个 FEAT 即报“孤立特性” error）。
> 3. **`TRACE-TR-RELEASE-STATE`**：检查矩阵主表 `状态` 列与测试报告/发布版本一致性——`状态` 为 `待测试`/`已验收`/`已上线` 时，`测试报告` 列必须匹配真实 `TR` 且 `TR.status === effective`、`准出结论` 为 `通过`（或 `有条件通过` 且 FM `exception_ids` 非空且全部有效）；`状态` 为 `已上线` 或 `发布版本` 列填了有效版本号（非 `—/无/待定/未发布`）时，必须存在 `effective` 的 `RELEASE` 且其 `release-scope` 表「特性」列含该 FEAT。未到阶段不要乱把矩阵「状态」写成「已上线」。
> 4. **`TRACE-COVERAGE-ALL-ITEMS`**：检查**矩阵 §2 的 17 项检查表**（表头含 `检查项` 与 `结论`）：检查项文本必须与契约 `matrix.json` 的 `checks21`（10 项）+ `checks22`（7 项）**逐字相等**、17 项缺一不可、不重复、不自造；`结论` 只能是 **`是` 或 `不适用`**（模板默认 `待填` 直接报错！）；**若表头含 `证据` 列**则每行证据必须非空且非 `—`/占位词（模板默认 3 列 `检查项 | 判定方式 | 结论` 无 `证据` 列时不强检证据列，但建议把核对依据写进 `判定方式`）。
> 5. **`TRACE-COVERAGE-JUNIT`**：① 范围内 `TC` 表每行 `关联验收标准` 必须含合法 AC 编号（禁“不覆盖/未覆盖”等否定字样）且在全库 AC 表中存在；② `自动化测试标识` **不能为空或 `—`**——自动化用例填 JUnit 标识（多个用空格/逗号/顿号/分号分隔），纯人工用例填 `人工`（但填 `人工` 时要求 `结果` 为 `通过`/`passed` 且 `证据` 非空非占位，故**未执行的人工用例在全量 trace 下会报错**，防止未测冒充已测）；③ 每个 AC 至少被 1 条 TC 关联（防孤立 AC）；④ JUnit XML 比对两种触发方式：a) 存在 `TR` 且在 `| 字段 | 内容 |`（或 `| 项 | 内容 |`）键值表中写了 `JUnit 证据`（也可写 `测试批次`/`覆盖特性`）指向有效 XML；b) **CLI 显式传 `--junit <路径>`**（核对范围内全部非人工 TC）。比对时把每个 `自动化测试标识` 与 XML `<testcase>` 的候选字符串 **`name`、去参数括号 `plainName`、`classname#name`、`classname#plainName`、`classname.plainName`** 做**精确相等**匹配（推荐固定写 `全限定类名#方法名`），且匹配项在要求批次（若指定 `测试批次` 则匹配 `testsuite` 的 `name`）中至少一条 **`passed`**（不含 `<failure>`/`<error>`/`<skipped>`）。**门禁不靠扫描 Java `@Tag` 决定 TC↔JUnit 匹配；`@Tag("AC-...")` 是人类可读好习惯，真正驱动机器核对的是 `TC` 表「关联验收标准」「自动化测试标识」两列与 XML testcase 的真实对应。**

**`metrics` 输入 JSON 与典型调用示例**（字段名来自 `tools/gate/src/gov-tools.ts` 实际读取键）：

```json
{
  "dataSource": "measured",
  "baseline": {
    "escape": { "escapeCount": 20, "frTotal": 200, "byStage": {} }
  },
  "escape": { "escapeCount": 0, "frTotal": 200, "byStage": {} },
  "golden": { "totalBySeverity": {}, "recalledBySeverity": {}, "falsePositiveCount": 0, "negativeTotal": 0 },
  "mutation": { "killed": 0, "total": 0, "p0Killed": 0, "p0Total": 0 },
  "review": { "byType": {} },
  "context": { "samples": 20, "docpackVerify": { "passed": 20, "total": 20 } }
}
```

> 说明：`claimed100xSupported` 为 `true` 的硬条件（全部由代码计算）：① 已冻结基线且哈希未被篡改（`baselineFrozen && baselineUntouched`）；② 当前 `dataSource` 为 `measured` 或 `pilot`；③ 基线 `dataSource` 为 `measured`、`pilot` 或冻结时默认的 `pre-pilot-frozen`；④ 当前 `escape.frTotal >= 200`；⑤ 基线每百 FR 逃逸数 `> 0`；⑥ 当前逃逸率的 **Wilson 95% 置信上限**小于基线每百 FR 逃逸率的 **1%**。`frTotal < 200` 时报告会明确提示“尚未达到统计显著，不得对外宣称已实测压降 100 倍”。上面 JSON 仅演示字段结构（`mutation`/`golden`/`context` 字段缺失或填 0 不影响 EDD 计算），真实填报必须来自真实测量，严禁把演示数当实测结论。

**17 个子命令典型调用示例**（统一在项目根目录执行；路径用 `docs/...` 示例，请替换为你的真实文档路径）：

先定义路径变量方便复制（PowerShell 或 bash 均可按需调整，这里给 PowerShell 写法）：

```powershell
$CJS = "docs/00-governance/scripts/sdlc-gate.cjs"
```

```powershell
# ── 1. lint：单篇/目录/全仓检查 + JUnit/JSON 报告落盘 ──
node $CJS lint --path docs/requirements/auth --fail-on-warn
node $CJS lint --rules REQ-LAYERING-AST --path docs/requirements --scan-explicit-any
node $CJS lint --junit-out .sdlc/reports/lint-junit.xml --out .sdlc/reports/lint.json --json

# ── 2 / 3. trace 与 matrix（两者等价）：追溯图、矩阵覆盖与 JUnit 关联 ──
node $CJS trace --fail-on-warn
node $CJS trace --junit target/surefire-reports/TEST-com.riccon.auth.CardFreezeServiceTest.xml
node $CJS matrix --path docs/00-governance/traceability-matrix.md

# ── 4. check：lint + trace（--all 再含 exec 族）──
node $CJS check --fail-on-warn
node $CJS check --all --branch feat/auth/TASK-AUTH-02-01 --task TASK-AUTH-02-01

# ── 5. pre-release：发布准出全量门禁（版本锁 + lint + trace，--all 含 exec）──
node $CJS pre-release --fail-on-warn --junit-out .sdlc/reports/pre-release-junit.xml

# ── 6. exec：开工前 preflight（四组全开）与单独子动作 ──
node $CJS exec preflight --task TASK-AUTH-02-01 --branch feat/auth/TASK-AUTH-02-01 --base origin/main
node $CJS exec cr --task TASK-AUTH-02-01
node $CJS exec branch --branch feat/auth/TASK-AUTH-02-01
node $CJS exec scope --base origin/main --files src/main/java/com/riccon/auth/CardFreezeService.java
node $CJS exec upstream --task TASK-AUTH-02-01

# ── 7. docpack：build/refresh（同义）生成 §3 快照并持久化 slice_filter；verify（默认）写码前只读核验且过滤参数须与已持久化一致；--clear-filter 清除过滤 ──
node $CJS docpack build --path docs/tasks/auth-task-02-01-freeze.md --filter-module MOD-AUTH
node $CJS docpack verify --path docs/tasks/auth-task-02-01-freeze.md --filter-module MOD-AUTH
node $CJS docpack refresh --task TASK-AUTH-02-01 --clear-filter
node $CJS docpack verify --path docs/tasks/auth-task-02-01-freeze.md

# ── 8. review-pack：生成评审包（16 类可签发文档；不改写目标；--reviewer 必填，缺失/占位 exit 2）──
node $CJS review-pack --file docs/requirements/prd-100-auth.md --mode independent --reviewer critic-claude-4
node $CJS review-pack --file docs/tasks/auth-task-02-01-freeze.md --mode independent --reviewer critic-claude-4 --bump patch --out-dir .sdlc/review-packs

# ── 9. review-submit：提交独立 Critic 产出的 JSON（Critic 报告格式见 §8）──
node $CJS review-submit --file docs/requirements/prd-100-auth.md --report .sdlc/review-packs/critic-prd-100-result.json --reviewer critic-claude-4

# ── 10. approve：由 owners.yaml 登记的非作者真人执行（示例：author 为李聪，签发人王芳）──
node $CJS approve --file docs/requirements/prd-100-auth.md --signer 王芳

# ── 11. migrate：老文档迁移先 dry-run，确认后加 --write（写后退回的 in_review 需重新走评审签发）──
node $CJS migrate --path docs/requirements
node $CJS migrate --path docs/requirements --write

# ── 12. context build：务必显式传 --skill（--feature 传 FEAT 编号如 FEAT-AUTH-01，不要传 FR 三段编号）──
node $CJS context build --skill sdlc-to-tasks --feature FEAT-AUTH-01 --max-tokens 1200
node $CJS context build --skill sdlc-implement --task TASK-AUTH-02-01 --out .sdlc/context-implement.md
node docs/00-governance/scripts/sdlc-context.cjs build --skill sdlc-grilling

# ── 13. inventory：输出受管文档 Markdown 清单 ──
node $CJS inventory --out .sdlc/reports/inventory.md

# ── 14. dependency-index：先 dry-run 看依赖方向，确认后 --write 写索引 ──
node $CJS dependency-index
node $CJS dependency-index --write --out docs/00-governance/dependency-index.md

# ── 15. sync-standards：同步 kit 规范到项目 docs/standards（默认 dry-run，--write 才写）──
node $CJS sync-standards --source-dir "$HOME/.agents/skills/sdlc-install/assets/kit/docs/standards"
node $CJS sync-standards --source-dir "$HOME/.agents/skills/sdlc-install/assets/kit/docs/standards" --write

# ── 16. check-diff：MR 增量门禁（对比 origin/main）──
node $CJS check-diff --base origin/main --mode check --junit target/surefire-reports/TEST-auth.xml --junit-out .sdlc/reports/check-diff-junit.xml

# ── 17. metrics：计算质量指标与“100 倍”宣称校验（--freeze-baseline 仅首次建基线用一次）──
node $CJS metrics --input .sdlc/metrics-input.json
node $CJS metrics --input .sdlc/metrics-input.json --freeze-baseline --write --out docs/00-governance/quality-metrics.md
```

#### （c）项目内 7 个薄包装 `.ps1`（给人类和 CI 的参数别名壳）

位置：`docs/00-governance/scripts/*.ps1`。共同点：**只做参数翻译后调用 `node sdlc-gate.cjs <子命令>` 并原样透传退出码**；未传 `-Root` 时自动推导仓库根；找不到 Node 或 bundle 时返回 `2`。除下表显式列出的参数外，需要传其它引擎 flag 时请直接用上一节的 `node .../sdlc-gate.cjs` 裸命令。

| 薄包装脚本 | 映射引擎子命令 | 阶段 | 执行者 | 执行优先级 | 支持的薄包装参数与精确映射 | 输出 |
|---|---|---|---|---|---|---|
| `doc-lint.ps1` | `lint` | 全阶段 | Agent / CI / 人工 | **P0-高频** | `-Path` / `-Files` / `-FilePath` / `-File` → `--path`；`-Root` → `--repo-root`；`-Strict` 或 `-RequireComplete` **都只映射为 `--fail-on-warn`**（不会加 trace 覆盖检查）；`-IncludeRules` / `-Rule` → `--rules`；`-ExcludeRules` → `--exclude-rules`；另透传 `-Json` 等通用参数 | `lint` 结果与退出码（0/1/2） |
| `check-req-layering.ps1` | `lint --rules REQ-LAYERING-AST --scan-explicit-any` | S1 需求写作与评审 | R1 / Agent / CI | **P0-需求层必过** | `-Path`（需求目录或文件，默认 `docs/requirements`）→ `--path`；只查“需求层零技术细节”这一条 AST 规则，不替代全量 `doc-lint.ps1` | 需求技术词泄漏（SQL、接口路径、超时/类型/类名等）findings；0/1/2 |
| `check-traceability.ps1` | `trace` | S1–S7 追溯与准出 | R10 / Agent / CI | **P0-追溯硬门禁** | `-Path` → `--path`；`-Strict` → `--fail-on-warn`；`-Root` → `--repo-root`；**不支持 `-RequireComplete`**（传入会透传成未知参数报 exit 2）；追溯覆盖本身已由 `trace` 的 `TRACE-COVERAGE-ALL-ITEMS`（17 项检查）强制检查 | `trace` findings 与退出码 |
| `docpack.ps1` | `docpack <action>` | S4 TASK 生成快照、S5 编码前验证 | Agent / R6 | **P0-写码前** | `-Action build\|refresh\|verify`（作为位置子动作传入，默认 `verify`）；`-Path` / `-TaskFile` → `--path`；`-Task` → `--task`；`-Root` → `--repo-root`；`-Force` 参数**被忽略**（不强制绕过上游生效门禁）；无 `-AllowDraftUpstream` 形参，需测试沙箱放行请直接调裸 CLI | `docpack` build 写入的 TASK §2/§3 或 verify 结果；0/1/2 |
| `doc-inventory.ps1` | `inventory` | 任意阶段盘点 | R10 / Agent | **P2-按需** | `-Root` → `--repo-root`；`-Json` → `--json`（注意：默认 `inventory` 不带 `--json` 时 stdout 是 Markdown） | 文档清单（Markdown 或 JSON） |
| `build-dependency-index.ps1` | `dependency-index` | 影响分析前 | R10 / Agent | **P2-按需** | `-Write` 或 `-Update` → `--write`；`-Out` 或 `-OutPath` → `--out`；**不支持 `-OutputPath`**（传了报 exit 2）；不加 `-Write` 只 dry-run | 依赖方向索引输出；默认 exit 0 |
| `sync-standards.ps1` | `sync-standards` | S0 / 规范升级 | R10 / 维护者 | **P1-规范同步** | `-SourceDir` 或 `-Source` → `--source-dir`（kit 的 `docs/standards` 路径）；`-TargetDir` 或 `-Target` → `--target-dir`；`-Write` 或 `-Apply` → `--write`；`-ForceShrink` 或 `-Force` → `--force-shrink` | 同步结果报告；0 成功、非 0 失败或环境错 |

典型调用示例：

```powershell
$SCR = "docs/00-governance/scripts"

# 1. 文档 lint：严格模式（warn 也算失败）+ 指定目录；需求层专门扫描零技术细节
pwsh -NoProfile -File $SCR/doc-lint.ps1 -Path docs/requirements/auth -Strict
pwsh -NoProfile -File $SCR/doc-lint.ps1 -Path docs/tasks/auth-task-02-01-freeze.md -IncludeRules LINT-PLACEHOLDER-ZERO,LINT-SECTIONS-EXACT
pwsh -NoProfile -File $SCR/check-req-layering.ps1 -Path docs/requirements

# 2. 追溯检查（不要加 -RequireComplete；需要 warn 阻断就加 -Strict）
pwsh -NoProfile -File $SCR/check-traceability.ps1 -Strict
pwsh -NoProfile -File $SCR/check-traceability.ps1 -Path docs/00-governance/traceability-matrix.md

# 3. 任务包快照生成与编码前验证
pwsh -NoProfile -File $SCR/docpack.ps1 -Action build -Path docs/tasks/auth-task-02-01-freeze.md
pwsh -NoProfile -File $SCR/docpack.ps1 -Action verify -Task TASK-AUTH-02-01

# 4. 文档盘点与依赖索引（默认 dry-run，确认后加 -Write）
pwsh -NoProfile -File $SCR/doc-inventory.ps1
pwsh -NoProfile -File $SCR/build-dependency-index.ps1 -Out docs/00-governance/dependency-index.md
pwsh -NoProfile -File $SCR/build-dependency-index.ps1 -Write -Out docs/00-governance/dependency-index.md

# 5. 规范同步（-Source 指向 kit 的 docs/standards；默认 dry-run，-Write 才落盘）
pwsh -NoProfile -File $SCR/sync-standards.ps1 -Source "$HOME/.agents/skills/sdlc-install/assets/kit/docs/standards"
pwsh -NoProfile -File $SCR/sync-standards.ps1 -Source "$HOME/.agents/skills/sdlc-install/assets/kit/docs/standards" -Apply
```

### 4.6 16 个 Skill 标准最佳实践 Prompt（六要素任务说明）

以下 16 份 Prompt 与 **§4.4 分工总表的顺序和编号 1–16 完全一一对应**，均按项目《Agent 协作与使用规约》的任务说明六要素编写（`【目标】`、`【范围】`、`【允许执行的操作】`、`【禁止执行的操作】`、`【应读取的规范与上下文】`、`【交付物形式与验收门禁】`），并把实测踩坑点直接写进禁止条款（例如：不给 CR/DELIVERY/TC/BUG 调 `approve`、不让 Critic 写 4 位序号例外号 `EX-...` 或全大写短模型代码、不手改 §3 快照、不往 TASK 加 `version` 字段、不虚构 `gate check --stage` 命令）。

**使用方式与调优建议**：

1. 在已安装对应技能的 Agent 会话中，直接整块复制 `text` 代码块发送（首行已点名要用的技能，Agent 会加载该技能 `SKILL.md`）。
2. 块上方“契约依据”行由本仓库 `contracts/docs/types.json` 与真实模板自动生成，给出该技能产物的模板文件名、固定 H2 序列、示例落位与必填字段，方便你核对 Agent 产出是否跑偏。
3. 把示例中的业务目标、模块名、编号、文件路径、`write_scope` 和 `author` 换成你的真实业务值；**但请保留结构约束**（非作者真人 `approve`、上游 `effective` 前置、`docpack verify` 与 `exec preflight` 写码前必过、Critic JSON 6 Rubric 全覆盖）。
4. 若同一任务涉及多份文档（例如先 PRD 再 MOD 再 FEAT），**建议拆成顺序会话或在 Prompt 中写明“逐级生效后再写下一级”**——一次性让 Agent 并行写完三级再补评审，容易在 Critic 或上游生效门禁上返工。

#### 4.6.1 `sdlc-install`（S0 环境与 kit 基座安装/升级）

**适用时机**：新项目首次接入 `sdlc-skills`，或技能包/kit 升级。安装动作改的是文件系统与工程基座，**执行前向用户展示目标路径与备份策略并获确认**。

```text
请使用技能 sdlc-install 执行以下任务（严格按该技能 SKILL.md 与 install.ps1 / install-kit.ps1 实际参数执行）。

【目标】
为项目 D:\work\my-project 完成 sdlc-skills v2.0.0 的 kit 初始化（或升级前检查），并验证项目 kit 与技能安装根一致可用。
本次业务背景：后续将在该项目内按 SDLC 全流程研发“账户认证与卡片安全（auth 域）”系统。

【范围】
- 技能安装根：<SKILL_TARGET>（例如 D:\tools\agent-skills；若需装到默认用户目录请先征得我确认，确认后才写 ~/.agents/skills）。
- 项目 kit 目录：D:\work\my-project 下的 docs/00-governance/、docs/standards/、docs/README.md、README.md（仅 seed 新增时）、AGENTS.md 的 SDLC-KIT:MANAGED 托管块。
- 仅允许改上述 kit 与安装根路径；严禁触碰 src/、pom.xml、package.json 等业务代码与构建配置，除非我另行明确授权。

【允许执行的操作】
1. 先只读探查：确认 node -v 主版本 >= 20、pwsh 可用；检查 <SKILL_TARGET> 是否已有本包 .sdlc-skills-install.json 记录，以及是否存在旧无前缀 grilling/、test-driven-development/ 目录。
2. 执行技能安装：pwsh -NoProfile -File D:\Development\sdlc-skills\install.ps1 -Target <SKILL_TARGET>；若报同名冲突 exit 1，先列出冲突目录清单向我汇报，只有在我明确同意后才追加 -Force（会自动备份到 <SKILL_TARGET>/.sdlc-backup/<时间戳>/）。
3. 在项目根执行安装预检：`pwsh -NoProfile -File <SKILL_TARGET>/sdlc-install/scripts/install-kit.ps1 -Action check -ProjectRoot D:\work\my-project -Json`（若返回未初始化 exit 2，属预期，继续 init）。
4. 新项目初始化执行：`pwsh -NoProfile -File <SKILL_TARGET>/sdlc-install/scripts/install-kit.ps1 -Action init -ProjectRoot D:\work\my-project -Json`；若 init 报同名文件冲突 exit 2，汇报冲突文件并询问我是否加 -BackupConflicts 后重跑，不得擅自覆盖。
5. 若是已有项目升级：先跑不带 -ApplyMigration 的 -Action upgrade 预检；返回 exit 3（需迁移确认）或提示模板/主版本升级时，如实展示迁移影响（旧“已生效”无 v2 签发哈希的文档会退回 in_review 待重签），征得用户确认后才执行 -Action upgrade -ProjectRoot ... -BackupConflicts -ApplyMigration。
6. 安装后运行只读验收：install.ps1 -Target <SKILL_TARGET> -Check、install-kit.ps1 -Action check -ProjectRoot D:\work\my-project，以及在项目根执行 `node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/00-governance --repo-root D:\work\my-project`。
7. 给我一份需要我人工填写的 .sdlc/owners.yaml（真实姓名/id）与 .sdlc/roles.yaml 建议模板（若文件尚不存在可生成带注释说明的初始文件供我填真人姓名，禁止编造王芳/张三以外的虚构已批准状态）。

【禁止执行的操作】
- 严禁删除或覆盖第三方安装的同名无前缀 grilling/、test-driven-development/ 目录，也严禁覆盖本地修改过且哈希与旧安装记录不一致的旧目录（本包未改动的旧目录由 install.ps1 自动退休到 .sdlc-backup 即可）。
- 严禁手改 AGENTS.md 的 <!-- SDLC-KIT:MANAGED:BEGIN --> 到 END 托管块内容、docs/00-governance/scripts/*.cjs、docs/00-governance/templates/ 或 docs/standards/ 规范正文（规范自定义请放独立项目文件或 PROJECT:CUSTOM 区）。
- 严禁覆盖 living 文件（docs/00-governance/traceability-matrix.md、design-decisions.md、error-codes.yaml）。
- 严禁把 exit 3（需迁移确认或迁移后仍有 lint error / 待真人重签）说成“安装成功且全部生效”；迁移退回 in_review 的文档严禁代跑 approve 恢复 effective。
- 严禁执行任何不存在的命令（如 gate check --stage init）。

【应读取的规范与上下文】
- 技能 sdlc-install 的 SKILL.md 全文。
- 技能包根 manifest.yaml（packVersion/kitVersion/templateVersion 与 16 个技能名）、sdlc-install/assets/kit/kit-policy.json（replace/managed/living/seed 四类策略）。
- 项目现有 AGENTS.md（检查 PROJECT:CUSTOM 是否完好）、.gitignore、.git 当前状态。
- 参考文档：包 README.md §2 快速开始、§4.5「（a）仓库级安装/维护脚本」、§5/§6 升级策略（当前版本对应 §5 kit 保护策略、§6 升级步骤）。

【交付物形式与验收门禁】
1. 输出执行报告：每条实际执行命令、真实退出码、新建/修改/备份的文件路径清单（以及写入 .sdlc-backup 的备份位置）。
2. 明确列出旧版 grilling / test-driven-development 的处理结果（已安全退休到哪个备份路径，或属于第三方/已本地修改而原样保留）。
3. 机器门禁证据：install.ps1 -Check 实测 exit 0；install-kit.ps1 -Action check 实测 exit 0；kit lint 退出码与 findings 摘要（若 lint 因尚未创建业务文档而报 GATE-ENV-NO-DOCS exit 2，须明确区分这是“尚无业务文档”的正常空仓信号而非安装损坏）。
4. 交接清单：需要我接下来人工完成的动作（填 owners.yaml 真人姓名、决定是否把迁移退回的文档重新评审 approve、授权 git 提交基座变更）。
```

#### 4.6.2 `sdlc-governance`（全程追溯矩阵、角色登记、评审协调与质量度量）

**适用时机**：每批上游规格生效后维护追溯矩阵；组织 Critic 评审；里程碑统计逃逸率与上下文压缩效果。评审报告**只能由 `review-submit` 生成**。

```text
请使用技能 sdlc-governance 执行以下任务（严格按该技能 SKILL.md 与 docs/00-governance/traceability-matrix.md 模板契约执行）。

【目标】
围绕 auth 域“账号密码登录与风控保护”特性（PRD-100 → MOD-AUTH → FEAT-AUTH-01，以及后续技术方案/测试文档），完成以下治理动作：
1. 核对角色词典（.sdlc/roles.yaml ∪ MOD §5 用户角色表 ∪ MOD §11 role-matrix 权限矩阵的角色列）与 .sdlc/owners.yaml 白名单可用性，输出未登记角色/自签风险清单。
2. 维护 docs/00-governance/traceability-matrix.md 的追溯矩阵主表，使文档/条目关系与追溯门禁一致。
3. 协调 FEAT-AUTH-01 的独立 Critic 评审流转（只生成评审包与转交评审材料，评审报告由 review-submit 机器生成）。

【范围】
- 允许修改：docs/00-governance/traceability-matrix.md（living 文件）、docs/README.md 清单索引（按需同步新增文档链接）。
- 允许读取但不允许直接改：PRD/MOD/FEAT 正文、.sdlc/owners.yaml（只读核对；需要增删签发人时列出建议交给项目负责人改）。
- 评审报告 docs/00-governance/reviews/*.md 只通过 review-submit 生成，绝不手工新建或编辑。

【允许执行的操作】
1. 运行上下文装配：`node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-governance --tags security,traceability`。
2. 用只读命令盘点：`node docs/00-governance/scripts/sdlc-gate.cjs inventory`，以及读取各受管文档 frontmatter 的 upstream、状态、FR/AC/TASK/TC 关系。
3. 按真实契约维护追溯矩阵（保留模板原 5 个 H2：1. 主追溯表、2. 双向追溯与覆盖检查、3. 跨模块引用登记、4. 事件与改进项追溯、变更记录，以及锚点 <!-- table:traceability-main --> 不得删改）：
   - §1 主表：必须含全 16 个精确列名（模块、特性、功能需求、业务规则、验收标准、技术方案/设计（TD/UIUX/ADR）、接口、数据表、任务包、代码提交、用例、测试报告、缺陷、发布版本、状态、证据）。`状态` 列只能用矩阵专用枚举（待评审/待开发/开发中/待测试/已验收/已上线/已废弃），**严禁填 frontmatter 的 draft/effective**；范围内所有非 `deprecated` 的 `FEAT` 必须在「特性」列以真实编号作为结构化行出现，且不得写不存在的 FEAT 编号（TRACE-ORPHAN-MATRIX）。
   - 主表 `状态` 与 `测试报告`/`发布版本` 联动硬门禁（TRACE-TR-RELEASE-STATE）：状态为「待测试/已验收/已上线」时，`测试报告` 列必须匹配真实 TR 且该 TR 已 `effective`、`准出结论` 为 `通过`（或绑定有效 `exception_ids` 的 `有条件通过`）；状态为「已上线」或 `发布版本` 列填了有效版本号（非 `—/无/待定/未发布`）时，必须存在 `effective` 的 RELEASE 且其 release-scope 表「特性」列含该 FEAT。**尚未测完/未发布的特性状态必须如实填「待开发」或「开发中」，测试报告/发布版本列留 `—`（单格 `—` 允许，只要整行不全 `—`），严禁虚报进度。**
   - §2 的 17 项检查表（表头含 `检查项` 与 `结论`）：保留模板自带 17 行检查项文本原样不动（须与契约 checks21 10 项 + checks22 7 项逐字一致、不重复不增删）。模板 `结论` 默认是「待填」，必须按真实核对结果改成 **`是` 或 `不适用`**。模板默认 3 列（`检查项 | 判定方式 | 结论`）无独立 `证据` 列，此时把核对到的文档路径/编号证据写进 `判定方式` 列；若自行增加了 `证据` 列，则每行 `证据` 必须非空且非 `—`/占位词。
   - 诚实红线：`是` 代表证据确凿满足，`不适用` 必须有真实理由（写明原因）；**严禁为了让 trace exit 0 把未完成项虚填「是」或无理由填「不适用」**。
4. 对需要独立评审的目标文档执行：`node docs/00-governance/scripts/sdlc-gate.cjs review-pack --file <目标文档路径> --mode independent`（可加 --reviewer independent-critic-model 标注预定评审模型），把生成的 .sdlc/review-packs/*.md（Critic 阅读版）与 target_content_sha256 交付给我指定的独立评审会话。
5. 收到独立评审会话产出的 critic-result.json 后，先检查 JSON 符合契约（6 个语义 Rubric 全覆盖），再机械转交执行 review-submit（不得篡改任何 verdict/reason）：`node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <目标文档路径> --report <critic-result.json> --reviewer <与评审模型一致的非短代码标识>`。把结果交给真人签发人做 approve（我不授权你执行 approve）。
6. 若涉及偏离非 P0 条款的「例外登记」诉求，协助核对例外编号格式 EX-YYYY-NNN（四位数字年份+三位序号，例如 EX-2026-001）是否已在目标文档例外登记表与治理记录中获批、是否在有效期内；P0 安全红线一律拒绝登记例外豁免。
7. 需要质量度量时，先读 .sdlc/metrics-baseline.json（若存在）确认未被篡改，再用真实测量数据生成 .sdlc/metrics-input.json，执行 metrics --input .sdlc/metrics-input.json（预览），确认后才加 --write。

【禁止执行的操作】
- 严禁调用 approve、严禁把任何文档 status 改成 effective、严禁手填 approval 或 review.report 字段。
- 严禁自己扮演 Critic 给自己的产出写 independent 评审报告（你既协调又当独立评审会违反独立性）；严禁伪造 Critic JSON 或用 self-review 冒充 independent。
- 严禁在矩阵里引用不存在的幽灵文档编号/AC（会触发 TRACE-ORPHAN-MATRIX），严禁把“待评审”文档的关系伪装成已验证闭环。
- 严禁对 metrics 的 .sdlc/metrics-baseline.json 做任何手改（会触发哈希篡改 exit 3），严禁在 FR 样本 < 200 或 dataSource 为 synthetic/simulation 时宣称“已实测压降 100 倍”。
- 严禁修改 docs/standards/、templates/、scripts/、contracts/、kit-manifest.json 等受管基座资产。

【应读取的规范与上下文】
- 本技能 SKILL.md；docs/standards/AGENTS.md 及角色/责任矩阵 docs/00-governance/ownership-matrix.md。
- docs/00-governance/templates/traceability-matrix-template.md 与 docs/00-governance/traceability-matrix.md 当前内容（16 列、锚点 traceability-main、17 项检查表）。
- .sdlc/roles.yaml、.sdlc/owners.yaml、docs/00-governance/error-codes.yaml。
- 涉及对象：docs/requirements/prd-100-auth.md、docs/requirements/auth/auth-mod.md、docs/requirements/auth/auth-feat-01-login.md 及其实际存在的下游文档。
- README 中独立 Critic 评审与真人签发章节（当前主 README §8）与质量度量章节（当前主 README §11）。

【交付物形式与验收门禁】
1. 交付更新后的 traceability-matrix.md（保持原有 frontmatter 与非表格正文结构；若头部字段需同步由引擎渲染而非手改）。
2. 输出角色词典核对清单：当前有效角色名全集、上游出现但未在词典登记的疑似角色名及所在文档行号（供 Critic 的 SEM-ROLE-REGISTRY 核对参考）。
3. 门禁证据（粘贴真实退出码与关键输出）：
   - `node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/00-governance/traceability-matrix.md --fail-on-warn`（exit 0）
   - `node docs/00-governance/scripts/sdlc-gate.cjs trace`（exit 0；重点确认 TRACE-GRAPH-FIELDS-ONLY、TRACE-ORPHAN-MATRIX、TRACE-COVERAGE-ALL-ITEMS 无 error；若全仓存在未闭合上游或快照问题导致 trace 报错，逐条列出责任文档，禁止为过门禁删矩阵行）。
4. 若本次包含评审包协调，列出 review-pack 生成的 JSON/MD 绝对路径与 target_content_sha256，并清楚标注“下一步：独立 Critic 会话评审 → review-submit → 真人 approve”。
```

#### 4.6.3 `sdlc-grilling`（S1 可选的需求/方案对抗访谈澄清）

**适用时机**：想法模糊、业务规则冲突、资金/权限/并发口径不清时。**非强制前置**——需求本身已清晰时直接进 `sdlc-to-requirements`，避免过度流程化。本技能不产 21 类正式规格文档。

```text
请使用技能 sdlc-grilling 对以下模糊想法做结构化对抗访谈与澄清（严格按该技能 SKILL.md 执行）。

【目标】
把下面这段粗糙想法问到“可以直接写 PRD/MOD/FEAT 而不靠猜”的程度：
“我们想加一个账户安全保护功能：用户发现账号异常时能自助冻结账户或卡片，冻结后别人不能消费/登录，解冻要方便但不能被坏人盗解冻；具体哪些场景能冻、多久生效、有没有手续费，团队还没完全想清楚。”
请通过访谈帮我厘清：适用对象与角色权限、冻结与解冻全状态流转、资金/计费口径与精度、并发重复点击/重放、跨渠道一致性、失败补偿与审计留痕。

【范围】
- 本次只做对话访谈、问题压测与澄清纪要整理，**不编写也不修改 PRD/MOD/FEAT 等任何 21 类受管规格文档**。
- 当前想法尚未分配正式 FEAT 编号，因此不要编造 FEAT-XXX 编号，也不要对不存在的 FEAT 使用 --feature。
- 仅读取我主动提供或仓库内已有的背景草稿；如需参考已有模块约束，只读相关段落。

【允许执行的操作】
1. 先装配本技能轻量上下文：`node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-grilling`（不加 --feature；若后续你确认要复盘某个已存在特性如 FEAT-AUTH-01，才可加 --feature FEAT-AUTH-01）。
2. 阅读已安装技能根目录下 sdlc-to-requirements/references/grilling-questions.md 与 sdlc-to-requirements/references/domain-guide.md 作为提问灵感（注意：本技能 sdlc-grilling 目录下只有 SKILL.md 与 agents/openai.yaml，本身不带 references 目录；这两份提问参考文件由下游需求/设计技能携带），结合我的业务补充追问。
3. 严格按推荐访谈顺序分轮推进（不要一次抛 40 个问题）：① 资金精度、费率与币种口径 → ② 角色与权限（谁能冻、谁能解、无权限如何提示）→ ③ 状态全分支与回退（正常→冻结申请→冻结中→解冻/部分冻结/失败回滚）→ ④ 并发与重复提交（双击、超时重试、离线延迟同步）→ ⑤ 失败补偿与对账 → ⑥ 审计留痕、通知与合规（三级等保、敏感信息掩码、预付卡/资金牌照约束）。
4. 每轮只问 3–6 个最高杠杆问题，每个问题给出：为什么关键（影响哪条规则/风控）、2–4 个候选选项、一个具体反例或边界场景（如“余额刚好等于应扣手续费时冻结是否成功”）、推荐默认值（标注仅为建议，需我拍板）。
5. 主动做“魔鬼代言人”：找出我回答中互相矛盾的地方（例如既要求“实时立即生效”又允许“弱网离线 2 小时后同步”）并当场指出让我取舍。
6. 访谈结束后整理结构化《澄清纪要》（可直接贴在回复里；我明确要求落盘时才写到 docs/ 之外的普通工作笔记文件，例如 .sdlc/notes/grilling-auth-freeze.md，不套 21 类模板）。

【禁止执行的操作】
- 严禁替我对未回答的问题擅自拍板并写成“已确认”；未闭环事项必须原样列入「未决问题清单」并标明需要谁拍板（如业务负责人/合规负责人）。
- 严禁接受或使用模糊措辞结案（如“正常处理”“适当收费”“友好提示”“尽快生效”），遇到模糊词必须追问到可观察、可度量的条件（数值、阈值、单位、时区、超时秒数或明确业务状态）。
- 严禁把 P0 合规红线（资金安全、三级等保、预付卡监管、个人敏感信息保护）当作可讨论豁免的选项。
- 严禁输出或修改 PRD/MOD/FEAT 模板文件，严禁调用 review-pack / review-submit / approve，严禁自称已完成规格签发。
- 访谈纪要不跑也不声称通过 sdlc-gate lint 规格门禁（纪要本身不是受管文档类型）。

【应读取的规范与上下文】
- 本技能 SKILL.md（含访谈顺序与边界）。
- sdlc-to-requirements/references/grilling-questions.md 与 sdlc-to-requirements/references/domain-guide.md（均位于已安装技能根目录下，供只读参考，不在本技能目录内）。
- 我提供的原始想法（见【目标】）以及你检索到的本仓库已有相关草稿（只读，遇到路径不存在时如实说明，不脑补文件内容）。
- 项目 AGENTS.md 中的合规红线约束（若项目尚未 init kit，只按我提供上下文与通用资金安全常识访谈）。

【交付物形式与验收门禁】
1. 交付《澄清纪要》，固定包含五部分：
   - 已确认业务口径（逐条编号 Q1、Q2…，每条写明“我确认的原文结论”与适用边界）；
   - 候选业务规则清单（建议转成 BR 的条件 → 结果/公式精度/时区、正例、反例）；
   - 候选验收场景（建议转成 AC 的前提、操作、可观察预期结果，覆盖正向/边界/无权限/并发冲突/异常回滚）；
   - 未决问题与拍板责任人清单（未闭环项逐条列出，禁止写“无遗留问题”除非确实全部闭环）；
   - 给 sdlc-to-requirements 的移交说明（建议拆成哪些模块 MOD 与特性 FEAT、是否存在跨特性依赖方向）。
2. 自检并声明：纪要中的每一项都区分了「用户已确认」「助手建议待确认」「外部事实待查证」三种证据等级，未确认项绝不混入已确认结论。
3. 最后向我提问确认：是否将已确认结论移交 `sdlc-to-requirements` 起草 PRD/MOD/FEAT 草稿；由我决定何时进入规格写作。
```

#### 4.6.4 `sdlc-to-requirements`（S1 编写 PRD / MOD / FEAT 并评审生效）

**适用时机**：业务口径已清晰（可直接给背景，或来自 `sdlc-grilling` 已确认结论）。产出 `PRD` → `MOD` → `FEAT` 逐级上游链。**全部属于 16 类 `approve` 生效文档。**

**契约依据（自动核对自 `types.json` 与真实模板）**：
- PRD：模板 `requirement-outline-template.md`；落位 `docs/requirements/prd-100-auth.md`（`code: PRD-100`）；必填 `需求负责人`；表格锚点 `rule-list, module-list, open-questions`。
- MOD：模板 `module-requirement-template.md`；落位 `docs/requirements/auth/auth-mod.md`（`code: MOD-AUTH`，`所属总纲` 指向 PRD）；必填 `所属总纲, 需求负责人`；表格锚点 `rule-list, role-matrix, open-questions`（`rule-list` 列：`编号 | 条件 | 结果 | 公式/精度/时区 | 正例 | 反例`）。
- FEAT：模板 `feature-card-template.md`；落位 `docs/requirements/auth/auth-feat-01-login.md`（`code: FEAT-AUTH-01`，`所属模块` 指向 `MOD-AUTH`）；必填 `所属模块, 需求负责人`；表格锚点 `fr-list, acceptance, dependency, open-questions`；固定 H2 只有 9 个且末尾为 `变更记录`（**没有「例外登记」H2**）。

```text
请使用技能 sdlc-to-requirements 为 auth 域“账号密码登录与基础安全保护”编写规格文档（严格按该技能 SKILL.md 与模板契约执行）。

【目标】
基于以下已确认业务口径，产出层级一致、可独立评审、零技术细节泄漏的 PRD、MOD、FEAT 草稿，并完成机器门禁与独立评审提交准备：
1. 业务总纲：企业预付卡 SaaS 的账户认证中心提供统一账号密码登录能力（PRD-100，名称自定但围绕认证账户安全总纲）。
2. 模块范围：认证模块（MOD-AUTH）负责账号密码核验、失败次数限制与临时锁定、登录会话签发前校验；角色包括「持卡人用户」「商户操作员」「平台风控管理员」（请核对角色词典，若与现有 MOD §5/§11 或 .sdlc/roles.yaml 不一致先停下向我确认标准角色名）。
3. 本特性（FEAT-AUTH-01）：账号密码登录主流程。核心规则示例（你可以在不违背我口径的前提下细化阈值，但不确定的数值必须列入开放问题表并标 open，不得编造已拍板）：连续密码错误达到阈值后临时锁定账户；密码正确且无风控拦截时登录成功返回会话凭证标识；已被管理员冻结的账户禁止登录并给出明确业务提示；所有登录尝试均留痕且不记录明文密码。
4. 起草人 author 统一填「李聪」（已在 .sdlc/owners.yaml 登记），后续真人签发人将是「王芳」（非作者）；文档初始 status: draft、version: v0.1（模板原值），变更记录保留 v0.1 初始起草行。

【范围】
- 允许创建/修改（仅在目标文件尚不存在或仍为 draft 且作者为李聪的前提下）：
  - docs/requirements/prd-100-auth.md（PRD-100，模板 requirement-outline-template.md）
  - docs/requirements/auth/auth-mod.md（MOD-AUTH，模板 module-requirement-template.md，FM 含 所属总纲: PRD-100）
  - docs/requirements/auth/auth-feat-01-login.md（FEAT-AUTH-01，模板 feature-card-template.md，FM 含 所属模块: MOD-AUTH）
  - 以及对应送审草稿（draft）在评审准备阶段的必要 frontmatter 整理；评审报告只能由 review-submit 生成。
- 执行顺序硬约束：先把 PRD 草稿写完并跑 lint，再把 MOD 写完跑 lint，再写 FEAT 跑 lint。我可以选择先批准 PRD 生效再写下游；如果你发现 PRD 尚未 effective，写 MOD/FEAT 草稿本身可以做，但必须如实声明下游文档还不能 approve 生效（approve 要求上游状态与快照满足规则，TASK 上游更强制 effective）。

【允许执行的操作】
1. 先运行上下文装配：`node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-requirements`（需要聚焦 FEAT 上游切片时可追加 --feature FEAT-AUTH-01）。
2. 读取三份模板原文件：docs/00-governance/templates/requirement-outline-template.md、module-requirement-template.md、feature-card-template.md，**原样复制其 frontmatter 结构、H1、粗体摘要行模板与全部 H2 标题文本及顺序**（特别注意：PRD 末尾 H2 是「变更记录」「例外登记」；MOD 末尾是带编号的「18. 变更记录」「19. 例外登记」「附录：业务侧评审检查要点」；FEAT 只有 9 个 H2、末尾是「变更记录」，没有例外登记节）。
3. 填写 frontmatter：template_version: v2.0、version: v0.1、status: draft、author: 李聪、title、需求负责人，以及 MOD 的 所属总纲、FEAT 的 所属模块 与 code（PRD-100 / MOD-AUTH / FEAT-AUTH-01，或按 types.json 该类型 code 所在字段名填写；模板用哪个字段存编号就填哪个字段，保持编号与文件名一致）。保留头部粗体摘要行与 FM 一致（由引擎或按模板格式同步，不手工乱改 approval）。
4. 需求层纯业务表达：
   - PRD 的锚点 `<!-- table:rule-list -->` 表（第 5 章全局业务规则，列：`编号 | 条件 | 结果 | 适用模块 | 正例 | 反例`）填全局规则（编号按正则 `GBR-\d{2,3}` 如 `GBR-01` 或模板/契约允许的规则编号，保证全仓唯一，第 4 列填 `MOD-AUTH` 等适用模块）；MOD 的锚点 `<!-- table:rule-list -->` 表（第 7 章业务规则清单，列：`编号 | 条件 | 结果 | 公式/精度/时区 | 正例 | 反例`）填模块业务规则（编号形如 `BR-AUTH-01-01` 且满足 `BR` 正则 `^BR-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{2}$`）。「公式/精度/时区」列写明确切口径（涉及时写明 Asia/Shanghai UTC+8），「正例」「反例」两列都必须写具体输入与预期结果，不得只写正例省略反例。
   - FR 写入 FEAT 的 <!-- table:fr-list --> 表（列：编号 | 功能需求 | 优先级，如 FR-AUTH-01-01）。
   - AC 写入 FEAT 的 <!-- table:acceptance --> 表（列：编号 | 对应 FR | 前提 | 操作 | 预期结果 | 类型，如 AC-AUTH-01-01，类型写业务测试类型如「正向」「异常」「边界」「并发」）：前提与操作具体，预期结果写可观察返回值/状态/错误码语义，每条 FR 至少 1 条 AC，并为边界、无权限、锁定冲突补 AC。
   - 角色名只使用已登记角色词典中的角色；MOD 的 <!-- table:role-matrix -->（列：角色 | 权限项 | 数据范围 | 说明）与 §5 用户角色表保持一致。
   - §2 锚点表（PRD module-list：模块编号 | 模块名称 | 一句话职责 | 优先级；FEAT dependency：类型 | 对象 | 说明 | 若变更的影响）真实填写；依赖方向无环（FEAT 只依赖先序上游或无环特性，禁互赖）。
5. 每写完一份文档立即运行机器检查（全部要 0 error 才交独立评审）：
   - `node docs/00-governance/scripts/sdlc-gate.cjs lint --path <该文档路径> --fail-on-warn`
   - 需求层零技术细节专检：`node docs/00-governance/scripts/sdlc-gate.cjs lint --rules REQ-LAYERING-AST --scan-explicit-any --path docs/requirements`
   - 矩阵同步与追溯检查：为防止新 FEAT 报「孤立特性」（TRACE-ORPHAN-MATRIX 要求每个非废弃 FEAT 都在矩阵主表「特性」列结构化登记），允许你在 docs/00-governance/traceability-matrix.md 主表为本批新 FEAT 补登对应行（状态列如实填「待评审」，尚未产出的下游列留 `—`，不要全行 `—`）。随后运行 `node docs/00-governance/scripts/sdlc-gate.cjs trace` 与 `node docs/00-governance/scripts/sdlc-gate.cjs inventory`。注意：S1 阶段尚无 TC 关联 AC 或矩阵 17 项结论仍为「待填」时，全仓 `trace` 会如实报 `TRACE-COVERAGE-JUNIT`（孤立 AC）或 `TRACE-COVERAGE-ALL-ITEMS` 等阶段未到项——**禁止**为了消这些 error 去编造 TC 行或把矩阵 17 项乱填「是」；S1 准出硬门禁是全部需求文档 `lint --fail-on-warn` exit 0、需求层零技术细节、`TRACE-ORPHAN-MATRIX`/`TRACE-GRAPH-FIELDS-ONLY` 无 error，其余阶段未到 `trace` 提示如实列出移交后续阶段。
6. 开放问题处理：未拍板事项写进 <!-- table:open-questions --> 开放问题表（状态写 open 类契约允许值，参照模板初始格式），正文如实声明存在开放问题；**但注意**：若你要进入 approve 签发，引擎 step5 会检查开放问题闭环，因此正式签发前必须请我把 open 项拍板后改为已闭环状态（或按模板契约移出未决态），不要假装关闭未回答的问题。
7. 按顺序为本次目标文档生成评审包（若我已确认先送审 FEAT 或全套送审，则对已具备条件的目标运行）：`node docs/00-governance/scripts/sdlc-gate.cjs review-pack --file <文档路径> --mode independent --reviewer <独立评审模型标识>`（`--reviewer` 必填，缺失/占位 exit 2），把生成的 .md Critic 阅读版路径和 target_content_sha256 交给我（或交给独立的 Critic 会话）。Critic 返回合规 JSON 后，可由我指令你机械执行 review-submit；最后**提醒我由王芳在终端亲自执行 approve --file <路径> --signer 王芳**，你绝不代跑 approve。

【禁止执行的操作】
- 严禁在需求层出现任何技术实现细节（REQ-LAYERING-AST）：SQL 语句、表名/字段类型长度（如 VARCHAR(32)）、接口路径（如 /v1/login）、缓存 Key、Redis/Kafka 类名、超时毫秒数、Java/类名、具体技术框架选型（这些留给 TD/API/DB）。
- 严禁使用「正常」「正确」「符合预期」「无异常」「运行良好」「友好提示」「等」「相关处理」等模糊词充当 AC 预期结果（LINT-AC-TESTABLE 直接拦截）。
- 严禁留任何模板占位符（<...>、「待补充」、「TODO」）、全 `—` 假行（LINT-TABLE-ALL-NOT-FIRST / LINT-PLACEHOLDER-ZERO）；严禁自增/删除/重命名 H2（LINT-SECTIONS-EXACT），补充说明用普通段落或三级标题。
- 严禁把不存在的角色写进文档（SEM-ROLE-REGISTRY 会在评审中判 fail）。
- 严禁在需求正文写自辩、自评、自我表扬章节或“本规格已完全符合所有规范”式的结论（Critic 评审会剥离这类自证内容，写了反而稀释正文）。
- 严禁执行 approve，严禁手写 status: effective、approval、review.report，严禁修改已生效（effective）的上游文档正文（如需改动已生效上游，停下来转 sdlc-change-request）。

【应读取的规范与上下文】
- 本技能 SKILL.md、references/domain-guide.md 与 references/grilling-questions.md（本技能自带这两份参考文件），以及 docs/standards/requirements-design-standard.md 规范文件。
- 三份模板：requirement-outline-template.md、module-requirement-template.md、feature-card-template.md。
- docs/00-governance/ssot-rules.md、docs/00-governance/error-codes.yaml（只读参考业务错误语义，注意需求层不要把它写成接口字段表）、.sdlc/roles.yaml、.sdlc/owners.yaml。
- 上游业务输入：我在上方【目标】中给定的口径与（如有）docs 之外我指定的访谈纪要文件。
- 由 context build 输出的规则卡片与上游切片（P0 卡片已 100% 注入，非 P0 裁剪项查看 omittedNonP0Ids 是否影响本特性）。

【交付物形式与验收门禁】
1. 交付文件清单：实际写入的 PRD/MOD/FEAT 路径、编号（PRD-100 / MOD-AUTH / FEAT-AUTH-01）与关键 BR/FR/AC 编号对照表。
2. 门禁实测证据（逐条粘贴命令与真实 exit code，严禁未跑写“通过”）：
   - 每份文档 `lint --path <路径> --fail-on-warn` → exit 0；
   - `REQ-LAYERING-AST` 专检 → exit 0；
   - `trace`（覆盖图字段与无环检查）→ 若因下游未建而报覆盖类 warn/error，如实区分“本类型格式/分层 0 error”与“全链路覆盖待下游补齐”，不得隐瞒。
3. 开放问题声明：列出全部仍为 open 的开放问题及需要谁拍板，明确说明“open 未清前 approve step5 会拒绝签发”。
4. 交接说明：列出每份文档生成的 review-pack 路径（若已生成），提示下一步需独立 Critic 评审 → `review-submit` → 王芳真人 `approve`；若中间任一步被改动正文或上游变更导致哈希失效，必须从 `review-pack` 重来。
```

#### 4.6.5 `sdlc-to-tech-design`（S2 编写 TD 技术方案 / ADR 决策记录）

**适用时机**：目标 `FEAT`（及所属 `MOD`）已 `effective` 后。主笔 R2。`IF` 接口项登记在 TD **第 7 章 `if-registry` 表**，后续 `API` 的 `接口项编号` 只能引用这些 `IF`（`API-IF-IN-TD`）。

**契约依据**：
- TD：模板 `technical-design-template.md`；示例落位 `docs/design/auth/auth-td-001-design.md`（`code: TD-AUTH-001`）；必填 `对应需求, 技术负责人`；表格锚点 `trace-map, if-registry, open-questions`；H2 末尾为 `例外登记`、`变更记录`（`if-registry` 列：`接口项编号 | 用途 | 提供方 | 调用方`，示例编号 `IF-AUTH-01`）。
- ADR：模板 `adr-template.md`；示例落位 `docs/design/auth/auth-adr-0001-monolith.md`（`code: ADR-0001`）；必填 `所属模块, 关联技术方案, 决策人`；无业务表锚点（按模板固定 H2 写）。

```text
请使用技能 sdlc-to-tech-design 基于已生效需求编写技术方案 TD 与必要的架构决策 ADR（严格按该技能 SKILL.md 执行）。

【目标】
针对已生效的登录特性 FEAT-AUTH-01（docs/requirements/auth/auth-feat-01-login.md，所属模块 MOD-AUTH，上游总纲 PRD-100）输出技术设计方案：
1. 设计文档 TD-AUTH-001（落盘 docs/design/auth/auth-td-001-design.md）：覆盖架构组件划分、登录认证时序、密码校验与盐值/哈希存储安全边界、连续失败计数与临时锁定的状态流转、幂等与重放防护策略、会话/令牌生命周期与安全失效、异常补偿与审计日志留痕、缓存与并发一致性取舍、可观测性与三级等保合规控制。
2. 在 TD 第 7 章（锚点 <!-- table:if-registry --> 的表：接口项编号 | 用途 | 提供方 | 调用方）显式登记内部/对外接口项，至少包含 IF-AUTH-01（账号密码登录认证接口项），如确需内部管理端强制解冻接口项再补 IF-AUTH-02，编号唯一且不跳号无依据。
3. 若存在重大架构取舍（例如“登录失败计数与分布式锁定采用单库事务计数 vs 缓存计数+异步持久化”），起草 1 份 ADR-0001（落盘 docs/design/auth/auth-adr-0001-monolith.md，或按你选择的具体决策主题命名文件后缀，但必须符合 ADR filePattern ^[a-z0-9]+-adr-\d{4}-[a-z0-9-]+\.md$ 且编号对应 ADR-0001）：写清背景、至少 2 个候选方案、权衡维度、最终决策、后果与回退条件。若无重大取舍，不强行产出 ADR（避免过度设计）。
4. 起草人 author 填「李聪」，技术负责人填实际负责人姓名（若我是李聪则写李聪，签发人后续由非作者如王芳执行），初始 status: draft、version: v0.1。

【范围】
- 允许创建/修改（仅当目标不存在或仍为 draft 时）：docs/design/auth/auth-td-001-design.md、按需的 docs/design/auth/auth-adr-0001-<主题>.md。
- 允许只读引用：已生效的 PRD-100、MOD-AUTH、FEAT-AUTH-01，docs/standards/ 技术规范与现有代码目录结构（用于了解分层与既有组件，不虚构不存在的类名）。
- 本次不编写 API 详细契约文件（.openapi.yaml）、DB DDL 或前端页面状态表（分别留给 sdlc-to-api / sdlc-to-database / sdlc-to-uiux）；但 TD 中必须明确给出后续 API/DB/UIUX 设计必须遵循的边界约束与表清单/字段语义基线（在 TD 数据模型对应章节按模板既有小节写清业务实体、关键字段含义与精度单位）。

【允许执行的操作】
1. 前置核验：运行 `node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/requirements/auth --fail-on-warn` 并读取 FEAT-AUTH-01 / MOD-AUTH 的 frontmatter，确认其 status 为 effective。若未生效，停下来告诉我必须先由王芳 approve 上游（或由我确认是否只产出未定稿草稿，且草稿不得送签生效）。
2. 运行上下文装配：`node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-tech-design --feature FEAT-AUTH-01`（若目标 FEAT 编号调整则同步替换 --feature）。
3. 从模板原样复制结构与 frontmatter 键（下方 H2 序列来自契约 types.json 精确值，一个字符都不要改）：
   - technical-design-template.md 的 17 个 H2 依次为：1. 背景与目标、2. 范围、3. 需求追溯、4. 模块划分与限界上下文、5. 领域模型、6. 数据模型、7. 接口清单、8. 非功能方案、9. 对既有功能的影响、10. 风险与依赖、11. 架构决策记录、12. 发布方案、13. 工作量估算、14. 开放问题、15. 变更记录、16. 例外登记、附录：评审检查清单（锚点 trace-map 在 3. 需求追溯、if-registry 在 7. 接口清单、open-questions 在 14. 开放问题）。
   - adr-template.md 的 7 个 H2 依次为：1. 背景、2. 可选方案、3. 选定方案、4. 被否决方案的原因、5. 影响与约束、6. 后续动作、变更记录（无「例外登记」H2）。
   - TD 的 对应需求 字段填 FEAT-AUTH-01（若引用多份用契约允许分隔格式），技术负责人 填指定负责人姓名，code（或编号字段）填 TD-AUTH-001，关联 upstream 按模板要求登记上游编号列表。
   - ADR 的 所属模块 填 MOD-AUTH，关联技术方案 填 TD-AUTH-001，决策人 填实际决策负责人真实姓名（不能填 R2 或 TO）。
4. 完整性要求：
   - trace-map 表把 FR/AC（如 FR-AUTH-01-01、AC-AUTH-01-01）映射到具体技术组件/机制与 IF 项，做到每条核心 FR 都有技术落点；
   - 安全与合规显式设计：密码绝不明文存储/记录日志、卡号/手机号掩码、防暴力破解与防重放、凭据密钥用环境变量或密钥管理服务引用（写 ${ENV_NAME} 形式占位，禁止写真实样式密钥值）、三级等保审计字段与留存要求；
   - 跨系统/外部调用写明超时、重试上限、熔断降级、幂等键与补偿语义；并发状态冲突说明由谁保证原子性。
5. 对 TD（和 ADR，若有）执行只读门禁直至 0 error：
   - `node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/design/auth/auth-td-001-design.md --fail-on-warn`
   - `node docs/00-governance/scripts/sdlc-gate.cjs trace`
6. 门禁全过后执行 review-pack（`--mode independent --reviewer <独立评审模型标识>`）生成评审包并交独立 Critic 评审；Critic JSON 合规返回后可由我指令你执行 review-submit。若结论为「通过」或「有条件通过」，**提醒非作者真人（王芳）执行 approve --file ... --signer 王芳**使其生效；你绝不代跑 approve。

【禁止执行的操作】
- 严禁在 FEAT 上游未 effective 的情况下把 TD 送审签发为 effective（先核实前置，不伪造上游状态）。
- 严禁自造下游 API 文档无法引用的接口编号：接口项编号必须形如 IF-AUTH-01（正则 ^IF-[A-Z][A-Z0-9]{1,15}-\d{2}$）且在 if-registry 表逐行登记；API 的 接口项编号 后续只能从这里选。
- 严禁在 ADR 中声称覆盖 P0 安全红线（三级等保、资金安全、数据与凭据保护、MCP 隔离）——P0 不可被 ADR 覆盖（优先级第 1 层）；ADR 若要覆盖规范非 P0 条款，必须写明具体条款编号与名称，否则不能突破「必须」规则。
- 严禁手改/删除模板的 H2 或锚点（TD 末尾三节精确为「15. 变更记录」「16. 例外登记」「附录：评审检查清单」，ADR 末尾为「变更记录」且无例外登记节，必须严格保持），严禁留 `<...>` 占位或全 `—` 表行。
- 严禁在文档内粘贴真实密码、私钥、Token 或生产连接串（SEC-CRED-SCAN）；严禁写入「Agent 自检全部通过」「无风险」等自我辩护章节（评审包会剥离且违反诚实原则）。
- 开放问题表仍有 open 项时，严禁在正文或交付说明里写“所有问题已闭环”。
- 严禁执行 approve 或直接把 status 写为 effective。

【应读取的规范与上下文】
- 本技能 SKILL.md；docs/standards/ 下架构设计、安全、接口设计、数据与日志规范文件。
- 已生效上游：docs/requirements/prd-100-auth.md、docs/requirements/auth/auth-mod.md、docs/requirements/auth/auth-feat-01-login.md（重点读 BR、FR、AC、角色权限矩阵与开放问题闭环状态）。
- 模板：technical-design-template.md、adr-template.md（如产出 ADR）。
- 项目现状（只读）：现有 src/ 模块边界、构建文件（pom.xml / build.gradle / package.json）以确认技术栈事实（若为空仓库或技术栈未建，明确写“技术栈假设待 R2 确认”并列入开放问题，不假装看过代码）。
- context build --feature FEAT-AUTH-01 注入的切片与规则卡片。

【交付物形式与验收门禁】
1. 交付文件清单与编号：TD-AUTH-001（绝对路径/仓库相对路径）、IF-AUTH-01 等 IF 项清单（这是 S3 API 的输入契约清单）、ADR-0001（若产出）及决策摘要。
2. 追溯映射核对：FR → 技术机制 → IF 项覆盖表（确认 FEAT 每条 FR 都在 trace-map 有落点）。
3. 门禁实测证据：`lint --path ... --fail-on-warn` 与 `trace` 的真实退出码和输出摘要（全部 exit 0，或逐条列出并修复后再交付）。
4. 评审/签发状态如实汇报：当前是 draft 还是 in_review（review-submit 后），Critic 结论是什么；若已具备 approve 条件，给出王芳可直接复制执行的单条 approve 命令，由真人签发后才进入 S3 并行设计。
```

#### 4.6.6 `sdlc-to-api`（S3a 编写 API 接口文档与 OpenAPI 3.1 契约）

**适用时机**：`TD` 已 `effective` 且 `IF` 项已在其 §7 `if-registry` 登记后。与 `sdlc-to-database`、`sdlc-to-uiux` 并行（按需裁剪，不改接口契约可跳过）。

**契约依据**：
- 模板 `api-doc-template.md`；示例落位 `docs/design/auth/auth-api-001-login.md`（本 Prompt 目标 `code: API-AUTH-001`）+ 同目录 OpenAPI 文件 `docs/design/auth/auth-api-001-login.openapi.yaml`；必填 FM `关联接口项, 所属技术方案`；锚点 `api-overview`（`接口编号 | 接口项编号 | 方法 | 路径 | operationId | 用途 | 状态`）与 `api-response`（`字段 | 类型 | 可空 | 说明`）。
- §4 `契约文件` 节内有两张普通表：`| 文件 | 说明 |`（`文件` 列填相对 API 文档目录的文件名，如 `auth-api-001-login.openapi.yaml`，或仓库相对路径）和 `| 错误码 | 含义 | HTTP 状态 |`。
- 机器匹配机制（源码已核实）：`api-overview` 的每一行 `(方法, 路径)` 必须出现在 `文件` 表绑定的 `.openapi.yaml` 里，且若填了 `operationId` 必须与 YAML 中的 `operationId` 完全一致（`API-CONTRACT-MATCH`）；`接口项编号` 必须在 TD §7 已登记（`API-IF-IN-TD`）且与 FM `关联接口项` 对应。

```text
请使用技能 sdlc-to-api 基于已生效的 FEAT-AUTH-01 与 TD-AUTH-001 编写 API 接口契约（严格按该技能 SKILL.md、模板与 contracts/api 契约执行）。

【目标】
为登录认证接口项 IF-AUTH-01 产出：
1. API 设计文档 API-AUTH-001：docs/design/auth/auth-api-001-login.md（模板 api-doc-template.md）；
2. 与文档同目录的 OpenAPI 3.1 契约文件：docs/design/auth/auth-api-001-login.openapi.yaml（openapi 字段精确为 3.1.0）；
3. 在 API 文档「## 4. 契约文件」节的 | 文件 | 说明 | 表格中登记 auth-api-001-login.openapi.yaml（与文档同目录相对文件名），使 Markdown 接口总览、OpenAPI YAML、TD 接口项与错误码四方一致，并通过独立评审与机器门禁，准备由非作者真人 approve 生效。
4. 起草人 author 填「李聪」，初始 status: draft、version: v0.1；后续签发人由王芳真人执行。

【范围】
- 本次只覆盖 IF-AUTH-01（账号密码登录）这一个接口契约：POST /v1/auth/login（若业务上登录按契约豁免幂等词 login 处理，仍须写清防重放与限流语义）以及你在 TD 中明确包含、且与本接口契约强绑定的同文档接口（非必要不扩接口，避免范围膨胀）。
- 允许写入：docs/design/auth/auth-api-001-login.md 与 docs/design/auth/auth-api-001-login.openapi.yaml（若 TD 中本接口另有独立编号则替换文件名数字段保持 code 与文件名 api-XXX 段一致），以及新错误码需要追加时的 docs/00-governance/error-codes.yaml（living 文件：只追加新码，不改已有码含义；若已有标准码够用则完全不改它）。
- 不修改已生效的 FEAT 或 TD 正文；若发现 TD 的 IF-AUTH-01 定义缺少必填字段或路径冲突，停手并转 sdlc-change-request，不得绕开上游在 API 里自行改口径。

【允许执行的操作】
1. 前置核验：确认 docs/design/auth/auth-td-001-design.md 与 FEAT-AUTH-01 均为 status: effective，且 TD 的 if-registry 表中存在 IF-AUTH-01。未生效则立即停止并向我报告。
2. 运行上下文装配：`node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-api --feature FEAT-AUTH-01`。
3. 复制模板 api-doc-template.md 的结构（严格保留全部 H2：1. 接口总览、2. 接口详情、3. 消息契约、4. 契约文件、例外登记、变更记录，以及 api-overview、api-response 锚点和原有 | 文件 | 说明 |、| 错误码 | 含义 | HTTP 状态 | 表头）。
4. Frontmatter 按契约填写：code: API-AUTH-001（模板编号字段名以模板为准）、关联接口项: IF-AUTH-01（与 api-overview 的 接口项编号 一致）、所属技术方案: TD-AUTH-001、status: draft、version: v0.1、template_version: v2.0、author: 李聪。
5. 严格遵守对外接口硬契约（违反即 API-CONTRACT-MATCH error）：
   - 路径：必须匹配 ^/v\d+(/[a-z0-9-]+|/\{[a-zA-Z][a-zA-Z0-9]*\})+$，例如 /v1/auth/login 或 /v1/cards/{cardNo}/freeze；路径参数用小写 camelCase 如 {cardNo}，资源段小写短横线复数；**禁止以 /api/ 开头**，禁止下划线路径。
   - 信封（api-response 表与 OpenAPI components schemas 保持一致）：HTTP 200 业务响应统一 code（integer，成功为 0，业务错误为六位正整数，正则 ^(0|[1-9]\d{5})$，禁止前导零字符串）、message（string，成功时为 "success"）、data（object|null，可空，失败或无数据时为 null，类型 object 不能写成 string/array 裸返回破坏信封——按信封约束包装）、traceId（string，链路追踪标识，与请求头 X-Trace-Id 关联）。
   - 幂等：POST/PUT/PATCH/DELETE 非豁免路径必须在 OpenAPI 声明请求 header Idempotency-Key（required: true）以及 2xx 响应头 Idempotent-Replay（布尔/字符串按契约要求声明并在描述中写明：同键同参返回首次结果并带 Idempotent-Replay: true，同键异参报 100006 幂等键参数不一致）。豁免路径关键词：login、logout、captcha、refresh-token、callback（本例 /v1/auth/login 含 login 属豁免，但仍建议写清客户端防重复点击与服务端防暴力破解策略；如果你另外设计了非豁免写接口，必须完整加 Idempotency-Key）。HTTP 409 只表示并发修改或资源当前状态冲突（如标准码 100005、100006），严禁把“幂等重放成功”返回 409。
   - 错误码：优先复用标准码（0/200 成功、100001/400 参数不合法、100002/401 未认证或凭证无效、100003/403 无权限、100004/404 资源不存在、100005/409 状态冲突、100006/409 幂等键不一致、100500/500 内部错误）。若业务确需新六位码（MMNNNN，模块号 10–99），先在 error-codes.yaml 追加（模块号避开已占用的 MM 段），再写入 API 错误码表并在 OpenAPI 中一致引用；错误码表每行写整数码（如 100001，不要写成字符串 '100001' 或 HTTP 状态码 400 冒充业务码）。
6. 三方一致性自检：确保 `api-overview` 每一行的 方法（大写 POST/GET 等）、路径、operationId（camelCase 如 loginWithPassword）与 `.openapi.yaml` 中 `paths.<path>.<method>.operationId` **逐字一致**；§2 接口详情中的请求/响应字段命名一律 camelCase，与 YAML properties 一致，禁写 snake_case 混用或全局 snake_case↔camelCase 自动转换 hack。
7. 运行机器门禁（必须 0 error，加上 --openapi 显式校验本次文件）：
   - `node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/design/auth/auth-api-001-login.md --openapi docs/design/auth/auth-api-001-login.openapi.yaml --fail-on-warn`
   - `node docs/00-governance/scripts/sdlc-gate.cjs lint --openapi docs/design/auth/auth-api-001-login.openapi.yaml`
   - `node docs/00-governance/scripts/sdlc-gate.cjs trace --openapi docs/design/auth/auth-api-001-login.openapi.yaml`
8. 0 error 后执行 `review-pack --file docs/design/auth/auth-api-001-login.md --mode independent --reviewer <独立评审模型标识>` 交独立 Critic；合规结果经 review-submit 后，提醒王芳真人执行 approve（你只提供命令文本，不代执行）。

【禁止执行的操作】
- 严禁路径使用 /api/... 前缀、缺少 /v数字 版本段、包含下划线或驼峰路径段、或含未在 TD if-registry 登记的接口项编号（API-IF-IN-TD 拦截）。
- 严禁业务错误码用 0、负数、前导零字符串（如 "010001"）或五位码；严禁在文档/YAML 引用未在标准码或 docs/00-governance/error-codes.yaml 注册的非 0 错误码。
- 严禁把幂等重放成功返回 HTTP 409，或对非豁免写接口漏声明 required: true 的 Idempotency-Key header。
- 严禁在 API 文档里只写 Markdown 不建 .openapi.yaml，或建了 YAML 但不在 API 文档 `文件` 表中登记、导致 Markdown 行找不到匹配 operation（漂移检查会报 `未出现在绑定的 OpenAPI 契约文件中`）。
- 严禁修改 H2 标题/顺序、漏掉 `api-overview`/`api-response` 锚点、留 `<...>` 占位或写自辩章节。
- 严禁 TD 未生效就送签 API，严禁执行 approve 或手改 status: effective。

【应读取的规范与上下文】
- 本技能 SKILL.md；docs/standards/ 下接口设计规范、错误码规范、安全与幂等规范文件。
- 契约参数（只读参考，不改）：contracts/api/contract.json（openApiVersion 3.1.0、pathPattern、信封与 errorCode.standardCodes、幂等配置）与 docs/00-governance/error-codes.yaml。
- 模板与 OpenAPI 骨架参考：docs/00-governance/templates/api-doc-template.md，以及（若存在）docs/00-governance/templates/openapi-skeleton.yaml（只参考结构，不照抄示例接口字段）。
- 已生效上游：FEAT-AUTH-01（AC、异常分支）、TD-AUTH-001（§7 IF 项、鉴权与锁定状态约束）。
- 项目现有代码中的全局响应包装类或已有 Controller 风格（只读，用于核对字段名事实；若冲突按契约信封执行并说明）。

【交付物形式与验收门禁】
1. 交付清单：API Markdown 路径与 code（API-AUTH-001）、OpenAPI YAML 路径、引用的 IF 项与全部接口 (method, path, operationId) 列表、使用的错误码表（含来源：标准码还是 error-codes.yaml 新增码）。
2. 一致性矩阵（写入你的回复供核对）：接口总览行 ↔ YAML operation ↔ TD IF 项 三方一一对应检查表。
3. 机器门禁证据：上述带 `--openapi` 的 lint（含 `--fail-on-warn`）与 `trace` 真实退出码（全部 exit 0，否则修复至 0 再交评审）。
4. 评审流转交接：review-pack 产物路径与 target_content_sha256（及 review-submit 状态若已执行），明确提示下一步由王芳真人 approve 生效；任何接口正文/YAML 改动后必须重跑 lint 和 review-pack。
```

#### 4.6.7 `sdlc-to-database`（S3b 编写 DB 数据库设计文档）

**适用时机**：`TD` 已 `effective` 且本特性需要新建/变更表结构时。不改表则跳过本技能（避免过度设计）。主笔 R4。

**契约依据**：
- 模板 `db-design-template.md`；示例落位 `docs/design/auth/auth-db-001-card.md`（本 Prompt 目标 `code: DB-AUTH-001`）；必填 FM `所属技术方案`；表格锚点 `db-tables`（列：`表名 | 用途`）与 `db-indexes`；固定 H2 以模板原样为准（`db-design-template.md`）。

```text
请使用技能 sdlc-to-database 基于已生效的 FEAT-AUTH-01 与 TD-AUTH-001 编写数据库设计文档（严格按该技能 SKILL.md、模板与 contracts/db 契约执行）。

【目标】
为登录安全特性的持久化需求（登录失败计数与临时锁定状态持久化、登录审计流水留存）产出数据库设计文档 DB-AUTH-001（落盘 docs/design/auth/auth-db-001-card.md，code: DB-AUTH-001，所属技术方案: TD-AUTH-001），包含表清单、字段设计、唯一索引与逻辑删除方案、DDL 代码块、与上游 TD 数据模型的一致性说明、性能/容量考量与回滚策略，并通过门禁与独立评审准备生效。

【范围】
- 仅覆盖 TD-AUTH-001 中明确规划给本特性的存储对象（建议：账户认证状态/锁定计数表、登录审计日志表；具体表名在符合正则前提下命名，如 auth_account_lock_state、auth_login_audit_log）。
- 允许写入：docs/design/auth/auth-db-001-card.md（若需拆多文档，文件名须符合 filePattern ^[a-z0-9]+-db-\d{3}-[a-z0-9-]+\.md$ 且 db-序号 与 code 尾号一致）；以及（若团队约定 DDL 单独存放且我指定了目录时）指定的迁移 SQL 脚本目录。默认先在 DB 文档代码块内完整给出 DDL，不擅自改 src/ 下 Flyway/Liquibase 迁移文件（那属于 S5 编码阶段 write_scope）。
- 不修改已生效的 TD 或 FEAT；若 TD 的数据模型基线缺表或字段语义冲突，转 CR 而不是在 DB 里私改上游。

【允许执行的操作】
1. 前置核验：确认 docs/design/auth/auth-td-001-design.md 与 docs/requirements/auth/auth-feat-01-login.md 的 status 均为 effective。未生效立即停手汇报。
2. 运行上下文装配：`node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-database --feature FEAT-AUTH-01`。
3. 复制 docs/00-governance/templates/db-design-template.md 原样结构：精确 12 个 H2 依次为 1. 设计前评估（基线引用与差异）、2. 表清单、3. 字段定义、4. 索引设计、5. 参照关系、6. 容量与性能、7. 保留期限与归档、8. 变更与回滚、9. 权限、10. 废弃标记、例外登记、变更记录；锚点 db-tables（表头 | 表名 | 用途 |，位于第 2 章）与 db-indexes（按模板原表头逐列填写，位于第 4 章）原样保留。第 1 章「设计前评估（基线引用与差异）」必须明确写出引用的 TD-AUTH-001 数据模型基线与本设计的对应关系/差异说明（无差异写“与基线一致”，并说明覆盖范围）。frontmatter 保留模板键：code: DB-AUTH-001（按模板编号键）、所属技术方案: TD-AUTH-001、author: 李聪、status: draft、version: v0.1、template_version: v2.0。
4. 严格遵守数据库硬契约与工程纪律：
   - 表名正则 ^[a-z][a-z0-9_]{1,62}$，**严禁 t_、tb_ 前缀**，全部小写蛇形（如 auth_login_audit_log），长度 2–63 字符。
   - 逻辑删除方案 A（若表支持逻辑删除）：必须同时有 `is_deleted TINYINT UNSIGNED NOT NULL DEFAULT 0` 和 `delete_token BIGINT UNSIGNED NOT NULL DEFAULT 0`（未删恒 0，删除时写入该行主键 id）；带逻辑删除的业务唯一索引必须建为 `UNIQUE(biz_key..., delete_token)`，**严禁直接把 is_deleted 放进唯一索引**（否则删两次同名键会冲突，DB-LOGIC-DELETE 拦截）。纯追加审计流水表若物理上永不逻辑删除，要在表设计与正文中明确说明“审计流水只追加不删除，不适用逻辑删除”及原因（与模板/规则对非逻辑删除表的豁免口径一致）。
   - 金额与精度：本特性如涉及任何金额/费率字段，必须用 BIGINT 存最小货币单位（分）并配三位币种代码字段（如 currency CHAR(3) NOT NULL DEFAULT 'CNY'），**严禁 FLOAT/DOUBLE/DECIMAL 存分后混用歧义**；金额精度口径须与上游 FEAT BR 的公式/精度/时区完全一致。时间字段统一类型与精度（如 DATETIME(3)）并注明时区口径（Asia/Shanghai UTC+8 或 UTC 存储约定）。
   - 索引与查询匹配：每个索引写明服务的查询场景（对应 AC 或查询条件）、列顺序与基数预估；避免过度索引与冗余前缀索引；外键/约束策略遵循项目既有规范。
   - 主键、唯一约束与并发兜底：唯一性必须由数据库 UNIQUE 索引最终兜底（不能只靠应用层先查后插）；写明并发插入冲突时的业务错误映射。
   - DDL 代码块：给出可直接评审的 CREATE TABLE（含 ENGINE=InnoDB、utf8mb4 字符集——若项目既有规范另有字符集标准则遵循规范并说明）、列级 COMMENT、表级 COMMENT、索引定义与回滚 DROP/回退说明（有数据风险的变更写前向修复方案）。
5. 运行只读门禁直至 0 error：
   - `node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/design/auth/auth-db-001-card.md --fail-on-warn`（确保 DB-LOGIC-DELETE、LINT-* 全过）
   - `node docs/00-governance/scripts/sdlc-gate.cjs trace`
6. 门禁全过后执行 `review-pack --file docs/design/auth/auth-db-001-card.md --mode independent --reviewer <独立评审模型标识>`，交独立 Critic；合规结果经 review-submit 后提醒王芳真人 approve（你不代跑 approve）。

【禁止执行的操作】
- 严禁使用 t_ / tb_ 前缀或含大写/短横线的表名；严禁使用 `is_deleted` 直接进 UNIQUE 索引而漏 `delete_token` 双字段方案（除非该表按规则明确声明不逻辑删除）。
- 严禁金额字段使用 FLOAT/DOUBLE 浮点类型，严禁缺少币种单位说明，严禁业务精度与 FEAT 公式/精度口径打架。
- 严禁在 DDL 中写入生产真实 IP、账号密码、密钥或连接串（SEC-CRED-SCAN）；测试数据示例禁用真实个人手机号/身份证/卡号全号（用脱敏样例如 138****0000 或虚构保留号段说明）。
- 严禁数据库业务口径拍脑袋：遇到上游 FEAT BR 没定义清楚的业务精度（如手续费四舍五入还是向下取整），停下来列入开放问题并建议转 `sdlc-grilling` / `sdlc-change-request` 澄清上游，不自行决定后伪装成上游要求。
- 严禁改动模板固定 H2/锚点、留全 `—` 行或 `<...>` 占位；严禁给本文档外的代码迁移目录擅自写文件。
- 严禁执行 approve、手填 approval 或把 status 直接设为 effective。

【应读取的规范与上下文】
- 本技能 SKILL.md；docs/standards/ 下数据库设计、SQL 开发与安全规范文件。
- 模板：docs/00-governance/templates/db-design-template.md；契约参考（只读）：contracts/db/database.json（表名正则、forbiddenTablePrefixes 与逻辑删除配置）。
- 已生效上游：docs/design/auth/auth-td-001-design.md（数据模型章节与实体关系）、docs/requirements/auth/auth-mod.md（§7 BR 精度口径）、docs/requirements/auth/auth-feat-01-login.md（AC 并发与状态要求）。
- 项目现有数据库迁移脚本目录（只读，确认命名风格、主键策略与既有表命名，不修改文件）。

【交付物形式与验收门禁】
1. 交付文件与结构摘要：DB-AUTH-001 路径；表清单（表名、用途、主键、是否逻辑删除及方案）；索引清单（索引名、列、唯一性、对应业务查询）；DDL 与回滚策略位置（对应章节标题）。
2. 上游映射核对：TD 实体/字段基线 ↔ 本 DB 表字段对照表（说明每张表覆盖了上游哪个需求/规则；不一致处必须已消除或列为 CR 阻塞项）。
3. 机器门禁实测证据：`lint --path ... --fail-on-warn` 与 `trace` 真实退出码（exit 0），特别确认 `DB-LOGIC-DELETE` 零 findings。
4. 交接说明：review-pack 路径（若已生成）与后续「独立 Critic → review-submit → 王芳 approve」步骤提示；如产生未决业务精度问题，列出对应 `open-questions` 条目。
```

#### 4.6.8 `sdlc-to-uiux`（S3c 编写 UIUX 交互与界面状态规格）

**适用时机**：`FEAT` 已 `effective` 且特性含用户界面（登录页、错误提示页等）。纯后端批处理/无界面服务可跳过本技能。主笔 R5。

**契约依据**：
- 模板 `uiux-spec-template.md`；示例落位 `docs/design/auth/auth-uiux-001-login.md`（本 Prompt 目标 `code: UIUX-AUTH-001`）；必填 FM `对应需求, 对应特性`；锚点 `uiux-states`（**11 列**：`页面 | 初始加载 | 加载中 | 空数据 | 部分数据 | 加载失败 | 无权限 | 只读 | 禁用 | 长文本 | 超长列表`，除「页面」外正好 10 个状态列！）；固定 H2 以模板原样为准（无「例外登记」H2）。

```text
请使用技能 sdlc-to-uiux 基于已生效的 FEAT-AUTH-01 与接口/错误码语义编写登录页 UIUX 规格（严格按该技能 SKILL.md、模板与 10 状态契约执行）。

【目标】
为特性 FEAT-AUTH-01（账号密码登录与账户锁定提示）产出 UIUX 设计规格 UIUX-AUTH-001（落盘 docs/design/auth/auth-uiux-001-login.md，code: UIUX-AUTH-001），覆盖信息架构、页面布局与组件构成、交互流程与跳转（含连续失败提示、临时锁定倒计时、登录成功跳转）、表单校验与异常文案、`uiux-states` 10 状态矩阵、字段与接口 camelCase 映射及卡号/账号掩码规则，并通过门禁与独立评审准备生效。

【范围】
- 仅覆盖本特性的 Web 登录页（及其登录结果反馈/锁定提示态）；不设计系统管理后台整套菜单（避免范围膨胀）。
- 允许写入：docs/design/auth/auth-uiux-001-login.md（或你确认的另一符合 filePattern ^[a-z0-9]+-uiux-\d{3}-[a-z0-9-]+\.md$ 且 uiux-XXX 与 code 尾号一致的路径）。
- 允许按需查阅（只读）项目现有前端组件库/设计规范文件或 docs/design/auth/ 下已存在的 API 文档以核对错误码文案；若引用的 API 文档还是 draft 未生效，明确标注“文案以已生效错误码契约为准”，不把未生效 API 写成已批准契约。

【允许执行的操作】
1. 前置核验：读取 docs/requirements/auth/auth-feat-01-login.md，确认其 status 为 effective。未生效则停手汇报，不送签。
2. 运行上下文装配：`node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-uiux --feature FEAT-AUTH-01`。
3. 必须参考本技能内置设计指导：读取技能目录 references/design-guidance.md（位于已安装技能目录 sdlc-to-uiux/references/design-guidance.md），并可参考 references/grilling-questions.md 与 references/domain-guide.md 中的界面/领域检查点。
   - 可选外部设计库 `ui-ux-pro-max`：仅当本机已安装且我明确允许时，作为只读设计灵感参考；**严禁**运行其 `--persist` / `--force` 参数向仓库持久化生成额外文件或覆盖模板，严禁把它的输出直接当受管规格而不按本模板转写。
4. 原样复制 docs/00-governance/templates/uiux-spec-template.md 的精确 10 个 H2（依次为：1. 信息架构、2. 交互稿、3. 视觉稿、4. 标注稿、5. 界面文案清单、6. 设计令牌变更清单、7. 可访问性标注、8. 切图与资源、9. 走查记录、变更记录——一个字符都不要改）以及 <!-- table:uiux-states --> 锚点（若模板里锚点位于某特定章节如 4. 标注稿，保持模板原锚点位置不动，不要移动锚点所在章节归属；锚点位置同样与模板保持一致）。frontmatter 按模板填写：code（模板编号键）: UIUX-AUTH-001、对应需求: FEAT-AUTH-01（注意：TRACE-GRAPH-FIELDS-ONLY 只从「对应需求」解析 MOD/FEAT 编号，填 PRD-100 会报“未包含合法的 MOD/FEAT 编号”；想关联 PRD 请在正文说明，不要单独塞进本字段）、对应特性: FEAT-AUTH-01（若模板还有其它必填字段按模板键填齐）、author: 李聪、status: draft、version: v0.1、template_version: v2.0。
5. 10 状态表（`uiux-states` 表头：页面 | 初始加载 | 加载中 | 空数据 | 部分数据 | 加载失败 | 无权限 | 只读 | 禁用 | 长文本 | 超长列表）逐格写具体设计：
   - 每一行代表一个真实页面/面板（如「登录页」「登录结果提示区」），每个状态格写清该状态下的视觉表现、文案与可交互动作，**严禁用全「—」敷衍整行**（LINT-TABLE-ALL-NOT-FIRST）；若某状态对该控件确实不适用（例如无列表的登录表单对「空数据」「超长列表」不完全适用），必须在该格写出**具体原因与替代兜底表现**（如“单表单页无数据列表；若未来接入验证码列表则显示骨架屏”，不能只写一个「—」或「无」字了事）。
   - 加载中：提交按钮禁用防重复点击并显示加载指示；加载失败/无权限：区分网络异常、凭证错误（统一提示“账号或密码错误”防账号枚举，具体按上游 FEAT AC 口径执行）、账户锁定（显示剩余锁定时长或解锁指引）等状态。
6. 术语、字段与错误码一致：表单字段（如 username/password/captchaToken 等，以实际上游接口为准）映射到接口 camelCase 字段，明确说明长度限制、必填、掩码与明文切换规则；异常文案与 API 错误码业务含义一致，绝不暴露堆栈、SQL 或内部类名；密码与敏感凭据框默认掩码，账号/手机号等敏感信息回显按等保要求脱敏。
7. 走查记录（第 9 章）如实填写：把本次设计自查覆盖的 AC 编号（如 AC-AUTH-01-01）列成逐条对应关系；未完成真实用户可用性测试就明确写“尚未执行外部用户实测，仅完成设计规则核对”，严禁编造用户测试通过率。
8. 运行机器门禁直至 0 error：
   - `node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/design/auth/auth-uiux-001-login.md --fail-on-warn`
   - `node docs/00-governance/scripts/sdlc-gate.cjs trace`
9. 0 error 后运行 `review-pack --file docs/design/auth/auth-uiux-001-login.md --mode independent --reviewer <独立评审模型标识>` 交独立 Critic；合规结果经 review-submit 后提醒王芳真人 approve（你不代跑 approve）。

【禁止执行的操作】
- 严禁漏掉 10 个规定状态列中的任何一个，严禁自造列名，严禁用整行「—」或笼统的“同左/略”糊过状态矩阵。
- 严禁添加模板中不存在的 H2（例如给 UIUX 模板硬塞「例外登记」H2，会破坏 LINT-SECTIONS-EXACT），严禁改 H2 文本顺序。
- 严禁设计泄露安全信息的交互（如登录失败直接提示“该账号不存在”造成账号枚举，除非上游 FEAT 已明确批准该口径；如与上游冲突先走 CR）。
- 严禁在错误文案中写 SQL 异常、堆栈信息或内部服务地址，严禁写真实密钥/生产账号密码示例。
- 严禁使用 ui-ux-pro-max 的 --persist / --force 写入仓库文件，严禁把外部生成文件当作 `docs/` 下正式受管文档绕过本模板。
- 严禁执行 approve 或直接写 status: effective；FEAT 未生效不得送签。

【应读取的规范与上下文】
- 本技能 SKILL.md 与其 references/design-guidance.md（必读）、references/grilling-questions.md、references/domain-guide.md（本技能三者均自带）。
- 模板：docs/00-governance/templates/uiux-spec-template.md；状态契约（只读）：contracts/uiux/states.json（10 个状态名称精确字符串）。
- 已生效上游：docs/requirements/auth/auth-feat-01-login.md（业务概述、FR/AC、异常与锁定规则）、docs/requirements/auth/auth-mod.md（角色权限，特别是「无权限」状态对应的角色与权限项）。
- 若已存在：docs/design/auth/auth-api-001-login.md 与 docs/00-governance/error-codes.yaml（只读核对错误码业务含义，注意草稿 API 未生效时以标准码与 FEAT 为准）。
- 由 context build 注入的 UIUX 10 状态 P0 卡片与上游切片。

【交付物形式与验收门禁】
1. 交付文件与编号：UIUX-AUTH-001 路径、覆盖的页面清单、对应的 FEAT-AUTH-01 的 FR/AC 编号清单。
2. 10 状态自检声明：确认 `uiux-states` 表 11 列表头完整（1 个「页面」+ 10 个状态列），每个非首列单元格非空且非全 `—` 假行，对不适用的格子均给出具体理由。
3. 机器门禁实测证据：`lint --path ... --fail-on-warn` 与 `trace` 的真实退出码（全部 exit 0）。
4. 证据诚实披露：设计参考来源（design-guidance / 可选外部库只读参考 / 原创）、哪些部分未做真实用户实测；交接 review-pack 路径并提醒「独立 Critic → review-submit → 王芳真人 approve」三步。
```

#### 4.6.9 `sdlc-change-request`（全程变更控制 CR：上游纠错、已生效文档变更与阻断解除）

**适用时机**：上游需求/设计/契约存在歧义或错误、已生效文档需要变更、缺陷根因在上游、或 `EXEC-CR-GATE` 报有命中范围的未结清 CR 时。**优先级高于继续写下游/编码**。

**契约依据**（已从 `change-request-template.md` 原文核对）：
- 文件 `docs/00-governance/changes/cr-20261224-001.md`（`filePattern: ^cr-\d{8}-\d{3}.*\.md$`，编号正则 `CR-\d{8}-\d{3}`）。
- frontmatter 原样键：`code: CR-20261224-001`、`template_version: v2.0`、`author`、`title`、`目标文档`、`目标章节`、`提出方（角色/姓名）`、`提出时间`、`期望处置期限`、`结论: 待评审`、`提出方确认: 待确认`、`优先级: P1`、`root_cause_stage: 待归因`、`escaped_upstream_doc: 待归因`、`should_gate_have_caught: 待归因`。**CR 没有 `status` 和 `version` frontmatter 键**（不要画蛇添足加上）。
- 固定 5 个 H2：`1. 问题`、`2. 影响`、`3. 建议`、`4. 处置`、`变更记录`。其中 §4 内含 `| 项 | 内容 |` 镜像表（行：`结论`、`提出方确认`、`处置说明`）——**更新结论或确认状态时，必须同时同步 frontmatter 与 §4 表格中的对应行，保持两处一致**。
- 闭环方式：**CR 属于 5 类非 `approve` 类型之一**，调用 `review-pack`/`review-submit`/`approve` 会被直接拒绝（exit 1 且零写盘）；CR 靠 `lint`、`exec` 与真实上游修订签发闭环。

```text
请使用技能 sdlc-change-request 处理以下变更诉求（严格按该技能 SKILL.md、status-machines.json 的 cr 状态机与 exec.ts 闭环规则执行）。

【目标】
针对以下问题起草并推进一张规范的变更申请 CR：
- 问题描述：当前已生效的 MOD-AUTH（docs/requirements/auth/auth-mod.md）与 FEAT-AUTH-01（docs/requirements/auth/auth-feat-01-login.md）在“账户临时锁定后的自动解锁时长与手动解锁权限”上口径冲突：MOD-AUTH 写“锁定 15 分钟后自动解锁，仅平台风控管理员可提前手动解锁”，FEAT-AUTH-01 的一条 AC 却写成“锁定 30 分钟后自动解锁，商户操作员也可解锁”。下游 TASK 编码与测试用例无法同时满足两者。
- 期望产出：一张合规的 CR 文档（编号 CR-20261224-001，路径 docs/00-governance/changes/cr-20261224-001.md），完成影响面与依赖分析，给出明确建议口径，并说明后续上游修订 → 下游刷新重签 → CR 关闭的完整可执行步骤。若我授权你推进执行上游修订，则按下方闭环顺序逐步执行并在每步汇报。

【范围】
- 本 CR 文件本身：仅创建/修改 docs/00-governance/changes/cr-20261224-001.md。
- 关联上游文档（只有在 CR 结论变为「已接受待迁移」或经我明确批准进入修订后才允许改动，且改完必须重新评审签发）：docs/requirements/auth/auth-mod.md、docs/requirements/auth/auth-feat-01-login.md（以及 dependency-index 查出的直接下游 TASK/API/TC 等）。
- 严禁直接改业务代码或删除 CR 文件来让门禁“变绿”。

【允许执行的操作】
1. 先运行上下文装配：`node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-change-request`。
2. 用只读命令查清受影响面与依赖方向：
   - `node docs/00-governance/scripts/sdlc-gate.cjs dependency-index`（先看 dry-run 输出；只有我明确要求更新索引文件时才加 --write）
   - `node docs/00-governance/scripts/sdlc-gate.cjs exec cr`（查看当前全仓 CR 未结清情况）
   - `node docs/00-governance/scripts/sdlc-gate.cjs inventory`
   阅读 MOD-AUTH、FEAT-AUTH-01、相关 TASK（如有）的原文相关小节与 §2 引用表。
3. 从模板 docs/00-governance/templates/change-request-template.md 原样复制结构与 frontmatter 键，落盘为 docs/00-governance/changes/cr-20261224-001.md：
   - FM 精确填：code: CR-20261224-001、template_version: v2.0、author: 李聪、title: 登录锁定自动解锁时长与手动解锁权限口径统一、目标文档: FEAT-AUTH-01（或填主要需修改的目标编号，多文档在正文影响中列全）、目标章节: 按实际章节写（如 6. 验收标准，只写文字引用）、提出方（角色/姓名）: 李聪（或我指定的提出人姓名）、提出时间: <当天 YYYY-MM-DD 真实日期>、期望处置期限: <未来 1–3 个工作日 YYYY-MM-DD>、结论: 待评审、提出方确认: 待确认、优先级: P1、root_cause_stage: 待归因、escaped_upstream_doc: 待归因、should_gate_have_caught: 待归因。
   - 注意：frontmatter **不写** status、**不写** version；H2 严格只保留模板的 5 个（1. 问题、2. 影响、3. 建议、4. 处置、变更记录），不得添加其它 H2；正文用三级标题或段落组织细节。
4. 正文写实质内容（禁留模板占位句）：
   - 1. 问题：引用两处冲突原文的具体位置与内容、发现的实际场景证据（如用例编号或行号），写清为什么属于上游口径冲突而非单纯代码 bug。
   - 2. 影响：列出受影响的 FR/AC/BR 编号、下游已生效文档编号、在制 TASK 编号（若有）及业务影响；未结清前 exec 对命中范围的编码会报 EXEC-CR-GATE。
   - 3. 建议：给出推荐统一口径（例如：建议统一为锁定 15 分钟自动解锁、仅平台风控管理员可提前解锁，并同步修订 FEAT 冲突 AC），列出备选方案与推荐理由。
   - 4. 处置：填写 `| 项 | 内容 |` 表（结论/提出方确认与 FM 保持一致），处置说明写清上游由谁改、改后如何重签、下游哪些 TASK 需 `docpack build`（或 refresh）+ 重评重签、哪些 TC 需更新并跑 MR 评审。
5. 状态机推进规则（必须严格遵守枚举与闭环条件）：
   - `结论` 枚举仅限：待评审、处理中、已接受待迁移、已完成、已拒绝；`提出方确认` 枚举仅限：待确认、已确认。
   - 每次修改 `结论` 或 `提出方确认`，**同时更新 frontmatter 与 §4 处置表的对应行**。
   - 修改上游已生效文档的正确顺序（避免 GATE-EFFECTIVE-TAMPERED 与死锁）：
     ① 先将上游文档 `status` 从 `effective` 退回 `in_review`（在草稿态修改正文不会触发只在 `status: effective` 时执行的 GATE-EFFECTIVE-TAMPERED 检查）；
     ② 在退回修订的上游正文中落实批准口径，变更记录表追加新版本行（或保留当前行由 review-pack 追加预评审行）；
     ③ 先对上游重新走 review-pack → review-submit → 王芳真人 approve（version 与正文哈希更新为新的值）；
     ④ 上游正文/version 一旦实质变化，引用它的 `status: effective` 下游文档会因 `UPSTREAM-STALE` 报错——必须紧接着按「受影响下游逐个重新 review-pack（需要升版本时加 --bump minor/patch）→ review-submit → 真人 approve」刷新下游；涉及 TASK 且 §2 引用的上游切片变了时，先运行 `node docs/00-governance/scripts/sdlc-gate.cjs docpack build --path <TASK路径>`（或 refresh，两者等价）重建 §3 快照，再对 TASK 走评审签发，并跑 `docpack verify` 确认 exit 0；
     ⑤ 等所有受影响上游与下游都恢复 `effective` 且全仓 `lint`/`trace` 0 error 后，再把 CR 的 `结论` 改为 `已完成`。
   - 逃逸归因与 48h 规则回流（当且仅当 CR 的 `结论` 被改为 `已完成` 时，exec 门禁强制检查）：
     - `root_cause_stage` 必须填 7 个英文枚举之一：requirement、design、contract、task_pack、implementation、test、ops（不能留「待归因」）；
     - 若根因阶段属于上游四类（requirement/design/contract/task_pack），`escaped_upstream_doc` 必须填根因所在上游文档编号（如 MOD-AUTH 或 FEAT-AUTH-01，匹配 `(PRD|MOD|FEAT|TD|API|DB|UIUX|TASK)-...`），不能填「—」「无」；
     - `should_gate_have_caught` 必须填 yes、semantic 或 novel 之一；
     - 若 `should_gate_have_caught` 为 `yes` 或 `semantic`，必须在 frontmatter 补 `gate_improvement_ref` 键（若非空才允许关闭：yes → 关联新增机器规则 + 变异测试用例编号/PR；semantic → 关联新增语义 Rubric + Golden Eval 案例 PR），并在 48 小时内推动该门禁改进项合入（若改进 PR 尚未合入，不得提前把 CR 标成 `已完成`，应保持 `已接受待迁移` 等未结清状态如实跟踪）。
   - 若结论为 `已拒绝`：`已拒绝` 不在未结清枚举中（不会卡 EXEC-CR-GATE），但必须在 §4 处置说明和正文写明充分拒绝理由与决策人。
6. 在 CR 存续期间与每次状态更新后运行门禁（全部要求通过）：
   - `node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/00-governance/changes/cr-20261224-001.md --fail-on-warn`
   - `node docs/00-governance/scripts/sdlc-gate.cjs exec cr`
   - 正式关单（结论=已完成 且 提出方确认=已确认）前运行：`node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs --fail-on-warn` 与 `node docs/00-governance/scripts/sdlc-gate.cjs trace`（若下游尚未完成重签导致报错，如实报告未完成重签清单，CR 不得提前关单）。

【禁止执行的操作】
- 严禁对 CR 执行或建议执行 `review-pack`、`review-submit`、`approve`（引擎会拒绝并 exit 1），严禁给 CR frontmatter 添加 `status: effective`、`version` 或 `approval` 键。
- 严禁未经上游修订与真人重新签发，就把上游冲突只改其中一边、或保留冲突却直接把 CR 改成 `已完成`。
- 严禁在 CR 仍是未结清状态（`结论` 为 待评审/处理中/已接受待迁移，或 `结论=已完成` 但 `提出方确认 ≠ 已确认`）时继续推进命中该 CR 范围的 S5 编码（EXEC-CR-GATE 硬拦截）。
- 严禁绕过 `docpack build/refresh` 手工编辑 TASK 的 §3 `SDLC:GENERATED` 区来消除快照不一致。
- 严禁为了满足 `gate_improvement_ref` 而编造虚假的 PR 链接或不存在的规则 ID（若本次缺陷根因为 `novel` 非门禁可捕获项，可如实填 `novel` 而不需要 gate_improvement_ref，但须写清理由）。

【应读取的规范与上下文】
- 本技能 SKILL.md、contracts/conventions/status-machines.json 中的 `cr` 段、docs/standards/ 变更管理规范（如 docs/standards/AGENTS.md 引用的变更控制章节）。
- 模板：docs/00-governance/templates/change-request-template.md。
- 冲突双方文档原文与版本：docs/requirements/auth/auth-mod.md、docs/requirements/auth/auth-feat-01-login.md 及查出的下游 TASK/API/TC 文档。
- docs/00-governance/traceability-matrix.md 中相关追溯行（修订完成后提醒 `sdlc-governance` 同步矩阵）。

【交付物形式与验收门禁】
1. 交付 CR 文件路径与当前 `结论`/`提出方确认` 状态（明确两处已同步一致），给出冲突分析摘要、推荐口径与受影响文档编号全集。
2. 机器门禁证据：CR 自身 `lint --fail-on-warn`（exit 0）、`exec cr`（exit 0 或如实列出未结清范围）、全仓 `lint`/`trace` 当前状态与退出码。
3. 给出一张按顺序排列的剩余动作清单（谁改哪份上游、谁执行 approve、哪些 TASK 需要 docpack build + approve、哪些下游需重签、CR 何时才能改为 已完成 + 已确认），让使用者可以直接照单推进。如果本轮你只产出了 CR 草稿而未完成上游修订，必须明确写“当前 CR 结论仍为待评审，未闭环，编码门禁若命中本 CR 将继续阻断”，绝不宣称已关闭。
```

#### 4.6.10 `sdlc-to-tasks`（S4a 编写 TASK 任务包 + 生成切片快照并评审生效）

**适用时机**：该任务依赖的 `FEAT`/`TD`/`API`/`DB` 等上游已 `effective` 后。**写代码前 TASK 自身也必须 `approve` 为 `effective`**。主笔 R6。

**契约依据**（已从 `task-pack-template.md` 与 `docpack.ts` 核对）：
- 模板 `task-pack-template.md`；示例落位 `docs/tasks/auth-task-02-01-freeze.md`（FM 编号键固定为 `code: TASK-AUTH-02-01`；`任务包编号` 是正文粗体标签 codeLabel，不是 FM 键）；`statusLabel: 文档状态`（FM 有 `status`），**`versionLabel: null`（初始 FM 没有 `version` 键，绝不手填 `version: v0.1`——首次送审 `review-submit` 会把 `signingVersion: v1.0` 写入 FM 并计入哈希）**。
- 固定 **10 个 H2**（H2 文字连括号后缀都是标题的一部分，漏写即挂 `LINT-SECTIONS-EXACT`）：`1. 任务说明（A 编写）`、`2. 引用区（B，Agent 起草、机器校验，R6 确认）`、`3. 生成区（C，工具写入，禁止手改）`、`4. 开发任务清单（A 编写）`、`5. 实现约束（A 编写）`、`6. 自测要求（A 编写）`、`7. 依赖与风险（A 编写）`、`8. 完成判据（只读，不写结论）`、`9. 开放问题（A 编写）`、`变更记录`（**没有「例外登记」H2，也没有版本摘要行**）。
- 锚点表：`task-refs`（§2 引用区，7 列：`引用的文档 | 来源 | 定位 | 版本 | 状态 | 需读章节 | 校验值`）、`write-scope`（§5 实现约束，2 列：`允许写入路径（glob） | 说明`）、`open-questions`。

```text
请使用技能 sdlc-to-tasks 为 FEAT-AUTH-01 / TD-AUTH-001 拆解并编写编码任务包 TASK-AUTH-02-01（严格按该技能 SKILL.md、task-pack-template.md 与 docpack.ts 契约执行）。

【目标】
产出可直接授权编码 Agent 施工的 TASK 任务包 TASK-AUTH-02-01（落盘 docs/tasks/auth-task-02-01-freeze.md，若文件名主题需贴合登录特性可改为 docs/tasks/auth-task-02-01-login.md —— 只要匹配 filePattern ^[a-z0-9][a-z0-9-]*task-[a-z0-9-]+\.md$ 且保持编号 TASK-AUTH-02-01 与 所属模块 MOD-AUTH、所属特性 FEAT-AUTH-01 一致即可，本 Prompt 以 docs/tasks/auth-task-02-01-login.md 为目标路径），完成 A 编写区撰写、§2 引用区声明、docpack build 生成 §3 快照，并在独立评审与真人签发后达到 status: effective 供 S5 开工。

【范围】
- 任务边界：只做一个可独立交付与验证的任务切片——“账号密码登录接口的核心认证与失败锁定逻辑实现（含单元测试与 AC 绑定）”（对应上游 FR-AUTH-01-01 与 AC-AUTH-01-01 等本任务相关 AC）。不要把整个系统的所有登录周边功能塞进一个任务包；如果上游切片过大，拆成多个 TASK（如 -02-02 另立任务并正确声明依赖）。
- 允许写入的文件（同时声明到 frontmatter `write_scope` 数组与 §5 `write-scope` 表，两处必须一致且非空）：
  - src/main/java/com/riccon/auth/**（或按你项目实际语言/目录给出精确业务写域 glob，默认示例用 src/**/auth/**）
  - src/test/java/com/riccon/auth/**（或 src/test/**）
  明确不开放 docs/00-governance/、docs/standards/、AGENTS.md、.sdlc/owners.yaml、构建根脚本与门禁脚本等托管禁改区。
- 本次只允许写 TASK 文档本身（路径见上）及 `docpack build` 对该 TASK 文件 §2 回填列/§3 生成区的自动写入；严禁修改上游 FEAT/TD/API/DB 正文，严禁在本阶段写业务 Java/代码实现文件。

【允许执行的操作】
1. 前置核验（硬阻断）：读取上游 FEAT-AUTH-01、MOD-AUTH、TD-AUTH-001、API-AUTH-001（如涉及）确认它们 frontmatter 的 status 全部为 `effective`。任何一份还是 `draft`/`in_review` 都必须停手汇报“上游未生效，无法生成正式可签发任务包”，不要用 `--allow-draft-upstream` 蒙混（该参数只准在测试沙箱用）。
2. 运行上下文装配：`node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-tasks --feature FEAT-AUTH-01`（也可配 --task TASK-AUTH-02-01）。
3. 原样复制 docs/00-governance/templates/task-pack-template.md 的精确 10 个 H2（包括括号后缀！精确字符串为：`1. 任务说明（A 编写）`、`2. 引用区（B，Agent 起草、机器校验，R6 确认）`、`3. 生成区（C，工具写入，禁止手改）`、`4. 开发任务清单（A 编写）`、`5. 实现约束（A 编写）`、`6. 自测要求（A 编写）`、`7. 依赖与风险（A 编写）`、`8. 完成判据（只读，不写结论）`、`9. 开放问题（A 编写）`、`变更记录`——严禁删括号文字，严禁加「例外登记」H2）以及保留 `<!-- table:task-refs -->`、`<!-- table:write-scope -->`、`<!-- table:open-questions -->` 锚点与 `<!-- SDLC:GENERATED:BEGIN -->` / `<!-- SDLC:GENERATED:END -->` 生成区标记。
4. Frontmatter 按模板原键填写：`code: TASK-AUTH-02-01`（FM 编号键固定就是 `code`；`任务包编号` 只是正文粗体标签 codeLabel，**FM 不要另加 `任务包编号` 键**）、所属特性: FEAT-AUTH-01、所属模块: MOD-AUTH、status: draft（statusLabel 为 文档状态，初始 draft）、author: 李聪、title、write_scope: [src/**/auth/**, src/test/**]（与 write-scope 表一致）；**不要手动添加 `version` 键**（本类型 versionLabel=null，版本由后续 review-submit 写入）。
5. A 编写区高质量填写（杜绝空话）：
   - 1. 任务说明：本任务做什么、不做什么、验收边界与关联 FR/AC。
   - 4. 开发任务清单：拆成可独立验证的实现子步骤（含接口签名实现、密码校验、失败计数与锁定、异常分支），每步写清产出物与自测点。
   - 5. 实现约束：除 write-scope 表外，写明编码规范、事务/并发约束、禁止明文日志与 SQL 注入、全局信封契约与幂等约束。
   - 6. 自测要求：列出必须新增的测试方法清单（命名或 @Tag 注解绑定具体 `AC-AUTH-01-...` 编号），覆盖正向、阈值边界（如第 N-1 次失败不锁、第 N 次锁定）、无权限/已锁定拒绝、并发重复请求，说明需要产出的 JUnit XML 路径格式。
   - 7. 依赖与风险：写明依赖的外部组件/中间件可用性假设、上游未决风险（若上游 open 未清不应开工，已在前面拦住）。
   - 8. 完成判据：按模板只读/给定判据说明保留（标题注明“只读，不写结论”，不要在这一节自写“已完成/已达标”结论性文字）。
   - 9. 开放问题：确实无未决问题时按契约允许的无开放问题写法填写（不要造全 `—` 行触发 LINT-TABLE-ALL-NOT-FIRST，参照模板初始有效行格式或 lint 要求），有未决项则如实标 open 并说明阻塞性。
6. §2 `task-refs`（`<!-- table:task-refs -->` 下 7 列表：`引用的文档 | 来源 | 定位 | 版本 | 状态 | 需读章节 | 校验值`）由你起草声明：
   - `引用的文档` 填上游编号（如 MOD-AUTH、FEAT-AUTH-01、TD-AUTH-001、API-AUTH-001）；
   - `来源` 填本地仓库（或按模板该列示例格式写本地/外部来源标识）；`定位` 填仓库相对路径（如 docs/requirements/auth/auth-feat-01-login.md；若为外部 mcp:/http 来源，必须先缓存到 `.sdlc/mcp-cache/<loc的sha256前16位>.md` 且定位列写原始 mcp:/http 标识）；
   - `需读章节` 只写**章节选择器语法**：如 `§7`（单个章节号）、`§4, §6`（多个，逗号/中文逗号/顿号/分号分隔）、`7-9`（连续跨度 ≤ 50 的区间）或 `全文`（也支持 `*`；省略或写 `—` 默认全文）。**严禁写中文标题文字（如 `接口清单`）**，`parseSectionSelectors` 无法解析中文标题！选章节时遵循最小必要原则（不要把整份 MOD 全文都拉进来稀释上下文）。
   - `版本`、`状态`、`校验值` 三列**不要手算**，交给接下来的 `docpack build` 机器回填（`校验值` 是该行被引用切片的 `slice_sha256` 集合派生哈希前 12 位，不是全文哈希）。
7. 执行生成与只读校验命令：
   - 生成快照：`node docs/00-governance/scripts/sdlc-gate.cjs docpack build --path docs/tasks/auth-task-02-01-login.md`（与 docpack refresh 完全等价；生成后确认 §2 的 版本/状态/校验值 已回填、§3 在 `<!-- SDLC:GENERATED:BEGIN -->`...`END` 之间生成了 `ctx:` 行与 `ctx:begin ... slice_sha256=...` 块，且若有 table:write-scope 表，引擎已同步 FM write_scope）
   - 只读一致性检查：`node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --path docs/tasks/auth-task-02-01-login.md`（验证 `TASK-SLICE-SET-MATCH` 三方一致：`ctx:` 行声明 == §2 `需读章节` 声明 == §3 快照块章节集合，且 slice_sha256 与上游当前切片一致、上游全部 effective）
   - 文档门禁：`node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/tasks/auth-task-02-01-login.md --fail-on-warn`
8. 生成评审与生效准备（TASK 属于 16 类可签发类型）：
   - `node docs/00-governance/scripts/sdlc-gate.cjs review-pack --file docs/tasks/auth-task-02-01-login.md --mode independent --reviewer <独立评审模型标识>`（注意：这一步会在内存预置 signingVersion 并计算哈希，不会改目标文件）
   - 将生成的 Critic 阅读版 `.md` 交给**独立的 Critic 会话**评审；拿到合规 critic-result.json 后（若我明确授权你代为执行机械录入）运行 review-submit（会把 `version` 写入 frontmatter、生成 REVIEW 报告并回写 `review` 绑定）。
   - 提醒 R6 负责人确认 §2 引用区与 write_scope 无误后，由非作者真人（王芳）执行 `approve --file ... --signer 王芳` 使 TASK 变为 `effective`（你绝不代跑 approve）。
   - TASK 生效后建议再跑一次只读核验：`node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --path docs/tasks/auth-task-02-01-login.md`（确认 approve 没有改变内容哈希 H 导致 §3 或 review 绑定失效）。

【禁止执行的操作】
- 严禁手改 TASK 的 `<!-- SDLC:GENERATED:BEGIN -->` 到 `END` 之间的任何内容（包括 `ctx:` 行、`ctx:begin` 注释里的路径/哈希/属性）；上游变了就重跑 `docpack build`/`refresh`（注意：对已签发 `effective` 的 TASK 若上游实质变更，需走 CR/重评重签更新版本，而不是直接在 effective 文档上刷快照，否则触发 `GATE-EFFECTIVE-TAMPERED`）。
- 严禁在 TASK frontmatter 手填 `version: v0.1` 或篡改 `review`/`approval` 字段；严禁手写 `status: effective` 或代跑 `approve`。
- 严禁把 `需读章节` 写成中文标题（如 `§业务规则` 或 `接口清单`），严禁写超过 50 章节的超大跨度或编造不存在的章节号（导致切片为空或与声明不符）。
- 严禁 `write_scope` 写 `**` 或 `**/*` 全仓通配（这会让写域门禁形同虚设，应收敛到具体业务目录 glob），严禁遗漏 FM `write_scope` 或 §5 `write-scope` 表其中一处。
- 严禁为了通过 `docpack build` 给上游编造 `status: effective` 或在正式任务包使用 `--allow-draft-upstream`。
- 严禁修改 H2 原文（特别是丢掉 `（A 编写）` 等后缀）、增加「例外登记」H2、留 `<...>` 占位符。
- 若上游文档有任何一处还不是 `effective`，立即停手报告，不强行生成正式可签发任务包。

【应读取的规范与上下文】
- 本技能 SKILL.md；docs/standards/AGENTS.md 及任务包/编码规约相关规范。
- 模板：docs/00-governance/templates/task-pack-template.md。
- 已生效上游文档：docs/requirements/auth/auth-feat-01-login.md、docs/requirements/auth/auth-mod.md、docs/design/auth/auth-td-001-design.md，以及（若本任务涉及）docs/design/auth/auth-api-001-login.md、docs/design/auth/auth-db-001-card.md。
- 现有仓库目录结构（只读，确认 src 写域 glob 与测试框架路径真实存在或命名合理，不虚构 Java 包名与现有结构冲突）。
- context build 输出的规则卡片与上游切片（核对哪些章节是真正需要的，确定 §2 `需读章节` 选择器）。

【交付物形式与验收门禁】
1. 交付 TASK 文件绝对/相对路径、编号 TASK-AUTH-02-01、声明的 write_scope、§2 引用清单（上游编号 + 定位 + 需读章节选择器 + 机器回填的版本与校验值）。
2. 三方一致性证据：粘贴 `docpack build` 与 `docpack verify` 的真实输出与退出码（均须 exit 0），明确说明 `ctx:` 行、`table:task-refs` 需读章节与 §3 `ctx:begin` 切片集合三者一致。
3. 门禁与签发状态：粘贴 `lint --path ... --fail-on-warn` 真实退出码（exit 0）；说明当前 TASK 处于 draft / in_review（已 review-submit）/ effective（已真人 approve）中的哪一状态。
4. 给编码阶段的解锁说明：明确写出“只有本 TASK 变为 `effective` 后，编码 Agent 才能切到合规分支并跑 `docpack verify` 与 `exec preflight` 开工”，若尚未生效，给出王芳执行的单条 approve 命令文本供真人运行。
```

#### 4.6.11 `sdlc-to-testing`（S4b 编写 TP 测试计划与 TC 测试用例集）

**适用时机**：`FEAT`（含 AC）已 `effective` 后即可开始，可与 `sdlc-to-tasks` 和 S5 编码并行；S6 测试执行前必须就绪。主笔 R7。

**契约依据**（已核对模板原文）：
- `TP`：模板 `test-plan-template.md`；示例路径 `docs/testing/auth/auth-tp-001-plan.md`；FM 编号键固定为 `code: TP-AUTH-001`（codeLabel 为 `编号`，对应正文粗体行 `**编号**`，FM 里不要另加 `编号` 键）+ `对应需求`（填 FEAT-AUTH-01）、`被测版本`；无业务表锚点；固定 10 个 H2（1. 测试范围、2. 测试类型与覆盖对象、3. 需求覆盖映射、4. 测试环境与数据、5. 进度安排、6. 准入条件、7. 准出条件、8. 风险与应对、9. 人员与分工、变更记录）；**`TP` 走 `approve` 生效链**。
- `TC`：模板 `test-case-template.md`；示例路径 `docs/testing/auth/auth-test-cases.md`（`filePattern` 匹配含 `test-cases` 的该模式）；**无文档级 `code`**（`noCode: true`），FM 有 `status: draft`、`version: v0.1`、`特性: FEAT-AUTH-01`、`被测版本: v1.0.0`；锚点 `test-cases`（在 `1. 用例索引` 下），8 列：`用例编号 | 名称 | 类型 | 优先级 | 关联验收标准 | 结果 | 自动化测试标识 | 证据`；固定 6 个 H2（1. 用例索引、2. 用例详情、3. 设计方法记录、4. 覆盖统计、5. 未覆盖项、变更记录）；**`TC` 不走 `approve`**，保持 `draft` 经 MR 评审与 `lint`/`trace` 0 error 闭环！

```text
请使用技能 sdlc-to-testing 基于已生效的 FEAT-AUTH-01 与 TD/API 契约设计测试计划 TP 与测试用例集 TC（严格按该技能 SKILL.md、模板与追溯规则执行）。

【目标】
为 auth 域“账号密码登录与锁定风控”特性（FEAT-AUTH-01）产出：
1. 测试计划 TP-AUTH-001：docs/testing/auth/auth-tp-001-plan.md（走 review-pack / review-submit / 真人 approve 生效链）；
2. 测试用例集：docs/testing/auth/auth-test-cases.md（用例编号在表内逐行定义，如 TC-AUTH-01-001，关联 AC-AUTH-01-01 等真实 AC；本文档无文档级 code，保持 draft 走 MR + lint/trace 闭环，不走 approve）。
起草人 author 填「李聪」；TP 后续由王芳真人 approve，TC 由人类评审人通过 MR 评审合入。

【范围】
- 允许写入（仅当目标文件不存在或为 draft 时）：docs/testing/auth/auth-tp-001-plan.md 和 docs/testing/auth/auth-test-cases.md（若需按模块拆多份 TC 文件，文件名须符合 ^[a-z0-9-]+test-cases\.md$ 或契约 filePattern 其它分支，例如 auth-login-test-cases.md 匹配 ^[a-z0-9-]+test-cases\.md$）。
- 本次只做测试设计文档（TP/TC），**不编写测试代码文件**，也**不伪造测试执行结果**——设计阶段 TC 表的「结果」列统一填「未执行」，「证据」列填「—」以外的合规待执行说明（若 lint 对证据列占位有特定要求按模板默认值 `—` 或契约允许的非空说明填写，以 lint 实测 0 error 为准）。
- 若发现上游 FEAT 的 AC 本身不可测或缺失核心场景，不擅自修改上游 AC，列出缺口并建议转 `sdlc-change-request`。

【允许执行的操作】
1. 前置核验：确认 docs/requirements/auth/auth-feat-01-login.md 为 `status: effective`；核对 `对应需求` 的真实值（填 `FEAT-AUTH-01` 或 `MOD-AUTH`——TRACE-GRAPH-FIELDS-ONLY 只认 MOD/FEAT 编号，不要填 PRD-100）、`被测版本`（如 v1.0.0，与后续 TR 报告版本号对齐）。若引用的 API/DB 文档尚未生效，测试计划中引用时如实标注其当前状态，不把草稿接口当已生效契约。
2. 运行上下文装配：`node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-testing`（如需聚焦特性切片可加 --feature FEAT-AUTH-01 或按本技能上下文参数支持情况执行）。
3. 编写 TP（模板 test-plan-template.md 原样 10 个 H2：1. 测试范围、2. 测试类型与覆盖对象、3. 需求覆盖映射、4. 测试环境与数据、5. 进度安排、6. 准入条件、7. 准出条件、8. 风险与应对、9. 人员与分工、变更记录）：
   - FM 按模板原样键填写：code（模板编号键）: TP-AUTH-001、对应需求: FEAT-AUTH-01（模板 `对应需求` 值按 LINT/trace 引用规范填 FEAT-AUTH-01，与 sampleRel 基线一致）、被测版本: v1.0.0、status: draft、version: v0.1、author: 李聪、template_version: v2.0。
   - 第 3 章「需求覆盖映射」用普通段落或表格/列表（无预置锚点要求，但若自行加 markdown 表避免全 `—` 假行）逐条列出 FR-AUTH-01-01、AC-AUTH-01-01 等覆盖点与对应测试类型/计划 TC 编号段；每条 AC 至少映射 1 条 TC。
   - 第 6、7 章「准入条件」「准出条件」写可量化判据（如准入：TP 生效、测试环境就绪、可测构建版本 tag 确定；准出：P0/P1 用例执行率 100%、阻断/严重缺陷清零、TR 评审通过）。
4. 编写 TC（模板 test-case-template.md 原样 6 个 H2：1. 用例索引、2. 用例详情、3. 设计方法记录、4. 覆盖统计、5. 未覆盖项、变更记录，保留 `<!-- table:test-cases -->` 锚点）：
   - FM 严格按模板原样键（TC **没有 `code` 键，严禁添加**）：status: draft、version: v0.1、template_version: v2.0、author: 李聪、title、特性: FEAT-AUTH-01、被测版本: v1.0.0。
   - `test-cases` 表头精确为 8 列：`| 用例编号 | 名称 | 类型 | 优先级 | 关联验收标准 | 结果 | 自动化测试标识 | 证据 |`。
     - `用例编号`：格式严格匹配 `TC-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{3}`，如 TC-AUTH-01-001、TC-AUTH-01-002（第二段 `01` 与特性序号 01 对齐），全仓唯一不重复。
     - `类型`：业务/测试类型（如 `正向`、`异常`、`边界`、`并发`、`权限` 等，首行默认样本为 `正向`）。
     - `优先级`：P0 / P1 / P2。
     - `关联验收标准`：填**已在上游 FEAT 中真实存在的 AC 编号**（如 AC-AUTH-01-01，正则 `AC-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{2}`），严禁编造不存在的 AC 编号（会被 `TRACE-ORPHAN-MATRIX` / 追溯门禁拦截）；如一条 TC 关联多条 AC 用契约支持的分隔符（如 `、` 或 `, `，先跑 lint/trace 验证解析无误）。
     - `结果`：设计阶段全部填 **`未执行`**（不要写 `通过`！未跑测试写通过属于伪造证据）。
     - `自动化测试标识`：**不要留空或填 `—`**（`TRACE-COVERAGE-JUNIT` 对空/`—` 直接报错）。自动化用例填**计划实现的精确 JUnit 标识**，推荐固定格式 `全限定类名#方法名`（如 `com.riccon.auth.AuthLoginServiceTest#loginSucceedsWithValidPassword`、`com.riccon.auth.AuthLoginServiceTest#lockAfterMaxFailures`），S5 TDD 编写的测试类与方法名必须与这里逐字一致（若编码改了名，执行阶段须回来同步本列）；一条 TC 对应多个测试方法时用逗号或空格分隔。纯人工用例填 `人工`，但门禁对 `人工` 行要求 `结果` 为 `通过` 且 `证据` 非空非 `—`，因此未执行的人工用例在全量 `trace` 下会报错——设计阶段如实填 `人工`+`未执行` 并在交接披露，严禁为过 trace 把人工用例谎填 `通过`。
   - 第 2 章「用例详情」用三级标题（如 `### TC-AUTH-01-001 标题`，三级标题不影响 H2 精确序列！）或表格写每条重点用例的具体前置数据、操作步骤、测试数据（脱敏虚构值）与可观察预期结果。
   - 覆盖场景必须完整：核心正常流、阈值边界（如最大失败次数 N 取 N-1、N、N+1）、空输入/超长字符串、无权限角色操作、并发重复提交/同时登录冲突、锁定状态自动解锁边界；每条核心 AC 都有对应 TC，第 4 章覆盖统计用真实数字计算（条数与表内行数一致，禁写估算假数）。
5. 运行机器门禁（必须 0 error）：
   - `node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/testing/auth/auth-tp-001-plan.md --fail-on-warn`
   - `node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/testing/auth/auth-test-cases.md --fail-on-warn`
   - `node docs/00-governance/scripts/sdlc-gate.cjs trace`（检查 `TC` 表的用例编号与关联 AC 已进追溯图且无幽灵引用）
   - 阶段门禁边界（重要，先理解再汇报）：`lint --path` 不会跑 JUnit 比对，本阶段 TP/TC 的 `lint --path --fail-on-warn` 必须 **exit 0**；而全量 `trace` 还包含 `TRACE-COVERAGE-JUNIT`（检查 TC 关联 AC、`自动化测试标识` 非空、AC 覆盖，并在有 XML 时验证通过）以及矩阵 17 项检查表 `结论`（模板默认「待填」会报 `TRACE-COVERAGE-ALL-ITEMS`）。S4 设计阶段 TC `结果` 如实填「未执行」时，全量 `trace` 因未执行人工用例、部分 AC 未关联 TC 或矩阵 17 项未核对而报错属于**阶段未到的正常信号**——**严禁**为消这些 error 把 TC 结果谎填通过或伪造 XML。交付时如实区分「TP/TC 自身 lint 0 error、TC 引用的 AC 均真实存在」与「全链路 trace/JUnit/矩阵门禁待 S5/S6 执行后闭环」。
6. 分流生效闭环（严格区分两类不同规则）：
   - `TP`（`requiresApprovalSignature: true`）：运行 `node docs/00-governance/scripts/sdlc-gate.cjs review-pack --file docs/testing/auth/auth-tp-001-plan.md --mode independent --reviewer <独立评审模型标识>` → 交独立 Critic → 合规结果由我授权后执行 `review-submit` → 提醒王芳真人执行 `approve --file docs/testing/auth/auth-tp-001-plan.md --signer 王芳`。
   - `TC`（`requiresApprovalSignature: false`）：**绝不调用 review-pack / review-submit / approve**（引擎会直接拒绝 exit 1）。保持 `status: draft`（不要改成 `effective`！），通过 Git 分支提交 MR、附上述 `lint --path` 与 `trace` 的 0 error 证据，请 R7 测试负责人评审合入。

【禁止执行的操作】
- 严禁对 `TC` 文档调用 `review-pack`/`review-submit`/`approve`，严禁给 TC 添加文档级 `code` 字段或把 TC 的 `status` 改成 `effective`；严禁给 TC 伪造 `review` 或 `approval` 字段。
- 严禁在设计阶段把 TC `结果` 列写成「通过」/「已通过」或编造执行证据——设计阶段只能是 `未执行`（真实执行结果由 `sdlc-test-execution` 阶段填回）。
- 严禁引用上游 FEAT 中不存在的 AC 编号（幽灵 AC），严禁自造 AC 编号格式（如 AC-001、AC-AUTH-1）或 TC 编号格式（如 TC-001）。
- 严禁测试数据中包含真实个人身份证号、真实银行卡号全号、真实手机号段真人数据、真实密码或密钥样式字符串（SEC-CRED-SCAN 扫描文档与代码块）。
- 严禁改动 TP 的 10 个 H2 或 TC 的 6 个 H2，严禁漏 `test-cases` 锚点、留 `<...>` 占位或全 `—` 表行。
- 严禁修改上游已生效 FEAT/TD 正文来迁就测试设计。

【应读取的规范与上下文】
- 本技能 SKILL.md；docs/standards/ 下测试设计、用例编写规范与 AGENTS.md 测试纪律。
- 模板：docs/00-governance/templates/test-plan-template.md 和 test-case-template.md。
- 上游已生效文档：docs/requirements/auth/auth-feat-01-login.md（逐条 FR 与 AC 原文！）、docs/requirements/auth/auth-mod.md（BR、权限矩阵、角色边界），以及若已生效的 docs/design/auth/auth-api-001-login.md、docs/design/auth/auth-td-001-design.md。
- .sdlc/roles.yaml（核对测试计划 `人员与分工` 中写的人名/角色真实合规）。

【交付物形式与验收门禁】
1. 交付文件与覆盖矩阵：TP-AUTH-001 路径、TC 文档路径、以及 `AC 编号 → 覆盖它的 TC 用例编号列表` 映射表（指出是否 100% 覆盖上游全部 AC，未覆盖的在 TC「5. 未覆盖项」写明原因）。
2. 机器门禁证据：TP 与 TC 各自 `lint --path ... --fail-on-warn` 的真实退出码（均须 exit 0）与 `trace` 输出摘要（区分追溯结构问题与待执行 JUnit 问题，不得隐瞒）。
3. 双轨闭环交接说明：
   - TP：说明 review-pack（及 review-submit 若已做）状态与报告路径，给出王芳 approve 命令文本；
   - TC：明确说明「TC 保持 draft，需提 MR 由人类评审人评审合入；未执行测试，结果列已如实填未执行」，并给出 `git add` / 分支名（如 `test/auth/TP-AUTH-001` 或团队测试分支命名）建议（不擅自直接 push 到受保护主分支）。
```

#### 4.6.12 `sdlc-implement`（S5 编码实现、守卫检查与 DELIVERY 交付说明）

**适用时机**：`TASK` 已 `status: effective`，且 `docpack verify` 和 `exec preflight` 全部 `exit 0` 后。主笔 R6。**代码与 `DELIVERY` 都走 Git MR + CI 门禁，不走 `approve`。**

**契约依据**（已从 `delivery-note-template.md` 原文核对）：
- `DELIVERY` 模板 `delivery-note-template.md`；示例路径 `docs/tasks/auth-task-02-01-delivery.md`（匹配 `^[a-z0-9-]*delivery[a-z0-9-]*\.md$`）。
- frontmatter 原样键（只有 5 个业务/元数据键，**无 `code`、无 `status`、无 `version`**）：`template_version: v2.0`、`author`、`title`、`任务包: TASK-AUTH-02-01`、`分支: feat/auth/TASK-AUTH-02-01`、`提交范围: <变更文件/glob 列表>`。
- 固定 **7 个 H2**（无锚点表）：`1. 改动摘要`、`2. 逐章自检结果`、`3. 例外清单`、`4. 遗留清单`、`5. 验证记录`、`6. Agent 参与情况`、`变更记录`。

```text
请使用技能 sdlc-implement 按已生效任务包 TASK-AUTH-02-01 实施编码（严格按该技能 SKILL.md 与 sdlc-test-driven-development 纪律执行）。

【目标】
在任务包声明的 `write_scope` 边界内完成“账号密码登录核心认证与失败锁定逻辑”的实现与单元测试：
1. 先核验任务包有效性与开工门禁，切到合规分支 feat/auth/TASK-AUTH-02-01；
2. 遵循 TDD 红-绿-重构循环编写测试代码与业务实现。**测试与 AC 的对应靠 TC 表驱动**：编码前先只读 `TC` 用例表（docs/testing/auth/auth-test-cases.md）的「用例编号 / 关联验收标准 / 自动化测试标识」三列，**直接按 TC 已声明的 `自动化测试标识`（推荐格式 `全限定类名#方法名`，如 `com.riccon.auth.AuthLoginServiceTest#loginSucceeds`）来命名你的测试类全限定名与方法名**（同时可加 `@Tag("AC-...")` 注解方便人类阅读），跑测试产出真实 JUnit XML；
3. 产出 `DELIVERY` 交付说明（落盘 docs/tasks/auth-task-02-01-delivery.md）并运行全部代码/交付物机器门禁，准备提交 MR 由人类评审合入。
所有证据（测试通过数、lint 结果、覆盖率或 JUnit XML 路径）必须来自真实命令输出。

【范围】
- 允许写入代码与测试的路径严格等于 TASK `write_scope`（例如 `src/**/auth/**` 与 `src/test/**`——执行前先读取 TASK frontmatter `write_scope` 的实际值，若与本 Prompt 括号示例不同，以 TASK 文件里声明且经核验的 write_scope 为准）。
- 允许新增一个交付说明文档：docs/tasks/auth-task-02-01-delivery.md（符合 DELIVERY filePattern 且 `任务包` 字段填 TASK-AUTH-02-01）。
- 允许本地 git 操作：checkout -b feat/auth/TASK-AUTH-02-01（若分支已存在且干净可切换，先确认工作区状态），本地 git add/commit 暂存你的改动；**未经我明确指令不执行 git push，绝不向 main/master/develop 等受保护分支直接提交或推送**。

【允许执行的操作】
1. 开工前四项硬门禁（全部 exit 0 才允许创建/修改任何 src 代码文件）：
   - 读取 docs/tasks/auth-task-02-01-login.md（或你指定的 TASK 路径）确认 frontmatter `status` 精确为 `effective`（同时记录 `write_scope` 和 §3 切片内容）；
   - `node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --path <TASK文件路径>` （必须 exit 0）
   - `node docs/00-governance/scripts/sdlc-gate.cjs exec preflight --task TASK-AUTH-02-01 --branch feat/auth/TASK-AUTH-02-01 --base origin/main` （必须 exit 0；其中四组分别校验 CR 未结清、分支命名、写域与上游生效）
   - `node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-implement --task TASK-AUTH-02-01` （装配执行红线与任务切片，离线层直接读 TASK §3 已内嵌快照；仅当确有必要核对白名单上游时才按 §2 定位受控追读，若发现上游已变动立即停止编码并报告刷新）
   若 `docpack verify` 或 `exec preflight` 任一步非 0，立即停止并按失败原因处理（未结清 CR 转 sdlc-change-request；分支名错误先切正确分支；上游未生效先推动上游 approve），**绝不改脚本或跳过门禁写码**。
2. 按 TDD 纪律推进（详细循环可加载 `sdlc-test-driven-development` 技能协同）：
   - 先写/补充失败测试：优先复用 TC 表该用例已声明的 `自动化测试标识`（`类全限定名#方法名`），使测试类的 package+类名、方法名与之**逐字一致**；并给测试方法加 `@Tag("<对应AC编号>")` 便于人类阅读。先运行测试确认**确实失败（Red）**且失败原因符合预期（业务断言失败或合理的未实现编译缺口，而非环境端口占用），保存真实失败输出摘要。**严禁篡改测试断言去迎合错误实现。**
   - 最小实现让测试转绿（Green）：只写满足当前契约与切片的实现，不顺手加无关功能、不擅自重构无关模块；再次跑测试确认全部通过并生成标准 JUnit XML（如 Maven Surefire `target/surefire-reports/TEST-*.xml` 或 Gradle `build/test-results/test/TEST-*.xml`）。
   - 重构（Refactor）：在测试保持全绿的前提下消除重复与坏味道，再次运行测试确认不回归。
3. 严格遵守编码红线：禁止明文密码/敏感卡号日志，密钥用环境变量或配置中心（`${ENV_NAME}` 形式引用，不写死值）；SQL 参数化防注入；写接口遵守幂等与并发状态冲突语义；不引入未经契约/规范允许的全局 snake_case↔camelCase Map 自动转换；不修改测试断言去迎合错误实现。
4. 每次写完一批代码后自查写域与 diff 门禁：
   - `node docs/00-governance/scripts/sdlc-gate.cjs exec scope --base origin/main --task TASK-AUTH-02-01`
   - `node docs/00-governance/scripts/sdlc-gate.cjs check-diff --base origin/main --mode check --junit <真实JUnit XML路径>`
5. 编写 `DELIVERY` 交付说明 docs/tasks/auth-task-02-01-delivery.md：
   - 从 docs/00-governance/templates/delivery-note-template.md 原样复制 frontmatter 5 键（**严禁添加 `code`、`status`、`version`、`approval`、`review` 键**）：template_version: v2.0、author: 李聪、title: TASK-AUTH-02-01 交付说明、任务包: TASK-AUTH-02-01、分支: feat/auth/TASK-AUTH-02-01、提交范围: 填写真实改动文件列表（与 git diff --name-only origin/main...HEAD 实测一致）。
   - 原样保留 7 个 H2（1. 改动摘要、2. 逐章自检结果、3. 例外清单、4. 遗留清单、5. 验证记录、6. Agent 参与情况、变更记录；注意无「例外登记」节，叫「3. 例外清单」）。
   - `1. 改动摘要`：列出新增/修改的类与职责、对应 AC 清单、真实代码文件相对路径。
   - `2. 逐章自检结果`：只填**真实执行过的门禁/命令退出码与结果摘要**（如 docpack verify exit 0、exec preflight exit 0、单元测试 X 个通过 0 失败、lint/trace 退出码），未执行项写“未执行”并说明原因，严禁写“全部正常”“完全符合规范”等空话。
   - `3. 例外清单` 与 `4. 遗留清单`：无已批准例外写“无”（或按 lint 允许的无例外说明，禁全 `—` 假表行——本模板无锚点表，写普通段落即可；若存在未解决遗留项必须如实列出，禁止隐瞒）。
   - `5. 验证记录`：粘贴实际运行的测试命令、JUnit XML 相对路径、真实通过/失败/跳过统计与关键边界用例结果（附 Red→Green 关键证据摘要）。
   - `6. Agent 参与情况`：如实披露哪些设计片段、代码与测试由 AI Agent 生成、人类做了什么决策/修改（不要写“完全由人类编写”这类虚假声明）。
6. 交付前运行完整门禁（全部 0 error）：
   - `node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/tasks/auth-task-02-01-delivery.md --fail-on-warn` （lint 族只校验文档规则，JUnit 核对交给 trace 族）
   - 本任务用例的 JUnit 实测核验（用 --rules 聚焦 JUnit 规则 + --path 指定相关 TC 文件，避免全仓其它未完成特性干扰本任务自检）：`node docs/00-governance/scripts/sdlc-gate.cjs trace --rules TRACE-COVERAGE-JUNIT --path <本次关联TC文件路径> --junit <真实JUnit XML文件或目录>` （必须 exit 0：`TRACE-COVERAGE-JUNIT` 按 TC 表「自动化测试标识」与 XML `<testcase>` 的 name/去括号 plainName/classname#name/classname#plainName/classname.plainName 精确相等匹配，且要求匹配项无 failure/error/skipped）
   - 若发现代码测试方法名与 TC 表已写的 `自动化测试标识` 对不上：优先把测试类/方法重命名对齐 TC（这样无需改 TC 文件）；**严禁在 TASK write_scope 之外擅自改 TC 文档**（会触发 EXEC-SCOPE-GATE）。确实需要改 TC 时，列出建议改动交给 R7 通过 TC 的 MR 流程更新。
   - `node docs/00-governance/scripts/sdlc-gate.cjs check-diff --base origin/main --mode check --junit <真实JUnit XML路径>`
   - `node docs/00-governance/scripts/sdlc-gate.cjs exec all --branch feat/auth/TASK-AUTH-02-01 --task TASK-AUTH-02-01 --base origin/main`

【禁止执行的操作】
- 严禁在 `docpack verify` 或 `exec preflight` 未通过（非 exit 0）时写任何 src 代码，严禁使用 `--allow-draft-upstream` 绕过上游 effective 检查。
- 严禁在 `DELIVERY` 调用或建议 `review-pack`、`review-submit`、`approve`（DELIVERY 的 `requiresApprovalSignature=false`，调用会被拒 exit 1），严禁给 DELIVERY frontmatter 加 `status`/`version`/`code` 或把正文状态写成已签发 effective。
- 严禁触碰 `write_scope` 之外的文件，尤其严禁修改：docs/00-governance/（模板/脚本/矩阵/白名单）、docs/standards/、AGENTS.md、.sdlc/owners.yaml、.sdlc/roles.yaml、.sdlc/metrics-baseline.json、TASK 文档本身（编码阶段不回去改任务包来扩权）。
- 严禁伪造 JUnit XML、删测试、注释掉失败断言、`@Disabled`/`@Ignore` 跳过验收用例（除非有已批准 ADR/CR 且如实披露），或为了让 `trace --junit` 过而复制假 testcase XML。
- 严禁直接在 main/master/develop/staging/production/prod 分支开发或提交，严禁 `git push --force`，严禁未经我授权执行 `git push`。
- 严禁硬编码密钥/密码/Token 或打印明文密码日志（SEC-CRED-SCAN）。

【应读取的规范与上下文】
- 本技能 SKILL.md、协同技能 `sdlc-test-driven-development` 的 SKILL.md 与其 `writing-good-tests.md`（测试写作最佳实践）。
- 任务包文档全文（A 编写区与 §3 内嵌上游切片——这是你的**离线主上下文**，§3 已含被引用上游切片原文与哈希）。
- docs/standards/ 下编码规范、安全规范、测试规范与 AGENTS.md 托管块（分支命名、写域与禁改区红线）。
- 项目现有工程结构：pom.xml / build.gradle 等构建配置（只读以确认正确测试命令，不擅改依赖版本除非任务包明确授权且在我同意下）、同模块已有代码风格与测试基类。

【交付物形式与验收门禁】
1. 交付变更文件全量清单（新增/修改分别列出绝对/相对路径）并标注每个文件是否落在 TASK `write_scope` 内（必须 100% 在范围内），确认无工作区无关漂移（`git status --porcelain` 核对）。
2. 交付 docs/tasks/auth-task-02-01-delivery.md（内容如上 7 节如实填写），并给出 MR 标题与描述草稿（包含 TASK 编号、关联 AC、测试证据链接/路径与 DELIVERY 路径）。
3. 粘贴真实门禁证据：测试运行命令与通过统计（JUnit XML 路径）、`docpack verify`、`exec preflight`、`lint --path <DELIVERY> --junit ...`、`trace --junit ...`、`check-diff` 的实际退出码（全部 exit 0 才算交付就绪；任何非 0 未解决项必须明确列出并说明卡点）。
4. 明确下一步：由用户/维护者审阅并决定是否 push 分支与创建 MR，代码经人类评审人评审通过且 CI 全绿后合入受保护主分支（说明本阶段不走 `approve`）。
```

#### 4.6.13 `sdlc-test-driven-development`（S5 TDD 红-绿-重构纪律专项）

**适用时机**：S5 编码循环内，需要强化测试先行、真实断言与 AC 可追溯纪律时使用（与 `sdlc-implement` 协同；本技能由第三方同名 `test-driven-development` 改名加 `sdlc-` 前缀）。本技能不产出受管规格文档，产测试代码、实现与 JUnit 证据（或单测级小切片建议）。

```text
请使用技能 sdlc-test-driven-development 以严格的测试驱动开发（TDD）方式完成以下编码切片（与 sdlc-implement 写域和门禁纪律一致）。

【目标】
在合规写域内用 Red → Green → Refactor 循环实现一个可独立验证的行为切片：“账号密码登录连续失败锁定规则（AC-AUTH-01-01 正向成功、AC-AUTH-01-02 错误密码计数、AC-AUTH-01-03 达到阈值锁定拒绝——具体 AC 编号以 TASK 文档中真实存在的 AC 为准，执行前先读取核对）”。
要求每个 AC 都有真实可失败的测试证明其必要性，实现代码最小且干净，测试证据可被 `trace --junit` 识别。

【范围】
- 编码前必须先读取当前任务包（默认示例 TASK-AUTH-02-01，路径从任务上下文或 docs/tasks/ 下定位）的 frontmatter 确认 `status: effective`，并读取其 `write_scope` 与 §3 切片；本轮只实现你与我确认的那 1 个行为切片（上面示例约 3 条 AC），完成后停下汇报结果，等我确认是否进入下一切片。
- 文件写入范围：严格限制在 TASK `write_scope` 声明的测试目录与业务源码目录内（如 src/test/... 与 src/main/... 对应模块路径），禁止碰 docs/00-governance、docs/standards、AGENTS.md、TASK 文档本身与 .sdlc/ 配置。

【允许执行的操作】
1. 开工前运行只读检查：
   - `node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-test-driven-development --task <TASK编号>`
   - `node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --task <TASK编号>` （必须 exit 0）
   - `node docs/00-governance/scripts/sdlc-gate.cjs exec preflight --task <TASK编号> --branch <当前Git分支名> --base origin/main` （分支须匹配 ^(feat|fix)/[a-z][a-z0-9-]*/(TASK-[A-Z][A-Z0-9]{1,15}-\d{2}-\d{2})(-[a-z0-9-]+)?$ 且包含当前 TASK 编号，否则先切到 feat/auth/TASK-AUTH-02-01 这类合规分支再继续）
2. 先读技能内的测试写作指南 `writing-good-tests.md`（位于本技能目录下，如 sdlc-test-driven-development/writing-good-tests.md）并按其标准写测试（行为命名、单一断言焦点、AAA 结构、独立可重复、不依赖测试执行顺序）。
3. 对切片中的每条 AC 依次严格执行一轮 TDD：
   - 【Red】编写该 AC 对应的测试方法：先从 TC 表（docs/testing/auth/auth-test-cases.md）查出「关联验收标准」含本 AC 的用例行及其 `自动化测试标识`（格式如 `com.riccon.auth.AuthLoginServiceTest#loginSucceeds`），让测试类全限定名与方法名**精确等于该标识**；同时加 `@Tag("<AC编号>")` 与 `@DisplayName("<AC编号> ...")` 便于人类阅读（注意：引擎门禁不靠 `@Tag` 匹配 JUnit，靠的是 TC 表 `自动化测试标识` 与 XML `<testcase>` 的精确名称匹配，所以类名#方法名与 TC 表一致才是关键）。写具体业务断言（断言返回 `code==0`、`data` 具体字段值、或预期业务异常码/状态变化），禁止只写 `assertNotNull` 或恒真断言。
   - 运行该测试命令（如 `mvn test -Dtest=AuthLoginServiceTest#...` 或 `./gradlew test --tests ...`），**记录真实失败输出**：确认失败原因是“目标行为尚未实现导致的业务断言失败/预期异常未抛出”，而不是编译失败或环境端口占用（如果是因为被测类/方法还不存在导致编译不过，属于合法 Red 的一种，但需在摘要里注明是编译期 Red 并立即补最小空实现进入断言级 Red 验证）。
   - 【Green】只编写刚好让当前测试通过的最少业务代码（不过度设计、不提前实现后续 AC 的逻辑）。重新运行测试，确认该测试及已有测试**全部通过**。
   - 【Refactor】在测试持续全绿前提下重构命名、消除重复、提取小函数；再次运行测试确认仍 100% 通过。记录本轮的 Red 退出码/失败摘要 → Green 退出码/通过统计。
4. 循环全部完成后，运行测试套件生成标准 JUnit XML 报告，并核对 TC 表「自动化测试标识」与 JUnit `<testcase>` 的一一对应（参数化测试的 XML `name` 若带 `(参数)` 后缀，引擎会自动剥离括号生成 `plainName` 再比对，所以 `类全限定名#方法名` 格式最稳）。门禁按以下顺序核验：
   - `node docs/00-governance/scripts/sdlc-gate.cjs trace --rules TRACE-COVERAGE-JUNIT --path <关联TC文件路径> --junit <真实JUnit XML文件或目录>` （验证 `TRACE-COVERAGE-JUNIT`：按 TC 表「自动化测试标识」与 XML `<testcase>` 精确名称匹配且 passed，目标 exit 0；若 TC 自动化标识与测试方法名不一致，优先改测试命名对齐 TC，不在 write_scope 外越界改 TC 文件）
   - `node docs/00-governance/scripts/sdlc-gate.cjs exec scope --base origin/main --task <TASK编号>` （验证改动在 write_scope 内）

【禁止执行的操作】
- 严禁先写实现代码再补测试，严禁一次写完所有 AC 的实现再统一跑测试；严禁跳过 Red 直接写 Green（没看到测试失败就写实现的测试无法证明测试真的检验了行为）。
- 严禁写假断言、恒真断言、空测试体，或为了让测试变绿把断言改成当前错误实现的输出。
- 严禁伪造或手工编辑 JUnit XML 文件；严禁用 `@Disabled`、`@Ignore` 或删除测试掩盖失败。
- 严禁把 AC 绑定只写在 Markdown 文档或注释块里——`trace --junit` 从测试代码与 JUnit XML 提取证据，纯文档字符串不算覆盖（必须用测试注解 `@Tag` 或源码可识别的标识绑定）。
- 严禁在文档、测试代码或资源文件里硬编码真实密钥/密码/Token（测试假密码用明显虚构值如 `"test-pwd-not-real-123"` 并避免命中密钥正则误报形态）。
- 严禁修改 `write_scope` 之外的文件，严禁修改门禁脚本/测试框架配置来屏蔽规则，严禁执行 `approve` 或触碰受保护主分支。

【应读取的规范与上下文】
- 本技能 SKILL.md 与同目录 `writing-good-tests.md`（必读）。
- 当前 TASK 任务包的 `write_scope`、§3 内嵌上游切片（BR 条件与精度、AC 前提/操作/预期结果、自测要求）。
- 项目测试栈事实（只读 pom.xml/build.gradle 确认是 JUnit 5 还是其他框架，确认 @Tag 支持情况；若不是 JUnit 5，按引擎支持的测试标记格式绑定 AC 并用 `trace --junit` 实测确认）。
- context build 注入的测试纪律卡片与写路径边界规则。

【交付物形式与验收门禁】
1. 交付本切片 TDD 过程记录表：每条 AC 一行，列出「测试类#方法名」「@Tag 绑定的 AC 编号」「Red 阶段真实命令与失败摘要（含退出码）」「Green 阶段真实命令与通过统计」「Refactor 后复跑结果」——全部来自真实执行，严禁补写未发生的 Red 记录。
2. 交付代码与测试变更文件清单（确认 100% 位于 TASK `write_scope` 内，无越界改动），简述实现的设计要点与边界处理。
3. 机器门禁证据：`trace --junit <XML路径>` 真实输出与退出码（exit 0，确认 AC 覆盖已被识别且 0 failure/error），以及 `exec scope` 退出码（exit 0）。若 `trace --junit` 因跨模块全量 JUnit 尚未覆盖其它无关 AC 报覆盖 error，单独运行本任务测试子集生成 JUnit 或如实列出“本切片 AC 已覆盖通过、剩余未覆盖 AC 属于后续任务切片 X/Y”的证据（结合门禁实际行为说明，不篡改报告）。
4. 明确状态说明：本切片已可移交 `sdlc-implement` 汇总进 `DELIVERY` 并走代码 MR 流程；代码与测试本身不走 `approve`。
```

#### 4.6.14 `sdlc-test-execution`：测试执行、缺陷闭环与测试报告

- **阶段 / 执行者 / 优先级 / 上游输入 / 下游交付物**：S6 测试执行 / R7 测试人员（唯一写者与主责，Agent 在其授权下跑测起草） / 第 1 顺位产出真实 TR 与缺陷归因（其 `TR` 结果解锁 `RELEASE`） / `TP`（有效）、`TC`（用例库）、被测 `TD`/`API`、可测试部署环境 / `TR`（走签发链，`准出结论` 决定是否允许发布）+ 更新 `TC` 结果列（MR 流程）+ `BUG` 登记表（含逃逸归因）+ JUnit XML 归档。
- **执行优先级定位**：严格执行“准入不达标不进全量回归、报告数据与 XML/缺陷台账可交叉核对”；TR 走 16 类签发链（independent Critic → `approve`），而 `TC`、`BUG` **不走** `review-submit`/`approve`（保持 `status: draft`，靠 `lint` + `trace` + MR 评审更新）。
- **典型调用顺序**：
  ```bash
  node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-test-execution --feature FEAT-AUTH-01
  node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/testing/auth/auth-tp-001-plan.md --fail-on-warn
  # ...执行测试产出 JUnit XML，写 TR 与 BUG 后（TR 走完整评审链）：
  node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/testing/auth/ --fail-on-warn
  node docs/00-governance/scripts/sdlc-gate.cjs trace --rules TRACE-COVERAGE-JUNIT --path docs/testing/auth/auth-test-cases.md --junit <JUnit XML路径>
  node docs/00-governance/scripts/sdlc-gate.cjs review-pack --file docs/testing/auth/auth-tr-v1.0.0.md --mode independent --reviewer <独立评审模型标识>
  node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file docs/testing/auth/auth-tr-v1.0.0.md --report <Critic JSON> --reviewer critic-model-id
  node docs/00-governance/scripts/sdlc-gate.cjs approve --file docs/testing/auth/auth-tr-v1.0.0.md --signer licong --date 2026-12-24
  ```

**最佳实践 Prompt（可直接复制给测试执行 Agent）**：

````text
【角色与技能】你是本项目测试角色（R7 测试人员）授权的执行 Agent，现在加载并严格使用技能 sdlc-test-execution 执行 S6 测试执行与测试报告编写任务。你只测试和如实记录证据，不修改业务代码掩盖缺陷，不伪造测试通过结果或 JUnit XML。

【背景与目标】
- 本批次测试对象为被测版本 v1.0.0（特性 FEAT-AUTH-01 登录安全增强、FEAT-AUTH-02 会话管理），依据已生效测试计划 TP-AUTH-001、测试用例集 TC（docs/testing/auth/auth-test-cases.md）与技术方案/接口契约执行测试。
- 目标产出：
  1. 更新 docs/testing/auth/auth-test-cases.md 的真实执行结果（TC 文件 `status` 保持 `draft`、**不调用 approve**；只更新 `test-cases` 表的 `结果` 和 `证据` 列，TC 文档如有正文变更同步「变更记录」行与 `version` 修订记录，按团队测试分支 MR 合入）；
  2. 维护缺陷登记表 docs/testing/auth/auth-bugs.md（`BUG` 类型，`status` 保持 `draft`、**不调用 approve**），登记真实缺陷并完成逃逸归因；
  3. 新建测试报告 docs/testing/auth/auth-tr-v1.0.0.md（模板 sdlc-install/assets/kit/docs/00-governance/templates/test-report-template.md，`code` 建议为 TR-AUTH-v1.0.0，正则 `^TR-[A-Z][A-Z0-9]{1,15}-v\d+(\.\d+)*$`，走 16 类独立评审签发链生效）。
- 真实 JUnit XML 输出位置：<填入 CI 或本地测试产出的 XML 文件路径或直属目录路径>（不要让我编路径，先运行测试生成后再填真实路径）。

【输入与读取顺序】
1. 先运行上下文装配并阅读注入基线（记录 sb 值）：
   `node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-test-execution --feature FEAT-AUTH-01`
2. 读取：
   - docs/00-governance/ssot-rules.md（单一事实源与 A/B/C 三层任务包归属）与 docs/standards/testing-standard.md（测试规范）
   - docs/testing/auth/auth-tp-001-plan.md（核对 §6 准入条件、§7 准出条件、`对应需求` 与 `被测版本`）
   - docs/testing/auth/auth-test-cases.md（精确 6 个 H2：`1. 用例索引`、`2. 用例详情`、`3. 设计方法记录`、`4. 覆盖统计`、`5. 未覆盖项`、`变更记录`；`test-cases` 表 8 列：`用例编号 | 名称 | 类型 | 优先级 | 关联验收标准 | 结果 | 自动化测试标识 | 证据`）
   - 被测 `TD`/`API`/`DB` 文档（用于定位缺陷根因与上游期望行为，不改这些已生效上游文档）

【必做步骤】
1. 准入检查（硬前置）：读取 TP §6 准入条件（如 `TD`/`API`/`DB` 已生效、被测构建可用、测试环境就绪、SMOKE 冒烟通过）；检查本次涉及范围内的 CR 是否结清——运行 `node docs/00-governance/scripts/sdlc-gate.cjs exec cr --task <相关TASK编号>`，exit 非 0 或 TC 冒烟主路径大面积失败时如实报告“未达准入”，只执行准入评估与阻塞记录，**严禁**硬着头皮伪造全量回归结果。
2. 执行测试并留存证据：
   - 按 `被测版本` 拉取对应构建/镜像，执行自动化测试套件生成真实 JUnit XML（保留原始 XML 到 CI artifacts 或指定归档目录，禁止手改 XML 标签把 failure 删成 passed）；
   - 人工用例按 `TC` §2 用例详情逐步操作，保留真实截图/接口响应 traceId/数据库核验 SQL 结果等证据路径；
   - 记录真实执行环境（OS/JDK/DB 版本、被测代码 commit SHA、测试批次名、执行时间窗口、执行人/Agent）。
3. 更新 `TC` 用例索引（`test-cases` 表）：
   - `结果` 列只填真实执行状态（如 `通过`/`passed`/`失败`/`阻塞`/`未执行`/`不适用`——若项目自定义枚举先查 TC 模板或团队约定，保持一列一个值）；
   - `自动化测试标识` 列与**真实跑通（或真实失败）的测试方法完全对应**：自动化填 `全限定类名#方法名`（与 XML `<testcase>` 精确匹配；一个 TC 对应多个方法用逗号或空格分隔）；纯人工用例填 `人工`（注意门禁对 `人工` 行要求 `结果` 为 `通过` 且 `证据` 非空非 `—` 非占位，未执行的人工用例如实填 `未执行` 并说明原因，绝不把未执行的填成 `通过`）；
   - `证据` 列填真实可追溯证据（CI 运行 URL/构建号、JUnit XML 文件与 testcase 定位、缺陷编号 `BUG-AUTH-001`、人工证据文件路径），`通过` 必须有证据支撑；`失败` 的用例必须在 `证据` 列关联对应的 `BUG-...` 编号；
   - 同步更新 TC §4 覆盖统计、§5 未覆盖项的真实数字，使统计与 `test-cases` 表逐行计数一致（公式可复算：总数 = 通过 + 失败 + 阻塞 + 未执行等）。
4. 维护缺陷台账 docs/testing/auth/auth-bugs.md（模板 bug-registry-template.md）：
   - FM 精确原键：`status: draft`、`version`、`template_version: v2.0`、`author`、`title`、`适用域`、`root_cause_stage`、`escaped_upstream_doc`、`should_gate_have_caught`（**不要加 `code` 字段**，`noCode: true`）；正文 4 个 H2：`1. 缺陷索引`、`2. 缺陷详情`、`3. 缺陷分析`、`变更记录`。
   - §1 `bug-list` 表 6 列（表头一字不改）：`缺陷编号 | 标题 | 严重级别 | 优先级 | 关联需求或用例 | 当前状态`（编号正则 `BUG-[A-Z][A-Z0-9]{1,15}-\d{3}` 如 `BUG-AUTH-001`；关联列填真实的 AC 或 TC 编号，禁止写幽灵编号）。§2 缺陷详情给每个缺陷写清重现步骤、期望结果（引用 `BR-...`/`AC-...` 原文位置）、实际结果、根因定位（代码位置/commit）、修复 MR、回归验证结果。
   - 逃逸归因硬门禁（`lint` 规则 `LINT-FRONTMATTER-SCHEMA` 调 `escapeAttributionIssues` 强检 FM）：
     - FM 中 `root_cause_stage`、`escaped_upstream_doc`、`should_gate_have_caught` 三个键**永远必须存在且非空**，未闭环时填 `待归因` 是合法值；
     - 引擎判“关闭态”的精确口径（读 `exec.ts` `escapeAttributionIssues`）：只读 `d.fields["当前状态"] || d.kv["当前状态"]`——即文档头部粗体行 `**当前状态**：...`、FM 的 `当前状态` 键、或 `| 字段 | 内容 |` / `| 项 | 内容 |` 两列键值表里的 `当前状态` 行，且值精确等于 `已关闭`/`closed`/`已解决`。**注意当前引擎口径边界：`bug-list` 6 列表内的行级「当前状态」列不在这个取值来源里**（所以行级缺陷关闭时，团队必须在 §2/§3 同步写全该行的归因三要素并靠 MR 人工核验，不能只改行内状态列就以为机器已强检）；一旦上述文档级字段进入关闭态，机器强检规则如下（`root_cause_stage` 与 `should_gate_have_caught` 绝不能再填 `待归因`）：
       ① `root_cause_stage` 必须是枚举之一：`requirement`、`design`、`contract`、`task_pack`、`implementation`、`test`、`ops`（按根因真实发生阶段填，不得全推给 `implementation`）；
       ② 若 `root_cause_stage` 属于前四类上游阶段（`requirement`/`design`/`contract`/`task_pack`），机器强检 `escaped_upstream_doc` 非空、非 `—`/非 `无` 且含匹配 `(PRD|MOD|FEAT|TD|API|DB|UIUX|TASK)-[A-Za-z0-9-]+` 的编号（如漏写负数校验规则导致缺陷→填对应 `BR` 所属 `MOD-AUTH` 或 `PRD-100`；工程上还须确保该编号在仓库真实存在）；属于 `implementation`/`test`/`ops` 时机器只查字段非空，但仍应如实填写具体模块/代码位置或根因文档说明而非 `待归因`；
       ③ `should_gate_have_caught` 只能是 `yes`、`semantic`、`novel`（`yes`=现有机器规则本该拦截却漏了；`semantic`=需靠语义 Rubric/Golden Eval 才能拦截；`novel`=全新业务形态暂无法预设门禁）；
       ④ 当 `should_gate_have_caught` 为 `yes` 或 `semantic` 时，**frontmatter 还必须额外写 `gate_improvement_ref`**（或填表格/字段中的 `门禁改进项`）指向真实的门禁改进证据（非空且不为 `—`/`无`：`yes` → 新增机器规则 ID + 对应变异测试/回归用例编号或 PR 链接；`semantic` → 新增语义 Rubric ID + Golden Eval 案例编号或 PR 链接）。**特别注意：机器对此字段只检查“非空且不等于 `—`/`无`”（`exec.ts` 第 71 行），既不验证 PR 链接真伪，也不会拦截 `待补充` 三个字！** 正因为如此，诚实纪律必须靠人守住：如果门禁改进项还没真实创建，**先不要把文档级 `当前状态` 置为关闭态**（未关闭时三个字段合法填 `待归因` 就能通过 lint），等 PR/规则/案例真实存在后再填真实标识关闭；绝对禁止用 `待补充` 或不存在的 URL/编号糊弄过去！
5. 新建并填写测试报告 docs/testing/auth/auth-tr-v1.0.0.md：
   - 模板 `test-report-template.md`；FM 精确原键：`code: TR-AUTH-v1.0.0`、`status: draft`、`version: v0.1`、`template_version: v2.0`、`author`（填真实起草人姓名，且不能与后续 `--signer` 相同）、`title`、`被测版本: v1.0.0`（必填 `被测版本`；`code` 正则 `^TR-[A-Z][A-Z0-9]{1,15}-v\d+(\.\d+)*$`，文件名匹配 `^[a-z0-9]+-tr-.+\.md$`）。
   - 正文精确 9 个 H2：`1. 测试范围与被测版本`、`2. 执行环境`、`3. 执行统计`、`4. 缺陷统计`、`5. 需求覆盖情况`、`6. 未覆盖项与风险`、`7. 准出建议`、`8. Agent 参与情况`、`变更记录`（模板无预置表锚点，表格表头按模板原样保留，注意 `approve` 会自动剥离含“Agent 参与/自评”等标题节的 Critic 评审内容，所以**正文第 7 节「准出建议」的客观门禁数据必须自成体系、写在普通表格/字段键值中，不能只依赖第 8 节自证**）。
   - **门禁机读关键字段（必须放在 `| 字段 | 内容 |` 或 `| 项 | 内容 |` 两列键值表中，键名逐字精确）**：
     - `准出结论`：**只允许 `待评审` / `通过` / `有条件通过` / `不通过` 四选一**（枚举来自 `status-machines.json` `trReleaseConclusionEnum`），禁止写 `建议通过`/`基本通过`（`trace.ts` 只认前三个非待评审值中的 `通过` 与 `有条件通过`）。未经过 Critic 评审提交前保持 `待评审`；Critic 评审通过后按真实结果填写（若预期 `通过`，在 `review-submit` 完成时你/签发流程按契约落定最终 `准出结论`——注意：**在 `review-submit` 返回的 `review.decision` 为「通过/有条件通过」后、`approve` 前，把 `准出结论` 改为 `通过` 会改变内容哈希 `H`！**所以正确顺序是：**在评审提交前就把客观 `准出结论` 填准**（满足准出条件就填 `通过`），让 Critic 评审的就是这份含最终 `准出结论` 的冻结版本，评审通过后直接 `approve`，不要在 `approve` 前再改任何正文！）。
     - `JUnit 证据`：填写真实 JUnit XML 路径（**相对于项目根目录的路径或绝对路径**，也可填该目录下直属 `.xml` 所在目录路径——引擎 `loadJUnitPaths` 支持单文件路径或目录路径，传目录时读取该目录直属 `*.xml` 不递归子目录）。一旦填写了非 `—`/非“无”/非“待补”的 `JUnit 证据`，`trace` 会自动核对相关 TC 的自动化测试在 XML 中真实 passed！
     - `测试批次`（可选但建议填）：填 JUnit `<testsuite name="...">` 的批次名；填了以后引擎用 `tc.suiteNames.includes(requiredBatch)` 做**数组元素精确全等匹配**（`suiteNames` 收集自所有外层 `<testsuite>` 的 `name` 与 `id` 属性，**不是子串模糊包含**），必须与 XML 里 `<testsuite>` 的 `name`（或 `id`）逐字完全一致。
     - `覆盖特性`（建议填）：填本 TR 覆盖的 FEAT 编号（如 `FEAT-AUTH-01, FEAT-AUTH-02`），引擎会按它与 XML 对应筛选 TC 范围。
   - `TR` 正文需求侧一致性：`2. 执行环境` 中被测版本 commit SHA 与 `1. 测试范围与被测版本` 的 `被测版本` 对应同一发布候选；`3. 执行统计` 总用例数、通过数、失败数与 `TC` 表和 JUnit XML `<testsuite tests="..." failures="..." errors="..." skipped="...">` 完全对得上；`5. 需求覆盖情况` 引用的 FEAT/AC 编号全部真实存在（防 `TRACE-GRAPH-FIELDS-ONLY`）；`有条件通过` 时 FM 必须写 `exception_ids: [EX-2026-001, ...]` 且每个 `EX-` 在 `docs/00-governance/exceptions.md` 中登记有效（`exceptions.md` 表 8 列为 `例外编号 | 关联文档 | 例外内容 | 状态 | 到期日 | 批准人 | 登记人 | allow_effective`（若项目尚无此文件且未登记对应 `EX-`，`isExceptionValid` 会报“未在 exceptions.md 登记”，需先由 R10 按真实审批结果登记）；`isExceptionValid` 要求「状态」非 已关闭/已撤销/失效/closed、「到期日」为 YYYY-MM-DD 且不早于今天（UTC+8）、非空的「批准人」「登记人」不得为 `—`/含 `<`/命中代号正则。用于 Critic P1 豁免或 TR FM `exception_ids` 时引擎调 `isExceptionValid(..., false)`；用于豁免未关闭开放问题（`open-questions` 表「例外编号」列）时调 `isExceptionValid(..., true)`，强制要求 `allow_effective` 列为 `true`/`是`）——优先争取 `通过`，非必要不滥用 `有条件通过`。
   - 准出结论建议标准（如实执行）：P0 用例 100% 通过、阻断/P0/P1 缺陷全部关闭且回归通过、无未结清 CR 阻塞、`trace` 中本次范围 `TRACE-COVERAGE-JUNIT` 验证通过、逃逸归因完整 → 填 `通过`；存在非阻断 P2 遗留且有获批有效 `exception_ids` → 填 `有条件通过` 并写清风险与规避措施；存在阻断缺陷或未过准出条件 → 填 `不通过`（此时不要申请 `approve`，先修缺陷再回归重测出新版本 TR）。

【自检与门禁命令（必须实际执行并把退出码/输出摘要贴回）】
1. 测试文档与缺陷 lint（TC 和 BUG 均检查，期望 exit 0）：
   - `node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/testing/auth/ --fail-on-warn`
2. JUnit 与 AC 覆盖精准核验（验证 TR 的 `JUnit 证据` 与 TC 表真实对上，期望 `TRACE-COVERAGE-JUNIT` 无 error；用 `--rules TRACE-COVERAGE-JUNIT` 先隔离验证该族，再跑下方全量追溯看阶段差异）：
   - `node docs/00-governance/scripts/sdlc-gate.cjs trace --rules TRACE-COVERAGE-JUNIT --junit <真实JUnit XML文件或目录>`
   - 若 TC 是跨特性的合集且你希望只核对本次 TR 覆盖的特性，也可先跑全量 trace 看具体报错条目，逐一修复真实的“未执行自动化测试标识不存在/未 passed/孤立 AC”问题。
3. 评审与签发（TR 走 16 类签发链；TC 与 BUG **禁止**传给 `review-pack`/`review-submit`/`approve`，它们会 exit 1 拒绝）：
   - `node docs/00-governance/scripts/sdlc-gate.cjs review-pack --file docs/testing/auth/auth-tr-v1.0.0.md --mode independent --reviewer <独立评审模型标识>` （把生成的 .md 评审包交给与本会话隔离的 Critic 上下文评审）
   - `node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file docs/testing/auth/auth-tr-v1.0.0.md --report <Critic JSON> --reviewer <合法评审模型标识>` （提交被受理返回 exit 0，请查看返回 JSON 中 `review.decision`：若 `不通过` 则目标保持 `in_review` 且不可 `approve`，须修复 Critic 指出的问题后重走评审，不要直接 `approve` 撞墙）
   - `node docs/00-governance/scripts/sdlc-gate.cjs approve --file docs/testing/auth/auth-tr-v1.0.0.md --signer <owners.yaml中登记的姓名或id> --date <YYYY-MM-DD>` （--signer 传 owners.yaml owners 列表里的 id 或 name；禁止 TO 及匹配 ^(TO|R\d{1,2}|[A-Z]{1,5})$ 的角色代号如 R1/R3/PM，也禁止等于文档 author 本人；执行前先只读 .sdlc/owners.yaml 取已登记值，若未配置由项目负责人手工添加，Agent 绝不代填 owners.yaml）
   - 签发后核验：`node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/testing/auth/auth-tr-v1.0.0.md --fail-on-warn` （TR 生效后确认 `准出结论` 字段未被意外改动、与 `review.decision` 不冲突）

【禁止事项】
- 严禁伪造 JUnit XML、篡改 failure/error 为 passed、编造测试统计数字、编造截图/日志链接或虚构 `traceId`。
- 严禁把未关闭的 P0/P1 缺陷藏起来写成“遗留优化项”以换取 `准出结论: 通过`。
- 严禁对 `TC`、`BUG` 调用 `review-pack` / `review-submit` / `approve`（引擎硬拒绝 exit 1）；也严禁手填 `TC`/`BUG` 的 `status: effective`。
- 严禁在 `review-submit` 之后、`approve` 之前修改目标 `TR` 的正文、`version`、`准出结论` 或 `review.mode`（都会改变内容哈希 `H`，导致 `approve` 报评审快照哈希不匹配）；也不得手改 `approval` 块、`review.report_sha256` 或 `.sdlc/approval-audit.jsonl`。
- 严禁在 BUG 关闭归因时编造 PR 链接、`gate_improvement_ref` 或把上游 `requirement` 阶段的漏项推给 `implementation`。

【交付格式】
1. 产物清单表：TR 路径/编号/`status`/`准出结论`/版本号、TC 文件路径与执行统计（总/通过/失败/阻塞/未执行，附统计核算式）、BUG 登记表新增/更新缺陷编号与严重级别分布、JUnit XML 真实路径与 `<testsuite>` 汇总属性值。
2. 门禁命令与退出码表（每条命令原文 + 实际退出码 + 关键输出摘录；如某条未达 0 写清原因与阻塞归属，不得写“应该能过”）。
3. 评审与签发状态：`review.mode`、`review.decision`、`review.report`（REVIEW 文件路径）、签发人（来自 owners.yaml 的真实白名单值）、生效后 `status` 与 `version`。
4. 发布准入提示：明确告知 R8 发布负责人与 R10 项目负责人——哪些特性当前已具备 `TRACE-TR-RELEASE-STATE` 要求的有效 TR（`TR.status=effective` 且 `准出结论` 为 `通过` 或带有效 `exception_ids` 的 `有条件通过`），哪些特性还不允许进入发布范围（供下游 `sdlc-to-release` 直接读取）。
````

---

#### 4.6.15 `sdlc-to-release`：迭代计划与发布计划

- **阶段 / 执行者 / 优先级 / 上游输入 / 下游交付物**：S7 发布管理 / R8 发布负责人（RELEASE）与 R10 项目负责人（ITER） / 第 1 顺位（整合已生效 TR 与发布范围） / 有效 `TR`、`TP`、任务包与 MR/分支/提交记录、ADR/TD 中发布与回滚约束、运维手册要求 / `ITER`（`iteration-plan-template.md`）与 `RELEASE`（`release-plan-template.md`），两者均走 16 类 `review-pack → review-submit → approve` 签发链生效；并在 `RELEASE` 生效后更新追溯矩阵「发布版本」列。
- **典型调用顺序**：
  ```bash
  node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-release
  node docs/00-governance/scripts/sdlc-gate.cjs pre-release --branch main --base origin/main
  # ITER 与 RELEASE 各自 review-pack / review-submit / approve（注意 ITER 编号含数字如 ITER-2026-01）
  node docs/00-governance/scripts/sdlc-gate.cjs trace --fail-on-warn
  ```

**最佳实践 Prompt（可直接复制给发布计划 Agent）**：

````text
【角色与技能】你是发布与迭代统筹专家（RELEASE 由 R8 发布负责人主笔，ITER 由 R10 项目负责人主笔），加载并严格使用技能 sdlc-to-release 编写迭代计划（ITER）与发布计划（RELEASE）。你不凭空编排未完成的范围，不写无法执行的回滚方案，所有发布准入结论以已生效 TR 与门禁引擎真实输出为准。

【背景与目标】
- 发布候选版本：v1.0.0（RELEASE 编号格式支持 `v1.0.0` 或 `ITER-...`，本发布为正式版本发布，使用 `v1.0.0`；所属迭代编号 `ITER-2026-01`）。
- 拟发布特性范围（示例，须以有效 TR 与矩阵主表核实后调整）：FEAT-AUTH-01（登录安全增强）、FEAT-AUTH-02（会话管理），归属模块 MOD-AUTH。
- 目标产物（均走 16 类独立评审签发链）：
  1. docs/project/2026-iter-01-iteration-plan.md（模板 iteration-plan-template.md，`ITER` 类型）
  2. docs/project/v1-0-0-release-plan.md（模板 release-plan-template.md，`RELEASE` 类型）

【输入与读取顺序】
1. 上下文装配：
   `node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-release --feature FEAT-AUTH-01`
2. 读取并交叉核验：
   - 已生效的 `PRD`、`MOD`、`FEAT`（确认本次发布覆盖哪些 FR/AC 与业务承诺，仅 `status: effective` 的需求可作为已承诺基线）；
   - 已生效的 `TD`（§12 发布方案、§9 对既有功能的影响、回滚/灰度约束）、`DB`（§8 变更与回滚：DDL 是否可逆、是否需要先加列后切流再清理双写/删列）、`API`（接口兼容性、废弃策略）；
   - 已生效的 `TR`（`status: effective` 且 `准出结论` 为 `通过` 或带有效 `exception_ids` 的 `有条件通过`；读 TR 的 `被测版本`、`准出结论`、遗留风险）；
   - `docs/operations/ops-runbook.md`（发布涉及的告警、值班与应急操作章节，如尚未生效需如实列为发布前待办）；
   - `docs/00-governance/traceability-matrix.md`（主表当前这些特性的 `状态`、`测试报告`、`发布版本` 现值）；
   - `docs/00-governance/exceptions.md`（核对 TR 或发布拟引用的 `EX-...` 例外编号真实有效、未过期、未撤销）。
   - 用只读 git 命令核实实际合并范围：`git log --oneline origin/main --grep="TASK-" -n 50` 与 `git diff --name-only origin/main...HEAD`（不凭记忆写 MR/提交号）。

【必做步骤】
1. 先做发布准入预检并留存证据（写入 RELEASE §7 发布前检查的真实证据列）：
   - 全量门禁 lint：`node docs/00-governance/scripts/sdlc-gate.cjs lint --fail-on-warn`
   - 追溯门禁：`node docs/00-governance/scripts/sdlc-gate.cjs trace --junit <本次发布真实JUnit XML路径或目录>`
   - CR 未结清检查（不带 `--task` 时查全仓所有未结清 CR；若只想确认与本次发布相关的 CR，分别对每个相关 TASK 跑 `--task`）：`node docs/00-governance/scripts/sdlc-gate.cjs exec cr`
     - 注意 `EXEC-CR-GATE` 未结清判定精确口径：`结论` 为 `待评审`/`处理中`/`已接受待迁移`，或 `结论` 为 `已完成` 但 `提出方确认` 不是 `已确认` 均算未结清（`已拒绝` 算已处置）；传 `--task` 时 CR 的 `目标文档` 编号与 TASK 编号、TASK 的 `所属特性/所属模块/所属总纲` 及 §2 表引用编号无交集则不计入该 TASK 范围（`目标文档` 必须含真实编号是 `LINT-FRONTMATTER-SCHEMA` 强制要求）。发现阻塞本次范围的未结清 CR 必须如实列入“发布阻塞项”并暂停建议签发，严禁隐瞒。
2. 编写 `ITER`（docs/project/2026-iter-01-iteration-plan.md）：
   - FM 精确原键（从模板原样保留）：`code: ITER-2026-01`、`迭代编号: ITER-2026-01`（两值一致）、`status: draft`、`version: v0.1`、`template_version: v2.0`、`author`、`title`（`codeUsesField: 迭代编号`，编码正则 `^(ITER-[A-Za-z0-9-]+|v\d+\.\d+(\.\d+)?)$`）；若 FM 或模板含 `负责人` 等模板原字段按模板填真实角色/姓名，不要删模板已有键。
   - 正文精确 8 个 H2（括号与文字严格与模板一致）：`1. 迭代目标`、`2. 范围与优先级`、`3. 工作量估算`、`4. 排期`、`5. 风险`、`6. 完成标准`、`7. 迭代收尾`、`变更记录`（无预置表锚点）。
   - 内容要求：范围表引用真实 `FEAT`/`MOD`/`TASK` 编号；工作量估算汇总引用各 `TD` §13 工作量估算的原始依据并给出汇总值（人日加总可复算）；`完成标准` 与 DoD/DoR 和 `RELEASE` 准出条件对齐；`7. 迭代收尾` 说明未完成任务顺延规则（不得以顺延为由把未测特性塞进发布范围）。
3. 编写 `RELEASE`（docs/project/v1-0-0-release-plan.md）：
   - FM 精确原键（照模板）：`code: v1.0.0`、`版本号: v1.0.0`（`code` 与 `版本号` 同值，`codeUsesField: 版本号`）、`status: draft`、`version: v0.1`（注意：**`version` 是文档自身的 SemVer 文档版本如 `v0.1`，与产品发布版本号 `v1.0.0` 是两回事，千万不要把 FM `version` 改成 `v1.0.0` 除非模板/变更记录同步，模板默认用 `v0.1` 最稳**）、`template_version: v2.0`、`author`、`title`、`发布负责人`（填真实负责人姓名或角色，勿填 `TO`/`R5` 这类代码式占位值——用具体真实姓名（如 `王芳`，须与 `owners.yaml` 登记的 `name` 一致），正文 `**负责人**`/摘要行标签若模板有也保持同步——引擎会根据模板 `statusLabel` 与 `codeLabel` 自动检查或同步摘要行，你只需保持 FM 改完后的粗体行一致，最稳办法是保留模板正文顶部粗体行原格式只改冒号后的值，或直接让 `review-submit`/`migrate` 自动同步）。
   - 正文精确 11 个 H2：`1. 发布范围`、`2. 发布顺序`、`3. 灰度与特性开关`、`4. 配置变更`、`5. 数据库变更执行`、`6. 回滚方案`、`7. 发布前检查`、`8. 执行记录`、`9. 发布后观察`、`10. 复盘`、`变更记录`。
   - §1 发布范围表锚点 `<!-- table:release-scope -->` 不得删改，表头精确 4 列：`特性 | 模块 | 测试报告 | 任务包`。示例行：`FEAT-AUTH-01 | MOD-AUTH | TR-AUTH-v1.0.0 | TASK-AUTH-02-01`（`特性` 单元格写精确 FEAT 编号，引擎 `TRACE-TR-RELEASE-STATE` 会展开区间并对照每个 FEAT 必须落在某个 `effective` 的 `RELEASE` 的这张表「特性」列内！所以**每个本次上线的 FEAT 都必须在 `release-scope` 表有对应行**；`模块`、`测试报告`、`任务包` 列填真实存在的编号且相互匹配）。
   - §2–§10 实操性要求（杜绝空话套话）：
     - `2. 发布顺序`：写清服务/模块间的部署先后拓扑（如配置中心开关先就绪 → 数据库向后兼容 DDL → 后端兼容版本服务 → 前端静态资源 → 开关灰度开启），每步给出预计耗时、执行人与验证命令/健康检查 URL；
     - `3. 灰度与特性开关`：开关名称、默认值（关闭）、灰度比例阶梯（如内部账号 → 5% → 25% → 100%）、每档观察时长、放量与回退的量化阈值（如 5xx 错误率 > 0.5%、核心接口 P99 > 800ms 持续 5 分钟即回退）；
     - `4. 配置变更`：逐条列出新增/修改的配置键名、所属环境（dev/staging/prod）、值来源（密钥引用占位名而非明文密钥）、生效方式（热加载还是重启）；
     - `5. 数据库变更执行`：与 `DB` 文档 `db-tables`/`db-indexes` 及 Flyway/Liquibase 迁移脚本版本号严格对应，说明大表 DDL 锁表风险评估（如 `pt-online-schema-change` / `gh-ost` 或低峰执行窗口）、执行前备份确认、**不可逆变更单列说明**（不可逆就不允许承诺“一键回滚 SQL”）；
     - `6. 回滚方案`：区分应用回滚（回退镜像 tag/上个 release commit，含具体 tag 命名）、配置/开关回退（关闭特性开关秒级止损）、数据库回滚（仅在向后兼容可逆时给具体回滚 SQL 或 Flyway undo 步骤；若数据已产生新业务写入不可直接回滚，写明“前向修复”预案）。每步指定执行角色与预计 RTO；
     - `7. 发布前检查`：逐项列出已执行的门禁命令、实际退出码、TR 编号与生效状态、有效例外编号（无则填无，不要伪造 `EX-`）、备份确认人；
     - `8. 执行记录`、`9. 发布后观察`、`10. 复盘`：这些是**发布执行当时/之后**填写的记录区，计划评审阶段如实标注「待发布执行时填写」或保留模板空表骨架（**不要预填虚假的执行完成时间或已复盘结论！**注意 `LINT` 对 `RELEASE` 正文是否有“全表空占位”的特定要求——若 `lint --fail-on-warn` 报某节占位提示，按提示填“计划步骤与验收标准”或计划观察指标而非虚构实际结果，并在备注注明实际执行记录于上线时补录）。
4. 自检、Critic 评审与签发（`ITER` 与 `RELEASE` 都支持且必须走 `approve`；`--signer` 从 `.sdlc/owners.yaml` 的 `owners` 白名单取真实值）：
   - `node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/project/ --fail-on-warn`
   - `node docs/00-governance/scripts/sdlc-gate.cjs review-pack --file docs/project/2026-iter-01-iteration-plan.md --mode independent --reviewer <独立评审模型标识>`
   - `node docs/00-governance/scripts/sdlc-gate.cjs review-pack --file docs/project/v1-0-0-release-plan.md --mode independent --reviewer <独立评审模型标识>`
   - 将评审包交给隔离 Critic（评审 Rubric 提示：核对发布范围里的每个 FEAT 是否都有已生效且准出结论通过的 TR、DB 回滚是否与不可逆事实相符、回滚阈值是否可量化）；
   - `node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <ITER或RELEASE路径> --report <Critic JSON> --reviewer <合法Critic标识>` （确认返回 `review.decision` 为 `通过` 或 `有条件通过`）
   - `node docs/00-governance/scripts/sdlc-gate.cjs approve --file docs/project/2026-iter-01-iteration-plan.md --signer <owners.yaml白名单真实值> --date <YYYY-MM-DD>`
   - `node docs/00-governance/scripts/sdlc-gate.cjs approve --file docs/project/v1-0-0-release-plan.md --signer <owners.yaml白名单真实值> --date <YYYY-MM-DD>`
   - 注意：`approve` step2 会对全仓做 overlay 模拟 `lint` 预检（要求全仓 `exitCode===0`），如果仓内其它未修复的 `lint` error（例如未结清 CR 或非本次范围内的模板占位）存在，`approve` 会被拦下——先排查并真实修复（或找对应负责人处理），严禁用 `--skip-kit-lock` 等参数试图绕过（`--skip-kit-lock` 只跳 kit 版本锁，**不跳 lint 与评审门禁**）。
5. 签发后同步追溯矩阵（移交接力给治理，或由你按授权更新矩阵 living 文件）：
   - `RELEASE` 已 `status: effective` 后，在 `docs/00-governance/traceability-matrix.md` 主表把对应特性行的「发布版本」更新为 `v1.0.0`（前提：该行 `测试报告` 已填生效 TR、`TR.status=effective` 且准出通过，且「状态」与「测试报告」满足 `TRACE-TR-RELEASE-STATE`：若实际业务尚未发布上线到生产，「状态」列保持 `已验收` 而非虚填 `已上线`——因为矩阵规则里「已上线」或填了发布版本号都要求存在 `effective` 的 `RELEASE` 且 `release-scope` 包含该特性，这两点现在已满足，但若把状态填成 `已上线` 请确认业务确实已上线发布）。
   - 更新矩阵 §4 事件与改进项追溯（如有事件）与「变更记录」表，随后运行：
     `node docs/00-governance/scripts/sdlc-gate.cjs trace --fail-on-warn`
     （验证 `TRACE-ORPHAN-MATRIX` 与 `TRACE-TR-RELEASE-STATE` 均通过；若其它非本阶段项如矩阵 17 项结论仍有问题如实列出）。

【禁止事项】
- 严禁把 `TR.status` 非 `effective` 或 `准出结论` 非通过/有效有条件通过的 FEAT 放进 `release-scope` 正式上线范围（门禁 `TRACE-TR-RELEASE-STATE` 会拦截矩阵对应行，Critic 也会判 `fail`）。
- 严禁把 `RELEASE` 的 `version` 与 `code`/`版本号` 混为一谈：`version` 是 FM 文档版本键（初始草稿填 `v0.1`，`review-submit` 默认冻结为送审版本 `v1.0`；因 `RELEASE` `requiresEffectiveVersion=true`，`approve` step6 强制要求签发时文档 `version` 为 `v1.0` 及以上 SemVer），而 `code`/`版本号` 是产品发布版本，必须匹配 `codePatternKey: ITER` 正则 `^(ITER-[A-Za-z0-9-]+|v\d+\.\d+(\.\d+)?)$`（所以写 `v1.0.0` 或 `ITER-2026-01`，不要写 `V1.0` 大写 V、`release-1.0` 或把文档版本误填成非法格式）。
- 严禁承诺无法兑现的“秒级无损回滚”当数据库存在不可逆删列/破坏性数据迁移时；严禁编造备份编号、演练记录或未发生的执行时间。
- 严禁在 `review-submit` 后修改文档再 `approve`；严禁使用代码式 `--signer`（`TO`、`R5`、`PM` 等命中 `^(TO|R\d{1,2}|[A-Z]{1,5})$` 的标识都会被签发器拒绝）。

【交付格式】
1. 产物清单：ITER 与 RELEASE 的文件路径、编号（`ITER-...` 与 `v1.0.0`）、FM `version`、签发后 `status`、`review.report` 路径与签发人。
2. 准入证据表：本次发布范围每个 FEAT 对应的 `MOD`、`TR`（及 TR `status` 和 `准出结论`）、`TASK`、CR 检查结果、例外编号（若有）及例外有效期核对结果。
3. 关键发布控制参数表：灰度阶梯与每档放行阈值、回滚触发条件、预计 RTO、不可逆变更与备份/前向修复预案摘要。
4. 门禁与追溯核验记录：实际运行的命令、退出码、剩余非本阶段待办或阻塞项（若有阻塞，明确写“暂不具备发布条件”而非掩饰）。
````

---

#### 4.6.16 `sdlc-to-operations`：运维手册、故障复盘与安全事件复盘

- **阶段 / 执行者 / 优先级 / 上游输入 / 下游交付物**：S7 上线后运营与应急闭环（以及贯穿全程的稳定性治理） / R9 运维与安全 / 第 2 顺位 / 已发布 `RELEASE` 与线上拓扑/监控/告警平台、故障/安全事件原始时间线与工单记录 / `RUNBOOK`（固定唯一文件 `docs/operations/ops-runbook.md`，走签发链）、`INCIDENT`（`incident-review-template.md`）、`SECURITY`（`security-incident-template.md`），三者均走 16 类 `review-pack → review-submit → approve` 签发链。
- **典型调用顺序**：
  ```bash
  node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-operations
  # 三份模板分别对应 RUNBOOK（固定编码 RUNBOOK-OPS）/ INCIDENT（INC-YYYYMMDD-NN）/ SECURITY（SEC-YYYYMMDD-NN）
  node docs/00-governance/scripts/sdlc-gate.cjs review-pack --file docs/operations/20261224-inc-01.md --mode independent --reviewer <独立评审模型标识>
  node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file docs/operations/20261224-inc-01.md --report <Critic JSON> --reviewer <合法标识>
  node docs/00-governance/scripts/sdlc-gate.cjs approve --file docs/operations/20261224-inc-01.md --signer <owners.yaml白名单真实姓名> --date 2026-12-24
  ```

**最佳实践 Prompt（可直接复制给运维复盘 Agent）**：

````text
【角色与技能】你是运维与稳定性治理负责人（执行角色 R9 运维与安全），加载并严格使用技能 sdlc-to-operations 编写或修订运维手册（RUNBOOK）和/或故障复盘报告（INCIDENT）和/或安全事件报告（SECURITY）。所有时间线、影响面与改进项必须有原始监控/告警/工单/日志证据支撑，严禁美化事故根因或编造改进项闭环。

【背景与目标】
请根据我提供的实际任务类型执行对应子项（三份文档相互独立，各自遵循各自契约，未要求的类型不要顺手新建）：
- 子任务 A：新建或更新全项目唯一运维手册 `docs/operations/ops-runbook.md`（`RUNBOOK` 类型，模板 ops-runbook-template.md；**固定编码 `RUNBOOK-OPS`** 由引擎 `fixedCode` 自动赋予，全项目只此一份持续演进）。
- 子任务 B：编写故障复盘报告 `docs/operations/20261224-inc-01.md`（`INCIDENT` 类型，模板 incident-review-template.md；故障编号 `INC-20261224-01`，正则 `^INC-\d{8}-\d{2}$`，对应文件名建议 `20261224-inc-01.md`）。
- 子任务 C：编写安全事件报告 `docs/operations/20261224-sec-01.md`（`SECURITY` 类型，模板 security-incident-template.md；安全事件编号 `SEC-20261224-01`，正则 `^SEC-\d{8}-\d{2}$`）。
以上三类**均属于 `requiresApprovalSignature: true` 的 16 类**，走 `review-pack → review-submit → approve` 生效链（与 TC/BUG/CR/DELIVERY 不同，不要混淆）。

【输入与读取顺序】
1. 上下文装配：
   `node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-operations`
2. 读取与核验：
   - `docs/00-governance/ssot-rules.md`、`docs/standards/operations-observability-standard.md`（可观测性与运维规范）、`docs/standards/release-management-standard.md`（发布与回滚规范）与 `docs/standards/secure-development-standard.md`（安全开发规范）、`docs/00-governance/exceptions.md`；
   - 相关 `TD`（部署拓扑、限界上下文、接口与依赖）、`API`（超时/重试/熔断约定）、`DB`（容量/备份/归档策略）、`RELEASE`（已生效的灰度/回滚方案、配置变更）与 `TR`；
   - 原始证据（由用户提供或你只读检索）：监控大盘/告警触发记录（Prometheus/Alertmanager/Grafana 链接或告警 ID）、错误日志与 `traceId` 样本、CMDB/工单系统工单号、部署与回滚的 CI/CD 执行记录、安全扫描报告或 WAF/IDS 告警事件号、IM 应急群关键决策时间点记录。**严禁编造任何链接或工单号；没有证据的时间点标“待核实”并写明需谁补证（开放问题表中登记），绝不瞎编精确到分钟的时间线。**

【必做步骤】
1. 按所负责的子任务严格对齐模板契约：
   - **子任务 A：RUNBOOK（`docs/operations/ops-runbook.md`）**
     - FM 精确原键（照模板）：`status: draft`、`version: v0.1`、`template_version: v2.0`、`author`、`title`、`运维人员`（**不要加 `code` 键**！`noCode: true` 且引擎 `fixedCode` 会自动把 `d.code` 设为 `RUNBOOK-OPS`；也不要加 `version` 以外的重复版本键）。必填字段：模板要求的 `运维人员`（填真实值班负责人/角色组名，非 `TO` 占位）。
     - 正文精确 8 个 H2：`1. 系统概览`、`2. 环境`、`3. 值班安排`、`4. 常用操作`、`5. 告警处置`、`6. 故障处理流程`、`7. 外部依赖与联系人`、`变更记录`（无预置表锚点，保留模板表头）。
     - 内容落地标准：
       - `1. 系统概览`：列出核心服务清单、部署环境入口、健康检查探针路径（如 `/actuator/health/readiness`）与上下游依赖（对齐 `TD`/`API` 的 IF/API 编号）；
       - `2. 环境`：dev/staging/prod 集群、命名空间、配置中心 namespace、数据库/缓存/消息队列实例标识（只写资源标识与 secret 引用名，**严禁写明文密码、AccessKey 或 Token**）；
       - `4. 常用操作` 与 `5. 告警处置`：每条操作写成可直接照做的 SOP（前置条件 → 具体命令/平台路径 → 预期正常输出 → 失败时止损动作），告警表列出告警名、触发阈值（如 P99 延迟 > 1s 持续 3m）、严重级别、首查 3 步、止血手段（限流/降级/开关回退）、关联 `INC` 或复盘文档位置；
       - `6. 故障处理流程`：分级响应（P0/P1/P2 响应与升级时限，如 P0 5 分钟响应、15 分钟未恢复升级值班经理）、回滚决策树（对应 `RELEASE` 的回滚方案）、业务通报模板。
   - **子任务 B：INCIDENT（`docs/operations/20261224-inc-01.md`）**
     - FM 精确原键（照模板）：`code: INC-20261224-01` 与 `故障编号: INC-20261224-01`（`codeUsesField: 故障编号`，模板同时有 `code` 和 `故障编号` 两个键，**保持两值完全相同**；若增删 FM 字段，只改值不删模板原键）、`status: draft`、`version: v0.1`、`template_version: v2.0`、`author`、`title`、`复盘负责人`（必填，填真实姓名，严禁 `TO`）。
     - 正文精确 7 个 H2：`1. 影响`、`2. 时间线`、`3. 根因`、`4. 处置过程`、`5. 改进项`、`6. 需沉淀的知识`、`变更记录`（无表锚点）。
     - 内容落地标准：
       - `1. 影响`：起止时间（精确到分钟，注明时区如 UTC+8）、受影响服务/接口（引用真实 `API`/`TD` 编号或具体路径）、受影响租户/用户数估算及估算口径（如“按网关 5xx 请求去重 userId 估算，约 X 人”）、业务资损/超卖/重复扣款影响（涉及金额按分与元写清）；
       - `2. 时间线`：用 `| 时间 | 事件 | 来源证据 | 操作人/角色 |` 四列表按时间正序记录（故障发生 → 监控首次告警 → 值班接单 → 定位假设 → 止血动作 → 恢复验证 → 关闭事件），每行「来源证据」填真实告警 ID、CI 部署记录号或工单号；
       - `3. 根因`：区分**直接技术根因**、**流程/机制根因（为什么测试/门禁/评审没拦住）**、**触发条件**三层（用 5 Whys 或因果链展开，禁止只写“某同事操作失误”这种甩锅结论；若根因属需求/设计/契约/任务包阶段逃逸，明确标出对应上游文档编号 `PRD/MOD/FEAT/TD/API/DB/TASK` 以便回流缺陷逃逸归因）；
       - `4. 处置过程`：如实记录尝试过的无效操作与有效止血动作（便于以后避免重复踩坑）；
       - `5. 改进项`：表格建议含 `改进项编号/标题 | 类型（代码/门禁规则/测试用例/监控告警/流程） | 负责人（真实角色+姓名） | 截止日期（YYYY-MM-DD） | 验收标准 | 跟踪载体（任务包TASK编号或Issue/CR编号） | 状态`——每条改进项必须有**可机器/客观验收的完成判据**（例如“为 XX 场景新增集成测试用例 `全限定类名#方法名` 并接入 CI”或“新增门禁规则 `RULE-XXX` 及变异用例”，严禁只写“加强重视”“提高意识”）。若改进项涉及回流门禁规则，把改进项 ID/PR 同步关联到相关 `BUG` 的 `gate_improvement_ref`（交接给 `sdlc-test-execution` / `sdlc-governance` 在对应 MR 中落实）；
       - `6. 需沉淀的知识`：哪些经验应写回 RUNBOOK、TD 或规则卡片（给出具体目标文档与章节位置），是否产生跨团队知识库条目。
   - **子任务 C：SECURITY（`docs/operations/20261224-sec-01.md`）**
     - FM 精确原键（照模板）：`code: SEC-20261224-01` 与 `事件编号: SEC-20261224-01`（两值完全一致，`codeUsesField: 事件编号`）、`status: draft`、`version: v0.1`、`template_version: v2.0`、`author`、`title`、`安全负责人`（必填，真实姓名，严禁 `TO`）。
     - 正文精确 7 个 H2：`1. 事件概述`、`2. 时间线`、`3. 根因与影响范围`、`4. 处置`、`5. 改进项`、`6. 合规记录`、`变更记录`（无表锚点）。
     - 内容落地标准：
       - `1. 事件概述` 与 `3. 根因与影响范围`：事件类型（越权/注入/敏感数据泄露/密钥泄露/依赖漏洞利用/DDoS 等）、攻击向量（如特定接口路径与参数模式）、CVSS 或内部风险定级及定级理由、受影响数据字段范围（脱敏统计，**报告正文里绝对不要粘贴真实用户的完整身份证、手机号、密码哈希或泄露的密钥明文**！密钥/Token 一律写 `已吊销并轮换（Key ID 尾号 ****XXXX）`）、受影响版本区间；
       - `4. 处置`：紧急隔离/封禁/密钥轮换/补丁上线/权限收敛的已完成动作与时间、IOC（指标）排查结论（确认是否还有其他入口利用）；
       - `5. 改进项`：安全编码规范修订点、WAF/网关规则、SAST/DAST/SCA 门禁规则补强、密钥托管改造等，每条带负责人、截止日期、可验证判据与跟踪编号；
       - `6. 合规记录`：对照等级保护（三级等保）/数据安全法/个保法或行业牌照合规要求，说明是否需要监管/客户通报、通报时限（如法规要求的时限窗口）、内部审计归档位置（只写客观合规条款适用性结论与证据索引；若适用性需法务/安全合规官确认，在「开放问题」或待确认表中如实列出待确认人——注意本模板 H2 固定 7 个不含「开放问题」H2，所以**不要私自新增第 8 个 H2**，把待确认事项写进 `6. 合规记录` 表格的「待确认事项/责任人/期限」行中，避免 H2 结构校验报错）。
2. 通用细节硬约束（三类通用）：
   - 文件命名严格匹配模板正则：RUNBOOK 固定 `ops-runbook.md`；INCIDENT 满足契约 `filePattern`（如 `20261224-inc-01.md` 匹配 `^[a-z0-9-]*inc-[a-z0-9-]+\.md$`；SECURITY 的 `20261224-sec-01.md` 匹配 `^[a-z0-9-]*sec-[a-z0-9-]+\.md$`）——**执行前先核对** `node docs/00-governance/scripts/sdlc-gate.cjs lint --path <文件>` 报不报 `LINT-ID-CONSISTENCY`（引擎 `filePattern` 以 `contracts/docs/types.json` 为准，若文件名后缀段不匹配立刻重命名对齐）；
   - 文档顶部粗体摘要行与 FM 同步（如 `**状态**：草稿`、`**版本**：v0.1`、`**故障编号**：INC-...` / `**事件编号**：...`——改 FM 值时同步改顶部粗体行，或直接交 `review-submit` 自动同步，`review-submit` 会用规范化输出重写目标 frontmatter 与对应摘要行）；
   - 所有引用的 `RELEASE`/`TD`/`API`/`TASK`/`BUG` 编号必须在库中真实存在（`TRACE-GRAPH-FIELDS-ONLY` 会查散文内联编号；草稿阶段不存在的编号先报 warning，`--fail-on-warn` 下也会拦截，所以不写任何幽灵编号）；
   - `变更记录` 表：保持与模板列数一致（通常 `版本 | 日期 | 修改人 | 变更说明 | 批准人`），末行版本号填当前文档 `version`（如 `v0.1`——`review-submit` 默认把签发版本冻结为 `v1.0` 时会自动更新 `version` 与变更记录末行，并追加一行新版本变更记录，所以起草时末行写 `v0.1` 即可，评审提交后不要再手改版本行）。
3. 自检、Critic 评审与签发（三份各自独立跑）：
   - `node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/operations/ --fail-on-warn`
   - `node docs/00-governance/scripts/sdlc-gate.cjs review-pack --file <目标文档路径> --mode independent --reviewer <独立评审模型标识>`
     （把生成的 `.sdlc/review-packs/<safeCode>-...md` 交给独立 Critic 上下文评审；Critic 会按 6 个通用语义 Rubric 与领域约束检查：时间线自洽、根因有证据、改进项可验收非套话、合规记录诚实、无密钥泄露、与上游 `TD`/`RELEASE` 不矛盾）
   - `node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <目标文档路径> --report <Critic JSON> --reviewer <合法Critic模型标识>`
   - `node docs/00-governance/scripts/sdlc-gate.cjs approve --file <目标文档路径> --signer <owners.yaml owners 白名单真实姓名> --date <YYYY-MM-DD>`
   - 若复盘改进项或 RUNBOOK 更新需要登记到追溯矩阵 §4「事件与改进项追溯」表（表头 `事件编号 | 类型 | 关联发布版本 / 发布计划 | 涉及特性 | 涉及任务包 | 改进项 | 落地文档 / 任务包 | 状态 | 备注`）：在文档 `effective` 后把真实 `INC`/`SEC` 编号、关联发布版本、落地任务包（尚未创建任务包时先填跟踪 Issue/CR 编号并在备注说明，或待任务包立项后补登）如实登记到矩阵 living 文件并更新变更记录，随后运行：
     `node docs/00-governance/scripts/sdlc-gate.cjs trace --fail-on-warn`
     与全量 lint 确认治理闭环。

【禁止事项】
- 严禁给 RUNBOOK 手加 `code` 字段（引擎固定 `RUNBOOK-OPS`），严禁给 INCIDENT/SECURITY 的 `code` 与 `故障编号`/`事件编号` 填不一致的值。
- 严禁给 INCIDENT 或 SECURITY 私自添加「开放问题」H2（严格保持模板给定的 7 个 H2 标题，开放待确认项放进对应章节表格里）。
- 严禁在复盘/安全文档中泄露未脱敏的敏感个人信息、明文密码、私钥或有效 Token。
- 严禁把改进项写成“加强管理、提高意识、后续注意”等无法验收的空话，或填写一个库中根本不存在的 `TASK-`/`PR-` 编号假装已立项；改进项确实未立项时，「跟踪载体」如实填 `待立项（责任人：XXX，计划立项日期：YYYY-MM-DD）`（占位检查若对该列敏感，先跑 lint 验证实际报错再按提示修正）。
- 严禁对三类运维文档使用 `self-review` 模式蒙混过关——`approve` 对 `requiresApprovalSignature: true` 强制要求 `review.mode === 'independent'`；也严禁让 Critic 模型标识与作者本人相同或填 `TO`/`R8` 代码式标识。
- 严禁在 `review-submit` 后、`approve` 前修改任何计入哈希的内容；严禁手改 `approval` 块或 `.sdlc/` 下的报告与审计日志。

【交付格式】
1. 按本次完成的子任务分别汇报产物：文件路径、文档类型、`code`（RUNBOOK 报引擎自动编码 `RUNBOOK-OPS`）、`故障编号`/`事件编号`（如适用）、`status`、`version`、FM 负责人字段值。
2. 评审签发链记录：`review-pack` 产物路径、`review-submit` 返回的 `review.decision` 与 REVIEW 报告路径、`approve` 退出码与签发人（`.sdlc/owners.yaml` 白名单真实值）。
3. 门禁与追溯记录：`lint --fail-on-warn`、更新矩阵后的 `trace` 各命令真实退出码与输出摘要。
4. 后续待办清单：每条改进项的负责人、截止日期、验收判据、计划创建的跟踪任务包/CR 编号（明确区分“本次已闭环”与“改进项已立项跟踪中”，绝不把文档复盘完成等同于所有改进项已修复上线）。
````

---

### 4.7 最容易踩坑的 12 条硬规则速查（来自源码实测）

1. **17 个子命令，没有 `gate` 子命令**：`sdlc-gate.cjs` 后直接跟 `lint`/`trace`/`review-submit` 等，写成 `node sdlc-gate.cjs gate check ...` 会报 `未知子命令` 并 exit 2。
2. **参数白名单极严**：未在白名单内的参数（含拼错的 `--project`、`--outdir` 等）会触发 `GATE-ARGS-UNKNOWN` 并 **exit 2**（不执行任何操作）。布尔旗标直接写 `--json` / `--fail-on-warn`（源码 `cli.ts` 也兼容 `--json=true` / `--json=false` / `--json=0`；**不要写成空格分隔的 `--json false`**——布尔旗标不消费下一个 token，`false` 会被当成位置参数）。
3. **`context build --skill` 必须显式传 16 个正式技能全名之一**：缺 `--skill`、未知技能名、或显式传入不存在的 `--feature`/`--task` 一律 **fail-closed exit 2**（不再有默认 `sdlc-coding` 回退）；旧名 `grilling`/`test-driven-development` 仍由 `LEGACY_SKILL_ALIASES` 归一化兼容，但新脚本与文档统一写 `sdlc-` 前缀名。
4. **`--feature` 传 FEAT 编号（如 `FEAT-AUTH-01`），不要传 FR 三段编号**：`--feature FEAT-AUTH-01-01` 匹配不到特性卡。
5. **16 类走 `approve`，5 类硬拒绝**：`CR`、`DELIVERY`、`TC`、`BUG`、`REVIEW` 调 `review-pack`/`review-submit`/`approve` 会立即 exit 1 且零写盘。`TC`/`BUG` 保持 `status: draft`（它们 FM 里有 `version`），`DELIVERY`/`RUNBOOK` 没有 `code` FM 键（`RUNBOOK` 自动 `code=RUNBOOK-OPS`），`CR` 没有 `status`/`version`（状态在 `结论` 和 `提出方确认`）。
6. **`TASK` 的 `version` 特殊**：模板 FM 没有 `version` 键（`versionLabel: null`），`approve` 内部已做 `target.version || target.frontmatter?.version` 回退，可直接对 `TASK` 跑 `approve`（冻结签发版本默认 `v1.0` 写入版本与变更记录）；不要因 TASK 缺 `version` 误判它不能签发。
7. **评审返回码陷阱**：`review-submit` 只要“提交受理”成功就返回 **exit 0**——即使 Critic 裁决是 **`不通过`**（此时写 REVIEW 报告与目标 `review.decision: 不通过`，目标保持 `in_review`）。判断是否可 `approve` 要看返回 JSON 的 `review.decision`（或读目标 FM `review.decision`），不能只看 exit 0。
8. **`approve` 前零修改原则**：`H` 对 `version`、`review.mode`、正文（除状态/评审粗体行）和大部分 FM 敏感（只排除 `status`、`approval`、`upstream` 和 `review.decision/report/report_sha256`）。`review-submit` 后改 `version`、改正文、改 `准出结论`、改 `review.mode` 都会使 `H` 与评审报告哈希不一致，`approve` 必拒。所以**最终业务结论（如 `准出结论`）要在送审前就填准**。
9. **`--signer` 和 `--reviewer` 严禁代码式短标识或占位文本**：`TO`（永远禁）以及匹配 `^(TO|R\d{1,2}|[A-Z]{1,5})$` 的字符串（如 `R3`、`PM`、`GPT`）都会被拒；`review-pack` 的 `--reviewer` **必填**（缺失/空白/占位词如 `TBD`、`待定` 直接 exit 2），`--mode` 只接受 `independent|self-review`（其它值 exit 2）；`review-submit` 的 `--reviewer`（或 Critic JSON `reviewer_agent_model`）为空/占位词也会被拒。`review-pack`/`review-submit` 的目标文档与报告必须位于仓库内；`.md` 评审包默认保留“Agent 参与/逐章自检结果/自检结果/完成门禁核对/检查证据”等证据标题，不再把它们误当自辩内容剥离。`--signer` 用 `.sdlc/owners.yaml` 白名单里的真实姓名；`independent` 模式下 reviewer 还不能与作者本人标识相同。
10. **P1 `fail` 豁免用 item 级 `exception_id`（单数），纯 P2 的“有条件通过”有签发边界**：Critic JSON 的 item 里写 `"exception_id": "EX-2026-001"`（Schema 强制匹配 `^EX-\d{4}-\d{3}$`，不是 `exception_ids`），且该 `EX-` 在 `docs/00-governance/exceptions.md` 有效（未失效/未过期/批准人合规）。`P0 fail` 或任何 `unknown` **绝不可豁免**，直接 `不通过`；未豁免的 `P1 fail` 也是 `不通过`。另注意下游边界：`computeVerdictFromItems` 会把仅含 P2 `fail` 的结果判为 `有条件通过`（P2 不收集 `exception_id`），`review-submit` 可受理（目标仍为 `in_review`），但随后 `approve` 在内存置 `status: effective` 并跑 step2 全仓 `lint` 预检时会触发 `LINT-APPROVAL-STATE`——“有条件通过”要求 FM `exception_ids` 非空且全部有效（由 `approve` 从 REVIEW 豁免项汇总，纯 P2 汇总为空数组）→ 拒绝签发。**因此正式送审前务必把 fail 项清零拿「通过」，或至少有真实有效的 P1 豁免项，不要押注纯 P2 有条件通过。**
11. **改已生效上游的正路是退回 `in_review` 重签，不是直接改**：直接改 `status: effective` 的已生效文档正文/`version` 会触发 `GATE-EFFECTIVE-TAMPERED` / `GATE-INVALID-APPROVAL`（`lint` error）。正确路径：先把上游 `status` 改为 `in_review` → 修改正文/递增版本与变更记录 → 重新 `review-pack → review-submit → approve` 恢复 `effective`。期间它的 `effective` 下游会因上游哈希变化触发 `UPSTREAM-STALE`，需要用新上游内容重新走评审签发刷新下游（`approve` 前会全仓模拟 `lint` 预检，确保仓内无其它未修复 lint error）。
12. **跨阶段 `trace` / 矩阵的三个高频卡点**：
    - 新加 FEAT 却没在矩阵主表「特性」列登记 → `TRACE-ORPHAN-MATRIX`“孤立特性”；
    - 矩阵 §2 的 17 项检查表 `结论` 还是模板默认「待填」或改了「检查项」原文 → `TRACE-COVERAGE-ALL-ITEMS`；
    - `TC` 表「自动化测试标识」空/`—`、人工用例填 `人工` 但结果不是 `通过`、或自动化标识与 JUnit `<testcase>` 名称（`classname#methodName` 等候选）对不上 → `TRACE-COVERAGE-JUNIT`。分阶段推进时用 `lint --path` 守本阶段质量底线，到 S6/S7 时用 `trace --junit` 做全链路闭环，不跨阶段造假消错。

> **2.0 收口补充（易误判行为）**：`lint --rules/--exclude-rules` 过滤不掉强制规则（`GATE-ENV-NO-DOCS`/`GATE-ENV-UNRECOGNIZED`/`INSTALL-VERSION-LOCK`），未知 rule_id/exec 子动作 exit 2；`docpack` 过滤参数持久化到 TASK `slice_filter`，`verify` 必须与 CLI 一致，`--clear-filter` 清除；`sync-standards` 输出区分 `created/updated/unchanged/obsolete` 且只写变更文件；纯代码/配置 MR 的 `check-diff` 返回 exit 0 与 `skippedReason="no-governed-markdown-changes"`；`metrics` 只读不建 `.sdlc`。

---

## 5. kit 文件分类与升级保护策略

`install-kit` 按 `sdlc-install/assets/kit-policy.json` 对文件分四类处理，清单记录在项目 `docs/00-governance/kit-manifest.json`：

| 类别 | 范围 | 升级行为 |
|---|---|---|
| `replace`（受管替换） | `docs/00-governance/templates/`、`docs/00-governance/scripts/`、`docs/standards/` | `upgrade` 时受管文件被替换（替换前自动备份到 `<项目根>/.sdlc-backup/`）；`init` 时同名不同内容须显式加 `-BackupConflicts` 才备份后替换；官方废弃的旧 kit 文件未改动的移入备份 `obsolete/`，本地改过的保留并提示 |
| `managed`（托管块合并） | `AGENTS.md`（`managedBlockFiles`） | 只替换 `SDLC-KIT:MANAGED` 托管块，完整保留 `PROJECT:CUSTOM` 块及托管块之外的用户自定义内容 |
| `living`（活文档） | `docs/00-governance/traceability-matrix.md`、`design-decisions.md`、`error-codes.yaml`（`livingFiles`） | **永不覆盖**，保留项目自己的追溯、决策与错误码数据；迁移器只做契约所需的确定性结构兼容处理 |
| `seed`（种子文件） | 其余 kit 自带文件（如 kit `README.md`、`docs/README.md`、`ssot-rules.md`、`ownership-matrix.md` 等） | 本地未改动且官方有更新才更新；**本地改过的不覆盖**，保留并列冲突待人工处理 |

版本锁规则：技能包 `manifest.yaml`（`version`、`kitVersion`）、`kit-policy.json`、`contracts/meta.json`、`tools/gate/package.json` 保持一致；`approve` 与 `lint`（默认）会校验项目 `kit-manifest.json` 与门禁引擎版本一致，不一致报 `INSTALL-VERSION-LOCK`（退出码 `2`）。

---

## 6. 从 1.x 升级到 2.0.0（及日常升级）

1.x → 2.0.0 属于**主版本与模板契约破坏性升级**（模板 `templateVersion` 变为 `v2.0`，门禁改为自包含 Node bundle，签发引入独立评审与哈希绑定）。请按下面顺序执行，不要跳步：

### 步骤 1：升级技能包本体

```powershell
pwsh -NoProfile -File <本仓库路径>/install.ps1 -Target <你的Agent技能目录> -Force
pwsh -NoProfile -File <本仓库路径>/install.ps1 -Target <你的Agent技能目录> -Check
```

`-Force` 会自动备份旧技能目录到 `<Target>/.sdlc-backup/`。完成后 `-Check` 必须退出 `0`。

### 步骤 2：升级项目 kit（先预检、确认零写盘，再执行迁移）

```powershell
$installer = "<技能目录>/sdlc-install/scripts/install-kit.ps1"
$proj = "<你的项目根目录>"

# A. 破坏性升级预检：不加 -ApplyMigration → 预期 exit 3，不修改项目任何文件
pwsh -NoProfile -File $installer -Action upgrade -ProjectRoot $proj
# 记录退出码，预期为 3（预检报告列出需要迁移的原因）

# B. 确认已提交/备份项目代码后，执行正式升级与自动迁移
pwsh -NoProfile -File $installer -Action upgrade -ProjectRoot $proj -ApplyMigration -Json
```

`-ApplyMigration` 做了什么：

1. 备份将被替换的文件到 `<项目根>/.sdlc-backup/`；
2. 替换 `replace` 类模板/脚本（含自包含 `sdlc-gate.cjs` 与 `sdlc-context.cjs`）/规范；
3. 合并 `AGENTS.md` 托管块（保留 `PROJECT:CUSTOM`）；
4. 执行 `migrate --write` 迁移项目文档元数据/结构；
5. 运行 `lint`（忽略 `GATE-ENV-NO-DOCS`）并汇总结果。

`install-kit` 退出码含义：

| 退出码 | 含义与应对 |
|---:|---|
| `0` | 操作成功且检查通过（无未解决 error） |
| `1` | `check` 发现版本、`replace` 文件或托管块漂移 |
| `2` | 环境错误/未初始化/`init` 同名冲突（零写盘）/参数错误 |
| `3` | 需要后续人工动作：未加 `-ApplyMigration` 的破坏性预检、或迁移后仍有 lint error / 待真人重新签发项 |

### 步骤 3：理解 `migrate` 的迁移诚实性

`migrate` 也可单独运行：

```bash
# 默认 dry-run：只打印迁移计划，一个字节都不写盘
node docs/00-governance/scripts/sdlc-gate.cjs migrate --repo-root .

# 正式落盘（可加 --path 限定文件）
node docs/00-governance/scripts/sdlc-gate.cjs migrate --repo-root . --write
```

关键保证：
- **确定性幂等**：迁移按规范化规则生成固定字节，连续执行两次 `migrate --write`，全 `docs/` 文件 SHA256 **零变化**。
- **绝不伪造 `effective` 或 `approval`**：1.x 文档若头部写着“已生效 / effective”但缺少 v2 合法的哈希绑定签发块（`approval` + 独立评审绑定），`migrate` 会把 `status` **退回 `in_review`**，把原评审/签发文字原样保留到 `legacy_review` 并标记 `legacy_unverified: true`。这不是降级惩罚，而是诚实声明“此签发未经 v2 机器核验”。

### 步骤 4：迁移后的人工闭环（必须做）

1. **修复剩余 lint / trace 错误**：运行 `node docs/00-governance/scripts/sdlc-gate.cjs lint --repo-root . --json`（或 `check`）查看 `rule_id` 逐条修复。典型问题：
   - 旧模板 H2 章节名/顺序与 v2 不一致（`LINT-SECTIONS-EXACT`）；
   - 正文有尖括号占位 `<...>` 或全 `—` 假行（`LINT-PLACEHOLDER-ZERO`、`LINT-TABLE-ALL-NOT-FIRST`）；
   - AC 预期含模糊词或缺 `对应 FR`（`LINT-AC-TESTABLE`）；
   - FEAT §7 手写了“被依赖/被依赖特性”反向边（`TRACE-GRAPH-FIELDS-ONLY`：v2 依赖表列是 `类型|对象|说明|若变更的影响`，只声明正向“依赖”）；
   - AC 引用的角色不在 `.sdlc/roles.yaml` ∪ MOD §5 ∪ MOD §11 角色列（`SEM-ROLE-REGISTRY`）；
   - 显式指定的路径没有任何受管文档（`GATE-ENV-NO-DOCS` 防 0 文档假绿）。
2. **退回 `in_review` 的文档重新走正式评审与真人签发**（由真人审阅 `legacy_review` 原文与当前差异后确认，不可直接改回 `effective`）：
   ```bash
   node docs/00-governance/scripts/sdlc-gate.cjs review-pack --file <文档路径> --mode independent --reviewer <独立评审者标识>
   # 独立 Critic（未参与起草的模型会话/外部工具）只读 .sdlc/review-packs/ 下的评审包，输出 critic-result.json
   node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <文档路径> --report <critic-result.json>
   node docs/00-governance/scripts/sdlc-gate.cjs approve --file <文档路径> --signer <.sdlc/owners.yaml 登记的姓名或id>
   ```
3. **刷新受影响任务包切片并核验**（上游重新生效后执行）：
   ```bash
   node docs/00-governance/scripts/sdlc-gate.cjs docpack refresh --path <TASK路径>
   node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --path <TASK路径>
   ```

---

## 7. 门禁引擎：`sdlc-gate.cjs` 与 7 个兼容薄包装

### 7.1 两种调用方式

安装到项目后，门禁入口在 `docs/00-governance/scripts/`：

- **直接调 Node bundle（推荐，参数最完整、跨平台一致）**：

  ```bash
  node docs/00-governance/scripts/sdlc-gate.cjs --version
  node docs/00-governance/scripts/sdlc-gate.cjs --help
  ```

  bundle 完全自包含（所有 npm 依赖已内联，**不要求项目安装 `node_modules`**）。

- **上下文装配专用入口别名** `sdlc-context.cjs`：现为 ~169 字节的薄包装（`require("./sdlc-gate.cjs")`），与 `sdlc-gate.cjs` 共用同一 bundle 实现，行为完全等价，省略子命令时默认执行 `context build`：

  ```bash
  node docs/00-governance/scripts/sdlc-context.cjs --skill sdlc-to-api --repo-root . --feature FEAT-AUTH-01
  node docs/00-governance/scripts/sdlc-context.cjs --skill sdlc-implement --task TASK-AUTH-02-01 --json
  ```

  不加 `--json` 时默认输出**可直接拼进提示词的 Markdown 规则卡片与上游切片**；加 `--json` 输出含 `omittedNonP0Ids` 等完整结构化信息。

- **7 个 `.ps1` 兼容薄包装**：只做参数名映射并调用同目录 `sdlc-gate.cjs`，透传退出码；未特别映射的参数原样转发给 CLI（CLI 对大小写、`-`/`_` 做规范化，但**未知参数一律 fail-closed 退出 `2`**，拼错参数不会静默忽略）。若未传 `-Root`/`-ProjectRoot`，薄包装自动把项目根设为脚本所在的 kit 根（`docs/00-governance/scripts/` 上三级）。

### 7.2 薄包装参数映射精确表（对照 v2 源码）

| 脚本 | 转发子命令 | 显式映射的旧参数 | 特别注意 |
|---|---|---|---|
| `doc-lint.ps1` | `lint` | `-Strict` 或 `-RequireComplete`→`--fail-on-warn`；`-Path`/`-File`/`-Files`/`-FilePath`→`--path`；`-Root`/`-ProjectRoot`/`-RepoRoot`→`--repo-root`；`-ExcludeRules`→`--exclude-rules`；`-IncludeRules`/`-Rule`→`--rules` | `-RequireComplete` 在 v2 仅等同 `--fail-on-warn`，不是 v1 的矩阵 §2 完成度开关 |
| `check-traceability.ps1` | `trace` | `-Strict`→`--fail-on-warn`；`-Root`/`-ProjectRoot`→`--repo-root`；`-All`→`--all` | **无 `-RequireComplete` 映射**（原样透传后不被 CLI 识别会 exit 2；严格模式用 `-Strict`，需要 CI 报告可加 `--junit-out <文件>`） |
| `check-req-layering.ps1` | `lint --rules REQ-LAYERING-AST --scan-explicit-any` | `-Strict`→`--fail-on-warn`；`-Files`/`-Path`/`-FilePath`→`--path`；`-Root`/`-ProjectRoot`→`--repo-root` | 固定附加 `--scan-explicit-any` |
| `docpack.ps1` | `docpack` | `-Action <build\|refresh\|verify>`→子动作；`-Path`/`-TaskFile`→`--path`；`-Task`→`--task`；`-Root`/`-ProjectRoot`→`--repo-root` | **`-Force` 被显式忽略**；`build`/`refresh` 默认拒绝非 `effective` 上游，`--allow-draft-upstream` 仅限测试 |
| `build-dependency-index.ps1` | `dependency-index` | `-Write`/`-Update`→`--write`；`-Out`/`-OutPath`→`--out`；`-Root`/`-ProjectRoot`→`--repo-root` | **不支持 `-OutputPath`**（会被当未知参数透传报错）；从 FEAT“依赖”边派生反向索引，不改上游文档 |
| `doc-inventory.ps1` | `inventory` | `-Root`/`-ProjectRoot`→`--repo-root` | 其他参数（如 `--write --out ...`）原样透传 CLI |
| `sync-standards.ps1` | `sync-standards` | `-SourceDir`/`-Source`→`--source-dir`；`-TargetDir`/`-Target`→`--target-dir`；`-Write`/`-Apply`→`--write`；`-ForceShrink`/`-Force`→`--force-shrink`；`-Root`/`-ProjectRoot`→`--repo-root` | 默认 dry-run，`--write` 才落盘且自动备份；0 源文件或缩减超过 50% 直接拒绝（防误清空规范库） |

### 7.3 CLI 子命令与退出码

全部 17 个合法子命令的详细参数、执行阶段与优先级见 **[§4.5 脚本全景说明](#45-脚本全景说明阶段执行者优先级输入输出与典型调用示例)**；下表亦列出常用子命令摘要（运行 `--help` 可查看内置帮助，无 `gate` 子命令）：

- `lint` / `trace` / `check`（`lint + trace`，`--all` 含 `exec`）/ `matrix` / `pre-release`：规则族检查。通用参数：`--path <文件或目录>`（可多次/逗号分隔）、`--rules a,b` / `--exclude-rules c`、`--fail-on-warn`、`--junit <xml>`（输入测试证据）、`--junit-out <xml>`（输出 JUnit 门禁报告）、`--out <文件>`、`--json`。
- `exec [cr|branch|scope|upstream|all]`：`--task TASK-... --branch feat/... [--files a,b 或 --base ref]` 编码门禁。
- `docpack [build|refresh|verify]`：`--path` 或 `--task` 指定目标任务包（找不到目标报 `GATE-ENV-NO-DOCS`，拒绝空跑假绿）；过滤切片 `--filter-fr` / `--filter-ac` / `--filter-module`。
- `review-pack` / `review-submit` / `approve`：见 §8（参数与各阶段 Prompt 示例另见 §4.5、§4.6）。
- `migrate`：见 §6。
- `context [build]`：见 §9。
- `inventory` / `dependency-index` / `sync-standards` / `check-diff` / `metrics`。

**退出码契约**（所有命令统一）：

| 退出码 | 常量 | 触发条件 |
|---:|---|---|
| `0` | `EXIT_OK` | 通过（`--fail-on-warn` 下也不存在 warning 升级问题） |
| `1` | `EXIT_VIOLATION` | 门禁/规则不通过（`error` 级 finding）或业务前置条件不满足 |
| `2` | `EXIT_ENV` | 环境/参数/版本锁错误：未知 flag、缺必需参数、Node < 20、`INSTALL-VERSION-LOCK`、`GATE-ENV-NO-DOCS`（如 0 受检文档/路径不存在）、`GATE-ENV-UNRECOGNIZED` |
| `3` | `EXIT_ACTION_REQUIRED` | 需要人工后续动作：升级未加 `-ApplyMigration`、`metrics` 基线哈希自校验失败（篡改）等 |

## 8. 隔离 Critic 评审与真人签发

只有这条链能把文档变成合法的 `status: effective`：

```bash
# 1. 生成隔离评审包（剥离自辩节与 critic-exclude 块、保留受保护自检证据标题，绑定模拟送审状态哈希；--reviewer 必填）
node docs/00-governance/scripts/sdlc-gate.cjs review-pack --file <文档> --mode independent --reviewer <独立模型/会话标识>

# 2. 独立 Critic（未参与本文档起草）只读 .sdlc/review-packs/ 下的评审包，独立判断后写 critic-result.json

# 3. 提交评审结果（Schema 校验 + 独立性校验 + 哈希校验 + 脚本重算结论 + 写 REVIEW 报告 + 回写目标评审绑定）
node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <文档> --report <critic-result.json> --reviewer <独立模型/会话标识>

# 4. 真人签发（.sdlc/owners.yaml 登记的非起草人）
node docs/00-governance/scripts/sdlc-gate.cjs approve --file <文档> --signer <姓名或id>
```

- 评审包默认落在 `<项目根>/.sdlc/review-packs/`（可用 `--out-dir` 指定）。送审文档与上游切片中的 `<!-- critic-exclude:begin --> ... <!-- critic-exclude:end -->` 块、标题含“自评/自辩/规范符合性”等非证据整节与自辩引用块会被剥离（先剥自辩块再清 HTML 注释）；**受保护证据标题（`Agent 参与`、`逐章自检结果`、`自检结果`、`完成门禁核对`、`检查证据`）默认保留，避免把作者自检证据误删**。`--reviewer` 为必填参数且不能是占位文本。
- **Critic 输出 JSON（`critic-result.json`）必须严格符合 `REVIEW_RESULT_SCHEMA`（`additionalProperties: false`，多写顶层或 item 内额外字段也会拒绝）**：

  ```json
  {
    "review_id": "REVIEW-20261224-001",
    "target_code": "MOD-AUTH",
    "target_content_sha256": "<review-pack 给出的原值>",
    "review_mode": "independent",
    "reviewer_agent_model": "<独立评审模型或会话标识>",
    "reviewed_rubrics": [
      "SEM-FR-AC-SUFFICIENCY",
      "SEM-AC-SCOPE-NO-CREEP",
      "SEM-BR-CONSISTENCY-MATRIX",
      "SEM-OPEN-ISSUE-HONESTY",
      "SEM-API-MEANING",
      "SEM-FEAT-DEP-DIRECTION"
    ],
    "items": [
      {
        "rule_id": "SEM-FR-AC-SUFFICIENCY",
        "subject_id": "FR-AUTH-01-01",
        "verdict": "pass",
        "severity": "P2",
        "evidence": [{ "file": "docs/requirements/auth/auth-feat-01-login.md", "anchor": "AC-AUTH-01-01" }],
        "reason": "每条 FR 均有可测 AC 覆盖，正常/边界/权限路径断言明确"
      }
    ]
  }
  ```

  - `target_content_sha256` 接受带或不带 `sha256:` 前缀的 64 位十六进制（必须与评审包一致，改一个字节都会触发 `UPSTREAM-STALE / 送审内容已变化`）。
  - `items[].verdict` 只能是 `pass` / `fail` / `unknown`；`severity` 只能是 `P0` / `P1` / `P2`；`rule_id` 只允许 6 个语义 Rubric ID 或 `SEM-ROLE-REGISTRY`；必须覆盖全部 6 个 Rubric（靠 `reviewed_rubrics` 或 `items` 覆盖均可）。
  - `evidence` 为数组，元素必填 `file`、`anchor`（且 `additionalProperties: false`，不加额外键）；`verdict` 非 `pass` 时 `evidence` 必须非空（稳妥做法是所有 item 都给 ≥1 条真实 evidence）。
  - **可选字段精确位置**：item 级可选 **`exception_id`（单数，字符串 `EX-YYYY-NNN`）**，用于给 `P1` 的 `fail` 绑定有效例外豁免；顶层可选 `exception_ids`（数组）与 `verdict_summary`（`pass`/`fail`），但 **`verdict_summary` 自报值一律不作数**，由脚本从 `items` 重算。
  - **裁决四分支（`computeVerdictFromItems`）精确顺序**：① 任一 `unknown` 或任一 `P0` `fail` → **`不通过`**（不可豁免）；② 否则若存在任一 `P1` `fail` 未携带有效 `exception_id`（`isExceptionValid` 校验 `docs/00-governance/exceptions.md` 中状态/到期日/批准人登记人）→ **`不通过`**；③ 否则只要还有 `fail`（已豁免的 P1 或 P2）→ **`有条件通过`**（`verdict_summary` 记 `fail`，`approve` 写入 `exception_ids`）；④ 全部 `pass` → **`通过`**。

- **脚本重算结论规则**（`computeVerdictFromItems`）：
  - 任一 `unknown`、任一 `P0` 的 `fail`、或任一缺少有效已批准 `exception_id` 的 `P1` `fail` → `verdict_summary = fail`、`review_decision = 不通过`。
  - 所有 `fail` 均为 P2 或带有效已批准例外的 P1（且无 unknown） → `verdict_summary = fail`、`review_decision = 有条件通过`（注意：这是 `review-submit` 阶段的裁决，目标保持 `in_review`；若随后进 `approve` 且最终为 `有条件通过`，step2 的 `LINT-APPROVAL-STATE` 还要求 FM `exception_ids` 非空且全部有效——纯 P2 fail 汇总的 `exceptionIds` 为空会被拒，详见 §4.7 第 10 条）。
  - 全 `pass` → `verdict_summary = pass`、`review_decision = 通过`。
  - 机器 lint 预检仍有 `error` 时，禁止提交 `通过` / `有条件通过` 结论。

- **`review-pack` / `review-submit` / `approve` 的精确 CLI 参数与返回语义**（来自 `cli.ts` 与 `review.ts` 实测）：
  - `review-pack` 定位目标支持 `--file <路径>`（兼容 `--target` / `--path` / 第一位置参数），可加 `--mode independent|self-review`（默认 `independent`，其它取值 exit 2），**必须**传 `--reviewer <模型标识>`（缺失/空白/占位文本 exit 2；不能是作者本人），可加 `--bump <vX.Y>`（覆盖默认冻结送审版本 `v1.0`；自定义时 `review-submit` 须传同值）、`--out-dir <目录>`（默认 `.sdlc/review-packs/`；须在仓库内）。**`review-pack` 只读不改目标文件**。返回 JSON 给出 `target_content_sha256` 与包路径（`.json` 与 `.md`）。
  - `review-submit` 定位目标支持 `--file <路径>`（兼容 `--target` 或第一位置参数，**不要传 `--path`——`review-submit` 不读 `paths[0]`**），Critic JSON 路径用 **`--report <文件>`**（兼容 `--rubric-file` 或第二位置参数，**不读 `--input`**）；可加 `--reviewer <标识>`（优先级高于 JSON 的 `reviewer_agent_model`；不能为空/占位，且不能匹配 `^(TO|R\d{1,2}|[A-Z]{1,5})$`——`GPT`、`R3` 非法，`critic-claude-4` 合法；`independent` 模式下还不能是 `作者本人`/`本人`/`self`（忽略大小写）或去括号备注后等于文档 `author`）、`--bump <vX.Y>`（**若 `review-pack` 传了自定义 `--bump`，此处必须传完全相同的 `--bump`**，否则模拟冻结版本不同导致重算哈希与 `target_content_sha256` 不符而报 `UPSTREAM-STALE`）。**陷阱提醒：`review-submit` 只要“提交受理”校验通过就返回 `exitCode: 0`——即使 Critic 裁决是 `不通过`！** 返回 `0` 但 `reviewDecision: "不通过"` 时，目标 `status` 保持 `in_review`，不可直接 `approve`。只有 Schema/6 Rubric 覆盖/非法 rule_id/评审人/上游 `UPSTREAM-STALE`/非通过结论下模拟 lint 有 error 等提交校验失败才返回 `exitCode: 1` 且**零写盘**。受理成功时原子新建 `docs/00-governance/reviews/review-YYYYMMDD-NNN-<slug>.md` 并回写目标 `status`（`draft`→`in_review`）、`version` 与 `review:{mode,decision,report,report_sha256}`，且断言内容哈希 `H` 不变。
  - **`approve` 内部实际执行顺序**（错误返回 `step` 字段供定位）：step0 定位与类型识别 + `kit-manifest.json` 版本锁（版本锁失败 exit 2）→ step1 签发人在 `.sdlc/owners.yaml` `owners` 列表（`--signer` 匹配 `id` 或 `name`）且 `id`/`name` 均不匹配 `^(TO|R\d{1,2}|[A-Z]{1,5})$`、不等于文档 `author` → 计算规范化内容哈希 `H`（`version` 和 `review.mode` 计入 `H`；`status`、`approval`、`upstream`、`review.decision/report/report_sha256` 不计入）→ step3 评审证据（`review.report` 位于仓库内且为 `REVIEW` 类型、报告目标编号与前置嵌入 JSON `target_code` 一致；对 `requiresApprovalSignature: true` 的类型要求 `review.mode === "independent"`；结论 `通过`/`有条件通过`；`target_content_sha256`/`report_sha256` 与嵌入 `target_code`/`review_mode`/`target_content_sha256` 双重绑定一致；报告自身 `lint` 0 error）→ step4 上游新鲜度（`UPSTREAM-STALE`，`deprecated` 上游跳过）→ step5 开放问题闭环（未关闭开放问题要么填有效结论，要么在「例外编号」列绑定 `allow_effective=true` 的有效例外）→ step6 SemVer 与变更记录末行版本一致（`TASK` 等 `versionLabel: null` 类型回退读 `target.version || target.frontmatter?.version` 的冻结版本）→ 在内存构造 `approval` 与 `status: effective`（含同步粗体摘要行与变更记录）→ **step2 全仓 overlay 模拟 `lint` 预检（必须全仓 `exitCode === 0`）** → step7 原子写盘 + 自检回滚 + 追加 `.sdlc/approval-audit.jsonl`。
  - **哪些类型能走这条链（`requiresApprovalSignature`）**：**16 类 `true`**（PRD、MOD、FEAT、TD、ADR、API、DB、UIUX、TASK、TP、TR、ITER、RELEASE、RUNBOOK、INCIDENT、SECURITY）支持 `review-pack`/`review-submit`/`approve`（含 `TASK` 任务包；`RUNBOOK` 编码自动为 `RUNBOOK-OPS`）。**5 类 `false`**（`CR`、`DELIVERY`、`TC`、`BUG`、`REVIEW`）在这三个命令的入口即被拒绝（exit 1 零写盘）：`CR` 走 `结论`+`提出方确认` 状态机与 `exec cr`/`lint`；`DELIVERY` 走 MR+CI 与 `lint`；`TC`/`BUG` 保持 `status: draft`（两者 FM 有 `version`，`CR`/`DELIVERY` 无 `status`/`version`）走 MR 与 `lint`/`trace`；`REVIEW` 只由 `review-submit` 生成。`deprecated` 废弃也不走 `approve`（直接将 `status` 改为 `deprecated` 并记录变更）。
- **防篡改与防漂移**：`effective` 后改正文/受管元数据，`GATE-EFFECTIVE-TAMPERED` 报错；`self-review` 报告仅作诚实记录，不能作为 `approve` 生效依据。

## 9. 上下文装配 `context build`

目的：不让 Agent 每次把 17 份规范 + 21 份模板全塞进提示词（既贵又稀释注意力），而是按技能职责精准装配：

- **P0 语义规则卡 100% 注入**：属于当前技能范围的 P0 语义规则卡不裁剪；机器 P0 规则给出 `rule_id` 索引与门禁命令（由确定性脚本执行拦截，不靠模型背规则）。
- **非 P0 按相关性打分与 token 预算裁剪**：默认预算 `1200` token（`--max-tokens N` 调整）；被裁掉的非 P0 卡片 ID 显式列在输出的 `omittedNonP0Ids` 中，可审计、不暗丢。
- **上游切片按需附带**：配合 `--feature FEAT-...`（传特性编号如 `FEAT-AUTH-01`，不要传 FR 三段编号）或 `--task TASK-...` 抽取上游已生效文档的相关章节切片（而不是全文无差别灌入）；`--tags a,b` 可按标签聚焦（如 `--tags security`）。
- **务必显式传 `--skill`**：缺 `--skill`、未知技能或显式传入不存在的 `--feature`/`--task` 现在一律 **fail-closed exit 2**（不再回退默认技能或空切片），CLI 退出码跟随结果；16 个技能的基线键 `skillBaselines` 已全部使用 `sdlc-` 新名（`contracts/context-baselines.json`）；`context.ts` 导出的 `LEGACY_SKILL_ALIASES` 会把旧名 `grilling`、`test-driven-development` 自动归一映射到 `sdlc-grilling`、`sdlc-test-driven-development`，输出与新名逐字一致；输出中的 `p0Coverage`/`p0Injected` 按真实注入的卡片计算（完整说明与示例见 **[§4.5](#45-脚本全景说明阶段执行者优先级输入输出与典型调用示例)** 与 **[§4.6](#46-16-个-skill-标准最佳实践-prompt六要素任务说明)**）。

## 10. 关键契约速记（避免踩 v1 旧习惯）

- **章节精确匹配**：受管类型 H2 必须与模板一致（如 FEAT：`1. 业务概述`、`2. 前置条件`、`3. 范围`、`4. 功能需求`、`5. 业务规则`、`6. 验收标准`、`7. 依赖关系`、`8. 开放问题`、`变更记录`；TASK 固定 10 个 H2 且无「例外登记」、无版本摘要行 `versionLabel: null`）。以 `contracts/docs/types.json` 或生成后的模板为准。
- **表头与占位**：禁全 `—` 假行；正文禁尖括号占位 `<...>`；规则清单 `rule-list` 均 6 列且第 6 列是「反例」：**PRD §5 第 4 列是「适用模块」**（`编号|条件|结果|适用模块|正例|反例`），**MOD §7 第 4 列才是「公式/精度/时区」**（`编号|条件|结果|公式/精度/时区|正例|反例`）；AC 6 列 `编号|对应 FR|前提|操作|预期结果|类型`（FEAT §6 `acceptance`）；`open-questions` 固定 7 列 `序号|问题|需谁决策|期限|结论|状态|例外编号`。
- **角色不预置**：`builtinRoles` 为空，不写“超级管理员默认存在”；角色来自 `.sdlc/roles.yaml` ∪ MOD §5 ∪ MOD §11。
- **依赖只写正向**：FEAT §7 `dependency` 表列 `类型|对象|说明|若变更的影响`，禁止手工声明“被依赖/被依赖特性”反向边；反向索引用 `dependency-index --write` 生成。
- **追溯矩阵 16 列与 5 条 `trace` 规则**：追溯矩阵 living 文件为 `docs/00-governance/traceability-matrix.md`（**kit `templates/` 下没有 `traceability-matrix-template.md`**，初始矩阵文件随 kit 种子/living 分发）。主表 16 列末列为「证据」、锚点 `traceability-main`；非 `deprecated` 的 FEAT 必须在主表「特性」列登记（`TRACE-ORPHAN-MATRIX`）。`trace` 族共 5 条规则（`TRACE-GRAPH-FIELDS-ONLY` 会检查**正文散文**内联编号是否存在及表格引用、`TRACE-ORPHAN-MATRIX`、`TRACE-TR-RELEASE-STATE`、`TRACE-COVERAGE-ALL-ITEMS` 17 项检查表逐字文本且结论只能是「是/不适用」、`TRACE-COVERAGE-JUNIT` 按 TC 表「自动化测试标识」与 JUnit XML testcase 精确匹配而非扫描 `@Tag`）——逐条精确行为见 **[§4.5（b）`trace` 专框说明](#4-软件研发全流程使用指南阶段执行者优先级输入输出与最佳实践-prompt)**。
- **任务包切片一致**：`ctx` 行声明 == §2 `task-refs`「需读章节」选择器声明 == 生成快照章节集合（`TASK-SLICE-SET-MATCH`）；`§2 需读章节` 只写 `§7`、`§4, §6`、`7-9`、`全文` 等选择器，不写中文标题。切片哈希只校验被引用章节，上游未引用章节改动不误报；任务包文件哈希采用规范化哈希且手改检测剥离 `doc_sha256` 属性（上游 `in_review → effective` 正常签发翻转不会被误判为任务包手改）。
- **逃逸归因与 48h 回流**：CR/BUG 携带 `root_cause_stage`、`escaped_upstream_doc`、`should_gate_have_caught`（未关闭允许填 `待归因` 枚举值）；关闭时 `should_gate_have_caught` 为 `yes`/`semantic` 必须填 `gate_improvement_ref`（`yes`→新规则+变异测试 PR；`semantic`→新 Rubric+Golden Eval PR）。目标：上游根因缺陷确认后 48 小时内把教训固化成规则或语义评测资产。

## 11. 质量度量与“100 倍”宣称的诚实边界

运行质量度量看板：

```bash
# dry-run 查看（或加 --write 写 quality-metrics.md；--out 指定输出路径）
node docs/00-governance/scripts/sdlc-gate.cjs metrics --input .sdlc/metrics-input.json --out docs/00-governance/quality-metrics.md

# 试点前冻结基线（冻结后重复 --freeze-baseline 不会静默改写基线）
node docs/00-governance/scripts/sdlc-gate.cjs metrics --input .sdlc/metrics-input.json --write --freeze-baseline
```

`metrics` 内置三条硬约束（源码 `gov-tools.ts`）：

1. **基线防篡改**：首次冻结基线写入 `<项目根>/.sdlc/metrics-baseline.json`（含 `sha256` 自校验字段）。事后手工篡改基线里的 `escapeCount` 等数字，`metrics` 报 `baselineUntouched=false` 并 **退出码 `3`**。
2. **数据来源如实标注**：`dataSource` 区分 `measured` / `pilot`（实测）与 `synthetic` / `simulation`（纸面推演/模型模拟），报告原样写入。
3. **`claimed100xSupported` 不是开关，而是严格统计条件**（全部为真才为 `true`）：
   - 基线已冻结（`baselineFrozen`）且哈希未篡改（`baselineUntouched`）；
   - 当前 `dataSource` 为 `measured` 或 `pilot`，基线 `dataSource` 为 `measured` / `pilot` / `pre-pilot-frozen`；
   - 样本量 `frTotal >= 200` FR；
   - 基线 EDD > 0，且当前每百 FR 逃逸密度的 **Wilson 95% 置信区间上限** < `基线EDD / 100`。

   未达条件时报告明确写“当前数据在统计上不支持该宣称”。**本项目 v2.0.0 把“100 倍质量/准确率提升”作为工程目标来建设体系与测试杠杆，不虚报“已在线上实测提升 100 倍”。**

## 12. 开发、测试与持续集成（维护者/贡献者）

从仓库根目录运行（首次先 `npm ci` 与构建）：

```powershell
# 0. 安装依赖并构建 bundle（tools/gate/dist/ 与 kit 下两个 .cjs）
Set-Location tools/gate
npm ci
npm run build
Set-Location ../..

# 1. 类型检查、契约生成零漂移、kit 一致性与供应链审计（10 项检查）
Push-Location tools/gate; npm run typecheck; Pop-Location
node tools/gate/scripts/build.mjs
pwsh -NoProfile -File scripts/verify-kit.ps1
node tools/codegen/generate.mjs --check
node tools/codegen/check-consistency.mjs
node scripts/verify-supply-chain.mjs

# 2. L1 契约 + L2 38 规则电池 + L3 端到端测试
Push-Location tools/gate
node --test --test-concurrency=1 test/contract.test.mjs test/unit.test.mjs test/e2e.test.mjs
Pop-Location

# 3. L4 全量变异测试（默认输出 evals/reports/mutation-report.json；可加 --out 指定临时文件避免改脏基线）
Push-Location tools/gate
node test/mutation.mjs --out ../../evals/reports/mutation-report.json
Pop-Location

# 4. 隔离 Critic Golden 离线自检（不调用外部 LLM）
node evals/run-golden-eval.mjs

# 5. 安装/升级/策略/版本锁/薄包装/metrics 黑盒测试（18 组）
pwsh -NoProfile -File scripts/test-pack.ps1
```

当前 v2.0.0 基线实测结果：
- CodeGen：`--check` 59 个产物零漂移，`check-consistency.mjs` `violationCount = 0`。
- L1+L2+L3：3 个测试文件共 **63 个测试**全绿（`unit.test.mjs` 含 `L2-META` + 38 条规则正反例电池 + 1 项 `LINT-AC-TESTABLE` 中文定语搭配消歧回归测试，共 40 项子测试；L3 共 15 个子测试）。
- L4 变异测试：有效变异 **149/149 击杀（100%）**，P0 **117/117（100%）**，38 条规则全部 100% KILL-ALL，`invalidCount = 0`。
- Golden 离线自检：14/14 评审包构建成功、契约与上游切片完整、证据可观测率 30/30（100%）、金丝雀零泄露，`passed = true`。真实外部 LLM 召回率须使用 `--critic-command` 接入隔离模型实测（用法与边界见 `evals/README.md`）。
- `test-pack.ps1`：18 组全部 PASS。

### CI 与分支/Tag 约定

仓库内置双平台 CI 配置：
- `.github/workflows/ci.yml`：`windows-latest`、Node 22，依次跑 `npm ci` → `tsc --noEmit` → `build.mjs` → `verify-kit.ps1` → CodeGen 零漂移检查 → 供应链 10 项审计 → L1/L2/L3 → L4（`workflow_dispatch` 可手动关闭，push/PR 默认开启）→ Golden 离线自检 → `test-pack.ps1`，并上传 `evals/reports/*.json` 为构建产物（保留 14 天）。
- `.gitlab-ci.yml`：面向自托管 Windows Runner（默认 `tags: [windows]`，按实际 Runner 标签调整），超时 30 分钟；脚本行兼容 Windows PowerShell 5.1（不用 `&&`、显式用 `pwsh` 执行 `.ps1`），产出同样的 JSON 报告 artifacts。

版本与发布纪律：
- `main` 为保护分支（建议配置 CI 全绿后才可合并）；功能/发布工作分支（如 `release/2.0.0`）完成后通过 PR/MR 合入。
- `pack-v2.0.0` tag 与远端推送由维护者在审阅验收报告、确认本地提交无误后执行（本仓库交付的 v2.0.0 整改提交仅落在本地工作分支，**未擅自 push、未擅自打 tag、未改动 `main`**）。
- 更多贡献与防漂移纪律见 `CONTRIBUTING.md`；版本变更明细与迁移清单见 `CHANGELOG.md`。

## 13. 目录结构

```text
sdlc-skills/
├── contracts/                        # 契约单一源（docs/types.json、rules.json、cards/、api/、db/、security/、roles/、meta.json 等）
├── tools/
│   ├── codegen/                      # CodeGen 生成器与一致性校验（generate.mjs、check-consistency.mjs、lib/）
│   └── gate/                         # TypeScript 门禁引擎（src/、test/{contract,unit,e2e}.test.mjs、mutation.mjs、scripts/build.mjs）
│                                     #   注：tools/gate/dist 与 node_modules 不入库，由 npm ci && build.mjs 构建
├── sdlc-install/
│   ├── SKILL.md                      # 安装/升级技能（CodeGen 生成）
│   ├── assets/kit/                   # kit 唯一事实源（docs/00-governance/{templates,scripts}、docs/standards、AGENTS.md 等）
│   ├── assets/kit-policy.json        # replace / managed / living / seed 策略与版本号
│   └── scripts/install-kit.ps1       # kit init / check / upgrade（含 -ApplyMigration、冲突零写盘预检）
├── <其余 15 个 sdlc-* 技能目录>/SKILL.md # 共 16 个技能目录（含 sdlc-grilling、sdlc-test-driven-development），全带 sdlc- 前缀，CodeGen 生成 < 6KB
├── scripts/
│   ├── verify-kit.ps1                # kit 结构、数量、技能 frontmatter 与版本一致性检查
│   ├── verify-supply-chain.mjs       # 版本一致性、bundle 同步/外部依赖/隔离 AJV 实测、路径泄露、密钥与规则计数审计
│   └── test-pack.ps1                 # 18 组安装/升级/策略/包装/CLI/metrics 黑盒测试
├── evals/                            # Golden 数据集、双模式评测器、变异测试报告（详见 evals/README.md）
├── .github/workflows/ci.yml          # GitHub Actions Windows CI
├── .gitlab-ci.yml                    # GitLab CI（Windows Runner）
├── .gitattributes / .gitignore       # 统一 LF 换行、忽略 node_modules/dist/.sdlc-backup 等
├── install.ps1                       # 技能包安装器（-Target / -Check / -Force + 自动备份 + 本包旧无前缀目录安全退休）
├── manifest.yaml                     # 技能清单与 pack/kit 版本
├── README.md / CONTRIBUTING.md / CHANGELOG.md
└── THIRD-PARTY-NOTICES.md / LICENSE
```
