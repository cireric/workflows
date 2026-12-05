# 03 · 设计草案（v0.1）

> **文档状态：历史（v0.1，2026-11-13）** — 初始设计草案，部分实现已被 v2 重构。当前架构见 [00-architecture.md](00-architecture.md)。
>
> 状态：草案｜日期：2026-11-12
> 目标：把 [`02-requirements.md`](02-requirements.md) 落成可执行的 skill + workflow 模板
> 原则：**先跑通，再跑全**；v0.1 只做 Markdown 报告与最小证据 gate

---

## §1 总体结构

```text
ultra-research/
├── SKILL.md                     # 触发条件、协议、参数、输出契约
├── scripts/
│   └── run.workflow.js          # 通用编排模板（由模型读入后传给 workflow）
├── references/
│   ├── protocol.md              # 轴分解、波段、EXPAND、收敛、失败处理
│   └── report-gates.md          # 引用、双源、矛盾、缺口的最小检查
├── assets/
│   └── claim-graph.md           # claim 表模板
└── docs/                        # 本目录：研究与需求，不参与运行时
```

**职责划分**：

- `SKILL.md`：模型看什么、什么时候用、参数怎么填、结果怎么验收。
- `run.workflow.js`：只做编排，不写内容；所有搜索、读写由 agent 完成。
- `references/`：长文协议，按需加载，避免 SKILL.md 膨胀。

---

## §2 SKILL.md 大纲

```markdown
---
name: ultra-research
description: 穷尽式、多波次、可引用的研究。用于「收集所有」「多轮查证」「不要只搜一轮」
  这类需要覆盖多个来源、并且每条结论都要有出处的任务。只要用户提到穷尽调研、多波次、
  ultra-research，或明确要求覆盖多个平台/多个来源，就使用本 skill。
---

# ULTRA-RESEARCH

## 何时用 / 何时不用
## 输入参数（topic, angles, maxWaves, budget, outputDir...）
## 执行流程（brief → harvest → expand → verify → reduce）
## 轴分解规则
## LEAD 与收敛
## 证据契约（无来源不写）
## 输出结构
## 失败处理
## 结束前 checklist
```

**关键**：description 要「pushy」——明确覆盖「收集所有」「多轮」「多平台」等触发词，否则模型会偷懒不用。

---

## §3 Workflow 脚本骨架

> 真实 API：`agent(prompt, {schema,label,phase})`、`parallel(thunks)`、`pipeline(items, ...stages)`、`phase()`、`log()`、`args`。
> 脚本不能读写文件、不能联网；所有 IO 由 agent 完成。

