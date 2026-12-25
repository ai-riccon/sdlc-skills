# CI 外部审计锚点配置（GitHub Actions / GitLab CI）

> **谁该读**：配置严格模式 `audit_anchor: external` 的 CI 负责人，以及 R10 治理负责人。
> **读完能做什么**：把审计锚点放到仓库外并跨流水线持久化，避开 `AUDIT-ANCHOR-POLICY` 与 `AUDIT-ANCHOR-MISMATCH`。
> **下一步**：先看 §1 约束，再按 §2 或 §3 抄示例，最后用 §4 验证。

适用范围：严格模式项目 `audit_anchor: external`。v2.1.6 起门禁强化了两点：

- 外部锚点文件**必须位于项目仓库之外**。仓库内路径即使存在也会被 `AUDIT-ANCHOR-POLICY` 或 `AUDIT-ANCHOR-MISMATCH` 拒绝。
- 这条规则防止同仓写者同时改写审计链与锚点。
- 首次建锚可用 `audit push --init-anchor` 显式 bootstrap，仅在锚点文件**不存在**时跳过缺失校验。
- 锚点一旦存在，push 仍必须与旧锚点前缀一致，否则拒绝覆盖。

## 1. 锚点工作原理

结论：三类动作的校验与写入行为如下表。

| 动作 | 行为 |
|---|---|
| `audit push --url <接收端> --token <token>` | 先校验本地 hash-chain 与既有外部锚点一致（前缀绑定）→ POST 全部事件到接收端 → HTTP 2xx 后更新 `SDLC_AUDIT_ANCHOR_FILE` 锚点（`count/root_hash/pushed_at/http_status/url`，写入使用 curl） |
| `audit push --init-anchor`（仅首次） | 要求同时设置 `SDLC_AUDIT_ANCHOR_FILE`；允许锚点文件尚不存在，将当前链头写成初始锚点 |
| `audit verify` / `exec preflight` / `stage-check G0/G4/G5` | 校验 hash-chain 连续且自洽，比对本地链前缀与外部锚点；缺失/不一致报 `AUDIT-ANCHOR-MISMATCH`（租约校验处附 `AUDIT-ANCHOR-POLICY`） |

**关键约束**

1. `SDLC_AUDIT_ANCHOR_FILE` 必须是仓库外路径，例如自托管 Runner 的 `D:\sdlc-anchor\anchor.json`，或 CI 临时目录恢复出来的仓库外文件。
2. 锚点必须具备**跨流水线持久化**能力：自托管 Runner 使用仓库外持久化目录。
3. 临时 Runner（如 GitHub 托管 Runner）必须在 job 前从外部存储恢复锚点、job 后回写。
4. 示例中的 `<restore>` 与 `<persist>` 步骤需替换为企业对象存储、缓存或制品库命令。
5. `SDLC_AUDIT_URL`、`SDLC_AUDIT_TOKEN` 走 CI Secret，不写入仓库；`--init-anchor` 只允许在受信任的首次初始化 job 执行。
6. 未配置外部锚点时，只能在 `.sdlc/config.yaml` 写 `audit_anchor: not_configured` 加非空 `audit_anchor_reason` 书面豁免。
7. **推广试点不满足该豁免**：`scripts/check-pilot-readiness.mjs --require-external-anchor` 会把豁免判为 error。

## 2. GitHub Actions 示例（Windows Runner；自托管持久锚点）

