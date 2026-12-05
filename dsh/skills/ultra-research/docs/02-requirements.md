# 02 · 初步需求（v0.1）

> **文档状态：历史（v0.1，2026-11-13）** — 初始需求，部分已被 v2 的 profile、预算与通用校验取代。当前架构见 [00-architecture.md](00-architecture.md)。
>
> 状态：待评审｜日期：2026-11-12
> 目标：定义一个在 DSH 里可执行的「穷尽式、多波次、可引用」研究 skill
> 约束：只依赖 DSH 现有工具（`workflow` / `agent` / 文件读写 / `web_search` / `read_page`），不新增插件

---

## §1 目标与非目标

### 1.1 目标

1. 把一个问题拆成 4—8 条互不重叠的研究轴，每条轴独立跑完「采集 → 扩展 → 验证」。
2. 每一轮把新发现的 lead 变成下一轮输入，至少 2 波，最多 3 波（可配置）。
3. 所有结论必须能追溯到「URL + 原文摘录 + 观察时间」；没有证据的结论不写。
4. 最终产出：一份带引用、带矛盾清单、带缺口清单的 Markdown 报告，外加结构化来源表。
5. 全过程可观察：GUI 能看到 phase 与每个 agent 的标签；失败可定位、可补跑。

### 1.2 非目标（v0.1 明确不做）

- **不做爬虫**：不绕登录墙、不破解反爬；拿不到的内容记录为 gap。
- **不做全量 fact ledger**：不实现 omo 的 141 条 gate、不做占位符渲染、不做 PDF 视觉 QA。
- **不做团队实时对话**：DSH 没有运行中互发消息；用返回值 + 文件 handoff 替代。
- **不替代 `research` skill**：单点、小范围、一次能答的问题仍走 `research`。
- **不做 UI**：报告是 Markdown；docx/HTML 作为后续可选。

---

## §2 用户与场景

| 场景 | 输入 | 期望 |
|---|---|---|
| **人物言论收集** | 「收集某人的所有公开言论」 | 跨平台清单 + 观点归纳 + 每条出处；已知基线可核对覆盖率 |
| **技术选型调研** | 「A 和 B 该怎么选」 | 官方文档/基准/真实案例三类来源；对比表 + 推荐 + 反例 |
| **事实核查** | 「某说法是否属实」 | 支持/反驳/未决三栏；每条 2 个独立来源或标注单源 |
| **竞品/市场扫描** | 「某赛道有哪些玩家」 | 玩家清单 + 融资/产品/定位；来源日期明确 |

**不适用**：单文件代码问题、单一事实查询、纯创意写作。

---

## §3 术语

| 术语 | 定义 |
|---|---|
| **轴（angle）** | 一条独立的研究方向，例如「某人的 X 平台言论」「某产品的定价」「某政策的原文」 |
| **波（wave）** | 一轮扩展：把上一轮产出的 lead 变成新的研究任务 |
| **lead** | 未调查但有价值的线索，必须带「问题 + 为什么重要 + 建议搜索角度」 |
| **handoff 文件** | 某个 agent 写下的阶段报告，下游按路径读取 |
| **claim** | 一条可判断真假的断言；带来源、状态、风险级别 |
| **收敛** | 没有未检查的 lead，且新增来源不再带来新信息 |

---

## §4 功能需求

### FR-1 触发与 brief

- 触发词：`ultra-research`、`穷尽调研`、`多轮查证`、`多波次`、`不要只搜一轮`、`把能找的都找出来`。
- 触发后先产出 `brief.md`，包含：核心问题、4—8 条轴、每条轴的来源领域、as-of 日期、输出格式、预算（最大 agent 数 / 最大波数）。
- **验收**：brief 里的每条轴都能回答「它负责哪一块、不负责哪一块」；轴之间无重叠。

### FR-2 轴分解

- 默认 4—8 条；少于 4 条要说明为什么；多于 8 条拆成 cluster。
- 轴按「来源领域 / 子问题 / 实体 / 时间窗 / 竞争方案」划分，不按职位划分。
- 支持用户直接给定轴。
- **验收**：任意两条轴的交付物不能是同一批 URL。

### FR-3 per-angle 链

