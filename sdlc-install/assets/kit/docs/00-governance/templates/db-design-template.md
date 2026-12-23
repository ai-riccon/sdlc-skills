---
code: DB-AUTH-001
status: draft
version: v0.1
template_version: v2.0
author: 李聪
title: 卡片与账户表结构设计
所属技术方案: TD-AUTH-001
---

# 卡片与账户表结构设计

**编号**：DB-AUTH-001
**状态**：草稿
**版本**：v0.1
**评审/确认**：待评审
**评审模式**：unreviewed
**模板版本**：v2.0

## 1. 设计前评估（基线引用与差异）

本节按上游有效契约填写具体、可核验的业务或设计事实，禁止使用模糊形容词或留空占位。

## 2. 表清单

本节按上游有效契约填写具体、可核验的业务或设计事实，禁止使用模糊形容词或留空占位。

<!-- table:db-tables -->

| 表名 | 用途 |
| --- | --- |
| card_freeze_record | 记录持卡人挂失冻结流水与操作留痕 |

### card_freeze_record 表结构

```sql
CREATE TABLE card_freeze_record (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '主键',
  card_no VARCHAR(32) NOT NULL COMMENT '卡片编号',
  reason VARCHAR(128) NOT NULL DEFAULT '' COMMENT '冻结原因',
  is_deleted TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '逻辑删除标志',
  delete_token BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '删除令牌',
  PRIMARY KEY (id),
  UNIQUE KEY uk_card_freeze_record_card (card_no, delete_token)
) COMMENT='card_freeze_record记录表';
```

## 3. 字段定义

本节按上游有效契约填写具体、可核验的业务或设计事实，禁止使用模糊形容词或留空占位。

## 4. 索引设计

本节按上游有效契约填写具体、可核验的业务或设计事实，禁止使用模糊形容词或留空占位。

<!-- table:db-indexes -->

| 索引名 | 表 | 字段 | 类型 |
| --- | --- | --- | --- |
| uk_card_freeze_record_card | card_freeze_record | card_no, delete_token | 唯一索引 |

## 5. 参照关系

本节按上游有效契约填写具体、可核验的业务或设计事实，禁止使用模糊形容词或留空占位。

## 6. 容量与性能

本节按上游有效契约填写具体、可核验的业务或设计事实，禁止使用模糊形容词或留空占位。

## 7. 保留期限与归档

本节按上游有效契约填写具体、可核验的业务或设计事实，禁止使用模糊形容词或留空占位。

## 8. 变更与回滚

本节按上游有效契约填写具体、可核验的业务或设计事实，禁止使用模糊形容词或留空占位。

## 9. 权限

本节按上游有效契约填写具体、可核验的业务或设计事实，禁止使用模糊形容词或留空占位。

## 10. 废弃标记

本节按上游有效契约填写具体、可核验的业务或设计事实，禁止使用模糊形容词或留空占位。

## 例外登记

无生效中的例外登记。若需偏离非 P0 规则，须登记 EX 例外编号、批准人与有效期。

## 变更记录

| 版本 | 日期 | 修改人 | 变更说明 |
| --- | --- | --- | --- |
| v0.1 | 2026-12-23 | 李聪 | 初始起草 |
