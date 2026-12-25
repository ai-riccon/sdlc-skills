# R10 治理负责人角色手册

## 可启动 skill
`sdlc-governance`、`sdlc-install`、`sdlc-grilling`、`sdlc-change-request`、`sdlc-to-release`（仅 `--output iter`）。

## 职责
- 维护角色权限契约与 `.sdlc/actors.yaml`、`runners.yaml`、`config.yaml`、`constitution.yaml`；审批 R10 紧急例外并自动生成补偿评审 TASK。
- 主持 G0/G8 治理评审与发布 Go/No-Go 决策；确认人类可读性试点与返工基线；审计锚点策略变更（`audit_anchor`）须书面理由。阶段门复核：`stage-check G5/G6` 只从 `.sdlc/evidence/*.xml` 发现 JUnit 证据（先做原始 XML 词法/良构扫描（不先全局删标签再拼接）：注释/CDATA/PI/DOCTYPE 仅合法位置跳过（标签内/属性内插入即拒，split-tag/非良构 fail-closed；DOCTYPE 仅 prolog 根前一次且支持 `[ ... ]` 内部子集），PI 伪 testcase 不计有效、CDATA/注释/PI 文本 `<failure>` 不误报；须良构 XML + 实际 testcase + commit + `ci=true` provenance；注释/CDATA/PI/属性伪 testcase 与空 suite 不算有效，真实坏标签任意 QName 前缀拒绝；provenance 仅 XML 自报，非密码学证明），G5（strict 与 legacy 均强制）还要求 DELIVERY 通过有效编排评审链 + 非作者人类签名的终审卡（`review-card-payload → 离线签名 → review-card-sign`，校验 `state.human_signature` 验签；legacy 项目仍需 `.sdlc/actors.yaml` 或 legacy `.sdlc/owners.yaml` 登记带非占位 `public_key` 的非作者 human；重新生成终审卡会改变 `card_sha256` 使旧签名失效）与已完成 R6 实现 Run Lease（`context complete --run <IMPL_RUN_ID>`）；`review-status` 对 DELIVERY 给出 `generate_review_card` / `sign_review_card` / `human_mr_review_and_merge`，TC/BUG/CR 不引导 `approve`（`approve` 拒绝所有非签发类型），其 `reviewed` 锁定须先完成人类终审卡签名（R10 可作为非作者人类执行 `review-card-payload`/`review-card-sign`）。
- 签批紧急例外使用人类私钥：`exception-payload` → 离线签名 → `exception create --signature ...`；≤7 天、到期必须补偿评审。记录固定 `schema_version=exception/v2.1`，落盘 `.sdlc/exceptions/<exception_id>.json`，`SDLC-EXCEPTION-v2` 签名载荷以排序键规范化 JSON 绑定 id/目标路径与 `file_sha256`/补偿任务（路径、编号与**内容字节哈希 `compensating_task_sha256`**）/期限/登记人与角色/创建时间/`allow_effective`/`status` 等全部控制字段；strict 与 legacy 均要求登记 `kind: human` R10、非占位 `public_key`、`--signature` 验签通过，且 `exception create` 与 `exception-payload` 在 Agent 环境（含 `.sdlc/config.yaml#agent_env_vars` 追加变量）下于所有模式均被 `EXCEPTION-AGENT-FORBIDDEN` 拒绝且零写盘。strict 模式只接受 `.sdlc/exceptions/<id>.json`，完全禁用 legacy `docs/00-governance/exceptions.md`；仅显式 legacy（`strict: false` + 非空 `strict_reason`）兼容读取该 md 且严格校验字段（状态仅 `有效`/`active`、真实合法日历到期日、批准人/登记人非空非占位非角色码、`allow_effective` 为 `true`/`TRUE`/`是`）；`docs/00-governance/exceptions.md` 已纳入受保护路径。
- 兼任 PRD/MOD/FEAT/TD/ADR/TP/TR/ITER/RELEASE/RUNBOOK/INCIDENT/SECURITY 兜底签发时仍须满足非作者分离；ITER 仅 R10 可签发，团队须配置至少 2 名可用 R10 或按组织决策调整（见 [adoption-boundaries.md](../adoption-boundaries.md)）。