- 每条轴执行 `harvest → expand → verify` 三个阶段，用 `pipeline` 保证无 barrier。
- 每个阶段写一个 handoff 文件：`waves/<angle>-harvest.md`、`<angle>-expand.md`、`<angle>-verify.md`。
- 下游 prompt 必须包含上游文件的绝对路径；文件缺失按 FAIL 处理。
- **验收**：快轴进入 verify 时，慢轴仍在 harvest，二者互不等待。

### FR-4 LEAD 扩展

- `harvest` 与 `expand` 的返回 schema 必须含 `leads[]`：
  ```json
  { "question": "...", "why": "...", "angle": "...", "priority": "high|normal|low" }
  ```
- 编排器去重（按问题归一化 + URL 域名），只保留 `priority=high/normal`，每波最多 `maxLeadsPerWave` 条。
- 达到 `maxWaves` 或连续一波无新 lead 即停止扩展。
- **验收**：每条 lead 要么被调查，要么在 `gaps.md` 里记录「关闭原因」。

### FR-5 证据契约

- 每条 finding 必须含：`claim`、`evidence`（原文短句，≤120 字）、`url`、`observed_at`、`confidence`（high/medium/low）。
- 没有 URL 或没有原文的，不得进入 findings；只能进 `gaps.md`。
- 同一域名只算一个独立来源。
- **验收**：随机抽查 10 条 finding，10 条都能在 URL 中找到对应原文。

### FR-6 claim 状态

- `claim-graph.md` 每条 claim 一行：`id | statement | risk | status | sources | counter_search | note`。
- status 只能是 `supported / partial / refuted / unresolved`。
- high-risk（数字、法律、金融、日期、因果）必须满足：≥2 个独立域名 + 1 次 counter-search + 1 个 primary source；否则标 `partial` 或 `unresolved`。
- **验收**：报告里每条 high-risk 断言都能在 claim graph 找到 `supported` 行。

### FR-7 矛盾处理

- 发现来源冲突时，`contradictions.md` 记录：A 说法、B 说法、各自来源、裁决/未决。
- 不允许「只引用支持自己的一边」。
- **验收**：报告有独立的「矛盾与未决」章节。

### FR-8 收敛

满足任一即停：

1. 零未检查 lead，且所有 high-risk claim 已 `supported`；
2. 连续 1 波没有新增独立域名（去重后新增 < 10%）；
3. 达到 `maxWaves`（默认 2，最大 3）。

停止时必须在 `run.json` 记录 `stop_reason`。

### FR-9 综合报告

固定结构：

```markdown
# <标题>
## 执行摘要（3—5 条）
## 关键发现（按主题，每条带引用）
## 矛盾与未决
## 缺口与下一步
## 来源（编号、URL、访问时间）
## 方法说明（轴、波数、agent 数、停止原因）
```

- 每条 finding 至少一个 `[S<n>]` 引用。
- 数字必须标 `MEASURED / ASSUMED / DERIVED`。
- **验收**：全文引用编号都能在来源表找到；没有孤立数字。

### FR-10 落盘产物

```text
<out>/
├── brief.md
├── waves/
│   ├── <angle>-harvest.md
│   ├── <angle>-expand.md
│   └── <angle>-verify.md
├── claim-graph.md
├── contradictions.md
├── gaps.md
├── sources.json
├── report.md
└── run.json          # 参数、agent 数、波数、耗时、stop_reason
```

### FR-11 失败处理

- `pipeline` 某项返回 `null`：记录该轴失败，补跑一次；仍失败则写入 `gaps.md`，不阻塞其他轴。
- `agent` 调用超过 `maxTotalAgents`：立即停止扩展，用已有材料出报告。
- 单个阶段超时：保留上一阶段 handoff，标记 `partial`。
- **验收**：任意一条轴失败，报告仍能产出，且 `gaps.md` 有记录。

### FR-12 可观察性

- 每个阶段一个 `phase()`：`brief`、`harvest`、`expand`、`verify`、`reduce`。
- 每个 agent 带 `label`：`harvest:<angle>`、`expand:<lead>`、`verify:<angle>`、`reduce`。
- 支持 `run_in_background: true`，返回 job id；完成后给统计。
- **验收**：GUI 能看到 5 个 phase 与每个 agent 的标签。

### FR-13 预算与降级

- 参数 `budget`：`small`（4 轴/1 波/12 agents）、`standard`（6 轴/2 波/24 agents）、`deep`（8 轴/3 波/40 agents）。
- 默认 `standard`。
- 达到 80% agent 预算时，停止开新波，转入 reduce。
- **验收**：`run.json` 的 `agents_started` 不超过预算。

