---
name: sdlc-install
description: 负责 sdlc-skills 安装/升级检查与项目 kit 初始化、受控升级、备份和 v2.0 迁移。当用户要求安装/升级技能包、初始化项目模板门禁或迁移旧文档时触发；不写业务文档。
version: "3.0.0"
---

# SDLC 套件安装与迁移（sdlc-install）

> 契约生成 pack 3.0.0/kit 3.0.0/模板 v2.1；硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：初始化项目 kit（init）；升级 pack/kit 或处理版本锁 INSTALL-VERSION-LOCK；执行旧项目到 v2.0 契约的迁移。
- 不触发：起草 PRD/API 等业务规格（用 sdlc-to-*）；手改 status: effective 或代签（绝对禁止）。

## 2. 角色与上下游职责边界

- 主责：执行官方安装脚本、kit 初始化/预检/迁移并保护本地自定义配置
- 启动授权：仅 R10 可在新会话执行本技能；角色权限唯一事实源为 `contracts/roles/permissions.json`，越权由 `context build` 拒绝并零写盘。
- 上游：仓库 contracts/ 与 sdlc-install/assets/kit（kit 唯一事实源）
- 下游：全部 SDLC 技能（依赖安装后的版本锁与 bundle）
- 红线：绝不伪造 actors.yaml 姓名或代跑 approve；未确认迁移的破坏性升级不写盘（exit 3）
- 状态：只写 `draft`（`in_review` 由 `review-submit` 写入）；禁手写 `effective`、代签、改头部摘要行。

## 3. 上下文装配（唯一入口）

项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-install --role R10
```

- 安装升级以文件哈希、manifest 与脚本退出码为准，无需注入业务规则卡片；规范同步用 `sync-standards`（默认 dry-run，`--write` 才落盘且防缩水）。
- P0 全注入；非 P0 按相关性在 1200 token 内裁剪（`--max-tokens` 调，省略见 `omittedNonP0Ids`）。

**执行前门禁（任一不通过仅报阻断原因与待澄清问题，不写文件）**：
- **意图范围**：操作/目标/范围不明先只读排查，唯一可推断时列依据并**请用户确认后才写**；多候选或无法推断即停；**不明确不写文件**。
- **冲突阶段**：核对编号/路径/状态/归属与上游生效；已生效目标先判阶段（开发前/开发中/验收后），矛盾即停，不默认开发前；下游不改上游，变更走 CR。
- **规范上下文**：先读 `docs/standards/AGENTS.md` 与适用规范条款（本技能无内置 references 目录），确认初始化并核对上游；不足或上游未生效即停列缺口，**禁编造/推测**。

## 4. 产出契约与模板入口

- 不直接产出受管业务规格文档；评审报告由 `review-submit` 自动生成。角色登记：`.sdlc/roles.yaml`，签发人注册表：`.sdlc/actors.yaml`（严格模式唯一事实源；仅 legacy 兼容项目使用 `.sdlc/owners.yaml`）。

**硬约束要点**：
- 技能安装：`install.ps1`（`-Target` 指定目录、`-Check` 只读校验且目标缺失/为空按差异 exit 1、`-Force` 覆盖前备份到 `<Target>/.sdlc-backup/`）；各 SKILL.md version 须与 manifest.yaml 一致。
- kit 初始化：`install-kit.ps1 -Action init -ProjectRoot <根>`；仅 replace 类同名差异冲突未加 `-BackupConflicts` → exit 2 且零写入；managed 永远合并托管块保留本地内容，living 永不覆盖，seed 保留本地。
- kit 升级：`install-kit.ps1 -Action upgrade`。遇破坏性升级（主版本或 templateVersion 变化）未加 `-ApplyMigration` → 不写文件并 **exit 3**；加 `-ApplyMigration` 自动备份并跑 `migrate --write`。
- install-kit 退出码：0=成功且 lint 无 error；1=check 发现版本/replace 文件/managed 块漂移；2=环境错/未初始化/init 冲突；3=需后续动作（预检未迁移、迁移后仍有 lint error 或待真人重新签发）。
- `AGENTS.md` 只合并 `SDLC-KIT:MANAGED` 托管块，完整保留 `PROJECT:CUSTOM` 块与外部自定义；未改动的 obsolete kit 文件移入备份 `obsolete/`，本地改过的保留。
- 迁移诚实：`migrate` 幂等（二次 `--write` 零字节变化）；旧“已生效”无 v2 签发的文档退回 `in_review`，原签署存入 `legacy_review`（`legacy_unverified: true`），绝不伪造 approval。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
pwsh ./install.ps1 -Target <目标skills目录> -Check
pwsh <skills目录>/sdlc-install/scripts/install-kit.ps1 -Action check -ProjectRoot <项目根>
node docs/00-governance/scripts/sdlc-gate.cjs lint --repo-root <项目根>
```

- **退出码**：0 通过；1 规则违规；2 环境/参数/版本锁（`INSTALL-VERSION-LOCK` 升 kit）或未知参数；3 待后续动作（迁移确认等）。
- **执行后自检与规范 review（必做）**：跑完门禁，记录命令/退出码/证据等级（实测/推断/猜测）；对照开工前规范条款、模板与适用规范条款（本技能无内置 references）逐项判定「符合/不适用/存在例外」+条款号+证据；「必须」不符先修正，否则例外登记并停交接；未执行禁写通过。
- **改动清单与漂移检查（必做）**：列出新增/修改/删除文件及摘要，核对已落实、位置正确、无冲突/重复/遗漏，文档/脚本/版本/测试/引用一致；涉 Git/发布核对工作区/提交/远端；漂移如实说明并处理，未处理列待处理并停交接，**不得称已完成**。
- **交付**：状态动作、改动清单与漂移结论、自检退出码、评审要点、待确认项、下一步（独立评审→真人 `approve`）；不得改 `effective`/代签/改评审结论。

交付边界：

- 本技能交付辅助成果，移交对应规格技能或项目负责人；不得自行签发任何正式文档为已生效（签发一律由 .sdlc/actors.yaml 登记的 kind: human 真人在独立评审通过后执行 `approve --signature`）。
