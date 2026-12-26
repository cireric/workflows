# dsh-todo-context 需求规格说明书（SRS）

## 1. 定位与规范性用语

`dsh-todo-context` 是宿主 `@deepseek-ai/dsh-tool-todo` 的模型侧补全与增强层：围绕宿主 `todo_write` 提供纪律契约、当前清单回注、stale 提醒，以及显式 opt-in 的写入校验与收尾守卫。

它不新增第二个 Todo 工具，不替代 `todo_write`，不修改宿主 To-dos 的数据模型、工具 schema、工具 description、事件格式或预设配置。

本文件是需求与验收的唯一规范源；`README.md` / `PLAN.md` 只是说明与计划材料，验收前必须与本文件一致。

`MUST` / `MUST NOT` / `SHOULD` 按 RFC 2119 解释；FR/NFR 小节标题或条目给出的级别适用于该条。全文的"显示/出现"均指模型实际收到的请求输入。

## 2. 问题与目标

### 2.1 宿主事实

- `todo_write` 以整表替换方式写入 `todos`，每个 `TodoItem` 只有 `content` 和 `status`（`pending` / `in_progress` / `completed`）；条目用 `content` 识别，无 id、优先级或依赖。
- `allowParallelInProgress` 是部署级配置，决定工具 description 中的 active-status 规则：`true` 时允许多个 `in_progress`，`false` 时最多一个。宿主随附的启用 Todo 的 preset 均使用并行策略；Minimal 无 `todo_write`。
- 宿主实际校验只有：`content` 非空且唯一、`status` 合法；`allowParallelInProgress: false` 时 `in_progress` 不超过一个。宿主不规定状态转移、完成次数、完成证据或 `completed` 的不可变性。
- `todo/write` 是 log-only 事件，不是 SurfaceEventType；`todos` projection 在 `turn/start` 清空、`turn/end` 保留供 UI 展示；`todo_write` 的成功结果只返回三个计数，不返回完整清单。
- 宿主对未声明 `isConcurrencySafe` 的工具按 exclusive 顺序调度；`todo_write` 未声明并发安全，因此同一批中的多次调用不会并发读取同一份上一清单。宿主若改变该调度语义，审计的并发假设必须重新评估。
- 宿主的 runtime-context 提供商在请求刷新路径（`refreshContext`）中不含当前 step 的 `toolStep`；`todo:contract` 的 assembly 路径包含 `toolStep`。在 PTC 根注册表下，`ctx.tools.get()` 与 `toolStep.declarations` 仅暴露 `run_code`，不暴露程序内 binding（`todo_write`），但 `tools:sdk` section（order 5000）在 `system-prompt/assemble` waterfall 前渲染完成，且 `tools/pre-execute` 的 `exec.definition` 经宿主 step 级校验与绑定。
- 宿主 `@deepseek-ai/dsh-tool-todo` 提供默认关闭的内置 `config.reminder`（`enabled: false`，`intervalSteps: 64`）；随附 preset 均未启用。启用本插件时须保持宿主内置 `reminder.enabled` 为 `false`，避免 stale 提醒双发。

### 2.2 要解决的问题

1. **状态不完整**：模型在写入后只能从工具结果看到计数，看不到完整清单；长 turn 或压缩后容易丢失"当前计划"。
2. **流程不被遵守**：模型可能在工作完成后一次性把多个子项标为 `completed`，也可能在结束 turn 时遗留 `in_progress` 或 `pending` 项；仅靠最初的工具 description 不足以维持纪律。
3. **提醒会静默失效**：依赖 runtime-context 去重的提醒必须实际改变文本，且必须在真实 AgentLoop 的刷新路径上可见，而不是只在单元测试的伪造上下文中可见。
4. **增强与宿主语义冲突**：插件新增的纪律若直接变成拒绝或 steer，会改变宿主原本接受的 `todo_write` 行为；必须区分"模型侧增强"与"显式 opt-in 的额外约束"。

### 2.3 目标结果

- To-dos 成为模型可信的进度账本：完成项有验证证据，进行中项对应真实工作，未完成项如实保留并说明。
- 每次被接受的 `todo_write` 后，模型能在后续请求中看到完整、最新、未被篡改的清单。
- 宿主原生配置、工具语义、事件与 UI 行为在默认模式下保持不变；额外约束只在显式开启时生效，并且不伪装成宿主语义。
- 实现保持最小必要：没有无消费者的状态、字段和分支，没有重复的规则事实源。

## 3. 硬约束

