# dsh-todo-context

把 `todo_write` 的清单变成一个模型可见的完整 Todo 工作流：**静态纪律（todo:contract）→ 动态状态回注（todo:current）→ stale 提醒 → 收尾守卫**。不改 `todo_write` 的 schema/description，不改 harness 上游。

## 它做什么

`todo_write` 的整份清单写在 `todo/write` session 事件里，但 `todo/write` 不是 SurfaceEventType，不会进入模型消息历史。模型只能靠最初那个 tool call 记得清单；同时普通的 tool description 也不会告诉它“什么时候该更新、怎么算完成”。本插件提供五层：

1. **`todo:contract`（`ctx.systemPrompt.section`）** — 完整的行为契约：3–8 条可验证项、恰好一个 `in_progress`、验证通过立刻 `completed`+下一项 `in_progress`、不得一次批量完成、不得无证据 completed、收尾前逐条对账。仅在当前 step 的 `toolSet` 含 `todo_write` 时贡献（`context.toolSet.view(context.scope)`），不占无关上下文。
2. **`todo:current`（`ctx.systemPrompt.context`）** — 每次 `todo_write` 后重显完整清单（编号、状态、内容）+ 计数；没有 `in_progress` 时提示用 `todo_write` 设置下一项。
3. **分段 stale 提醒** — 距上次 `todo_write` 达到 `staleAfterSteps`（默认 10）个 step 后，文本写 `at least 10/20/30 steps`，每再过一个阈值更新一次（最多 `maxStaleReminders` 次，默认 3）。改 `stepsSinceWrite` 的数值会改变 snapshot（runtime-context 按 `deepEqualJson` 比较），所以一次没看还会有下一次；但又不是每 step 刷屏。
4. **写后卫生提示** — 上一次 `todo_write` 若一次标记多个 completed（`newlyCompleted > 1`），或有项目从 `pending` 直接跳到 `completed`（`completedFromPending > 0`），在下一份 `todo:current` 中追一句提醒（不改 tool schema，只做可观察反馈）。
5. **`agent/turn-stopping` 守卫** — turn 即将结束且还有 `in_progress` 时 `agent.steer(...)` 一次（同一 turn 最多一次）。

状态 fold：`todo/write` → `{todos, stepsSinceWrite: 0, lastWriteAudit}`；`step/start` +1；`turn/start` 清空。`stateVersion` 2（从 v0.1.0 的 1 升级，对应新 state 字段）。

## 用法

由 dsh 的 plugin bundle 安装并启用后自动生效。`cordis.patch.yml` 的 config：

| 字段 | 默认 | 含义 |
|---|---:|---|
| `staleAfterSteps` | 10 | 多少 step 没 `todo_write` 后开始 stale 提醒（也是每档步长） |
| `maxStaleReminders` | 3 | stale 文案最多换档次数（10/20/30），之后保持同一文案不重复刷新 snapshot |

卸载或停用 bundle 即恢复原行为。

## 边界

- 依赖 `@deepseek-ai/dsh-tool-todo` 的 `todos` 状态；没有该工具时 `todo:contract` 不出现，`todo:current` 为空。
- 与 tool-todo 的 `todos` projection 一样：`turn/start` 清空，`turn/end` 保留到下一轮开始。
- 只影响模型可见的 prompt/context；不改变 `todo_write` 工具的结果与 UI。`agent/turn-stopping` 的 steer 会追加一条 `dsh-todo-context` 来源的 user/message。
- 行为契约的唯一 owner 现在是本插件的 `todo:contract` section；`~/.dsh/AGENTS.md` 不再重复（原先的 6 条 todo 契约已删除）。
- 长期去向：等 `dsh-tool-todo` 自己拥有 `TOOL_TODO` 的 systemPrompt section 后，把这里的 `todo:contract` 文本 upstream 到 tool owner；本插件仍做状态回注/hygiene。
