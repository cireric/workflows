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

## 验证

```bash
node ~/.pi/agent/npm/node_modules/pi-mcp-adapter/cli.js doctor   # 失败退出码 1
codegraph status <path>                                          # 本地图谱
gh auth status                                                   # GitHub 登录
playwright-cli --version                                         # 浏览器 CLI
```

三台全 ok 时应为 `2 / 1 / 3` 个工具。

## 权限

调用走 `pi-permission-system`(`~/.pi/agent/extensions/pi-permission-system/config.json`)。
默认 `"*": "ask"`;未 allow 的后果:TUI 每次弹审批,headless / 子代理直接拒
(`requires approval, but no interactive UI is available`)。

已放行:

- 顶层工具:`context7_*`、`grep_searchGitHub`
- `mcp` 面:`deepwiki`(server 级,覆盖 `mcp__deepwiki`)
- bash 只读:`codegraph explore/node/impact/callers/callees/status/query/files`、
  `gh pr view/list/diff/checks/status`、`gh issue view/list/status`、`gh repo view`、
  `gh search`、`gh run list/view`、`gh release view`、`gh workflow list/view`、
  `gh auth status`、`playwright-cli open/goto/snapshot/find/screenshot/tab-list`
  (含 `-s=*` 形态)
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
| 不知道有哪台 / 什么状态 | `mcp({})` |
| 看某台工具与参数 | `mcp({ server: "deepwiki" })` |
| 工具名记不清 | `mcp({ search: "wiki structure" })` → `mcp({ describe: "…" })` |
| 掉线 / 刚改配置 | `mcp({ connect: "deepwiki" })` |
| codegraph 查不到 | `codegraph status <path>`;无索引 `init`,过期 `sync` |
| gh 未登录 | `gh auth login`(人工) |
| playwright 缺浏览器 | 按 `playwright-cli` 提示安装,不要退回 MCP |

MCP 加了/删了 server,同步更新本文与 `SKILL.md` 的 Decision table。