- **C1 宿主权威**：不得修改 `@deepseek-ai/dsh-tool-todo` 或 DSH 宿主源码；不得覆盖宿主 preset、`allowParallelInProgress`、工具 schema/description 或 `todos` 事件格式。只使用宿主公开扩展点。
- **C2 默认非侵入**：默认配置只允许通过 system prompt section 与 runtime context 增加模型可见信息；不得拒绝宿主原本接受的 `todo_write`，不得注入 user-role steering 消息。
- **C3 模式一致**：插件生成的契约、stale 文案与默认判定必须与当前 step 可见的宿主 `todo_write` active-status 语义一致；唯一例外是显式 `single-active` 策略（见 §4.0、FR-4、§8）。无法可靠识别、工具不可用或语义冲突时，安全退避并按 FR-7 记录一次性诊断，不得靠单个英文词猜测；工具按部署正常缺省（hidden，例如 Minimal）不记诊断。
- **C4 单一事实源**：插件状态必须能由 session 事件重建；不得维护与宿主事件冲突的第二套事实。规则文本、audit code、拒绝文案、合法示例由附录 A 的同一规则表派生，不手工维护多份。
- **C5 生命周期干净**：所有注册通过 `ctx` 完成，卸载后恢复宿主原行为；状态按 session 隔离，`turn/start` 按宿主语义复位。
- **C6 证据边界**：插件不能自动验证"完成证据"。证据要求是模型契约的一部分，不得宣称机器已证实完成项为真。

## 4. 功能需求

### 4.0 策略、可见性与输出矩阵（MUST）

本节定义 FR-1 至 FR-5 共享的解析与输出规则，各条不再重复。

**工具状态**

- 有当前 step 的 `toolStep` 时，优先以 `toolStep.declarations` 中名为 `todo_write` 的定义为准：拿到定义且 `description` 为字符串 → `visible`；读取抛错或形态异常 → `unavailable`；未直接声明时在 Native 根下为 `hidden`。
- 在 PTC 根下（`toolStep` 不直接声明 `todo_write` 且 `assembly.sections` 含非空 `tools:sdk`），在 `system-prompt/assemble` waterfall 中解析 `interface ToolArgsMap` 顶层（2 空格缩进）的 `todo_write:` 成员及其 JSDoc：`visible`（含提取并反转义 `*\/` 的 `description`）/ 缺失 → `hidden` / 缺乏 `ToolArgsMap` → `unavailable`。
- `system-prompt/assemble` 将确定性 step 结果（`visible`/`hidden`）按 agent 隔离缓存，并在 `tools/change` 事件时清空；`refreshContext` 与 `agent/turn-stopping` 在缺 `toolStep` 时优先复用该缓存，仅在无缓存时才以 `ctx.tools.get('todo_write', agent)` 的 scope 可见定义近似（正常回退不记诊断）。
- `tools/pre-execute` 审计优先读宿主已按 step 校验并绑定的 `exec.definition`（兼容 Native 与 PTC 嵌套调用）；缺失时才回退 `exec.toolStep`；两者皆缺时按 `unavailable` 退避并记录 `D-TOOL`，不得使用 `ctx.tools.get` 兜底。
- 当前 step 的 `toolStep`（或 `system-prompt/assemble` 缓存）明确判定为 `hidden` 时，即使 `ctx.tools.get` 存在注册定义，也不输出契约、清单或 stale。

**description 分类**

- 规范化：去掉反引号、折叠空白、转小写。
- 只接受宿主明确的两个完整子句：`several only when work runs in parallel`（并行）与 `keep exactly one todo in_progress`（单活跃）。
- 两者恰有一个出现 → `parallel` 或 `single-active`；两者都出现或都不出现 → `unknown`（含冲突）。不得用单个英文词推断。

**策略与输出矩阵**

| `parallelPolicy` | 工具状态 | description 分类 | 解析模式 | `todo:contract` | `todo:current` | stale | audit / guard |
|---|---|---|---|---|---|---|---|
| `parallel-safe` | `visible` | `parallel` | `parallel-safe` | 并行契约 | 清单非空时显示 | 并行中性；有 `pending`/`in_progress` 且到边界 | 按 opt-in 的并行规则 |
| `parallel-safe` | `visible` | `single-active` | `single-active` | 单活跃契约 | 清单非空时显示 | 单活跃；有 `pending`/`in_progress` 且到边界 | 按 opt-in 的单活跃规则 |
| `parallel-safe` | `visible` | `unknown` | `off`（退避） | 不出现 | 清单非空时显示 | 不出现 | 关闭 |
| `parallel-safe` | `hidden` / `unavailable` | — | `off`（退避） | 不出现 | 不出现 | 不出现 | 关闭 |
| `single-active` | `visible` | 任意 | `single-active`（强制） | 单活跃契约 | 清单非空时显示 | 单活跃；有 `pending`/`in_progress` 且到边界 | 按 opt-in 的单活跃规则 |
| `single-active` | `hidden` / `unavailable` | — | `off`（退避） | 不出现 | 不出现 | 不出现 | 关闭 |
| `off` | `visible` | 任意 | `off` | 不出现 | 清单非空时显示 | 不出现 | 关闭 |
| `off` | `hidden` / `unavailable` | — | `off` | 不出现 | 不出现 | 不出现 | 关闭 |