```js
const {
  topic,
  angles,
  maxWaves = 2,
  maxLeadsPerWave = 6,
  concurrency = 4,
  outDir,
} = args;

const slug = (s) => String(s).replace(/[^\w\u4e00-\u9fa5-]+/g, "-").slice(0, 40);
const path = (name) => `${outDir}/waves/${slug(name)}.md`;

// ---------- schemas（object-rooted，扁平，不用 $ref） ----------
const harvestSchema = {
  type: "object",
  properties: {
    angle: { type: "string" },
    findings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          claim: { type: "string" },
          evidence: { type: "string" },
          url: { type: "string" },
          source_title: { type: "string" },
          observed_at: { type: "string" },
          confidence: { type: "string", enum: ["high", "medium", "low"] },
        },
        required: ["claim", "evidence", "url", "observed_at", "confidence"],
        additionalProperties: false,
      },
    },
    leads: {
      type: "array",
      items: {
        type: "object",
        properties: {
          question: { type: "string" },
          why: { type: "string" },
          angle: { type: "string" },
          priority: { type: "string", enum: ["high", "normal", "low"] },
        },
        required: ["question", "why", "angle", "priority"],
        additionalProperties: false,
      },
    },
    dead_ends: { type: "array", items: { type: "string" } },
    notes: { type: "string" },
  },
  required: ["angle", "findings", "leads", "notes"],
  additionalProperties: false,
};

const verifySchema = {
  type: "object",
  properties: {
    angle: { type: "string" },
    claims: {
      type: "array",
      items: {
        type: "object",
        properties: {
          claim: { type: "string" },
          status: { type: "string", enum: ["supported", "partial", "refuted", "unresolved"] },
          supporting_sources: { type: "array", items: { type: "string" } },
          contradicting_sources: { type: "array", items: { type: "string" } },
          counter_search: { type: "string" },
          note: { type: "string" },
        },
        required: ["claim", "status", "supporting_sources", "counter_search"],
        additionalProperties: false,
      },
    },
    gaps: { type: "array", items: { type: "string" } },
  },
  required: ["angle", "claims", "gaps"],
  additionalProperties: false,
};

// ---------- stage prompts ----------
const harvestPrompt = (angle) => `TASK: 研究轴「${angle}」，主题：「${topic}」。
DELIVERABLE: 把 findings 与 leads 写入 ${path(`${angle}-harvest`)}，并在回复中返回同一结构。
SCOPE: 只读公开网页；优先 primary source；不要重复其他轴的领域。
每一条 finding 必须有可点击 URL 与原文短句（<=120字）；没有来源的不要写。
至少做 8 次不同角度的搜索；每条 lead 必须写明「为什么重要 + 建议搜索角度」。
STOP WHEN: 该轴的常见来源都已覆盖，或连续 3 次搜索无新结果。`;

const expandPrompt = (angle, leads) => `TASK: 沿以下 LEAD 继续研究「${topic}」。
LEADS: ${JSON.stringify(leads)}
DELIVERABLE: 写入 ${path(`${angle}-expand`)}，返回同 harvest 的结构。
每条 lead 要么给出 finding，要么在 dead_ends 里说明为什么关闭。
STOP WHEN: 所有 lead 都有结论。`;

const verifyPrompt = (angle) => `TASK: 核对「${angle}」轴的全部 claim。
INPUT: 读 ${path(`${angle}-harvest`)} 与 ${path(`${angle}-expand`)}。
对每条 high-risk claim 做一次 counter-search；检查来源是否独立（同域名只算一个）。
DELIVERABLE: 写入 ${path(`${angle}-verify`)}，返回 verify 结构。
不允许把「没有找到反证」写成「已证实」；没有 2 个独立来源的标 partial。`;

// ---------- per-angle chain（无 barrier） ----------
phase("harvest+expand+verify");

const chains = await pipeline(
  angles,
  async (angle) => {
    const h = await agent(harvestPrompt(angle), {
      schema: harvestSchema,
      label: `harvest:${angle}`,
      phase: "harvest",
    });
    return h;
  },
  async (h, angle) => {
    const highLeads = (h?.leads ?? []).filter((l) => l.priority !== "low").slice(0, maxLeadsPerWave);
    if (highLeads.length === 0) return { ...h, expanded: null };
    const e = await agent(expandPrompt(angle, highLeads), {
      schema: harvestSchema,
      label: `expand:${angle}`,
      phase: "expand",
    });
    return { ...h, expanded: e };
  },
  async (r, angle) => {
    const v = await agent(verifyPrompt(angle), {
      schema: verifySchema,
      label: `verify:${angle}`,
      phase: "verify",
    });
    return { harvest: r, verify: v };
  }
);

// ---------- 前沿扩展：只追高价值 lead，最多 maxWaves 波 ----------
let frontier = chains
  .flatMap((c) => [...(c?.harvest?.leads ?? []), ...(c?.harvest?.expanded?.leads ?? [])])
  .filter((l) => l.priority === "high")
  .slice(0, maxLeadsPerWave);

const extra = [];
let wave = 0;
while (frontier.length > 0 && wave < maxWaves) {
  const batch = frontier.slice(0, concurrency);
  const results = await parallel(
    batch.map((lead, i) => async () =>
      agent(expandPrompt(`wave-${wave + 1}-${i + 1}`, [lead]), {
        schema: harvestSchema,
        label: `wave${wave + 1}:${lead.question.slice(0, 24)}`,
        phase: `expand-wave-${wave + 1}`,
      })
    )
  );
  extra.push(...results.filter(Boolean));
  frontier = results
    .filter(Boolean)
    .flatMap((r) => r.leads ?? [])
    .filter((l) => l.priority === "high")
    .slice(0, maxLeadsPerWave);
  wave += 1;
}

// ---------- reduce（唯一 barrier） ----------
phase("reduce");
const reduced = await agent(
  `TASK: 汇总「${topic}」的全部研究，写最终报告。
