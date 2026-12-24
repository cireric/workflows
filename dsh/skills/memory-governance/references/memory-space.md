# Memory Space 治理（执行层）

> 入口：SKILL.md 步骤 4b。判断依据（价值四问）见 [quality-and-policy.md](quality-and-policy.md)；硬性门控唯一定义见 [SKILL.md](../SKILL.md)。
> Memory Space 存一条条 **insight**（召回与图关系），与 Documents 长文档是独立两层，不参与 K/E/T 分类。

## 1. 触发信号

- `mnemon_status.aggregate.totalInsights` 远高于「现存文档数 + 活跃知识条数」；
- 召回结果出现指向已删文档的 `Cold path`（文件不存在）；
- 同一事实在不同时间被反复 `remember`；
- **Documents 批量删除归档件之后**（联动必做）；
- 例行季度/周度治理。

## 2. 只读盘点（不改库）

数据库路径：`<storageRoot>/data/<space-id>/mnemon.db`（表：`insights / edges / oplog`）。

```sql
-- 1) 统计两种历史写法的冷引用总数
select count(*) from insights
 where deleted_at is null
   and (content like 'Document: %' or content like 'Archive index for document%');

-- 2) 提取冷引用指向的 Document ID（两种写法按实际格式解析）
select id, substr(content, instr(content, 'Document ID: ') + 13, 36) as doc_id
  from insights
 where deleted_at is null
   and content like 'Document: %'
   and instr(content, 'Document ID: ') > 0;
```

- 将提取的 `doc_id` 集合与 `<storageRoot>/documents/index.json` 的 ID 集合求差集：**不在 `index.json` 中的即为孤儿冷引用**。
- 冷引用只在文档**归档**时生成；从未归档过的 canonical 本无冷引用，0 命中≠漏查。

## 3. 四步清理顺序（不可颠倒）

1. **孤儿冷引用**：差集命中的全部列为 `forget` 候选（数量最大、判定最机械）。
2. **重复副本**：去括号/数字/空白后按开头归并（如前 14 字）找同簇，保留最完整的一份，其余列候选。
3. **过期版本快照**：写死小版本号、单机配置或一次性审计数字且已被后续版本推翻的条目，列 `forget` 候选。
4. **价值四问与空间 → 文档倒流**：对剩余条目过价值四问；仍有效且成体系的机制/决策/方法，**先提升进对应 Documents canonical 或 skill（保留原日期与实测/推断标注）并拿回执，再 `forget`**。只写不搬是空间膨胀的根因。

## 4. 备份与执行纪律

- **备份**：除了 T8 Pack 外，执行前可加做 `sqlite3 <db> ".backup '<backup>/mnemon-db-<ts>.db'"`（**禁止 `cp`**，WAL 会导致快照不一致）。
- **单条软删**：`mnemon_forget` 仅接受单个精确 ID（Native 为 `deleted_at` 置位的 soft delete；三方 Provider 语义见 `capabilities.forget`）。
- **先试跑再批量**：确认审批与备份后，先删 1 条并核对回执（`Insight soft-deleted successfully`），再循环执行剩余清单。
- **交集校验**：批量执行前把待删 ID 列表与当前 `deleted_at is null` 的 live ID 集合求交集，**长度不等立即停止**，防止臆造 ID 静默跳过。
- **双向校验**：执行后核对 `未删除孤儿冷引用 = 0`、`deletedInsights = 原值 + 删除数`、`totalInsights = 原值 − 删除数`。

## 5. 健康度量

| 指标 | 来源 | 健康目标 |
|---|---|---|
| live insights | `mnemon_status.aggregate.totalInsights` | 与真实知识量同量级，无持续单调膨胀 |
| deleted insights | `mnemon_status.aggregate.deletedInsights` | 增量须与本轮删除数一致 |
| 孤儿冷引用 | §2 只读 SQL | **0** |
| 重复组 | 开头归并聚类 | **0** |
| `edgeCount / live` | `mnemon_status.aggregate` | 异常偏高通常指向大量冷引用残留节点 |
