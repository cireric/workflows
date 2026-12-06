# Memory Space 治理（执行层）

> 判断依据见 `memory-quality-model.md` §9；本文给可执行步骤。
> 实测基线：2026-12-06 一次 374 → 28 的清理（`dsh-mnemon@0.5.60` / native provider）。

## 1. 什么时候该做

- `mnemon_status.aggregate.totalInsights` 明显多于「现存文档数 + 活跃知识条数」；
- 召回结果里出现指向已删文档的 `Cold path`（文件不存在）；
- 同一事实在不同时间被记了多次（开头相似、结论相同）；
- 例行治理（与 Documents 同轮或每季度）。

## 2. 只读盘点（不改库）

数据库：`<storageRoot>/data/<space-id>/mnemon.db`，表 `insights / edges / oplog`。

```sql
-- 冷引用（两种历史写法都要匹配）
select count(*) from insights
 where deleted_at is null
   and (content like 'Document: %' or content like 'Archive index for document%');

-- 每条冷引用指向的文档 id
select id, substr(content, instr(content,'Document ID: ')+13, 36)
  from insights where content like 'Document: %' and deleted_at is null;
```

判据：把上述文档 id 与 `documents/index.json` 的 id 集合做差集 —— **index 里没有的即孤儿**。
注意：冷引用只在文档**归档**时生成，从未归档过的 canonical 文档本来就没有冷引用，别把「0 条命中」当成漏查。

## 3. 清理顺序（顺序错了会浪费大量时间）

1. **孤儿冷引用**：差集出来的全部 forget。它们数量最大、判定最机械。
2. **重复副本**：按开头归并（去括号/数字/空白后取前 14 字）找同簇，保留最完整的一份删其余。
3. **版本快照**：写死小版本号、单机配置、一次性审计数字的条目，确认已被后续版本推翻即删。
4. **价值四问**：剩下的才需要逐条判断；仍有效的**提升进 canonical 再删**。

## 4. 执行与安全

- 备份：`sqlite3 <db> ".backup '<backup>/mnemon-db-<ts>.db'"`（不要 `cp`，WAL 会不一致）。
- 删除工具：`mnemon_forget` **只接受单个精确 id**，无批量接口；CLI `mnemon forget <id>` 同语义，可循环。
- 删除是 **soft delete**（`deleted_at` 置位，行保留），可用备份或直接清字段恢复。
- 先拿一条试跑并核对回执（`Insight soft-deleted successfully`），再跑批量。
- 批量脚本「先匹配再删」：把计划 id 与当前 live id 列表求交，**长度不等就停**——防止臆造 id 静默跳过。
- 完成后双向校验：`未删除冷引用 = 0`、`deletedInsights` = 原值 + 删除数、`totalInsights` = 原值 − 删除数。

## 5. 空间 → 文档倒流（防复发）

空间只增不减的根因是「只写不搬」。清理后必须把仍有效的条目提升：

- 平台机制/工具链事实 → 对应 canonical（如 `034c3114` / `68176a53`）；
- 项目决策 → 该项目的踩坑/决策总集；
- 通用方法 → 技能（如 `memory-quality-model.md`）。

提升时**保留原记录的实测标注**（日期、实测/推断），不要改写成更确定的语气。

## 6. 度量

| 指标 | 来源 | 健康值 |
|---|---|---|
| live insights | `mnemon_status.aggregate.totalInsights` | 与真实知识量同量级；持续单调增长即异常 |
| deleted insights | 同上 | 只增不减说明清理过但没复盘 |
| 孤儿冷引用 | 只读 SQL | **0** |
| 重复组 | 开头归并聚类 | 0（发现即合并）|
| edgeCount / live | 同上 | 异常高往往意味着大量冷引用节点（2026-12-06：8945 → 1679）|

## 7. 版本

| 日期 | 版本 | 变更 |
|---|---|---|
| 2026-12-06 | v1.0 | 首版：触发条件、只读盘点 SQL、四步清理顺序、备份与 soft delete 执行纪律、空间→文档倒流、度量指标 |
