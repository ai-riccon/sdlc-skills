import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TASK, cleanupTemp, cloneProject, createCleanProject, findingsOf, mutateDoc, readText,
  removeFile, replaceOnce, runGate, writeText,
} from './helpers/sandbox.mjs';

let base;
before(() => { base = createCleanProject({ prefix: 'sdlc-ctx-base-' }); });
after(() => { if (base) cleanupTemp(base.root); });

const TASK_CODE = DEFAULT_TASK;

function genRegion(raw) {
  const b = raw.indexOf('<!-- SDLC:GENERATED:BEGIN -->');
  const e = raw.indexOf('<!-- SDLC:GENERATED:END -->');
  assert.ok(b >= 0 && e > b, '缺少生成区标记');
  return raw.slice(b, e + '<!-- SDLC:GENERATED:END -->'.length);
}

function prdDoc() {
  return `---
code: PRD-100
template_version: v4.0
version: v1.1
title: 测试需求总纲
---

# 测试需求总纲

> 本文由 Agent 生成，依据 2026-12-29-pilot-brief；PRD_AGENT_NOISE。

## 1. 项目背景与目标

PRD_BACKGROUND_NOISE 项目背景。

## 5. 全局业务规则

<!-- table:rule-list -->

| 编号 | 条件 | 结果 | 适用模块 | 正例 | 反例 |
| --- | --- | --- | --- | --- | --- |
| GBR-01 | 任意调用 | 返回统一结果码 0 与 100001/100005 | MOD-AUTH | 成功返回 0 | 失败返回 100001 |
| GBR-02 | 其他模块调用 | PRD_OTHER_RULE_NOISE | MOD-OTHER | 其他 | 其他 |

## 8. 业务侧的总体要求

PRD_GENERAL_REQUIREMENT_NOISE。

## 变更记录

| 版本 | 日期 | 修改人 | 变更说明 |
| --- | --- | --- | --- |
| v1.0 | 2026-12-29 | Agent | CHANGE_RECORD_NOISE |
`;
}

function modDoc() {
  return `---
code: MOD-AUTH
template_version: v4.0
version: v1.1
title: 账户认证模块需求
所属总纲: PRD-100
---

# 账户认证模块需求

> 本文由 Agent 生成，依据 PRD-100；MOD_AGENT_NOISE。

## 3. 背景与目标

MOD_BACKGROUND_NOISE。

## 7. 业务规则清单

<!-- table:rule-list -->

| 编号 | 条件 | 结果 | 公式/精度/时区 | 正例 | 反例 |
| --- | --- | --- | --- | --- | --- |
| BR-AUTH-01-01 | 持卡人完成实名核验且卡片正常 | 冻结卡片并返回结果码 100003 | 规则值按整数；时区 UTC+8 | 实名用户冻结成功 | 未核验冻结被拒 |
| BR-AUTH-01-02 | 其他规则 | MOD_OTHER_RULE_NOISE | 无计算 | 其他 | 其他 |

## 9. 非功能需求（业务口径）

- 持久化：重启后仍可查询（验证方式：重启后查询）。
- 页面交互表现：MOD_PAGE_INTERACTION_SHOULD_DROP；文案为中文。

## 10. 数据需求（业务信息与留痕）

MOD_DATA_SECTION_NOISE。

## 11. 权限矩阵

<!-- table:role-matrix -->

| 角色 | 权限项 | 数据范围 | 说明 |
| --- | --- | --- | --- |
| 本地用户 | 创建、查询与删除 | 本机全部数据 | 无登录与权限区分 |

## 12. 外部交互需求

- 书签管理能力：统一结果结构结果码 0、100001、100003、100005。
- 页面交互：MOD_PAGE_EXTERNAL_SHOULD_DROP。

## 18. 变更记录

| 版本 | 日期 | 修改人 | 变更说明 |
| --- | --- | --- | --- |
| v1.0 | 2026-12-29 | Agent | CHANGE_RECORD_NOISE |
`;
}

function featDoc() {
  return `---
code: FEAT-AUTH-01
template_version: v4.0
version: v1.1
title: 卡片冻结特性
所属模块: MOD-AUTH
所属总纲: PRD-100
---

# 卡片冻结特性

> 本文由 Agent 生成，依据 PRD-100；FEAT_AGENT_NOISE。

## 1. 业务概述

FEAT_OVERVIEW_NOISE。

## 4. 功能需求

<!-- table:fr-list -->

| 编号 | 功能需求 | 优先级 |
| --- | --- | --- |
| FR-AUTH-01-01 | 系统应支持创建冻结记录并返回编号与时间。 | P0 |
| FR-AUTH-01-02 | 系统应校验卡片号与冻结原因后返回结果码。 | P0 |
| FR-AUTH-01-03 | 其他前端页面功能。 | P1 |

## 5. 业务规则

| 编号 | 来源 | 本特性适用说明 |
| --- | --- | --- |
| GBR-01 | PRD-100 §5 | 统一结果结构与标准结果码。 |
| BR-AUTH-01-01 | MOD-AUTH §7 | 实名核验后冻结卡片。 |

## 6. 验收标准

<!-- table:acceptance -->

| 编号 | 对应 FR | 前提 | 操作 | 预期结果 | 类型 |
| --- | --- | --- | --- | --- | --- |
| AC-AUTH-01-01 | FR-AUTH-01-01 | 服务可用且卡片正常 | 调用 POST /v1/cards/freeze 创建冻结记录 | 返回结果码 0，data 包含 cardNo 与 createdAt | 正向 |
| AC-AUTH-01-02 | FR-AUTH-01-02 | 服务可用 | 提交空 cardNo 与非法 reason | 返回结果码 100001 且未新增记录 | 异常 |
| AC-AUTH-01-03 | FR-AUTH-01-03 | 页面可用 | 点击无关按钮 | 展示其他页内容 | 界面 |

## 8. 开放问题

FEAT_OPEN_QUESTION_NOISE。

## 变更记录

| 版本 | 日期 | 修改人 | 变更说明 |
| --- | --- | --- | --- |
| v1.0 | 2026-12-29 | Agent | CHANGE_RECORD_NOISE |
`;
}

function tdDoc() {
  return `---
code: TD-BOOKMARK-001
template_version: v4.0
version: v1.1
title: 个人书签管理技术方案
对应需求: FEAT-AUTH-01
---

# 个人书签管理技术方案

> 本文由 Agent 生成，依据 PRD-100；TD_AGENT_NOISE。

## 1. 背景与目标

TD_BACKGROUND_NOISE。

## 3. 需求追溯

<!-- table:trace-map -->

| 需求编号 | 业务规则 | 实现归属 | 关键验收标准 |
| --- | --- | --- | --- |
| FR-AUTH-01-01 | GBR-01、BR-AUTH-01-01 | 冻结服务接口（IF-AUTH-01、src/server/） | AC-AUTH-01-01 |
| FR-AUTH-01-03 | BR-AUTH-01-02 | 前端静态页（src/public/） | AC-AUTH-01-03 |

## 4. 模块划分与限界上下文

模块边界说明：单业务域 MOD-AUTH，数据主权为单一冻结记录表。

### 4.1 目录与文件规划

| 目录/文件 | 职责 | 边界约束 |
| --- | --- | --- |
| \`src/server/\` | HTTP 服务装配与字段校验 | 可依赖 \`src/db/\`，禁止 SQL 拼接 |
| \`src/db/\` | SQLite 参数化访问与事务 | 仅依赖 Node 内置模块，不反向依赖 server |
| \`src/public/\` | 静态页面 | 不导入后端模块 |
| \`scripts/\` | 运维脚本 | 仅使用 Node 内置模块 |

### 4.2 架构视图与运行约束（标准 4.5）

1. 系统上下文与容器边界：仅绑定 127.0.0.1，单 Node.js 26 进程。
2. 模块依赖规则与自动化校验方式：src/server/ 到 src/db/；测试扫描导入断言无第三方依赖。
3. 运行与部署约束：端口默认 3000，可由 PORT 覆盖。
4. 关键运行链路：解析请求 → 字段校验 → 事务写入 → 统一信封。
5. 扩展接入边界：不预留隐藏接口。

## 5. 领域模型

### 5.1 统一语言表

| 业务术语 | 代码标识 | 含义 |
| --- | --- | --- |
| 书签 | bookmark | TD_UNIFIED_LANGUAGE_NOISE |

### 5.2 聚合与不变量

- 聚合根 CardFreeze：cardNo 必填，未删除记录内 cardNo 唯一（delete_token 方案）；time 为 UTC ISO-8601。
- 请求级幂等记录仅保存 HTTP 200 成功结果，失败响应不写入。

### 5.3 上下文交互

单限界上下文，仅本机 HTTP 与 SQLite 同步交互。

## 6. 数据模型

### 6.1 表清单与数据主权

| 表名 | 变更类型 | 用途 | 数据主权与归属 |
| --- | --- | --- | --- |
| \`card_freeze_record\` | 新增 | 冻结记录持久化 | MOD-AUTH 独占 |

幂等记录仅保存在 src/server/ 进程内存，不落库、不新增第二张表，与“单表 card_freeze_record”一致；服务重启后幂等记录清空，已写入数据库的业务记录不受影响。数据主权：MOD-AUTH 独占，SQLite 数据库文件由本服务独占读写。

### 6.2 架构约束基线

- 数据库字段名使用 snake_case 并与接口 camelCase 统一映射：card_no→cardNo、created_at→createdAt；is_deleted、delete_token 仅库内控制不对外。
- 逻辑删除采用 A-delete-token：未删除记录 is_deleted=0、delete_token=0；删除写 is_deleted=1、delete_token=id 并保留原业务字段；唯一约束 (card_no, delete_token)；不使用物理删除；逻辑删除记录永久保留，不设自动清理或物理删除期限。

### 6.3 规范偏离记录

| 条款 | 偏离内容 | 原因 | 影响 | 验证依据 |
| --- | --- | --- | --- | --- |
| 规范 3.3 | 时间字段使用 TEXT 保存 ISO-8601 字符串 | TD_REASON_NOISE | 查询按统一字符串比较 | TD_VERIFY_NOISE |

## 7. 接口清单

本方案新增 1 个接口项 IF-AUTH-01。

| 接口项编号 | 用途 | 提供方 | 调用方 |
| --- | --- | --- | --- |
| IF-AUTH-01 | 卡片冻结 HTTP 接口项，统一结果信封 | 冻结服务 | 页面与运维 |

### 7.1 IF-AUTH-01 覆盖的接口

| 方法 | 路径 | 用途 | 幂等要求 |
| --- | --- | --- | --- |
| POST | \`/v1/cards/freeze\` | 创建冻结记录 | 必须 Idempotency-Key |
| GET | \`/v1/health\` | 健康状态查询 | 无副作用 |

### 7.2 统一信封与链路标识

TD_ENVELOPE_DUPLICATE_NOISE。

## 8. 非功能方案

| 非功能要求 | 实现方式 | 验证方式 |
| --- | --- | --- |
| 持久化（FR-AUTH-01-01） | SQLite 文件持久化，服务重启后可查询 | NFR_VERIFY_PERSIST_NOISE |
| 页面交互表现（FR-AUTH-01-03） | 静态页面展示状态与文案 | NFR_VERIFY_PAGE_NOISE |
| 安全与输入防护 | 参数绑定、请求体 64 KiB 上限、错误信封不回显内部信息 | NFR_VERIFY_SEC_NOISE |

### 8.1 威胁建模（安全开发规范第 6 章）

- 信息泄露：统一错误信封不回显内部路径、SQL、堆栈；日志不记录凭据与敏感信息，超 4 KB 报文截断；静态目录不开放列目录（落点 src/server/ 日志封装与静态服务）。
- 拒绝服务：请求体上限 64 KiB、pageSize 上限 200；异常在路由层捕获并返回内部错误信封，进程保持可继续服务。
THREAT_MODEL_NOISE。

### 8.2 规范偏离与非适用说明

| 规范条款 | 偏离/不适用内容 | 原因 | 影响 | 验证依据 |
| --- | --- | --- | --- | --- |
| 规范 2.1 | 不接入集中日志平台，使用结构化日志 | OPS_REASON_NOISE | 无集中告警 | OPS_VERIFY_NOISE |

## 10. 风险与依赖

### 10.1 风险登记

| 风险描述 | 概率/影响 | 缓解措施 | 验证方式 |
| --- | --- | --- | --- |
| SQLite 文件被占用导致写入失败 | 低/中 | 单进程运行，写失败返回内部错误信封 | RISK_VERIFY_NOISE |

### 10.2 依赖声明

DEP_NOISE。

## 11. 架构决策记录

TD_ADR_REF_NOISE（ADR 已单独提供）。

## 12. 发布方案

TD_RELEASE_PLAN_NOISE。

## 13. 工作量估算

TD_ESTIMATE_NOISE。

## 14. 开放问题

TD_OPEN_QUESTION_NOISE。

## 附录：设计核对清单

TD_APPENDIX_NOISE。
`;
}

