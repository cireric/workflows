# 00 · 技术架构

> 版本：v2（2026-12-05）
> 读者：维护者、需要改造流程的高级用户
> 范围：**当前实现**。v0.1 的需求与设计见 [02-requirements.md](02-requirements.md)、[03-design-draft.md](03-design-draft.md)；设计来源见 [01-research.md](01-research.md)。
> 先读：[SKILL.md](../SKILL.md)、[protocol.md](../references/protocol.md)。

---

## §1 定位与边界

`ultra-research` 不是搜索引擎，也不是爬虫集合。它是一套 **DSH workflow 上的研究编排协议**：

- 把一个问题拆成 4—8 条正交研究轴；
- 每条轴独立跑 `harvest → expand → verify`，快轴先走，不设跨轴 barrier；
- agent 之间只通过文件交接，不依赖隐式上下文；
- 交叉核验后按用户要的交付 profile 归约；
- 通用档做结构校验，严格档做逐句证据审计。

**不负责**：登录墙绕过、平台私有 API、逐条全量枚举、自动发布。遇到这些边界，记录为缺口，不假装完成。

---

## §2 系统上下文

```mermaid
flowchart LR
  U["用户"] --> M["主 agent"]
  M --> S["SKILL.md<br/>工作流契约"]
  S --> I["init-run.mjs<br/>创建运行目录"]
  S --> W["run.workflow.js<br/>workflow 脚本体"]
  W --> RT["DSH workflow runtime<br/>agent / pipeline / parallel"]
  RT --> H["harvest agent"]
  RT --> E["expand agent"]
  RT --> V["verify agent"]
  RT --> X["cross-verify agent"]
  RT --> R["reduce agent"]
  W --> F["运行目录<br/>brief / waves / scratch / report"]
  M --> G["validate-generic.mjs"]
  M --> D["validate-delivery.mjs"]
  S --> P["prepare-replay.mjs"]
  P --> RW["replay.workflow.js<br/>1 个 reduce agent"]
  S --> C["coverage.mjs<br/>跨运行账本"]
```

四个角色必须分清：

| 角色 | 做什么 | 不做什么 |
|---|---|---|
| **主 agent** | 读 SKILL、写 brief、调用 workflow、合并 `run.json`、跑校验、向用户交付 | 不直接执行研究阶段，不替 reducer 写报告 |
| **workflow 脚本** | 参数校验、轴调度、预算、线索账本、拼接 prompt、返回 JSON 统计 | 不读文件、不调模型、不写报告 |
| **stage agent** | 检索、阅读、写 handoff 文件、返回信封 | 不跨阶段直接通信，不读未登记的交接 |
| **校验器** | 检查结构、引用、主张表、缺口、档案完整性 | 不判断研究质量，不替代人工签发 |

**核心原则：模型做 I/O，脚本做编排，文件做记忆。**

### 2.1 运行时依赖

| 依赖 | 用途 | 约束 |
|---|---|---|
| DSH `workflow` | 跑 `agent / pipeline / parallel` | `maxConcurrentAgents` 默认 `min(16, cores - 2)`；`maxTotalAgents` 1000；`maxItemsPerCall` 4096；同步片段 5 秒 |
| Node.js | 跑 `init-run` / 校验 / replay / 账本脚本 | 无第三方依赖 |
| 项目文件系统 | `outDir`、`waves/`、`scratch/`、`archive/` | 运行目录必须可写；skill 不写项目源码 |
| 公开网络 | agent 的检索与阅读 | 只访问公开来源；登录墙/403 记缺口 |
| 模型 provider | stage agent 的推理 | 由 DSH 配置决定；脚本不硬编码模型 |

没有数据库、队列、常驻服务；一次运行就是一个目录 + 一组文件。

---

## §3 组件与职责

