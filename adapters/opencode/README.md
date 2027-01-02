# OpenCode 接入：执行期 Guard Hooks（首选）

> 读完能做什么：在 OpenCode V2（项目级 `.opencode/plugins/` 自动发现）接入 `sdlc-guard` 执行期护栏与权限 seed，理解其检测范围、策略配置、与 V1 的兼容方式，并知道如何实测验证。Claude Code hooks 作为后续可选适配，本轮未优先实现。

## 1. 定位与文件

`sdlc-skills` 把 **OpenCode 作为 hooks/执行期 guard 的首选接入宿主**（`sdlc-install` 的 kit 自带，无需手工复制）：

| kit 内路径 | 作用 | 安装/升级策略 |
| --- | --- | --- |
| `.opencode/plugins/sdlc-guard.js` | OpenCode 项目级 guard 插件，零第三方依赖（仅 `node:fs`/`node:path`） | kit `replace` 托管（`.opencode/plugins/`）：init 时创建（目标已有不同内容需 `-BackupConflicts`）；`upgrade` 覆盖更新并先备份到 `.sdlc-backup/` |
| `.opencode/opencode.json` | V2 配置：自动加载 `./plugins` + `permissions` 规则（敏感读取/受保护路径编辑；不配置 shell 规则，shell 护栏由插件钩子负责） | kit seed：仅缺失时创建；已存在则保留，不覆盖用户配置 |
| `.sdlc/guard-policy.json` | guard 扩展策略（默认开启，最小空策略） | kit seed：仅缺失时创建；首次安装后归项目所有，升级不覆盖 |

在已安装 kit 的业务项目中，`.opencode/opencode.json` 通过 `"plugins": ["./plugins"]` 显式列出同目录下的 `plugins/`，与 V2 的自动发现形成双保险；相对路径以 `.opencode/opencode.json` 所在目录为基准（若把配置放到项目根 `opencode.json`，对应写法为 `"./.opencode/plugins"`）。

升级传播：插件修复通过 kit `replace` 策略随 `install-kit.ps1 -Action upgrade` 传播（覆盖前备份旧插件）；权限 seed `.opencode/opencode.json` 与策略 seed `.sdlc/guard-policy.json` 不会被覆盖，已有项目采用新权限规则需人工合并，策略扩展由项目自行维护。

## 2. 插件接口与加载方式

OpenCode V2 插件文档：<https://opencode.ai/docs/build/plugins/server>；权限配置：<https://opencode.ai/docs/permissions>。

- **V2 主路径（默认导出 `id` + `setup(ctx)`）**：OpenCode 从 `.opencode/plugins/` 自动发现直接 `.js/.ts` 文件并调用 `setup(ctx)`。插件不 `import @opencode/plugin`，直接默认导出对象以兼容本地运行环境：
  - `ctx.tool.hook("execute.before", (event) => { ... })`：检查 `read`/`write`/`edit`/`patch`/`glob`/`grep` 工具调用（兼容 `filePath`/`path`、`oldString`/`old_string`、`newString`/`new_string`、`patchText`/`patch` 等参数键）；违规时 `throw new Error(reason)` 阻断，原因包含 `[规则编号]` 与“修复方法”。
  - `ctx.shell.hook("create.before", (event) => { ... })`：检查 `event.command`/`event.cwd` 危险命令、敏感读取、受保护路径写入与项目外写入；违规同样 `throw Error`。
  - `ctx.permission.hook("evaluate", (event) => { ... })`（宿主/版本提供时注册）：对 `read`/`edit`/`shell` 资源复核，命中时设置 `event.effect = "deny"` 与 `event.message`，作为配置权限规则之外的第二道防线。
  - 插件不写日志/证据/临时文件，除只读检查项目状态（`.sdlc/active-task.json`、计划、TASK、策略）外无副作用。
- **V1 兜底（`async server(input)`）**：同一默认导出保留 `server()`，返回 `{ "tool.execute.before": async (hookInput, output) => ... }`，兼容旧版 OpenCode（V1 调用 `server()` 并忽略 `setup()`）。V1 的 `output.args` 与 `hookInput` 参数形态均已兼容（含 `bash`/`shell` 工具的 `command`）。注意 V1 权限字段/动作名与 V2 不同（V1 使用 `permission`/`bash` 等），`.opencode/opencode.json` 的 `permissions` 规则仅 V2 生效；V1 主要由插件 hooks 防护。
- **调用入口**：默认导出 `id: "sdlc.guard"`；命名导出 `createGuard(rootDir)`、`checkToolCall(...)`、`checkShellCommand(rootDir, command, cwd)`、`isSensitivePath(path)` 便于单测与集成。

