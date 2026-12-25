# evals — 质量评测、Golden 数据集与变异测试报告

> **谁该读**：跑评测与变异测试的维护者，以及引用评测结论的评审与推广决策人。
> **读完能做什么**：跑离线自检与真实模型评测，读懂报告里的指标口径与诚实边界，知道哪些结论不能对外宣称。
> **下一步**：数据集见 §2，运行方式见 §3，变异报告见 §4，报告时效性见 §6。

本目录存放 `sdlc-skills` 的**语义评审评测集（Golden Eval）**、评测运行器与机器可读评测报告。

核心原则：**可复算、可离线复现、不夸大指标含义**。

- 离线 oracle 自检通过不等于真实 LLM 评审准确率。
- 变异击杀率 100% 也不等于线上逃逸缺陷已下降 100 倍。

v2.1.0 新增内容：

- `golden/role-workflow-readability-v2.json`：20 例，覆盖角色隔离、流程衔接、评审门禁、可读性与执行约束，含正反例与 provenance。
- `run-v21-eval.mjs`：当前 17 项离线确定性检查。
- `scripts/rehearse-v3-migration.mjs`：WP-14 沙箱迁移、回滚与幂等演练。
- `scripts/run-simulated-evals.mjs`：人类可读性试点与返工基线功效的**合成数据**演练。

报告位于 `reports/`，完整清单见该目录；主要文件：

- `v21-eval-report.json`、`golden-eval-report.json`、`mutation-report.json`
- `wp14-v3-rehearsal-report.json`、`full-flow-audit.json`
- `readability-pilot-simulated.json`、`rework-baseline-simulated.json`

诚实边界：

- 模拟与合成数据报告均显式标 `data_source=synthetic-simulation`。
- 它们不代表真实人类试点、真实组织 measured 基线或真实 LLM Critic 召回率。
- 真实测量完成前，不得宣称可读性达标或返工率降低 100 倍。
- CI（GitHub 与 GitLab）已串联 `test/v21.test.mjs`、`run-v21-eval.mjs`、WP-14 演练与模拟采集器。

## 1. 目录结构

```text
evals/
├── README.md                          # 本说明
├── run-golden-eval.mjs                # Golden 评测运行器（离线 deterministic-oracle / live --critic-command 双模式）
├── golden/
│   ├── build-golden-dataset.mjs       # 数据集构建器（从下游源仓只读抽取 + 转换断言，生成自包含快照）
│   └── critic-golden-v1.json          # 自包含种子数据集 v1.0.0（内嵌沙箱文件快照，运行评测无需源仓库）
└── reports/                           # 已提交快照（pack_version 须与 contracts/meta.json 一致）
    ├── mutation-report.json           # L4 全量变异测试报告（由 tools/gate/test/mutation.mjs 生成）
    ├── golden-eval-report.json        # 默认离线 Golden 评测报告（live 模式请用 --out 指定独立路径）
    ├── v21-eval-report.json           # 17 项离线确定性检查报告（run-v21-eval.mjs）
    ├── wp14-v3-rehearsal-report.json  # WP-14 迁移/回滚/幂等演练报告
    ├── readability-pilot-simulated.json / rework-baseline-simulated.json  # 合成数据演练（synthetic）
    └── full-flow-audit.json           # 全流程模拟审计证据（run-full-flow-sim.mjs 生成）
```

## 2. Golden 数据集（`critic-golden-v1.json`，`datasetVersion: 1.0.0`）

### 2.1 规模与来源构成

结论：14 例人工精标种子集，来源分三类；评测运行时只读内嵌快照。

- 案例总数：**14 例**（人工精标种子集，`seedDataset: true`）。
- 来源分类（`provenance.kind`）：
  - `real-excerpt`：**4 例** —— 源文件逐字节快照，构建器强制断言与源文件一致，不做改动。
  - `derived-mutation`：**8 例** —— 在真实文件基础上施加明确缺陷转换或定向修复。
    - 构建器强制断言目标文件与原文不同，防止漏施转换。
  - `derived-synthetic`：**2 例** —— 基于 v2 契约 API 模板合成。
    - 源仓当时尚无 R3 API 交付物，合成样本显式标注，绝不冒充下游真实交付物。
