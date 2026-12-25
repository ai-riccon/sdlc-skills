# R7 测试设计与执行负责人角色手册

## 可启动 skill
`sdlc-to-testing`、`sdlc-test-execution`、`sdlc-grilling`、`sdlc-change-request`。

## 可起草/签发
TP/TC/TR/BUG/CR；签发 TP、TR；评审范围 PRD/MOD/FEAT/TD/API/DB/UIUX/TASK/TP/TC/TR/BUG。

## 关键约束
- 测试计划 TP 需 effective；TC 经编排评审 `review-submit` accept 后为 `independent_review_passed`（不再自动置 reviewed），须依次执行 `review-card → review-card-payload → 非作者人类离线签名 → review-card-sign`，签名成功后写 `status: reviewed`（不走 approve、永不 effective，不再要求 TP/TC 同时 effective）；严格模式下 `stage-check G3`、`lint`（`LINT-APPROVAL-STATE`）与 `docpack verify` 对 reviewed TC 校验有效人类签名终审卡链（手改 reviewed/无签名卡/重放旧签名被拒；显式 legacy 仅 G3/lint/docpack 对 TC/BUG 上游按历史状态兼容，不做机器验签）。`review-status`：accepted 后 `generate_review_card`，终审卡未签 `sign_review_card`，签后 `completed`；重新生成终审卡改变 `card_sha256` 使旧签名失效。TASK 引用 TC 时须定位真实 TC 文档（路径型/code型/定位/link 一致，非 TC/不匹配/伪造/未 reviewed fail-closed，切片只来自真实受治理文档；TC 编号空/`—` 定位按编号回退）。
- BUG 可走编排评审（非必须），accept 后同样需 `review-card → review-card-payload → 非作者人类离线签名 → review-card-sign` 才写 `status: reviewed`（签后 `review-status` 返回 `mr_review_and_merge`；严格模式 `lint` 对 `reviewed` BUG 同样校验签名卡链；不走 approve）。
- JUnit 必须带 commit 与 CI provenance，并归档到 `.sdlc/evidence/*.xml`（`stage-check G5/G6` 只扫描该目录）：`trace/check --junit .sdlc/evidence/<ci>.xml --commit <sha> --require-provenance --require-ci`，伪造/本地无 CI/过期 commit 分别报 `TRACE-JUNIT-UNATTESTED` / `TRACE-EVIDENCE-COMMIT-MISMATCH`；`lint --junit` 缺值 exit 2，单独传 `--commit` 同样触发 provenance 校验；JUnit 先做原始 XML 词法/良构扫描（不先全局删标签再拼接）：注释/CDATA/处理指令(PI)/DOCTYPE 仅在合法位置跳过，标签内/属性内插入即拒（split-tag/非良构 fail-closed），DOCTYPE 仅 prolog 根前一次且支持 `[ ... ]` 内部子集；PI 伪 testcase 不计有效，CDATA/注释/PI 文本中的 `<failure>` 不误报，真实任意 QName 坏标签仍拒；解析引号感知，testsuite/property 在 XML 中引号属性值内的合法 `>`/`<`（如 `name="x > 0"`）不误拒，未闭合/错配/非法根仍拒绝；failure/error/skipped 按 local-name 识别，任意数量/前导冒号 QName 前缀（如 `<j:failure>`/`<a:b:failure>`/`<:skipped>`）同样拒绝；G5/G6 所用的 `inspectJunitEvidence` 与 `lint --junit` 共用该良构 XML+实际 testcase 校验（注释/CDATA/PI/属性伪 testcase、空 suite 不列 valid）；provenance 仍仅 XML 自报字段校验，非密码学证明，真实性由 CI/MR 人工核验。
- BUG 关闭必须有逃逸归因（root_cause_stage / escaped_upstream_doc / should_gate_have_caught）与 `gate_improvement_ref` 规则回流证据，48h 内完成；`sdlc-gate reflow` 检出逾期。
- G6 测试准出评审由 R7 主持，R8/R10 参加；TR 结论通过并签发后才可进入发布阶段；`stage-check G6` 要求至少一份 `.sdlc/evidence/*.xml` 通过 provenance（commit + `ci=true`）。