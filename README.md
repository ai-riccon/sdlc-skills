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

# 2. 只读检查安装一致性（不修改文件；有漂移/不一致退出 1，一致退出 0）
pwsh -NoProfile -File ./install.ps1 -Target <你的Agent技能目录> -Check
```

`install.ps1` 行为与参数：

- 参数仅三个：`-Target <目录>`、`-Check`、`-Force`。
- 目标目录已存在同名技能且内容不同、未加 `-Force`：**退出 1 且不覆盖**；加 `-Force` 时先把旧技能目录备份到 `<Target>/.sdlc-backup/<时间戳>/<技能名>/` 再覆盖安装。
- 安装后写入 `<Target>/.sdlc-skills-install.json`，记录 `packVersion` / `kitVersion` / `templateVersion`、安装时间与各技能哈希，供版本锁与漂移核验。
- 用 `-Target` 指定自定义目录时不会写全局 `~/.sdlc-skills`。

### 2.2 在目标项目初始化 kit

```powershell
# 首次初始化（在目标项目目录或指定 -ProjectRoot）
pwsh -NoProfile -File <技能目录>/sdlc-install/scripts/install-kit.ps1 -Action init -ProjectRoot <项目根>

# 检查项目 kit 是否与已安装技能包一致（漂移退出 1）
pwsh -NoProfile -File <技能目录>/sdlc-install/scripts/install-kit.ps1 -Action check -ProjectRoot <项目根>
```

`install-kit.ps1` 参数：`[-Action init|upgrade|check]`（默认 `check`，也支持位置参数如 `...install-kit.ps1 init`）、`-ProjectRoot`（默认当前目录）、`-BackupConflicts`、`-ApplyMigration`、`-Json`。

- `init` 遇到同名不同内容的受管文件时，**不加 `-BackupConflicts` 直接 exit 2 且零写盘**；加 `-BackupConflicts` 才备份冲突文件后覆盖（随后按检查流程给出最终退出码）。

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
| `grilling` | 需求模糊时的对抗式访谈澄清（只提问与暴露矛盾，不代写正式规格） | 访谈结论（移交需求技能） |
| `sdlc-to-requirements` | 需求三件套编写，需求层禁技术细节 | PRD / MOD / FEAT |
| `sdlc-to-tech-design` | 技术方案与架构决策记录，登记 IF 接口项 | TD / ADR |
| `sdlc-to-api` | API 文档与 OpenAPI 3.1 契约，信封/幂等/六位错误码一致 | API（及 `.openapi.yaml`） |
| `sdlc-to-database` | MySQL 数据库设计、精度与逻辑删除唯一索引方案 | DB |
| `sdlc-to-uiux` | 界面信息架构与强制 10 状态规格 | UIUX |
| `sdlc-to-tasks` | 原子任务包拆解、`write_scope` 与切片生成区构建 | TASK |
| `sdlc-implement` | 按任务包编码、分支/CR/范围守卫与交付说明 | 代码实现 + DELIVERY |
| `test-driven-development` | 红-绿-重构 TDD，用例绑定 AC 并产出真实 JUnit XML | 测试代码与 JUnit 证据（另保留参考文件 `writing-good-tests.md`） |
| `sdlc-to-testing` | 测试计划与用例设计，绑定 FR/AC/IF | TP / TC |
| `sdlc-test-execution` | 测试执行报告与缺陷归因回流（逃逸三字段与 48h 回流） | TR / BUG |
| `sdlc-to-release` | 发布计划与上线准出检查 | RELEASE / ITER |
| `sdlc-to-operations` | 运维手册、故障复盘与安全合规说明 | RUNBOOK / INCIDENT / SECURITY |
| `sdlc-change-request` | 变更申请与结清，控制未结清 CR 阻塞编码 | CR |
| `sdlc-governance` | 追溯矩阵、评审组织、例外治理与质量度量 | 追溯/评审治理与 `metrics` |
| `sdlc-install` | 技能安装、kit 初始化/受控升级与 v2.0 迁移 | 安装/升级执行（不写业务规格） |

21 类受治理文档类型模板位于 kit `docs/00-governance/templates/`，由 `contracts/docs/types.json` 契约驱动。

---

## 4. kit 文件分类与升级保护策略

`install-kit` 按 `sdlc-install/assets/kit-policy.json` 对文件分四类处理，清单记录在项目 `docs/00-governance/kit-manifest.json`：

| 类别 | 范围 | 升级行为 |
|---|---|---|
| `replace`（受管替换） | `docs/00-governance/templates/`、`docs/00-governance/scripts/`、`docs/standards/` | 本地改过会被替换（覆盖前自动备份到 `<项目根>/.sdlc-backup/`）；官方废弃的旧 kit 文件未改动的移入备份 `obsolete/`，本地改过的保留并提示 |
| `managed`（托管块合并） | `AGENTS.md`（`managedBlockFiles`） | 只替换 `SDLC-KIT:MANAGED` 托管块，完整保留 `PROJECT:CUSTOM` 块及托管块之外的用户自定义内容 |
| `living`（活文档） | `docs/00-governance/traceability-matrix.md`、`design-decisions.md`、`error-codes.yaml`（`livingFiles`） | **永不覆盖**，保留项目自己的追溯、决策与错误码数据；迁移器只做契约所需的确定性结构兼容处理 |
| `seed`（种子文件） | 其余 kit 自带文件（如 kit `README.md`、`docs/README.md`、`ssot-rules.md`、`ownership-matrix.md` 等） | 本地未改动且官方有更新才更新；**本地改过的不覆盖**，保留并列冲突待人工处理 |

版本锁规则：技能包 `manifest.yaml`（`version`、`kitVersion`）、`kit-policy.json`、`contracts/meta.json`、`tools/gate/package.json` 保持一致；`approve` 与 `lint`（默认）会校验项目 `kit-manifest.json` 与门禁引擎版本一致，不一致报 `INSTALL-VERSION-LOCK`（退出码 `2`）。

---

## 5. 从 1.x 升级到 2.0.0（及日常升级）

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

## 6. 门禁引擎：`sdlc-gate.cjs` 与 7 个兼容薄包装

### 6.1 两种调用方式

安装到项目后，门禁入口在 `docs/00-governance/scripts/`：

- **直接调 Node bundle（推荐，参数最完整、跨平台一致）**：

  ```bash
  node docs/00-governance/scripts/sdlc-gate.cjs --version
  node docs/00-governance/scripts/sdlc-gate.cjs --help
  ```

  bundle 完全自包含（所有 npm 依赖已内联，**不要求项目安装 `node_modules`**）。

- **上下文装配专用入口别名** `sdlc-context.cjs`：与 `sdlc-gate.cjs` 同一 bundle（按入口文件名识别），省略子命令时默认执行 `context build`：

  ```bash
  node docs/00-governance/scripts/sdlc-context.cjs --skill sdlc-to-api --repo-root . --feature FEAT-AUTH-01-01
  node docs/00-governance/scripts/sdlc-context.cjs --skill sdlc-implement --task TASK-AUTH-02-01 --json
  ```

  不加 `--json` 时默认输出**可直接拼进提示词的 Markdown 规则卡片与上游切片**；加 `--json` 输出含 `omittedNonP0Ids` 等完整结构化信息。

- **7 个 `.ps1` 兼容薄包装**：只做参数名映射并调用同目录 `sdlc-gate.cjs`，透传退出码；未特别映射的参数原样转发给 CLI（CLI 对大小写、`-`/`_` 做规范化，但**未知参数一律 fail-closed 退出 `2`**，拼错参数不会静默忽略）。若未传 `-Root`/`-ProjectRoot`，薄包装自动把项目根设为脚本所在的 kit 根（`docs/00-governance/scripts/` 上三级）。

### 6.2 薄包装参数映射精确表（对照 v2 源码）

| 脚本 | 转发子命令 | 显式映射的旧参数 | 特别注意 |
|---|---|---|---|
| `doc-lint.ps1` | `lint` | `-Strict` 或 `-RequireComplete`→`--fail-on-warn`；`-Path`/`-File`/`-Files`/`-FilePath`→`--path`；`-Root`/`-ProjectRoot`/`-RepoRoot`→`--repo-root`；`-ExcludeRules`→`--exclude-rules`；`-IncludeRules`/`-Rule`→`--rules` | `-RequireComplete` 在 v2 仅等同 `--fail-on-warn`，不是 v1 的矩阵 §2 完成度开关 |
| `check-traceability.ps1` | `trace` | `-Strict`→`--fail-on-warn`；`-Root`/`-ProjectRoot`→`--repo-root`；`-All`→`--all` | **无 `-RequireComplete` 映射**（原样透传后不被 CLI 识别会 exit 2；严格模式用 `-Strict`，需要 CI 报告可加 `--junit-out <文件>`） |
| `check-req-layering.ps1` | `lint --rules REQ-LAYERING-AST --scan-explicit-any` | `-Strict`→`--fail-on-warn`；`-Files`/`-Path`/`-FilePath`→`--path`；`-Root`/`-ProjectRoot`→`--repo-root` | 固定附加 `--scan-explicit-any` |
| `docpack.ps1` | `docpack` | `-Action <build\|refresh\|verify>`→子动作；`-Path`/`-TaskFile`→`--path`；`-Task`→`--task`；`-Root`/`-ProjectRoot`→`--repo-root` | **`-Force` 被显式忽略**；`build`/`refresh` 默认拒绝非 `effective` 上游，`--allow-draft-upstream` 仅限测试 |
| `build-dependency-index.ps1` | `dependency-index` | `-Write`/`-Update`→`--write`；`-Out`/`-OutPath`→`--out`；`-Root`/`-ProjectRoot`→`--repo-root` | **不支持 `-OutputPath`**（会被当未知参数透传报错）；从 FEAT“依赖”边派生反向索引，不改上游文档 |
| `doc-inventory.ps1` | `inventory` | `-Root`/`-ProjectRoot`→`--repo-root` | 其他参数（如 `--write --out ...`）原样透传 CLI |
| `sync-standards.ps1` | `sync-standards` | `-SourceDir`/`-Source`→`--source-dir`；`-TargetDir`/`-Target`→`--target-dir`；`-Write`/`-Apply`→`--write`；`-ForceShrink`/`-Force`→`--force-shrink`；`-Root`/`-ProjectRoot`→`--repo-root` | 默认 dry-run，`--write` 才落盘且自动备份；0 源文件或缩减超过 50% 直接拒绝（防误清空规范库） |

### 6.3 CLI 子命令与退出码

常用子命令（完整列表运行 `--help`）：

- `lint` / `trace` / `check`（`lint + trace`，`--all` 含 `exec`）/ `matrix` / `pre-release`：规则族检查。通用参数：`--path <文件或目录>`（可多次/逗号分隔）、`--rules a,b` / `--exclude-rules c`、`--fail-on-warn`、`--junit <xml>`（输入测试证据）、`--junit-out <xml>`（输出 JUnit 门禁报告）、`--out <文件>`、`--json`。
- `exec [cr|branch|scope|upstream|all]`：`--task TASK-... --branch feat/... [--files a,b 或 --base ref]` 编码门禁。
- `docpack [build|refresh|verify]`：`--path` 或 `--task` 指定目标任务包（找不到目标报 `GATE-ENV-NO-DOCS`，拒绝空跑假绿）；过滤切片 `--filter-fr` / `--filter-ac` / `--filter-module`。
- `review-pack` / `review-submit` / `approve`：见 §7。
- `migrate`：见 §5。
- `context [build]`：见 §8。
- `inventory` / `dependency-index` / `sync-standards` / `check-diff` / `metrics`。

**退出码契约**（所有命令统一）：

| 退出码 | 常量 | 触发条件 |
|---:|---|---|
| `0` | `EXIT_OK` | 通过（`--fail-on-warn` 下也不存在 warning 升级问题） |
| `1` | `EXIT_VIOLATION` | 门禁/规则不通过（`error` 级 finding）或业务前置条件不满足 |
| `2` | `EXIT_ENV` | 环境/参数/版本锁错误：未知 flag、缺必需参数、Node < 20、`INSTALL-VERSION-LOCK`、`GATE-ENV-NO-DOCS`（如 0 受检文档/路径不存在）、`GATE-ENV-UNRECOGNIZED` |
| `3` | `EXIT_ACTION_REQUIRED` | 需要人工后续动作：升级未加 `-ApplyMigration`、`metrics` 基线哈希自校验失败（篡改）等 |

## 7. 隔离 Critic 评审与真人签发

只有这条链能把文档变成合法的 `status: effective`：

```bash
# 1. 生成隔离评审包（剥离作者自辩/自评节与 critic-exclude 块，绑定模拟送审状态哈希）
node docs/00-governance/scripts/sdlc-gate.cjs review-pack --file <文档> --mode independent --reviewer <独立模型/会话标识>