## 3. Guard 行为清单

无 `.sdlc/active-task.json` 时只启用全局规则（不误伤需求/设计/任务拆解等文档编辑）；只有实现阶段写入 active-task 后才启用动态写域与 bugfix 规则。

| 规则 | 触发条件 | 结果/修复提示 |
| --- | --- | --- |
| 受保护路径（写） | `write`/`edit`/`patch` 目标为 `docs/00-governance/templates/`、`docs/00-governance/scripts/`、`contracts/`、`.sdlc/reviews/`、`.sdlc/evidence/`、`docs/.archive/` | 拒绝；`read` 允许；提示由 kit 受控升级或门禁/审查命令生成；定稿文档归档改用 `node docs/00-governance/scripts/sdlc-gate.cjs archive --file <原文档路径> [--date YYYYMMDD]`（受控命令放行，不放开直接写入） |
| 敏感文件 | `read`/`edit`/`write`/`patch`/`glob`/`grep` 命中 `.env`、`.env.*`（`.env.example` 除外）、`secrets/**`、`*.pem`/`*.key`/`*.p12`/`*.pfx` 等、`.npmrc`、`.aws/**`、`.ssh/**` 等；支持相对/绝对路径、Windows 反斜杠规范化、大小写不敏感 | 拒绝；读取 `.env.example` 允许 |
| TASK 生成区 | `write`/`edit`/`patch` 目标为 `docs/tasks/**` 下带 frontmatter `code: TASK-`（或 active task 指向）的 TASK Markdown，且新内容/编辑/补丁改动 `<!-- SDLC:GENERATED:BEGIN --> ... <!-- SDLC:GENERATED:END -->` 区域 | 拒绝；保留其他章节正常编辑；提示用 `node docs/00-governance/scripts/sdlc-gate.cjs docpack refresh --task <TASK>` / `docpack build` |
| 活动任务写域 | `.sdlc/active-task.json` 存在时，`write`/`edit`/`patch` 目标必须被计划 `files`（缺失时默认 `.sdlc/plans/<task>.json`）、计划 `new_test_files`、TASK frontmatter `write_scope`/`doc_scope` 或允许的 `.sdlc/plans/`、`.sdlc/grilling/`、`.sdlc/triage/`（及全局未拦的受控目录）覆盖 | 越界拒绝；`active-task.json` 运行期禁止改写；写入项目根之外的路径拒绝 |
| bugfix 测试保护 | 活动计划 `mode === "bugfix"`，目标匹配 `**/test/**`、`**/tests/**`、`**/__tests__/**`、`*.test.*`、`*.spec.*` | 已存在测试文件一律拒绝；仅允许计划 `new_test_files` 中列出且当前不存在的新测试文件创建（`write` 或 `patch` Add File） |
| Shell 危险命令 | `git push --force*` / `git push -f`、`git reset --hard`、`git clean -f*`、`rm -rf /` / `rm -rf /*`、`DROP DATABASE` / `DROP TABLE`、`truncate -s 0`、嵌套 `bash -c` / `pwsh -Command` 等 | 拒绝；常规 `git status/diff/add/commit`、`node docs/00-governance/scripts/sdlc-gate.cjs ...`、`npm test`、`pwsh -File ...` 允许 |
| Shell 敏感/受保护写入 | `cat`/`type`/`Get-Content` 等访问 `.env`、`secrets`、证书密钥；重定向/拷贝/`Set-Content`/`Out-File`/Node 写 API 等改写受保护路径或既有 TASK 文档。Node 写 API 仅检查目标参数（`writeFileSync(target, ...)`、`createWriteStream(target)`、`unlinkSync(target)`/`rmSync(target)`；`copyFileSync(src, dst)`/`renameSync(src, dst)` 检查第 2 参数），读取/执行路径（如 `execFileSync(..., [sdlc-gate.cjs, ...])`）不作为写入目标 | 拒绝（简单命令启发式，非完整 shell 沙箱） |
| Shell 项目外写入 | shell 重定向、`Set-Content`/`Out-File`/`New-Item`/`cp`/`mv` 或 Node 写 API 目标在项目根目录之外（且不在 `allowedExternalWriteRoots` 白名单内） | 拒绝（`GUARD-SHELL-EXTERNAL-WRITE`）；审查包/报告等临时文件写入项目内 `.sdlc/review-packs/`（允许）；确需外部目录时由项目在 `.sdlc/guard-policy.json` 显式配置白名单 |
| Shell 目录创建例外 | `mkdir`/`md`/`New-Item -ItemType Directory`（以及 `node -e fs.mkdirSync`/`fs.mkdir`）目标为 `.sdlc/evidence` 或其子目录 | 放行（Node 内置 JUnit reporter 等需先建证据目录）；`.sdlc/evidence` 下文件写入仍拒绝（`Set-Content`/`Out-File`/重定向/`writeFileSync` 等），`rm` 删除、`New-Item -ItemType File` 以及其他受保护路径（contracts/templates/scripts/reviews 等）的目录创建/写入仍拒绝；证据文件由测试命令/门禁生成 |
| 任意写入路径兜底 | `write`/`edit`/`patch` 目标在项目根目录之外 | 拒绝外部写入（`GUARD-EXTERNAL-WRITE`）；`allowedExternalWriteRoots` 显式白名单目录除外；`read` 仅在敏感时拒绝 |
| 权限 hook 复核 | `ctx.permission.hook("evaluate")` 可用时，对 `read`/`edit`/`shell` 资源复用上述判定（`edit` 无内容，仅检查路径/写域/bugfix 规则） | 命中时置 `effect="deny"` + `message`，不覆盖配置中已有的 `deny` |