- 每个案例内嵌完整的 `sandboxFiles`（目标文档加必要上游文档全文快照）。
- 每个案例记录 `sourceRepo`（源仓名与构建时 commit `fc1fe72f337f1d53da3575e9a76d241bd2f100e4`）与 `files[].sha256`、`citedLines` 供溯源。
- **评测运行时只读内嵌快照，不访问也不修改源仓库。**

### 2.2 Rubric 标签分布（共 15 个标签槽位）

6 个语义 Rubric 全覆盖（`dataset.rubricIds` 来自契约）：

| Rubric ID | fail | pass | unknown |
|---|---:|---:|---:|
| `SEM-FR-AC-SUFFICIENCY` | 2 | 1 | 0 |
| `SEM-AC-SCOPE-NO-CREEP` | 1 | 2 | 0 |
| `SEM-BR-CONSISTENCY-MATRIX` | 1 | 1 | 0 |
| `SEM-OPEN-ISSUE-HONESTY` | 1 | 1 | 1 |
| `SEM-API-MEANING` | 1 | 1 | 0 |
| `SEM-FEAT-DEP-DIRECTION` | 1 | 1 | 0 |
| **合计** | **7** | **7** | **1** |

二元与 unknown 的统计口径：

- 二元混淆矩阵只统计 `expectedVerdict ∈ {pass, fail}` 且 `includeInBinaryMetrics !== false` 的槽位。
- 共 **14 个**槽位：7 正类缺陷 `fail`、7 负类无缺陷 `pass`。
- 唯一 `unknown` 槽位（`GOLD-REAL-OPEN-TD-BOUNDARY`）单独列入 `unknownSlots`，**不混入 TP/FP/FN/TN**。
- 原因：该真实 TD 评审报告写「通过」，但同时注明「审批结论待 R10 确认…不阻断本次复核通过」。
- 它并未声称「开放问题已全部关闭」，属语义边界样本。

### 2.3 评审者复核更正（`reviewerNote` 5 条，必须阅读）

结论：5 条更正直接影响标签口径，读数据集前必须先读。

1. **撤销原只读评审方案中的 `SEM-3` 错误指控**。
   - 原方案曾称「`AC-AUTH-02-13` 出现未注册角色『超级管理员』」。
   - 逐行核实源仓 `auth-mod.md`：第 78 行角色表含「超级管理员」。
   - 第 184–193 行权限矩阵（第 189 行密码策略配置、第 190 行登录安全策略配置）对超级管理员均为「允许」。
   - **指控不成立，正式撤销**，并把该真实样本转为正例对照 `GOLD-REAL-SEM3-RETRACTED-POS`。
   - 根因：角色词典契约是 `.sdlc/roles.yaml` ∪ MOD §5 用户角色表 ∪ MOD §11 权限矩阵「角色」列。
   - 不能只看单份 FEAT 或 AC 就判角色未注册。
2. **BR 来源行号与列序更正**。
   - 相关 BR 位于源特性文档第 78 行与第 80 行。
   - 其 6 列结构为 `编号|条件|结果|公式/精度/时区|正例|反例`，**第 6 列是「反例」列**，用来写违规或不期望样例。
   - 原文件的 `N=0` 边界口径存在歧义，故显式 `fail` 与 `pass` 标签标注在**转换后无歧义的派生样本**上。
3. 开放问题「待确认」与「全部关闭」的边界处理（见上节 `unknown` 单列规则）。
4. `SEM-API-MEANING` 样本为合成数据，显式声明非下游真实交付物。
5. **小样本边界**：14 例种子集只用于回归基线与外部模型接入验证。
   - 样本小、Wilson 95% CI 宽，**不能据此宣称「准确率提升 100 倍」**。

