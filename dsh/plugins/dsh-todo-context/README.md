# dsh-todo-context

定位：**宿主 `todo_write` 工具的补全与增强层**。不覆盖宿主 preset / tool 配置，不修改 `todo_write` 的 schema、description 或 `allowParallelInProgress`；默认不拒绝宿主原本接受的写入，也不额外 steer。

需求与验收规范以 [REQUIREMENTS.md](REQUIREMENTS.md) 为唯一来源。

## 宿主 preset 与插件范围

宿主随附 preset 的 Todo 并行策略保持原样：

- Standard / PTC / Cordis：`allowParallelInProgress: true`；
- dsh-ops 的 OPS(PTC)：`allowParallelInProgress: true`；
- Minimal：没有 `tool-todo` / `todo_write`。

本插件兼容 DSH `0.3.0-rc.5`（Native 与 PTC 根注册表）。bundle 配置与代码 schema 默认值均为 `parallelPolicy: parallel-safe`、`staleAfterSteps: 10`、`audit: false`、`guard: false`。所有含 `todo_write` 的 preset 均获得并行安全增强（并行契约、清单回显、stale 提醒）。

**内置 reminder 互斥约定**：DSH `@deepseek-ai/dsh-tool-todo` 新增了可选 `config.reminder`（默认 `enabled: false`，随附 preset 均未启用）。启用 `dsh-todo-context` 时须保持宿主 `tool-todo.reminder.enabled` 为 `false`，避免与本插件的 stale 提醒双发。

## parallelPolicy

插件规范化当前可见的 `todo_write` description，只接受宿主的明确 active-status 子句：并行子句判定为 `parallel`，单活跃子句判定为 `single-active`；两者同时出现、都不出现或无法读取时判定为 `unknown` 并退避，不靠单个英文词猜测。再按 `parallelPolicy` 决定：

- `parallel-safe`（schema 默认）：并行 description 获得并行安全契约与中性 stale；单活跃 description 走单活跃契约与单活跃 stale；`unknown` 时仅显示 `todo:current` 清单，无契约/stale/audit/guard，并记录一次 `D-DESC`。
- `single-active`（显式强制）：工具 `visible` 时强制按单活跃处理契约/stale/审计/守卫；若宿主 description 明确为并行，会记录一次冲突诊断（`D-DESC`），启用 `audit` 时会拒绝宿主原本接受的并行写入。工具 `hidden` / `unavailable` 时仍退避。
- `off`：工具 `visible` 时只保留 `todo:current` 清单回显，无契约/stale/audit/guard，无模式诊断。

`auto` 已移除，在 `Config(raw)`、`Config['~standard'].validate(raw)` 与 `apply()` 加载边界均报迁移错误并指向 `parallel-safe`。未知/拼错键与已移除键（`maxStaleReminders`）同样在加载边界报错。

工具解析规则（DSH `0.3.0-rc.5`）：
- **Native `todo:contract`**：读当前 step 的 `context.toolStep.declarations`；缺失时按 `unavailable` 退避并记录一次 `D-TOOL`。
- **PTC `todo:contract` / `todo:current`（`tools:sdk`）**：PTC 根注册表下 `ctx.tools.get()` 与 `toolStep.declarations` 仅暴露 `run_code`。插件在 `system-prompt/assemble` waterfall 中读取已渲染的 `tools:sdk` section（仅匹配 `interface ToolArgsMap` 顶层 2 空格缩进的 `todo_write:` 成员及其 JSDoc），补写同一步的 `todo:contract` 与已存在的 `todo:current`（自动遵守宿主 `includeRuntimeContext` 开关），并将确定性可见性（`visible`/`hidden`）写入按 agent 隔离的 step 缓存（在 `tools/change` 时清空）。
- **`tools/pre-execute`（`audit`）**：优先读 `exec.definition`（宿主在 Native 与 PTC 嵌套调用中均已完成 step 级校验与绑定）；缺失时才回退 `exec.toolStep`；两者皆缺时按 `unavailable` 退避并记录一次 `D-TOOL`。
- **`todo:current`（`refreshContext`）与 `agent/turn-stopping`（`guard`）**：若 `context.toolStep` 存在则以其为准；否则优先复用 `system-prompt/assemble` 缓存的 step 级结果（兼容 PTC 绑定与 step 级隐藏），仅在无缓存时回退到 `ctx.tools.get('todo_write', agent)` 且不记误报。

## 它做什么

规则文本、audit code、优先级、拒绝文案与合法示例（完整入参 `{"todos":[...]}`）统一由 `rules.js`（对应 `REQUIREMENTS.md` 附录 A）派生。围绕宿主的 log-only `todo/write` 事件提供五层，其中后两层默认关闭：

