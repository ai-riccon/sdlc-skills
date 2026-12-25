# 独立评审 Prompt 模板说明（契约参考）

> 本文件是 `contracts/review/review.json#promptTemplateFile` 指向的**契约参考模板**，用于说明独立评审 Prompt 应包含的输入、评审维度与输出契约，不是运行时逐字替换的占位符模板。实际送审时，`sdlc-gate review-prepare` 会由 `review-orchestrator.ts` 的 `buildPrompt` 结合本次请求（`request_id`、目标快照、`prompt_sha256` 等）生成 `.sdlc/reviews/<key>/prompt-rN.md`；该文件哈希写入 `request-rN.json` 的 `prompt_sha256`，评审结果的 `prompt_sha256` 必须与之完全一致。

> 使用边界：禁止在 Prompt 中加入作者自检结论、聊天上下文、自辩/自评节或诱导“通过”的措辞（`review.json#forbiddenPromptPatterns`）。评审者与作者必须处于不同会话，只读，不得修改交付物、证据、状态或调用 `approve`；`.sdlc/review-packs/` 与去自辩快照均不构成“请通过”的暗示。

## 1. 评审输入（与 `buildPrompt` 生成内容一致）

- 目标：文档编号/类型/路径（`target_code` / `target_type` / `target`）
- 目标哈希 `target_hash`：`sha256:<64 位 hex>`（对原始送审内容按引擎规范化口径计算；目标内容变化即失效）
- 只读快照：`.sdlc/reviews/<key>/snapshot-rN.md`（已剥离作者自辩/自评节与 `<!-- critic-exclude -->` 块；`target_hash` 仍绑定原始送审内容）
- 完整语义评审包：`.sdlc/review-packs/<...>`（签发类文档）或 6 个语义 Rubric：`SEM-FR-AC-SUFFICIENCY`、`SEM-AC-SCOPE-NO-CREEP`、`SEM-BR-CONSISTENCY-MATRIX`、`SEM-OPEN-ISSUE-HONESTY`、`SEM-API-MEANING`、`SEM-FEAT-DEP-DIRECTION`
- 机器门禁：`review-self` 仅作入口，自检不能替代独立评审；独立结论必须以 lint / 语义复核为准

## 2. 必须覆盖的评审维度

1. **6 个语义 Rubric**（每个 Rubric 至少 1 条 `items`；有 P0 证据不足或反例即 `fail`；不可判定填 `unknown`，`unknown` 等同阻断）。
2. **12 个可读性维度**（`rubric_scores` 必须逐项齐备，每项 `{id, score, passed, reason}`，`score` 必须为 JSON number 的 0–4 整数，字符串/布尔/数组/null/小数均拒绝）：
   `RD-01` 结论先行、`RD-02` 完整且机器可读的头部、`RD-03` 逐章节目的与必填项、`RD-04` 结构化优先、`RD-05` 信息完整五要素、`RD-06` 可追溯、`RD-07` 证据可核对与分级、`RD-08` 无歧义可判定语言、`RD-09` 风险与未决透明、`RD-10` 一页评审友好、`RD-11` 可视化克制有效、`RD-12` 术语与模板一致。
   判定规则：`score` 必须为 JSON number 的 0–4 整数（小数、越界、字符串 `"4"`、布尔 `true`、数组 `[4]`、`null` 等非 number 类型均被拒绝）；`passed=true` 但 `score < 3` 或分数非法会被拒绝（不得以高总分掩盖低分项矛盾）；`score >= 3` 但 `passed` 非 `true` 同样拒绝；不得出现 `score = 0`；通过维度总数必须 `>= 11/12`。
3. **双轴结论**：`axes.spec_compliance`（是否符合上游契约与验收，取值 `pass` / `fail`）与 `axes.code_quality`（代码质量/可维护性或文档证据质量，取值 `pass` / `fail`）均须为 `pass` 才可能 `accept`。

## 3. 输出契约（只输出一个严格 JSON 对象，不要 Markdown 围栏）

Schema 以 `contracts/review/review.json#criticResultSchema`（`critic-result/v2.1`）为准，`review-submit` 还会强制要求 `items` 覆盖全部 6 个语义 Rubric 并重算结论：

