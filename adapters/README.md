# Agent 工具适配器协议（不绑定具体 Agent 工具）

`sdlc-skills` 只依赖命令行、文件与标准输入输出；任何 Agent 工具或 Runner 都可接入，不需要修改技能正文。

## 1. 两层接口

| 层 | 入口 | 要求 |
| --- | --- | --- |
| 角色启动边界 | `sdlc-gate context build --skill <技能> --role <R#> --actor <自然人 id> [--output <类型>]` | 技能/角色/输出类型越权返回 `ROLE-UNAUTHORIZED-SKILL` 且零写盘；通过后写 `.sdlc/runs/run-*.yaml`（Run Lease，12 小时有效） |
| 独立 Critic 派发 | `.sdlc/runners.yaml` + `sdlc-gate review-prepare` | 只有宿主验证全部隔离能力才自动派发；否则返回 `prompt_only`，人类按 `.sdlc/reviews/<code>/prompt-rN.md` 在新会话派发 |

## 2. 自动派发适配器契约

`.sdlc/runners.yaml` 片段：

```yaml
active_adapter: host-critic
adapters:
  host-critic:
    type: subprocess
    command: [node, scripts/adapters/host-critic.mjs]
    verified: true            # 必须由宿主/管理员真实验证后填写，配置本身不得自称已验证
    capabilities:
      subagent_dispatch: true
      fresh_context: true
      read_only_sandbox: true
      separate_workspace: true
      verifiable_session_id: true
```

调用方式：`sdlc-gate` 用 `spawnSync(command[0], command.slice(1))`，`cwd=项目根`；`stdin` 传入请求 JSON，包含 `request_id`、`target_hash`、`target`、`snapshot_path`、`prompt_path`、`prompt_sha256`、`prompt_text`、`schema`。适配器必须在新会话、只读沙箱、独立工作区中运行 Critic，并在 stdout 输出**单个 JSON**：

```json
{
  "session_id": "宿主可核验的独立会话 ID",
  "reviewer_run_id": "独立运行 ID（不得等于作者 run）",
  "isolation_attestation": {
    "fresh_context": true,
    "read_only_sandbox": true,
    "separate_workspace": true,
    "verifiable_session_id": true
  },
  "result": { "schema_version": "critic-result/v2.1", "...": "符合 review.json 的 criticResultSchema" }
}
```

`stderr` 仅作诊断；非 0 退出、非 JSON、缺失/伪造隔离声明、会话 ID 缺失都会按失败处理，自动降级为 `prompt_only` 并停下交给人类，不会放行。

## 3. 不支持子 Agent 的工具

1. Agent 完成交付物后执行 `review-self`。
2. `review-prepare` 返回 `awaiting_independent_review` 与 `prompt-rN.md`，Agent 必须停止，不得自审通过。
3. 人类新建独立会话/工具，把 prompt 交给 Critic，保存结果为 JSON。
4. 人类执行 `review-submit --file <目标> --report <结果> --role <评审角色>`（严格模式下 `--role` 必须在技能 `review_roles` 白名单内，且 `human_attestation.attested_by` / `--actor` 须为 `actors.yaml` 登记的非占位 human actor；`--role` 不再被静默忽略）；`accept` 后执行 `review-card`，由非作者且具签发角色的人类 `approve`。
5. `prompt_only` 路径的隔离依赖人类在新会话派发，gate 只校验字段自相矛盾、哈希、角色与派发人注册，**不构成机器隔离证明**；机器凭证仅由自动派发路径写入 `.sdlc/reviews/<key>/dispatch-receipt-rN.json`（并进入审计链）提供。

## 4. 安全边界说明

- 本地 CLI 不是密码学沙箱；隔离依赖 Runner 能力验证与人类在远端/本地独立会话执行。
- 作者会话与 Critic 会话的 `reviewer_run_id`/`session_id` 相同、标记为 `self`、或声明不完整，都会被 `REVIEWER-ISOLATION-UNVERIFIED` 拒绝。
- 自动派发成功时 gate 落盘 dispatch receipt 并写 `review_dispatched` 审计事件；`auto_if_verified` 请求提交评审结果时**必须**存在且匹配 `request_id/prompt_sha256/reviewer_run_id/session_id` 的 receipt，缺失或不匹配一律 `REVIEWER-ISOLATION-UNVERIFIED`。
- 声明了已验证 adapter 但自动派发失败/输出不可解析时，`review-prepare` 将请求降级为 `prompt_only` 并落盘（保留 `dispatch_fallback_from`/`dispatch_error`），此后禁止以 `reviewer_kind=subagent` 自证回传，须由人类新会话评审并以 `--role` 提交。
- 严格模式（默认）下 `approve` 仅接受 `.sdlc/actors.yaml` 中 `kind: human`、带真实 `public_key`、非占位且非作者的签发人；`.sdlc/owners.yaml` 仅作显式 legacy 逃生口的兼容读取。
- `review-card` 绑定当前目标哈希；通过后任何内容变化使旧评审失效（`REVIEW-RESULT-STALE`），必须重新评审。