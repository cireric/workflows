# dsh-todo-context

在模型每次请求的 runtime context 里，重新显示当前 `todo_write` 清单的状态；清单长时间未更新时追加提醒。

## 它做什么

`todo_write` 的整份清单写在 `todo/write` session 事件里，但 `todo/write` 不是 SurfaceEventType，不会进入模型消息历史。模型只能靠最初那个 tool call 记得清单。本插件：

- 用一个 host-only `sessionProjections` 单元（`todoContext`）fold `todo/write` 与 `step/start`；
- 通过 `ctx.systemPrompt.context` 注册 `todo:current` 动态上下文，显示 `completed / in progress / pending` 计数和 in_progress 的任务内容；
- 距上次 `todo_write` 达到 `staleAfterSteps`（默认 10）个 step 且还有未完成任务时，在上下文里追加「该更新 todo 了」的提醒。

不改 `todo_write` 的 schema、description 或 system prompt。

## 用法

由 dsh 的 plugin bundle 安装并启用后自动生效，无需操作。`cordis.patch.yml` 的 config：

| 字段 | 默认 | 含义 |
|---|---:|---|
| `staleAfterSteps` | 10 | 距上次 `todo_write` 多少个 step 后开始显示 stale 提醒 |

卸载或停用 bundle 即恢复原行为。

## 边界

- 依赖 `@deepseek-ai/dsh-tool-todo` 的 `todos` 状态；没有该工具时上下文为空。
- 与 tool-todo 的 `todos` projection 一样：`turn/start` 清空，`turn/end` 保留到下一轮开始。
- 达到 stale 阈值后，文本里的步数每步变化，会触发一条新的 runtime context（`<system-reminder>`）快照，直到下一次 `todo_write` 或 `turn/start`。
- 只影响模型上下文，不改变 `todo_write` 工具的结果与 UI。

## 计划

见 [PLAN.md](PLAN.md)：行为契约当前在 `~/.dsh/AGENTS.md` 试验；若 A/B 有效，搬到此插件的 `systemPrompt.section`，再 upstream 到 `dsh-tool-todo`。