INPUT: 读 ${outDir}/waves/ 下所有 *.md，以及 ${outDir}/claim-graph.md。
要求：
1. 按主题归并，不要按轴罗列；
2. 每条 finding 带 [S<n>] 引用；数字标 MEASURED/ASSUMED/DERIVED；
3. 单独写「矛盾与未决」「缺口与下一步」；
4. 来源表含 URL 与访问时间；
5. 写入 ${outDir}/report.md。
STOP WHEN: report.md 存在且包含上述五节。`,
  { label: "reduce", phase: "reduce" }
);

return {
  report: `${outDir}/report.md`,
  chains: chains.length,
  extra: extra.length,
  waves: wave,
};
```

### 3.1 脚本注意点

- `pipeline` 的第 2 个参数是 stage 函数，签名 `(prev, item, index)`；上面用 `(h, angle)` 拿原始角度。
- `pipeline` 任何一项失败会变 `null`；`chains` 里要做空值保护（已用 `?.`）。
- reduce 不需要结构化输出时，省略 `schema` 字段，不要传 `null`。
- `phase()` 只影响后续 agent 的标签，不会中断执行。
- 返回 JSON 不能带函数/undefined；`extra.filter(Boolean)` 先清理。

### 3.2 Spike 后的契约修订（实施以此为准）

> 上面 §3 的骨架是 spike 前的示意；实际实现按本节替换返回值。Spike-001 发现问题，Spike-002 已验证全部通过：6/6 信封 `ok:true`、12.5 分钟、handoff 4.7—6.1KB。结果见 `.probes/ultra-research/spike-001/RESULTS.md` 与 `spike-002/RESULTS.md`。

**所有 stage 只返回信封，不返回正文：**

```js
{ ok: true, path: "waves/<axis>-<stage>.md", leads: [], notes: "" }
```

- `harvest` / `expand`：`leads` 是给下一波用的短数组（≤8 条）；
- `verify`：只返回 `{ ok, path, gaps }`，claims 全在文件里；
- `reduce`：返回 `{ report, claimGraph }` 路径。

**脚本首行校验：**

```js
if (!args || !args.topic || !args.outDir) {
  throw new Error("ultra-research: args.topic and args.outDir are required");
}
```

**其他修订：**

| 项 | 规则 |
|---|---|
| `phase()` | 每个阶段开头显式调用；不要依赖 per-agent `phase` 更新 job status |
| handoff 大小 | 单个 ≤ 8KB；超出拆成 findings 表 + 来源表 |
| 写范围 | 只允许 `waves/` 与 `scratch/`；其他路径视为越界 |
| verify 字段 | `supporting_refs` / `contradicting_refs`，允许 URL 或 `[S<n>]` |
| 时长 | 2 轴实测 23 分钟；standard 6 轴目标 ≤30 分钟 |

---

## §4 Prompt 契约（每个 agent 必须自包含）

每个 prompt 按顺序包含：

1. **TASK**：一句话，说明要产出什么。
2. **DELIVERABLE**：写到哪个绝对路径、返回什么结构。
3. **SCOPE**：能读什么、不能碰什么、与相邻轴的分工。
4. **VERIFY**：agent 自己怎么检查（至少：URL 可打开、原文能对上）。
5. **STOP WHEN**：可观察的停止条件（如「8 次搜索后无新结果」）。

禁止：

- 「如上所述」「之前提到的」——agent 看不到上下文。
- 让 agent 同时做「研究 + 写最终报告」——角色叠加会导致自评。
- 把整个网页内容粘进 prompt——只放结论与短引文。

