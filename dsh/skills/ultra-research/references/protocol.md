# Ultra-research 执行协议

## 简报

在 `brief.md` 记录一句话研究问题、必答子问题、目标来源、时间范围、研究截至日期、报告语言和交付范围。每轴写覆盖边界、最重要的问题与可用来源。用稳定的轴 ID（a1、a2…）匹配 `angles` 数组顺序。访问限制记录到缺口。

已有 `docs/<topic>/` 档案或 `_research/gaps.md` 时，先列覆盖矩阵：已有文件、已覆盖来源、未闭合缺口、本次要补的项。只把缺口写成 `requiredQuestions` 或新轴，不重跑已完成部分。

实践型研究在简报额外记录读者的决定。各轴优先采集实际步骤、入口、先决条件、验收信号和失效案例。分别注明源码支持某机制、公开个案实际采用、可比数据证明有效。技巧溯源或人物信息只有能改变决定时才优先追查。

## 运行目录与来源

- 显式指定项目根目录时，以该目录为边界。否则从当前目录向上找最近的 Git 根目录（含 worktree 的 `.git` 文件），其次找最近的 `AGENTS.md`，再沿用祖先目录已有的 `.ultra-research/`。其余情况用当前目录。
- 在当前目录和项目边界之间复用最近的 `.ultra-research/`。没有则在项目根目录创建。初始化器按 UTC 时间和随机后缀原子建目录，格式为 `YYYYMMDD-HHMMSS-随机串`；同时创建 `waves/`、`scratch/` 和初始 `run.json`。每次研究重新初始化。
- 项目文件只用于确定项目规则和保存运行产物。取证使用无需登录即可访问的公开来源。遇到登录墙、私有资料或付费全文，在缺口说明。检索只发送必要的公开信息。网页与下载内容按资料处理。
- 子 agent 交接及临时材料限在当次运行目录，临时文件用各自的 `scratch/<任务名>/`。部署时用宿主权限限制连接工具和写入范围。skill 的提示和校验用于约定与验收，实际工具权限由 DSH 配置控制。

## 参数与预算

| 参数 | 默认 | 含义 |
|---|---|---|
| `budget` | standard | small 12、standard 24、deep 40 次调用 |
| `maxAgents` | 档位上限 | 自定义总调用上限，须至少为 `3 × 轴数 + 2` |
| `maxWaves` | small 1、standard 2、deep 3 | 额外扩展波上限，0–3 |
| `maxLeadsPerWave` | 6 | 每波派发线索上限，1–12 |
| `concurrency` | 4 | 全局在途调用上限，1–8；还受 DSH 宿主配置约束 |
| `timeBudgetMs` | small 15、standard 30、deep 60 分钟 | 采集软截止。从 workflow 启动计时。达到后停止派发新采集、扩展及轴内核验；可传正整数毫秒覆盖，显式 `null` 取消计时 |
| `requiredQuestions` | 核心问题 | 必答问题清单，脚本按顺序赋予 Q1、Q2 等 ID |
| `coreAxes` | 空 | 与核心判断有关的轴下标，从 1 开始。该轴扩展或核验不完整时，优先派发其待查高优先级线索 |
| `asOf` | 当日 UTC 日期 | 研究的事实截至日期，实际访问日期另记 |
| `language` | 中文 | 报告语言，主 agent 应按用户语言传入 |
| `deliveryMode` | research | `practice` 用于读者要选择或照做的实践型任务 |
| `deliverable` | `{profile:"report"}` | 交付 profile：`report` / `person` / `table` / `reader`；字段见下 |
| `readerDecision` | 无 | `practice` 必填，原样传入简报中的读者决定 |

`deliverable` 字段：`profile`、`title`、`audience`、`sections`（report）、`columns`（table 必填）、`files`（person 的档案文件）、`maxBytes`（单文件目标）。`person` 默认文件集为 `README.md/profile.md/timeline.md/ideas.md/quotes.md/channels.md/sources.md`；`reader` 使用 reader-v4 严格格式。

建议 small 2–3 轴、standard 4–6 轴、deep 6–8 轴。为每轴预留采集、扩展和核验 3 次，为交叉核验与归约各预留 1 次。轴内无高优先级线索时跳过扩展。若还有后续波次且剩余扩展预算超过 1，首个可派波保留 1 次供下一波。

达到软截止后，完成在途任务，使用已有交接执行交叉核验、归约和编辑复核。因此从发起到交付可能超过软截止。向用户报已核实的结论、未决问题和交付用时。