```json
{
  "schema_version": "critic-result/v2.1",
  "request_id": "REQ-<key>-rN-<hex>",
  "target_hash": "sha256:<64 位 hex>",
  "prompt_sha256": "<对 prompt-rN.md 完整字节计算 sha256 的 64 位 hex>",
  "reviewer_kind": "subagent | external_agent | human_independent",
  "reviewer_run_id": "独立会话/运行 ID（不得等于作者 run 或 self 前缀）",
  "session_id": "可验证 session ID（不得等于作者 run/actor）",
  "verdict": "accept | needs_revision | reject",
  "axes": { "spec_compliance": "pass | fail", "code_quality": "pass | fail" },
  "rubric_scores": [
    { "id": "RD-01", "score": 0, "passed": false, "reason": "逐项证据（12 项必须齐全）" }
  ],
  "items": [
    {
      "rule_id": "SEM-FR-AC-SUFFICIENCY",
      "subject_id": "具体原子对象",
      "verdict": "pass | fail | unknown",
      "severity": "P0 | P1 | P2",
      "evidence": [{ "file": "<目标或上游路径>", "anchor": "§章节/行" }],
      "reason": "证据与判定"
    }
  ],
  "findings": [
    {
      "finding_id": "F-1",
      "severity": "P0 | P1 | P2 | P3",
      "axis": "spec | quality | readability",
      "file": "<路径>",
      "anchor": "章节/行",
      "issue": "问题",
      "evidence": "证据",
      "required_fix": "必须如何整改",
      "verification": "如何复核"
    }
  ],
  "evidence": [
    { "kind": "实测 | 静态核验 | 未验证", "file": "<路径>", "anchor": "章节/行", "detail": "证据" }
  ],
  "isolation_attestation": {
    "fresh_context": true,
    "read_only_sandbox": true,
    "separate_workspace": true,
    "verifiable_session_id": true
  },
  "human_attestation": {
    "attested_by": "人工派发/承担评审的人类（external_agent 必填；不得为作者）",
    "attested_at": "<ISO 日期时间>"
  }
}
```

字段规则：

- `schema_version` 固定 `critic-result/v2.1`；`request_id`、`target_hash`、`prompt_sha256` 必须与 `review-prepare` 生成的 `request-rN.json` 逐字一致；`target_hash` 使用 `sha256:` 前缀（与 `review.json#criticResultSchema` 一致），`prompt_sha256` 为 64 位 hex。
- `rubric_scores` 至少 12 项（恰好覆盖 `RD-01`..`RD-12`），每项含 `id`、`score`（0–4）、`passed`、`reason`。
- `items` 必须覆盖全部 6 个语义 Rubric ID，每项含 `rule_id`、`subject_id`、`verdict`（`pass`/`fail`/`unknown`）、`severity`、`evidence`（`file`+`anchor`）、`reason`；任一语义项非 `pass` 即不能 `accept`。签发类文档的 `items` 还会转换为 `review-result.json` 证据绑定到 `review.report`。
- `findings`、`evidence` 为数组（无问题/无补充证据时可为空数组，但结论与证据不足必须显式写明）；`evidence.kind` 区分实测/静态核验/未验证，禁止把未执行写成通过。
- `axes` 必填两轴且均为 `pass`/`fail`；任一非 `pass` 即不能 `accept`。
- `reviewer_kind` 枚举：`subagent` | `external_agent` | `human_independent`（不得新增枚举）。
- `isolation_attestation` 必须含 4 项布尔字段：`fresh_context`、`read_only_sandbox`、`separate_workspace`、`verifiable_session_id`。`subagent` 必须全部为 `true` 且仅用于已校验 `auto_if_verified` 自动派发（须有 gate 侧 `dispatch-receipt-rN.json`；`prompt_only` 请求禁止以 `subagent` 回传）；`external_agent` 必须 `fresh_context=true` 且 `verifiable_session_id=true`；`human_independent` 必须 `fresh_context=true`。`reviewer_run_id`/`session_id` 不得与作者 run/actor 相同，也不得以 `self` 开头。
- 人工新会话派发的 `external_agent` 报告必须附非空 `human_attestation.attested_by` 与 `attested_at`，且 `attested_by` 不得为作者。严格模式下 `review-submit` 还需要：
  - `--role <评审角色>`：必须命中当前技能 `review_roles` 白名单；
  - `--actor <评审人/派发人>`（或报告 `human_attestation.attested_by`）：必须是 `.sdlc/actors.yaml` 登记、`active=true`、`kind: human`、含非占位 `public_key` 且登记了该评审角色的自然人。

