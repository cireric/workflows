# dsh-todo-context

定位：**宿主 `todo_write` 工具的补全与增强层**。不覆盖宿主 preset / tool 配置，不修改 `todo_write` 的 schema、description 或 `allowParallelInProgress`；默认不拒绝宿主原本接受的写入，也不额外 steer。

## 宿主 preset 与插件范围

宿主随附 preset 的 Todo 并行策略保持原样：

- Standard / PTC / Cordis：`allowParallelInProgress: true`；
- dsh-ops 的 OPS(PTC)：`allowParallelInProgress: true`；
- Minimal：没有 `tool-todo` / `todo_write`。

本插件 bundle 配置显式使用 `parallelPolicy: parallel-safe`，代码 schema 默认值也是 `parallel-safe`；因此所有含 `todo_write` 的 preset 都获得同一套并行安全增强：并行短契约、清单回显、stale 提醒。`auto` 仅保留为兼容旧安装的退避模式。

## parallelPolicy

插件规范化当前 step 可见的 `todo_write` description，只接受宿主的明确 active-status 子句：并行子句判定为 `parallel`，单活跃子句判定为 `single-active`；两者同时出现、都不出现或无法读取时判定为 `unknown` 并退避，不靠单个英文词猜测。再按 `parallelPolicy` 决定：

- `parallel-safe`（schema 默认）：并行 description 获得并行安全契约与中性 stale；单活跃 description 仍走单活跃契约/stale。
- `auto`：旧行为；并行 description 退避（仅 `todo:current`），并记录一次提示建议改用 `parallel-safe`；单活跃 description 使用单活跃契约/stale。
- `single-active`：强制按单活跃处理（与并行宿主语义可能冲突，仅显式场景使用）。
- `off`：只保留 `todo:current` 清单回显。

工具不可见（hidden）时按退避处理；`toolSet` 缺失、读取异常或 description 为 `unknown` 时记录一次诊断，`auto` / `parallel-safe` 退避，`single-active` 仍解析为单活跃策略。判定与审计均不写入宿主配置。

## 它做什么

`todo/write` 事件不是 SurfaceEventType，不会自动进入模型消息历史；本插件围绕它提供五层，其中后两层默认关闭：

1. **`todo:contract`** — 在 tool 旁注入 Todo 使用纪律。并行安全版允许多个 `in_progress`（仅限正在执行或验证的任务，不得提前激活 pending），一次可完成多个已经由同一验证证明的项，要求有证据后在下一次 `todo_write` 及时关闭，保留 H2（只能由 in_progress 完成）、H4（completed 不可变）、H5（首次写不得 completed）提示与 verification evidence 要求；单活跃版保留原 H1–H5 文本。默认只是提示，不是执行期拒绝。
2. **`todo:current`** — 每次接受的 `todo_write` 后重显完整清单（编号、状态、单行化/截断的 JSON 内容）、三个计数、当前 `in_progress` 与递增的 `writeSeq`；退避模式仍显示清单，但不带 stale。
3. **stale 提醒** — 距上次 `todo_write` 达到 `staleAfterSteps`（默认 10）个 step 后，每过一个边界（10/20/30/40…）文本变更；`todo_write` 后停止。并行安全版用中性措辞，不新增 `agent.steer`。
4. **收尾守卫（opt-in：`guard: true`）** — 默认关闭。启用后，单活跃模式在 turn 将结束且仍有 `in_progress` 时 steer 一次；parallel-safe 模式仅在 stale 且仍有 `in_progress` 时 steer；每 turn 最多一次。
5. **写入硬门（opt-in：`audit: true`）** — 默认关闭。启用后，单活跃模式在 `todo_write` 执行前校验 H1–H5；parallel-safe 模式放宽 H1/H3、保留 H2/H4/H5 与结构校验。拒绝时不执行写入、不追加 `todo/write`，并返回 code、违规条目、当前清单与合法下一写。

状态 fold（每 session 一个 cell）：`todo/write` → `{todos, stepsSinceWrite: 0, lastWriteAudit, guardFired, writeSeq: +1}`；`step/start` +1；`agent/inbox/spliced` 含本插件 guard 消息 → `guardFired: true`；`turn/start` 复位。`lastWriteAudit` 记录策略中立的转换计数与 `singleActiveViolations` / `parallelSafeViolations` 两套违规视图，`stateVersion` 为 4。

## 配置

| 字段 | 默认（schema） | 本部署配置 | 含义 |
|---|---:|---:|---|
| `staleAfterSteps` | 10 | 10 | stale 阈值与每档步长（≥1，无上限） |
| `parallelPolicy` | `parallel-safe` | `parallel-safe` | 并行/单活跃纪律策略；`auto` 仅兼容旧行为 |
| `audit` | false | false | 显式启用写入硬门（会拒绝宿主原本接受的写入） |
| `guard` | false | false | 显式启用收尾 steer 守卫 |

`maxStaleReminders` 已移除；出现该键会在加载时报迁移错误。卸载或停用 bundle 即恢复宿主原行为。

## 边界与验证

- 不改 DSH 上游，不改任何 shipped preset 或 `tool-todo` 的 `allowParallelInProgress`；没有 Standard 覆盖，也没有 preset 漂移同步脚本。
- 不默认改变工具接受/拒绝语义；需要额外纪律时显式启用 `audit` / `guard`，并接受插件对宿主语义的额外约束。
- 依赖 `@deepseek-ai/dsh-tool-todo` 的 `todos` 状态；没有该工具时 `todo:contract` 不出现，`todo:current` 为空。`turn/start` 清空、`turn/end` 保留至下一轮。
- 不影响合法 `todo_write` 的结果与 UI；开启 `guard` 时的 steer 会追加一条 `dsh-todo-context` 来源 user/message。
- 长期去向：若宿主 `SECTION_ORDERS` 提供 `TOOL_TODO` 且 `dsh-tool-todo` 自带 systemPrompt section，可把 contract 文本 upstream；本插件保留增强与状态回注。
- 验证：`node --test tests/*.test.mjs`（含真实 DSH AgentLoop + `dsh-tool-todo` 集成；缺少已构建 DSH 环境时自动 skip）。