说明：

- 显示 `todo:current` 的文本构成见 FR-2；清单为空（0 条）时不贡献文本，全部 `completed` 时仍显示清单但不显示 stale。
- `single-active` 是 C3 语义一致约束的唯一例外：宿主 description 明确为并行时，插件仍按单活跃输出契约、stale、审计与守卫，并记录一次冲突诊断（D-DESC，见 FR-7）；该代价在 §8 说明。此时不需要为"description 未知"记诊断；只有明确识别为并行子句才记冲突诊断。
- 诊断按 FR-7 的 D-DESC / D-TOOL 处理；`hidden` 与 `off` 不记模式诊断。

### FR-1 模型纪律契约（MUST）

- 仅当 §4.0 的解析模式为 `single-active` 或 `parallel-safe` 时贡献 `todo:contract` section；工具不可见/不可用、`parallel-safe` 下 description `unknown`、或策略为 `off` 时不出现。
- 文本必须与当前解析模式一致：`single-active` 包含单活跃规则；`parallel-safe` 包含并行规则（并行活跃仅限正在执行或验证的任务，验证通过后的下一次写入及时关闭已完成项）。
- 文案由附录 A 规则表唯一派生：必须包含该策略全部适用行的标准文案，且不得包含仅适用于另一策略的文案。规则表覆盖：未验证不得标 `completed`；不得以"清理列表"为由批量虚标完成；只能由对应策略允许的条目进入 `completed`；`completed` 不可改写或删除；允许新增 `pending` 并调整未完成项；结束时如实命名未完成项。
- 提供一条与 `todo_write` 入参 schema 同形的完整入参字面示例（`{"todos":[...]}`），必须能被 JSON 解析，且能通过**对应策略**的插件 audit。
- 契约不得把插件独有规则表述为宿主强制规则；它首先是模型纪律，只有显式启用 `audit` 等 enforcement 时才成为拒绝依据。完成证据不由插件机器验证（C6）。
- 契约措辞须与宿主当前模式规则（例如 Plan Mode）兼容，不得催促模型在规划阶段创建 todo。

### FR-2 当前清单回注（MUST）

- `todo_write` 被宿主接受后，插件必须在后续请求的 runtime context 中回显：计数、编号完整清单、状态、当前 `in_progress`、当前 turn 内单调递增的上下文版本号（`writeSeq`；每次被接受的写入都递增，包括 no-op）。
- 可见性、模式与输出条件按 §4.0；清单为空时 `todo:current` 不贡献文本。
- 状态变化必须能在真实 AgentLoop 的 runtime-context 刷新路径中出现，不得依赖只存在于初始 assembly 的上下文入参。刷新路径先用当前 `toolStep`，缺失时优先复用 `system-prompt/assemble` 缓存的 step 级结果（覆盖 PTC 与 step 级隐藏），无缓存时才用 `ctx.tools.get('todo_write', agent)` 的 scope 可见注册定义近似；两者都不可用才按工具不可用退避（不出现清单与 stale）。正常刷新路径缺 `toolStep` 但通过缓存或兜底解析成功，不得记为诊断；`tools/pre-execute` 审计不得使用 `ctx.tools.get` 兜底。
- 被拒绝的写入、被宿主校验驳回的写入不得改变回注文本和插件状态。
- 回注的 `content` 必须单行化、去除控制字符、JSON 引号包裹并截断，确保不能凭空伪造清单项或规则行。规范清洗顺序：换行/U+2028/U+2029 转空格 → 去除其余控制字符 → 截断到最多 80 个 UTF-16 码元（超出加 `…`）→ JSON 引号包裹。清单回注与拒绝原因必须共用同一渲染函数。
- 默认遵循宿主 `includeRuntimeContext` 开关：不写死 `required: true`，也不新增强制保留该 context 的配置项；宿主关闭可选 runtime context 时，清单回注与 stale 一并不可见。

### FR-3 stale 提醒（MUST）

