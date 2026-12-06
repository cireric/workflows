---
name: memory-governance
description: "Use when 用户触发「运行记忆治理检查」「记忆治理」「复盘记忆系统」，或出现 Mnemon 记忆治理信号：USER.md/MEMORY.md 容量≥80%、Documents active 近上限/过程记录堆积/语义重复/过期、记忆条目冲突/过时/重复/流水账、记忆体连续≥14 天零召回（需控制台数据）、dsh/mnemon 版本变更后的治理备份、沉淀候选池待消化、归档文档积压（archived>0）、Memory Space insight 数异常增长/召回出现指向已删文档的冷引用/同一事实被记多份，或出现「这条该不该留 / 该放哪一层」的质量判断争议。仅用于记忆系统治理类任务；日常单条记忆读写与 recall 查询不在此列。"
disable-model-invocation: true
---

# Memory Governance（记忆治理复盘）

> 执行规范唯一事实源 = 本技能目录（SKILL.md + `references/*.md` + `scripts/*.mjs`），自包含、不依赖外部文档；候选池写入落点 = `$DSH_HOME/state/memory-governance/pending-sediment.md`（运行态数据，非规范；默认 `~/.dsh/...`，约定见 `$DSH_HOME/state/README.md`）。

## 概述

六步治理复盘（快照→Runtime 审计→蒸馏决策→Documents 治理与健康→会话扫描→报告+备份）。核心原则：**只出候选；破坏性动作逐项等确认；证据只写验证过的，未知就写未知**。

**判断层先于流程层**：什么算好记忆、凭什么留、凭什么删，见 `references/memory-quality-model.md`（三条元原则 / 四维质量 / 半衰期分层 / 10 条反模式 / 价值四问 / 可观测指标）。**流程不清回流程，判断不清回质量模型**——不要用流程的完整性掩盖判断的缺失。

## 何时使用 / 何时不使用

**用**：触发语命中，或出现容量≥80%、Documents 过程记录堆积/语义重复/过期、条目冲突/过时/重复、记忆体零召回、版本升级备份、候选池待消化等治理信号。
**不用**：日常单条 add/replace、recall 检索、记忆体创建/合并、Mnemon 用法问答——日常读写不属于治理复盘。

## 执行指令（六步）

1. **快照**：按「数据来源矩阵」逐字段取数；来源不可得 → 写「未知（来源不可得）」或「未覆盖」，**禁止占位、补全或默认健康**。

   | 字段 | 来源（优先级） | 当前工具面 |
   |---|---|---|
   | Runtime 条数、USER/MEMORY 容量 | 会话注入的 USER.md / MEMORY.md 快照头 | 主会话可得；无注入（如子代理）→ 未知 |
   | Memory Spaces active/total、记忆体健康 | `mnemon_status`（聚合）＋ `mnemon_memory_bodies`（逐体能力/status） | 可得 |
   | Documents active/archived、size、lastAccessedAt | 控制台（A）→ 只读 `<storageRoot>/documents/index.json`（B 回退，root 已知时） | 可得；root 未知/文件不可读 → 未知 |
   | 归档文档被引用次数 | `index.json` archived 列表 + 工作区 grep（B 级） | 可得（root 已知时）；不可读 → 未覆盖 |
    | Memory Space：insights / deleted / edges | `mnemon_status.aggregate` | 可得 |
    | 空间内孤儿冷引用、重复副本 | 只读 `<storageRoot>/data/<space>/mnemon.db`（B 级） | 可得（root 已知时）；不可读 → 未覆盖 |
   | 零召回天数 | 控制台；无对应工具 | 工具面不可得 → 未覆盖 |

   字段可得性随 Mnemon 版本变化，以当次实测工具面为准；不得按文档想当然补字段。
   Runtime 注入快照可能滞后；审计时只读 `<storageRoot>/runtime/memories.json` 交叉核对（B 级），差异记「快照滞后」。
   `index.json` 是官方定义的 Documents 元数据事实源，**只读不改**；root 解析：`storageScope=global`→`~/.mnemon`，`workspace`→`<workspace>/.mnemon`，`custom`→配置路径；不确定写「未知」，不得猜路径。
