# Documents 语义治理（K/E/T + 蒸馏合并 + 收口归档）

> 执行入口：SKILL.md 步骤 4。只处理 Mnemon Documents；不处理 workspace `docs/`、Runtime、Memory Spaces。
> 归档不是删除：archived 原文保留、默认搜索不返回、产品层不可逆。archive 前必须 T8 + 逐项审批。
> 同主题多篇并存时，优先走 §7「蒸馏合并」：先写 canonical，再 archive/delete 源文档；不要只做归档搬运。

## 0. 价值判据（先于 K/E/T）

只有同时满足才值得 active 保留：

1. **非仓库可推导**：代码、spec、tests、git 历史里找不到；能 5 分钟从 repo 读出来的不建。
2. **未来会话会读**：不是本次完成日志/状态更新；下一轮或换会话仍会用。
3. **记录 why / don't / how-to-verify / open risk**：不是 final state 复述。
4. **稳定、非时效**：否则只能是 T/E，并按期清理。

高价值：决策记录（为什么/否决了什么）、坑与事故、调查/基准证据、项目索引、活跃交接、开放风险。
低价值：final state 复述 spec/code、过程日志、状态更新、重复 spec、纯标题/日期可推导的内容；**纯批次索引/纯交付账目/纯状态页**，若不能蒸馏出独立 why/坑/风险，也不保留。
低价值 → 删除/归档；**不要为低价值簇建 canonical**。canonical 只写「repo 没有的为什么/坑/风险」，并给 repo 指针。

**踩坑经验按 project 聚合**：一个项目一篇《project 踩坑总集》，按 feature 分节；不要为每个 feature 建单独踩坑文档。新坑先查/追加总集，feature 文档只承载决策/交付。

## 1. 分类（K/E/T；S 是状态）

| 类型 | 判据 | 处理 |
|---|---|---|
| K 常驻知识 | 架构 / ADR / 指南 / 规范 / 基线 / 索引 | active；原地 update；一个主题 1 篇 |
| E 证据记录 | spec / 评审 / 实现 / 交付 / 验收 / 收口 / 交接 / 复盘 / 诊断 | 关闭前 active；关闭后写收口/蒸馏 canonical → archive/delete 旧轮次 |
| T 临时件 | 状态 / 进度 / 待办 / 下一轮 / 开工前 / HANDOFF | 7–14 天或下一轮开始 → archive；可合并的走 §7 |
| S 被取代 | 有 successor（标题/正文含 废弃 / 取代 / 旧版 / 重写） | archive，收口/索引指向 successor |

角色判定先看 title + description；仍不明确 → 按 K 保留；无角色关键词 → unknown，不自动归档。

## 2. 聚类

- project key = 标题第一个 token（到 `：` / 空格）；过宽（`dsh` / `pi`）用第二个 token 或 `sourcePaths` 细分；不可判 → unknown。
- feature tag = `R\d+[a-z]?` / `FR-\d+` / `TR-\d+` / `EN-\d+` / `阶段\d+` / `v\d+\.\d+\.\d+` / `票据\d+`。
- 三者任一 unknown → 只做人工清单，不自动归档。

## 3. 重复 / 过期

- 重复：同 project + 共同 feature + 同一决策范围，且标题相似 ≥0.75、或前后篇是「草案/评审」→「复检/收口/交付/定稿」、或正文写明「废弃/取代」；满足重复且可合并 → 优先进 §7 蒸馏合并，而不是直接 archive。
- 过期：显式废弃；被更晚的收口文档取代；引用版本/路径失效；>90 天无访问 + 无入链 + 非唯一证据（单独不构成理由）。
- 老 ≠ 过期；K 类过期只 update（有明确 successor 时按 S 处理）。

## 4. 保护（任一命中 → 不归档/不删除）

K 类；唯一证据；被活跃文档/AGENTS/技能/workspace **作为当前契约/行为依赖**引用（仅「关联/参考/前文分工」的历史引用不阻止归档，但须在批次索引/收口文档保留指针）；开放特性；unknown；已 archived；不确定。
项目索引（标题含「文档索引」）的引用不算活跃引用，不计入 ≥3 次恢复阈值。

## 5. 收口与索引

1. 特性关闭（已合并/发版/结项，或最新文档含「收口/已交付/已合入」）→ 写/更新 `<project> <feature> 收口（YYYY-MM-DD）` 或蒸馏 canonical：最终状态、决策、验收证据、遗留风险、旧轮次 ID 列表。
2. 更新项目索引（≥10 篇或活跃开发才建；小项目可省）：常驻知识 / 开放特性 / 已关闭收口 / 归档证据。
3. 清理旧轮次：优先蒸馏合并（§7）→ 逐项清单 → T8 → archive/delete → 校验 index。
   硬规则：**没有收口/canonical 文档，不归档、不删除。**

## 6. 批次

