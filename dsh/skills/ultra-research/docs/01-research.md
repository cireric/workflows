# 01 · 研究：从 omo 的 ultraresearch 到 DSH 的 ultra-research

> **文档状态：背景研究（2026-11-12）** — 解释设计来源与可移植性，不是当前实现说明。当前架构见 [00-architecture.md](00-architecture.md)。
>
> 研究日期：2026-11-12
> 研究对象：oh-my-openagent 的 `ulw-research`（旧名 `ultraresearch`）与 `mass-ulw`
> 本地材料：`clones/oh-my-openagent-src/`（dev 快照 2026-11-06）、`clones/deep-research/`（dzhng/deep-research）
> 结论：模式成立，DSH 可实现；但要抄的是**协议**，不是它的 team API。

---

## §1 命名沿革：你记的名字是对的

| 时间 | 名称 | 证据 |
|---|---|---|
| 早期 | `ultraresearch` | `CHANGELOG.md:7034`「UltraResearch prefers cooperating team broadcasts」 |
| PR #5518 | 改名为 `ulw-research` | `CHANGELOG.md:7048`「Skill rename: `ultraresearch` to `ulw-research`」 |
| 现在 | `ulw-research`（`mass-ulw` 是它的 mass 模式） | `packages/omo-senpi/skills/ulw-research/SKILL.md` |

所以「ultra-research」不是凭空记错，而是旧名的自然拼写。DSH 侧采用 `ultra-research`，既保留可读性，也避免与 omo 当前命令 `ulw-research` 混淆。

---

## §2 omo 的实现解剖

### 2.1 `ulw-research`：不是工具，是「饱和式研究」协议

`SKILL.md` 只有 84 行（快照版），但它引用的 references 是完整的作业规程。核心机制：

**触发**：只有用户明确说 `ulw-research` / `ulw research` / deep research / 穷尽调查才启用；普通问题不启用。开场必须打印 `ULW-RESEARCH MODE ENABLED!`。

**Phase 0 — 先写 brief，再建团队**：
- 自己先用少量快速搜索做 scoping，产出 `brief.md`：核心问题、3+ 条正交研究轴、每条轴的 owner、来源领域、精度要求、是否需要 debate。
- 研究轴按「部分 / 所有权 / 视角」划分，不按职位划分；「后端研究员」「负责网页的人」这类命名会被明确禁止，因为没有真实边界。

**Phase 1 — 建团队**：
- `team_create` 一次建满 8 个成员槽；每个成员一个轴；至少一个 skeptic/red-team 专门攻击。
- 成员 brief 必须包含：`TASK:`、预算解除声明、范围、角色协议、raise law、`## EXPAND` 尾巴。
- 成员必须「一有发现就广播」，不能攒到最后；`WORKING:` / `BLOCKED:` 状态要持续发。

**Phase 2 — 第一波**：
- 一次 turn 内把所有成员和 lane 全部启动，禁止「先起一个看看」。
- 有明确的 worker 数量下限表：单主题纯网页要 12 个 worker，多面向要 17 个。

**Phase 3 — 扩展与辩论，直到收敛**：
- 每个成员回复必须以 `## EXPAND` 结尾：
  ```text
  - LEAD: <未调查的发现> — WHY: <为什么重要> — ANGLE: <建议搜索角度>
  - DEAD END: <已挖干的线索>
  ```
- 没有 lead 必须写 `none — <原因>`；缺尾巴的回复视为不完整，要追一次。
- 每条 lead 立刻去重（对照 `expansion-log.md`，包括被拒绝过的），然后路由给 owner 或新开 lane。
- 争议 claim 要过 skeptic 攻击 + owner 防御，裁决写入 `debate-log.md`。
- 收敛规则：至少 2 波扩展；零未检查 lead；连续 3 波无新 lead；最多 5 波后暂停问用户。

**Phase 4/4b — 证据 gate**：
- 代码类 claim 用「跑一段最小脚本」验证；非代码的高风险 claim 走 claim graph：
  - ≥ 2 个独立域名；
  - ≥ 2 个独立观察组；
  - 做过一次 counter-search 且没找到更强反证；
  - 有 primary source；
  - 记录 `observed_at` 与 `valid_at`。
- 不满足的进 `Unresolved` 或 `Refuted` 附录，**允许不写结论**。

**Phase 5/6 — 综合与交付**：
- `SYNTHESIS.md` 是唯一引用源；数字和引文用 `{{F12:...}}` / `{{Q7:...}}` 占位符，由脚本从 fact ledger 填充，不允许手打。
- 交付前过 static / fidelity / layout / visual QA / proofread 五类 gate。

### 2.2 `mass-ulw`：真正的「多波次」执行器

`mass-ulw` 不是 team，而是 **DAG**。`references/planning.md:121-131` 的 mass research 章节规定：

