# dsh-todo-context — PLAN

> 适配目标：DSH `0.3.0-rc.5`（Native 与 PTC 根注册表） · 当前版本：v0.5.0（web profile，link 到本目录）
> 定位：宿主 To-dos 的补全与增强；默认非侵入，唯一规范源为 [REQUIREMENTS.md](REQUIREMENTS.md)。

## 当前状态

- **单一规则源**：`rules.js` 按 `REQUIREMENTS.md` 附录 A 统一派生 `AUDIT_CODES`、`AUDIT_PRIORITY`、`TODO_DENY_TEXT`、单活跃/并行安全契约文案与完整入参示例 `{"todos":[...]}`；`audit.js`、`deny-reason.js` 与 `index.js` 共享同一来源。
- **不覆盖宿主策略**：`cordis.patch.yml` 只保留插件自身 `insert` 行与配置；Standard / PTC / Cordis / OPS(PTC) 的 `allowParallelInProgress` 保持宿主默认 `true` 且内置 `reminder` 保持关闭，Minimal 无 `tool-todo`。
- **部署与 schema 默认配置**：`staleAfterSteps: 10`、`parallelPolicy: parallel-safe`、`audit: false`、`guard: false`。已移除 `parallelPolicy: auto` 与 `maxStaleReminders`；`Config(raw)`、`Config['~standard'].validate(raw)` 与 `apply()` 均拒绝未知/拼错键与已移除配置并给出迁移错误。
- **DSH 0.3.0 工具解析（Native + PTC）**：
  - `todo:contract` 在 Native 下读 `context.toolStep.declarations`；
  - `tools/pre-execute` 审计优先读宿主 step 级绑定的 `exec.definition`（兼容 Native 与 PTC 嵌套调用），缺失时回退 `exec.toolStep`；
  - 在 PTC 根下通过 `system-prompt/assemble` waterfall 解析已渲染 `tools:sdk`（仅匹配 `interface ToolArgsMap` 顶层 `todo_write:` 成员与 JSDoc），补写 `todo:contract` 与已存在的 `todo:current`（遵守宿主 `includeRuntimeContext`），并将确定性可见性按 agent 隔离缓存（`tools/change` 清空）供 `refreshContext` 与 `agent/turn-stopping` 使用；无缓存时 `todo:current` 仍回退 `ctx.tools.get('todo_write', agent)`。
- **状态瘦身与缓存自愈**：`todoContext` 为 `{ todos, stepsSinceWrite, guardFired, writeSeq }`，`stateVersion: 5`。同版本损坏缓存行在 `stateSchema.parse` 记录一次 `D-STATE` 并抛出 `Error`，交由宿主缓存层丢弃损坏行并从 `seq 0` 全量重放重建。
- **诊断与异常收敛**：消除所有空 `catch`，`todo:contract`、`todo:current`、`system-prompt/assemble`、`agent/turn-stopping` 内部异常按 `D-REQ` 去重记录；`single-active` 强制覆盖并行宿主时记录一次 `D-DESC` 冲突诊断，且在工具 `hidden` / `unavailable` 时退避；契约包含 Plan Mode 兼容说明与非宿主强制声明。
- **契约与守卫终态一致性**：`unverified` / `name-unfinished` 契约明确区分“仍在处理”与“被阻塞/停止”，要求收尾前将已停止或被阻塞项退回 `pending`（`parallel-safe` 仅在仍有后台任务/子代理运行中时保留 `in_progress`）；`parallel-safe` 下 `guard: true` 在任意 `in_progress` 遗留收尾时最多 steer 一次（同时 stale 时附带 stale 步数提示）。
- **测试**：`DSH_HARNESS_ROOT=~/.dsh/dsh-harness node --test tests/*.test.mjs` — **114 项通过，0 失败，0 skipped**（含真实 DSH AgentLoop Native + PTC、真实 `refreshContext` stale、`includeRuntimeContext: false`、PTC `tools.restrict({ deny })`、single-active/parallel-safe guard 投递、卸载 retirement 恢复、`restoreCheckpoint` 损坏行重放恢复、Cordis Config 加载校验、preset 矩阵及内置 reminder 未启用校验）。

## 剩余 backlog

### P1 — 完整 shipped preset 端到端

- 当前已覆盖真实 AgentLoop + Native/PTC 执行器与 `dsh-tool-todo` 组合。
- 环境允许时可在完整 web-app shipped preset bundle（含 OPS(PTC)）下补充端到端冒烟。

### P2 — 上游协作

- 若上游 `SECTION_ORDERS` 提供 `TOOL_TODO`、`dsh-tool-todo` 公开只读并行策略能力，或 `ctx.tools` / `ToolStep` 暴露 PTC binding 可见性，优先改用公开接口，替代 description 子句识别与 `tools:sdk` 解析。
- 若上游未来在 `refreshContext` 透传 `toolStep` 或引入 step 级可见性查询，精简 `lastStepInfo` 缓存。

## 非目标

- 不覆盖宿主 preset 或 `tool-todo` 的 `allowParallelInProgress`，不修改 DSH 上游。
- 不默认拒绝宿主原本接受的 `todo_write` 调用，不默认 steer turn 结束。
- 不新增限制批量完成的第五种策略，不新增 `maxStaleReminders` 或强制保留 runtime context 的配置项。

## 当前验证

- `DSH_HARNESS_ROOT=~/.dsh/dsh-harness node --test tests/*.test.mjs`（114 pass / 0 fail / 0 skipped）
