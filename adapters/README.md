# Agent 工具适配器协议（不绑定具体 Agent 工具）

> **谁该读**：要把 sdlc-skills 接到某个 Agent 工具或 Runner 的人，以及负责评审隔离的 R10。
> **读完能做什么**：判断走自动派发还是 `prompt_only`，写好 `runners.yaml` 与适配器输出，知道哪些边界不能靠本地 CLI 保证。
> **下一步**：先看 §1 两层接口，再按 §2 或 §3 选路径；安全边界见 §4，安装面接入见 §5。

`sdlc-skills` 只依赖命令行、文件与标准输入输出；任何 Agent 工具或 Runner 都可接入，不需要修改技能正文。

## 1. 两层接口

结论：接入只需满足两层接口——角色启动边界与独立 Critic 派发。

| 层 | 入口 | 要求 |
| --- | --- | --- |
| 角色启动边界 | `sdlc-gate context build --skill <技能> --role <R#> --actor <自然人 id> [--output <类型>]` | 技能/角色/输出类型越权返回 `ROLE-UNAUTHORIZED-SKILL` 且零写盘；通过后写 `.sdlc/runs/run-*.yaml`（Run Lease，12 小时有效） |
| 独立 Critic 派发 | `.sdlc/runners.yaml` + `sdlc-gate review-prepare` | 只有宿主验证全部隔离能力才自动派发；否则返回 `prompt_only`，人类按 `.sdlc/reviews/<code>/prompt-rN.md` 在新会话派发 |

## 2. 自动派发适配器契约

结论：只有在 `.sdlc/runners.yaml` 声明并由人类真实验证五项隔离能力后，gate 才自动派发 Critic。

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

调用方式与输出契约：

- `sdlc-gate` 用 `spawnSync(command[0], command.slice(1))`，`cwd=项目根`。
- `stdin` 传入请求 JSON，含 `request_id`、`target_hash`、`target`、`snapshot_path`。
  - 另含 `prompt_path`、`prompt_sha256`、`prompt_text`、`schema`。
- 适配器必须在新会话、只读沙箱、独立工作区中运行 Critic。
- `stdout` 只能输出**单个 JSON**：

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

失败处理：`stderr` 仅作诊断。

- 非 0 退出、非 JSON、缺失或伪造隔离声明、会话 ID 缺失，一律按失败处理。
- 失败后自动降级为 `prompt_only` 并停下交给人类，不会放行。

## 3. 不支持子 Agent 的工具

结论：走 `prompt_only` 人工派发路径，Agent 必须停在送审这一步。

1. Agent 完成交付物后执行 `review-self`。
2. `review-prepare` 返回 `awaiting_independent_review` 与 `.sdlc/reviews/<code>/prompt-rN.md`；Agent 必须停止，不得自审通过。
3. 人类新建独立会话或工具，把 prompt 交给 Critic，保存结果为 JSON。
4. 人类执行 `review-submit --file <目标> --report <结果> --role <评审角色> --actor <评审派发自然人>`。
   - 严格模式下 `--role` 必须在技能 `review_roles` 白名单内。
   - `--actor`（或报告 `human_attestation.attested_by`）须为 `actors.yaml` 登记、含真实公钥、非占位的 `kind: human` 自然人，且登记了该评审角色。
   - 人工派发路径 `reviewer_kind=external_agent` 的报告须附非空 `human_attestation.attested_by` 与 `attested_at`。
   - 且 `attested_by` 不得是作者本人。
   - `prompt_only` 禁止以 `subagent` 回传；`--role` 不再被静默忽略。
5. `accept` 后执行 `review-card`，再按 `review-status.next_action` 收尾。
   - 未生成卡时，签发型返回 `human_final_review_and_approve`，非签发型返回 `generate_review_card`。
   - 签发类文档由非作者且具签发角色的人类 `approve`。
   - 非签发类型（DELIVERY/TC/BUG/CR）由非作者人类在可信终端执行 `review-card-payload` → 离线签名 → `review-card-sign`。
   - Agent 环境拒绝这两条命令；TC 与 BUG 签卡后才写 `reviewed`，DELIVERY 与 CR 不改 status。
   - 重新生成 `review-card` 会递增 `card_generation` 并改变 `card_sha256`，使旧签名失效。
6. 隔离证明的边界：`prompt_only` 路径的隔离依赖人类在新会话派发。
   - gate 只校验字段自相矛盾、哈希、角色与派发人注册，**不构成机器隔离证明**。
   - 机器凭证仅由自动派发路径写入 `.sdlc/reviews/<key>/dispatch-receipt-rN.json`（并进入审计链）提供。

## 4. 安全边界说明

结论：本地 CLI 不是密码学沙箱；隔离依赖 Runner 能力验证与人类在独立会话执行。

- **路径与写域**：`exec` 与 `converge` 保留 Git `-z` 原始路径与 CLI `--files`、`--path`、`--paths` 首尾空白（不 trim）。
  - 不能通过空白或大小写变体绕过受保护路径与写域检查。
- **docpack 引用**：路径型、code 型引用与定位、link 统一权威解析至同一 `ctx.docs` 受治理文档。
  - 不匹配、非受治理、伪造或未 `reviewed` 的 TC fail-closed；切片只来自真实受治理文档。
- **JUnit 证据**：先做原始 XML 词法与良构扫描，不先全局删标签再拼接。
  - 注释、CDATA、PI、DOCTYPE 仅在合法位置跳过；标签内或属性内插入即拒，split-tag 等非良构 fail-closed。
  - DOCTYPE 只允许 prolog 根前一次，并支持 `[ ... ]` 内部子集。
  - 再要求良构 XML 加实际 testcase：PI 伪 testcase 不计，CDATA、注释、PI 文本中的 `<failure>` 不误报。
  - failure、error、skipped 按 local-name 拒绝任意 QName 前缀。
  - provenance 仍是 XML 自报字段校验，不是密码学证明。