- **60+ 条研究轴**起步，故意过采集；每条轴一条链：`harvest-<a> → expand-<a> → verify-<a>`。
- 每条链在 `start` 前就定义好，节点把报告写到 `waves/<run-key>/<node-id>.md`；下游按绝对路径读取。
- 链与链之间**没有 barrier**：某条轴的 harvest 完成，它的 expand 立刻启动，不等其他轴。
- 每 32 个节点组成一个 cluster run（默认单 run 上限 64）；cluster 收敛后 `amend` 追加新的 `expand→verify` 链；没有新 lead 时加 slice reducer。
- 所有 slice reducer 完成后，再起一个最终 `architect` reducer 读它们的文件，产出交付物。
- 默认并发：每模型 5 个 slot；session 常驻子进程上限 `min(16, max(8, 2×cores))`；单 run 64 节点、单 session 16 个 run。

### 2.3 真实失败案例：flat wave 的问题

Issue #10049 记录了一次 `mass ulw research` 的真实翻车：

| | 旧 doctrine | 新 doctrine |
|---|---|---|
| `start` 时的图 | 47 个节点、0 条边，一层铺完 | 19 个节点、18 条边，三条链 + reducer |
| 阶段 | 只定义 harvest，后续手工规划 | harvest / expand / verify / reduce 全部前置 |
| 依赖交接 | 等最慢节点，最长 18.5 分钟 | 11 次交接全部 0 秒 |
| 总时长 | 48 分 33 秒 | 61 分 19 秒（做了更多验证） |

结论：**「多波次」不是「一波全跑完再开下一波」，而是「每条轴独立推进的流水线 + 前沿扩展 + 分层归约」**。新做法虽然更慢，但消除了 barrier，且多了 verify 与 reduce。

### 2.4 可复用的四条设计原则

1. **per-angle chain > wave barrier**：每条轴独立成链，快轴先走，慢轴不拖别人。
2. **文件 handoff**：节点之间不靠隐式上下文，靠落盘文件；下游把「文件不存在」当 FAIL。
3. **EXPAND 前沿**：每轮必须产出结构化的新 lead，否则视为未完成。
4. **证据 gate 先行**：先定「什么算证据」，再写报告；没有 gate 的 synthesis 只是文风漂亮的猜测。

---

## §3 独立实现对比