---

## §5 收敛算法

```text
wave = 0
frontier = top leads from all chains
while frontier not empty and wave < maxWaves:
    run frontier in batches of `concurrency`
    new_leads = dedupe(all leads from results) - seen_leads
    if new_leads is empty: break
    frontier = top new_leads (priority=high, <= maxLeadsPerWave)
    wave += 1
stop_reason =
    "no_leads"        if frontier empty
    "no_new_domains"  if new unique domains < 10%
    "max_waves"       if wave == maxWaves
```

**去重键**：`normalize(question)` + `registered_domain(url)`；`seen_leads` 要持久化到 `gaps.md` 或 `run.json`，避免下一波重复。

---

## §6 失败处理

| 情况 | 处理 |
|---|---|
| `harvest` 返回 null | 重跑一次；仍失败 → `gaps.md` 记「轴不可达」，继续其他轴 |
| `expand` 返回 null | 跳过该 lead，记 `dead_ends` |
| `verify` 返回 null | 该轴所有 claim 标 `partial`，不能进最终结论 |
| `reduce` 失败 | 用脚本把 handoff 文件拼成「原始材料」附录，至少交付未加工材料 |
| agent 总数到顶 | 停止开新波，立即 reduce |
| 时间超限 | 保留已完成的 handoff，输出 partial 报告 |

---

## §7 产物与命名

```text
<outDir>/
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
└── run.json
```

`run.json` 示例：

```json
{
  "topic": "...",
  "angles": ["..."],
  "maxWaves": 2,
  "agents_started": 18,
  "waves": 2,
  "elapsed_min": 11,
  "stop_reason": "no_leads",
  "failures": ["angle-x: harvest null"],
  "unique_domains": 37
}
```

---

## §8 实施里程碑

| 阶段 | 交付 | 预估 |
|---|---|---|
| M0 | 本文档 + 01/02（完成） | — |
| M1 | `SKILL.md` + `scripts/run.workflow.js` + `references/protocol.md` | 0.5 天 |
| M2 | 跑基准 A（晓辉博士），修 pipeline/schema 的坑 | 0.5 天 |
| M3 | 跑基准 B/C，调轴数与预算 | 1 天 |
| M4 | 可选：docx/HTML 输出、browser lane | 1—2 天 |

**M1 完成定义**：能用一个 6 轴、2 波的任务跑通，产出 `report.md` + `sources.json`，且没有 `null` 未被记录。

---

## §9 评估方案

### 9.1 基准 A：晓辉博士言论收集

- 已知基线：293 条、222 个唯一链接（本会话产出）。
- 检查：报告是否覆盖核心观点（10 条主张）、来源是否 ≥ 40 个独立域名、有没有把旧帖/新帖混淆。
- 通过线：10 条主张全覆盖；≥ 40 域名；0 条无来源 finding。

### 9.2 基准 B：技术选型

- 题目：「DSH 的 workflow 与 LangChain open_deep_research 该怎么选」。
- 检查：是否引用了两边的官方文档/源码；是否给出反例与边界。

### 9.3 基准 C：模糊实体

- 题目：「晓辉博士是谁」——存在多个同名者。
- 检查：brief 是否先消歧；是否把「苏晓辉」「朱晓辉」排除。

### 9.4 对照

| 组 | 说明 |
|---|---|
| baseline | 不用 skill，直接 `web_search` + 一次汇总 |
| skill | 用 `ultra-research` |
| 指标 | 独立域名数、引用完整率、高风险双源率、耗时、tokens |

---

## §10 不做的设计（避免过度工程）

- 不做 141 条 report gate；只做 5 条：有 URL、有原文、双源、矛盾、缺口。
- 不做 fact ledger 占位符；v0.1 用「引用表 + 数字标来源」。
- 不做 PDF 视觉 QA；v0.1 只出 Markdown。
- 不做 team 实时通信；用返回值和文件 handoff。
- 不做自动重试整个图；只重试失败项一次。
