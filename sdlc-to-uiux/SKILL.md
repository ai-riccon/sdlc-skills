---
name: sdlc-to-uiux
description: 编写界面信息架构、交互/视觉标注、文案清单与 10 种界面状态规格。写 UI 规格/交互说明/状态稿清单时触发；不生成海报图片。
version: "3.0.0"
---

# UI/UX 设计规格编写（UIUX）

> pack 3.0.0/kit 3.0.0/模板 v2.1；硬约束见 `contracts/` 与 `sdlc-gate`。

## 1. 触发与不触发边界

- 触发：编写 UIUX 设计规格；补齐加载/空态/异常/权限/长文本状态表；定义文案与字段展示映射。
- 不触发：生成海报/插画（用图像生成工具）；写接口路径或表结构（用 sdlc-to-api / sdlc-to-database）。

## 2. 角色与上下游职责边界

- 主责：设计信息架构、交互流程、标注、10 状态与文案映射
- 启动授权：仅 R5 可执行；权限唯一事实源 `contracts/roles/permissions.json`，越权由 `context build` 拒绝并零写盘。
- 上游：已生效 FEAT（填 `对应特性`、`对应需求`）
- 下游：前端开发（sdlc-implement）与测试走查
- 红线：禁删改 10 状态列名；不适用须写具体原因而非留空或全 `—`；禁私造上游未定义角色
- 状态：只写 `draft`（`in_review` 由评审工具写；`reviewed` 仅 TC/BUG 经 `review-card-sign` 写）；禁手写 effective/reviewed、代签、改摘要行。

## 3. 上下文装配（唯一入口）

项目根执行：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-uiux --role R5 --actor <actor-id> --feature <FEAT编号>
```

- `context build --feature <FEAT编号>` 获取 10 状态真实性 P0 规则、术语一致性与上游 FEAT 切片。
- **必读 references**：`references/design-guidance.md`、`references/domain-guide.md`、`references/grilling-questions.md`（先读相关章节）。
- P0 全注入；非 P0 按相关性在 1200 token 内裁剪（`--max-tokens` 调，省略见 `omittedNonP0Ids`）。

**执行前门禁（不通过仅报阻断原因与待澄清问题，不写文件）**：
- **意图范围**：不明先只读排查，唯一可推断时列依据并**经用户确认才写**；多候选或无法推断即停，**不明确不写文件**。
- **冲突阶段**：核对编号/路径/状态/归属与上游生效；已生效目标先判阶段（开发前/开发中/验收后），矛盾即停；下游不改上游，变更走 CR。
- **规范上下文**：先读 `docs/standards/AGENTS.md` 与必读 `references/`，核对上游生效；不足/未生效即停列缺口，**禁编造/推测**。
- **澄清前置（内联）**：按 sdlc-grilling 与 `references/grilling-questions.md` 分轮澄清给推荐结论，确认后写；无需先启动 sdlc-grilling，未决项记开放问题。

## 4. 产出契约与模板入口

模板在 `docs/00-governance/templates/`（Codegen 生成，禁手改）：

- UIUX：`uiux-spec-template.md`（`^[a-z0-9]+-uiux-\d{3}-[a-z0-9-]+\.md$`；docs/design/；必填：对应需求、对应特性）

**硬约束要点**：
- 强制 10 状态列（`contracts/uiux/states.json`）：初始加载、加载中、空数据、部分数据、加载失败、无权限、只读、禁用、长文本、超长列表。
- 异常文案与 API 错误码语义一致，不暴露堆栈/SQL；展示字段与契约 camelCase 字段有明确映射。
- 卡号/手机号等敏感展示写明掩码规则，符合三级等保与数据安全 P0 红线。
- 设计基线输入：内置 `references/design-guidance.md`（必须参考）与可选 `ui-ux-pro-max` 设计基线库；提问与字段参考 `references/grilling-questions.md` 和 `references/domain-guide.md`。

## 5. 门禁、隔离评审与真人签发

门禁自检：

```bash
node docs/00-governance/scripts/sdlc-gate.cjs lint --path <UIUX 文档路径>
node docs/00-governance/scripts/sdlc-gate.cjs trace --repo-root .
```

- **退出码**：0 通过；1 规则违规；2 环境/参数/版本锁（INSTALL-VERSION-LOCK 升 kit）或未知参数；3 待后续动作。
- **执行后自检与规范 review（必做）**：记录命令/退出码/证据等级；对照规范/模板/references 逐项判定「符合/不适用/存在例外」+条款号+证据；「必须」不符先修正，否则登记例外并停交接；未执行禁写通过。
- **改动清单与漂移检查（必做）**：列出增删改文件与摘要，核对落实/位置/无冲突重复遗漏及文档/脚本/版本/测试/引用一致；涉 Git/发布核对工作区/提交/远端；漂移如实说明并处理，未处理停交接，**不得称已完成**。
- **交付**：状态、改动清单与漂移结论、自检退出码、评审要点、待确认项、下一步（签发型→approve；非签发型→§6 签终审卡）；不得改 effective/代签/改评审结论。

隔离评审、整改与真人签发见 §6（仅 UIUX 走 approve，其他类型拒绝且零写盘）。

## 6. 独立评审

1. `review-self --file <路径> --role <角色> --actor <作者>`：自检，不替代独立评审。
2. `review-prepare --file <路径> --skill sdlc-to-uiux --role <角色> --actor <作者> --run <本技能租约>`：runner 验证通过才派发，否则停下交人类按 `.sdlc/reviews/<code>/prompt-rN.md`。
3. `review-submit --file <路径> --report <结果> --role <评审角色> --actor <派发人>`：不通过按 findings 整改；3 轮 `REVIEW-ROUND-LIMIT` 升级 R2/R10；目标变更 `REVIEW-RESULT-STALE`。
4. accept 后 `review-card` 生成终审卡，非作者授权人类 `approve`（双签为组织可选，非机器强制）。
