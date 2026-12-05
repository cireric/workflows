# ultra-research

> 当前为 v2：默认交付 `report`（通用报告），可选 `person`（人物档案）、`table`（清单/对比）、`reader`（reader-v4 严格审计）。校验器同时支持通用档与历史 reader 格式。下方 Spike、Smoke、Benchmark A 为 v0.1 历史记录。
>
> 技术架构见 [docs/00-architecture.md](docs/00-architecture.md)；文档阅读路径见 [docs/README.md](docs/README.md)。

## 这个 skill 想解决什么

在预算内按研究轴并行覆盖来源，追查高优先级线索。每轴独立采集、扩展和核验。额外扩展完成后，交叉核验新增高风险主张和冲突，按用户要的 profile 生成报告、人物档案或表格。

当前入口见 [SKILL.md](SKILL.md)，预算、停因、交付 profile 与失败处理见 [执行协议](references/protocol.md)。

## 使用环境

将整个技能目录安装到 DSH 可发现的任意技能目录。从目标项目调用 `node "<技能绝对路径>/scripts/init-run.mjs" [项目根目录]`。每次运行在项目的 `.ultra-research/` 下分配独立目录。启动和验收脚本只依赖 Node.js；实际研究还需 DSH workflow 和公开检索能力。

standard 默认在 workflow 启动 30 分钟后停止派发新采集任务，deep 为 60 分钟，small 为 15 分钟。流程收尾包含在途任务、交叉核验、归约和复核。用于对外或关键决策的稿件须人工签发。

实践型任务使用 `deliveryMode: "practice"` 并传入 `readerDecision`。摘要先给适用条件、可执行第一步和验收方法，每项需有交叉核验支持。新运行会检查交叉核验已登记的纠错是否遗漏在结论中。

## v2 优化（2026-12-04）

基于 7 个真实运行与 9 个会话的分析（见 [docs/04-usage-analysis.md](docs/04-usage-analysis.md)）：

- **交接路径宽容**：接受绝对/相对/反斜杠路径，只要 basename 匹配；修复 13 次「文件存在但被判失败」。
- **交付 profile**：`report`（默认）/ `person` / `table` / `reader`；人物档案直接产出 `archive/` 六件套，不再先写 reader-v4 再手工转档案。
- **预算默认**：small 15 / standard 30 / deep 60 分钟软截止；到达后停止派发、完成在途、交叉核验与归约。
- **通用校验**：新增 `validate-generic.mjs`，只查引用、主张表、缺口和档案/表格结构；reader-v4 保留为严格档。
- **测试**：`workflow.test.mjs` 增加 profile 与路径宽容场景；新增 `validate-generic.test.mjs`。

**M2 replay 验证（2026-12-04/05）**：用 Munger 现有 `waves/` 重做 `person` 档案，不重新检索。原型 1 个 agent、约 10 分钟；正式脚本 v3 1 个 agent、约 16 分钟，读取 20 份 wave Markdown + verified-claims，产出 7 个档案文件、58 条 claim、117 条来源，`validate-generic` 通过。原始 run 是 22 agents、65.8 分钟、reader-v4 校验失败。详见 `.probes/ultra-research/replay-munger/REPLAY.md`。

**M2 已落地（2026-12-05）**：

- `scripts/prepare-replay.mjs` + `scripts/replay.workflow.js`：replay 命令化，1 个 reduce agent，不重采。
- `scripts/coverage.mjs`：`docs/<topic>/_research/index.json` 轻量账本，稳定 G ID、来源域、counts、runs；`add-run` / `list` / `close`。
- `evals/cases.json` + `scripts/regression.test.mjs`：person / report / table 三题交付回归。
- 测试：`replay.test.mjs`、`coverage.test.mjs`、`regression.test.mjs` 均通过。

## 名字说明

- `ultraresearch` 是 oh-my-openagent 的**旧名**，在 PR #5518 中改名为 `ulw-research`（见 `CHANGELOG.md:7048`；同文件 7034 行还留有「UltraResearch prefers cooperating team broadcasts」）。
- 本 skill 采用 `ultra-research` 作为 DSH 侧的名字，保留旧名的可读性；不是 omo 的 fork。

## 文档索引

先读 [`docs/README.md`](docs/README.md)：它按「使用者 / 维护者 / 看历史」给出阅读路径、文档地图、代码地图与术语。

