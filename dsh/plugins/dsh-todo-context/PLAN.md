# dsh-todo-context — PLAN

2026-12-16

## 当前状态

- `dsh-todo-context` v0.1.0 已安装到 web profile：`todoContext` projection + `todo:current` runtime context（见 `README.md`、`docs/inbox/2026-12-16-dsh-todo-context-plugin-delivery.md`）。
- **todo 行为契约当前放在 `~/.dsh/AGENTS.md`**（user-global，试验层）。**不**在本插件里；`dsh-todo-context` 仍只有状态回注与 stale 提醒。

## 决定与去向（待实验判定）

先把这个契约当个人试验层留在 `~/.dsh/AGENTS.md`，跑 A/B 看是否有效。
若有效且要长期用，应该搬到 `dsh-todo-context` 的 `systemPrompt.section`（用 `context.toolSet` 条件化），再 upstream 到 `dsh-tool-todo` 自己的 section。

依据：`2026-07-05-prompt-variables-and-tool-guidance-ownership.md:39` 的归属原则是
per-tool 语义 → tool description，跨调用习惯 → 该 tool 包的 `ctx.systemPrompt.section`；
`dsh-tool-todo` 目前没有 section，也没有 `TOOL_TODO` 的 section order，所以本地的
`dsh-todo-context` section 只是暂时代替 tool owner 的落点。

## 步骤

### P0 — 当前：AGENTS.md 试验（进行中）

- [x] 契约按 dsh 实际改写后写入 `~/.dsh/AGENTS.md` 的 `## todo 契约`（2026-12-16）。
- [ ] A/B：用 `.probes/plugin-eval/`（`prep.mjs` + 提示词 + `judge.mjs`），插件开/停各 3–5 个新会话；看 `strict` / `anyProgress` / `jumpAll` 与 `todo context msgs`。
- [ ] 判读：有效 → 走 P1；无效 → 改契约文本重试，或回到 tool owner（P1/P2）。

### P1 — 若有效：搬到 `dsh-todo-context` 的 `systemPrompt.section`

- [ ] 在 `index.js` 增加 `ctx.systemPrompt.section({ name: 'todo:contract', ... })`；
  section 的 `text` 用 `context.toolSet` 判断 `todo_write` 可见时才返回（`dsh-system-prompt/README.md:70,162`）。
- [ ] 同步删掉 `~/.dsh/AGENTS.md` 中的契约段（一份事实一个 owner，避免双写）。
- [ ] 回归：原 `todo:current` 动态提醒不动；`node tests/todo-context.test.mjs` 补 section 条件化测试。

### P2 — 长期：upstream 到 `dsh-tool-todo`

- [ ] 给 `packages/core/system-prompt/src/index.ts` 的 `SECTION_ORDERS` 加 `TOOL_TODO`；
- [ ] `packages/todo/tool-todo/src/index.ts` 注册自己的 `ctx.systemPrompt.section`（仿 `tool-bash/src/index.ts:269`）；
- [ ] 把「每条是可验证的完成条件」等 per-tool 语义补进 `describe()` 的 description；
- [ ] upstream 合并后删掉本地的 `todo:contract` section；插件仍留状态回注。