| 组件 | 路径 | 职责 |
|---|---|---|
| 技能契约 | `SKILL.md` | 触发条件、profile 选择、调用方式、校验入口、完成判据 |
| 执行协议 | `references/protocol.md` | 参数、预算、交接、证据、中断恢复、replay、账本 |
| 报告门 | `references/report-gates.md` | 通用档与 reader-v4 严格档的检查规则 |
| 初始化 | `scripts/init-run.mjs` | 定位项目根，创建 `.ultra-research/<timestamp>-<random>/`、`waves/`、`scratch/`、初始 `run.json` |
| 主工作流 | `scripts/run.workflow.js` | 轴流水线、扩展波、交叉核验、归约、结果 JSON |
| 通用校验 | `scripts/validate-generic.mjs` | report / person / table 的结构与引用检查 |
| 严格校验 | `scripts/validate-delivery.mjs` | reader-v1..v4 的六节、标记、证据绑定、review 哈希 |
| 证据检查 | `scripts/check-evidence.mjs` | key-evidence 与逐句 review 的底层检查 |
| Replay 准备 | `scripts/prepare-replay.mjs` | 从源 run 建目标目录、复制 brief、写 replay `run.json` |
| Replay 执行 | `scripts/replay.workflow.js` | 1 个 reduce agent 读取源 handoff，重做交付物 |
| 账本 | `scripts/coverage.mjs` | `init / add-run / list / close`，稳定 G ID、来源域、counts |
| 回归 | `scripts/*.test.mjs`、`evals/cases.json` | 工作流、通用校验、replay、账本、三题交付 |

---

## §4 一次运行的生命周期

```mermaid
sequenceDiagram
  autonumber
  participant M as 主 agent
  participant S as run.workflow.js
  participant A as 轴 agents
  participant X as cross-verify
  participant R as reducer
  participant V as validator

  M->>S: workflow(args: topic, angles, outDir, deliverable, budget)
  S->>S: 参数校验 / 预算 / 轴状态初始化
  S->>A: pipeline(harvest → expand → verify)
  A-->>S: waves/*.md + leads 信封
  S->>S: 线索去重、扩展波（parallel 分批）
  S->>X: 本次全部 handoffs
  X-->>S: waves/verified-claims.json
  S->>R: 归约 prompt（按 profile 分支）
  R-->>S: report / claim-graph / gaps / archive
  S-->>M: JSON 结果（路径、失败、停止原因、统计）
  M->>M: 合并 run.json
  M->>V: validate-generic 或 validate-delivery
  V-->>M: pass / fail
```

### 4.1 主 agent 的步骤

1. 读 `SKILL.md` 与 `protocol.md`，判断交付 profile。
2. 运行 `init-run.mjs`，得到绝对 `outDir`。
3. 写 `outDir/brief.md`：核心问题、必答问题、轴边界、截止日期、软截止、访问限制。
4. 把 `run.json` 状态改为 `running`，记录 DSH 版本、profile、模型。
5. 读 `run.workflow.js` 全文，作为 `workflow` 的 `script` 提交；`args` 传 `topic/angles/outDir/...`。
6. 记录 background job ID；`job_output` 结算后把返回值合入 `run.json`。
7. 按 `reportFormat` 跑通用或严格校验；失败先修。
8. 交付 `report.md` 或 `archive/`；对外/关键决策稿件标「待签发稿」。

### 4.2 脚本的步骤

1. 校验参数：`topic`、`angles`（1—12）、`requiredQuestions`、`deliverable`、`budget`。
2. 计算 `maxAgents`、`maxWaves`、`maxLeadsPerWave`、`concurrency`、`timeBudgetMs`。
3. 初始化 `axisStates`、`leadByKey`、`timeline`。
4. 跑轴流水线；记录每个 handoff / failure / timeout。
5. 跑扩展波；更新 lead 状态。
6. 跑交叉核验；得到 `verified-claims.json`。
7. 计算 `collectionStatus`、`leadCounts`、`limitsReached`。
8. 跑 reduce；返回 JSON，不写 `run.json`。

---

## §5 轴内流水线

每条轴是一个 `pipeline` 的三段链，**没有跨轴 barrier**：a1 的 expand 可以在 a4 的 harvest 还没结束时启动。

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> harvest_failed: harvest 失败
  pending --> harvest_skipped: 软截止
  pending --> expanding: harvest 成功
  expanding --> expand_failed: expand 失败
  expanding --> partial: 软截止
  expanding --> verifying: expand 成功 / 无高优线索
  verifying --> verify_failed: verify 失败
  verifying --> partial: 软截止 / 上游 partial
  verifying --> verified: 核验通过
