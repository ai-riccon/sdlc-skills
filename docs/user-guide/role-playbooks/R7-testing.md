# R7 测试设计与执行负责人角色手册

> **谁该读**：R7 本人，以及要提交测试证据或关闭缺陷的 R2、R6、R8、R10。
> **读完能做什么**：起草 TP、TC、TR、BUG，签发 TP 与 TR，完成 TC 与 BUG 的人类终审卡闭环。
> **下一步**：命令细节见 [cli-reference.md](../cli-reference.md)；评审与签发边界见 [adoption-boundaries.md](../adoption-boundaries.md) §6。

## 可启动 skill

本角色只允许启动下列技能；清单由 `contracts/roles/permissions.json` 派生，禁止手改。

`sdlc-to-testing`、`sdlc-test-execution`、`sdlc-grilling`、`sdlc-change-request`。

## 可起草与签发

结论：R7 起草测试与缺陷文档，只签发 TP 与 TR；TC 与 BUG 走人类终审卡，不走 `approve`。

| 动作 | 范围 |
|---|---|
| 可起草 | TP、TC、TR、BUG、CR |
| 可签发 | TP、TR |
| 评审范围 | PRD、MOD、FEAT、TD、API、DB、UIUX、TASK、TP、TC、TR、BUG |

## 最短启动路径

```powershell
# 测试设计产出 TP / TC；测试执行产出 TR / BUG（--output 传受管文档类型）
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-testing --role R7 --actor <actor> --output tc --feature <FEAT 编号>
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-test-execution --role R7 --actor <actor> --output tr
# TC / BUG 的评审链与非签发类型一致：自检 → 送审 → 回传 → 终审卡
node docs/00-governance/scripts/sdlc-gate.cjs review-self --file <TC 路径> --role R7 --actor <actor>
node docs/00-governance/scripts/sdlc-gate.cjs review-prepare --file <TC 路径> --skill sdlc-to-testing --role R7 --actor <actor> --run <RUN_ID>
node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file <TC 路径> --report critic-result.json --role <评审角色> --actor <评审派发人>
node docs/00-governance/scripts/sdlc-gate.cjs review-card --file <TC 路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --junit .sdlc/evidence/<ci>.xml --commit <sha> --require-provenance --require-ci
```

评审角色必须是该技能的 `review_roles`（测试设计为 R2、R6、R8、R10；测试执行为 R6、R8、R10），且派发人不能是作者。

## TC 与 BUG 的终审卡闭环

结论：TC 与 BUG 都不走 `approve`，必须由非作者人类签终审卡后才写 `status: reviewed`。

1. `review-submit accept` 后停在 `independent_review_passed`，不会自动置 `reviewed`。
2. 执行 `review-card` 生成终审卡，再 `review-card-payload` 生成签名载荷。
3. 非作者人类离线签名后执行 `review-card-sign`；成功才写 `status: reviewed`。
4. TC 永不 `effective`；签名后 `review-status` 返回 `completed`，BUG 返回 `mr_review_and_merge`。
5. 重新生成终审卡会改变 `card_sha256`，使旧人类签名失效。

严格模式下 `stage-check G3`、`lint`（`LINT-APPROVAL-STATE`）与 `docpack verify` 对 `reviewed` 的 TC 与 BUG 校验有效签名卡链。
手改 `reviewed`、无签名卡、重放旧签名都会被拒；显式 legacy 只按历史状态兼容，不做机器验签。

## JUnit 证据与准出

- JUnit 必须带 commit 与 CI provenance，并归档到 `.sdlc/evidence/*.xml`；`stage-check G5/G6` 只扫描该目录。
- 伪造、本地无 CI 或过期 commit 分别报 `TRACE-JUNIT-UNATTESTED` 与 `TRACE-EVIDENCE-COMMIT-MISMATCH`。
- 解析规则（良构扫描、伪 testcase、命名空间前缀）见 [cli-reference.md](../cli-reference.md) §4。
- provenance 只是 XML 自报字段，不是密码学证明，真实性由 CI 与 MR 人工核验。
- `stage-check G6` 要求至少一份 `.sdlc/evidence/*.xml` 通过 provenance（commit 加 `ci=true`）。

## BUG 关闭与回流

- BUG 关闭必须写逃逸归因：`root_cause_stage`、`escaped_upstream_doc`、`should_gate_have_caught`。
- 必须附 `gate_improvement_ref` 规则回流证据，并在 48 小时内完成；`sdlc-gate reflow` 会检出逾期。
- G6 测试准出由 R7 主持，R8 与 R10 参加；TR 签发后才能进入发布阶段。

## 参考

- 命令、参数与退出码：[cli-reference.md](../cli-reference.md)
- 评审、签发、strict 与 legacy 边界：[adoption-boundaries.md](../adoption-boundaries.md) §6
- 角色权限唯一事实源：`contracts/roles/permissions.json`
