---
name: sdlc-install
description: 负责 sdlc-skills 安装/升级检查与项目 kit 初始化、受控升级、备份和 v2.0 迁移。当用户要求安装/升级技能包、初始化项目模板门禁或迁移旧文档时触发；不写业务文档。
version: "2.0.0"
---

# SDLC 套件安装与迁移（sdlc-install）

> 契约生成（pack 2.0.0 / kit 2.0.0 / 模板 v2.0），硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：
  - 初始化项目 kit（init）
  - 升级 pack/kit 或处理版本锁 INSTALL-VERSION-LOCK
  - 执行旧项目到 v2.0 契约的迁移
- 不触发：
  - 起草 PRD/API 等业务规格（用 sdlc-to-*）
  - 手改 status: effective 或代签（绝对禁止）

## 2. 角色与上下游职责边界

| 维度 | 边界约定 |
|---|---|
| 主责 | 执行官方安装脚本、kit 初始化/预检/迁移并保护本地自定义配置 |
| 上游（只读） | 仓库 contracts/ 与 sdlc-install/assets/kit（kit 唯一事实源） |
| 下游接收 | 全部 SDLC 技能（依赖安装后的版本锁与 bundle） |
| 权限红线 | 绝不伪造 owners.yaml 姓名或代跑 approve；未确认迁移的破坏性升级不写盘（exit 3） |
| 状态纪律 | 只写 `draft`/`in_review`；禁手写 `effective`，禁代填评审或签发人。 |

## 3. 上下文装配（唯一入口）

在目标项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-install
```

- 安装升级以文件哈希、manifest 与脚本退出码为准，无需注入业务规则卡片。
- 规范同步用 `sync-standards`（默认 dry-run，`--write` 才落盘且防缩水）。
- 执行前门禁：先读 `docs/standards/AGENTS.md` 与 `agent-collaboration-guideline.md` 明确适用规范；意图、上下文边界或规则冲突不清时停止并上报，不自行豁免。
- P0 上下文覆盖 100%（P0 语义卡全注入，机器 P0 给索引由门禁拦截）；非 P0 按技能相关性打分与预算（默认 1200 token，`--max-tokens` 可调）裁剪，省略 ID 见 `omittedNonP0Ids`。

## 4. 产出契约与模板入口

- 不直接产出受管业务规格文档；评审报告由 `review-submit` 自动生成。角色登记：`.sdlc/roles.yaml`，签发白名单：`.sdlc/owners.yaml`。

**硬约束要点**：
- 技能安装：`install.ps1`（`-Target` 指定目录、`-Check` 只读校验、`-Force` 覆盖前备份到 `<Target>/.sdlc-backup/`）；强制校验各 SKILL.md version 与 manifest.yaml 一致。
- kit 初始化：`install-kit.ps1 -Action init -ProjectRoot <根>`；同名不同内容未加 `-BackupConflicts` → exit 2 且零写入。
- kit 升级：`install-kit.ps1 -Action upgrade`。遇破坏性升级（主版本或 templateVersion 变化）未加 `-ApplyMigration` → 不写文件并 **exit 3**；加 `-ApplyMigration` 自动备份并跑 `migrate --write`。
- install-kit 退出码：0=成功且 lint 无 error；1=check 发现版本/replace 文件/managed 块漂移；2=环境错/未初始化/init 冲突；3=需后续动作（预检未迁移、迁移后仍有 lint error 或待真人重新签发）。
- `AGENTS.md` 只合并 `SDLC-KIT:MANAGED` 托管块，完整保留 `PROJECT:CUSTOM` 块与用户外部自定义；`living`（追溯矩阵、设计决策、error-codes.yaml）永不覆盖；未改动的 obsolete kit 文件移入备份 `obsolete/`，本地改过的保留。
- 迁移诚实：`migrate` 幂等（二次 `--write` 零字节变化）；旧“已生效”无 v2 签发的文档退回 `in_review`，原签署存入 `legacy_review`（`legacy_unverified: true`），绝不伪造 approval。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
pwsh ./install.ps1 -Target <目标skills目录> -Check
pwsh <skills目录>/sdlc-install/scripts/install-kit.ps1 -Action check -ProjectRoot <项目根>
node docs/00-governance/scripts/sdlc-gate.cjs lint --repo-root <项目根>
```

- **退出码**：0=通过；1=违规（按 `rule_id` 修复）；2=环境/参数错（0 文档、未初始化 kit、未知参数、Node<20）；3=需后续动作（升级未迁移、基线被篡改）。
- **版本锁**：`lint` 校验 `kit-manifest.json` 与门禁版本一致，不一致报 `INSTALL-VERSION-LOCK`（exit 2），须先升级 kit。
- **规范符合性 review（必须执行）**：逐项核对适用规范，证据等级：实测/推断/猜测（未执行不得写通过）。
- **改动清单与漂移检查（必须执行）**：输出与交接须列出新增/修改/删除文件清单，核对改动落实且无漂移、引用与 Git 状态一致。

交付边界：

- 本技能交付辅助成果，移交对应规格技能或项目负责人；不得自行签发任何正式文档为已生效（签发一律由 .sdlc/owners.yaml 登记真人在独立评审通过后执行 `approve`）。