- 距最近一次被接受的 `todo_write` 达到 `staleAfterSteps`（默认 10）个 step 后，提醒必须出现在模型实际收到的 runtime context 中；此后每过一个边界（10/20/30…）文本必须变化，使 runtime-context 去重无法永久压掉提醒。
- stale 只在 §4.0 解析模式为 `single-active`/`parallel-safe`、工具可见、且清单至少有 `pending` 或 `in_progress` 条目时显示；清单为空或全部 `completed` 时不显示。
- stale 提醒只伴随清单回注出现，不单独 `agent.steer`；任何被接受的 `todo_write`（包括 no-op）必须重置计数。
- 并行安全模式的 stale 文案对 `in_progress` 的个数保持中性；单活跃模式按单活跃语义措辞。两种文案均不得与当前模式的规则冲突。
- 长 turn 下不得在阈值后永久静默。不新增上限/退避配置：每个 `staleAfterSteps` 边界最多新增一条文本变化的 snapshot，频率由 `staleAfterSteps` 控制、每条长度由当时清单决定；该成本事实必须写入文档。

### FR-4 写入前审计（opt-in，MUST when enabled）

- 通过 `tools/pre-execute` 在 `todo_write` 工具执行前审计；默认 `audit: false`。仅当 §4.0 解析模式为 `single-active`/`parallel-safe` 且 `audit: true` 时生效。拒绝必须返回宿主可识别的 deny 结果（`kind: 'deny'`）与 reason 文本，不执行工具、不追加 `todo/write`、不更新插件状态。
- 拒绝原因必须包含：违反的 code、条目数量与内容、当前清单、一条可直接作为下一次 `todo_write` 入参（完整入参形态 `{"todos":[...]}`）且能被当前策略接受的合法写入，以及"本次写入未生效"的明确说明。引用的内容使用 FR-2 的同一清洗/截断渲染函数。
- 规则按策略声明并测试：
  - 单活跃策略：H1（一次最多完成一个）、H2（只能由 `in_progress` 完成）、H3（最多一个 `in_progress`）、H4（`completed` 不可变）、H5（首次写入不含 `completed`）、结构错误；
  - 并行安全策略：不得偷偷套用单活跃 H1/H3；保留 H2/H4/H5 与结构错误；不额外限制"批量完成"（一次写入允许多个已完成项），不得未声明地新增批量完成限制；需要强制 H1/H3 时只能改用显式 `single-active` 策略；
  - 显式 `single-active` 强制策略若与宿主并行 description 冲突，必须在文档和诊断（D-DESC）中说明代价；其审计按单活跃规则执行。
- `content` 身份按宿主规范化后的 `content.trim()` 比较；空内容/重复内容由宿主校验负责。
- 多个违规同时出现时按固定优先级报告主 code，并在详情中完整列出所有违规；同一输入重复审计必须得到相同结果。优先级固定为：H5 → H1 → H2 → H3 → H4 → STRUCTURE。某策略不适用的规则跳过。
- 状态读取失败必须让本次调用失败（异常传出），不得静默绕过审计，不得放行，也不得伪造结构化 deny。

### FR-5 收尾守卫（opt-in，MUST when enabled）

- 默认 `guard: false`。启用后通过宿主 `agent/turn-stopping` 在 turn 即将结束时检查：当 §4.0 的解析模式为 `single-active` 或 `parallel-safe` 且仍存在 `in_progress` 条目时，调用 `agent.steer`（不再要求 `parallel-safe` 必须达到 stale 阈值，以便同样拦住刚刚启动就被外部阻塞的条目）；不得直接改写清单或伪造完成。
- `parallel-safe` 的守卫文案须提示：已验证项标 `completed`，已停止或被阻塞项退回 `pending`，仅对仍在后台运行的工作保留 `in_progress`；若同时达到 stale 边界，一并带出 stale 步数分档提示。`single-active` 的守卫文案须消除“保留 `in_progress`”与“不得带 `in_progress` 结束”的自相矛盾，统一要求未验证/被阻塞项退回 `pending`。
- 每 turn 最多触发一次；模型忽略 steer 时不得循环重试。`turn/start` 复位触发标记。仅有 `pending` 条目不触发 steer，按契约要求在最终回答中点名。
- steer 消息必须带可识别的插件 source；`guard` 的投递必须通过真实 `agent/inbox/spliced` 观察并置位触发标记；`turn/start` 复位。
- 不因纯 stale 提醒额外 steer；stale 与守卫是两个独立能力。

### FR-6 状态、隔离与恢复（MUST）

