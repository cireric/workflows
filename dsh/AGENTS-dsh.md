# DSH AGENTS.md

## 工具调用

- 仅当会话存在 `run_code` 时适用(PTC)：工具名以运行时 `Object.keys(tools)` 为准；出现 `undefined`、`ToolCallError` 或参数不匹配时，先枚举再重试，禁止猜名字。
- 文件读写/搜索优先 `read` / `write` / `edit` / `glob` / `grep`。
- 命令用 `ops_bash`（必填 `description`）；环境是 Git Bash/MSYS，直接写 bash 命令、管道和重定向。
- 脚本按扩展名直接执行：`.sh` 用 `bash`，`.php` 用 `php`，`.py` 用 `python` 等。
- 后台进程在同一次调用内启动并清理，避免残留。
- 外部网络优先 `web_search` / `web_fetch` / `read_page`；指定 URL 的 GET 用 `web_fetch`。需要 POST、请求头、JSON/二进制，或 `web_fetch` 不可用时，可在 `run_code` 内用 `fetch`，但必须设超时、限制响应大小、只访问明确目标。

## todo

`todo_write` 的使用规范以当前会话的 `todo:contract` system section 为唯一来源（dsh-todo-context 插件注入，仅当 todo_write 可见时出现）。本文件不重复契约正文。
