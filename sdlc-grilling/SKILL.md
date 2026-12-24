---
name: sdlc-grilling
description: 在需求模糊、口径不一、边界与异常不清时对用户进行高压追问澄清，逼出可验证业务口径。当用户说“帮我想清楚需求/拷问方案/把需求问透”时触发；不直接起草正式规格文档。
version: "2.0.0"
---

# 对抗式需求访谈（Grilling）

> 契约生成（pack 2.0.0 / kit 2.0.0 / 模板 v2.0），硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：
  - 需求口径含糊、角色权限或状态分支不清
  - 写 PRD/MOD/FEAT 前的需求预澄清
  - 用户明确要求 sdlc-grilling / 对抗式需求拷问 / 追问挑战假设
- 不触发：
  - 直接按已明确上游写 PRD/MOD/FEAT（用 sdlc-to-requirements）
  - 写代码或跑测试（用 sdlc-implement / sdlc-test-driven-development）

## 2. 角色与上下游职责边界

| 维度 | 边界约定 |
|---|---|
| 主责 | 只提问、质疑假设、暴露矛盾与未决边界，输出访谈结论 |
| 上游（只读） | 用户原始想法、草稿或 PRD 草案（只读） |
| 下游接收 | sdlc-to-requirements（接收澄清结论与待入 open-questions 项） |
| 权限红线 | 不替用户拍板商业决策；不编造阈值或权限；答不上来的必须记开放问题 |
| 状态纪律 | 起草阶段只写 `draft`（`in_review` 由 `review-submit` 或评审流程写入）；禁手写 `effective`，禁代填评审或签发人，禁手改头部粗体摘要行。 |

## 3. 上下文装配（唯一入口）

在目标项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-grilling
```

- 本技能以对话访谈为主，不批量加载规格模板与编码规则；只读用户草稿或上游相关段落。
- 新想法尚无 FEAT 时直接运行下方基础命令即可，禁止编造编号；复盘已有特性时可附加 `--feature <已存在的FEAT编号>` 抽取上游角色/规则关键节作对照底稿。
- 执行前先读 `docs/standards/AGENTS.md` 明确适用规范；意图或边界不清时停手上报，不自行豁免。
- P0 卡片 100% 覆盖注入；非 P0 按相关性在默认 1200 token（`--max-tokens` 可调）预算内裁剪，省略项见 `omittedNonP0Ids`。

## 4. 产出契约与模板入口

- 不直接产出受管业务规格文档；评审报告由 `review-submit` 自动生成。角色登记：`.sdlc/roles.yaml`，签发白名单：`.sdlc/owners.yaml`。

**硬约束要点**：
- 访谈顺序：资金精度与口径 → 角色权限 → 状态全分支与回退 → 并发/重复提交 → 失败补偿 → 留痕审计。
- 未闭环项写入正式文档开放问题表（open），禁止默认“应该没问题”。

## 5. 门禁、隔离评审与真人签发

门禁自检：

- 门禁说明：访谈纪要不走规格门禁；结论移交 sdlc-to-requirements 后统一执行 sdlc-gate lint。
- **退出码与版本锁**：0=通过；1=规则违规（按 rule_id 修复）；2=环境/参数/版本锁（`INSTALL-VERSION-LOCK` 须先升级 kit）或未知参数；3=需后续动作（迁移确认等）。
- **必做自检与披露**：逐项核对规范符合性（证据分实测/推断/猜测，未执行禁写通过）；交接列出全部改动文件清单并确认无漂移。

交付边界：

- 本技能交付辅助成果，移交对应规格技能或项目负责人；不得自行签发任何正式文档为已生效（签发一律由 .sdlc/owners.yaml 登记真人在独立评审通过后执行 `approve`）。