---

## §5 非功能需求

| 编号 | 要求 | 验证方式 |
|---|---|---|
| NFR-1 | **不编造**：无来源的内容不得出现在 findings | 抽查 10 条 + 脚本检查每条是否有 URL |
| NFR-2 | **可复现结构**：同样的输入产生同样的轴/阶段/产物结构 | 跑两次，比较文件树与 phase |
| NFR-3 | **语言**：检索英文优先；报告用用户语言 | 抽查 |
| NFR-4 | **时限**：standard 规模 ≤ 30 分钟（后台）；small ≤ 15 分钟 | `run.json` 的 elapsed |
| NFR-5 | **成本**：standard ≤ 1.5M tokens（估算） | 子 agent 用量汇总 |
| NFR-6 | **安全**：不在 prompt 里放密钥、内网地址、个人隐私 | 代码审查 |
| NFR-7 | **可移植**：只依赖 `web_search` / `read_page` / 文件工具；browser 可选 | 在无 browser 环境跑通 |
| NFR-8 | **失败可见**：任何 `null` 都有记录，不静默丢弃 | 检查 `gaps.md` 与 `run.json` |

---

## §6 输入参数

| 参数 | 类型 | 默认 | 范围 | 说明 |
|---|---|---|---|---|
| `topic` | string | 必填 | — | 研究问题 |
| `angles` | string[] | 自动生成 | 4—12 | 用户可直接指定 |
| `maxWaves` | int | 2 | 1—3 | 扩展波数 |
| `maxLeadsPerWave` | int | 6 | 1—12 | 每波最多追的 lead |
| `concurrency` | int | 4 | 1—8 | 同时运行的 agent 数 |
| `budget` | enum | `standard` | small/standard/deep | 见 FR-13 |
| `asOf` | date | 今天 | — | 事实有效期 |
| `outputDir` | path | `.probes/ultra-research/<slug>/` | — | 产物目录 |
| `formats` | string[] | `["md"]` | md/docx | 输出格式 |
| `language` | string | 用户语言 | — | 报告语言 |

---

## §7 输出契约（JSON）

### 7.1 harvest / expand 返回

```json
{
  "angle": "string",
  "findings": [
    {
      "claim": "string",
      "evidence": "string (<=120 chars, verbatim)",
      "url": "string",
      "source_title": "string",
      "observed_at": "YYYY-MM-DD",
      "confidence": "high|medium|low"
    }
  ],
  "leads": [
    { "question": "string", "why": "string", "angle": "string", "priority": "high|normal|low" }
  ],
  "dead_ends": ["string"],
  "notes": "string"
}
```

### 7.2 verify 返回

```json
{
  "angle": "string",
  "claims": [
    {
      "claim": "string",
      "status": "supported|partial|refuted|unresolved",
      "supporting_sources": ["url"],
      "contradicting_sources": ["url"],
      "counter_search": "string",
      "note": "string"
    }
  ],
  "gaps": ["string"]
}
```

### 7.3 reduce 返回

```json
{
  "report_path": "string",
  "sources_path": "string",
  "claim_graph_path": "string",
  "stats": {
    "angles": 0,
    "waves": 0,
    "agents": 0,
    "unique_domains": 0,
    "findings": 0,
    "unresolved": 0,
    "elapsed_min": 0
  }
}
```

---

## §8 验收标准

### 8.1 基准任务

| 编号 | 任务 | 已知基线 | 通过线 |
|---|---|---|---|
| A | 晓辉博士言论收集 | 293 条、222 个唯一链接（本会话已产出） | 覆盖 ≥ 80% 的关键事实；≥ 40 个独立域名；0 条无来源 finding |
| B | 技术选型（如 DSH vs 某框架） | 官方文档 + 2 个真实案例 | 每条对比结论有 primary source；给出反例 |
| C | 模糊实体（同名人物） | 先消歧再研究 | brief 里先确认「是哪一个」，不把未确认实体当前提 |

### 8.2 度量

| 指标 | 目标 |
|---|---|
| 引用完整率（findings 有 URL 的比例） | 100% |
| 高风险 claim 双源率 | ≥ 90% |
| 抽查原文可复核率 | ≥ 90% |
| 独立域名数（standard） | ≥ 25 |
| 耗时（standard，后台） | ≤ 15 min |
| 失败轴可见率 | 100%（`gaps.md` 有记录） |