function adrDoc() {
  return `---
code: ADR-0001
template_version: v4.0
version: v1.1
title: 技术栈决策
所属模块: MOD-AUTH
关联技术方案: TD-BOOKMARK-001
---

# ADR-0001 技术栈决策

> 本文由 Agent 生成；ADR_AGENT_NOISE。

## 1. 背景

ADR_BACKGROUND_NOISE。

## 2. 可选方案

ADR_OPTIONS_NOISE。

## 3. 选定方案

- 采用 Node.js 26 ESM、node:http 与 node:sqlite，单进程仅监听 127.0.0.1。
- 测试使用 node:test 与内置 JUnit reporter。
- 选定理由：ADR_RATIONALE_NOISE。

## 4. 被否决方案的原因

ADR_REJECTED_NOISE。

## 5. 影响与约束

- 单进程同步数据库，不支持多进程写同一数据库文件。
- 幂等记录仅保存在进程内存，重启后清空。

## 6. 后续动作

ADR_FOLLOWUP_NOISE。

## 变更记录

| 版本 | 日期 | 修改人 | 变更说明 |
| --- | --- | --- | --- |
| v1.0 | 2026-12-29 | Agent | ADR_CHANGE_NOISE |
`;
}

function apiDoc() {
  return `---
code: API-AUTH-001
template_version: v4.0
version: v1.1
title: 接口文档
关联接口项: IF-AUTH-01
所属技术方案: TD-BOOKMARK-001
---

# 接口文档

> 本文由 Agent 生成；API_AGENT_NOISE。

## 1. 接口总览

API_OVERVIEW_NOISE。

| 接口编号 | 接口项编号 | 方法 | 路径 | operationId | 用途 | 状态 |
| --- | --- | --- | --- | --- | --- | --- |
| API-AUTH-001-01 | IF-AUTH-01 | POST | /v1/cards/freeze | freezeCard | 创建冻结记录 | 设计中 |
| API-AUTH-001-02 | IF-AUTH-01 | GET | /v1/health | getHealth | 健康检查 | 设计中 |

## 2. 接口详情

### 2.1 统一响应信封与通用对象

| 字段 | 类型 | 可空 | 说明 |
| --- | --- | --- | --- |
| code | integer | 否 | 业务结果码：0 成功，100001 参数非法，100003 状态冲突 |
| message | string | 否 | 结果说明 |
| data | object\\|null | 是 | 业务数据载荷 |
| traceId | string | 否 | 链路标识，与 X-Trace-Id 关联 |

ENVELOPE_COMMON_MARKER：请求头 Idempotency-Key 必填、X-Trace-Id 可选。

### 2.2 POST /v1/cards/freeze（API-AUTH-001-01）

- 用途：创建冻结记录。
- 权限：公开（API_PERMISSION_NOISE）。
- 幂等：必须提供请求头 Idempotency-Key；成功与重放均返回 HTTP 200，重放响应带 Idempotent-Replay: true。
- 请求头：Idempotency-Key 必填，X-Trace-Id 可选。

| 请求字段 | 类型 | 必填 | 约束与说明 |
| --- | --- | --- | --- |
| cardNo | string | 是 | 卡片编号，非空，最长 32 字符 |
| reason | string | 否 | 冻结原因，最长 128 字符 |

成功响应 data：CardFreezeResult；错误码 100001、100003、100005。

错误响应：

| HTTP 状态 | code | message | 触发条件与约束 |
| --- | --- | --- | --- |
| 400 | 100001 | 请求参数不合法 | 缺少或空 Idempotency-Key；字段不合法；data=null |
| 409 | 100005 | 资源状态冲突 | 未删除记录已存在相同链接；data=null |

1. 幂等步骤：同键同参重放返回首次结果（API_STEP_DETAIL）。

#### CardFreezeResult

| 字段 | 类型 | 可空 | 说明 |
| --- | --- | --- | --- |
| cardNo | string | 否 | 卡片编号 |
| createdAt | string | 否 | ISO-8601 时间 |

### 2.3 GET /v1/health（API-AUTH-001-02）

UNRELATED_ENDPOINT_NOISE（健康检查实现归其他任务）。

### 2.4 GET /v1/unrelated（API-AUTH-001-03）

ANOTHER_UNRELATED_ENDPOINT_NOISE。

## 3. 消息契约

API_MESSAGE_DUP_NOISE。

## 4. 契约文件

API_CONTRACT_FILE_NOISE。

## 变更记录

| 版本 | 日期 | 修改人 | 变更说明 |
| --- | --- | --- | --- |
| v1.0 | 2026-12-29 | Agent | API_CHANGE_RECORD_NOISE |
`;
}

function dbDoc() {
  return `---
code: DB-BOOKMARK-001
template_version: v4.0
version: v1.1
title: 数据库设计
所属技术方案: TD-BOOKMARK-001
---

# 数据库设计

> 本文由 Agent 生成；DB_AGENT_NOISE。

## 1. 设计前评估（基线引用与差异）

DB_BACKGROUND_NOISE。

## 2. 表清单

| 表名 | 用途 |
| --- | --- |
| card_freeze_record | 冻结记录（MOD-AUTH） |
| unrelated_table | 其它业务表（MOD-OTHER） |

### card_freeze_record 表结构

\`\`\`sql
CREATE TABLE IF NOT EXISTS card_freeze_record (
  id BIGINT UNSIGNED NOT NULL,
  card_no VARCHAR(32) NOT NULL,
  reason VARCHAR(128) NOT NULL DEFAULT '',
  is_deleted TINYINT UNSIGNED NOT NULL DEFAULT 0,
  delete_token BIGINT UNSIGNED NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_card_freeze_card ON card_freeze_record (card_no, delete_token);
\`\`\`

### unrelated_table 表结构

\`\`\`sql
CREATE TABLE unrelated_table (id BIGINT UNSIGNED NOT NULL);
\`\`\`

## 3. 字段定义

| 字段 | 类型 | 可空 | 默认值 | 精度/约束 | 含义与取值 |
| --- | --- | --- | --- | --- | --- |
| id | BIGINT | 否 | 无 | 主键，正整数 | 记录编号 |
| card_no | VARCHAR(32) | 否 | 无 | 1–32 字符 | 卡片编号 |
| reason | VARCHAR(128) | 否 | '' | 0–128 字符 | 冻结原因 |
| is_deleted | TINYINT | 否 | 0 | 0=未删除、1=已删除 | 逻辑删除标志 |
| delete_token | BIGINT | 否 | 0 | 未删除为 0，删除写入 id | 删除令牌 |
| created_at | TEXT | 否 | 无 | UTC ISO-8601，长度上限 35 | 创建时间 |

## 4. 索引设计

| 索引名 | 表 | 字段 | 类型 |
| --- | --- | --- | --- |
| uk_card_freeze_card | card_freeze_record | card_no, delete_token | 唯一索引 |
| idx_other_table | unrelated_table | id | 普通索引 |

索引说明：未删除 card_no 唯一，逻辑删除条件更新 WHERE id = ? AND is_deleted = 0。
执行计划分析：EXPLAIN_PLAN_NOISE。
| 查询/更新 | 预期索引 | 实测执行计划摘要 |
| --- | --- | --- |
| Q1 | uk_card_freeze_card | SEARCH NOISE |

\`\`\`sql
SELECT id, card_no, reason, created_at FROM card_freeze_record WHERE is_deleted = 0 ORDER BY id DESC;
\`\`\`

## 5. 参照关系

card_freeze_record 为单表业务记录，无外键。
unrelated_table 为无关表引用。

## 6. 容量与性能

DB_CAPACITY_NOISE。

## 7. 保留期限与归档

DB_RETENTION_NOISE。

## 8. 变更与回滚

### 8.1 初始建表与触发条件

- 初始化脚本执行 \`CREATE TABLE IF NOT EXISTS card_freeze_record\` 与 \`CREATE UNIQUE INDEX IF NOT EXISTS uk_card_freeze_card\`，并检查 \`sqlite_master\` 中表与索引存在。
- 执行顺序：确认数据库路径可写并创建父目录 → 备份已有文件 → 事务内执行建表与索引 DDL → 健康检查与创建/列表/删除冒烟 → 记录命令、退出码与证据路径。
- 回滚触发条件：初始化失败、sqlite_master 核对不一致、健康检查失败或冒烟结果与预期不符。

### 8.2 回滚步骤与数据恢复

1. 停止冻结服务进程，确认数据库连接已关闭且无其他进程写入。
2. 将当前失败数据库文件复制到独立诊断备份位置留存，不覆盖发布前备份与证据。
3. 恢复数据：用发布前备份文件覆盖当前数据库文件；若首次建表无备份则移除本次失败创建的文件并恢复到无库文件状态。
4. 若回滚后仍需初始化结构，仅运行已评审的同版本初始化脚本（IF NOT EXISTS 幂等）或恢复匹配版本的备份文件，禁止手工执行未纳入版本管理的 DDL/DML。
5. 启动服务并验证：健康检查返回结果码 0 与状态 ok；核对 card_freeze_record 表与索引存在；核对记录数量与关键字段（card_no、reason、is_deleted、delete_token、created_at）一致；记录命令、退出码与证据路径到发布文档。

### 8.3 后续结构变更约束

后续结构变更须发起 CR、评估 TD/API/UIUX/任务包与测试影响、保留备份、提供版本化脚本与版本化回滚方式，经门禁与独立 Critic 复核后执行。

## 9. 权限

DB_PERMISSION_NOISE。

## 10. 废弃标记

DB_DEPRECATED_NOISE。

## 变更记录

| 版本 | 日期 | 修改人 | 变更说明 |
| --- | --- | --- | --- |
| v1.0 | 2026-12-29 | Agent | DB_CHANGE_NOISE |
`;
}