| 项目 | 架构 | 多轮/多波次 | 适合借鉴什么 |
|---|---|---|---|
| [LangChain `open_deep_research`](https://github.com/langchain-ai/open_deep_research) | Supervisor + 并行 researcher，研究结果压缩后再决策 | 是（researcher iterations） | supervisor 的委派 prompt、并行 researcher 的边界划分 |
| [Anthropic 多 agent research](https://www.anthropic.com/engineering/multi-agent-research-system) | Orchestrator-Worker：lead 规划，3—5 个 subagent 并行，汇总后再决定是否开下一波 | 是 | 任务边界、引用传递、token 成本（约 15×） |
| [dzhng/deep-research](https://github.com/dzhng/deep-research) | breadth（每轮查询数，默认 4）× depth（递归轮数，默认 2），不到 500 行 | 是（递归） | 最小循环实现、follow-up question 生成 |
| [Jina `node-DeepResearch`](https://github.com/jina-ai/node-DeepResearch) | search → read → reason 循环，直到答案或 token 预算耗尽 | 是（单链迭代） | 预算控制、每轮「还缺什么」的判定 |
| GPT Researcher | planner + 并行 execution agents + publisher | 主要是单波 | 报告结构与来源聚合 |

**没有同名的独立实现**。`ultrasearch` 这个名字属于两个桌面文件搜索软件（JAM Software、Dicklesworthstone/ultrasearch），与 agent 无关。要找「拿来就跑」的实现，最小的是 `dzhng/deep-research`，最完整的是 `open_deep_research`。

---

## §4 DSH 侧的能力与约束

### 4.1 `workflow` 工具的真实语义

源码：`deepseek-harness/packages/workflow/workflow-ptc/src/runtime.ts`、`.../src/index.ts`。

| 能力 | 语义 | 对设计的含义 |
|---|---|---|
| `agent(prompt, opts)` | 起一个独立上下文的子 agent；`opts` 只支持 `label / phase / schema / provider / model` | 不能传 `effort` / `isolation` / `agentType`；角色差异要靠 prompt 与 `provider/model` |
| `parallel(thunks)` | 全量并发，等全部完成（barrier）；普通错误 → 该项 `null` | 只用于「必须全部到齐」的阶段（如最终 reduce） |
| `pipeline(items, ...stages)` | 逐项跑完所有 stage，**没有跨 stage barrier**；某项失败 → 该项 `null` | 正好对应 per-angle 链 |
| `phase(title)` | 设置后续 agent 的进度标签 | GUI 上会显示「平台采集」这类分组 |
| `args` | 调用方传入的 JSON | 把 topic/angles/预算参数化，脚本可复用 |
| 返回值 | 必须是纯 JSON | 报告内容让 agent 写文件，脚本只返回路径与统计 |

**上限（默认值）**：

- `maxConcurrentAgents`：`0` → `min(16, max(1, cores - 2))`；
- `maxTotalAgents`：1000（runaway-loop 兜底）；
- `maxItemsPerCall`：4096；
- 脚本同步片段超时：5000 ms。

### 4.2 schema 的限制

只支持 object-rooted 的 JSON Schema 子集：`type / oneOf / properties / required / additionalProperties / items / enum / const` + 注解。**不支持** `$ref`、`allOf`、`patternProperties`、`minimum` 等。设计 schema 时要扁平、显式。

### 4.3 skill 的加载方式

- DSH 扫描 `<projectRoot>/.agents/skills`，source 为 `project-agents`（`packages/skill/skill-filesystem/src/index.ts:250`）。
- skill 是「按需加载的指令包」，支持 `scripts/`、`references/`、`assets/`；脚本不会自动执行，必须由模型读取后传给 `workflow`。
- 因此：**skill 负责协议与模板，workflow 负责执行**。

---

## §5 可移植性矩阵

| omo 机制 | 能否直接搬 | DSH 方案 |
|---|---|---|
| 8 人 team + 实时广播 | 否 | `parallel`/`pipeline` 的 agent；没有运行中互发消息，靠返回值与文件 |
| per-angle 链 | 是 | `pipeline(angles, harvest, expand, verify)` |
| 文件 handoff | 是 | agent 写 `<out>/waves/<angle>-<stage>.md`；下游读 |
| EXPAND 尾巴 | 是 | schema `leads: [{question, why, angle, priority}]` |
| claim graph | 是（简化） | `claim-graph.md` + reducer gate；不必上 141 条 gate |
| fact ledger / 占位符 | 部分 | 可先做「引用表 + 数字必须带来源」，不做脚本填充 |
| 分层 reducer | 是 | `parallel` 分片 reduce → 最终 `agent` 合并 |
| debate | 是（降级） | 单独一轮 `agent` 攻击 claim，返回 verdict |
| visual QA / PDF gate | 否（v0.1 不做） | 只做 Markdown 报告；后续再加 docx/HTML |

---

## §6 关键教训

1. **并行不是难点，收敛才是**。没有「什么时候停」的硬规则，多波次会变成无限烧 token。
2. **barrier 会杀死多波次**。一波全等最慢节点，等于把并行退化成串行。
3. **文件是唯一可靠的跨 agent 记忆**。agent 的上下文会丢，文件不会。
4. **证据 gate 必须机器可判定**。「有引用」不够，要能检查「这条 claim 有没有 2 个独立域名、有没有 counter-search」。
5. **过度采集需要预算**。omo 用 64 节点/16 run/5 并发把规模关住；DSH 也要有 `maxAgents` 与 `maxWaves`。
6. **自评不可信**。验证必须是独立角色；让写结论的 agent 自己检查，等于没检查。

---

## §7 证据索引

### 本地源码

- `clones/oh-my-openagent-src/packages/omo-senpi/skills/ulw-research/SKILL.md`
- `.../references/research-collection.md`（Phase 0—3，团队、波次、EXPAND、收敛）
- `.../references/research-delivery.md`（Phase 4—6，claim gate、synthesis、交付）
- `.../packages/shared-skills/skills/ulw-research/references/fact-ledger.md`
- `.../packages/shared-skills/skills/ulw-research/references/report-gates.md`
- `.../packages/omo-senpi/skills/mass-ulw/references/planning.md`（§Mass research，121—131 行）
- `.../docs/reference/mass-ulw-protocol.md`
- `.../CHANGELOG.md:7034,7048`（改名记录）

### DSH 源码

- `deepseek-harness/packages/workflow/workflow-ptc/src/runtime.ts`（agent/parallel/pipeline 语义）
- `deepseek-harness/packages/workflow/workflow-ptc/src/index.ts`（并发/总量/单项上限）
- `deepseek-harness/packages/skill/skill-filesystem/src/index.ts:250`（project-agents 技能根）

### 外部

- [Issue #10049: mass-ulw / ulw-research doctrine plans one flat wave](https://github.com/code-yeongyu/oh-my-openagent/issues/10049)
- [ulw-research/SKILL.md (dev)](https://github.com/code-yeongyu/oh-my-openagent/blob/dev/packages/omo-senpi/skills/ulw-research/SKILL.md)
- [LangChain open_deep_research](https://github.com/langchain-ai/open_deep_research)
- [Anthropic: Building a multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system)
- [dzhng/deep-research](https://github.com/dzhng/deep-research)
- [Jina node-DeepResearch](https://github.com/jina-ai/node-DeepResearch)