```

| 阶段 | 输入 | 输出 | 关键规则 |
|---|---|---|---|
| `harvest` | `brief.md`、轴名称 | `waves/aN-harvest.md` + `leads[]` | 5—8 次检索/阅读；最多 10 条发现、5 条 lead |
| `expand` | harvest 文件、最多 3 条高优 lead | `waves/aN-expand.md` + `leads[]` + `handled[]` | 只查分配线索；`handled` 只列已写结果的 ID |
| `verify` | harvest + expand 文件 | `waves/aN-verify.md` | 优先核验最多 8 条最影响结论的主张 |

**为什么先 `harvest` 再 `expand`**：harvest 负责铺开来源，expand 只沿高价值线索下钻；如果 harvest 直接做深挖，容易在一条线索上烧掉整个轴预算。

---

## §6 扩展波与调度

轴内 expand 只处理最多 3 条高优 lead；未处理的进入全局 `leadByKey`，由扩展波继续。

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> in_progress: 轴内 expand 选中
  in_progress --> closed: handled 包含 ID
  in_progress --> pending: 未处理
  pending --> closed: 扩展波完成
  pending --> failed: 扩展波失败
  pending --> [*]: 运行结束仍 pending，写入 gaps
  closed --> [*]
  failed --> [*]
```

### 6.1 线索账本

- 去重键：`normalize(question) + normalize(angle)`；`normalize` 做 NFKC、小写、去标点/空白。
- ID：`L1`、`L2`…，按首次出现顺序。
- 优先级：`high / normal / low`；同一线索再次出现时取更高优先级。
- 来源：记录 `parent`（产生它的任务）与 `source`（文件路径）。
- 只有 `pending + high` 进入扩展波；核心轴失败产生的 lead 优先。

### 6.2 扩展波循环

1. `eligible = pending().filter(high)`，按「来自失败核心轴」优先排序。
2. `room = maxAgents - agents - 2`（预留 cross-verify 与 reduce）。
3. 若还有下一波且 `room > 1`，本波少用一个 slot，给下一波留空间。
4. 每批 `min(waveRoom, maxLeadsPerWave)` 条，按 `concurrency` 分组 `parallel`。
5. 每条写 `waves/wave-W-Lx.md`；成功 → `closed`，失败 → `failed`，软截止 → 保持 `pending`。
6. 新 lead 进入账本，下一轮继续。

### 6.3 停止原因

| `stopReason` | 含义 | 后续 |
|---|---|---|
| `queue_empty` | 没有 pending lead | 正常收敛 |
| `no_eligible_leads` | 只剩 normal/low pending | 正常收敛，但 gaps 记录未闭合 |
| `max_waves` | 达到扩展波上限 | `limitsReached` 记 `max_waves` |
| `agent_budget` | 调用预算耗尽 | `limitsReached` 记 `agent_budget` |
| `time_budget` | 软截止到达 | `limitsReached` 记 `time_budget`，在途完成，cross/reduce 继续 |

### 6.4 预算

| 档 | maxAgents | maxWaves | 软截止 | 适用 |
|---|---:|---:|---:|---|
| `small` | 12 | 1 | 15 分钟 | 2—3 轴、快速验证 |
| `standard` | 24 | 2 | 30 分钟 | 4—6 轴、默认 |
| `deep` | 40 | 3 | 60 分钟 | 6—8 轴、深度研究 |

`maxAgents` 下限为 `3 × 轴数 + 2`（每轴 harvest/expand/verify，加 cross-verify/reduce）。`concurrency` 默认 4，上限 8；`maxLeadsPerWave` 默认 6，上限 12。

---

## §7 文件契约

```text
<outDir>/
├── brief.md                     # 主 agent 写的范围与必答问题
├── run.json                     # 主 agent 维护的运行记录
├── report.md                    # 最终报告 / 综合报告
├── claim-graph.md               # 主张表
├── gaps.md                      # 缺口、失败、访问限制
├── waves/
│   ├── a1-harvest.md
│   ├── a1-expand.md
│   ├── a1-verify.md
│   ├── wave-1-L1.md
│   └── verified-claims.json     # 交叉核验结果
├── scratch/
│   ├── lead-ledger.json
│   ├── key-evidence.json
│   └── editorial-review.json    # reader-v4 复核记录
└── archive/                     # person profile
    ├── README.md
    ├── profile.md
    ├── timeline.md
    ├── ideas.md
    ├── quotes.md
    ├── channels.md
    └── sources.md
```

### 7.1 `run.json` 关键字段

