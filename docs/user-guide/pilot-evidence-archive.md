# 试点与推广证据归档规范

本页定义“真实 0→1 试点”与推广前置的 **7 项证据** 文件格式、门槛与校验方式。仓库只提供校验器与采集工具，**不得用模拟/合成数据冒充真实证据**；`scripts/check-promotion-evidence.mjs` 只校验结构/门槛/版本，不能独立证明内容真实，推广前须由 R10 与独立评审人抽查原始记录、CI 产物与抽样样本。

## 1. 证据目录与校验命令

- 默认目录：`evals/pilot-evidence/`（可 `--evidence-dir <dir>` 指向企业归档目录）。
- 当前仓库状态：**0/7 项真实证据已采集**（脚本如实报 `missing=7`，`--require` 返回 exit 1）；采集完成后将文件放入证据目录再跑：

```powershell
node scripts/check-promotion-evidence.mjs                    # 报告状态（exit 0）
node scripts/check-promotion-evidence.mjs --require          # 推广前置门：未齐备 exit 1
node scripts/check-pilot-readiness.mjs --project-root D:\work\demo-app --require-external-anchor --out evals/pilot-evidence/org-readiness.json
```

> 所有证据的 `pack_version` 必须等于当前 `contracts/meta.json` 的 `packVersion`；代码变更后须按新版本重新采集/复核，旧版本证据会被判 `invalid`。

## 2. 7 项证据与字段要求

| 项 | 文件（`evals/pilot-evidence/`） | 关键门槛 |
|---|---|---|
| 真实 0→1 试点 | `real-pilot-0to1.json` | `kind=real-pilot-0to1`、`is_real_project=true`、`project_name/executed_at/owner/result_summary` 非空、`stages_covered` 覆盖 G0–G8、`evidence_links` 非空、版本匹配 |
| measured 返工基线 | `rework-baseline-measured.json` | `source=measured`、`is_real_org_baseline=true`、`frozen=true`、`frozen_by/generated_at/frozen_at` 非空、`window_days >= 28` 或 `releases >= 2`、版本匹配 |
| 真人可读性试点 | `readability-pilot-real.json` | `is_real_human_pilot=true`、`documents >= 30`、`readers_per_document >= 3`、`question_accuracy >= 0.95`、`reading_time_reduction >= 0.3`、`conducted_by/generated_at` 非空、版本匹配 |
| 第三方 Agent adapter 实机验收 | `adapter-acceptance.json` | `tool/evidence_path/accepted_by/accepted_at` 非空、`verified=true`、`capabilities` 五项全 true（`subagent_dispatch/fresh_context/read_only_sandbox/separate_workspace/verifiable_session_id`）、版本匹配 |
| CI 外部审计锚点 | `ci-audit-anchor.json` | `mode=external`、`anchor_location_outside_repo=true`、`verified=true`、`provider/anchor_location/pushed_at/evidence_path` 非空、版本匹配；配置方法见 [ci-audit-anchor.md](ci-audit-anchor.md) |
| 组织就绪自检 | `org-readiness.json` | 由 `check-pilot-readiness.mjs --out` 生成：`schema_version=pilot-readiness/v1`、`ok=true`、`summary.strict=true`、`summary.audit_anchor=external`、`summary.r10_active_humans >= 2`、`summary.roles_missing=[]`、版本匹配 |
| 语义质量人工抽样 | `semantic-quality-sample.json` | `is_real_human_sample=true`、`sampled_documents >= 5`、`independent_reviewers >= 2`、`non_author_reviews=true`、`false_pass_count/escaped_defect_count` 为非负整数、`sample_method/reviewed_by/conclusion/generated_at` 非空、版本匹配 |

### 语义质量人工抽样（防“门禁绿但语义空洞”）

- 抽样对象：试点中已通过机器门禁并签发的受管文档（至少 5 份，覆盖需求/设计/任务/测试/发布等主要类型）。
- 复核方式：由非作者、且未参与原评审的 ≥2 名真人按业务正确性/可执行性抽查，记录“门禁通过但语义不达标”的 `false_pass_count` 与下游逃逸缺陷 `escaped_defect_count`；`conclusion` 写明是否接受当前门禁阈值及整改项。
- 任何 `false_pass_count > 0` 必须给出原因与后续门禁/评审改进计划，不得只写“通过”。

## 3. 最小示例（字段示意，非真实证据）

```json
{
  "kind": "real-pilot-0to1",
  "is_real_project": true,
  "project_name": "your-real-project",
  "executed_at": "2027-01-15T10:00:00+08:00",
  "owner": "姓名/角色",
  "result_summary": "G0–G8 全流程实际交付与返工数据摘要（含未达标项）",
  "stages_covered": ["G0","G1","G2","G3","G4","G5","G6","G7","G8"],
  "evidence_links": ["<CI 产物/评审记录/交付物路径>"],
  "pack_version": "2.1.6"
}
```

其余 6 项字段按 §2 表格填写；`org-readiness.json` 直接使用命令输出，无需手写。

## 4. 推广判定

- `node scripts/check-promotion-evidence.mjs --require` 通过只代表“证据齐备且达标”，不等于“已证明真实”；R10 须在推广评审中附原始记录抽查结论。
- 若任一项为 `missing`/`invalid`：保持**有条件推荐（先试点）**结论，不得向技术部门宣称已完成推广验证。
- 仍需跟进的组织事项：真实试点、实测基线、真人可读性、真实 LLM Critic 召回率、第三方 adapter 验收、CI 外部锚点部署（均非仓库代码可替代）。
