---
name: tool-routing
description: Tool routing for retrieval and knowledge sources. Use when choosing among context7_query-docs, grep_searchGitHub, mcp__deepwiki, web_search, codegraph, gh, and playwright-cli; also for Chinese requests like 「查一下 / 找一下 / 看看」 that may be local or external. Covers the decision table, command shapes, fallbacks, and privacy rules. Not for ordinary read/rg/bash selection.
---

# 工具路由

规则:**先本地后外部**、**先窄后宽**、**写操作先确认**。项目 AGENTS 可覆盖本表。

## Decision table

| 需求 | 首选 | 回退 |
|---|---|---|
| 单文件结构 / 符号体 | pi-lens `module_report` / `read_symbol` | `read` |
| 跨文件流程、调用链、影响面 | `codegraph explore "<q>" -p <根>` | `rg` |
| 字面检索 | `rg` | `grep_searchGitHub` |
| 精确引用 / 重命名 | `lsp_navigation`(先激活) | `rg` |
| 库/框架写法、版本迁移 | `context7_query-docs` | `fetch_content`、`web_search` |
| 别人真实怎么写 | `grep_searchGitHub` | `web_search` |
| 公开仓库内部实现 | `mcp__deepwiki` | clone + `read` |
| GitHub PR / issue / release | `gh` | `gh api`(先确认) |
| 浏览器、截图、填表 | `playwright-cli` | `fetch_content`(只要文本) |
| 非代码事实 | `web_search` → `fetch_content` | — |

## Local tools

- **codegraph**:`status` 看索引;`explore` 输出等同一次 read,别再打开;无索引先 `init`,无二进制给安装命令,否则退回 `rg`。
- **pi-lens**:`lsp_navigation`、`ast_grep_*` 是情境工具,先 `pi_lens_activate_tools`,下一轮可用;`lens_diagnostics` 空缓存不等于干净。
- **gh**:已登录;只读命令已放行;`pr create/merge`、`issue comment`、`api -X POST` 先确认。
- **playwright-cli**:`open/goto/snapshot/find/screenshot` 已放行;`eval`、`fill`、`click`、`upload`、`cookie-*` 先确认。

## External sources

- **context7**:resolve → query-docs;一次一个概念;已知版本带 `/org/project/version`。
- **grep**:只搜字面代码;结果是截断采样,不做统计。
- **deepwiki**:先 `read_wiki_structure`,再 `ask_wiki_question`;AI 摘要,落到文件要复核。
- **隐私**:私有代码、密钥、内网地址不进 query。

## Failures

- 同一源 3 次无进展 → 换源或问用户。
- MCP 超时 / 需审批 → 换本地路径,回答里标注降级。
- CLI 缺失 → 给安装命令,别退回 MCP。

Recipes: `references/recipes.md`; config and troubleshooting: `references/maintenance.md`.