## 4. Verdict 与结论流转

- `verdict` 枚举：`accept` | `needs_revision` | `reject`。
- `accept` 需同时满足：`verdict=accept`、6 个语义 Rubric 的 `items` 全部 `pass`、可读性 `passed >= 11/12` 且无 0 分/自相矛盾、`axes.spec_compliance` 与 `axes.code_quality` 均为 `pass`。否则由 gate 重算为 `needs_revision`（`reject` 保持 `reject`）。
- `accept` 后状态机：**所有类型先进入 `independent_review_passed`**（`review-status`：签发型 `human_final_review_and_approve`；非签发型 `generate_review_card`）。执行 `review-card` 生成 `.sdlc/reviews/<key>/review-card.md` 后进入 `awaiting_human_review`：
  - 签发类文档（`requiresApprovalSignature=true`）：`review-status` 为 `human_sign_or_reject`，由非作者人类按 `approval-payload → 离线签名 → approve --signature` 签发（`approved` 后 `completed`）。
  - 非签发类型（`DELIVERY`/`TC`/`BUG`/`CR`）：必须由非作者人类在可信终端执行 `review-card-payload --file <文档> --signer <非作者人类 id|姓名> --role <R#> --date <YYYY-MM-DD>` → 离线签名（`ssh-keygen -Y sign -f <private-key> -n sdlc-approval card-payload.txt`）→ `review-card-sign --file <文档> --signer <同一非作者人类> --role <R#> --date <同一日期> --signature card-payload.txt.sig`（载荷 `SDLC-REVIEW-CARD-v1` 绑定 `file/target_hash/card_sha256/request_id/round/prompt_sha256/result_sha256/signer/signer_name/role/date`；`--date` 两处必须一致；Agent 环境两条命令均被 `APPROVAL-AGENT-FORBIDDEN` 拒绝；失败零写盘）。`review-card-sign` 成功后写 `state.human_signature`（不改 `card_sha256`），**仅 TC/BUG 写 `status: reviewed` 并同步摘要行**，DELIVERY/CR 不改文档 status；签后 `review-status`：DELIVERY `human_mr_review_and_merge`、TC `completed`、BUG `mr_review_and_merge`、CR `cr_closure`。未签名时 `review-status` 返回 `human_signature_valid=false` 与 `sign_review_card`。重新执行 `review-card` 会递增卡内 `card_generation` 并改变 `card_sha256`，使旧人类签名失效（当前状态内；本地整仓回滚仍属 R15 本地信任边界）。G5 DELIVERY 在 strict 与 legacy 均强制校验 `state.human_signature` 验签（legacy 项目仍需 `.sdlc/actors.yaml` 或 legacy `.sdlc/owners.yaml` 登记带非占位 `public_key` 的非作者 human）；严格模式 G3（TC）/lint（TC/BUG）/docpack（引用 TC）对 `reviewed` TC/BUG 校验验签；显式 legacy（`strict:false`+`strict_reason`）仅 G3/lint/docpack 对 TC/BUG 上游按历史状态兼容、不做机器验签。G5/G6 的 `.sdlc/evidence/*.xml` 证据须先通过原始 XML 词法/良构扫描（不先全局删标签再拼接：注释/CDATA/处理指令(PI)/DOCTYPE 仅合法位置跳过，标签内/属性内插入或 split-tag 即拒；DOCTYPE 仅 prolog 根前一次且支持 `[ ... ]` 内部子集），再满足良构 XML+实际 testcase；PI 伪 testcase 不计有效，CDATA/注释/PI 文本中的 `<failure>` 不误报，真实任意 QName 坏标签仍拒；provenance 仍仅 XML 自报字段校验（非密码学证明）。
- 评审失败（`needs_revision`/`reject`）按 findings 整改并重新 `review-self` → `review-prepare`；最多 3 轮，超限升级 R2/R10（`REVIEW-ROUND-LIMIT`）。目标内容变化会使旧结果失效（`REVIEW-RESULT-STALE`）。
- 只读与禁止签发：评审者不得修改交付物、证据、状态或运行 `approve`；签发类最终签发只能由非作者人类按 `approval-payload → 离线签名 → approve --signature` 完成；非签发类型（DELIVERY/TC/BUG/CR）不走 `approve`，按上文 `review-card-payload → 离线签名 → review-card-sign` 由非作者人类签终审卡（Agent 环境拒绝）。