function uiuxDoc() {
  return `---
code: UIUX-AUTH-001
template_version: v4.0
version: v1.1
title: 界面交互规范
对应需求: FEAT-AUTH-01
对应特性: FEAT-AUTH-01
---

# 界面交互规范

> 本文由 Agent 生成；UIUX_AGENT_NOISE。

## 1. 信息架构

### 1.1 页面范围与导航

- P-01 冻结页：标题“卡片冻结”（FEAT-AUTH-01、FR-AUTH-01-01）。
- P-99 其他页：标题“其他页”（FEAT-OTHER-01、FR-AUTH-01-03）。

### 1.2 页面区域与内容顺序

| 顺序 | 页面区域 | 地标/元素 | 包含内容 | 对应需求 |
| --- | --- | --- | --- | --- |
| 1 | P-01 冻结页标题区 | header | 标题“卡片冻结”与状态 | FR-AUTH-01-01 |
| 2 | P-99 其他页区域 | header | 无关区域 | FR-AUTH-01-03 |

### 1.3 统一术语

UIUX_TERMS_DUP_NOISE。

### 1.4 字段展示映射与接口映射

| 界面元素 | 接口字段/来源 | 展示与映射规则 | 空值/异常表现 | 依据 |
| --- | --- | --- | --- | --- |
| 冻结状态 | status | 纯文本显示“已冻结” | 显示“未知” | FR-AUTH-01-01、AC-AUTH-01-01 |
| 删除按钮 | id | 每个列表项一个“删除”按钮，点击携带当前行书签编号打开页面内确认层；可访问名称包含当前书签标题 | 编号缺失时不渲染该行删除按钮并记录前端错误日志，不伪造编号 | FR-AUTH-01-01、AC-AUTH-01-01 |

## 2. 交互稿

### 2.1 主流程与操作反馈

1. P-01 点击冻结按钮提交 POST /v1/cards/freeze，成功后显示轻提示“卡片已冻结”（AC-AUTH-01-01）。
2. P-99 点击其他按钮提交无关操作（AC-AUTH-01-03）。
8. 未保存表单离开提示：新增表单的链接、标题、标签任一输入框内容非空且表单尚未成功提交时，视为存在未保存内容；此时用户刷新页面、关闭标签页或导航离开当前页面，浏览器触发原生 beforeunload 离开确认，用户确认离开则放弃输入，取消则留在页面；创建成功并清空表单后解除，或将三个输入框全部清空后解除；标签筛选输入不属于需保存的表单内容，不触发该提示。

筛选摘要验收断言：首屏加载中或首次加载失败且未执行过成功查询时，筛选条件摘要显示“当前未按标签筛选”；筛选输入触发查询成功返回后摘要显示“当前筛选：标签={标签}，共 {total} 条”；输入框编辑但未触发查询或查询失败时摘要保留最近一次成功摘要不变；带标签筛选成功返回空列表（total 为 0）时摘要显示“当前筛选：标签={标签}，共 0 条”；翻页保留当前筛选条件与摘要。

### 2.2 表单校验与错误码文案映射

| 场景 | 触发条件 | 展示位置与文案 | 可操作恢复 |
| --- | --- | --- | --- |
| 卡号为空 | 卡号为空提交 | 卡号字段下方：“请输入卡号。” | 保留输入并重试 |
| 其他页校验 | P-99 无关场景 | “无关文案” | 无 |

说明：链接校验顺序为原始空串（不执行 trim）→ 首尾空白 → 非法字符 → 协议 → 长度；标题与标签按去除首尾空白后的值校验。失败提示一律不包含堆栈、SQL、文件路径或内部异常细节；同一操作多次错误合并为一次提示。验收断言：创建因 100500 或网络/响应异常失败后点击“重试”，两次请求携带相同 Idempotency-Key；用户修改任一字段后再次提交携带不同 Idempotency-Key；删除失败后点击“重试”复用同一 Idempotency-Key；成功轻提示显示 4 秒后自动消失，需要用户处理的信息使用页内提示或确认层，不自动消失。

### 2.3 页面内删除确认层交互

P-01 确认层标题“确认冻结”，取消与确认按钮及焦点返回规则。

### 2.4 响应式与操作优先级

桌面端最大宽度 960 像素；移动端单列纵向排列。

## 3. 视觉稿

### 3.1 视觉方向与布局规范

- 风格：简洁的本地工具页，浅色主题；正文行高 1.5 倍，标题行高 1.25 倍；全页使用 400 与 600 两种字重。
- 栅格与间距：单列流式布局，内容最大宽度 960 像素；间距仅使用设计令牌。

### 3.2 组件状态清单

| 组件 | 已设计状态 | 不适用状态及理由 |
| --- | --- | --- |
| 主按钮“冻结” | 默认、悬停、按下、聚焦、禁用、加载中 | 无 |
| 筛选条件摘要 | 未筛选、已筛选、加载中与加载失败保留最近一次成功摘要 | 不接收操作 |

### 3.3 动效与对比度

- 过渡动效仅用于悬停、焦点与确认层显隐，时长 150 至 200 毫秒，不阻塞操作。
- 颜色令牌对比度均不低于 4.5 比 1 与 3 比 1 的阈值。

## 4. 标注稿

### 4.1 标注规则与组件标注

- 标注使用令牌名称而非裸数值：字体 --auth-font-base；圆角 --auth-radius-sm（4 像素）；间距按 --auth-space-1 至 --auth-space-8。
- 组件来源：所有组件标注为“新组件”，原生 HTML 元素加 CSS 样式，不引入组件库。
- 尺寸标注：输入框与按钮最小高度 44 像素；确认层最大宽度 480 像素。
- 交互标注：筛选条件摘要位于标签筛选表单下方并自动折行；删除按钮位于每个列表项末尾并使用危险样式。

### 4.2 十状态标注表

| 页面 | 初始加载 | 加载中 | 空数据 | 部分数据 | 加载失败 | 无权限 | 只读 | 禁用 | 长文本 | 超长列表 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-01 冻结页 | 页面首次打开、列表请求返回前显示“加载中…”；不显示空数据提示；筛选条件摘要显示“当前未按标签筛选” | 筛选或翻页请求返回前显示“加载中…”；筛选按钮禁用；筛选条件摘要保留最近一次成功摘要，首次加载为“当前未按标签筛选” | 无筛选显示“暂无数据”；带标签筛选且成功返回空列表时摘要显示“当前筛选：标签={标签}，共 0 条”，列表显示无匹配提示 | 列表存在未设置标签的记录时摘要按当前筛选与响应 total 展示；该记录标签位置显示“未设置” | 列表请求失败：筛选条件摘要保留最近一次成功摘要，首次加载失败显示“当前未按标签筛选”；显示“加载失败”与“重试”按钮 | 不适用。理由：本机单用户无登录与权限体系 | 不适用。理由：唯一角色拥有全部操作权限 | 不适用。理由：无账号禁用场景 | 标题最长 200 字符或链接最长 2048 字符时以纯文本自动折行、不截断、不横向溢出；筛选条件摘要中的标签同样折行 | 未删除书签超过 20 条时按分页展示；翻页保留当前筛选条件与摘要（当前筛选：标签={tag}，共 {total} 条），摘要不显示为未筛选 |
| P-99 其他页 | 无关状态 | 无关状态 | 无关状态 | 无关状态 | 无关状态 | 不适用 | 不适用 | 不适用 | 无关 | 无关 |

## 5. 界面文案清单

| 文案键 | 位置 | 文案 | 使用场景 | 依据 |
| --- | --- | --- | --- | --- |
| COPY-01 | H1 | 卡片冻结 | 页面标题 | FR-AUTH-01-01、AC-AUTH-01-01 |
| COPY-99 | H1 | 其他页标题 | 其他页 | FR-AUTH-01-03、AC-AUTH-01-03 |

文案约束：全部页面文案为中文，不展示堆栈、SQL 或内部路径。

## 6. 设计令牌变更清单

UIUX_TOKEN_INTRO_NOISE。

| 令牌名称 | 类别 | 默认值 | 用途 | 变更类型 |
| --- | --- | --- | --- | --- |
| \`--auth-color-primary\` | 颜色-主色 | #1A56DB | 主按钮背景 | 新增 |
| \`--auth-space-2\` | 间距 | 8px | 组内间距 | 新增 |

令牌评审与落地约束：令牌名称与 style.css 主题变量保持一致。

## 7. 可访问性标注

| 标注项 | 标注内容 | 依据 |
| --- | --- | --- |
| 页面标题层级 | 全页唯一 H1“卡片冻结”，对话框标题使用 H2 | FR-AUTH-01-01 |
| 键盘操作路径 | Enter 提交，Esc 关闭确认层并返回焦点 | AC-AUTH-01-01 |
| 删除按钮可访问名称 | 列表项删除按钮的可访问名称为“删除书签：{标题}”，与可见文本“删除”关联 | FR-AUTH-01-01 |
| 其他特性标注 | 供 slice_filter 验证的通用约束（MOD-AUTH） | FR-AUTH-02-01 |

## 8. 切图与资源

| 资源类型 | 是否新增 | 说明 | 授权与来源 |
| --- | --- | --- | --- |
| 图标 | 否 | 无切图资源 | 不适用 |

## 9. 走查记录

UIUX_WALKTHROUGH_NOISE。

## 变更记录

| 版本 | 日期 | 修改人 | 变更说明 |
| --- | --- | --- | --- |
| v1.0 | 2026-12-29 | Agent | UIUX_CHANGE_RECORD_NOISE |
`;
}

function taskDoc(docs, { coversAc = ['AC-AUTH-01-01..02'], bodyExtra = '', extraRefs = [], writeScopes = ['src/server/**', 'src/db/**', 'test/server/**'], title = '卡片冻结后端实现任务包', bodyCover = '覆盖 AC-AUTH-01-01、AC-AUTH-01-02。' } = {}) {
  const refs = [
    `| PRD-100 | 上游需求总纲 | ${docs.PRD} | v1.1 | §5 | — |`,
    `| MOD-AUTH | 上游模块需求文档 | ${docs.MOD} | v1.1 | §7、§9、§11、§12 | — |`,
    `| FEAT-AUTH-01 | 上游特性需求文档 | ${docs.FEAT} | v1.1 | §4、§5、§6 | — |`,
    `| TD-BOOKMARK-001 | 上游技术方案 | ${docs.TD} | v1.1 | §3、§4、§5、§6、§7、§8、§10 | — |`,
    `| ADR-0001 | 上游架构决策记录 | ${docs.ADR} | v1.1 | §3、§5 | — |`,
    `| API-AUTH-001 | 上游接口文档与契约 | ${docs.API} | v1.1 | §2 | — |`,
    `| DB-BOOKMARK-001 | 上游数据库设计 | ${docs.DB} | v1.1 | §2、§3、§4、§5、§8 | — |`,
    `| UIUX-AUTH-001 | 上游界面交互规范 | ${docs.UIUX} | v1.1 | §1、§2、§3、§4、§5、§6、§7 | — |`,
    ...extraRefs,
  ];
  const coversYaml = coversAc === null
    ? ''
    : `covers_ac:\n${coversAc.map((a) => `  - ${a}`).join('\n')}\n`;
  return `---
code: ${TASK_CODE}
template_version: v4.0
version: v0.1
title: ${title}
所属特性: FEAT-AUTH-01
所属模块: MOD-AUTH
write_scope:
${writeScopes.map((s) => `  - ${s}`).join('\n')}
doc_scope:
  - docs/tasks/**
allowed_commands:
  - npm test
  - node --test
denied_actions:
  - production-deploy
environment: local-dev-container
blocked_by: []
${coversYaml}slice_focus: focused
---

# ${title}

## 1. 任务说明

实现 \`POST /v1/cards/freeze\`（API-AUTH-001-01），读写 \`card_freeze_record\`，页面 P-01 仅作联调参考；${bodyCover}${bodyExtra}

## 2. 引用区（上游引用与章节声明）

<!-- table:task-refs -->

| 引用的文档 | 来源 | 定位 | 版本 | 需读章节 | 校验值 |
| --- | --- | --- | --- | --- | --- |
${refs.join('\n')}

## 3. 生成区（工具写入，禁止手改）

### 机器生成切片快照

<!-- SDLC:GENERATED:BEGIN -->
ctx: 无
<!-- SDLC:GENERATED:END -->

## 4. 开发任务清单

1. 阅读生成区上下文并实现接口与校验。
2. 补充自动化测试并运行 JUnit 与门禁。
`;
}

