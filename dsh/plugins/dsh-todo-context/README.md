# dsh-todo-context

把 `todo_write` 的清单变成一个模型可见的完整 Todo 工作流：**静态纪律（todo:contract）→ 动态状态回注（todo:current）→ stale 提醒 → 收尾守卫**，并在执行前硬校验每一次写入。不改 `todo_write` 的 schema/description，不改 harness 上游。

## 单活跃模式按 step 的 description 判定

`allowParallelInProgress` 是每个 preset 自己的选择。插件按当前 step 可见的 `todo_write` description 判定：单活跃版时，`todo:contract`、`tools/pre-execute` 硬门、`agent/turn-stopping` 守卫与 stale 提醒全部生效；并行版（description 含 `several`）时整层退避（不出 contract、不审计、不 steer、不出 stale 提醒），不再抛错。

本 bundle 的 `cordis.patch.yml` 仍把 host 的 `tool-todo` 行和 web 默认 `standard` preset 的 `tool-todo` 行设为 `false`（standard 走单活跃契约）；`ptc` / `cordis` / `ops-ptc` 等并行 preset 保持发运值即可，不需要覆盖。

## 它做什么

`todo_write` 的整份清单写在 `todo/write` session 事件里，但 `todo/write` 不是 SurfaceEventType，不会进入模型消息历史。模型只能靠最初那个 tool call 记得清单；同时普通的 tool description 也不会告诉它“什么时候该更新、怎么算完成”。本插件提供五层：

1. **`todo:contract`（`ctx.systemPrompt.section`）** — 单步纪律：至多一个 `in_progress`；每次写至多完成一个；只有 `in_progress → completed`；completed 需 verification evidence；随时可新增 `pending`；`3–8` 只是指导。另附一条与 `todo_write` 入参同形的字面 JSON 例（可被 `auditTodoWrite` 判 allow），每条可机检硬规则映射到一个 audit `code`。仅在当前 step 的 `toolSet` 含 `todo_write` 且其 description 是单活跃版时贡献（`context.toolSet.view(context.scope)`），不占无关上下文。
2. **`todo:current`（`ctx.systemPrompt.context`）** — 每次 `todo_write` 后重显完整清单（编号、状态、单行化并截断的 JSON 引用内容）+ 三个计数 + 当前 `in_progress` + 每次被接受写递增的 `writeSeq`（重复同一清单是合法 `no-op`，文本仍变化）；没有 `in_progress` 时提示用 `todo_write` 设置下一项。
3. **stale 提醒** — 距上次 `todo_write` 达到 `staleAfterSteps`（默认 10）个 step 后，每过一个边界（10/20/30/40…）文本写新的 step 数，无上限、不封顶；`todo_write` 后停止；不新增 `agent.steer`。改 `stepsSinceWrite` 的数值会改变 snapshot（runtime-context 按 `deepEqualJson` 比较），所以一次没看还会有下一次。并行 description 的 step 不出现。
4. **`agent/turn-stopping` 守卫** — 单活跃 description 下，turn 即将结束且还有 `in_progress` 时 `agent.steer(...)` 一次（同一 turn 最多一次）；单步措辞（`only that one completed`、`Do NOT mark multiple items completed`）。
5. **硬门（`tools/pre-execute`）** — 单活跃 description 下，每次 `todo_write` 执行前，以会话当前清单为 prev、本次参数为 next 调 `auditTodoWrite`：allow/allow-noop 放行，deny 返回拒绝说明（违反 code、违规条目与数量、当前状态、可直接用的合法下一写、“this write was not applied”），不执行工具、不追加 `todo/write` 事件。

状态 fold（每 session 一个 cell）：`todo/write` → `{todos, stepsSinceWrite: 0, lastWriteAudit, guardFired, writeSeq: +1}`；`step/start` +1；`agent/inbox/spliced` 里出现本插件 guard 的 steer 消息 → `guardFired: true`；`turn/start` 全量复位为初值。`stateVersion` 3（无迁移；旧版本或非法 state 读回按空状态并记录）。

## 用法

由 dsh 的 plugin bundle 安装并启用后自动生效。`cordis.patch.yml` 的 config：

| 字段 | 默认 | 含义 |
|---|---:|---|
| `staleAfterSteps` | 10 | 多少 step 没 `todo_write` 后开始 stale 提醒（也是每档步长，无上限） |

Config 由 Schemastery `Config` schema 在加载时校验：`staleAfterSteps` 必须是 ≥ 1 的整数，非法值加载即失败；`maxStaleReminders` 已移除（设置会在加载时报迁移错误）。这是唯一的配置开关。

卸载或停用 bundle 即恢复原行为。

## 边界

- 依赖 `@deepseek-ai/dsh-tool-todo` 的 `todos` 状态；没有该工具时 `todo:contract` 不出现，`todo:current` 为空。
- 并行 preset（`allowParallelInProgress: true`）下本插件整层退避；`todo:current` 的 counts/清单仍显示，但不带 stale 提醒。
- 与 tool-todo 的 `todos` projection 一样：`turn/start` 清空，`turn/end` 保留到下一轮开始。
- 不影响合法的 `todo_write` 结果与 UI；非法写被 `tools/pre-execute` 拒绝为 isError 结果，不追加 `todo/write`。`agent/turn-stopping` 的 steer 会追加一条 `dsh-todo-context` 来源的 user/message。
- 行为契约的唯一 owner 现在是本插件的 `todo:contract` section；`~/.dsh/AGENTS.md` 不再重复（原先的 6 条 todo 契约已删除）。
- 长期去向：等 `dsh-tool-todo` 自己拥有 `TOOL_TODO` 的 systemPrompt section 后，把这里的 `todo:contract` 文本 upstream 到 tool owner；本插件仍做状态回注。