- 每个 session 独立的投影状态，字段为：最近被接受的 `todos`、`stepsSinceWrite`、`guardFired`、`writeSeq`。
- `todo/write` 只有在宿主成功接受后才会被 fold：更新 `todos`、`stepsSinceWrite` 归零、`writeSeq` 递增；`step/start` 递增 stale 计数；`turn/start` 清空 todos 与全部派生状态；`turn/end` 与宿主 `todos` 一致地保留到下一 turn 开始。
- `guardFired` 仅在观察到带插件 guard source 的 `agent/inbox/spliced` 插入时置为 true。
- 状态语义变化时必须递增 `stateVersion`；当前 `stateVersion` 为 5。
- 同版本但结构非法的持久化 state：`parse` 必须按 FR-7 D-STATE 记录一次诊断并**抛出 `Error`**（匹配宿主 `ZodType.parse` 契约），以便 `SessionProjectionCache.hydratePrepared` 丢弃损坏的缓存行并从 `seq 0` 全量重放 session 事件重建真实状态（而非静默以空状态充当 `row.seq` 基线导致 `0..row.seq` 历史丢失）；实时模型请求不得因此中断。
- 旧版本的持久化缓存行由宿主投影机制丢弃并从 `init` 起重放 session 事件重建：插件不读取该旧行，不承诺"读回空状态 + 诊断"，也不得因此修改宿主。
- 不得持久化没有运行时消费者的字段：`lastWriteAudit` 及其单活跃/并行两套违规视图必须移除，fold 不再为此执行两套 audit；审计结论只存在于拒绝时的 reason。需要审计轨迹时先定义消费者再保留。

### FR-7 配置与诊断（MUST）

- 配置在加载时校验：`staleAfterSteps` 为 ≥1 的整数；`parallelPolicy` 只接受 `parallel-safe` / `single-active` / `off`；`audit` / `guard` 为布尔。schema 默认值见 §8。
- 已移除的键（如 `maxStaleReminders`）与已移除的 `parallelPolicy: auto` 在**导出的 `Config` 校验边界**（`Config(raw)` 与 `Config['~standard'].validate(raw)`，即 Cordis Loader 在调用 `apply()` 之前执行的校验）以及 `apply(ctx, config)` 中都必须给出迁移错误：键/值要出现在错误消息中，`auto` 的错误指向 `parallel-safe`。未知键（含拼错的 `audit`/`guard`）也必须在同一校验边界报错并列出键名，不得静默回退默认值或被 Schema 透传/剥离。
- 诊断按具体 reason 在插件实例内去重（不按 session）；reason 包含具体条件/细节（未识别 description 的原文计入 reason）。诊断通道优先 `ctx.logger.warn`，缺失时 `console.warn`；文本以 `dsh-todo-context:` 开头。
- 诊断类型如下：

| ID | 触发条件 | 行为 | 诊断与去重 |
|---|---|---|---|
| D-CONFIG | 配置不满足校验（含未知键、已移除键、`parallelPolicy: auto`） | 加载失败，不启动插件 | 抛出错误，消息指明键/值与迁移目标；不是运行时诊断 |
| D-STATE | 同版本持久化 state 结构非法 | `parse` 记录诊断并抛出 `Error`，交由宿主缓存层丢弃损坏行并从 `seq 0` 全量重放重建 | 每具体 reason 在插件实例内一次；不得中断实时模型请求 |
| D-TOOL | 工具定义读取/形态异常（`unavailable`，策略非 `off`） | 按 §4.0 退避 | 每具体 reason 在插件实例内一次；`hidden`、正常刷新兜底成功不记 |
| D-DESC | 非强制策略下 description 未知/冲突；或显式 `single-active` 遇到明确并行 description | §4.0 退避或强制单活跃 | 每具体 reason 在插件实例内一次 |
| D-REQ | `todo:contract`、`todo:current`、`agent/turn-stopping`（含 `agent.steer`）等请求/边界路径上的插件内部异常 | 宿主执行继续，该次贡献安全省略 | 至少记录一次（每具体 reason 一次）；禁止空 `catch` 静默吞掉 |

- 上述路径上的插件内部异常不得打断宿主请求或 turn，但必须按 D-REQ 被记录，不得静默吞掉。

## 5. 最小必要与非功能约束