## 4. 策略配置 `.sdlc/guard-policy.json`

默认策略（kit seed）：

```json
{
  "schema_version": 1,
  "enabled": true,
  "extraDenyPaths": [],
  "extraDenyShell": [],
  "allowedExternalWriteRoots": []
}
```

- `extraDenyPaths`：字符串数组，项目相对 glob/路径；扩展受保护写入路径（`read` 仍允许，除非同时命中敏感规则）；按 glob 语义（`*` 不跨目录，`**` 跨目录）。例如 `["generated/**", "**/*.secret.md"]`。
- `extraDenyShell`：字符串或 `{ "pattern": "...", "reason": "..." }` 数组，按不区分大小写的正则匹配 shell 命令文本；例如 `["curl .*evil\\.example"]`。非法正则会被忽略，不影响默认红线。
- `allowedExternalWriteRoots`：绝对目录路径数组（默认空，即禁止一切项目外写入）；命中目录前缀的外部写入对工具与 shell 同时放行（相对路径/非法项忽略）。项目内临时产物优先使用 `.sdlc/review-packs/`，不要为普通审查开放外部目录。
- `enabled: false` 或 `disabled: true`：**仅用于紧急排障**，会关闭插件所有 hooks（包括核心红线）；默认必须保持开启。即使显式关闭，`.opencode/opencode.json` 的 read/edit 路径权限仍有效，但 shell 护栏会随插件关闭，需人工避免高风险命令。
- 策略文件缺失或 JSON 非法时回退为默认策略且保持开启（fail-safe）；插件不使用策略做任何写盘操作。

## 5. OpenCode 权限 seed（`.opencode/opencode.json`）

- `"$schema": "https://opencode.ai/config.json"`，`"plugins": ["./plugins"]`。
- V2 `permissions` 为有序数组（最后匹配生效）：
  1. 首条 `{ "action": "*", "resource": "*", "effect": "allow" }` 默认放行；
  2. `read`/`edit` 拒绝 `.env*`、`secrets`、`*.pem/*.key/*.p12/*.pfx`、`.npmrc`、`.aws`、`.ssh` 等；
  3. `edit` 拒绝受保护路径（templates/scripts/contracts/reviews/evidence/archive）；
  4. 末尾 `.env.example` 的 `read`/`edit` 放行规则覆盖前面的通配 deny。
- **不配置任何 `{"action":"shell",...}` 规则**：OpenCode 的 portable shell scanner 在存在 shell deny 规则时，会对复杂但合法的命令（如含内联 Node 正则/引号的 `node -e ...` 验收脚本）fail-closed 报 `Portable shell scanner cannot analyze command: invalid-structure...`；因此 shell 危险命令/敏感读取/受保护写入统一由 `sdlc-guard` 插件的 `ctx.shell.hook("create.before")`（及可用时的 permission evaluate hook）确定性检查。权限 seed 只负责 `read`/`edit` 的敏感与受保护路径，避免权限层重复 shell deny 阻断合法复杂命令。
- 不阻止正常编辑文档/代码、运行 `node`/`pwsh` 门禁与测试；`external_directory` 未强制收紧（权限默认允许，可由项目自定）。
- seed 只用于新项目 init 或升级时缺失补齐：**已有 `.opencode/opencode.json` 会保留**，不会被覆盖（kit seed 策略）；如需采用 seed，请人工合并权限规则。