| 字段 | 来源 | 用途 |
|---|---|---|
| `runId` / `createdAt` / `status` | 主 agent | 运行标识与状态机 |
| `reportFormat` / `deliverable` | workflow 返回值 | 选择校验器与交付形态 |
| `requiredQuestions` | 主 agent | 必答问题 Q1、Q2… |
| `handoffs` | workflow | 本次登记的交接文件 |
| `failures` / `timedOutTasks` | workflow | 失败与软截止跳过 |
| `collectionStatus` | workflow | `no_evidence / partial / collected` |
| `axes` | workflow | 每条轴的状态 |
| `agents` / `waves` / `elapsedMs` | workflow | 成本与规模 |
| `stopReason` / `limitsReached` | workflow | 为什么停 |
| `budget` | workflow | maxAgents / maxWaves / concurrency / timeBudgetMs |
| `leadCounts` / `unclosedLeadIds` | workflow | 线索收口与账本输入 |
| `verification` | workflow | `waves/verified-claims.json` |
| `timeline` | workflow | 每个 agent 的 start/end 毫秒 |

`run.json` 由主 agent 合并，不由 workflow 写；workflow 只返回纯 JSON。

### 7.2 信封

每个 stage agent 返回：

```json
{ "ok": true, "path": "<脚本指定的路径>", "notes": "", "leads": [] }
```

- `leads`：`question / why / angle / priority / source`。
- `handled`：expand 专用，已查完的 lead ID。
- `ok:false`：写入 `failures`；文件可能仍存在，后续 replay 可以捡回。

### 7.3 路径宽容

`handoff()` 接受：

- 绝对路径；
- 相对路径（`waves/a1-harvest.md`）；
- 反斜杠路径；
- 只要 basename 与脚本指定文件一致，就登记为成功，并把规范路径写回 `handoffs`。

这条规则来自真实故障：Munger run 有 6 个文件实际存在，但因路径写法被判失败，报告因此缺了五轴。路径宽容后，replay 把这些文件全部捡回。

### 7.4 边界与写入范围

- agent 只能写自己的 `scratch/<label>/` 临时目录和指定 handoff；
- 根目录只允许 `brief.md / report.md / claim-graph.md / gaps.md / run.json / waves / scratch / archive`；
- 越界文件在 `gaps.md` 记录，不静默删除。

---

## §8 交付 profile

`deliverable.profile` 决定 reducer 的产物，不决定采集方式。

| profile | 默认产物 | 适用 | 校验 |
|---|---|---|---|
| `report` | `report.md`（结论/发现/矛盾/缺口/来源/方法） | 一个问题、一次调研 | `validate-generic` |
| `person` | `report.md` + `archive/` 七件套 | 人物/机构档案 | `validate-generic` |
| `table` | `report.md` 内的 Markdown 表 | 清单、对比、选型 | `validate-generic` |
| `reader` | reader-v4 六节 + 逐句证据绑定 | 对外/关键决策 | `validate-delivery` |

`person` 默认文件：

```text
README.md      目录、覆盖范围、缺口、文件用途
profile.md     身份、经历、角色、影响
timeline.md    日期 | 事件 | 来源
ideas.md       观点 | 解释 | 来源
quotes.md      引文 | 语境/日期 | 来源
channels.md    平台/渠道 | 链接 | 内容形态 | 备注
sources.md     全部来源
```

`table` 必须给 `columns`；`sections` 对 `report` 与 `person` 的综合报告生效；`maxBytes` 是单文件目标，不是硬截断。

---

## §9 归约与校验

```mermaid
flowchart TD
  A["collectionStatus<br/>axisStates / failures / lead ledger"] --> B{"profile"}
  B -->|report| C["report.md"]
  B -->|person| D["report.md + archive/*"]
  B -->|table| E["report.md 表格"]
  B -->|reader| F["reader-v4 六节 + 标记"]
  C --> G["claim-graph.md<br/>gaps.md<br/>scratch/*"]
  D --> G
  E --> G
  F --> G
  G --> H{"reportFormat"}
  H -->|generic-v1| I["validate-generic.mjs"]
  H -->|reader-v4| J["validate-delivery.mjs<br/>--review-inputs → --review"]
  I --> K["run.json: validated"]
  J --> K
```

### 9.1 通用档检查

`validate-generic.mjs` 检查：

- `run.json.reportFormat` 是 `generic-*`，且 `deliverable.profile` 存在；
- `report.md` / `gaps.md` 非空；
- `[S<n>]` 都有来源定义（`[S1]: URL`、`- [S1] URL` 或 `| S1 | 名称 URL |` 表格）；
- `claim-graph.md` 表头七列、`C<n>` 唯一、`risk` 为 `high/normal/low`、`status` 为四态；
- 每条 claim 的来源 ID 已定义；
- `failures` 与 `unclosedLeadIds` 都出现在 `gaps.md`；
- `person` 的每个档案文件存在且非空；`table` 的列出现在报告里。