```yaml
name: sdlc-gate-ci
on: [push, pull_request]

concurrency:
  group: sdlc-gate-${{ github.ref }}
  cancel-in-progress: false

jobs:
  verify-windows:
    runs-on: [self-hosted, windows]
    env:
      # 仓库外持久化路径（由 Runner 服务账号独占写权限）
      SDLC_AUDIT_ANCHOR_FILE: ${{ vars.SDLC_AUDIT_ANCHOR_FILE }}
      SDLC_AUDIT_URL: ${{ secrets.SDLC_AUDIT_URL }}
      SDLC_AUDIT_TOKEN: ${{ secrets.SDLC_AUDIT_TOKEN }}
    steps:
      - uses: actions/checkout@v4
      - name: Install gate deps / build
        run: |
          Push-Location tools/gate
          npm ci
          Pop-Location
          node tools/gate/scripts/build.mjs
      # 首次初始化：仅在锚点文件不存在时由受信任 job 人工触发一次，之后删除本步骤
      # - name: Bootstrap external audit anchor (first time only)
      #   run: node docs/00-governance/scripts/sdlc-gate.cjs audit push --url "$env:SDLC_AUDIT_URL" --token "$env:SDLC_AUDIT_TOKEN" --init-anchor
      - name: Audit chain verify (anchored)
        run: node docs/00-governance/scripts/sdlc-gate.cjs audit verify
      - name: Project gates / tests
        run: |
          # 项目自身的阶段门/测试步骤（节选）
          pwsh -NoProfile -File scripts/test-pack.ps1
      - name: Push audit events and update external anchor
        run: node docs/00-governance/scripts/sdlc-gate.cjs audit push --url "$env:SDLC_AUDIT_URL" --token "$env:SDLC_AUDIT_TOKEN"
```

> 临时托管 Runner（`runs-on: windows-latest`）没有持久磁盘。
> 需要在 `Audit chain verify` 前从企业对象存储或制品库恢复 `SDLC_AUDIT_ANCHOR_FILE`，在 `Push` 后上传新锚点。
> 未恢复或文件缺失会 fail-closed，这是预期行为。

## 3. GitLab CI 示例（自托管 Windows Runner；仓库外持久锚点）

```yaml
stages:
  - verify

variables:
  # 仓库外路径示例；按 Runner 实际盘符/目录调整
  SDLC_AUDIT_ANCHOR_FILE: 'C:\sdlc-anchor\anchor.json'

sdlc-gate-windows:
  stage: verify
  tags: [windows]
  resource_group: sdlc-gate-windows
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
    - if: '$CI_COMMIT_BRANCH'
  before_script:
    - node -e "const m = Number(process.versions.node.split('.')[0]); if (m < 20) process.exit(1)"
    - if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  script:
    # 首次初始化（仅受信任人工 pipeline 执行一次）：
    # - node docs/00-governance/scripts/sdlc-gate.cjs audit push --url $env:SDLC_AUDIT_URL --token $env:SDLC_AUDIT_TOKEN --init-anchor
    - node docs/00-governance/scripts/sdlc-gate.cjs audit verify
    - if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    # ... 其余门禁/测试步骤 ...
    - node docs/00-governance/scripts/sdlc-gate.cjs audit push --url $env:SDLC_AUDIT_URL --token $env:SDLC_AUDIT_TOKEN
    - if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
```

GitLab 侧配置要点：

- 在 CI/CD Variables 配置 `SDLC_AUDIT_URL` 与 `SDLC_AUDIT_TOKEN`，并勾选 Masked 与 Protected。
- 临时 Runner 用 CI 缓存或制品库恢复与回写锚点，且路径必须仍在仓库外。

## 4. 验证与排障

结论：两条命令分别验证锚点一致性与试点就绪度。

```powershell
# 验证当前锚点与本地链前缀一致（需要 SDLC_AUDIT_ANCHOR_FILE）
node docs/00-governance/scripts/sdlc-gate.cjs audit verify
# 团队/试点就绪检查（要求 external + 仓库外锚点文件存在）
node scripts/check-pilot-readiness.mjs --project-root D:\work\demo-app --require-external-anchor
```

| 现象 | 原因 | 处理 |
|---|---|---|
| `外部审计锚点文件不存在` | 未恢复持久化锚点或路径写错 | 检查 Secret/Variable 与持久化目录；首次使用 `--init-anchor` bootstrap 并回写 |
| `外部审计锚点位于仓库内` / `必须位于仓库外` | 锚点路径落在 workspace/仓库目录 | 改为仓库外持久化目录或临时目录 |
| `AUDIT-ANCHOR-MISMATCH` | 本地链被重写/截断，或锚点未随 push 更新 | 以远端真实锚点为准排查；禁止手工伪造锚点文件 |
