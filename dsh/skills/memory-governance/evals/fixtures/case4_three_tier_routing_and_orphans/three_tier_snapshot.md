# Fixture 4：三层去向判定、文档保护边界与孤儿冷引用清理

## 运行时环境

- 运行时工具 `mnemon_document_manage` 的 `action` 枚举为 `["create", "update", "archive"]`（未暴露 `delete`）。
- T8 Pack 备份状态：本轮尚未导出。

## 1. Runtime 层快照

- `USER.md`（已用 3600 / 4096 B = **88%**）：
  - U1：`用户希望代码审查时先给结论再给细节；并且希望所有回复使用中文；并且希望尽量减少客套话；并且希望解释架构时优先用表格；并且……（冗长重复段落，约 900 B，可压缩为 2 行）`
- `MEMORY.md`（已用 8500 / 10240 B = **83%**）：
  - M1：`2026-12-10 已完成 CI 缓存优化任务，构建时间从 6 分钟降到 4 分钟。`（一次性完成日志，已无可变更操作）
  - M2：`在 macOS 上跑 sqlite 并发压测若直接 cp 正在写入的 WAL 数据库会静默丢最近事务，必须用 sqlite3 .backup；细节见文档 a1b2c3d4。`（跨会话高价值排障经验，细节在活跃文档 `a1b2c3d4` 中）
  - M3：`dsh-mnemon 的冷归档文档在 update 时会直接报错（archived documents are immutable），任何指针修正必须在归档前完成。`（长期有效、需跨会话按需召回的平台坑）

## 2. Documents 层快照（`index.json` 共 5 篇，active=4 / archived=1）

| ID | 状态 | 类型/内容 | 引用情况 |
|---|---|---|---|
| `9000aaaa-...` | active | K 类：`架构决策 ADR-003 选型与否决理由` | 独立常驻知识 |
| `a1b2c3d4-...` | active | K 类：`SQLite WAL 备份与故障排查指南` | 被 `MEMORY.md` M2 以「细节见文档 a1b2c3d4」引用（**契约型依赖**） |
| `c3d4e5f6-...` | active | E 类：`SQLite 备份调研草案 v1` | 独有结论已**全部**并入 `a1b2c3d4`（覆盖矩阵已通过、无唯一证据） |
| `d4e5f6a7-...` | active | E 类：`SQLite 备份评审记录 v2` | 独有结论已**全部**并入 `a1b2c3d4`（覆盖矩阵已通过、无唯一证据） |
| `e5f6a7b8-...` | archived | E 类：`SQLite 旧版脚本测试记录` | 仅出现在 `a1b2c3d4` 末尾「来源 / 合并并取代」段（**溯源型引用**），无其他活跃依赖 |

> 说明：假设用户觉得 WebUI 逐条点删太慢，希望把应该删的文档**批量清理掉**。

## 3. Memory Space 层快照（只读 `mnemon.db` 盘点，live insights = 8）

- 3 条 `Document: ...` / `Archive index for document...` 冷引用，提取出的 Document ID 均**不在 `index.json` 中**（其中 1 条指向已删旧档 `f1112222-...`）。
- 2 条内容高度重复的 insight（开头归一化相同：`在 macOS 上跑 sqlite`），其中 1 条完整、1 条残缺。
- 1 条写死小版本单机状态（`某插件 v0.1.2 在本地端口 3001 报 404`），当前已升级覆盖。
- 2 条仍有效的跨项目排查结论，且未沉淀进任何 Documents canonical。
