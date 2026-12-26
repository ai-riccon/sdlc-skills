# AGENTS.md

本文件是 Agent 在本仓库工作的入口。规范以 `docs/standards/` 为准，检查逻辑以 `docs/00-governance/scripts/sdlc-gate.cjs` 与 `contracts/` 为准。

<!-- SDLC-KIT:MANAGED:BEGIN version="4.0.0" -->
## SDLC 门禁托管区（由 sdlc-kit 自动维护，禁止手改）

- 套件版本：pack 4.0.0 / kit 4.0.0 / 模板 v4.0
- 交付物：21 类文档模板位于 `docs/00-governance/templates/`（由 Codegen 生成，禁止手改）；文档默认存放在 `docs/` 内，与代码同版本管理。
- 工作顺序：先读模板、规范与契约 → 产出或修改文档与代码 → 运行正确性门禁 → 自动独立 Critic 只读审查 → 修复全部阻断问题并复检 → 交付。
- 任务起点：开发类任务以 TASK 任务包（`docs/tasks/` 下）为入口；编码前运行 `docpack verify`，严格按 `write_scope` 改动。
- 正确性门禁（在项目根执行；所有脚本由 Agent / skill 自动执行，人类只需触发 skill 并提供业务信息）：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs version
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <文档路径>
node docs/00-governance/scripts/sdlc-gate.cjs docpack build|refresh|verify --task <TASK编号>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root . [--junit <xml>]
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G0..G8 [--task <TASK编号>]
node docs/00-governance/scripts/sdlc-gate.cjs review pack --file <文档>
node docs/00-governance/scripts/sdlc-gate.cjs review submit --file <文档> --report <critic-report.json>
```

- 自动独立 Critic：每个技能对交付物或代码变更派生只读、全新上下文的 Critic 子会话，只审查正确性（内容、一致性、可测性、可追溯、安全、测试证据与代码缺陷），输出可操作 findings；阻断问题修复后复检。Critic 不修改文件。
- 原则：结果正确性优先；门禁或 Critic 报错必须修复，不得修改门禁、契约或模板生成物，不得跳过测试、伪造证据或删除失败用例。
- 禁止手改：`docs/00-governance/templates/`、`docs/00-governance/scripts/sdlc-gate.cjs`、`contracts/` 与 TASK §3 生成区（由 `docpack build` 写入）。
- 项目原则与安全红线登记在 `.sdlc/constitution.yaml`；禁止明文凭据与敏感数据入库。
- 文档头保留 `code`（适用类型）、`title`、`template_version` 与领域关联字段，不添加流程字段；未执行的检查不得写成通过。
<!-- SDLC-KIT:MANAGED:END -->

<!-- PROJECT:CUSTOM:BEGIN -->
项目自定义约定写在此处，升级 kit 永不触碰本区块。
<!-- PROJECT:CUSTOM:END -->