| 文件 | 状态 | 内容 |
|---|---|---|
| [`docs/README.md`](docs/README.md) | 指南 | 阅读路径、文档地图、代码地图、最短操作路径、术语 |
| [`docs/00-architecture.md`](docs/00-architecture.md) | **当前** | 技术架构：组件、运行/轴/归约/replay/账本流程图、文件契约、调度预算、校验、决策与限制 |
| [`docs/04-usage-analysis.md`](docs/04-usage-analysis.md) | 现场分析 | 7 个真实运行、9 个会话：路径失败、预算、交付格式与跨运行账本问题 |
| [`docs/05-m2-backlog.md`](docs/05-m2-backlog.md) | M2 状态 | M2 做了什么、哪些明确不做、回归命令 |
| [`docs/01-research.md`](docs/01-research.md) | 背景研究 | omo 的 `ulw-research` / `mass-ulw`、Issue #10049、DSH 能力约束 |
| [`docs/02-requirements.md`](docs/02-requirements.md) | 历史 v0.1 | 最初的目标、功能需求、输出契约 |
| [`docs/03-design-draft.md`](docs/03-design-draft.md) | 历史 v0.1 | 最初的脚本骨架、prompt 契约、里程碑 |

## 研究材料在哪

- omo 源码快照：`clones/oh-my-openagent-src/`（`dev` 分支 2026-11-06 快照，含完整 skills）
- 更新方式：`clones/oh-my-openagent-dev.tar.gz` 已存在；如需最新 `dev`，在可联网环境执行 `git clone --depth 1 -b dev https://github.com/code-yeongyu/oh-my-openagent`（当前沙箱直连网络受限，本次未重新 clone）
- `ulw-research`：`packages/omo-senpi/skills/ulw-research/`
- `mass-ulw`：`packages/omo-senpi/skills/mass-ulw/`
- 最小 deep research 参考实现：`clones/deep-research/`（dzhng/deep-research，MIT）

## 回归与实跑验收

运行 `node "<技能绝对路径>/scripts/workflow.test.mjs"` 和 `node "<技能绝对路径>/scripts/validate-generic.test.mjs"`。本地覆盖项目定位、唯一运行目录、调度与预算、截止降级、交接路径宽容、profile 交接、通用交付校验和移动运行目录后复验。

真实 DSH 验收用两类题，按 [最终报告验收](references/report-gates.md) 检查正文和证据。

- 「黄仁勋风波与猎巫行动」复测辞任与罢免的措辞区别、匿名指控、动机归因和未决说明。
- 多来源技术选型题复测版本差异、互相冲突的证据和各选项适用条件。

## v0.1 历史验收

**Spike-001（2026-11-12）**：2 轴 × 3 阶段、7 agents、23 分钟；6/6 handoff 落盘，但 expand 结构化返回 0/2、首启缺 `args` 报 TypeError、超时。修订了 stage 信封、`args` 校验、`phase()` 与 8KB 上限。

**Spike-002（2026-11-13）**：同一题目重跑，**全部通过**——6/6 信封 `ok:true`、handoff 4.7—6.1KB、12.5 分钟、report 110 行 / 7 个来源、claim graph 18 条。Timeline 直接证明 per-angle 无 barrier：下一阶段在自己上游结束的同一毫秒启动。

**M1 smoke（2026-11-13）**：用正式 `scripts/run.workflow.js` 跑 2 轴 + 1 波，9 agents、22.7 分钟；发现两个 bug——harvest 正文缺 `## Leads` 导致 expand 反推、wave prompt 缺 SCOPE 导致根目录出现 `probe-token/`。已修：所有 prompt 加 `## Leads` 与写范围；检索预算收紧。

**Benchmark A（2026-11-13）**：晓辉博士跨平台收集，6 轴 + 1 波、23 agents、**20.5 分钟**；report 15.9KB、62 条 claim、53 条来源、33 个独立域名。报告层通过（10 条主张覆盖约 6/10、7 条 refuted 被纠错、3 条 unresolved 明确标出）；清单层未达「293 条」基线——X 20/177、B 站 38/146、小红书 0/288，全部因登录墙。结论：v0.1 是「研究报告生成器」，不是「全量清单器」。

- 完整结果：`.probes/ultra-research/spike-001/RESULTS.md`、`spike-002/RESULTS.md`、`benchmark-a/EVAL.md`
