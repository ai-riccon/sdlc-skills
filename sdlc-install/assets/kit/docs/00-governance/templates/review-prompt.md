# 独立评审 Prompt（固定模板，由 `contracts/review/review.json` 生成）

> 使用前必须由 `sdlc-gate review-prepare` 以当前文档快照填充并写回请求哈希；禁止加入作者自检结论、聊天记录或诱导“通过”的措辞。评审者与作者必须处于不同会话，只读，不得修改交付物、证据、状态或调用 `approve`。

## 1. 评审范围与快照

- 目标文档：{{target_path}}
- 文档编号/版本：{{doc_code}} / {{doc_version}}
- 目标哈希（sha256）：{{target_sha256}}
- 评审请求：{{review_request_path}}（prompt_sha256={{prompt_sha256}}）
- 只读快照目录：{{snapshot_dir}}
- 轮次：{{round}} / 最大 3 轮

## 2. Rubric 全项（必须逐项给出结论与证据）

| 维度 | 判定（pass / fail / unknown） | 证据（文件 + 行/章节 + 可核对内容） |
|---|---|---|
| RD-01 结构清晰 | | |
| RD-02 信息完整 | | |
| RD-03 可追溯 | | |
| RD-04 结论先行 | | |
| RD-05 可测验收标准 | | |
| RD-06 无模板套话/占位 | | |
| RD-07 证据可核 | | |
| RD-08 角色与权限边界 | | |
| RD-09 上游一致 | | |
| RD-10 风险与未决项 | | |
| RD-11 一页可审阅 | | |
| RD-12 返工最小化 | | |

Spec 轴结论：{{spec_axis}}；Quality 轴结论：{{quality_axis}}。

## 3. 证据规则

- 每个 finding 必须给出 `severity(P0/P1/P2)`、`file`、`line` 或章节、`evidence`（原文摘录或可复跑命令输出）、`required_fix`。
- `unknown` 等同阻断；不得以“已检查”“基本满足”代替可核对证据。
- 仅可读取快照与治理契约；禁止读取作者会话、执行写操作、生成签批或变更状态。

## 4. Verdict 枚举与输出

- `verdict`: `accept` | `needs_revision` | `reject`（不得新增枚举）。
- `reviewer_kind`: `subagent` | `external_agent` | `human_independent`。
- `isolation_attestation`: `fresh_context`、`read_only_sandbox`、`separate_workspace`、`verifiable_session_id`、`reviewer_run_id != author_run_id`、`session_id != author_session_id`。
- 必须输出 `critic-result.json`（schema 以 `contracts/review/review.json` 为准），并包含 `prompt_sha256`、`reviewed_snapshot_hash`、Rubric 12 项、双轴结论、findings、`reviewer_kind`、`session_id`、`reviewer_run_id`。
- 通过也只进入 `await_human_review`；最终 `approve` 只能由非作者人类按签名流程完成。