1. **`todo:contract`** — 在 tool 旁注入 Todo 使用纪律（与宿主 Plan Mode 兼容，不催促在规划阶段创建 todo）。并行安全版允许多个 `in_progress`（仅限正在执行或验证的任务，不得提前激活 pending），要求有证据后在下一次 `todo_write` 及时关闭；单活跃版包含 H1–H5 纪律。两种模式都明确区分：继续处理时保持 `in_progress`，被阻塞或结束本轮前未完成时退回 `pending`（`parallel-safe` 仅在仍有实际后台任务/子代理运行时保留 `in_progress`）。契约明确说明其为模型纪律（非宿主强制，除非显式开启 `audit`），且完成证据不由机器验证。
2. **`todo:current`** — 遵循宿主 `includeRuntimeContext` 开关（不写死 `required: true`）。每次接受的 `todo_write` 后回显完整清单（编号、状态、单行化/去控制字符/80 码元截断/JSON 引号包裹的 `content`）、三个计数、当前 `in_progress` 与递增 `writeSeq`。清单为空时不贡献文本；全部 `completed` 时仅显示清单但不显示 stale。
3. **stale 提醒** — 距上次 `todo_write` 达到 `staleAfterSteps`（默认 10）个 step 后，每过一个边界（10/20/30/40…）文本变更，`todo_write` 后停止。并行安全版用中性措辞，不新增 `agent.steer`。**上下文成本**：不设上限或退避配置，每个 `staleAfterSteps` 边界最多新增一条文本变化的 runtime-context snapshot，频率由 `staleAfterSteps` 控制、每条长度由当时清单决定。
4. **收尾守卫（opt-in：`guard: true`）** — 默认关闭。启用后，单活跃模式与 `parallel-safe` 模式在 turn 将结束且仍有 `in_progress` 时均 steer 一次（`parallel-safe` 不再限定必须达到 stale 阈值；同时 stale 时一并带出 stale 步数提示）；提示将已停止或被阻塞项退回 `pending`（`parallel-safe` 仅在仍有后台工作时保留 `in_progress`）。每 turn 最多一次，通过真实 `agent/inbox/spliced` 观察并置位 `guardFired`。仅剩 `pending` 不触发 steer。
5. **写入硬门（opt-in：`audit: true`）** — 默认关闭。启用后，单活跃模式在 `todo_write` 执行前校验 H1–H5 与结构；`parallel-safe` 模式放宽 H1/H3、保留 H2/H4/H5 与结构校验。拒绝时不执行写入、不追加 `todo/write`，并返回 code、违规条目、当前清单与完整入参形态 `{"todos":[...]}` 的合法下一写。状态读取失败直接抛错，不静默放行。

状态投影 `todoContext`（每 session 独立，`stateVersion: 5`）：`{ todos, stepsSinceWrite, guardFired, writeSeq }`（已移除无消费者的 `lastWriteAudit`）。同版本损坏缓存行在 `stateSchema.parse` 中记录一次 `D-STATE` 并抛出 `Error`，交由宿主 `SessionProjectionCache.hydratePrepared` 丢弃损坏行并从 `seq 0` 全量重放重建真实状态。

## 配置

| 字段 | 默认（schema） | 本部署配置 | 含义 |
|---|---:|---:|---|
| `staleAfterSteps` | 10 | 10 | stale 阈值与每档步长（≥1 整数，无上限） |
| `parallelPolicy` | `parallel-safe` | `parallel-safe` | `parallel-safe` / `single-active` / `off` |
| `audit` | false | false | 显式启用写入硬门（会拒绝宿主原本接受的写入） |
| `guard` | false | false | 显式启用收尾 steer 守卫 |

`maxStaleReminders` 与 `parallelPolicy: auto` 已移除；出现即在加载时报迁移错误。未知/拼错键同样在加载时报错。卸载或停用 bundle 即恢复宿主原行为。

## 诊断与边界

- 诊断统一以 `dsh-todo-context:` 开头，优先走 `ctx.logger.warn`，缺失时走 `console.warn`，按具体 reason 在插件实例内去重：`D-CONFIG`（加载失败）、`D-STATE`（损坏缓存行抛出触发重放）、`D-TOOL`（工具不可用）、`D-DESC`（未知/冲突描述）、`D-REQ`（请求/边界路径内部异常，不打断宿主执行，无空 `catch`）。
- 不改 DSH 上游，不改任何 shipped preset 或 `tool-todo` 的 `allowParallelInProgress`。
- 不新增模型工具、命令、服务、UI、协议或 session 事件类型。
- 长期去向：若宿主 `SECTION_ORDERS` 提供 `TOOL_TODO`、在 `ctx.tools`/`ToolStep` 暴露 PTC binding 可见性，或公开只读并行策略能力，优先迁移至公开接口，替代 description 子句识别与 `tools:sdk` 解析。
- 验证：`DSH_HARNESS_ROOT=~/.dsh/dsh-harness node --test tests/*.test.mjs`（含真实 DSH AgentLoop、Native 与 PTC 根注册表、`refreshContext` stale、guard 投递、卸载 retirement 恢复、`restoreCheckpoint` 损坏行重放恢复、Cordis Config 校验及 preset 矩阵；缺少已构建 DSH 环境时对应集成测试 skip）。
