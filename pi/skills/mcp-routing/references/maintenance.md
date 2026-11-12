# MCP 运维：改配置 / 加 server / 权限闸 / 排障

只在**要增删或修复 MCP server** 时读这里。日常查询用 `../SKILL.md`。

## 配置文件与现状

`~/.pi/agent/mcp-adapter.json`（pi-mcp-adapter 的全局配置，`mcpServers` 按名字索引）。当前四台：

```jsonc
context7   https://mcp.context7.com/mcp                      directTools: true
grep       https://mcp.grep.app/            // grep.app      directTools: true
deepwiki   https://mcp.deepwiki.com/mcp                     代理（命名空间工具 mcp__deepwiki）
codegraph  node ~/.pi/agent/bin/codegraph-mcp.mjs            directTools: ["codegraph_explore"]   // 本地代码图谱
```

- 改完 `/reload` 或重启 pi；`mcp-adapter.json` 不热生效。
- 会话内 `/mcp`（或 `/mcp-adapter`）面板：连接状态、工具数、direct/proxy 切换、重连、启用停用。
- 命名规则：direct 工具 `<server>_<原工具名>`；代理命名空间工具 `mcp__<server>`；代理内直呼 `<server>_<原工具名>`。

## 验证

```bash
node ~/.pi/agent/npm/node_modules/pi-mcp-adapter/cli.js doctor   # 失败退出码 1；不在 PATH
```

四台全 ok 时应为 `2 / 1 / 3 / 1` 个工具。

## 加一台远程 server

```json
"名字": { "url": "https://example.com/mcp", "description": "一句话它能干什么" }
```

- 只有服务端声明 MCP 2026-07-28 才加 `"protocolVersion": "auto"`；默认 `legacy` 兼容 2025 年代服务端。
- 慢工具加 `"requestTimeoutMs": 180000`（deepwiki 就是这么配的）。
- 想常驻工具面加 `"directTools": true`；低频的留代理（默认），靠 skill 现查现用。
- 加完 → `doctor` 验证 → 同步加一行权限 allow（下节）。

## 权限闸

调用走 `pi-permission-system`：`mcp` 面针对代理调用，顶层工具名针对 direct 工具，默认都是 `"*": "ask"`。

未加 allow 的后果：TUI 每次弹审批；headless（`pi -p`）、子代理、cron 直接拒，报
`This '<tool>' call requires approval, but no interactive UI is available.`

已放行（`~/.pi/agent/extensions/pi-permission-system/config.json`，备份 `config.json.bak`）：

- 顶层：`context7_resolve-library-id`、`context7_query-docs`、`grep_searchGitHub`、`codegraph_explore`
- `mcp` 面：`deepwiki`（server 级，覆盖 `mcp__deepwiki` 与代理内直呼）

规则写法：写 **server 名**（`"名字": "allow"`）比写具体工具名稳，不受命名约定影响；要反向加审批关卡就写 `"server:tool": "ask"`。规则**后写覆盖前写**。

## 排障表

| 症状 | 动作 |
|---|---|
| 不知道有哪台、什么状态 | `mcp({})` |
| 看某台的工具与参数 | `mcp({ server: "deepwiki" })` |
| 工具名记不清 | `mcp({ search: "wiki structure" })` → `mcp({ describe: "…" })` |
| 刚改配置 / 掉线想重连 | `mcp({ connect: "deepwiki" })` |
| 服务端自己的报错 | `~/.pi/agent/mcp.log` 尾部 |
| 工具元数据缓存过期 | 删 `~/.pi/agent/mcp-cache.json` 后重启（会重新探测） |
| `codegraph` doctor 报 15s 超时 | 首次启动/首次索引慢，正常；会话内调用不受影响 |

## 实测过的坑（2026-11-09）

- DeepWiki 工具名是 `ask_wiki_question`，不是旧文档里的 `ask_question`。
- `read_wiki_contents` 体量：`expressjs/express` 39.5 万字符、`golang/go` 65.8 万字符；inline 由 output guard 截到 50 KiB 并落临时文件。
- `ask_wiki_question` 15–25s（AI 生成），`read_wiki_structure` ≈0.3s。
- grep.app 对括号不配平的 pattern 返回 500（`nodelay(stdscr` 触发，`printf(` 正常）。
- 探针脚本与原始测量：工作区 `.probes/mcp-routing/`。
