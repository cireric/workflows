# Documents 语义治理、批次执行与冷库生命周期

> 入口：SKILL.md 步骤 4。价值四问与审批矩阵见 [quality-and-policy.md](quality-and-policy.md)；硬性门控唯一定义见 [SKILL.md](../SKILL.md)。
> 只处理 Mnemon Documents，不处理 workspace `docs/`、Runtime、Memory Spaces 或 `skills`。

## 1. 语义分类、聚类与保护

先过 [quality-and-policy.md](quality-and-policy.md) §1 价值四问：**final-state 复述、纯交付账目、纯批次索引**若无独立 why / 坑 / 开放风险，不建也不留 canonical。踩坑经验按项目聚合为单一《`<project>` 踩坑总集》，按 feature 分节。

| 类型 | 判据 | 处理 |
|---|---|---|
| **K 常驻知识** | 架构 / ADR / 指南 / 规范 / 基线 / 索引 | active；原地 `update`；一主题 1 篇 |
| **E 证据记录** | spec / 评审 / 交付 / 验收 / 收口 / 交接 / 复盘 / 诊断 | 关闭前 active；关闭后写收口/canonical → 归档或清理旧轮次 |
| **T 临时件** | 状态 / 进度 / 待办 / 下一轮 / HANDOFF | 7–14 天或下一轮开始 → 归档/合并 |
| **S 被取代** | 显式「废弃 / 取代 / 旧版 / 重写」且有 successor | 改完活跃入链指针后归档 |

- **按承接关系聚类，不按标题前缀**（同族文档常不带项目名前缀）；project key、feature tag 或角色任一 `unknown` → 只列人工清单，不自动执行。
- **重复/过期**：同决策范围且「草案/评审 → 收口/定稿」或高度重叠 → 走 §2 蒸馏合并。老 ≠ 过期；K 类过期只 `update`（除非有明确 successor）。
- **保护规则（任一命中不归档、不删除）**：K 类；唯一证据（事故时间线 / 审计 / ADR 否决理由 / 实测数据）；开放特性；`unknown`；用户明确要求保留；被活跃文档 / `AGENTS.md` / 技能 / `MEMORY.md` **作为当前契约/行为依赖**引用。
  - 历史引用（「关联 / 参考 / 前文分工」）不阻止归档，但须在收口/来源段保留指针。
  - 项目索引（标题含「文档索引」）中的引用不计入 ≥3 次恢复阈值。

## 2. 收口与蒸馏合并（D 路径）

同主题 ≥2 篇且可合并 → 先蒸馏合并再清理源件，**禁止无收口/canonical 直接归档或删除**。

1. **读全簇**（active + archived），建覆盖矩阵：`源文档 ID → 独有决策/证据 → canonical 对应节`。
2. **写 canonical**：新建或 `update` 一篇 K，标题/描述明确合并后的范围。canonical **只写仓库不可推导的 why、否决理由、高复现成本坑与开放风险 + repo 指针**；禁写版本号、价格、跑分、促销、单机状态等快变信息。
3. **验证真吸收**：「已归档 ≠ 已合并」，「被引用 ≠ 被吸收」。合并版可能过期，蒸馏前须回源码核对关键事实；逐项确认每个源文档独有结论已落入对应小节（或显式标「已废弃」及理由），再核对来源节已列源 ID 与日期。
4. **改活跃入链**：把活跃文档 / `MEMORY.md` 里「细节见 `<id>`」类契约依赖改指 canonical。
5. **清理源文档**：完全覆盖且无唯一证据 → `delete` 候选（工具不可用时走 §4 受控路径）；有历史/证据价值或仅部分重叠 → `archive` 候选；受保护 → `keep`。

## 3. 批次执行与工具纪律

- **批次节奏**：每批 **≤20 篇**，按同一承接簇切分，不跨簇混批。
- **承接者四档**：**A** 有 canonical（先验真吸收再 archive）｜**B** 有 successor（先改入链再 archive）｜**C** 无承接者（过价值四问；正文已在 workspace 可归档；命中 K 保留）｜**D** 仅标题/日期/描述 → **不执行**。
- **固定顺序**：`T8 Pack 校验 (mismatched=0) → 读正文 → 定承接 → 写 canonical 并校验 success → 改活跃入链 → archive/delete → 重读 index.json 校验计数`。任一步失败立即停批，不盲目重试。
- **工具纪律**：
  - `mnemon_document_search` 每 turn 限 **1 次**（批量读正文直接读 `<storageRoot>/documents/active/<filename>`，filename 取自 `index.json`）；按 ID 搜 `document_search` 命中的是「提到它的文档」，不是它本身，锚点解析一律走 `index.json` → `filename`。
  - `mnemon_document_manage` 的 `update` 为**整篇覆盖**（无 append 语义），回写保留非 front-matter 原文字节。
  - `archive` 摘要由 `taskAgentModel` 生成：遇 `QUOTA: 429` 停批报阻塞、不重试；摘要超 1000 字先 `update` 为短摘要再归档；回执须带 lineage（`documents → memory-spaces/item`）。
  - **`archived` 文档不可变**（`update` 直接报错）：指针与来源修补必须在归档前做完。
