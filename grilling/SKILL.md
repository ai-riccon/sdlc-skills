---
name: grilling
description: 在需求模糊、口径不一、边界与异常不清时对用户进行高压追问澄清，逼出可验证业务口径。当用户说“帮我想清楚需求/拷问方案/把需求问透”时触发；不直接起草正式规格文档。
version: "2.0.0"
---

# 对抗式需求访谈（Grilling）

> 契约生成（pack 2.0.0 / kit 2.0.0 / 模板 v2.0），硬约束以 `contracts/` 与 `sdlc-gate` 为准。

## 1. 触发与不触发边界

- 触发：
  - 需求口径含糊、角色权限或状态分支不清
  - 写 PRD/MOD/FEAT 前的需求预澄清
  - 用户明确要求 grilling / 追问挑战假设
- 不触发：
  - 直接按已明确上游写 PRD/MOD/FEAT（用 sdlc-to-requirements）
  - 写代码或跑测试（用 sdlc-implement / test-driven-development）

## 2. 角色与上下游职责边界

| 维度 | 边界约定 |
|---|---|
| 主责 | 只提问、质疑假设、暴露矛盾与未决边界，输出访谈结论 |
| 上游（只读） | 用户原始想法、草稿或 PRD 草案（只读） |
| 下游接收 | sdlc-to-requirements（接收澄清结论与待入 open-questions 项） |
| 权限红线 | 不替用户拍板商业决策；不编造阈值或权限；答不上来的必须记开放问题 |
| 状态纪律 | 只写 `draft`/`in_review`；禁手写 `effective`，禁代填评审或签发人。 |

## 3. 上下文装配（唯一入口）

在目标项目根目录执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill grilling --feature <FEAT编号>
```

- 本技能以对话访谈为主，不批量加载规格模板与编码规则；只读用户草稿或上游相关段落。
- 复盘已有 FEAT 时可运行下方命令抽取上游角色/规则关键节作对照底稿。
- 执行前门禁：先读 `docs/standards/AGENTS.md` 与 `agent-collaboration-guideline.md` 明确适用规范；意图、上下文边界或规则冲突不清时停止并上报，不自行豁免。
- P0 上下文覆盖 100%（P0 语义卡全注入，机器 P0 给索引由门禁拦截）；非 P0 按技能相关性打分与预算（默认 1200 token，`--max-tokens` 可调）裁剪，省略 ID 见 `omittedNonP0Ids`。

## 4. 产出契约与模板入口

- 不直接产出受管业务规格文档；评审报告由 `review-submit` 自动生成。角色登记：`.sdlc/roles.yaml`，签发白名单：`.sdlc/owners.yaml`。

**硬约束要点**：
- 访谈顺序：资金精度与口径 → 角色权限 → 状态全分支与回退 → 并发/重复提交 → 失败补偿 → 留痕审计。
- 未闭环项写入正式文档开放问题表（open），禁止默认“应该没问题”。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
访谈纪要不走规格门禁；结论移交 sdlc-to-requirements 后统一执行 sdlc-gate lint。
```

- **退出码**：0=通过；1=违规（按 `rule_id` 修复）；2=环境/参数错（0 文档、未初始化 kit、未知参数、Node<20）；3=需后续动作（升级未迁移、基线被篡改）。
- **版本锁**：`lint` 校验 `kit-manifest.json` 与门禁版本一致，不一致报 `INSTALL-VERSION-LOCK`（exit 2），须先升级 kit。
- **规范符合性 review（必须执行）**：逐项核对适用规范，证据等级：实测/推断/猜测（未执行不得写通过）。
- **改动清单与漂移检查（必须执行）**：输出与交接须列出新增/修改/删除文件清单，核对改动落实且无漂移、引用与 Git 状态一致。

交付边界：

- 本技能交付辅助成果，移交对应规格技能或项目负责人；不得自行签发任何正式文档为已生效（签发一律由 .sdlc/owners.yaml 登记真人在独立评审通过后执行 `approve`）。