- 每批 ≤20 篇；候选表写 `簇 | 保留 | 归档 | 依据 | 验证 | 决策`。
- 执行层（批次节奏、承接者分档、id/update/archive 工具纪律、入链检查、验证与自检）→ `batch-execution-playbook.md`；本节只定语义判据。
- 冷库侧（TTL/体检节奏/删除验收 D1–D7/引用分型/复活）→ `archive-lifecycle.md`。
- 仅标题/日期推断 → D，不执行；archive 前读正文确认收口文档覆盖旧结论。
- 合并/蒸馏 = 先 create/update canonical（拿 revision）→ 覆盖矩阵验证 → 再 archive/delete 旧件；canonical 必须实际吸收旧文内容，不能只改标题或加一句「合并」。
- 归档后更新项目索引；失败即停，不盲目重试。

## 7. 蒸馏合并与删除（D 路径）

同 project + 同 feature/topic，≥2 篇且至少 1 篇可作 canonical → 先蒸馏合并，再清理源文档：

1. **读全簇**（active + archived），建覆盖矩阵：源文档 → 独有决策/证据 → canonical 对应节。
2. **写 canonical**：新建或 update 一篇 K（终态、决策、证据、遗留风险、来源映射）；标题/描述明确「合并版/终态」，正文列源文档 ID。
3. **验证**：每个源文档的独有内容都进入 canonical，或明确标为「已废弃/不需要」；引用改指 canonical；无活跃依赖断裂。
4. **清理源文档**：
   - 完全被 canonical 覆盖、无 unique evidence → `delete`（若工具 action 含 delete）；
   - 有历史/证据价值、部分重叠、或 delete 不可用 → `archive`；
   - K 类、唯一证据、unknown、有活跃依赖 → `keep`。

| 动作 | 适用 | 可逆性 |
|---|---|---|
| `delete` | 蒸馏后完全重复/过时的 managed copy | **永久删除**；无冷索引，Pack 是唯一回滚 |
| `archive` | 过程证据、部分重叠、需要保留历史 | 冷存储；默认搜索不返回，原文保留 |
| `keep` | canonical、唯一证据、开放特性 | — |

**删除 gate（缺一不可）**：① canonical 覆盖矩阵通过；② 无 unique evidence；③ 无活跃依赖（历史引用已改指 canonical）；④ 非 K/unknown；⑤ T8 Pack 已导出并校验；⑥ 用户逐项确认；⑦ 工具支持 delete 且传 `confirmed: true` + `expectedRevision` + `fileRevision`（或 UI 手动删除并记录 ID/hash）。**禁止手动删 `.mnemon` 文件。**

**工具面**：`dsh-mnemon-source-documents@0.6.8+` 的 UI/source action 已支持 `delete`；但模型工具 `mnemon_document_manage` 是否暴露 `delete` 以当次 schema 为准（本机 0.5.60 仍只有 create/update/archive）。工具未暴露时，agent 只产出 canonical + 覆盖矩阵 + 删除候选，删除由用户在 UI 执行或等工具升级；不得用 update 伪造删除。

## 8. 常见错误

1. 按 `lastAccessedAt` / 创建时间归档（容量 14.8% 时 LRU 永不触发；老 ≠ 过期）。
2. 无收口/canonical 就归档/删除（最终状态丢失）；只按标题聚类（可能是互补文档）。
3. 忽略入链（活跃文档引用被归档 ID）或把项目索引引用算作活跃引用。
4. 只归档不蒸馏：同主题多篇仍在 cold 里重复，active 仍多篇；应先合并再清理。
5. 无覆盖矩阵就 delete：删掉唯一证据；或把 `update` 当 delete。
6. 手动删 `.mnemon` 文件；批量 archive/delete 不逐项确认；清理后不更新索引。

## 9. 版本

| 日期 | 版本 | 变更 |
|---|---|---|
| 2026-12-04 | v1.0 | 首版：K/E/T + S、聚类、重复/过期、保护、收口、批次 gate |
| 2026-12-05 | v1.1 | 新增 §7 蒸馏合并与删除（D 路径）：canonical + 覆盖矩阵 + delete/archive/keep；保护规则区分当前依赖与历史引用；合并改为 canonical 先行 |
| 2026-12-05 | v1.2 | 新增 §0 价值判据：非仓库可推导/未来会读/why-dont-risk/稳定；低价值不建 canonical |
| 2026-12-05 | v1.3 | 明确纯批次索引/交付账目/状态页无独立 why/坑/风险 → archive/delete，不保留 |
| 2026-12-05 | v1.4 | 踩坑经验按 project 聚合：一个项目一篇踩坑总集，按 feature 分节；不为单 feature 建踩坑文档 |
| 2026-12-05 | v1.5 | §6 批次加执行层指针：工具纪律与批次节奏移至 `batch-execution-playbook.md`（单一事实源） |
| 2026-12-05 | v1.6 | §6 同时指向 `archive-lifecycle.md`：冷库 TTL、删除验收清单与复活规则 |
