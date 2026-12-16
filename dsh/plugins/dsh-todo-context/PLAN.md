# dsh-todo-context — PLAN

2026-12-16（v0.2.0 重设计）

## 当前状态

- `dsh-todo-context` v0.2.0 已安装到 web profile（link 到本目录）。
- 2026-12-16 基于一次真实会话复盘（session 3b585d08）：上一轮 9 条 `runtime-context` = 1 初始快照 + 5 次 `todo_write` 引起 + **3 条 stale 提醒**；`todo:current` 的 9 次 snapshot 全都只有它一个 section 变；`todo_write` 断档 88 个 step（step22→110）后一次把 #3–#6 置 completed。
- 结论：harness 的 `RuntimeContextProjection` 只在 `deepEqualJson(previous, sections)` 为 false 时出新 snapshot（`packages/core/agent-loop/src/runtime-context.ts:167`）；问题不在注入机制，而在 ① 契约文本放在全局 AGENTS 而不是 tool 旁；② stale 文案到阈值后就固定，一次没看就再也不变；③ 没有批量完成的可观察反馈。

## 本轮已实施（v0.2.0）

- `todo:contract`：`ctx.systemPrompt.section`，仅在 step 的 `toolSet` 含 `todo_write` 时出文本；
  `order = getSectionOrder('TOOL_GOAL') + 1`，`interpolate:false`。
- `todo:current`：补完整清单（`1. [status] "..."`），无 in_progress 时给出 `call todo_write to set the next item in_progress`。
- stale 改为**分档**：`staleAfterSteps` × 1/2/3 各变一次（`maxStaleReminders` 默认 3），不每 step 变；之后恒定。
- 写后卫生提示：`newlyCompleted > 1` / `completedFromPending > 0` 在下一份 context 里点名。
- `stateVersion` 1 → 2；`cordis.patch.yml` 增 `maxStaleReminders: 3`。
- 契约文本的唯一 owner 已迁到 `todo:contract`；`~/.dsh/AGENTS.md` 的 `## todo 契约` 已删（同 commit 的 `dsh/AGENTS-dsh.md` 也删）。
- 测试：`node --test tests/todo-context.test.mjs`（16 项，含 contract 条件可见性、stale 分档、batch 审计）。

## 下一步（待判）

1. A/B：用 `.probes/plugin-eval/`（prep.mjs + 提示词 + judge.mjs）开关插件各 3–5 新会话；看 `strict` / `anyProgress` / `jumpAll` 与 `todo context msgs`。
2. 若有效：把 `todo:contract` 的文本 upstream 到 `dsh-tool-todo` 自己的 systemPrompt section（需要 `SECTION_ORDERS.TOOL_TODO`），本插件留状态回注。
3. 若无效：先调 contract 文本/hygiene 的措辞，再考虑 `agent/pre-step` 的强制 steer（不能加重试循环）。

## 依据

- `dsh-plugin-dev`：per-tool 语义 → tool description / tool package 的 `ctx.systemPrompt.section`；跨调用习惯 → `ctx.systemPrompt.section`。
- `dsh-todo-context` 原实现（v0.1.0）的 `todo:current` 动态 section 与 `agent/turn-stopping` guard 保留（见 `index.js`）。
