# R7 测试设计与执行负责人角色手册

## 可启动 skill
`sdlc-to-testing`、`sdlc-test-execution`、`sdlc-grilling`、`sdlc-change-request`。

## 可起草/签发
TP/TC/TR/BUG/CR；签发 TP、TR；评审范围 PRD/MOD/FEAT/TD/API/DB/UIUX/TASK/TP/TC/TR/BUG。

## 关键约束
- 测试计划 TP 需 effective；TC 为 reviewed（不再要求 TP/TC 同时 effective）。
- JUnit 必须带 commit 与 CI provenance：`trace/check --junit <ci.xml> --commit <sha> --require-provenance --require-ci`，伪造/本地无 CI/过期 commit 分别报 `TRACE-JUNIT-UNATTESTED` / `TRACE-EVIDENCE-COMMIT-MISMATCH`。
- BUG 关闭必须有逃逸归因（root_cause_stage / escaped_upstream_doc / should_gate_have_caught）与 `gate_improvement_ref` 规则回流证据，48h 内完成；`sdlc-gate reflow` 检出逾期。
- G6 测试准出评审由 R7 主持，R8/R10 参加；TR 结论通过并签发后才可进入发布阶段。