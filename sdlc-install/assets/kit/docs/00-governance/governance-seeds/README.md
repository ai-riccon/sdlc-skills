# 治理种子文件

本目录提供项目严格治理模式的最小模板：

| 模板 | 目标位置 | 用途 |
| --- | --- | --- |
| `actors.yaml.template` | `.sdlc/actors.yaml` | 自然人、R1–R10 角色、签发公钥；存在即启用严格角色隔离 |
| `runners.yaml.template` | `.sdlc/runners.yaml` | Agent 工具适配器能力声明；默认保守 `prompt_only` |
| `config.yaml.template` | `.sdlc/config.yaml` | `strict`、评审轮次与高风险策略 |
| `constitution.yaml.template` | `.sdlc/constitution.yaml` | 项目级不可协商约束，纳入 handoff policy 哈希 |

> 模板不会被安装器自动复制为激活配置，避免示例公钥冒充生产身份；由项目负责人 R10 复制、填写真实公钥并在 R0 治理基座确认。