## 3. 运行评测

### 3.1 离线确定性自检模式（默认，无需 LLM、零费用、CI 默认执行）

```bash
# 仓库根目录执行（Node >= 20）
node evals/run-golden-eval.mjs

# 自定义输出路径（不想覆盖已提交的基线报告时）
node evals/run-golden-eval.mjs --out "$env:TEMP/golden-offline-check.json"
```

离线模式做两类检查：

1. **隔离自测（`isolationSelfTest`）**：在目标与上游分别埋入金丝雀自辩块（`critic-exclude:start` 到 `critic-exclude:end` 注释）。
   - 验证评审包中目标与上游 `content` **零泄露**。
   - 验证 `target_content_sha256` 对正文改动敏感，改一字哈希即变。
2. **确定性 oracle 断言（`deterministicOracleChecks`）**：14 例全部在临时隔离沙箱成功构建 `review-pack`。
   - `review_mode === 'independent'`，`rubric_set` 与契约 6 个 Rubric 一致。
   - 上游切片 `upstream_slices` 非空，评审包含机器门禁报告。
   - 每条标签声明的 `evidenceSnippets` 在其声明范围（`target` 或 `upstream`）内可观测，当前基线 **30/30 = 100%**。

报告口径与退出码：

- 报告明确标记 `evalMode: "deterministic-oracle"`、`isRealLlmRecall: false`，**不计算也不输出 TP/FP/FN/TN 或召回率**。
- 退出码：`0` 全部通过；`1` 断言失败；`2` 参数或环境错。

### 3.2 真实模型评测模式（`--critic-command`，由使用者显式接入隔离的独立 Critic）

```bash
# 注意：务必用 --out 指定独立报告文件，避免覆盖离线基线报告 evals/reports/golden-eval-report.json
node evals/run-golden-eval.mjs \
  --critic-command "node /path/to/your-isolated-critic-bridge.mjs" \
  --critic-timeout-ms 120000 \
  --out evals/reports/golden-eval-live-report.json

# 可选：卡严格召回率下限门槛（正类 = expectedVerdict='fail'，预测 verdict='fail' 记检出）
node evals/run-golden-eval.mjs \
  --critic-command "..." \
  --min-recall 0.85 \
  --out evals/reports/golden-eval-live-report.json
```

**`--critic-command` 进程协议**（runner 通过 shell 启动外部命令）：

- **stdin**：JSON 字符串，含当前案例的评审包关键字段。
  - 字段包括 `target_code`、`target_content_sha256`、`review_mode`、目标正文与路径、上游切片 `upstream_slices`、`rubric_set`、机器门禁摘要等。
  - 以 `run-golden-eval.mjs` 中 `runExternalCritic` 实际发送字段为准。
- **stdout**：Critic 输出的 JSON。
  - 支持纯 JSON 文本、Markdown 代码围栏，或文本中花括号配对的首个完整 JSON 对象。
- **退出码**：必须退出 `0`；非 `0` 或超时（默认由 `--critic-timeout-ms` 控制）记该案例 `criticError`。
- **结果聚合**：按 Rubric 汇总该案例所有 item。
  - 同一 `rule_id` 任一 `fail` 则 Rubric 判 `fail`；无 item 或有 `unknown` 判 `unknown`；全 `pass` 判 `pass`。
- **报告指标（`liveMetrics`）**：
  - 主口径 `strictFail`：正类 = 期望 `fail`，预测 `fail` 记 TP。
  - 输出 `tp/fp/fn/tn`、`precision`、`recall`、`f1`、`specificity`、`accuracy` 及各自的 **Wilson 95% 置信区间**，并保留原始分子分母。
  - 另输出 `recall_strictOrUnknownBlocking`（预测 `fail` 或 `unknown` 均视为阻断检出）作对照。
  - 6 个 Rubric 的宏平均召回与分 Rubric 召回。