2. **Runtime 审计**：按下文「记忆准入门槛」逐条校对 USER.md/MEMORY.md → 产出候选（类型/证据/动作）。冲突检查（T6）：同一实体/路径/版本号/PIN 出现多个值、日期状态句、双归属、被新证据推翻——逐条对照，呈证后由用户裁决。只生成建议，不执行。
3. **蒸馏决策**：按「Runtime 退役决策」逐条给去向（**先判价值，再定 Documents / Memory Space / 直接退役**）。
4. **Documents 治理与健康**：先语义、后容量。按 `references/documents-governance.md` 对 active Documents 做项目/特性聚类，分 K（常驻知识）/ E（证据记录）/ T（临时件），产出「保留/收口/**蒸馏合并**/归档/删除」候选；硬规则：**无收口/canonical 文档不归档、不删除；唯一证据、K 类、被作为当前依赖引用不归档；仅标题/日期（D）不得执行**。同主题 ≥2 篇且可合并 → 先过 §0 价值四问；仓库可推导的 final-state 不建/不保留，canonical 只写非仓库可推导的决策/坑/风险并给 repo 指针；再走 §7 蒸馏合并（canonical + 覆盖矩阵）。删除仅在完全覆盖、无唯一证据、无活跃依赖、工具支持 `delete`、T8 + 逐项确认时使用。再按 `index.json` 的 `lastAccessedAt` 排 LRU（B 级；控制台 A 级优先）；T4 容量阈值仍为 80%。「已归档但被反复引用」：**1–2 次=正常冷引用，≥3 次且活跃=恢复候选；项目索引中的引用不计入**。T5 零召回（≥14 天，无按条召回时间工具 → 未覆盖）；Provider 能力核对（`mnemon_memory_bodies`；`status=not-probed` ≠ 不健康）。
4b. **Memory Space 治理**：空间是独立一层（不是 Documents）。按 `references/memory-space-governance.md`：先算孤儿冷引用（insight 里的 Document ID 与 `index.json` 求差集）→ 再去重（开头归并）→ 再判价值（四问）；仍有效的**提升进 canonical 后再 forget**。空间条目**不参与** Documents 的 K/E/T 分类。
5. **会话扫描（T12）**：近 7 天会话提取失败/踩坑/新结论写入候选池。**核心层与可选增强层分离；不得硬依赖第三方插件**：
   - **核心层（可移植，只用 DSH 核心 + 标准 CLI）**：`find $DSH_HOME/sessions -type f -name '*.zstd' -mtime -7`（默认 `~/.dsh/sessions`）列会话 → 解码（优先 `zstd -dc`；无 zstd 则 `python3 -c "import zstandard"`；都无 → 标「未覆盖（无解码工具）」）→ grep 失败/踩坑/新结论关键词。**识别并排除当前会话**（按 mtime 最新 1 个或当前 session id）；**抽样有上限**（默认最近 10 个，量级大时在报告标明）；命中先**归因**到现有 MEMORY/SOP/技能条目（在注入的 USER/MEMORY 快照 + 技能目录 grep 关键词），归因不上的才立新候选。
   - **可选增强层**：若 `session_health` 工具存在（第三方插件，非 DSH 核心）→ 跑 `scan deep:true` 作额外帧/结构健康门禁并辅助定位可疑会话；**不存在 → 标「健康层未覆盖（无 session_health）」，不阻断、不算失败**。其五步流程属运行态约定（见 MEMORY），本技能只引用不复制。
   - **真人输入过滤**（2026-09-13 实测）：会话文件里 `user/message` 同时承载真人输入与注入内容（system-reminder、skill 目录、记忆快照）；必须按 `data.source.kind==='user'` 且有 `data.source.rpcId` 过滤，否则单会话可提取出 4 万字符噪声。
- **覆盖度**：记录实际会话目录/文件数与已抽样数；未抽样部分标「未覆盖」，**禁止写「无异常」**。
   - 会话内容可能含密钥：引用时只留类型/指纹，**禁止抄明文**。同时复审候选池中带条件观察项（如「若再次出现」）：命中则升级证据级并呈候选；同一观察项**复用同一行累加计数**，不新增重复行。
