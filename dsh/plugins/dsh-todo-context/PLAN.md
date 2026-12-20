# dsh-todo-context — PLAN

> 更新：2026-12-20（契约与识别增强） · 当前版本：v0.4.0（web profile，link 到本目录）
> 定位：宿主 To-dos 的补全与增强；尽量不改变宿主行为，破坏性语义默认不做。

## 当前状态

- **不覆盖宿主策略**：`cordis.patch.yml` 只保留插件自身 `insert` 行与配置；Standard / PTC / Cordis / OPS(PTC) 的 `allowParallelInProgress` 保持宿主默认 true，Minimal 无 `tool-todo`。已删除 Standard preset 覆盖与 `check-standard-preset-drift.mjs`。
- **部署配置**：`staleAfterSteps: 10`、`parallelPolicy: parallel-safe`、`audit: false`、`guard: false`。代码 schema 默认也改为 `parallelPolicy: parallel-safe`；`auto` 保留为旧安装的退避模式并给出一次提示。
- **策略判定**：规范化当前 step 的 `todo_write` description，只接受宿主明确 active-status 子句；单活跃、并行、冲突或未知分别解析，未知退避并记录一次诊断。`parallel-safe` 下，并行 description 启用并行短契约 + 中性 stale，单活跃 description 走单活跃契约/stale。`auto` 保持旧退避但提示升级；`single-active` 强制；`off` 仅保留 `todo:current`。
- **非侵入默认**：只注入 contract / todo:current / stale 提示与上下文；`tools/pre-execute` 硬门与 `agent/turn-stopping` 守卫改由通用 `audit` / `guard` 显式 opt-in，默认 false，任何模式都不默认拒绝写入或 steer。
- **状态**：`lastWriteAudit` 记录策略中立的转换计数与 `singleActiveViolations` / `parallelSafeViolations` 双视图；`stateVersion` 4；无新事件类型；不修改宿主 tool schema/description。
- **测试**：`node --test tests/*.test.mjs` 覆盖 auto/parallel-safe/single-active/off、默认关闭 gate/guard、并行审计 opt-in、诊断、静态 preset 矩阵，以及真实 DSH AgentLoop + 真实 `todo_write` 的并行/单活跃/Minimal/audit 集成；共 95 项通过（4 项真实集成在缺少已构建 DSH 环境时 skip）。

## 本轮完成（2026-12-20 契约与识别增强）

1. 并行契约明确 `in_progress` 仅用于正在执行或验证的任务，并强调验证通过后在下一次 `todo_write` 及时关闭；新增真正的并行示例。
2. 策略判定改为宿主子句规范化分类（parallel / single-active / unknown），unknown 退避并记录一次诊断；默认 `parallelPolicy` 改为 `parallel-safe`，`auto` 遇并行描述时提示升级。
3. `lastWriteAudit` 同时记录 `singleActiveViolations` 与 `parallelSafeViolations`，消除合法并行写入被单活跃基线误记为违规的问题；`stateVersion` 升至 4。
4. 新增真实 DSH AgentLoop + 真实 `dsh-tool-todo` 集成测试（并行/单活跃/Minimal/audit gate），缺失已构建宿主时自动 skip。

## 剩余 backlog

### P1 — 完整 shipped preset / PTC executor 组合

- 已新增真实 AgentLoop + 真实 `todo_write` 集成测试：双 host 描述、contract 注入、`todo:current`、批量完成、Minimal 无工具与 audit gate。
- 仍需在环境允许时覆盖完整 shipped preset bundle（尤其 OPS(PTC) 与 PTC executor）的 AgentLoop 端到端；插件本身不绑定 executor。

### P2 — 成本与上游

- 评估长任务下 stale 无上限的上下文成本，考虑可选退避/上限并保持文本变化产生新 snapshot。
- 若上游提供 `TOOL_TODO` section，则把 contract 文本 upstream；插件保留增强、状态回注与可选 enforcement。
- 若要细粒度控制，再考虑 per-preset 策略（当前按 description 自动分辨，已覆盖 shipped preset）。

## 非目标

- 不覆盖宿主 preset 或 `tool-todo` 的 `allowParallelInProgress`，不修改 DSH 上游。
- 不默认拒绝宿主原本接受的 `todo_write` 调用，不默认 steer turn 结束。
- 不改变 Standard/PTC/OPS(PTC) 的宿主并行 Todo 语义与宿主事件格式；插件私有的 `todoContext` projection `stateVersion` 升至 4。

## 当前验证

- `node --test tests/*.test.mjs`
