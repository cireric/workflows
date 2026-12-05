# ultra-research 文档指南

> 最后更新：2026-12-05｜适用版本：v2
> 如果你只想让 agent 开始研究，直接读 [SKILL.md](../SKILL.md)；本页是理解与维护这个 skill 的入口。

---

## 30 秒了解

`ultra-research` 是 DSH workflow 上的研究编排 skill：

- 把问题拆成 4—8 条正交研究轴；
- 每条轴独立跑 `harvest → expand → verify`，用文件交接，不设跨轴 barrier；
- 交叉核验后按 `report / person / table / reader` 四种 profile 归约；
- 通用档做结构校验，严格档做逐句证据审计；
- 已有 run 可以 replay：只重做交付物，不重新检索。

它**不做**登录墙绕过、平台私有 API、逐条全量枚举与自动发布；这些边界会写进 `gaps.md`。

---

## 按目的选阅读路径

### 我是使用者：想让 agent 跑一次研究

1. [SKILL.md](../SKILL.md) —— 触发条件、profile 选择、调用与校验命令。
2. [00-architecture.md](00-architecture.md) §4—§8 —— 一次运行怎么走、预算与文件在哪。
3. [protocol.md](../references/protocol.md) —— 参数、预算、交接与中断恢复。

### 我是维护者：想改代码

1. [00-architecture.md](00-architecture.md) —— 组件、数据流、状态机、决策与限制。
2. [04-usage-analysis.md](04-usage-analysis.md) —— 为什么这样改：7 个真实运行的故障与数据。
3. [05-m2-backlog.md](05-m2-backlog.md) —— M2 做了什么、哪些明确不做。
4. `scripts/*.test.mjs` 与 [evals/cases.json](../evals/cases.json) —— 回归基线。

### 我想知道设计从哪来

1. [01-research.md](01-research.md) —— omo `ulw-research` / `mass-ulw` 的解剖、Issue #10049、DSH 能力约束。
2. [02-requirements.md](02-requirements.md) —— v0.1 需求（历史）。
3. [03-design-draft.md](03-design-draft.md) —— v0.1 设计草案（历史）。

### 我只想看当前状态 / 还差什么

1. [05-m2-backlog.md](05-m2-backlog.md) —— M2 完成情况与未纳入项。
2. [00-architecture.md](00-architecture.md) §16 —— 已知限制。

---

## 文档地图

| 文档 | 状态 | 回答什么问题 |
|---|---|---|
| [00-architecture.md](00-architecture.md) | **当前** | 系统由哪些组件组成？一次运行、replay、账本怎么走？为什么这样设计？ |
| [04-usage-analysis.md](04-usage-analysis.md) | **当前（现场分析）** | 7 个真实运行为什么失败？哪些改动有数据支撑？ |
| [05-m2-backlog.md](05-m2-backlog.md) | **当前（M2 状态）** | M2 做了什么？哪些功能明确不做？ |
| [01-research.md](01-research.md) | 背景研究 | omo 的协议是什么？DSH 能复用什么？ |
| [02-requirements.md](02-requirements.md) | 历史（v0.1） | 最初的目标、功能需求、输出契约是什么？ |
| [03-design-draft.md](03-design-draft.md) | 历史（v0.1） | 最初的脚本骨架、prompt 契约、里程碑是什么？ |

> 读旧文档时注意：`02`/`03` 里的 `reader-v4` 六节、固定输出、20 分钟预算等描述，部分已被 v2 的 profile/预算/通用校验取代；以 `00` 与 `SKILL.md` 为准。

---

## 代码地图

| 路径 | 作用 |
|---|---|
| `SKILL.md` | 工作流契约：何时用、选什么 profile、怎么调用、怎么验收 |
| `references/protocol.md` | 参数、预算、交接、证据、中断恢复、replay、账本 |
| `references/report-gates.md` | 通用档与 reader-v4 严格档的检查规则 |
| `scripts/init-run.mjs` | 创建 `.ultra-research/<timestamp>-<random>/` 与 `run.json` |
| `scripts/run.workflow.js` | 主工作流：轴流水线、扩展波、交叉核验、归约 |
| `scripts/validate-generic.mjs` | report / person / table 的通用校验 |
| `scripts/validate-delivery.mjs` | reader-v1..v4 的严格校验 |
| `scripts/check-evidence.mjs` | key-evidence / 逐句 review 的底层检查 |
| `scripts/prepare-replay.mjs` | 从源 run 建 replay 目标目录 |
| `scripts/replay.workflow.js` | 1 个 reduce agent 的 replay 工作流 |
| `scripts/coverage.mjs` | 跨运行账本：init / add-run / list / close |
| `evals/cases.json` | person / report / table 三题回归定义 |

---

## 核心概念

| 术语 | 一句话 |
|---|---|
| 轴 / angle | 一条独立研究线，ID `a1`、`a2`… |
| handoff | agent 写到 `waves/` 的文件；下游按路径读取 |
| lead | 采集/扩展发现的新问题，ID `L1`、`L2`… |
| 扩展波 | 对全局 pending high lead 的批量再研究 |
| 归约 / reduce | 把 handoff 合成报告/档案 |
| profile | `report / person / table / reader` |
| replay | 复用源 run 的 handoff，只重做交付物 |
| 账本 | `docs/<topic>/_research/index.json` 的跨运行缺口记录 |
| reader-v4 | 六节 + HTML 注释 + 逐句证据绑定的严格报告格式 |

---

## 最短操作路径

```text
# 1. 初始化
node "<skill>/scripts/init-run.mjs" [项目根]

# 2. 写 outDir/brief.md，设置 run.json 为 running

# 3. 读 scripts/run.workflow.js，作为 workflow 的 script 提交
#    args: { topic, angles, outDir, language, requiredQuestions,
#            coreAxes, budget, deliverable }

# 4. 校验
node "<skill>/scripts/validate-generic.mjs" "<outDir>"
# 或 reader-v4:
node "<skill>/scripts/validate-delivery.mjs" "<outDir>" --review-inputs

# 5. 记入账本
node "<skill>/scripts/coverage.mjs" add-run "<index.json>" "<outDir>"
```

---

## 维护约定

- **当前实现以 `00-architecture.md` 为准**；`01` 是背景，`02`/`03` 是历史，`04` 是现场分析，`05` 是 M2 状态。
- 改 `run.workflow.js` 的 profile / prompt 时，同步检查 `replay.workflow.js`（两者有重复 prompt）。
- 改通用交付结构时，先跑 `validate-generic.test.mjs` 与 `regression.test.mjs`；改 reader-v4 时再跑 `workflow.test.mjs`。
- 新增文档时，在本页「文档地图」加一行，并标注状态（当前 / 历史 / 背景）。