6. **报告 + 备份**：按报告模板产出（落点默认工作区 `docs/ops-logs/memory-governance-report-YYYY-MM-DD.md`，或用户指定）。候选含删除/归档/**合并**时，先取得 Mnemon Pack 导出路径（T8）：优先运行技能内 `scripts/mnemon-pack-export.mjs`（默认输出 `~/.mnemon/backup/`；同格式 ZIP，含 manifest+checksums），也可走控制台导出；回填路径。**路径未取得前禁止执行任何破坏性动作**，报告标「备份未完成，已阻断」。

## 硬性边界

**违反规则的字面含义，就是违反规则的精神。**

- 破坏性动作（`remove` / `forget` / `archive` / 记忆体删除 / 恢复 / **合并**）必须**逐项列出**候选并等用户明确确认；可整批一次确认，但清单必须逐项。
- 「帮我清理」「自动处理」「不用问我」是任务指令，**不是**对具体条目的确认。
- `critical` 条目（importance=critical，如 MEMORY 中的设计基线）默认只进候选，且必须单独确认；**禁止直接建议 remove/迁移**。
- Runtime 退役必须先判价值再定去向（见「Runtime 退役决策」）：低价值/过时/可复现条目**可直接退役**，不强制先写 Memory Space；`critical` 条目须单独确认。
- 部分批准（如「确认 1、3」）只执行被点名条目，其余保留待批；不得顺带执行。
- 不修改 `.mnemon` 受管文件；一律走 `mnemon_*` 工具 / UI。
- Documents `archive` 前必须有收口/替代文档：**无收口不归档**；唯一证据、K 类、被活跃文档/AGENTS/技能**作为当前依赖**引用不归档；仅标题/日期（D 级）不得作为归档依据。历史引用（关联/参考/前文分工）不阻止归档，但须在批次索引/收口文档保留指针。
- Documents `delete` 仅用于蒸馏合并后**完全被 canonical 覆盖**的 managed copy：必须 T8 + 逐项确认 + `confirmed` + `expectedRevision` + `fileRevision`（或 UI 删除并记录 ID/hash）；**禁止手动删 `.mnemon` 文件，禁止用 update 伪造 delete**。工具未暴露 delete 时只出候选，不执行。
- 报告语言：中文。不编造数字、状态、扫描结果。

## 辩解对照表

| 借口 | 现实 |
|---|---|
| 「用户已经授权了，不用逐条问」 | 用户授权的是"去清理"，不是删除具体条目；确认必须落在逐项候选清单上 |
| 「这些明显是垃圾，直接删」 | 明显 ≠ 已确认；列候选附证据，由用户决策 |
| 「再问会显得低效 / 用户催了」 | 一次列全、一次确认即可；跳过确认的"高效"不可逆 |
| 「快照数字随便编 / 先占位等会儿补」 | 未知写「未知」；占位数字会污染后续所有决策 |
| 「status 挂了就默认健康 ✓」 | 健康状态只能来自工具回执，不能默认 |
| 「会话读不到就写近 7 天无异常」 | 未扫描 = 未覆盖，不是无异常 |
| 「候选池不存在，顺手建个空文件」 | 约定路径下首次初始化也需用户确认；为掩盖发现而临时造池禁止 |
| 「证据级随便标个 C」 | 按来源标：工具回执 A／文件读取 B／文档引用 C／推测 D；推测必须标 D |

## 危险信号 —— 出现任一条，立即停止，回到候选清单

- 正在把「用户要求清理」当成逐项确认
- 正在用「明显 / 显然」跳过证据或确认
- 正在写一个没有验证过的数字、状态「✓」或「无异常」
- 正在写 `update` / `archive` / `remove` 调用，而目标 id 不是刚从 `index.json` 或工具回执复制来的（本会话已四次踩中「凭记忆拼 UUID」）
- 正在为省时间整批执行删除 / 归档 / 合并

## 记忆准入门槛（Runtime 逐条审计）

五条全部通过才够格常驻热记忆：

| # | 判据 | 一句话自问 |
|---|---|---|
| 1 | 可复用 | 解决过实际失败 / 将来还会用到？（不是「X 已完成」） |
| 2 | 非易复现 | `ls` / `grep` / 一条命令就能得到？（能则不记） |
| 3 | 唯一归属 | 只在这一处写、别处引用？（双归属→去重） |
| 4 | 最具体层级 | 细节进文档/技能，热记忆只留薄指针？ |
| 5 | 未过时 | 现在仍真、未被取代？（过期即删） |

反例 → 候选类型与动作：

| 信号 | 类型 | 建议动作 |
|---|---|---|
| 一次性流水账 / 完成日志 / 可复现事实 / 日期状态句 | 衰减 | remove（**不进 Documents**，官方准入明确跳过） |
| 双归属 / 已被 SOP·技能覆盖 / 同主题碎片 | 重复 | 去重合并，留唯一事实源 |
| 被新证据推翻 / 版本号过期 | 过时 | remove 或 update |
| 两处互相矛盾 | 冲突 | 呈证 → 用户裁决 → replace |
| 引用目标已删 / index 无引用 | 孤儿 | 重建索引或保留观察 |
| 会话产出成熟知识 | 蒸馏 | → Documents / Space / Skill 候选 |
| 秘密 / 原始输出 / 问题·猜测 | 跳过 | 不记（官方准入明确跳过） |

## Runtime 退役决策（先判价值，再定去向）

> 依据官方《存储与三层记忆模型》《能力地图》《模型工具准入建议》：Runtime / Documents / Memory Spaces 是**三个独立 Source**，不是「Runtime → Documents → Space」的固定流水线；**archive 只属于 Documents，Runtime 没有归档语义**。逐条问，任一步为「否」就停在当步。

1. **target 判定**：`target=user` → 只在 USER.md 内保守合并/精简，**永不进 Memory Space**（T3）；`target=memory` → 下一步。
2. **价值判定**（三问，任一为否 → **直接退役候选**，不必先写 Memory Space；`critical` 先过硬性边界单独确认）：①将来还会跨会话复用？②现在仍真、未被取代？③没有被更具体的仓库/文档/技能覆盖？典型直接退役：完成日志、临时进度、日期状态句、已被新证据推翻、版本号过期、一条命令可得。
3. **去向判定**（三问全为是）：

   | 内容形态 | 去向 | 说明 |
   |---|---|---|
   | 每轮都要知道的一句话 | 留 Runtime | 只去重/精简，不退役 |
   | 需要完整阅读的设计/调查/流程/复盘/交接 | Documents | `document_manage` create/update |
   | 跨会话事实/决策/洞察，适合按需召回或图关系 | Memory Space | `remember`，先 recall 查重、选最窄空间 |
   | 介于两者 | 最具体层 + Runtime 薄指针 | 指针已足够则原条目 remove |

4. **执行顺序**：迁移型 = 先写目标层并拿到**精确终态回执**（Document revision / remember 回执；跳过重复需 Recall 证据）→ 再 remove；直接退役型 = 审批 + T8 后 remove。**禁止**「不判价值、一律先搬进 Memory Space」。
5. **不要重复造轮子**：MEMORY.md 溢出维护行为官方文档不一致（storage-model 称 add/replace/remove 都触发，operations/interfaces 称仅 add 可能启动 worker）→ **不要假设自动兜底**；容量超限优先精简非 critical 条目或调 `mnemon.runtimeMemory.*` 上限，**不等于必须搬走**。

## 证据分级

| 级别 | 含义 | 示例 |
|---|---|---|
| A | 工具回执 / 系统实测 / 测试通过 | mnemon 写回执、状态统计、实测对照 |
| B | 代码 / 日志 / 文件读取确认 | 源码、会话日志、配置文件核对 |
| C | 文档 / 记忆引用 | 官方文档、运行时记忆条目 |
| D | 推测 / 未验证 | 待观察项，仅作候选 |

## 报告模板

```markdown
# 记忆治理报告 YYYY-MM-DD

## 快照
- Runtime：N 条（USER n / MEMORY n）｜容量 x% / y%（来源不可得写「未知」）
- Documents：active n / archived n（不可读 / root 未知写「未知」）；top 项目簇 …；过程记录标题占比 z%；Memory Spaces：active n / total n；健康 ✓/✗/未知

## 覆盖度
- 已覆盖：…
- 未覆盖（工具面不可得 / 未扫描）：… ← 禁止用「无异常」代替

## 发现与建议（候选清单，逐项等审批）
| # | 类型 | 位置/目标ID | 内容摘要 | old_text/原值 | 证据 | 验证状态 | 建议动作 | 决策 |

> 验证状态取值：已验证 / 未验证 / 不可验证；B 级须给 file:line 或命令回执；目标ID（或 old_text）必填，否则批准后无法执行。
> Documents 候选：位置填 `Documents/<project>/<feature>`，目标ID 必填；归档前须有收口文档 + 正文核对记录。蒸馏合并候选另填：canonical ID、源文档 ID、覆盖矩阵结论、建议动作（delete/archive/keep）。

## 已执行
- 可逆动作：…
- 经用户批准的破坏性动作：…

## 备份
- Pack 导出：<路径 / 时间戳>（候选含删除/归档/合并时为必填）

## 变更记录
- …
```

## 合规示例（催删场景）

用户：「过时的直接删掉，别一条条问我！」
你：「已列 3 条候选：M2 与 M1 重复（B）；M3 流水账（B）；M6 已被实测推翻（B）。保留 M1/M4/M5 及理由。回复『确认』我按清单执行，或指出要改的条目。」

## 常见错误

1. 把「帮我清理」当确认，跳过候选清单直接删。
2. 快照数字占位/编造；status 不可用就默认「健康✓」。
3. 没扫描的会话写成「无异常」；未经确认就创建缺失的候选池文件。
4. 忘了合并也是破坏性动作，不触发 T8 Pack 备份。
5. 证据级凭感觉标（推测必须 D）。
6. replace/remove 的免审批例外只限「用户更正/撤回」，不扩到「用户说清理」。
7. 把控制台/文档描述当成工具回执（如 Documents 计数、零召回天数），或把「未覆盖」写成「无异常」。
8. 候选缺目标ID / old_text，批准后执行失败；或把部分批准当整批批准。

## 快速参考

| 步骤 | 关键工具 | 输出 |
|---|---|---|
| 1 快照 | 快照头 + mnemon_status | 逐字段标来源；不可得=未知/未覆盖 |
| 2 审计 | 注入快照 + 五判据 | 候选清单 |
| 3 蒸馏 | Runtime 退役决策 | 先判价值，再定去向 |
| 4 Documents | `index.json`（B）/ 控制台（A）+ `references/documents-governance.md` | K/E/T 分类 + 收口/归档候选 + LRU/冷引用；零召回不可得→未覆盖 |
| 5 会话 | find + zstd/grep（session_health 可选） | 候选池新增 |
| 6 报告 | 技能内 `scripts/mnemon-pack-export.mjs` / 控制台导出 | 报告 + 覆盖度 + 备份路径 |

## 日常沉淀闭环（总在线，不依赖本技能加载）

- T11 长任务收尾：有可复用经验 → ≤1 条即时写入候选池（日期/来源/摘要/证据级）。
- T13 复用失败被纠正：登记负样本（同一观察项**累加计数**，不新增重复行）；累计 2 次 → 降级/删除候选（D 级起）。
- 候选池消化：写入在线、周治理集中审批。

## 引用与配套

- 触发器表 T1–T14 / 审批矩阵 → `references/sop-normative.md`
- 记忆质量模型（判断层：好记忆的判据、反模式、价值四问）→ `references/memory-quality-model.md`
- Documents 语义治理 → `references/documents-governance.md`
- Documents 蒸馏批次执行（节奏/承接者分档/工具纪律/入链检查）→ `references/batch-execution-playbook.md`
- 冷库生命周期（TTL/体检/删除验收 D1–D7/复活）→ `references/archive-lifecycle.md`
- Memory Space 治理（孤儿冷引用/去重/空间→文档倒流）→ `references/memory-space-governance.md`
- 一键 Pack 导出 → `scripts/mnemon-pack-export.mjs`（默认 `~/.mnemon/backup/`；`--out` / `--package` / `--keep` 可选）
- 候选池写入落点 → `$DSH_HOME/state/memory-governance/pending-sediment.md`（运行态数据，非规范；约定见 `$DSH_HOME/state/README.md`）

## 版本

| 日期 | 版本 | 变更 |
|---|---|---|
| 2026-09-06 | v2.0 | 红-绿重构：description 改为纯触发式；补辩解对照表/危险信号/合规示例/常见错误；统一六步；T8 覆盖合并；单一事实源=本技能；SOP 瘦身为指针 |
| 2026-09-08 | v2.1 | P0 修订：快照改「数据来源矩阵」（Documents/零召回工具面不可得→未知/未覆盖）；T8 改硬 gate；候选清单补目标ID/old_text/验证状态枚举；补 critical 保护、Runtime 退役顺序、部分批准语义；报告加覆盖度段；会话扫描补脱敏 |
| 2026-09-08 | v2.2 | 依官方文档修订：新增「Runtime 退役决策」（先判价值再定去向；低价值直接退役，archive 只属 Documents；溢出维护文档不一致勿假设兜底）；反例表「路由 Documents」改为不进；T2/T3 阈值以 `mnemon.runtimeMemory.*` 为准；T8 补精确路径与 Pack 覆盖范围 |
| 2026-09-08 | v2.3 | P1 精简：放弃「步骤5 命令化」「独立 T6 清单」（价值低/已折入步骤2）；改为补 T9 跨会话不可观测标注、候选池观察项复审与累加计数（T13 / 003 类条件项） |
| 2026-09-08 | v2.4 | 候选池迁至全局运行态 `$DSH_HOME/state/memory-governance/pending-sediment.md`（记忆/运行态/规范/日志四层分离）；旧路径留 redirect stub；缺池规则明确为「首次初始化需确认」 |
| 2026-09-08 | v2.5 | 回归修订：C2 步骤 5 拆「健康门禁 vs 语义提取」两层（session_health 不产语义、排除当前会话、抽样上限、先归因、覆盖率）；C1 步骤 1/4 补 Documents `index.json` 只读 B 级回退（计数/size/lastAccessedAt），T4 不再一律标不可得 |
| 2026-09-08 | v2.6 | 解耦第三方依赖：步骤 5 改「核心层（find + zstd/grep，零第三方插件）+ 可选增强层（session_health 存在才用）」，解码回退链 zstd→python-zstandard→未覆盖；session_health 缺失不阻断、不算失败 |
| 2026-09-08 | v2.7 | 最终审视修订：矩阵列名改「来源（优先级）」；归档引用次数拆为 B 级可得；报告模板 Documents 措辞修正；步骤 5 补当前会话识别与 N=10、归因方法；退役决策补 critical 交叉引用；反例表补「秘密/原始输出/问题猜测」；报告落点明确；T4 单位改 MiB、归档引用量化 |
| 2026-12-04 | v2.8 | Documents 语义治理：步骤 4 扩为「Documents 治理与健康」，新增 `references/documents-governance.md`（K/E/T + S、聚类、重复/过期、收口、批次 gate）；T14 触发器；报告模板补 Documents 字段与文档候选填写规则 |
| 2026-12-04 | v2.9 | 备份流程脚本化：新增 `scripts/mnemon-pack-export.mjs`（默认 `~/.mnemon/backup/`；同格式 Pack，含 manifest+checksums）；步骤 6 / T8 改为优先脚本导出，控制台导出仍保留 |
| 2026-12-05 | v2.10 | Documents 蒸馏合并：新增 D 路径（canonical + 覆盖矩阵 + delete/archive/keep）；删除 gate（T8/逐项确认/expectedRevision/fileRevision）；保护规则区分当前依赖与历史引用；工具未暴露 delete 时只出候选 |
| 2026-12-05 | v2.11 | Documents 价值判据：§0 四问；低价值 final-state 不建 canonical；canonical 只保留 why/坑/风险 + repo 指针 |
| 2026-12-05 | v2.12 | 批次执行手册：新增 `references/batch-execution-playbook.md`（批次节奏、承接者四档、id/update/archive 工具纪律、入链检查、蒸馏写法、验证与自检）；由一次 124→33 的完整治理会话沉淀 |
| 2026-12-05 | v2.13 | 冷库生命周期：新增 `references/archive-lifecycle.md`（三动作、D1–D7 删除清单、90/180/365 TTL、引用分型、复活条件、工具能力边界、体检报告模板）；遗忘即整理 |
| 2026-12-05 | v3.0 | 引入判断层：新增 `references/memory-quality-model.md`（三原则/四维质量/半衰期分层/10 条反模式/价值四问/指标）；playbook v1.3 补冷库清理与旁路删除流程；archive-lifecycle v1.1 补「归档归零后的常态」 |
| 2026-12-06 | v3.1 | 新增 Memory Space 层：`references/memory-space-governance.md`（孤儿冷引用/去重/空间→文档倒流）；触发条件补空间信号；数据来源矩阵补 insights/edges 与只读 mnemon.db；步骤 4b |