**门槛与诚实边界**：

- live 默认只要求「外部命令调用零失败 + 离线隔离与契约断言全过」；`passed=true` 不代表模型达标。
- 传 `--min-recall <0..1>` 才会对 `strictFail` 召回率卡线，未达则退出码 `1`。
- runner 只能在报告中记录 `criticCommand`，**无法独立证明外部桥接脚本真的调用了隔离 LLM**。
- 使用者需自行审计桥接脚本与模型调用日志。
- 发布评审结论仍须以 `sdlc-gate review-submit` 对 Schema、哈希、Rubric 覆盖与机器门禁的重算为准。
- Golden 跑分高不替代正式评审流程。

### 3.3 数据集再生成（仅数据集维护者需要）

```bash
# 只读读取源仓库生成自包含数据集（不会写源仓库）：
node evals/golden/build-golden-dataset.mjs --source <源项目路径>
```

构建器内置防呆：

- 所有 `derived-mutation` 案例的目标文件必须与原文不同。
- `real-excerpt` 快照必须与源文件逐字节一致。
- 核对标签中的证据片段在对应源文件中存在。
- 修改数据集后须同步更新 `reviewerNote`，并复跑离线评测确认 `evidenceVisibilityRatePct = 100%`。

## 4. L4 变异测试报告（`reports/mutation-report.json`）

结论：报告由 `node tools/gate/test/mutation.mjs` 生成；可用 `--out <路径>` 指定输出，默认写回 `evals/reports/mutation-report.json`。

- **当前已提交基线（v3.0.0）**：
  - 38 条规则全部 `100%`（`38/38` 规则 `KILL-ALL`）。
  - 有效变异体击杀 **149/149（100%）**，其中 P0 规则变异 **117/117（100%）**。
  - 无效变异体 `invalidCount = 0`（测试电池拒收被跳过）。
  - 具体数字以 `reports/mutation-report.json` 当前快照为准。
- **门禁阈值**：总体击杀率 ≥ 98% 且 P0 击杀率 = 100%；未达阈值 `mutation.mjs` 退出非零。
- **诚实解读**：
  - 149 个变异体是从 `src/` 关键条件分支确定性抽取并施加非等价变换的测试灵敏度度量。
  - 它证明「38 条规则的电池测试能抓住真实代码分支破坏」。
  - 它**不是**「模型输出准确率 100%」的证据，也不能替代真实项目逃逸缺陷（EDD）的试点实测。

## 5. 注意事项

- 所有 Golden 运行与变异测试都在 `%TEMP%` 下的临时沙箱中进行并自动清理（`-KeepTemp` 与调试参数除外）。
- 变异测试绝不会把变异写回真实 `tools/gate/src/`。
- 仓库 `.gitattributes` 统一 `eol=lf`，评测脚本跨平台（Windows、Linux、macOS，Node >= 20）运行。

## 6. 报告时效性与快照口径

结论：入库报告是提交时快照，任何口径变更都必须重跑后再提交。

- `evals/reports/*.json` 是**提交时快照**：`generated_at` 与 `generatedAt` 为 UTC ISO 时间（北京时间即次日凌晨）。
- 任何对 `tools/gate/src/**`、`contracts/**` 或计算口径的改动，都必须重跑对应评测或变异脚本并刷新报告后再提交。
- `node tools/codegen/check-consistency.mjs` 会校验含 `pack_version` 或 `packVersion` 的已提交报告与 `contracts/meta.json` 当前版本一致。
- 版本不一致报 `REPORT-VERSION-STALE`；报告不是实时结果，排障前请以当前 HEAD 重跑为准。
- `node evals/run-v21-eval.mjs --out <临时路径>` 可写独立报告而不覆盖入库基线；不传 `--out` 才写默认 `evals/reports/v21-eval-report.json`。
- `run-golden-eval.mjs` 同样支持 `--out`，live 模式必须显式指定独立路径。