- **NFR-1 无死重（MUST）**：每个配置项、状态字段、导出函数和策略分支必须有运行时消费者或测试消费者，或明确标注为兼容用途并给出退出计划；测试 seam 导出必须在测试中被消费并标注，不得作为公开 API 承诺；没有消费者的字段、导出或分支必须删除。不得为同一事实保留两套无消费者的审计视图或双份规则文本。
- **NFR-2 单一规则源（MUST）**：audit code、契约文本、拒绝文案、合法示例由附录 A 的同一规则表派生；契约示例与拒绝原因的合法下一写共用同一渲染、统一为完整入参形态 `{"todos":[...]}`；新增/修改规则只需改一处，并通过测试保证覆盖完整。
- **NFR-3 上下文成本（MUST）**：runtime context 只在可见信息变化时改变；每个 step 不得重复注入相同内容。stale 提醒不新增上限/退避配置：每个 `staleAfterSteps` 边界最多新增一条文本变化的 snapshot，频率由 `staleAfterSteps` 控制、每条长度由当时清单决定；该成本事实写入文档。
- **NFR-4 宿主版本韧性（MUST/SHOULD）**：对宿主 description 的识别使用规范化完整子句，不依赖单个关键词；未知时安全退避（MUST）。若宿主将来提供公开的并行策略能力，优先改用公开能力（SHOULD）；若宿主引入 step 级条件可见性，refresh 路径的 scope 近似必须改用宿主的 step 能力或退避（MUST）。
- **NFR-5 测试覆盖真实路径（MUST）**：除纯函数单元测试外，必须有真实 AgentLoop + 真实 `dsh-tool-todo` 集成测试，覆盖 Native 与 PTC 根注册表、`allowParallelInProgress` 为 true/false、Minimal 无工具、PTC `tools.restrict({ deny })`、runtime-context 刷新路径下的 stale、opt-in 审计拒绝、guard 的 `turn-stopping` → `agent/inbox/spliced` 投递与不重复、卸载 retirement 恢复，以及随附 preset 未启用宿主内置 `reminder`。测试不能只靠手工构造上下文而漏掉宿主真实刷新路径。目标验收环境中集成测试必须实际执行且 0 skipped；skip 只允许用于本地开发环境，不得计入验收证据。

## 6. 非目标

- 不修改 DSH 宿主、`dsh-tool-todo`、任何交付 preset 或 `allowParallelInProgress`。
- 不新增模型工具、命令、服务、UI、协议或 session 事件类型。
- 不做跨 turn 的 Todo 持久化，不替换 goal/plan，不做依赖图、优先级、排期或自动任务拆分。
- 不自动判断完成证据，不自动修复模型清单，不把未验证项自动标完成。
- 不默认拒绝宿主原本接受的写入，不默认注入 steer 消息；不把插件约束包装成宿主原生规则。
- 不新增限制批量完成的并行策略，不新增强制保留 runtime context 的配置项。

## 7. 验收标准

- **AC-1 宿主矩阵与降级**：`allowParallelInProgress: true`（并行 description）+ 默认 `parallel-safe` 时出现并行契约与中性 stale（Native 与 PTC 根均成立）；`false` 时出现单活跃契约；Minimal、PTC `restrict({ deny: ['todo_write'] })` 或工具 hidden/unavailable 时契约不出现、`todo:current` 与 stale 不出现。`parallel-safe` 下 visible + description unknown/冲突：只显示 `todo:current` 清单，无契约/stale/audit/guard，记一次 D-DESC。`off` 下 visible：只显示 `todo:current` 清单，无其他输出。显式 `single-active` + 宿主并行 description：单活跃契约/stale/审计/守卫，记一次冲突 D-DESC（C3 例外）。刷新路径缺 `toolStep` 时优先复用 `system-prompt/assemble` 缓存，无缓存时按 `ctx.tools.get` 解析，不丢清单/stale、不记误报；step `toolStep`（或缓存）判定 `hidden` 时不输出任何贡献（即使 `ctx.tools.get` 存在）。随附 preset 均不启用宿主内置 `tool-todo.reminder`。
- **AC-2 清单回注**：接受一次 `todo_write` 后，下一次真实请求包含完整清单、计数、当前 `in_progress` 和递增 `writeSeq`；拒绝或宿主驳回的写入不改变文本与状态；相同清单 no-op 写入仍产生新的 `writeSeq`；空清单不输出文本；宿主关闭 `includeRuntimeContext` 时 `todo:current` 不出现。
- **AC-3 stale 真实可见**：在宿主默认 `includeRuntimeContext: true` 下，`staleAfterSteps: N` 与真实 AgentLoop（Native 与 PTC）中经过 N 个 step 未写入后，请求消息出现 stale 文本，2N 时文本再次变化，接受写入后消失；无 `pending`/`in_progress` 时不出现；该测试不得依赖手工构造的 `toolStep` 上下文；刷新路径缺 `toolStep` 但工具可见时 stale 仍出现，且不产生误报诊断。
- **AC-4 默认非侵入**：默认配置下宿主原本接受的 `todo_write` 全部放行，无额外 user-role steer；卸载插件后宿主行为恢复。
- **AC-5 审计**：启用 `audit` 后，每个规则 code 都有拒绝文案和合法下一写；拒绝不产生 `todo/write`，状态逐字节不变；并行模式不得套用单活跃 H1/H3，也不得悄悄新增未声明的批量完成限制；合法下一写为完整 `{"todos":[...]}` 入参并可通过当前策略的 audit；拒绝原因按 H5→H1→H2→H3→H4→STRUCTURE 报告主 code 并列出全部违规；同一输入重复审计结果相同；状态读取失败使调用失败而不是放行或伪造 deny；显式 `single-active` 对并行宿主按单活跃审计。
- **AC-6 守卫**：启用 `guard` 后，单活跃模式（含显式 `single-active`）与并行安全模式在 turn 结束且仍有 `in_progress` 时均最多 steer 一次（不论是否已达 stale 阈值；并行安全模式在同时 stale 时附带 stale 步数提示）；模型忽略后同 turn 不重复 steer；只有 `pending` 不触发；隐藏/退避模式不触发；投递经真实 `agent/inbox/spliced` 观察；`turn/start` 复位。
- **AC-7 状态与恢复**：不同 session 的清单、stale 计数、守卫标记互不影响；`turn/start` 全量复位；同版本损坏 state 在 `parse` 抛出 `Error` 并告警（D-STATE），经宿主缓存层丢弃后从 `seq 0` 全量重放重建真实状态；旧版本缓存行由宿主丢弃并从 session 事件重放重建；投影可由事件重放重建；状态不含无消费者的 `lastWriteAudit`，`stateVersion` 为 5。
- **AC-8 配置与诊断**：非法配置、未知/拼错键在 `Config(raw)`、`Config['~standard'].validate(raw)` 与 `apply(ctx, config)` 加载边界均失败；已移除的键与 `parallelPolicy: auto` 给出迁移错误（后者指向 `parallel-safe`）；schema 默认值与部署配置一致；D-TOOL/D-DESC/D-STATE/D-REQ 按具体 reason 在插件实例内去重；hidden 与正常刷新兜底不产生误报诊断；`todo:contract` / `todo:current` / `agent/turn-stopping` 路径上的插件异常不打断宿主执行且至少记录一次（D-REQ），无空 `catch`。
- **AC-9 最小性复核**：删除或说明无消费者的状态/导出/策略分支；仅测试 seam 导出已被测试消费并标注；契约、审计与拒绝文案只由附录 A 一份规则源派生；README/PLAN 与实际默认配置及能力一致。
- **AC-10 规则源覆盖**：附录 A 的每个规则行都有对应测试断言；每种解析模式的契约包含其适用文案且不含另一策略专属文案；两种模式的契约示例均通过对应策略的 audit；拒绝文案与主 code 优先级来自同一规则表。

