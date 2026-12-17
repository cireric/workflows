# pi 专属

pi coding agent 的专属配置、skill、extension 与 prompt 模板。三区分工见根 `README.md`，挂载见 `docs/deployment.md`。

| 路径 | 用途 |
|---|---|
| `AGENTS-pi.md` | pi 全局指令 |
| `settings.json` | 模型、packages、subagent 配置 |
| `mcp-adapter.json` | MCP servers（context7 / grep / deepwiki） |
| `web-search.json` | web 抓取与 SSRF 策略 |
| `prompts/` | `/command` 提示词模板（使用说明见 `docs/prompts.md`） |
| `skills/tool-routing/` | pi 专属 skill |
| `extensions/` | pi 专属扩展（`pi-prompt-refiner`、`diff`、`pi-prefix-cache.ts` 等） |
| `docs/` | `prompts.md` 使用指南、`templates/PLAN.md` |
