---
name: sdlc-install
description: 初始化或升级项目中的 SDLC 文档 kit（AGENTS.md、docs/ 骨架、治理文件、21 份模板、7 个脚本、17 份规范 + AGENTS.md 索引），检查 kit 版本与本地改动，维护 docs/00-governance/kit-manifest.json。当用户要求初始化研发文档体系、升级模板/规范/脚本、检查文档 kit 是否最新时使用。
---

# sdlc-install（R10 项目负责人）

本技能只做一件事：把技能包内的项目 kit 安装到项目，或按版本升级/检查。**只操作 kit 文件**（模板、脚本、规范、骨架与 seed 文件）；不写业务文档，不改任何文档状态。seed 冲突时**不得擅自覆盖**：Agent 生成冲突差异与建议合并稿供 R10 确认签字。项目初始化后，seed 治理文件（如 `docs/README.md`、`ownership-matrix.md`、`ssot-rules.md`、`AGENTS.md`）由 R10 维护：`sdlc-governance` 只做其职责内的治理文档修改（如 `docs/README.md` §3），与本技能的升级冲突由 Agent 生成差异与建议合并稿、R10 确认签字后合并；升级不会覆盖已被修改的 seed 文件。

## 执行前门禁（每次必做，缺一不可）

1. **意图、任务与范围**：从用户 prompt 判断动作与项目根目录：
   - 用户说“初始化 / 首次接入 / 生成 docs 骨架” → `init`
   - 用户说“升级 / 更新模板、规范、脚本” → `upgrade`
   - 用户说“检查 / 是否最新 / 比对差异” → `check`
   若 prompt 未明确项目根目录，检查当前目录是否存在 `AGENTS.md` 或 `docs/`，或是否为空仓库；可唯一推断时列出依据并**请用户确认后再执行**；无法判断立即停止询问。**意图或范围不明确时不得运行写操作。**
2. **冲突检查**：目标已有 `docs/00-governance/kit-manifest.json` 时，`init` 即为冲突，应停止并提示改用 `check`/`upgrade`；用户明确要求对已有项目做初始化时，先说明冲突并征得确认。`init` 发现同名文件内容不同时脚本会退出 2 并列出清单，**必须把冲突清单交给用户确认**，用户同意后才可加 `-BackupConflicts` 重跑。
3. **上下文充分性**：开始前读取技能包 kit 内的 `docs/standards/AGENTS.md` 第二、三节与《Agent 协作与使用规约》（`docs/standards/agent-collaboration-guideline.md`）第 2–5 章与附录 B，以及 kit 内 `docs/standards/document-knowledge-management-standard.md` 的文档/模板管理相关章节（只读触发章节，不整篇加载；目标项目未初始化时以 kit 快照为准）；确认技能目录下 `scripts/install-kit.ps1`、`assets/kit/`、`assets/kit-policy.json` 存在，项目根目录存在；缺任一项立即停止报告，不手工伪造 kit 文件。

任一不通过：只输出阻断原因与澄清问题，不写文件。

## 执行

脚本位于本技能目录下的 `scripts/install-kit.ps1`（执行时用技能目录绝对路径替换 `<skill_dir>`）。统一使用 PowerShell 7：

```powershell
# 检查（只读）
pwsh <skill_dir>/scripts/install-kit.ps1 -Action check -ProjectRoot <项目根>

# 初始化
pwsh <skill_dir>/scripts/install-kit.ps1 -Action init -ProjectRoot <项目根>
# 若因同名冲突被阻止（退出码 2），向用户列出冲突，确认后才加：
pwsh <skill_dir>/scripts/install-kit.ps1 -Action init -ProjectRoot <项目根> -BackupConflicts

# 升级
pwsh <skill_dir>/scripts/install-kit.ps1 -Action upgrade -ProjectRoot <项目根>
```

策略（由脚本按 `assets/kit-policy.json` 执行，不得手工绕过）：

| 策略 | 文件 | 行为 |
|---|---|---|
| replace | `docs/00-governance/templates/`、`docs/00-governance/scripts/`、`docs/standards/` | kit 升级时整体更新；覆盖前备份到 `.sdlc-backup/<时间>/` |
| seed | `AGENTS.md`、`README.md`、`docs/README.md`、`ownership-matrix.md`、`ssot-rules.md`、`examples/`、`.gitkeep`/`.gitignore` 等 | 安装后未改过（哈希与清单一致）才自动更新；改过则保留并列为冲突 |
| living | `docs/00-governance/traceability-matrix.md`、`docs/00-governance/design-decisions.md` | 只初始化，升级时永不覆盖 |

## 执行后自检（review，必须执行）

1. 运行 `pwsh <skill_dir>/scripts/install-kit.ps1 -Action check -ProjectRoot <项目根>`，核对 kit 版本与 `kit-manifest.json` 一致、备份/冲突清单与实际结果一致、只改动 kit 文件、未修改任何业务文档或文档状态。自检结论必须附实际命令、退出码与文件证据；未执行项如实标“未执行”，不得写成通过（《Agent 协作与使用规约》5.7）。
2. **改动清单与漂移检查（必须执行）**：按《Agent 协作与使用规约》5.5 列出本次新增/修改/删除的文件（路径与变更摘要），核对每项改动已实际落实、位置正确、无冲突/重复/遗漏，相关文档、脚本、版本号、测试与引用一致；涉及版本库或发布时核对 Git 工作区、提交与远端状态（如适用）。发现漂移或未同步项须如实说明并处理，无法处理时列为待处理并停止交接，不得声称已完成。
3. **规范符合性 review（必须执行）**：以本次开始前读取的 kit 规范条款与 `assets/kit-policy.json` 策略为核对依据，对本次执行结果逐项给出「符合 / 不适用 / 存在例外」并附条款编号与证据（命令退出码、文件/章节、核对结果、证据等级：实测/推断/猜测）；「必须」级条款不符须先修正，无法修正则停止交接；未执行项不得写成通过（《Agent 协作与使用规约》5.7）；自检不替代人工评审，不代签、不改状态。

## 输出与交接

执行后向用户报告：

1. 动作与结果（kit 版本，`check` 给出版本是否一致及差异分类；`init`/`upgrade` 给出新建/更新/保留/冲突数量）。
2. 备份位置（若有）。
3. 冲突清单（若有）；对每个 seed 冲突，Agent 生成三方差异与建议合并稿（保留项目本地有效改动 + kit 新内容）供 R10 确认签字，不替用户决定合并、不擅自覆盖；`docs/README.md` §3 之后仅由 `sdlc-governance` 维护。
4. 若脚本非预期失败（退出码非 0 且非预期冲突），报告真实错误与备份位置，不重复盲目执行；按 `.sdlc-backup/<时间>/` 由 R10 核对后决定恢复或重试。
5. 提醒：`README.md` 中项目负责人、本地启动命令等 `___` 由 R10 补齐；初始化完成后按角色使用对应 `sdlc-to-*` 技能。
6. 新增/修改/删除文件清单（路径与变更摘要）与落实/漂移检查结论（核对 kit 版本、文件哈希与 Git 工作区/远端状态，如适用）。

Agent 不得把任何文档状态改为“已生效/已废弃”，不得删除文档；kit 升级不修改活文档内容，不修改业务文档或外部平台登记。