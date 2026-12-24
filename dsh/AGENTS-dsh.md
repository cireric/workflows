# DSH AGENTS.md

## 工具选择与路由（本地优先，MCP 补外部知识）

原则：**本地/原生优先**（已装依赖先读本地 `node_modules`/锁版本源码，不因 `mcp__*` 在工具表就选它）→ **窄工具优先** → **证据优先级：源码 > 官方文档 > 代码样例 > AI 综述/推断**。用户指定 MCP 时直接用（不突破隐私红线）。

- **隐私红线**：私有代码、内部标识、密钥/Token、内网地址绝不进外部查询（回复亦脱敏不回显）；私有仓库禁走 `deepwiki`。
- **变更门禁**：外部写操作（GitHub comment/PR/merge、写状态 API）、安装 CLI/插件、首次建 `.codegraph/` 索引（`codegraph init`）前先确认；未授权先走只读回退。
- **本机隐身 CLI 与避坑**（缺工具先回退、装前确认，不因缺 CLI 退回 GitHub/Playwright/exa/LSP MCP）：
  - `codegraph`：先 `codegraph status <path>`（`status`/`init`/`sync` 只收位置参数，无 `-p`；`explore`/`node`/`callers`/`callees`/`impact` 收 `-p <path>`）；无 `.codegraph/` 禁静默 `init`，回退 `lsp`/`grep`/`read`；`explore --max-files 3` 返回原文勿重复 `read`；**禁跑 `codegraph install`**（会装成 MCP）。
  - `ast-grep`：`ast-grep run -p '<pat>' -l <lang> <path>`（`-l` 必给；先预览再 `-r` 改写）；纯文本用 `grep`。
  - `gh`：GitHub issue/PR/release/API；`gh search code` 为 legacy **不支持 regex**；写操作先确认，认证失败不重试。
  - `playwright-cli`：先 `open` + `snapshot` 拿 ref 再操作，用完 `close`；纯静态文本用 `read_page`（详见 `playwright-cli` skill）。
  - `osv-scanner`：不在 PATH 时用 `~/go/bin/osv-scanner scan`；**退出码 1 = 命中漏洞**（非故障）；缺失时只读回退 `npm/pnpm/pip/cargo audit`（注意私有依赖清单发往 registry 的边界；详见 `osv-scan` skill）。
- **MCP 契约**（以会话工具表 `mcp__<server>__<tool>` 为准）：
  - `context7`：先 `resolve-library-id` 拿 `/owner/repo[/version]` 再 `query-docs`（拒裸库名）；单概念 ≤2–3 次未果即回退官方文档。
  - `gh-grep`：`mcp__gh-grep__searchGitHub` 传字面代码串并用 `repo`/`path`/`language`（数组）收窄；取 1–3 例回原仓复核并留意 License，不做统计。
  - `deepwiki`：仅公开已索引仓；先 `read_wiki_structure` 再按需 `ask_wiki_question`（禁直接全量 `read_wiki_contents`）；AI 二手综述须回源码核对。
- **探测、Web 与降级**：
  - MCP 可用性看当前工具表（PTC 下 `Object.keys(tools)`）；`failOnStartupError: false` 失败静默消失；`mcp_probe` 结果只进 UI 面板不进上下文，**不是** agent 重试通道；勿用 `list_mcp_resources` 验纯工具 server；改配置需新会话或重启 `dsh web`。
  - Web 以工具表可见工具为准（`web_search` / `read_page` / `x_search`；`web_fetch` 仅已启用时用，缺失转 `read_page`）。
  - 失败处理：缺失不猜名不强行调用；认证/权限/非 429 的 4xx **不重试**直接回退；超时/429/5xx 缩 query **重试 1 次**仍失败则回退；空结果核查过滤/仓名后换词重试 1 次仍空则回退；所有降级须明示、绝不编造。