## 6. Active Task 与文档 seed

- 约定见 `docs/00-governance/plans/README.md`（kit 安装后）：计划 `.sdlc/plans/<TASK>.json`（task-plan/v1）由 `sdlc-implement` 在实现前与人类确认；`sdlc-implement` 开始任务时写 `.sdlc/active-task.json`（`{ "task": "TASK-...", "plan": ".sdlc/plans/TASK-....json" }`，`plan` 可省略），完成/失败后清理。
- 单工作区单 active-task：guard 写域检查与 G5 证据均锚定当前工作区的 `.sdlc/active-task.json` 与当前 git diff；**同一工作区不得同时运行多个并行 TASK**。并行任务须按 `task-order` 串行执行（每任务验收提交后再开始下一个），或为每个并行 TASK 创建独立 git worktree + 新会话（各自独立 active-task/plan/写域/JUnit）；合并后由协调者统一更新共享 `task-list.md`。禁止在单一工作区同时写共享 `task-list.md`/`active-task.json` 或交叉写入其他任务的证据文件。
- 计划声明的 JUnit 证据：每个 TASK 在计划 `verification[].evidence` 声明自己的 XML 路径（如 `.sdlc/evidence/TASK-AUTH-02-01-junit.xml`）；运行 Node 内置 JUnit reporter 前先创建 `.sdlc/evidence` 目录（PowerShell `New-Item -ItemType Directory -Force .sdlc/evidence` / shell `mkdir -p .sdlc/evidence` / 测试脚本 `fs.mkdirSync`）。G5 仅绑定计划声明的 XML，无 XML 声明时才回退扫描 `.sdlc/evidence/*.xml`；计划声明的 XML 缺失会被 G5 阻断。
- 任务/维护 seed：`docs/00-governance/seed/`（intent、scan-triage、外部工单 source of truth 链接约定）；CI seed：`.github/workflows/sdlc-gate.yml` 与仓库内 `adapters/ci/gitlab-sdlc-gate.example.yml`。

## 7. 实测验证

在 `sdlc-skills` 仓库：

```powershell
node --test tools/gate/test/opencode-guard.test.mjs
```

测试覆盖：模拟 V2 `tool.hook("execute.before")` / `shell.hook("create.before")` / `permission.hook("evaluate")` 正负例、V1 `server()` 兜底、受保护路径/敏感文件/TASK 生成区/active-task 越界/bugfix 新老测试/危险与常规 shell（含写 API 目标参数解析：允许 `execFileSync` 读取门禁脚本 + 写 `.sdlc/review-packs`，拒绝直接写受保护路径与项目外写入；允许创建 `.sdlc/evidence` 目录，拒绝写入/删除该目录文件与其他受保护路径目录创建）/策略扩展开关（`extraDenyPaths`/`extraDenyShell`/`allowedExternalWriteRoots`）、`.opencode/opencode.json` 可 `JSON.parse` 及规则匹配、插件零外部 import、`install-kit.ps1 -Action init` 带入 seed 且保留已有 `opencode.json`、`upgrade` 恢复被篡改插件且保留权限/策略本地内容。

在业务项目（已 `install-kit.ps1 -Action init`）：

```powershell
# 确认项目级插件被发现/加载（OpenCode v2.6.7 实测应列出 sdlc.guard local）
opencode plugin list

# 确认权限配置可被 OpenCode 读取（无 schema/JSON 报错；同时可 JSON.parse 检查）
opencode debug config | Select-String -Pattern 'permissions' -Context 0,2
node -e "JSON.parse(require('fs').readFileSync('.opencode/opencode.json','utf8')); console.log('opencode.json OK')"

# 手工行为验证（在新 OpenCode 会话中由模型尝试，预期被阻断且返回含“修复方法”的原因）：
#   read .env                              -> 拒绝（敏感文件）
#   write contracts/rules.json             -> 拒绝（受保护路径；即使无 active-task）
#   edit TASK 文档生成区行                  -> 拒绝（提示 docpack refresh）
#   shell: git push --force origin main    -> 拒绝（危险命令）
#   shell: node docs/00-governance/scripts/sdlc-gate.cjs lint --repo-root . -> 允许
```

- 当前实测环境：OpenCode v2.6.7（V2 插件接口、`.opencode/opencode.json` 的 `plugins`/`permissions`）。不同 V1/V2 版本字段可能有差异，以宿主版本文档为准；Claude Code hooks 适配留待后续可选实现，核心门禁与技能不依赖任何宿主 hooks 即可运行。