## 8. 默认值与关键取舍（推荐）

| 配置 | 默认 | 说明 |
|---|---:|---|
| `staleAfterSteps` | 10 | stale 阈值与分档步长（≥1 整数） |
| `parallelPolicy` | `parallel-safe` | 合法值：`parallel-safe` / `single-active` / `off`；`auto` 已移除并给出迁移错误 |
| `audit` | `false` | 拒绝宿主接受的写入属于额外约束，必须显式开启 |
| `guard` | `false` | steer 会向模型对话插入消息，必须显式开启 |

**核心取舍**：宿主在并行模式下允许一次写入完成多个此前为 `in_progress` 的条目，也不限制状态转移。因此，插件无法在"完全保留宿主并行语义"的同时禁止批量完成：

- 默认选择**非侵入增强**：只提供契约、完整清单回显、stale 提醒；这是本插件的主职责。
- `parallel-safe` 下启用 `audit` 也只保留 H2/H4/H5 与结构校验，不限制批量完成（H1）或并行活跃数（H3）；不存在"并行 + 限批量完成"的第五种策略。
- 若需要硬性强制 H1/H3（一次最多完成一个、最多一个 `in_progress`），唯一选项是显式 `single-active`；它会拒绝宿主原本接受的并行写入并与宿主并行 description 不一致，该代价必须在文档与一次性诊断中写明。这是 C3 语义一致约束的唯一例外。`guard` 只 steer，不拒绝写入。
- 不提供 `maxStaleReminders` 或新的 stale 上限/退避配置；stale 的上下文成本按 FR-3/NFR-3 的规则在文档说明。

## 9. 验证方式

- 纯函数测试：`auditTodoWrite`、状态 fold、stale 边界、规则表派生与优先级、契约文本、示例 audit、拒绝文案、清洗/截断、配置校验/迁移错误、诊断去重。
- 集成测试：真实 DSH AgentLoop + 真实 `dsh-tool-todo`，覆盖 AC-1 至 AC-8（含 refresh 路径 stale、guard 投递、卸载恢复）；`node --test tests/*.test.mjs`；目标验收环境 0 skipped。
- 回归验证：卸载插件后恢复正常宿主行为；当前部署配置与 `cordis.patch.yml` 一致；完整 shipped preset（含 PTC/OPS 组合）在环境允许时端到端验证。
- 验收前确认：`README.md` / `PLAN.md` 的默认值、`parallelPolicy` 合法值、状态字段与 `stateVersion` 和本文件一致。