- **批后必写自检**：误归档候选、ID 错误、跳过入链检查、时效内容误留、计数校验（`active 减少量 = 归档数 − 新建数`）。

## 4. 冷库（Archived）生命周期与受控批量删除

**健康态是 `archived = 0`**：冷库不为省空间而删，只为防止过时结论被 `includeArchived` 误引用。顺序恒为 `distill → archive → prune`，未蒸馏过的文档不进删除候选。

- **TTL 与复活**：默认归档 **TTL 90 天** → 首次体检未判死续期至 **180 天** → 再次未判死续期至 **365 天**（每年一次，每批 ≤20 篇，抽样 ≥10% 或 ≥10 篇复核）。同一篇被 `includeArchived` 或活跃契约引用 **≥3 次且仍有效** → 复活候选（先判并入 canonical 还是独立 active）。
- **引用分型**：
  - **溯源型**（canonical「来源 / 合并并取代」段中的旧 ID）→ 不阻止删除；删后改为「已删除（日期），原文见 T8 Pack」。
  - **契约型**（「细节见 `<id>`」「按 `<id>` 执行」）→ 阻止删除；先并入 canonical 并改指针。
- **删除验收清单（D1–D7，全部满足才可删）**：

| 编号 | 判据 | 校验方式 |
|---|---|---|
| D1 可重建 | 内容可从 repo / git / workspace / canonical 重建 | 核查 `sourcePaths` 或目标文件 |
| D2 已覆盖 | canonical 有等价结论（非仅提到 ID） | 读对应小节语义比对 |
| D3 溯源型引用 | 无活跃契约依赖；接受已归档文档间的引用变成悬空 ID | grep active 文档与 `MEMORY.md` |
| D4 非唯一证据 | 非唯一事故时间线 / 审计 / ADR 否决 / 实测数据 / 外部网页快照 | 人工/语义确认 |
| D5 非 K / 非 unknown | 明确为 E 过程证据或 T 临时件 | 角色判据 |
| D6 备份在位 | 本批 T8 Pack 已校验 `missing=0` | 核对 `payload/documents/{active,archived}/<file>` |
| D7 执行路径合规 | 工具原生支持，或已获专项批量删除授权走受锁脚本 | 见下方执行优先级 |

### 删除执行优先级（统一冲突边界）

1. **工具原生暴露 `delete` 时**（以当次 `mnemon_document_manage` schema 为准）：逐项传 `confirmed: true` + `expectedRevision`（`metadata.indexRevision`）+ `fileRevision`（`items[].provenance.fileRevision`）。
2. **工具未暴露 `delete` 且需批量删除时（受控旁路）**：仅在用户对**具体清单**逐项确认、**专项授权**批量删除、且 T8 Pack 已校验后，使用 [scripts/mnemon-doc-delete.mjs](../scripts/mnemon-doc-delete.mjs)（底层复用 `DocumentController.deleteDocument()`，自动持有 `.index.lock`、校验 `expectedRevision`/`fileRevision`、写索引失败自动回滚文件字节，且与运行中的 DSH 服务端 `statSync` 缓存一致）：
   - 先跑预览（默认 `--dry-run`）：确认目标 ID、状态、入链告警。
   - 再执行：`node scripts/mnemon-doc-delete.mjs --ids-file <list> --backup <pack.zip> --confirm`（每批 ≤20；删经覆盖矩阵确认的 `active` 源文档须额外显式传 `--allow-active`）。
   - 脚本自动完成三向校验（`index.json` active/archived 数 = 磁盘文件数，残留目标 ID = 0）。
3. **脚本不兼容或失败时**：停止并回退 WebUI 详情页手动删除；若 WebUI 也不可行且仍获专项离线授权，须确认无 `.index.lock` 竞争、仅删 `status=archived`、原子重写 `index.json`（不改其余条目）并手动完成三向校验。

**删除后必做两件事**：
1. 在受影响 canonical 的来源节补充溯源提示（「已删除（YYYY-MM-DD），原文见 T8 Pack」）。
2. 若被删文档曾归档过，**紧接执行 [memory-space.md](memory-space.md)** 清理对应孤儿冷引用。

**冷库恢复（逆向，仅离线维护）**：搬回 `active/` → `index.json` 改 `status=active` / `relativePath` / 递增 `revision` / 删 `archivedAt` 与 `archiveSummary` → **同步改文件 front-matter 的 `status`**（状态双写，缺一处即不一致）。