### 9.2 严格档检查

`validate-delivery.mjs` 只用于 reader-v4：

- 六个固定二级标题 + HTML 注释（Summary/Findings/Disagreements/Gaps/Sources/Method）；
- 每个事实段 `<!-- claims: C1 C2 -->`；
- 必答问题 `<!-- coverage: Q1 answered -->`；
- `<!-- fact: F1 -->...<!-- /fact -->` 与 `<!-- review: R1 -->...<!-- /review -->`；
- key-evidence 数值/单位/锚点绑定；
- `--review-inputs` 生成哈希，独立编辑复核后 `--review` 校验并写 `scratch/editorial-review.json`。

### 9.3 状态机

```text
initialized → running → pending_validation → validated
                         ↘ reduce_failed
                         ↘ validation failed（保留过程稿，人工修）
```

`run.json` 由主 agent 写；workflow 只返回 `status: pending_validation`。

---

## §10 Replay

```mermaid
flowchart LR
  S["源 run<br/>waves/ + verified-claims + lead-ledger"] --> P["prepare-replay.mjs"]
  P --> T["目标目录<br/>brief.md + run.json + 空 waves/scratch"]
  T --> R["replay.workflow.js<br/>1 个 reduce agent"]
  R --> O["report + archive + claim-graph + gaps"]
  O --> V["validate-generic.mjs"]
```

命令：

```text
node scripts/prepare-replay.mjs <sourceRun> --profile person --out <target>
# 然后读 replay.workflow.js，调用 workflow，args 传 sourceDir/outDir/profile/title
```

规则：

- **不重新检索、不新增外部事实**；只读源 run 的 `waves/*.md`、`verified-claims.json`、`lead-ledger.json`、`run.json`。
- 读取 `waves/` 下**所有** Markdown，包括此前未登记但存在的文件；`gaps.md` 注明哪些是「未登记但存在」。
- 适合：换 profile、补档案、修复路径漏掉的 handoff、把旧报告改成新格式。
- 不适合：源数据本身不足、需要新来源、需要平台登录态。

验收基线：Munger replay 正式 v3 用 1 个 agent、约 16 分钟，产出 7 个档案文件、58 条 claim、117 条来源，`validate-generic` 通过。

---

## §11 跨运行账本

```mermaid
flowchart LR
  R["run.json + report.md"] --> A["coverage.mjs add-run"]
  A --> I["docs/topic/_research/index.json<br/>counts / sourceDomains / gaps / runs"]
  I --> L["coverage.mjs list"]
  L --> Q["open gaps → requiredQuestions / 新轴"]
  Q --> N["下一次 run"]
  N --> A
  I --> C["coverage.mjs close Gx"]
```

命令：

```text
node scripts/coverage.mjs init <index.json> --topic "<topic>"
node scripts/coverage.mjs add-run <index.json> <runDir>
node scripts/coverage.mjs list <index.json>
node scripts/coverage.mjs close <index.json> G1 --note "已补"
```

账本结构：

```json
{
  "version": 1,
  "topic": "Charlie Munger",
  "updatedAt": "2026-12-05T...",
  "counts": { "runs": 1, "agents": 22, "discovered": 37, "closed": 11, "pending": 26 },
  "sourceDomains": ["berkshirehathaway.com", "..."],
  "gaps": [
    { "id": "G1", "key": "failure:harvest:a2", "title": "失败任务 harvest:a2",
      "status": "open", "priority": "high", "note": "交接路径不符",
      "createdAt": "...", "closedAt": "" }
  ],
  "runs": [
    { "runId": "20261203-081946-ocM7GM", "date": "2026-12-03",
      "status": "pending_validation", "agents": 22, "elapsedMs": 3952343,
      "stopReason": "time_budget", "report": "report.md" }
  ]
}
```

稳定 ID：`G<n>` 按首次出现分配；同一 `key` 再次出现不换 ID；关闭后复发会重新打开并记 `reopened`。

---

## §12 关键设计决策

