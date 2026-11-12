# pi 全局指令

## 外部能力路由

- 默认先用本地工具（`read` / `rg` / `codegraph_explore`）；MCP 只作外部知识补充，不替本地检索。
- 查第三方库 / 框架 / CLI 的当前 API 与配置写法，先查 `context7_query-docs`；它查不到再用 `web_search`。
- 需要判断「该用 context7 / grep.app / DeepWiki / web_search / codegraph 中的哪一个」时，按需加载 skill `mcp-routing`（`/skill:mcp-routing`），别凭印象猜工具名。
