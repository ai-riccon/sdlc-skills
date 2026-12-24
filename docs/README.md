# sdlc-skills 文档索引

本页是仓库内文档的总入口（索引化，不重复正文）。先读本页选择路径，再进入对应文件；所有门禁命令、角色边界与评审动作以 `contracts/` 与 `tools/gate` 为唯一事实源。

## 1. 我该读哪份文档？

| 你的身份 / 目标 | 入口 | 说明 |
|---|---|---|
| 第一次安装或升级 kit | [README.md](../README.md) · [quickstart.md](user-guide/quickstart.md) · [CONTRIBUTING.md](../CONTRIBUTING.md) | 5 分钟安装、配置 actors/runners、最小 0→1 闭环 |
| 查全部命令/参数/退出码 | [cli-reference.md](user-guide/cli-reference.md) | `sdlc-gate` v2.1.2 命令、选项、规则与退出码 |
| 按角色照着手册执行 | [role-playbooks/](user-guide/role-playbooks/) | R1 需求、R6 实现、R7 测试、R10 治理手册 |
| 从 v2.0 升级 / 了解 v3.0 | [v2-to-v2.1.md](migration/v2-to-v2.1.md) · [v2.1-to-v3.0.md](migration/v2.1-to-v3.0.md) | 备份、升级、新增失败处理、回滚与 v3 就绪预演 |
| 技术部门负责人 / 流程设计者 | [详细设计与全流程使用说明](design/sdlc-skills-detailed-design-and-usage-guide.md) · [v2.1 角色与评审指南](user-guide/roles-and-review-v2.1.md) | 完整设计、16 技能逐项规格、脚本、G0–G8 操作、权限边界、示例 prompt 与假设清单 |
| 查 §9.2 七项组织拍板结论 | [v2.1 组织拍板记录](governance/org-decisions-v2.1.md) | 角色/签批/strict/基线/工具绑定/例外审批/评审阈值与 adapter 白名单的已生效默认 |
| 按角色最小权限安装技能 | [角色技能包指南](user-guide/role-bundles-and-demo.md) | `scripts/install-role-bundle.ps1` 读取 `permissions.json`，只复制该角色可启动的 skill |
| 想先跑一遍 0→1 流程 | [0→1 离线演示](../examples/0to1-demo/README.md) | 不绑定任何 Agent 工具；演示角色越权拒绝、评审包、收敛缺口与人工终审卡 |
| 查看 2.1.0 落实证据 | [实施报告](reports/sdlc-skills-v2.1.0-implementation-report.md) · [v2.1 自动评测报告](reports/v21-eval-report.json) | 逐项落实、验证命令、默认值与未拍板项 |
| 修改模板 / 契约 / 门禁代码 | [CONTRIBUTING.md](../CONTRIBUTING.md) · [evals/README.md](../evals/README.md) | 单一事实源、禁止手改生成物、评测与变异测试口径 |
| 接入不同 Agent 工具 | [adapters/README.md](../adapters/README.md) | prompt-only 派发、子 Agent 自动派发适配器与安全边界 |

## 2. 文档分层

```text
README.md / CHANGELOG.md              面向使用者的安装、升级与版本说明
docs/README.md                        本索引
docs/user-guide/                      操作指南（角色、评审、技能包）
docs/design/                          详细设计与全流程使用说明（含 16 技能规格与示例 prompt）
docs/reports/                         实施与评测证据（含诚实性边界）
contracts/                            单一事实源（角色权限、规则、评审、可读性、阶段）
tools/gate/src/                       确定性门禁实现
evals/                                Golden / v2.1 专项评测与报告
examples/0to1-demo/                   工具无关的 0→1 演示
sdlc-install/                         安装器与 kit 快照（kit 内 docs 为项目侧交付）
```

## 3. 阅读顺序（新团队落地）

1. 读 [角色与评审指南](user-guide/roles-and-review-v2.1.md) 的“角色—skill 映射”和“关键评审节点”。
2. 用 `scripts/install-role-bundle.ps1 -Role R1 -TargetDir <dir>` 为每个角色生成最小技能包，不同角色不共享可写工作副本。
3. 按 [0→1 离线演示](../examples/0to1-demo/README.md) 在沙箱跑通：启动权限 → 阶段门 → 作者自检 → 独立评审 → 整改 → 人类终审。
4. 接入团队仓库前，先阅读 [adapters/README.md](../adapters/README.md) 确认你的 Agent 工具属于自动派发还是 prompt-only 通道。