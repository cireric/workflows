# dsh-todo-context — PLAN

> 更新：2026-12-25（v0.5.0 规范收敛与真实路径加固） · 当前版本：v0.5.0（web profile，link 到本目录）
> 定位：宿主 To-dos 的补全与增强；默认非侵入，唯一规范源为 [REQUIREMENTS.md](REQUIREMENTS.md)。

## 当前状态

- **单一规则源**：新增 `rules.js`，按 `REQUIREMENTS.md` 附录 A 统一派生 `AUDIT_CODES`、`AUDIT_PRIORITY`、`TODO_DENY_TEXT`、单活跃/并行安全契约文案与完整入参示例 `{"todos":[...]}`；`audit.js`、`deny-reason.js` 与 `index.js` 共享同一来源。
- **不覆盖宿主策略**：`cordis.patch.yml` 只保留插件自身 `insert` 行与配置；Standard / PTC / Cordis / OPS(PTC) 的 `allowParallelInProgress` 保持宿主默认 `true`，Minimal 无 `tool-todo`。
- **部署与 schema 默认配置**：`staleAfterSteps: 10`、`parallelPolicy: parallel-safe`、`audit: false`、`guard: false`。已移除 `parallelPolicy: auto` 与 `maxStaleReminders`；`Config(raw)`、`Config['~standard'].validate(raw)` 与 `apply()` 均拒绝未知/拼错键与已移除配置并给出迁移错误。
- **刷新路径与宿主开关**：`todo:current` 移除 `required: true`（遵循宿主 `includeRuntimeContext`）；宿主 `refreshContext` 缺 `toolSet` 时回退到 `ctx.tools.get('todo_write', agent)` 且不记误报诊断，修复真实 AgentLoop 中 stale 失效问题。`todo:contract` 与 `tools/pre-execute` 仍严格只认当前 step `toolSet`。
- **状态瘦身与缓存自愈**：移除无消费者的 `lastWriteAudit` 及其双套校验，`todoContext` 精简为 `{ todos, stepsSinceWrite, guardFired, writeSeq }`，`stateVersion` 升至 `5`。同版本损坏缓存行在 `stateSchema.parse` 记录一次 `D-STATE` 并抛出 `Error`，交由宿主 `SessionProjectionCache.hydratePrepared` 丢弃损坏行并从 `seq 0` 全量重放重建。
- **诊断与异常收敛**：消除所有空 `catch`，`todo:contract`、`todo:current`、`agent/turn-stopping` 内部异常按 `D-REQ` 去重记录；`single-active` 强制覆盖并行宿主时记录一次 `D-DESC` 冲突诊断，且在工具 `hidden` / `unavailable` 时退避；契约增加 Plan Mode 兼容说明与非宿主强制声明。
- **死代码清理**：移除 `todoToolDefinition`、`isParallelDescription`、`isParallelTodoExecution` 与 `todoContextText` 的旧布尔分支；测试 seam 导出均标注 `@internal`。
- **契约与守卫终态一致性**：`unverified` / `name-unfinished` 契约明确区分“仍在处理”与“被阻塞/停止”，要求收尾前将已停止或被阻塞项退回 `pending`（`parallel-safe` 仅在仍有后台任务/子代理运行中时保留 `in_progress`）；消除 `todoGuardText` 自相矛盾；`parallel-safe` 下 `guard: true` 在任意 `in_progress` 遗留收尾时最多 steer 一次（同时 stale 时附带 stale 步数提示）。
- **测试**：`node --test tests/*.test.mjs` — **110 项通过，0 失败，0 skipped**（含真实 DSH AgentLoop、真实 `refreshContext` stale、`includeRuntimeContext: false`、single-active/parallel-safe guard 投递、卸载恢复、`SessionProjectionRegistry.hydrate` 损坏行重放恢复、Cordis Config 加载校验、PTC 嵌套 `todo_write` 集成及 preset 矩阵）。

## 剩余 backlog

### P1 — 完整 shipped preset 端到端

- 当前已覆盖真实 AgentLoop + Native/PTC 执行器与 `dsh-tool-todo` 组合。
- 环境允许时可在完整 web-app shipped preset bundle（含 OPS(PTC)）下补充端到端冒烟。

### P2 — 上游协作

- 若上游 `SECTION_ORDERS` 提供 `TOOL_TODO` 或 `dsh-tool-todo` 公开只读并行策略能力，优先改用公开接口，替代 description 子句识别。
- 若上游未来在 `refreshContext` 透传 `toolSet` 或引入 step 级 `when` 可见性，将 `todo:current` 的 `ctx.tools.get` 近似替换为 step 级能力或退避。

## 非目标

- 不覆盖宿主 preset 或 `tool-todo` 的 `allowParallelInProgress`，不修改 DSH 上游。
- 不默认拒绝宿主原本接受的 `todo_write` 调用，不默认 steer turn 结束。
- 不新增限制批量完成的第五种策略，不新增 `maxStaleReminders` 或强制保留 runtime context 的配置项。

## 当前验证

- `node --test tests/*.test.mjs`（109 pass / 0 fail / 0 skipped）
