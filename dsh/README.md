# dsh 专属

DeepSeek Harness 的专属 skill 与 plugin。三区分工见根 `README.md`，挂载见 `docs/deployment.md`。

| 路径 | 用途 |
|---|---|
| `AGENTS-dsh.md` | dsh 全局指令（常驻工具选择、路由与运行时约定） |
| `skills/` | dsh 专属 skill（3 个） |
| `plugins/` | dsh plugin（3 个；每包含 `package.json` + `cordis.patch.yml`） |
| `docs/lsp-setup.md` | DSH 官方 LSP 三件套装配与排障（零常驻运维文档） |
| `evals/` | `AGENTS-dsh.md` 工具选择行为回归评测集 |