function setupCompactionProject(prefix = 'sdlc-ctx-fixture-', taskOpts = {}) {
  const p = cloneProject(base, prefix);
  const docs = p.docs;
  writeText(p.root, docs.PRD, prdDoc());
  writeText(p.root, docs.MOD, modDoc());
  writeText(p.root, docs.FEAT, featDoc());
  writeText(p.root, docs.TD, tdDoc());
  writeText(p.root, docs.ADR, adrDoc());
  writeText(p.root, docs.API, apiDoc());
  writeText(p.root, docs.DB, dbDoc());
  writeText(p.root, docs.UIUX, uiuxDoc());
  writeText(p.root, docs.TASK, taskDoc(docs, taskOpts));
  return { ...p, docs };
}

function buildFixture(p) {
  const res = runGate(p.root, ['docpack', 'build', '--task', TASK_CODE]);
  assert.equal(res.code, 0, res.out);
  return res;
}

test('focused 语义投影：仅任务范围 AC/FR/规则/端点/表/页面，去噪去重与紧凑 manifest/覆盖摘要', () => {
  const p = setupCompactionProject();
  const built = buildFixture(p);
  const task = built.json.tasks[0];
  assert.equal(task.ok, true, built.out);
  assert.equal(task.sizeWarning, null, built.out);
  assert.ok(task.generatedBytes < 50 * 1024, `生成区应显著小于 64KB 软预算：${task.generatedBytes}`);
  assert.ok(task.totalBytes < 60 * 1024, `单任务总文件应显著压缩：${task.totalBytes}`);
  assert.ok(task.contextBytesBySource['UIUX-AUTH-001'] > 0, built.out);
  assert.equal(task.contextCoverage.complete, true, built.out);
  assert.equal(task.contextCoverage.scope_source, 'covers_ac');
  assert.deepEqual(task.contextCoverage.required.ac, ['AC-AUTH-01-01', 'AC-AUTH-01-02']);
  assert.deepEqual(task.contextCoverage.included.ac, ['AC-AUTH-01-01', 'AC-AUTH-01-02']);
  assert.deepEqual(task.contextCoverage.required.fr, ['FR-AUTH-01-01', 'FR-AUTH-01-02']);
  assert.deepEqual(task.contextCoverage.included.rules.sort(), ['BR-AUTH-01-01', 'GBR-01']);
  assert.deepEqual(task.contextCoverage.included.endpoints, ['API-AUTH-001-01']);
  assert.deepEqual(task.contextCoverage.included.tables, ['card_freeze_record']);
  assert.deepEqual(task.contextCoverage.included.pages, ['P-01']);
  assert.ok(task.contextCoverage.included.ui_states.includes('十状态标注表'), built.out);
  assert.ok(task.contextCoverage.included.ui_states.includes('加载失败'), built.out);

  const raw = readText(p.root, p.docs.TASK);
  const region = genRegion(raw);
  // 紧凑渲染：每来源一个短 marker，头部单份 manifest；不重复长属性
  assert.match(region, /<!-- ctx:manifest/);
  assert.match(region, /v=1 mode=focused scope=covers_ac complete=true budget=65536 total_bytes=\d+/);
  for (const code of ['PRD-100', 'MOD-AUTH', 'FEAT-AUTH-01', 'TD-BOOKMARK-001', 'ADR-0001', 'API-AUTH-001', 'DB-BOOKMARK-001', 'UIUX-AUTH-001']) {
    assert.match(region, new RegExp(`<!-- ctx:${code} -->`), region.slice(0, 500));
    assert.match(region, new RegExp(`doc=${code} path=\\S+ v=v1\\.1 decl=`), `manifest 缺少 ${code}`);
  }
  assert.doesNotMatch(region, /<!-- ctx:begin code=/);
  assert.doesNotMatch(region, /slice_sha256="/);
  assert.doesNotMatch(region, /doc_sha256="/);
  assert.equal((region.match(/doc_hash=/g) || []).length, 8);
  assert.equal((region.match(/path=/g) || []).length, 8);
  // 通用去噪：无 HTML 注释、无 Agent 生成声明、无变更记录噪声
  assert.doesNotMatch(region, /<!--\s*(?:table|section-spec)/);
  assert.doesNotMatch(region, /本文由 Agent 生成/);
  assert.doesNotMatch(region, /CHANGE_RECORD_NOISE/);
  assert.doesNotMatch(region, /prd-100.*CHANGE_RECORD_NOISE/);
  assert.ok(region.includes('## 5. 全局业务规则'));
  assert.ok(region.includes('GBR-01'));
  assert.ok(!region.includes('GBR-02'));
  assert.ok(!region.includes('PRD_BACKGROUND_NOISE'));
  assert.ok(!region.includes('PRD_GENERAL_REQUIREMENT_NOISE'));
  // MOD：相关规则/非功能/权限/外部交互；非相关规则与页面交互噪声排除
  assert.ok(region.includes('BR-AUTH-01-01'));
  assert.ok(!region.includes('BR-AUTH-01-02'));
  assert.ok(!region.includes('MOD_BACKGROUND_NOISE'));
  assert.ok(!region.includes('MOD_DATA_SECTION_NOISE'));
  assert.ok(!region.includes('MOD_PAGE_INTERACTION_SHOULD_DROP'));
  assert.ok(!region.includes('MOD_PAGE_EXTERNAL_SHOULD_DROP'));
  assert.ok(region.includes('无登录与权限区分'));
  assert.ok(region.includes('结果码 0、100001、100003、100005'));
  // FEAT：仅任务 AC/FR 与规则映射
  assert.ok(region.includes('AC-AUTH-01-01'));
  assert.ok(region.includes('AC-AUTH-01-02'));
  assert.ok(!region.includes('AC-AUTH-01-03'));
  assert.ok(region.includes('FR-AUTH-01-01'));
  assert.ok(region.includes('FR-AUTH-01-02'));
  assert.ok(!region.includes('FR-AUTH-01-03'));
  assert.ok(!region.includes('FEAT_OVERVIEW_NOISE'));
  assert.ok(!region.includes('FEAT_OPEN_QUESTION_NOISE'));
  // TD：保留边界/运行约束/不变量/数据模型约束/安全威胁约束/非功能/风险；排除背景/统一语言/重复信封/ADR 引用/发布方案/估算/附录
  assert.ok(region.includes('## 4. 模块划分与限界上下文'));
  assert.ok(region.includes('src/server/'));
  assert.ok(region.includes('src/db/'));
  assert.ok(!region.includes('src/public/'));
  assert.ok(!region.includes('SMOKE') && !region.includes('TD_BACKGROUND_NOISE'));
  assert.ok(!region.includes('TD_UNIFIED_LANGUAGE_NOISE'));
  assert.ok(region.includes('cardNo 必填'));
  assert.ok(region.includes('单限界上下文'));
  assert.ok(region.includes('时间字段使用 TEXT 保存 ISO-8601 字符串'));
  assert.ok(!region.includes('TD_REASON_NOISE'));
  assert.ok(!region.includes('TD_VERIFY_NOISE'));
  assert.ok(region.includes('Idempotency-Key 必填'));
  assert.ok(region.includes('API_STEP_DETAIL'));
  assert.ok(!region.includes('## 7. 接口清单'));
  assert.ok(!region.includes('/v1/health'));
  assert.ok(!region.includes('TD_ENVELOPE_DUPLICATE_NOISE'));
  assert.ok(region.includes('SQLite 文件持久化'));
  assert.ok(region.includes('参数绑定、请求体 64 KiB 上限'));
  assert.ok(!region.includes('页面交互表现'));
  assert.ok(!region.includes('NFR_VERIFY_PERSIST_NOISE'));
  assert.ok(!region.includes('NFR_VERIFY_PAGE_NOISE'));
  assert.ok(!region.includes('NFR_VERIFY_SEC_NOISE'));
  assert.ok(region.includes('## 6. 数据模型'));
  assert.ok(region.includes('### 6.1 表清单与数据主权'));
  assert.ok(region.includes('### 6.2 架构约束基线'));
  assert.ok(region.includes('snake_case'));
  assert.ok(region.includes('camelCase'));
  assert.ok(region.includes('逻辑删除记录永久保留'));
  assert.ok(region.includes('幂等记录仅保存在 src/server/ 进程内存'));
  assert.ok(region.includes('不落库、不新增第二张表'));
  assert.ok(region.includes('### 8.1 威胁建模（安全开发规范第 6 章）'));
  assert.ok(region.includes('超 4 KB 报文截断'));
  assert.ok(region.includes('静态目录不开放列目录'));
  assert.ok(region.includes('进程保持可继续服务'));
  assert.ok(region.includes('THREAT_MODEL_NOISE'));
  assert.ok(region.includes('不接入集中日志平台'));
  assert.ok(!region.includes('OPS_REASON_NOISE'));
  assert.ok(!region.includes('OPS_VERIFY_NOISE'));
  assert.ok(region.includes('SQLite 文件被占用'));
  assert.ok(!region.includes('RISK_VERIFY_NOISE'));
  assert.ok(!region.includes('DEP_NOISE'));
  assert.ok(!region.includes('TD_ADR_REF_NOISE'));
  assert.ok(!region.includes('TD_RELEASE_PLAN_NOISE'));
  assert.ok(!region.includes('TD_ESTIMATE_NOISE'));
  assert.ok(!region.includes('TD_APPENDIX_NOISE'));
  // ADR：仅选定方案 + 影响与约束
  assert.ok(region.includes('Node.js 26 ESM'));
  assert.ok(region.includes('单进程同步数据库'));
  assert.ok(!region.includes('ADR_BACKGROUND_NOISE'));
  assert.ok(!region.includes('ADR_OPTIONS_NOISE'));
  assert.ok(!region.includes('ADR_REJECTED_NOISE'));
  assert.ok(!region.includes('ADR_RATIONALE_NOISE'));
  assert.ok(!region.includes('ADR_FOLLOWUP_NOISE'));
  assert.ok(!region.includes('ADR_CHANGE_NOISE'));
  // API：统一信封/通用对象 + 相关端点 + 类型块；排除总览/无关端点/消息契约/契约文件/变更记录
  assert.ok(region.includes('ENVELOPE_COMMON_MARKER'));
  assert.ok(region.includes('API-AUTH-001-01'));
  assert.ok(region.includes('CardFreezeResult'));
  assert.ok(region.includes('cardNo'));
  assert.ok(!region.includes('API-AUTH-001-02'));
  assert.ok(!region.includes('API-AUTH-001-03'));
  assert.ok(!region.includes('UNRELATED_ENDPOINT_NOISE'));
  assert.ok(!region.includes('ANOTHER_UNRELATED_ENDPOINT_NOISE'));
  assert.ok(!region.includes('API_PERMISSION_NOISE'));
  assert.ok(!region.includes('API_OVERVIEW_NOISE'));
  assert.ok(!region.includes('API_MESSAGE_DUP_NOISE'));
  assert.ok(!region.includes('API_CONTRACT_FILE_NOISE'));
  assert.ok(!region.includes('API_CHANGE_RECORD_NOISE'));
  // DB：相关表清单/DDL/字段/索引/参照/变更回滚（§8 全量编号步骤）；排除评估/容量/保留/权限/废弃/执行计划/变更记录与无关表
  assert.ok(region.includes('CREATE TABLE IF NOT EXISTS card_freeze_record'));
  assert.ok(region.includes('CREATE UNIQUE INDEX IF NOT EXISTS uk_card_freeze_card'));
  assert.ok(region.includes('|card_no|'));
  assert.ok(region.includes('uk_card_freeze_card'));
  assert.ok(region.includes('SELECT id, card_no'));
  assert.ok(region.includes('## 5. 参照关系'));
  assert.ok(region.includes('card_freeze_record 为单表业务记录，无外键。'));
  assert.ok(region.includes('### 8.1 初始建表与触发条件'));
  assert.ok(region.includes('### 8.2 回滚步骤与数据恢复'));
  assert.ok(region.includes('### 8.3 后续结构变更约束'));
  assert.ok(region.includes('sqlite_master'));
  assert.ok(region.includes('记录命令、退出码与证据路径'));
  assert.ok(region.includes('1. 停止冻结服务进程，确认数据库连接已关闭且无其他进程写入。'));
  assert.ok(region.includes('2. 将当前失败数据库文件复制到独立诊断备份位置留存，不覆盖发布前备份与证据。'));
  assert.ok(region.includes('3. 恢复数据：用发布前备份文件覆盖当前数据库文件'));
  assert.ok(region.includes('4. 若回滚后仍需初始化结构'));
  assert.ok(region.includes('5. 启动服务并验证：健康检查返回结果码 0 与状态 ok'));
  assert.ok(region.includes('核对记录数量与关键字段（card_no、reason、is_deleted、delete_token、created_at）一致'));
  assert.ok(region.includes('禁止手工执行未纳入版本管理的 DDL/DML'));
  assert.ok(region.includes('后续结构变更须发起 CR、评估 TD/API/UIUX/任务包与测试影响'));
  const dbBlock = region.match(/<!-- ctx:DB-BOOKMARK-001 -->\n([\s\S]*?)\n<!-- ctx:end -->/)[1];
  assert.ok(!dbBlock.includes('unrelated_table'));
  assert.ok(!dbBlock.includes('idx_other_table'));
  assert.ok(!region.includes('DB_BACKGROUND_NOISE'));
  assert.ok(!region.includes('DB_CAPACITY_NOISE'));
  assert.ok(!region.includes('DB_RETENTION_NOISE'));
  assert.ok(!region.includes('DB_PERMISSION_NOISE'));
  assert.ok(!region.includes('DB_DEPRECATED_NOISE'));
  assert.ok(!region.includes('EXPLAIN_PLAN_NOISE'));
  assert.ok(!region.includes('SEARCH NOISE'));
  // UIUX：P-01 相关流/校验/确认/响应式/视觉/标注/十状态表全列原文/文案/令牌/可访问性；排除 P-99 与术语/走查/切图/变更记录
  assert.ok(region.includes('P-01 冻结页'));
  assert.ok(region.includes('COPY-01'));
  assert.ok(region.includes('卡片冻结'));
  assert.ok(region.includes('请输入卡号。'));
  assert.ok(region.includes('十状态标注表'));
  assert.ok(region.includes('|页面|初始加载|加载中|空数据|部分数据|加载失败|无权限|只读|禁用|长文本|超长列表|'));
  assert.ok(region.includes('当前筛选：标签={标签}，共 0 条'));
  assert.ok(region.includes('筛选条件摘要保留最近一次成功摘要，首次加载失败显示“当前未按标签筛选”'));
  assert.ok(region.includes('翻页保留当前筛选条件与摘要（当前筛选：标签={tag}，共 {total} 条），摘要不显示为未筛选'));
  assert.ok(region.includes('加载失败'));
  assert.ok(region.includes('8. 未保存表单离开提示'));
  assert.ok(region.includes('beforeunload'));
  assert.ok(region.includes('创建成功并清空表单后解除，或将三个输入框全部清空后解除'));
  assert.ok(region.includes('链接校验顺序为原始空串'));
  assert.ok(region.includes('失败提示一律不包含堆栈'));
  assert.ok(region.includes('同一操作多次错误合并为一次提示'));
  assert.ok(region.includes('两次请求携带相同 Idempotency-Key'));
  assert.ok(region.includes('修改任一字段后再次提交携带不同 Idempotency-Key'));
  assert.ok(region.includes('删除失败后点击“重试”复用同一 Idempotency-Key'));
  assert.ok(region.includes('成功轻提示显示 4 秒后自动消失'));
  assert.ok(region.includes('编号缺失时不渲染该行删除按钮并记录前端错误日志，不伪造编号'));
  assert.ok(region.includes('可访问名称包含当前书签标题'));
  assert.ok(region.includes('删除书签：{标题}'));
  assert.ok(region.includes('### 3.1 视觉方向与布局规范'));
  assert.ok(region.includes('简洁的本地工具页'));
  assert.ok(region.includes('### 3.2 组件状态清单'));
  assert.ok(region.includes('主按钮“冻结”|默认、悬停、按下、聚焦、禁用、加载中'));
  assert.ok(region.includes('### 3.3 动效与对比度'));
  assert.ok(region.includes('过渡动效仅用于悬停、焦点与确认层显隐'));
  assert.ok(region.includes('### 4.1 标注规则与组件标注'));
  assert.ok(region.includes('标注使用令牌名称而非裸数值'));
  assert.ok(region.includes('组件来源：所有组件标注为“新组件”'));
  assert.ok(region.includes('筛选条件摘要位于标签筛选表单下方并自动折行'));
  assert.ok(region.includes('--auth-color-primary'));
  assert.ok(region.includes('#1A56DB'));
  assert.ok(region.includes('令牌评审与落地约束'));
  assert.ok(region.includes('页面标题层级'));
  assert.ok(region.includes('文案约束'));
  assert.ok(!region.includes('P-99'));
  assert.ok(!region.includes('COPY-99'));
  assert.ok(!region.includes('UIUX_TERMS_DUP_NOISE'));
  assert.ok(!region.includes('UIUX_TOKEN_INTRO_NOISE'));
  assert.ok(!region.includes('UIUX_WALKTHROUGH_NOISE'));
  assert.ok(!region.includes('UIUX_CHANGE_RECORD_NOISE'));
  assert.ok(!region.includes('|图标|'));
  assert.ok(!region.includes('|使用场景|'));
  assert.ok(!region.includes('|类别|'));
  assert.ok(!region.includes('|依据|'));
  assert.ok(region.includes('|文案键|文案|'));
  assert.ok(region.includes('|令牌名称|默认值|用途|'));
  // manifest 章节准确：TD 含 6.1/6.2/8.1；UIUX 含 3/4.1/4.2 且 omitted 标注子章节
  const rawRegion = genRegion(readText(p.root, p.docs.TASK));
  assert.match(rawRegion, /doc=TD-BOOKMARK-001[^\n]* sections=(?:[^\n]*?)6,6\.1,6\.2,6\.3[^\n]*8,8\.1,8\.2/);
  assert.match(rawRegion, /doc=UIUX-AUTH-001[^\n]* sections=1,1\.2,1\.4,2,2\.1,2\.2,2\.3,2\.4,3,3\.1,3\.2,3\.3,4,4\.1,4\.2,5,6,7 omitted=1\.1,1\.3,8,9/);

  const verify = runGate(p.root, ['docpack', 'verify', '--task', TASK_CODE]);
  assert.equal(verify.code, 0, verify.out);
  assert.equal(verify.json.tasks[0].contextCoverage.complete, true, verify.out);

  // human 输出展示来源字节 Top
  const human = runGate(p.root, ['docpack', 'verify', '--task', TASK_CODE], { json: false });
  assert.equal(human.code, 0, human.out);
  assert.match(human.stdout, /来源 Top: /);
});

test('focused 投影遵循 §2 需读章节声明（含小数子章节）：未声明章节不进入上下文，收窄后体积下降且覆盖完整', () => {
  const p = setupCompactionProject('sdlc-ctx-selector-');
  const task = p.docs.TASK;
  // 仅声明任务必需的 UIUX 子章节：2.3（页面交互）/4.2（十状态标注表）
  mutateDoc(p.root, task, (raw) => raw.replace(
    /(\| UIUX-AUTH-001 \| 上游界面交互规范 \| [^|]+ \| v1\.1 \| )§1、§2、§3、§4、§5、§6、§7( \|)/,
    '$1§2.3、§4.2$2'));
  const built = buildFixture(p);
  const t = built.json.tasks[0];
  assert.equal(t.contextCoverage.complete, true, built.out);
  assert.ok(t.contextBytesBySource['UIUX-AUTH-001'] > 0, built.out);
  // 收窄后 UIUX 仅保留声明子章节，且体积显著小于 64KB
  assert.ok(t.contextBytesBySource['UIUX-AUTH-001'] < 10 * 1024, `UIUX 收窄后应显著变小：${t.contextBytesBySource['UIUX-AUTH-001']}`);
  const raw = readText(p.root, task);
  const uiBlock = raw.match(/<!-- ctx:UIUX-AUTH-001 -->\n([\s\S]*?)\n<!-- ctx:end -->/)[1];
  assert.ok(uiBlock.includes('### 2.3 页面内删除确认层交互'), raw);
  assert.ok(uiBlock.includes('### 4.2 十状态标注表'), raw);
  assert.ok(uiBlock.includes('初始加载'), raw);
  assert.ok(!uiBlock.includes('### 2.1 '), '未声明的 2.1 不应进入上下文');
  assert.ok(!uiBlock.includes('## 3. 视觉稿'), '未声明的 §3 不应进入上下文');
  assert.ok(!uiBlock.includes('--auth-color-primary'), '未声明章节内容不应泄漏进上下文');
  assert.ok(!uiBlock.includes('## 5. 界面文案清单'), '未声明的 §5 不应进入上下文');
  assert.ok(!uiBlock.includes('## 7. 可访问性标注'), '未声明的 §7 不应进入上下文');
  assert.match(raw, /doc=UIUX-AUTH-001[^\n]*decl=2\.3,4\.2[^\n]*sections=2\.3,4\.2[^\n]*omitted=[^\n]*$/m);
  // verify 通过（manifest/ctx/切片哈希与当前投影一致）
  const verify = runGate(p.root, ['docpack', 'verify', '--task', TASK_CODE]);
  assert.equal(verify.code, 0, verify.out);
});

test('任务范围回退：covers_ac 缺失时依次使用 task-list / 任务正文 / FEAT 全部 AC，并支持区间写法', () => {
  // task-list 回退
  const p1 = setupCompactionProject('sdlc-ctx-tl-', { coversAc: null });
  // 让 task body 不显式包含 AC，验证 task-list 优先
  replaceOnce(p1.root, p1.docs.TASK, '覆盖 AC-AUTH-01-01、AC-AUTH-01-02。', '覆盖后端范围。');
  const b1 = buildFixture(p1);
  assert.equal(b1.json.tasks[0].contextCoverage.scope_source, 'task_list', b1.out);
  assert.deepEqual(b1.json.tasks[0].contextCoverage.required.ac, ['AC-AUTH-01-01']);
  const raw1 = genRegion(readText(p1.root, p1.docs.TASK));
  assert.ok(raw1.includes('AC-AUTH-01-01'));
  assert.ok(!raw1.includes('AC-AUTH-01-02'));

  // 任务正文回退（含顿号与区间）
  const p2 = setupCompactionProject('sdlc-ctx-body-', { coversAc: null });
  removeFile(p2.root, 'docs/tasks/task-list.md');
  const b2 = buildFixture(p2);
  assert.equal(b2.json.tasks[0].contextCoverage.scope_source, 'task_body', b2.out);
  assert.deepEqual(b2.json.tasks[0].contextCoverage.required.ac, ['AC-AUTH-01-01', 'AC-AUTH-01-02']);
  const raw2 = genRegion(readText(p2.root, p2.docs.TASK));
  assert.ok(raw2.includes('AC-AUTH-01-02'));
  assert.ok(!raw2.includes('AC-AUTH-01-03'));

  // FEAT 全部 AC 回退
  const p3 = setupCompactionProject('sdlc-ctx-feat-', { coversAc: null });
  removeFile(p3.root, 'docs/tasks/task-list.md');
  replaceOnce(p3.root, p3.docs.TASK, '覆盖 AC-AUTH-01-01、AC-AUTH-01-02。', '覆盖全部后端与页面范围。');
  const b3 = buildFixture(p3);
  assert.equal(b3.json.tasks[0].contextCoverage.scope_source, 'feat_fallback', b3.out);
  assert.deepEqual(b3.json.tasks[0].contextCoverage.required.ac, ['AC-AUTH-01-01', 'AC-AUTH-01-02', 'AC-AUTH-01-03']);
  const raw3 = genRegion(readText(p3.root, p3.docs.TASK));
  assert.ok(raw3.includes('AC-AUTH-01-03'));

  // covers_ac 区间/分隔写法：..、~、至
  for (const expr of ['AC-AUTH-01-01..02', 'AC-AUTH-01-01~02', 'AC-AUTH-01-01 至 AC-AUTH-01-02']) {
    const p4 = setupCompactionProject(`sdlc-ctx-range-${expr.includes('..') ? 'dot' : expr.includes('~') ? 'tilde' : 'zh'}-`, { coversAc: [expr] });
    const b4 = buildFixture(p4);
    assert.equal(b4.json.tasks[0].contextCoverage.scope_source, 'covers_ac', `${expr}: ${b4.out}`);
    assert.deepEqual(b4.json.tasks[0].contextCoverage.required.ac, ['AC-AUTH-01-01', 'AC-AUTH-01-02'], expr);
  }
});

test('covers_ac 非法/上游不存在：build/refresh/verify/lint 报 TASK-CONTEXT-INCOMPLETE', () => {
  const p = setupCompactionProject('sdlc-ctx-badac-', { coversAc: ['AC-AUTH-99-99'] });
  const build = runGate(p.root, ['docpack', 'build', '--task', TASK_CODE]);
  assert.equal(build.code, 1, build.out);
  const f = findingsOf(build, 'TASK-CONTEXT-INCOMPLETE');
  assert.ok(f.some((x) => /AC-AUTH-99-99/.test(x.message) && /不存在/.test(x.message)), build.out);

  const refresh = runGate(p.root, ['docpack', 'refresh', '--task', TASK_CODE]);
  assert.equal(refresh.code, 1, refresh.out);
  assert.ok(findingsOf(refresh, 'TASK-CONTEXT-INCOMPLETE').length >= 1, refresh.out);

  const verify = runGate(p.root, ['docpack', 'verify', '--task', TASK_CODE]);
  assert.equal(verify.code, 1, verify.out);
  assert.ok(findingsOf(verify, 'TASK-CONTEXT-INCOMPLETE').length >= 1, verify.out);

  const lint = runGate(p.root, ['lint', '--path', p.docs.TASK]);
  assert.equal(lint.code, 1, lint.out);
  assert.ok(findingsOf(lint, 'TASK-CONTEXT-INCOMPLETE').length >= 1, lint.out);

  const bad = setupCompactionProject('sdlc-ctx-badfmt-', { coversAc: ['AC-BAD'] });
  const buildBad = runGate(bad.root, ['docpack', 'build', '--task', TASK_CODE]);
  assert.equal(buildBad.code, 1, buildBad.out);
  assert.ok(findingsOf(buildBad, 'TASK-CONTEXT-INCOMPLETE').some((x) => /无法解析/.test(x.message)), buildBad.out);
});

test('完整性负例：缺失 AC/FR/规则/端点/表/UI 状态下收入时 verify 报 TASK-CONTEXT-INCOMPLETE 且不静默放行', () => {
  const p = setupCompactionProject('sdlc-ctx-missing-');
  buildFixture(p);
  const baseRaw = readText(p.root, p.docs.TASK);
  const scenarios = [
    { name: 'AC', edit: (s) => s.replace(/\|AC-AUTH-01-02\|[^\n]*\n/, ''), expect: /AC-AUTH-01-02/ },
    { name: 'FR', edit: (s) => s.replace(/\|FR-AUTH-01-02\|[^\n]*\n/, ''), expect: /FR-AUTH-01-02/ },
    { name: 'rule', edit: (s) => s.replace(/\|BR-AUTH-01-01\|[^\n]*\n/, ''), expect: /BR-AUTH-01-01/ },
    { name: 'endpoint', edit: (s) => s.replaceAll('API-AUTH-001-01', 'API-AUTH-001-99'), expect: /API-AUTH-001-01/ },
    { name: 'table', edit: (s) => s.replaceAll('card_freeze_record', 'other_record'), expect: /card_freeze_record/ },
    { name: 'ui-state', edit: (s) => s.replaceAll('加载失败', '已移除状态'), expect: /加载失败/ },
  ];
  for (const sc of scenarios) {
    const q = cloneProject(p, `sdlc-ctx-missing-${sc.name}-`);
    const edited = sc.edit(baseRaw);
    assert.notEqual(edited, baseRaw, `${sc.name} 场景应实际修改生成区`);
    writeText(q.root, q.docs.TASK, edited);
    const res = runGate(q.root, ['docpack', 'verify', '--task', TASK_CODE]);
    assert.equal(res.code, 1, `${sc.name}: ${res.out}`);
    const fs = findingsOf(res, 'TASK-CONTEXT-INCOMPLETE');
    assert.ok(fs.length >= 1, `${sc.name} 应报 TASK-CONTEXT-INCOMPLETE：${res.out}`);
    assert.ok(fs.some((f) => sc.expect.test(f.message)), `${sc.name}: ${res.out}`);
    cleanupTemp(q.root);
  }

  // 上游 FEAT 缺 AC 行：build 报覆盖缺失/AC 不存在
  const p2 = setupCompactionProject('sdlc-ctx-missing-upstream-');
  mutateDoc(p2.root, p2.docs.FEAT, (s) => s.replace(/^\| AC-AUTH-01-02 \|[^\n]*\n/m, ''));
  const build = runGate(p2.root, ['docpack', 'build', '--task', TASK_CODE]);
  assert.equal(build.code, 1, build.out);
  assert.ok(findingsOf(build, 'TASK-CONTEXT-INCOMPLETE').some((f) => /AC-AUTH-01-02/.test(f.message)), build.out);
});

test('focused 校验：手改生成区/上游变更(含仅排除章节变化)/§2 校验值被 verify 拒绝，refresh 恢复', () => {
  const p = setupCompactionProject('sdlc-ctx-verify-');
  buildFixture(p);
  const raw = readText(p.root, p.docs.TASK);

  // 1) 手改生成区正文
  const q1 = cloneProject(p, 'sdlc-ctx-edit-');
  const edited = raw.replace('最长 32 字符', '最长 99 字符');
  assert.notEqual(edited, raw);
  writeText(q1.root, q1.docs.TASK, edited);
  const r1 = runGate(q1.root, ['docpack', 'verify', '--task', TASK_CODE]);
  assert.equal(r1.code, 1, r1.out);
  assert.ok(findingsOf(r1, 'TASK-SLICE-SET-MATCH').some((f) => /可能被手改/.test(f.message)), r1.out);
  cleanupTemp(q1.root);

  // 2) 上游相关章节内容变化 → slice_sha256/doc_hash 变化
  const q2 = cloneProject(p, 'sdlc-ctx-upstream-');
  mutateDoc(q2.root, q2.docs.MOD, (s) => s.replace('冻结卡片并返回结果码 100003', '冻结卡片并返回结果码 100003（更新）'));
  const r2 = runGate(q2.root, ['docpack', 'verify', '--task', TASK_CODE]);
  assert.equal(r2.code, 1, r2.out);
  assert.ok(findingsOf(r2, 'TASK-SLICE-SET-MATCH').some((f) => /slice_sha256 已变化|doc_hash 已变化/.test(f.message)), r2.out);
  const ref2 = runGate(q2.root, ['docpack', 'refresh', '--task', TASK_CODE]);
  assert.equal(ref2.code, 0, ref2.out);
  assert.ok(genRegion(readText(q2.root, q2.docs.TASK)).includes('（更新）'));
  const v2 = runGate(q2.root, ['docpack', 'verify', '--task', TASK_CODE]);
  assert.equal(v2.code, 0, v2.out);

  // 3) 上游仅排除章节变化 → doc_hash 变化仍拒绝（刷新后才能继续）
  const q3 = cloneProject(p, 'sdlc-ctx-upstream-noise-');
  mutateDoc(q3.root, q3.docs.PRD, (s) => s.replace('PRD_BACKGROUND_NOISE 项目背景。', 'PRD_BACKGROUND_NOISE 项目背景（已修订）。'));
  const r3 = runGate(q3.root, ['docpack', 'verify', '--task', TASK_CODE]);
  assert.equal(r3.code, 1, r3.out);
  assert.ok(findingsOf(r3, 'TASK-SLICE-SET-MATCH').some((f) => /doc_hash 已变化/.test(f.message)), r3.out);
  const ref3 = runGate(q3.root, ['docpack', 'refresh', '--task', TASK_CODE]);
  assert.equal(ref3.code, 0, ref3.out);
  assert.ok(!genRegion(readText(q3.root, q3.docs.TASK)).includes('PRD_BACKGROUND_NOISE'));
  assert.equal(runGate(q3.root, ['docpack', 'verify', '--task', TASK_CODE]).code, 0);

  // 4) §2 校验值被手改
  const q4 = cloneProject(p, 'sdlc-ctx-checksum-');
  const cur = readText(q4.root, q4.docs.TASK);
  const tampered = cur.replace(/(\| PRD-100 \|[^\n]*\| )[0-9a-f]{12}( \|)/, '$1000000000000$2');
  assert.notEqual(tampered, cur);
  writeText(q4.root, q4.docs.TASK, tampered);
  const r4 = runGate(q4.root, ['docpack', 'verify', '--task', TASK_CODE]);
  assert.equal(r4.code, 1, r4.out);
  assert.ok(findingsOf(r4, 'TASK-SLICE-SET-MATCH').some((f) => /校验值/.test(f.message)), r4.out);
  assert.equal(runGate(q4.root, ['docpack', 'build', '--task', TASK_CODE]).code, 0);
  assert.equal(runGate(q4.root, ['docpack', 'verify', '--task', TASK_CODE]).code, 0);
});

test('UI-only 投影：TD 去后端/追溯/接口/数据模型与风险、ADR 精简、API consumer 保留请求响应错误幂等、UIUX 状态文案令牌完整', () => {
  const p = setupCompactionProject('sdlc-ctx-ui-', {
    coversAc: ['AC-AUTH-01-01'],
    writeScopes: ['src/public/**', 'test/public/**'],
    title: '卡片冻结前端实现任务包',
    bodyCover: '覆盖 AC-AUTH-01-01。',
  });
  const built = buildFixture(p);
  const task = built.json.tasks[0];
  assert.equal(task.contextCoverage.complete, true, built.out);
  assert.deepEqual(task.contextCoverage.required.ac, ['AC-AUTH-01-01']);
  assert.deepEqual(task.contextCoverage.required.fr, ['FR-AUTH-01-01']);
  assert.deepEqual(task.contextCoverage.included.pages, ['P-01']);
  assert.ok(task.contextCoverage.included.endpoints.includes('API-AUTH-001-01'), built.out);
  assert.ok(task.generatedBytes < 55 * 1024, built.out);

  const raw = genRegion(readText(p.root, p.docs.TASK));
  const blockOf = (code) => {
    const m = raw.match(new RegExp(`<!-- ctx:${code} -->\\n([\\s\\S]*?)\\n<!-- ctx:end -->`));
    assert.ok(m, `缺少 ${code} 区块`);
    return m[1];
  };
  const td = blockOf('TD-BOOKMARK-001');
  assert.ok(td.includes('## 4. 模块划分与限界上下文'));
  assert.ok(td.includes('### 4.1 目录与文件规划'));
  assert.ok(td.includes('src/public/'));
  assert.ok(td.includes('安全与输入防护'));
  assert.ok(td.includes('## 6. 数据模型'));
  assert.ok(td.includes('### 6.1 表清单与数据主权'));
  assert.ok(td.includes('### 6.2 架构约束基线'));
  assert.ok(td.includes('snake_case'));
  assert.ok(td.includes('camelCase'));
  assert.ok(td.includes('逻辑删除'));
  assert.ok(td.includes('永久保留'));
  assert.ok(td.includes('不落库、不新增第二张表'));
  assert.ok(td.includes('### 8.1 威胁建模（安全开发规范第 6 章）'));
  assert.ok(td.includes('超 4 KB 报文截断'));
  assert.ok(td.includes('静态目录不开放列目录'));
  assert.ok(td.includes('进程保持可继续服务'));
  assert.ok(!td.includes('src/server/'));
  assert.ok(!td.includes('src/db/'));
  for (const absent of ['## 3. 需求追溯', '## 5. 领域模型', '## 7. 接口清单', '## 10. 风险与依赖',
    'TD_BACKGROUND_NOISE', 'TD_UNIFIED_LANGUAGE_NOISE', 'TD_RELEASE_PLAN_NOISE', 'TD_ADR_REF_NOISE', '必须 Idempotency-Key']) {
    assert.ok(!td.includes(absent), `UI-only TD 不应包含追溯/接口/后端路径内容：${absent}\n${td.slice(0, 400)}`);
  }

  const adr = blockOf('ADR-0001');
  assert.ok(adr.includes('Node.js 26 ESM'));
  assert.ok(!adr.includes('单进程同步数据库'));
  assert.ok(!adr.includes('幂等记录约束'));
  assert.ok(!adr.includes('ADR_BACKGROUND_NOISE'));
  assert.ok(Buffer.byteLength(adr, 'utf8') <= 1600, `UI-only ADR 应精简：${Buffer.byteLength(adr, 'utf8')}`);

  const api = blockOf('API-AUTH-001');
  assert.ok(api.includes('API-AUTH-001-01'));
  assert.ok(api.includes('Idempotency-Key'));
  assert.ok(api.includes('Idempotent-Replay'));
  assert.ok(api.includes('cardNo'));
  assert.ok(api.includes('CardFreezeResult'));
  assert.ok(api.includes('100001'));
  assert.ok(api.includes('错误响应'));
  assert.ok(api.includes('请求字段'));
  assert.ok(!api.includes('API_STEP_DETAIL'), 'consumer 投影应压缩长篇编号幂等步骤');
  assert.ok(!api.includes('API_PERMISSION_NOISE'));
  assert.ok(!api.includes('API_OVERVIEW_NOISE'));

  const uiux = blockOf('UIUX-AUTH-001');
  assert.ok(uiux.includes('P-01 冻结页'));
  assert.ok(uiux.includes('十状态标注表'));
  assert.ok(uiux.includes('加载失败'));
  assert.ok(uiux.includes('COPY-01'));
  assert.ok(uiux.includes('卡片冻结'));
  assert.ok(uiux.includes('请输入卡号。'));
  assert.ok(uiux.includes('--auth-color-primary'));
  assert.ok(uiux.includes('#1A56DB'));
  assert.ok(uiux.includes('页面标题层级'));
  assert.ok(uiux.includes('文案约束'));
  assert.ok(uiux.includes('### 3.1 视觉方向与布局规范'));
  assert.ok(uiux.includes('### 4.1 标注规则与组件标注'));
  assert.ok(uiux.includes('标注使用令牌名称而非裸数值'));
  assert.ok(!uiux.includes('P-99'));
  assert.ok(!uiux.includes('COPY-99'));
  assert.ok(!uiux.includes('UIUX_TERMS_DUP_NOISE'));

  const verify = runGate(p.root, ['docpack', 'verify', '--task', TASK_CODE]);
  assert.equal(verify.code, 0, verify.out);
  assert.equal(verify.json.tasks[0].contextCoverage.complete, true, verify.out);
});

test('上下文契约锚点与 manifest 校验：UIUX 状态/步骤/视觉/标注、DB 回滚、TD 约束、API 字段与 FEAT 行缺失均报 TASK-CONTEXT-INCOMPLETE', () => {
  const p = setupCompactionProject('sdlc-ctx-anchors-');
  buildFixture(p);
  const baseRaw = readText(p.root, p.docs.TASK);
  const scenarios = [
    {
      name: 'uiux-state-summary',
      edit: (s) => s.replace(
        '带标签筛选且成功返回空列表时摘要显示“当前筛选：标签={标签}，共 0 条”，列表显示无匹配提示',
        '带标签筛选且成功返回空列表时摘要缺失',
      ),
      expect: /当前筛选：标签=\{标签\}，共 0 条/,
    },
    {
      name: 'uiux-beforeunload',
      edit: (s) => s.replace(/^8\. 未保存表单离开提示：[^\n]*\n/m, ''),
      expect: /beforeunload|未保存表单离开提示/,
    },
    {
      name: 'uiux-visual',
      edit: (s) => s.replace(
        '- 栅格与间距：单列流式布局，内容最大宽度 960 像素；间距仅使用设计令牌。',
        '- 栅格与间距：已删除。',
      ),
      expect: /栅格与间距/,
    },
    {
      name: 'uiux-annotation',
      edit: (s) => s.replace(
        '- 组件来源：所有组件标注为“新组件”，原生 HTML 元素加 CSS 样式，不引入组件库。',
        '- 组件来源：已删除。',
      ),
      expect: /组件来源/,
    },
    {
      name: 'db-rollback-truncated',
      edit: (s) => s.replace(
        /5\. 启动服务并验证：[^\n]*/,
        '5. 启动服务并验证：健康检查返回结果码 0 与状态 ok；',
      ),
      expect: /证据路径|锚点/,
    },
    {
      name: 'td-threat-model',
      edit: (s) => s.replaceAll('超 4 KB 报文截断', '报文未限制'),
      expect: /超 4 KB/,
    },
    {
      name: 'td-snake-case',
      edit: (s) => s.replaceAll('snake_case', '命名映射'),
      expect: /snake_case/,
    },
    {
      name: 'api-status-row',
      edit: (s) => s.replace(/^\|409\|100005\|[^\n]*\n/m, ''),
      expect: /409\|100005|锚点/,
    },
    {
      name: 'api-idempotency-header',
      edit: (s) => s.replaceAll('Idempotent-Replay', 'Replay-Unset'),
      expect: /Idempotent-Replay/,
    },
    {
      name: 'feat-ac-row',
      edit: (s) => s.replace('返回结果码 0，data 包含 cardNo 与 createdAt', '返回结果变更'),
      expect: /锚点/,
    },
    {
      name: 'manifest-included-missing',
      edit: (s) => s.replace(/(doc=TD-BOOKMARK-001[^\n]* )sections=4,/, '$1sections=3,4,'),
      expect: /manifest 声明已包含章节 3|manifest included\/omitted 与当前投影不一致/,
    },
  ];
  for (const sc of scenarios) {
    const q = cloneProject(p, `sdlc-ctx-anchor-${sc.name}-`);
    const edited = sc.edit(baseRaw);
    assert.notEqual(edited, baseRaw, `${sc.name} 场景应实际修改生成区`);
    writeText(q.root, q.docs.TASK, edited);
    const res = runGate(q.root, ['docpack', 'verify', '--task', TASK_CODE]);
    assert.equal(res.code, 1, `${sc.name}: ${res.out}`);
    const fs = findingsOf(res, 'TASK-CONTEXT-INCOMPLETE');
    assert.ok(fs.length >= 1, `${sc.name} 应报 TASK-CONTEXT-INCOMPLETE：${res.out}`);
    assert.ok(fs.some((f) => sc.expect.test(f.message)), `${sc.name} 缺少预期锚点/章节提示：${fs.map((f) => f.message).join(' || ')}`);
    cleanupTemp(q.root);
  }
});

test('兼容与过滤：无 slice_focus 存量 TASK 保持旧切片格式/全量；slice_filter 在 focused 下仍生效', () => {
  const p = setupCompactionProject('sdlc-ctx-legacy-');
  const focused = buildFixture(p);
  const focusedBytes = focused.json.tasks[0].generatedBytes;

  // 去掉 slice_focus：旧全量切片格式 + 旧 marker
  const legacy = cloneProject(p, 'sdlc-ctx-legacy-run-');
  mutateDoc(legacy.root, legacy.docs.TASK, (raw) => raw.replace(/^slice_focus: focused\n/m, ''));
  const legacyBuild = runGate(legacy.root, ['docpack', 'build', '--task', TASK_CODE]);
  assert.equal(legacyBuild.code, 0, legacyBuild.out);
  const legacyRaw = readText(legacy.root, legacy.docs.TASK);
  const legacyRegion = genRegion(legacyRaw);
  assert.match(legacyRegion, /<!-- ctx:begin code="PRD-100" section="5" path="[^"]+" v="v1\.1" slice_sha256="[0-9a-f]{64}" doc_sha256="[0-9a-f]{64}" -->/);
  assert.match(legacyRegion, /<!-- ctx:begin code="FEAT-AUTH-01" section="4"/);
  assert.doesNotMatch(legacyRegion, /<!-- ctx:manifest/);
  assert.doesNotMatch(legacyRegion, /紧凑投影/);
  // 旧全量切片保留非任务 AC/FR 与明确声明章节内噪声，便于存量基线兼容
  assert.ok(legacyRegion.includes('AC-AUTH-01-03'));
  assert.ok(legacyRegion.includes('FR-AUTH-01-03'));
  assert.ok(legacyRegion.includes('THREAT_MODEL_NOISE'));
  assert.ok(legacyRegion.includes('TD_ENVELOPE_DUPLICATE_NOISE'));
  assert.ok(legacyRegion.includes('UIUX_TERMS_DUP_NOISE'));
  assert.ok(legacyBuild.json.tasks[0].generatedBytes > focusedBytes, `${legacyBuild.json.tasks[0].generatedBytes} <= ${focusedBytes}`);
  const legacyVerify = runGate(legacy.root, ['docpack', 'verify', '--task', TASK_CODE]);
  assert.equal(legacyVerify.code, 0, legacyVerify.out);
  cleanupTemp(legacy.root);

  // focused + slice_filter：持久化、校验一致与内容过滤仍生效
  const fp = setupCompactionProject('sdlc-ctx-filter-', { coversAc: ['AC-AUTH-01-01'] });
  const filteredBuild = runGate(fp.root, ['docpack', 'build', '--task', TASK_CODE, '--filter-ac', 'AC-AUTH-01-01']);
  assert.equal(filteredBuild.code, 0, filteredBuild.out);
  assert.equal(filteredBuild.json.tasks[0].contextCoverage.complete, true, filteredBuild.out);
  assert.match(readText(fp.root, fp.docs.TASK), /slice_filter:/);
  const filteredRegion = genRegion(readText(fp.root, fp.docs.TASK));
  assert.ok(filteredRegion.includes('AC-AUTH-01-01'));
  assert.ok(filteredRegion.includes('COPY-01'));
  assert.ok(!filteredRegion.includes('FR-AUTH-02-01'), 'slice_filter 应过滤不在过滤范围的通用表格行');
  const fv = runGate(fp.root, ['docpack', 'verify', '--task', TASK_CODE, '--filter-ac', 'AC-AUTH-01-01']);
  assert.equal(fv.code, 0, fv.out);
  const mismatch = runGate(fp.root, ['docpack', 'verify', '--task', TASK_CODE, '--filter-ac', 'AC-AUTH-01-02']);
  assert.equal(mismatch.code, 1, mismatch.out);
  assert.ok(findingsOf(mismatch, 'TASK-SLICE-SET-MATCH').some((f) => /过滤参数与任务包持久化/.test(f.message)), mismatch.out);
  assert.equal(runGate(fp.root, ['docpack', 'verify', '--task', TASK_CODE, '--clear-filter']).code, 1);
  assert.equal(runGate(fp.root, ['docpack', 'build', '--task', TASK_CODE, '--clear-filter']).code, 0);
  assert.doesNotMatch(readText(fp.root, fp.docs.TASK), /slice_filter:/);
  assert.equal(runGate(fp.root, ['docpack', 'verify', '--task', TASK_CODE]).code, 0);
});

test('UIUX 页面编号兼容 P01/P11A 与 C-P 文案键：按任务页面过滤且不误判 C-P-01 为页面', () => {
  const p = setupCompactionProject('sdlc-ctx-p01-');
  mutateDoc(p.root, p.docs.UIUX, (raw) => raw
    .replaceAll('P-01', 'P01')
    .replaceAll('P-99', 'P99')
    .replace(
      '| COPY-99 | H1 | 其他页标题 | 其他页 | FR-AUTH-01-03、AC-AUTH-01-03 |',
      '| COPY-99 | H1 | 其他页标题 | 其他页 | FR-AUTH-01-03、AC-AUTH-01-03 |\n| C-P-03 | P02 标题 | 强制改密 | P02_COPY_NOISE | FR-AUTH-01-01 |',
    ));
  const built = buildFixture(p);
  const task = built.json.tasks[0];
  assert.equal(task.contextCoverage.complete, true, built.out);
  assert.deepEqual(task.contextCoverage.required.pages, ['P01'], built.out);
  assert.deepEqual(task.contextCoverage.included.pages, ['P01'], built.out);
  const region = genRegion(readText(p.root, p.docs.TASK));
  assert.ok(region.includes('P01 冻结页'), built.out);
  assert.ok(region.includes('冻结状态'), built.out);
  assert.ok(!region.includes('P99'), 'P99 页面内容不应进入 P01 任务投影');
  assert.ok(!region.includes('P02_COPY_NOISE'), 'C-P 文案键归属 P02 而非 P01，不应进入 P01 任务投影');
  assert.ok(!region.includes('C-P-03'), 'C-P 文案键不得被误判为 P-03 页面');
  const verify = runGate(p.root, ['docpack', 'verify', '--task', TASK_CODE]);
  assert.equal(verify.code, 0, verify.out);
});

test('UI 任务缺失 UIUX 上游引用被 TASK-CONTEXT-INCOMPLETE 拦截（禁止删引用规避页面覆盖）', () => {
  const p = setupCompactionProject('sdlc-ctx-nouiux-', {
    coversAc: ['AC-AUTH-01-01'],
    writeScopes: ['web/src/**', 'web/tests/**'],
    title: '冻结前端页面任务包',
    bodyCover: '覆盖 AC-AUTH-01-01。',
  });
  mutateDoc(p.root, p.docs.TASK, (raw) => raw.replace(/^\| UIUX-AUTH-001 \|[^\n]*\n/m, ''));
  const build = runGate(p.root, ['docpack', 'build', '--task', TASK_CODE]);
  assert.equal(build.code, 1, build.out);
  const findings = findingsOf(build, 'TASK-CONTEXT-INCOMPLETE');
  assert.ok(findings.some((f) => /UIUX 上游引用/.test(f.message)), build.out);
});

test('多模块 focused 投影：DB/TD 仅保留任务相关表/模块/行，裁剪其他模块的索引/查询/参照/回滚/聚合/接口/安全行', () => {
  const p = setupCompactionProject('sdlc-ctx-multimod-');
  mutateDoc(p.root, p.docs.DB, (raw) => raw
    .replace('## 4. 索引设计\n\n| 索引名 | 表 | 字段 | 类型 |',
      '## 4. 索引设计\n\n### 4.1 索引清单\n\n| 索引名 | 表 | 字段 | 类型 |')
    .replace('## 5. 参照关系',
      '### 4.2 核心查询与索引对应\n\n|编号|场景与接口项|过滤条件|排序/分页|预期使用索引|设计核对|\n| --- | --- | --- | --- | --- | --- |\n| DQ-01 | 冻结记录查询 | card_freeze_record | 单行 | uk_card_freeze_card | KEEP_DQ_ROW |\n| DQ-02 | 无关表查询 | unrelated_table | 单行 | idx_other_table | OTHER_DQ_NOISE |\n\n## 5. 参照关系')
    .replace('unrelated_table 为无关表引用。',
      'unrelated_table 为无关表引用。\n\n| 来源表.字段 | 目标表.字段 | 关系 | 删除/变更联动 | 完整性保障方式 |\n| --- | --- | --- | --- | --- |\n| card_freeze_record.id | 无 | 独立 | KEEP_REF_ROW | 主键 |\n| unrelated_table.id | 无 | 独立 | OTHER_REF_NOISE | 无 |')
    .replace('### 8.3 后续结构变更约束',
      '- 无关表 unrelated_table 清理 OTHER_ROLLBACK_NOISE。\n\n### 8.3 后续结构变更约束'));
  mutateDoc(p.root, p.docs.TD, (raw) => raw
    .replace(/### 4\.2 架构视图与运行约束（标准 4\.5）\n\n1\. [\s\S]*?\n5\. 扩展接入边界：不预留隐藏接口。/,
      '### 4.2 架构视图与运行约束（标准 4.5）\n\n| 模块 | 部署单元 | 职责边界 | 独占数据主权 |\n| --- | --- | --- | --- |\n| MOD-AUTH 认证 | node-server | KEEP_MODULE_ROW | card_freeze_record |\n| MOD-OTHER 其它 | node-server | OTHER_MODULE_NOISE | other_table |')
    .replace('- 请求级幂等记录仅保存 HTTP 200 成功结果，失败响应不写入。',
      '- 请求级幂等记录仅保存 HTTP 200 成功结果，失败响应不写入。\n\n| 聚合根 | 所属模块 | 聚合边界与内部实体 | 核心不变量 | 跨聚合/多聚合事务取舍 |\n| --- | --- | --- | --- | --- |\n| CardFreeze | MOD-AUTH | KEEP_AGG_ROW | 不变量 | 同事务 |\n| OtherAgg | MOD-OTHER | OTHER_AGG_NOISE | 无 | 无 |')
    .replace('| `card_freeze_record` | 新增 | 冻结记录持久化 | MOD-AUTH 独占 |',
      '| `card_freeze_record` | 新增 | 冻结记录持久化 | MOD-AUTH 独占 |\n| `unrelated_table` | 新增 | 无关表持久化 | MOD-OTHER 独占 | OTHER_TABLE_NOISE |')
    .replace('- 逻辑删除采用 A-delete-token：未删除记录 is_deleted=0、delete_token=0；删除写 is_deleted=1、delete_token=id 并保留原业务字段；唯一约束 (card_no, delete_token)；不使用物理删除；逻辑删除记录永久保留，不设自动清理或物理删除期限。',
      '- 逻辑删除采用 A-delete-token：未删除记录 is_deleted=0、delete_token=0；删除写 is_deleted=1、delete_token=id 并保留原业务字段；唯一约束 (card_no, delete_token)；不使用物理删除；逻辑删除记录永久保留，不设自动清理或物理删除期限。\n- 无关表 unrelated_table 保留 OTHER_RETENTION_NOISE。')
    .replace('| 安全与输入防护 | 参数绑定、请求体 64 KiB 上限、错误信封不回显内部信息 | NFR_VERIFY_SEC_NOISE |',
      '| 安全与输入防护 | 参数绑定、请求体 64 KiB 上限、错误信封不回显内部信息 | NFR_VERIFY_SEC_NOISE |\n| 无关性能（MOD-OTHER） | OTHER_PERF_NOISE | OTHER_VERIFY_NOISE |')
    .replace('THREAT_MODEL_NOISE。',
      'THREAT_MODEL_NOISE。\n- 无关模块（MOD-OTHER） THREAT_OTHER_NOISE。'));
  const built = buildFixture(p);
  assert.equal(built.json.tasks[0].contextCoverage.complete, true, built.out);
  const region = genRegion(readText(p.root, p.docs.TASK));
  for (const keep of ['KEEP_DQ_ROW', 'KEEP_REF_ROW', 'KEEP_MODULE_ROW', 'KEEP_AGG_ROW', 'card_freeze_record']) {
    assert.ok(region.includes(keep), `应保留任务相关行：${keep}\n${built.out}`);
  }
  for (const noise of ['OTHER_DQ_NOISE', 'OTHER_REF_NOISE', 'OTHER_ROLLBACK_NOISE', 'OTHER_MODULE_NOISE', 'OTHER_AGG_NOISE', 'OTHER_TABLE_NOISE', 'OTHER_RETENTION_NOISE', 'OTHER_PERF_NOISE', 'THREAT_OTHER_NOISE', 'idx_other_table', 'unrelated_table.id']) {
    assert.ok(!region.includes(noise), `不应包含无关模块/表内容：${noise}\n${built.out}`);
  }
  assert.equal(runGate(p.root, ['docpack', 'verify', '--task', TASK_CODE]).code, 0, built.out);
});

test('全栈 TASK 粒度：同一功能同时含后端与前端 write_scope 时保留两边上下文（API 后端细节 + TD 后端 + UIUX 页面）', () => {
  const p = setupCompactionProject('sdlc-ctx-fullstack-', {
    coversAc: ['AC-AUTH-01-01', 'AC-AUTH-01-02'],
    writeScopes: ['src/server/**', 'src/db/**', 'src/public/**', 'test/server/**', 'test/public/**'],
    title: '卡片冻结全栈功能任务包',
    bodyCover: '覆盖 AC-AUTH-01-01、AC-AUTH-01-02。',
  });
  const built = buildFixture(p);
  const task = built.json.tasks[0];
  assert.equal(task.contextCoverage.complete, true, built.out);
  assert.deepEqual(task.contextCoverage.included.pages, ['P-01'], built.out);
  const region = genRegion(readText(p.root, p.docs.TASK));
  assert.ok(region.includes('API_STEP_DETAIL'), '全栈任务 API 投影不能按纯前端 consumer 压缩，应保留后端接口步骤细节');
  assert.ok(region.includes('src/server/'), '全栈任务 TD 投影不应只保留前端视角');
  assert.ok(region.includes('src/db/'), '全栈任务 TD 投影应保留后端数据层约束');
  assert.ok(region.includes('P-01 冻结页'), '全栈任务 UIUX 投影应保留页面上下文');
  assert.equal(runGate(p.root, ['docpack', 'verify', '--task', TASK_CODE]).code, 0, built.out);
});
