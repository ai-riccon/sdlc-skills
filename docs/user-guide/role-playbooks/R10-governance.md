# R10 治理负责人角色手册

> **谁该读**：R10 本人，以及需要例外、审计与度量支持的 R1–R9。
> **读完能做什么**：维护治理契约、签批紧急例外并生成补偿评审、主持 G0 与 G8、给出度量与审计结论。
> **下一步**：命令细节见 [cli-reference.md](../cli-reference.md)；评审与签发边界见 [adoption-boundaries.md](../adoption-boundaries.md) §6。

## 可启动 skill

本角色只允许启动下列技能；清单由 `contracts/roles/permissions.json` 派生，禁止手改。

`sdlc-governance`、`sdlc-install`、`sdlc-grilling`、`sdlc-change-request`、`sdlc-to-release`（仅 `--output iter`）。

## 可起草与签发

结论：R10 起草 GOVERNANCE、ITER、CR，签发 ITER，并按契约 `signer_for` 兜底签发其他类型；兜底仍须满足非作者分离。

| 动作 | 范围 |
|---|---|
| 可起草 | GOVERNANCE、ITER、CR |
| 可签发 | ITER（仅 R10）；PRD、MOD、FEAT、TD、ADR、API、DB、UIUX、TASK、TP、TR、RELEASE、RUNBOOK、INCIDENT、SECURITY（兜底，按 `signer_for`） |
| 评审范围 | 全部文档类型 |

团队须配置至少 2 名可用 R10，或按组织决策调整；详见 [adoption-boundaries.md](../adoption-boundaries.md) §5。

## 职责

- 维护角色权限契约与 `.sdlc/actors.yaml`、`runners.yaml`、`config.yaml`、`constitution.yaml`。
- 审批 R10 紧急例外，并自动生成补偿评审 TASK。
- 主持 G0 与 G8 治理评审，以及发布 Go/No-Go 决策。
- 确认人类可读性试点与返工基线。
- 审计锚点策略变更（`audit_anchor`）须写书面理由。

## 阶段门复核

- `stage-check G5/G6` 只从 `.sdlc/evidence/*.xml` 发现 JUnit 证据，校验规则见 [cli-reference.md](../cli-reference.md) §4。
- G5 在 strict 与 legacy 都要求 DELIVERY 通过有效编排评审链、非作者人类签名的终审卡、已完成 R6 实现租约。
- legacy 项目仍需 `.sdlc/actors.yaml` 或 legacy `.sdlc/owners.yaml` 登记带非占位 `public_key` 的非作者 human。
- 重新生成终审卡会改变 `card_sha256`，使旧签名失效。
- `review-status` 对 DELIVERY 给出 `generate_review_card`、`sign_review_card`、`human_mr_review_and_merge`。
- TC、BUG、CR 不引导 `approve`（`approve` 拒绝所有非签发类型）；其 `reviewed` 锁定须先完成人类终审卡签名。
- R10 可作为非作者人类执行 `review-card-payload` 与 `review-card-sign`。

## 例外签批流程

```powershell
# --expires / --compensating-review 必须是 ISO 日期时间；--allow-effective 为布尔 flag
node docs/00-governance/scripts/sdlc-gate.cjs exception-payload --file <CR 路径> --actor <actor> --expires 2026-12-31T18:00:00+08:00 --compensating-review 2027-01-01T18:00:00+08:00 --reason "P0 线上阻断" --id EX-2026-001 --task-code TASK-EX-01-01 --created-at 2026-12-25T10:00:00+08:00 --allow-effective --json
# 用 actors.yaml 登记公钥对应的私钥离线签署 payload（SDLC-EXCEPTION-v2 + 排序键规范化 JSON 一行）
node docs/00-governance/scripts/sdlc-gate.cjs exception create --file <CR 路径> --actor <actor> --expires 2026-12-31T18:00:00+08:00 --compensating-review 2027-01-01T18:00:00+08:00 --reason "P0 线上阻断" --id EX-2026-001 --task-code TASK-EX-01-01 --created-at 2026-12-25T10:00:00+08:00 --allow-effective --signature <sig>
node docs/00-governance/scripts/sdlc-gate.cjs exception verify
```

例外规则：

- 例外期限 ≤7 天，到期必须完成补偿评审。
- 记录固定 `schema_version=exception/v2.1`，落盘 `.sdlc/exceptions/<exception_id>.json`。
- 签名载荷绑定全部控制字段：id、目标路径与 `file_sha256`、补偿任务、期限、登记人与角色、创建时间、`allow_effective`、`status`。
- 补偿任务同时绑定路径、编号与内容字节哈希 `compensating_task_sha256`。
- `exception create` 与 `exception-payload` 在 Agent 环境（含 `agent_env_vars` 追加变量）下被 `EXCEPTION-AGENT-FORBIDDEN` 拒绝。
- 该拒绝在 strict 与 legacy 两种模式下都成立，且零写盘。
- strict 模式只接受 `.sdlc/exceptions/<id>.json`；仅显式 legacy 兼容读取 `docs/00-governance/exceptions.md` 并严格校验字段。
- `docs/00-governance/exceptions.md` 已是受保护路径。
- 目标内容变化、任一签名控制字段被改、补偿任务路径或内容哈希不符，都会使旧例外失效，需恢复任务或重新登记。

## 关键命令

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs audit verify
node docs/00-governance/scripts/sdlc-gate.cjs metrics --write
node docs/00-governance/scripts/sdlc-gate.cjs reflow
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-release --role R10 --actor <actor> --output iter
```

## 边界

- R10 不得代替 R1–R9 起草并签发其负责的文档来绕过作者与签者分离。
- 返工 1/100 仅当 `claimedRework100xSupported=true`（冻结 measured 基线、Wilson 上限达标、样本功效、盲审一致）才可对外宣称。

## 参考

- 命令、参数与退出码：[cli-reference.md](../cli-reference.md)
- 评审、签发、strict 与 legacy 边界：[adoption-boundaries.md](../adoption-boundaries.md) §6
- 角色权限唯一事实源：`contracts/roles/permissions.json`
