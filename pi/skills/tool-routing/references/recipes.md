# Recipes

SKILL.md 的 Decision table 选源;这里只写命令形态。全部命令在项目根执行。

## codegraph(本地图谱)

```bash
codegraph status  <path>                     # 有无索引、文件/符号数
codegraph explore "<query>" -p <path> --max-files 3
codegraph node    <symbol> -p <path>         # 单符号原文 + 调用方/被调用方
codegraph impact  <symbol> -p <path>         # 改动影响面
codegraph callers <symbol>  -p <path>
codegraph callees <symbol>  -p <path>
```

- `explore` 输出就是逐行原文,**视为已 read**,不要再 open 同一文件。
- `--max-files` 默认较大;问题窄时给 2–3,避免一次塞几万 token。
- 没索引:`codegraph init -y <path>`;索引过期:`codegraph sync <path>`。
  注意:`init` / `sync` / `status` 只收**位置参数**路径,写成 `-p <path>` 会报 `unknown option '-p'`;
  只有 `explore` / `node` / `impact` / `callers` / `callees` / `query` / `files` 才有 `-p, --path`。
- 二进制不在 PATH:提示安装,不要静默退回 MCP。

## pi-lens

```text
pi_lens_activate_tools({ tools: ["lsp_navigation"] })   # 下一轮才可用
lens_diagnostics({ source: "lsp", scope: "paths", paths: [...] })
module_report({ path, view: "summary-text" })
read_symbol({ path, symbol })
```

- `lens_diagnostics` 的 `source=session` 读缓存;**空缓存不是干净**。
- 单文件查询可 `waitMs`(≤30000);超 2 MiB / 5000 行会被明确拒绝。

## gh(已登录,只读放行)

```bash
gh pr view <n> --json title,state,body
gh pr list --state open --limit 20
gh pr diff <n>
gh pr checks <n>
gh issue view <n>
gh repo view <owner/repo> --json description,defaultBranchRef
gh run list --limit 10
gh search code "<pattern>" --limit 20
```

写操作(**先确认**,默认 ask):`gh pr create`、`gh pr merge`、`gh issue comment`、
`gh release create`、`gh api -X POST/PATCH/DELETE`。

## playwright-cli(浏览器)

```bash
playwright-cli open https://example.com
playwright-cli goto https://example.com/path
playwright-cli snapshot            # 拿元素 ref,后续点击/填表要用
playwright-cli find "登录"
playwright-cli screenshot --filename page.png
playwright-cli -s=<session> goto https://example.com   # 多会话
```

只读放行:`open`、`goto`、`snapshot`、`find`、`screenshot`、`tab-list`。
需确认:`eval`、`click`、`fill`、`type`、`upload`、`cookie-*`、`state-*`、`delete-data`。

## context7(库文档)

```text
context7_resolve-library-id({ libraryName: "Next.js", query: "middleware 怎么配" })
context7_query-docs({ libraryId: "/vercel/next.js", query: "middleware 匹配规则", language: "TypeScript" })
```

- 一次一个概念;多主题拆多次调用。
- 已知版本直接 `/org/project/version`,跳过 resolve。
- 连查 3 次仍不完整 → 直接 `fetch_content` 抓官方文档页。

## grep.app(真实用法)

```text
grep_searchGitHub({ query: "getServerSession(", language: ["TSX"], repo: "vercel/" })
```

- `query` 必须是会出现在文件里的字面代码,不是关键词。
- 结构/跨行:`useRegexp: true` + `(?s)`。
- 结果是采样:判断“有没有”,不数比例。零结果先放宽 pattern 再判不存在。

## deepwiki(公开仓库综述)

```text
mcp__deepwiki({ tool: "read_wiki_structure", args: { repoName: "owner/repo" } })
mcp__deepwiki({ tool: "ask_wiki_question", args: { repoName: "owner/repo", question: "HTTP 重试在哪一层" } })
```

- 先看目录再问;`read_wiki_contents` 是几十万字符,最后一招。
- 只覆盖公开且已索引仓库;wiki 滞后于最新提交。
- 当事实用的结论必须回源码核对。

## Failure fallbacks

| 症状 | 动作 |
|---|---|
| codegraph 无索引 / 二进制缺失 | `status` 确认 → `init` 或给安装命令 → 退回 `rg` |
| pi-lens 工具不在列表 | `pi_lens_activate_tools`,下一轮再调 |
| MCP `requires approval...` | 不重试,换本地路径,回答里标注降级 |
| 工具名/参数记不清 | `mcp({ search: "…" })` → `mcp({ describe: "…" })` |
