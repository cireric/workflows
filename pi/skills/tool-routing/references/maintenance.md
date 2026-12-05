# 配置与排障

只在**增删 MCP server、改权限、工具连不上**时读这里。日常查询看 `../SKILL.md`。

## MCP 现状

`~/.pi/agent/mcp-adapter.json`,按名字索引。当前三台:

```jsonc
context7   https://mcp.context7.com/mcp      directTools: true
grep       https://mcp.grep.app/             directTools: true   // 工具名 grep_searchGitHub
deepwiki   https://mcp.deepwiki.com/mcp      代理 → mcp__deepwiki,requestTimeoutMs 180000
```

codegraph 已从 MCP 撤下,改为本地 CLI:`codegraph explore "<q>" -p <path>`。

- 改完 `/reload` 或重启;`mcp-adapter.json` 不热生效。
- 会话内 `/mcp` 面板:连接状态、工具数、direct/proxy 切换、重连。
- 命名:direct 工具 `<server>_<原工具名>`;代理命名空间 `mcp__<server>`。
- 例:`grep` + `searchGitHub` = **`grep_searchGitHub`**。这里没有叫 `gh_grep` 的 server;
  官方地址是 `https://mcp.grep.app`,upstream 工具名固定为 `searchGitHub`(见 `mcp-cache.json`)。
  **改 server 名会连带改工具名**,故 `grep` 这个短名不要动。

## 验证

```bash
node ~/.pi/agent/npm/node_modules/pi-mcp-adapter/cli.js doctor   # 仅供参考,见下
codegraph status <path>                                          # 本地图谱
gh auth status                                                   # GitHub 登录
playwright-cli --version                                         # 浏览器 CLI
```

**`doctor` 不能当门禁**:它的探针只有 15s 预算,且把正常的 SSE 事件流误报成失败,实测多次
`exit=1` 而三台实际全好(`context7: did not finish listing within 15s`)。以一次真实调用为判据:

```bash
curl -sS -m 25 -o /dev/null -w '%{http_code}\n' -X POST https://mcp.grep.app/ \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

工具数(全部就绪时):context7 `3` / grep `1` / deepwiki `3`。

本机 `python` / `python3` 是 Store 残留的**空桩**(不报错也不执行),要用 `py`。

## 权限

调用走 `pi-permission-system`(`~/.pi/agent/extensions/pi-permission-system/config.json`)。
默认 `"*": "ask"`;未 allow 的后果:TUI 每次弹审批,headless / 子代理直接拒
(`requires approval, but no interactive UI is available`)。

已放行:

- 顶层工具:`context7_resolve-library-id`、`context7_query-docs`、`grep_searchGitHub`、`web_search`、`fetch_content`、`web_enable`
- pi-lens:`lsp_navigation`、`ast_grep_search`、`ast_grep_outline`、`lens_diagnostic_mark`
  (`ast_grep_replace` 保持 ask:它会改文件);前四个仍需先 `pi_lens_activate_tools`
- 委派:`subagent`、`subagent_launch`、`subagent_supervisor`(子代理自己的 bash/read 仍走同一套规则)
- `mcp` 面:`deepwiki`、`grep`、`context7`(server 级,覆盖代理与 namespace 两种形态)
- bash 只读:`codegraph explore/node/impact/callers/callees/status/query/files`
  **以及 `init/sync/index`**(不建索引就用不了 explore),
  `gh pr view/list/diff/checks/status`、`gh issue view/list/status`、`gh repo view`、
  `gh search`、`gh run list/view`、`gh release view`、`gh workflow list/view`、
  `gh auth status`、`playwright-cli open/goto/snapshot/find/screenshot/tab-list`
  (含 `-s=*` 形态)
- 读外部目录:`D:/Project/source`、`~/.pi`、`~/.agents`、`~/AppData/Local/Temp/*`
  (playwright 截图落在这里)
- 外部写:`~/.pi/agent/memory`、`~/.pi/agent/skills`、`~/.pi/agent/AGENTS.md`、`~/.pi/agent/patches`、`/tmp`

写操作仍 ask:`gh pr create/merge`、`gh issue comment`、`gh api -X POST`、
`playwright-cli eval/click/fill/type/upload/cookie-*/state-*`。

规则含义:模式是 glob(`*` 跨空格),整串锚定;**后写覆盖前写**,新规则追加在文件末尾即生效。
`playwright-cli -s=<session> goto` 的命令词在 flag 之后,所以 `-s=*` 形态必须单列。

## 加一台远程 server

```json
"名字": { "url": "https://example.com/mcp", "description": "一句话它能干什么" }
```

- 慢工具加 `"requestTimeoutMs": 180000`。
- 常驻工具面加 `"directTools": true`;低频留代理,靠 skill 现查。
- 加完 → `doctor` → 补一行权限 allow。

## 排障

| 症状 | 动作 |
|---|---|
| 工具名报 `Tool <x> not found` | 该 server 在 **60s 失败退避**内(`FAILURE_BACKOFF_MS`),direct 工具被摘掉;等 1 分钟再调,别改参数重试 |
| 不知道有哪台 / 什么状态 | `mcp({})` |
| 看某台工具与参数 | `mcp({ server: "deepwiki" })` |
| 工具名记不清 | `mcp({ search: "wiki structure" })` → `mcp({ describe: "…" })` |
| 掉线 / 刚改配置 | `mcp({ connect: "deepwiki" })` |
| codegraph 查不到 | `codegraph status <path>`;无索引 `init`,过期 `sync` |
| gh 未登录 | `gh auth login`(人工) |
| playwright 缺浏览器 | 按 `playwright-cli` 提示安装,不要退回 MCP |

MCP 加了/删了 server,同步更新本文与 `SKILL.md` 的 Decision table。
