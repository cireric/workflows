# DSH AGENTS.md

## 工具调用

- 仅当会话存在 `run_code` 时适用(PTC)：工具名以运行时 `Object.keys(tools)` 为准；出现 `undefined`、`ToolCallError` 或参数不匹配时，先枚举再重试，禁止猜名字。
- 文件读写/搜索优先 `read` / `write` / `edit` / `glob` / `grep`。
- 命令用 `ops_bash`（必填 `description`）；环境是 Git Bash/MSYS，直接写 bash 命令、管道和重定向。
- 脚本按扩展名直接执行：`.sh` 用 `bash`，`.php` 用 `php`，`.py` 用 `python` 等。
- 后台进程在同一次调用内启动并清理，避免残留。
- 外部网络优先 `web_search` / `web_fetch` / `read_page`；指定 URL 的 GET 用 `web_fetch`。需要 POST、请求头、JSON/二进制，或 `web_fetch` 不可用时，可在 `run_code` 内用 `fetch`，但必须设超时、限制响应大小、只访问明确目标。

## todo 契约

- 规模门槛：≤2 步或单文件小改不建 todo；3–8 步用 `todo_write`；超过 8 条先合并成阶段再开工。任务状态只维护一份，不要叠加另一份手写清单。
- `todo_write` 每次是整表替换，必须提交完整清单。每条是一个可独立验证的完成条件（动词 + 可观察结果），不写「研究一下」这类不可验收的过程描述。
- 默认同一时刻只留一个 `in_progress`，开始该项时立即标记；确有真正并行的任务时可多个。
- 标 `completed` 前必须有验证证据（命令输出、测试结果、diff/文件位置或明确的人工确认）；验证通过后立刻标 `completed`。
- 严禁回合末批量补勾；范围变化时立即增删或改写条目，不保留过期项。
- 收尾前对照最近一次 `todo_write` 的完整清单逐条对账：不能有「实际已完成但仍 pending」，也不能有「未完成却 completed」；任何遗留项在最终回复中说明。