| 决策 | 原因 | 代价 |
|---|---|---|
| per-angle chain，不做跨轴 barrier | 快轴先走；Issue #10049 的 flat wave 让总时长被最慢节点拖住 | 调度与归约更复杂 |
| 文件 handoff，不靠上下文 | agent 上下文会丢；文件可审计、可 replay | 需要路径与写入范围约束 |
| 路径宽容 | 13 次「文件存在但判失败」的真实故障 | 可能在 downstream 才发现文件真的缺失 |
| profile 驱动交付 | 7/9 人物任务是档案，不是报告；表格任务曾被 reader-v4 卡死 | reducer prompt 变长 |
| 通用档 + 严格档分层 | 90% 任务不需要逐句审计；对外报告仍需要 | 两套校验器，需维护边界 |
| replay 独立于主流程 | 换格式不应重跑 20 个 agent | prompt 与 run.workflow 有重复，需同步 |
| 轻量账本，不做状态机 | 用户真实需求是「补 G1/G3」，不是复杂项目管理 | 大量未闭合 lead 时 gaps 偏细 |

---

## §13 失败模式与恢复

| 现象 | 原因 | 恢复 |
|---|---|---|
| `harvest_failed` / `expand_failed` / `verify_failed` | agent 失败、路径不符、无有效信封 | 文件若存在，replay 读取；否则按 gaps 补 |
| `time_budget` | 软截止到达 | 在途完成；`gaps.md` 列跳过任务；可 replay 或下一次补 |
| `agent_budget` / `max_waves` | 预算/波次上限 | 减少轴数、提高档位、先补核心轴 |
| `reduce_failed` | reducer 无有效信封 | 检查 `report.md` 是否已写；用 replay 重做 |
| `validation failed` | 通用/严格档不通过 | 按错误修；reader-v4 保留过程稿，人工修 |
| 根目录越界文件 | agent 写错目录 | `gaps.md` 记录；清理或迁移后再交付 |
| 登录墙 / 403 | 来源限制 | 记缺口；不绕过；改用公开镜像/索引 |

---

## §14 测试与验收

```text
node scripts/workflow.test.mjs          # 调度、预算、交接、profile、路径宽容
node scripts/validate-generic.test.mjs  # 通用交付校验
node scripts/replay.test.mjs            # replay 准备
node scripts/coverage.test.mjs          # 账本 ID / counts / close
node scripts/regression.test.mjs        # person / report / table 三题
```

真实验收基线：

- Munger replay v3：1 agent、约 16 分钟、7 个档案文件、58 条 claim、117 条来源，`validate-generic` 通过；
- 原始 Munger run：22 agents、65.8 分钟、6 个 handoff 被判失败、reader-v4 校验失败；replay 把 6 个文件捡回。

---

## §15 扩展点

| 想加什么 | 改哪里 | 注意 |
|---|---|---|
| 新 profile | `run.workflow.js` 的 `deliverable` 校验 + `genericReducePrompt`；`validate-generic.mjs` 的 profile 检查 | 不要改采集层 |
| 新平台枚举 | 另立 `inventory` skill；不要塞进本 skill | 平台分页/登录态是独立问题 |
| 新模型/provider | `workflow` 的 `agent` opts 支持 `provider/model`；当前脚本未暴露 | 需要改 args 与 `callAgent` |
| 新校验规则 | `validate-generic.mjs` 或 `validate-delivery.mjs` | 保持通用档与严格档边界 |
| 新账本字段 | `coverage.mjs` 的 `empty()` 与 `addRun` | 保持旧 `index.json` 可读 |

---

## §16 已知限制

1. **prompt 重复**：`run.workflow.js` 的 `genericReducePrompt` 与 `replay.workflow.js` 有重复；改一处要同步另一处。
2. **账本粒度**：每个失败任务 + 每条未闭合 lead 建一个 gap，Munger 有 32 个 open gaps，偏细；Top-N 聚合未做。
3. **无自动合并**：replay 不覆盖 `docs/<topic>/`；档案增量更新仍需人工。
4. **来源质量边界**：replay 只重写，不新增证据；登录墙、付费墙、视频未逐字听录仍是缺口。
5. **无平台枚举**：X/B站/小红书/博客的全量清单不在本 skill 范围内。

---

## §17 术语

| 术语 | 含义 |
|---|---|
| 轴 / angle | 一条独立研究线，ID 为 a1、a2… |
| handoff | agent 写到 `waves/` 的文件，下游按路径读取 |
| lead | 采集/扩展发现的新问题，ID 为 L1、L2… |
| 扩展波 | 对全局 pending high lead 的批量再研究 |
| 归约 / reduce | 把所有 handoff 合成报告/档案的过程 |
| profile | `report / person / table / reader` 四种交付形态 |
| replay | 复用源 run 的 handoff，只重做交付物 |
| 账本 | `docs/<topic>/_research/index.json` 的跨运行缺口记录 |