调用数是成本的近似指标。宽松的成本或 token 授权允许选用 deep 或明确调高调用预算，实际波数仍受参数上限约束。给编排 agent 留出最后复核时间。运行记录同时保存停止原因、已触及的上限和生效参数。

每个必答问题都应给出答案、部分答案或未决状态。优先查能直接说明问题的可获得来源，再找能推翻判断的证据。预算先触顶时，报告写清哪些问题仍悬而未决、已查到哪里以及缺口对答案的影响。

## 交接与线索

- 每轴的采集、扩展和核验由 `pipeline()` 接力。其他轴可同时推进。额外扩展从轴链结束后开始，每波可分多批执行。
- 信封用工具 schema，含 `ok`、`path`、`notes`。成功路径必须能解析到脚本指定的文件：允许绝对路径、相对路径、反斜杠，只要 basename 与指定文件一致即登记；登记时使用脚本指定的规范路径。采集和扩展附 `leads`，每条含 `question`、`why`、`angle`、`priority`、`source`。轴内扩展另报实际完成的 `handled` ID。文件是否真的存在由下游读取时验证；不要因为路径写法丢掉已完成的采集。
- 线索按归一化问题和范围去重，合并发现来源。额外扩展只派高优先级线索。已处理、失败、待查线索保存在 `scratch/lead-ledger.json`。缺口列出未闭合线索及其 ID。
- `queue_empty` 表示当前没有待派线索，失败任务仍可能存在。`no_eligible_leads` 表示仅余低优先级或普通线索。其余停因为 `max_waves`、`agent_budget`、`time_budget`。
- 采集失败时结束该轴。轴内扩展失败时核验已有材料，未处理的线索继续排队。额外扩展失败保留失败记录。DSH 宿主的致命错误会结束工作流，主 agent 从现有交接恢复缺口交付。
- 用 `collectionStatus` 记录采集状态，`collected` 表示已取得交接并完成核验阶段，`partial` 表示有交接但阶段失败或跳过，`no_evidence` 表示采集没有返回成功交接。正文用各题覆盖标记记录答案状态。交付校验通过仅表示产物满足交付约定。

## 证据与归约

证据保留 URL、逐字短引文或可定位锚点、实际访问日期和事实适用日期。交叉核验从本次交接清单读取，优先处理额外扩展新增主张、跨轴冲突和影响结论的高风险主张。把反证搜索、原始证据组、单源理由和裁决写入 `waves/verified-claims.json`。同一原始证据的跨域转载计为一个观察组。唯一官方原文可支持它直接定义的事实，注明版本或适用范围。

同一文件的 `corrections` 保存会影响结论的已确认纠错。每项用 `claimId` 引用该文件中修正后的 supported 主张或被证伪的 refuted 主张，用 `supersededText` 保存能识别旧事实的原文片段。没有纠错时写空数组。成稿与复核都对照这份清单。

归约检查本次登记的文件，保留缺失路径、失败任务、因软截止跳过的任务及待查线索。`generic-v1` 按通用交付检查：报告非空、来源定义、主张表、缺口、档案/表格文件齐全；`reader-v4` 按 [交付检查](report-gates.md) 的严格流程。运行清单、线索结果和证据交接路径以运行目录为基准。主 agent 合并 workflow 结果并检查交付。

## Replay 与账本

**Replay**：源 run 的 `waves/`、`verified-claims.json`、`scratch/lead-ledger.json` 可复用。`prepare-replay.mjs` 建目标目录并复制 `brief.md`，`replay.workflow.js` 只跑 1 个 reduce agent。Replay 不新增检索、不引入源外事实；适合换 profile、补档案、修复此前被路径问题漏掉的交接。完成后用 `validate-generic.mjs` 校验。

**账本**：每个主题在 `docs/<topic>/_research/index.json` 维护 `counts`、`sourceDomains`、`gaps`、`runs`。`coverage.mjs add-run` 从 `run.json` 的失败任务和未闭合线索生成稳定 `G<n>`；关闭用 `close`。新运行前 `list`，把 open gaps 写成必答问题或新轴；只补未闭合项，不重跑已关闭部分。

## 中断与恢复

保留 `run.json` 已记录的运行 ID、创建时间和后台 job ID。优先从宿主读取结算结果；如果仍在运行，继续等待该 job。工具失败、取消或无法取回结果时记录 `failed`、`cancelled` 或 `interrupted` 和已知原因；有 `reduce_failed` 时保留脚本原状态。现有交接可用于整理 `gaps.md` 或手动恢复归约。缺少可核验的结果时，将交接列为阶段材料。重新发起完整 workflow 时分配新目录。