## 附录 A（规范性）规则表与示例约束

本附录是规则文本、audit code、拒绝文案与示例的唯一来源。契约必须包含当前策略适用行的标准文案；不适用行不得出现在该策略的契约或 audit 中。示例使用完整 `todo_write` 入参对象 `{"todos":[...]}`，必须通过对应策略的 audit。

### A.1 可机器检查规则（audit）

| code | 适用策略 | 契约标准文案 | 拒绝标准文案 | 判定 |
|---|---|---|---|---|
| `H5_FIRST_WRITE_COMPLETED` | 单活跃、并行安全 | A first write cannot contain `completed`. | A first write cannot contain a completed item: a new turn starts from an empty list. | 前一清单为空时，本次写入不得含 `completed` |
| `H1_NEWLY_COMPLETED` | 仅单活跃 | At most one item may become `completed` per write. | Only one item may be newly completed per write. | 本次新增 `completed` 的条目数 ≤1 |
| `H2_COMPLETED_FROM_PENDING` | 单活跃、并行安全 | Only an item that was `in_progress` may become `completed`. | A newly completed item must have been in_progress in the previous list. | 新 `completed` 条目在前一清单中须为 `in_progress` |
| `H3_IN_PROGRESS_LIMIT` | 仅单活跃 | At most one item may be `in_progress` at a time. | At most one item may be in_progress at a time. | 本次写入中 `in_progress` 条目数 ≤1 |
| `H4_COMPLETED_IMMUTABLE` | 单活跃、并行安全 | Completed items are immutable: same content, same status. | A completed item is immutable: it must remain with the same content and status. | 前一清单中 `completed` 的条目必须仍存在且状态仍为 `completed` |
| `STRUCTURE_ERROR` | 单活跃、并行安全 | —（结构由工具 schema 与 audit 兜底） | The todos argument must be an array of {content, status} items with a valid status. | `todos` 为数组，每项为 `{content: string, status: valid}` |

- 主 code 报告优先级：`H5_FIRST_WRITE_COMPLETED` → `H1_NEWLY_COMPLETED` → `H2_COMPLETED_FROM_PENDING` → `H3_IN_PROGRESS_LIMIT` → `H4_COMPLETED_IMMUTABLE` → `STRUCTURE_ERROR`；不适用的行跳过，详情列出全部违规。
- 条目身份按宿主规范化后的 `content.trim()` 比较；重排合法。

### A.2 提示性规则（无 audit code，仅模型契约）

| 规则 | 单活跃契约文案 | 并行安全契约文案 |
|---|---|---|
| 未验证不得完成 | Mark an item `completed` only with verification evidence (command output, test result, diff, file:line); while still working on it, keep it `in_progress`, and if blocked or stopping for the turn without verification, return it to `pending` and state what is missing. | Mark an item `completed` only with verification evidence (command output, test result, diff, file:line); while still working on it, keep it `in_progress`, and if blocked or stopping for the turn without verification, return it to `pending` and state what is missing. |
| 不得以清理列表为由批量虚标完成 | Do not mark items `completed` in bulk just to clear the list; at most one item may become `completed` per write. | Do not mark items `completed` in bulk just to clear the list; one write may complete several items only when the same verification already proved them. |
| 并行活跃范围 | — | Several items may be `in_progress` at once only while those tasks are actively being worked on or verified; do not move a `pending` task to `in_progress` before you start it. |
| 下一次写及时关闭已验证项 | When an item has verification evidence, mark it `completed` in the next `todo_write`; do not keep verified items open just to batch them later. | When an item has verification evidence, mark it `completed` in the next `todo_write`; do not keep verified items open just to batch them later. |
| 新增与调整 | Add new items as `pending` at any time; reword or delete `pending` or `in_progress` items when scope changes. | Add new items as `pending` at any time; reword or delete `pending` or `in_progress` items when scope changes. |
| 结束时如实命名未完成项 | Before the final answer, re-read the list: no item may remain `in_progress`; return any blocked or unfinished item to `pending` and name every `pending` item you did not finish. | Before the final answer, re-read the list: unless a background task or subagent is still actively running, no item may remain `in_progress`; return any stopped or blocked item to `pending`, name any unfinished item, and do not claim it is done. |

### A.3 断言要求

- 对 A.1：同一输入重复审计结果一致；每个 code 的拒绝原因都使用对应标准文案；仅单活跃行在并行策略下不被执行。
- 对 A.2：对应策略的契约包含适用行的标准文案，且不包含仅另一策略的文案；这些规则不由 audit 判定（证据规则不可机器验证）。
- 每种策略各有一条通过自身 audit 的契约示例（完整入参对象）；示例、规则表、契约与拒绝文案的派生都来自本附录单一来源。