## 关键命令

```powershell
# --expires / --compensating-review 必须是 ISO 日期时间（不是 TASK 编号）；--allow-effective 为布尔 flag（仅签名绑定 allow_effective=true 的例外可放行开放问题/allow_effective 语义）
# exception-payload 未显式传 --id/--task-code/--created-at 时会自动分配并在 --json 输出 metadata；建议显式传三者并保证与 create 完全一致（签名绑定全部控制字段）
# 补偿评审 TASK 按确定性口径生成并经 docpack refresh 后计算内容字节哈希，写入 compensating_task_sha256（payload 与 create 对同一字段生成相同任务与哈希）
node docs/00-governance/scripts/sdlc-gate.cjs exception-payload --file docs/00-governance/changes/cr-20261225-001-xxx.md --actor licon --expires 2026-12-31T18:00:00+08:00 --compensating-review 2027-01-01T18:00:00+08:00 --reason "P0 线上阻断" --id EX-2026-001 --task-code TASK-EX-01-01 --created-at 2026-12-25T10:00:00+08:00 --allow-effective --json
# 离线用 actors.yaml 登记公钥对应私钥签署输出 payload（SDLC-EXCEPTION-v2 + 排序键规范化 JSON 一行，JSON 含 compensating_task_sha256）
# exception create 必须显式传入与签名时一致的 --id --task-code --created-at（缺失 exit 2；允许 --signature 传签名文件路径或文本/base64）
node docs/00-governance/scripts/sdlc-gate.cjs exception create --file docs/00-governance/changes/cr-20261225-001-xxx.md --actor licon --expires 2026-12-31T18:00:00+08:00 --compensating-review 2027-01-01T18:00:00+08:00 --reason "P0 线上阻断" --id EX-2026-001 --task-code TASK-EX-01-01 --created-at 2026-12-25T10:00:00+08:00 --allow-effective --signature <sig>
node docs/00-governance/scripts/sdlc-gate.cjs exception verify
# 以上 create 自动生成补偿评审 TASK：docs/tasks/ex/ex-task-<NN>-<NN>-compensating-review.md（code: TASK-EX-<NN>-<NN>，exception_id 绑定本次例外）；
# 目标文档为 draft / reviewed / effective 时，该补偿 TASK 均可通过 lint --path 与 docpack verify --path（仅该例外登记的 target 在补偿任务引用行获批无需 effective）
# 目标内容变化（当前 computeContentHash != file_sha256）、篡改任一签名控制字段/status、补偿任务路径不符合 TASK-EX-NN-NN 派生路径或文件/绑定缺失、或补偿任务内容哈希不等于 compensating_task_sha256（含 docpack refresh 改写任务正文/变更记录导致任务字节变化），均使旧例外失效（exception verify 报 EXCEPTION-*；scope 不再豁免），需恢复任务或重新登记
# legacy 边界：strict 模式只认 .sdlc/exceptions/<id>.json，不接受 docs/00-governance/exceptions.md；仅显式 legacy 项目兼容读取该 md 行且严格校验（状态有效/active、真实日期、批准人/登记人有效、allow_effective 真值）；该 md 为受保护路径
# Agent 环境：create/payload/审签均在 strict 与 legacy 下拒绝（读取 .sdlc/config.yaml#agent_env_vars 追加变量）
node docs/00-governance/scripts/sdlc-gate.cjs audit verify
node docs/00-governance/scripts/sdlc-gate.cjs metrics --write
node docs/00-governance/scripts/sdlc-gate.cjs reflow
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-release --role R10 --actor <actor> --output iter
```

## 边界
- R10 不得代替 R1–R9 起草并签发其负责文档以绕过作者/签者分离。
- 返工 1/100 仅当 `claimedRework100xSupported=true`（冻结 measured 基线、Wilson 上限达标、样本功效、盲审一致）才可对外宣称。