# 2. 独立 Critic（未参与本文档起草）只读 .sdlc/review-packs/ 下的评审包，独立判断后写 critic-result.json

# 3. 提交评审结果（Schema 校验 + 独立性校验 + 哈希校验 + 脚本重算结论 + 写 REVIEW 报告 + 回写目标评审绑定）
node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <文档> --report <critic-result.json>

# 4. 真人签发（.sdlc/owners.yaml 登记的非起草人）
node docs/00-governance/scripts/sdlc-gate.cjs approve --file <文档> --signer <姓名或id>
```

- 评审包默认落在 `<项目根>/.sdlc/review-packs/`（可用 `--out-dir` 指定）。送审文档与上游切片中的 `<!-- critic-exclude:start --> ... <!-- critic-exclude:end -->` 块、标题含“自检/自评/规范符合性”的整节与自辩引用块会被剥离（先剥自辩块再清 HTML 注释，防注释清理把剥离标记删掉造成泄露）。
- **Critic 输出 JSON（`critic-result.json`）必须严格符合 `REVIEW_RESULT_SCHEMA`（`additionalProperties: false`，多写顶层或 item 内额外字段也会拒绝）**：

  ```json
  {
    "review_id": "REVIEW-AUTH-20261224-001",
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
  - `evidence` 为数组，元素必填 `file`、`anchor`（且 `additionalProperties: false`，不加额外键）。可选填 `exception_ids`（`EX-YYYY-NNN` 格式）与 `verdict_summary`（`pass`/`fail`），但 **`verdict_summary` 自报值一律不作数**，由脚本从 `items` 重算。

- **脚本重算结论规则**（`computeVerdictFromItems`）：
  - 任一 `unknown`、任一 `P0` 的 `fail`、或任一缺少有效已批准 `exception_id` 的 `P1` `fail` → `verdict_summary = fail`、`review_decision = 不通过`。
  - 所有 `fail` 均为 P2 或带有效已批准例外的 P1（且无 unknown） → `verdict_summary = fail`、`review_decision = 有条件通过`。
  - 全 `pass` → `verdict_summary = pass`、`review_decision = 通过`。
  - 机器 lint 预检仍有 `error` 时，禁止提交 `通过` / `有条件通过` 结论。

- **`approve` 七步校验**（对应错误返回 `step` 字段）：定位与类型识别 → `kit-manifest.json` 版本锁（不一致 exit 2）→ 步骤 1 签字人在 `.sdlc/owners.yaml` 且非角色代号、非作者本人 → 步骤 3 评审证据（`review.report` 存在、是 `REVIEW` 类型、`review_mode = independent`、`review_decision` 为 `通过` 或 `有条件通过`、报告哈希未变且自身过门禁）→ 步骤 4 上游新鲜度（`UPSTREAM-STALE`：评审后上游实质变更必须重评）→ 步骤 5 开放问题诚实校验 → 步骤 6 SemVer 与正文哈希 → 步骤 7 全仓预检通过后原子写入 `status: effective` 与 `approval` 签名块并记审计日志。
- **防篡改与防漂移**：`effective` 后改正文/受管元数据，`GATE-EFFECTIVE-TAMPERED` 报错；`self-review` 报告仅作诚实记录，不能作为 `approve` 生效依据。

## 8. 上下文装配 `context build`

目的：不让 Agent 每次把 17 份规范 + 21 份模板全塞进提示词（既贵又稀释注意力），而是按技能职责精准装配：

- **P0 语义规则卡 100% 注入**：属于当前技能范围的 P0 语义规则卡不裁剪；机器 P0 规则给出 `rule_id` 索引与门禁命令（由确定性脚本执行拦截，不靠模型背规则）。
- **非 P0 按相关性打分与 token 预算裁剪**：默认预算 `1200` token（`--max-tokens N` 调整）；被裁掉的非 P0 卡片 ID 显式列在输出的 `omittedNonP0Ids` 中，可审计、不暗丢。
- **上游切片按需附带**：配合 `--feature FEAT-...` 或 `--task TASK-...` 抽取上游已生效文档的相关章节切片（而不是全文无差别灌入）；`--tags a,b` 可按标签聚焦（如 `--tags security`）。

## 9. 关键契约速记（避免踩 v1 旧习惯）

- **章节精确匹配**：受管类型 H2 必须与模板一致（如 FEAT：`1. 业务概述`、`2. 前置条件`、`3. 范围`、`4. 功能需求`、`5. 业务规则`、`6. 验收标准`、`7. 依赖关系`、`8. 开放问题`、`变更记录`；TASK 固定 10 个 H2 且无「例外登记」、无版本摘要行 `versionLabel: null`）。以 `contracts/docs/types.json` 或生成后的模板为准。
- **表头与占位**：禁全 `—` 假行；正文禁尖括号占位 `<...>`；BR 6 列 `编号|条件|结果|公式/精度/时区|正例|反例`（MOD §7 `rule-list`，**第 6 列是「反例」**）；AC 6 列 `编号|对应 FR|前提|操作|预期结果|类型`（FEAT §6 `acceptance`）；`open-questions` 固定 7 列 `序号|问题|需谁决策|期限|结论|状态|例外编号`。
- **角色不预置**：`builtinRoles` 为空，不写“超级管理员默认存在”；角色来自 `.sdlc/roles.yaml` ∪ MOD §5 ∪ MOD §11。
- **依赖只写正向**：FEAT §7 `dependency` 表列 `类型|对象|说明|若变更的影响`，禁止手工声明“被依赖/被依赖特性”反向边；反向索引用 `dependency-index --write` 生成。
- **追溯矩阵 16 列**：末列「证据」，锚点 `traceability-main`；追溯只认 frontmatter 与受管表格字段（正文叙述提到编号不算关系边），矩阵 17 项检查结论只能是「是/不适用」。
- **任务包切片一致**：`ctx` 行声明 == §2 `task-refs`「需读章节」选择器声明 == 生成快照章节集合（`TASK-SLICE-SET-MATCH`）；`§2 需读章节` 只写 `§7`、`§4, §6`、`7-9`、`全文` 等选择器，不写中文标题。切片哈希只校验被引用章节，上游未引用章节改动不误报；任务包文件哈希采用规范化哈希且手改检测剥离 `doc_sha256` 属性（上游 `in_review → effective` 正常签发翻转不会被误判为任务包手改）。
- **逃逸归因与 48h 回流**：CR/BUG 携带 `root_cause_stage`、`escaped_upstream_doc`、`should_gate_have_caught`（未关闭允许填 `待归因` 枚举值）；关闭时 `should_gate_have_caught` 为 `yes`/`semantic` 必须填 `gate_improvement_ref`（`yes`→新规则+变异测试 PR；`semantic`→新 Rubric+Golden Eval PR）。目标：上游根因缺陷确认后 48 小时内把教训固化成规则或语义评测资产。

## 10. 质量度量与“100 倍”宣称的诚实边界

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

## 11. 开发、测试与持续集成（维护者/贡献者）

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
- L1+L2+L3：3 个测试文件共 **58 个测试**全绿（`unit.test.mjs` 含 `L2-META` + 38 条规则正反例电池 + 1 项 `LINT-AC-TESTABLE` 中文定语搭配消歧回归测试，共 40 项子测试）。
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

## 12. 目录结构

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
├── <其余 15 个技能目录>/SKILL.md      # 共 16 个技能目录，全部由 CodeGen 生成，version: "2.0.0"，< 6KB
├── scripts/
│   ├── verify-kit.ps1                # kit 结构、数量、技能 frontmatter 与版本一致性检查
│   ├── verify-supply-chain.mjs       # 版本一致性、bundle 同步/外部依赖/隔离 AJV 实测、路径泄露、密钥与规则计数审计
│   └── test-pack.ps1                 # 18 组安装/升级/策略/包装/CLI/metrics 黑盒测试
├── evals/                            # Golden 数据集、双模式评测器、变异测试报告（详见 evals/README.md）
├── .github/workflows/ci.yml          # GitHub Actions Windows CI
├── .gitlab-ci.yml                    # GitLab CI（Windows Runner）
├── .gitattributes / .gitignore       # 统一 LF 换行、忽略 node_modules/dist/.sdlc-backup 等
├── install.ps1                       # 技能包安装器（-Target / -Check / -Force + 自动备份）
├── manifest.yaml                     # 技能清单与 pack/kit 版本
├── README.md / CONTRIBUTING.md / CHANGELOG.md
└── THIRD-PARTY-NOTICES.md / LICENSE
```