---

## §9 风险与缓解

| 风险 | 影响 | 缓解 |
|---|---|---|
| skill 不强制执行 | 模型跳过 workflow 直接答 | 描述写「必须用 workflow」；SKILL.md 只给一条路径；结束时 checklist |
| `pipeline` 失败变 `null` | 轴丢失 | 补跑一次 + `gaps.md` |
| 搜索后端质量差 | 覆盖不足 | 基准任务先测；必要时加 browser lane |
| token 超支 | 成本 | 预算档位 + 80% 降级 |
| 过度采集 | 时间爆炸 | 硬上限 `maxWaves` / `maxLeadsPerWave` / `budget` |
| 报告像清单不像分析 | 价值低 | reduce 强制「按主题归并 + 矛盾 + 缺口」 |

---

## §10 与现有 skill 的边界

| 场景 | 用哪个 |
|---|---|
| 单点事实、一次搜索能答 | 直接答 / `research` |
| 多来源、需要引用、需要覆盖 | `ultra-research` |
| 代码仓库内调查 | `codegraph` + `research`；`ultra-research` 只做外部资料 |
| 需要生成 docx/PDF | `ultra-research` 出 md，再交 `docx`/`pdf` skill |

---

## §11 开放问题（需要确认）

1. **名字**：确定用 `ultra-research`，还是保留 `ulw-research` 作为别名？
2. **默认规模**：`standard` 的 6 轴 / 2 波 / 24 agents 是否符合预期？
3. **输出**：v0.1 只出 Markdown 够不够？是否需要同时出 docx？
4. **browser**：是否允许调用 `read_page` 之外的浏览器能力（登录墙内容）？
5. **预算**：单次 1.5M tokens 的上限是否可接受？
6. **触发**：除了 `ultra-research`，还要哪些中文触发词？
7. **报告语言**：固定中文，还是跟随用户？
8. **失败策略**：某条轴失败时，是「补跑一次」还是「直接记 gap」？

---

## §12 Spike-001 结论对需求的修订（2026-11-12）

Spike-001（2 轴 × 3 阶段、7 agents、23 分钟）已验证管道可用，但暴露了 4 个必须写进需求的契约：

1. **FR-3/FR-4 修订：stage 只返回信封，不返回全文。**
   ```json
   { "ok": true, "path": "waves/<axis>-<stage>.md", "leads": [], "notes": "" }
   ```
   正文写文件；下游读文件。原因：expand 要求「写 20KB 文件 + 返回同 harvest 结构」时，结构化返回为 `null`（0/2）。
2. **FR-1 修订：脚本首行校验 `args`。** 缺 `topic`/`outDir` 时抛明确错误，不能出现 `TypeError: Cannot destructure`（首次启动实际发生）。
3. **FR-12 修订：每个阶段显式调用 `phase()`。** per-agent 的 `phase` 选项不会更新 job status；本次 job 状态从 `harvest` 直接跳到 `reduce`。
4. **FR-10 修订：handoff 限 6—8KB，写范围限 `waves/` 与 `scratch/`。** 本次 6 个 handoff 合计约 130KB；dzhng 轴还自行创建了 `trim-sim.mjs`（虽有用，但说明写范围未约束）。
5. **FR-6 修订：`supporting_sources` 改名 `supporting_refs`**，允许 URL 或 `[S<n>]` 编号；本次 verify 文件 0 个 URL，全部用编号。
6. **NFR-4 调整：** 2 轴实测 23 分钟，standard 6 轴的目标从 15 分钟放宽到 30 分钟；small 仍为 15 分钟。

**当前状态（2026-11-13）**：Spike-002 已按上述契约重跑，**全部通过**——6/6 stage 返回 `{ok:true}`、handoff 4.7—6.1KB、12.5 分钟 ≤15 分钟、report 110 行 / 7 个来源、claim graph 18 条。Timeline 直接证明 per-angle 无 barrier（下一阶段在自己上游结束的同一毫秒启动）。**可以进 M1。** 遗留：写范围仍被越界一次（根目录 `loc-count.mjs`）、token 未采集。

结果：`.probes/ultra-research/spike-002/RESULTS.md`。