- **隔离声明校验**：作者会话与 Critic 会话的 `reviewer_run_id` 或 `session_id` 相同、标记为 `self`、或声明不完整。
  - 这三种情况都会被 `REVIEWER-ISOLATION-UNVERIFIED` 拒绝。
- **dispatch receipt**：自动派发成功时 gate 落盘 receipt 并写 `review_dispatched` 审计事件。
  - `auto_if_verified` 请求提交评审结果时**必须**存在匹配 `request_id`、`prompt_sha256`、`reviewer_run_id`、`session_id` 的 receipt。
  - 缺失或不匹配一律 `REVIEWER-ISOLATION-UNVERIFIED`。
- **降级**：声明了已验证 adapter 但自动派发失败或输出不可解析时，`review-prepare` 降级为 `prompt_only` 并落盘。
  - 落盘内容保留 `dispatch_fallback_from` 与 `dispatch_error`。
  - 此后禁止以 `reviewer_kind=subagent` 自证回传，须由人类新会话评审并以 `--role` 提交。
- **签发人**：严格模式（默认）下 `approve` 仅接受 `.sdlc/actors.yaml` 中 `kind: human`、带真实 `public_key`、非占位且非作者的签发人。
  - `.sdlc/owners.yaml` 仅作显式 legacy 逃生口的兼容读取。
- **终审卡**：`review-card` 绑定当前目标哈希，非签发类型还须人类对 `SDLC-REVIEW-CARD-v1` 载荷签名。
  - `review-card-sign` 写 `state.human_signature`，并绑定卡、结果、请求、prompt、目标、签字人、角色与日期。
  - 通过后任何内容变化都使旧评审与签名失效（`REVIEW-RESULT-STALE`），必须重新评审并重新签卡。
  - 重新执行 `review-card` 会递增 `card_generation` 并改变 `card_sha256`，旧人类签名同样失效（当前状态内；本地整仓回滚仍属本地信任边界）。
  - G5 DELIVERY 在 strict 与 legacy 都强制校验签名卡。
  - 严格模式 G3、lint、docpack 对 `reviewed` 的 TC 与 BUG 校验签名卡。
  - 显式 legacy 仅 G3、lint、docpack 对 TC/BUG 上游按历史状态兼容，不做机器验签。
  - legacy G5 仍需 `.sdlc/actors.yaml` 或 legacy `.sdlc/owners.yaml` 登记带非占位 `public_key` 的非作者 human。

## 5. 技能安装面接入（Claude Code / Codex / Cursor / OpenCode / 其他 Agent）

结论：仓库只通过「技能目录 + 文件 + CLI」与 Agent 工具耦合，不要求任何特定宿主 hook。

接入分两步：

1. **安装技能到工具可发现的目录**：`install.ps1 -Target <该工具的 skills 目录>`（默认 `~/.agents/skills`）。
   - 若工具按角色隔离使用，用 `scripts/install-role-bundle.ps1 -Role R6 -TargetDir <独立目录>`；不同角色不共享可写目录。
2. **把项目治理边界暴露给 Agent**：`install-kit.ps1` 会在项目根安装 `AGENTS.md`（受管块）与 `docs/00-governance/`。
   - 工具若读取项目级指令文件（如 `AGENTS.md`、`CLAUDE.md`），让 Agent 在会话开始时先读 `AGENTS.md` 与对应 `SKILL.md`。
   - 始终通过 `node docs/00-governance/scripts/sdlc-gate.cjs` 执行门禁。

常见工具的接入提示（具体路径与发现机制以团队当前工具版本文档为准，可先用 `-Check` 校验只读比对）：

| 工具 | 技能/指令放置位置（常见约定） | 说明 |
|---|---|---|
| Claude Code | 个人技能 `~/.claude/skills` 或项目内 `.claude/skills`；项目指令 `CLAUDE.md`/`AGENTS.md` | `pwsh -File install.ps1 -Target <对应 skills 目录> -Force`；让会话先读 `AGENTS.md` 与角色 `SKILL.md` |
| Codex | 通过项目 `AGENTS.md` 约束执行；技能目录按团队/宿主配置指定 | 使用 `-Target <按工具配置的技能目录>`；评审默认走 `prompt_only` 人工派发 |
| Cursor | 项目规则目录（如 `.cursor/rules`）承载流程约束，技能内容由 `install.ps1 -Target` 放到可读目录 | 以 `AGENTS.md` + `SKILL.md` 为行为边界；门禁仍由本地 `sdlc-gate.cjs` 执行 |
| OpenCode / 豆包工作台等 | 按各自技能/指令目录用 `-Target` 安装或符号链接 | 只要工具能读写工作区并执行 node/pwsh，即可复用同一协议 |
| 任意其他 Agent | 任何可发现 `SKILL.md` 并执行命令行的宿主 | 失败关闭边界在 `sdlc-gate`，不在宿主 UI |

两条边界：

- **安装面不是安全边界**：即使工具绕过了技能目录，`context build` 仍按 `contracts/roles/permissions.json` 校验角色、技能与输出类型并零写盘拒绝。
  - `AGENTS.md` 托管块也不替代门禁。
- **自动派发 `verified: true` 的前置**：需在目标工具上实际验证五项隔离能力并由人类登记。
  - 五项能力：新会话、只读沙箱、独立工作区、可核验会话 ID、子 Agent 派发。
  - 未验证前一律 `prompt_only`。
  - 当前仓库未声称任何第三方工具已完成实机验收，试点期须补充验收记录。
