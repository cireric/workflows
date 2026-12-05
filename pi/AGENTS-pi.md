# pi 全局指令

## 共享规则

通用规则以 `~/.agents/AGENTS.md` 为准；若当前上下文未包含其内容，先读它。项目 AGENTS 可覆盖。

## 回复格式

默认在终端完整作答；表格、列表或篇幅长都不单独触发 HTML。仅当用户明确要求 HTML，或复杂流程、依赖、状态变化确实需要图示且终端简图不够清楚时，才调用 `answer-me-with-html`。用户明确要求终端或纯文本时，不生成 HTML。

## 工具路由

先本地后外部；项目 AGENTS 可覆盖本节，细节加载 skill `tool-routing`。

- 本仓库：单文件用 pi-lens `module_report` / `read_symbol`；跨文件流程、调用链、影响面用 `codegraph explore "<query>" -p <项目根>`（输出即 read，勿重复打开）；无索引或只需字面检索用 `rg`。
- 外部知识：库/框架写法用 `context7_query-docs`，别人真实代码用 `grep_searchGitHub`，公开仓库实现用 `mcp__deepwiki`，其余 `web_search` / `fetch_content`。
- GitHub 与网页：`gh` 管 PR/issue/release，`playwright-cli` 管浏览器；写操作与 `eval`/`upload`/`cookie-*` 先确认；`lsp_navigation` 等情境工具先调 `pi_lens_activate_tools`。

## 任务契约（todo）

状态源按任务规模选**一种**，不要叠加：≤2 步 / 单文件不建 todo；3–8 步用 `todo`；超过 8 条先合并成阶段再开工。

`todo` 是任务契约，不是计划草稿：

- 每条是一个可独立验证的完成条件（动词 + 可观察结果），不写“研究一下”这类不可验收的过程描述。
- 同一时刻只保留一个 `in_progress`；开始该项时立即标记。
- 完成必须有验证证据（命令输出、测试结果、diff/文件位置或明确的人工确认）；验证通过后立刻标 `completed`。
- 严禁回合末批量补勾；范围变化时立即增删或改写条目，不保留过期项。
- 收尾前执行 `todo list` 对账：不能有“实际已完成但仍 pending”，也不能有“未完成却 completed”；任何遗留项在最终回复中说明。

同一时刻只有一个权威状态源：`todo` 管 session 内步骤，`PLAN.md` 管阶段，两者不重复记录同一层级，也不互相复制。
