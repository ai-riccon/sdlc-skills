---
name: sdlc-install
description: 负责 sdlc-skills 安装、升级检查与项目 kit 初始化、受控升级、备份和自定义扩展预留。当用户要求安装/升级技能包、初始化项目模板与门禁或检查 kit 一致性时触发；不写业务文档。
version: "4.0.0"
---

# SDLC 套件安装与项目初始化（sdlc-install）

> pack 4.0.0 / kit 4.0.0 / 模板 v4.0；契约单一事实源 `contracts/`，门禁入口 `node docs/00-governance/scripts/sdlc-gate.cjs`。

## 1. 触发与不触发边界

- 触发：初始化项目 kit（init）；升级技能包或 kit、核对版本一致性；检查 kit 漂移与冲突备份处理。
- 不触发：起草 PRD/API 等业务规格（用 sdlc-to-*）；手改门禁脚本或生成模板绕过检查。
- 触发者：任何人或 Agent 在需要时直接触发本 skill，无需授权或额外配置。

## 2. 输入、交付物与模板入口

- 输入：sdlc-skills 技能包目录、目标项目根目录与项目既有 kit 配置。
- 交付物：安装/升级后的 kit（模板、规范、契约副本、门禁脚本）、项目基础配置（如 .sdlc/constitution.yaml）与版本/校验结果。
- 模板入口：本 skill 不直接产出受管文档；涉及受管文档时使用对应领域技能的模板。
- 契约与规范入口：`contracts/docs/types.json`、`contracts/docs/section-specs.json`、`contracts/conventions/id-patterns.json`、`contracts/api/contract.json`、`contracts/db/database.json`、`contracts/uiux/states.json`、`contracts/security/p0-overrides.json`、`contracts/security/secrets.json`、`contracts/grilling/questions.json`、`docs/standards/`（按领域）。

**安装与升级约束**：
- 本 skill 直接使用 node / pwsh 执行安装与升级脚本，不要求用户手动复制文件或逐步执行中间命令。
- 技能安装：`pwsh ./install.ps1 -Target <技能目录> [-Check]`；省略 `-Check` 才写入，覆盖前由脚本按策略备份。
- kit 初始化/升级：`pwsh <技能目录>/sdlc-install/scripts/install-kit.ps1 -Action init|upgrade|check -ProjectRoot <项目根>`；升级保留项目活文档与自定义区，冲突按脚本备份策略处理。
- 版本事实源：`contracts/meta.json`、`manifest.yaml`、`sdlc-install/assets/kit-policy.json` 与 kit 契约副本保持一致（4.0.0 / v4.0）；init/升级后运行版本、kit 一致性与 G0 阶段门禁校验。
- 初始化后尚无受管文档时 `lint --repo-root .` 返回 exit 2 `GATE-ENV-NO-DOCS` 属预期，待首个受管文档后生效。
- init/升级完成后的必做门禁：`stage-check --phase G0` 必须真实执行并交付退出码与证据（G0 退出技能为本 skill）；升级后还须运行受影响文档的 lint 校验。

## 3. 工作方式

1. 人类负责触发本 skill、提供业务信息与确认决策；本 skill 直接用 `node` / `pwsh` 执行脚本、门禁与修复循环。
2. 编写或修改前核对上游、模板与契约；禁止编造编号、引用、测试结果或证据；不明确处向用户确认或记入开放问题。
3. 产出或修改后运行正确性门禁与独立 Critic 命令（按需选择，均记录真实退出码）：

```bash
pwsh ./install.ps1 -Target <目标技能目录> -Check
pwsh <技能目录>/sdlc-install/scripts/install-kit.ps1 -Action check -ProjectRoot <项目根>
node docs/00-governance/scripts/sdlc-gate.cjs version
node docs/00-governance/scripts/sdlc-gate.cjs lint --repo-root <项目根>
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G0
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <交付物路径> --json
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <交付物路径> --report <critic-report.json>
```

- 门禁说明：本技能不直接产出受管文档；无受管交付物时 review 命令不适用。
- 自动独立 Critic（单轮）：用 `review pack --file <交付物路径> --json` 取 target_hash/6 维度/内容，交只读、新上下文 Critic 子会话按 `contracts/review/review.json` 输出 `critic-report/v1` JSON（findings 含 severity/summary/evidence/suggestion），只报正确性问题，不逐字挑剔；再 `review submit --file <交付物路径> --report <critic-report.json>` 校验并记录 `.sdlc/reviews/<hash16>.json`。
- 阻断（blocker/major）必须修复，修复后重新 pack+submit 验证（可对原 findings 做 1 次针对性复检）；无阻断直接通过；每个交付物最多 1 轮独立 Critic（+至多 1 次复检），禁止无上限新开轮次；G5 `stage-check` 需 DELIVERY 的 `.sdlc/reviews` 通过记录，文档类交付物同样走该流程留证。
- 质量优先：门禁或 Critic 报错必须修复；不得修改门禁、契约、模板生成物、删除失败测试或伪造证据。

## 4. 交付与自检

- 交付内容：改动与摘要、已执行命令及退出码、证据路径与证据等级（实测 / 静态核验 / 未验证）、遗留问题与下一步。
- 未实际执行的检查不得写为通过；不得宣称流程性签发或流程已完成；模板与契约生成物不得手改。
- 全部阻断问题修复并复检通过后再结束；无法完成时如实报告阻断原因、未覆盖范围与所需信息。
