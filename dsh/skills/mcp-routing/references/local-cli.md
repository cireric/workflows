# 本地 CLI 速查

从 `SKILL.md` 的「5. 本地 CLI」进入。只读你需要的那一节。

## gh（已登录，scopes: repo / read:org / gist）

```bash
gh search code "sanitizeHtml(" --language ts --limit 20   # 替代 github MCP 代码搜索
gh search repos "dsh plugin" --limit 10
gh search prs "fix memory leak" --repo owner/name
gh pr view 123 --json title,body,files,reviews,state
gh pr diff 123
gh pr checks 123
gh issue view 123 --comments
gh release view v1.2.3 --json body
gh api repos/owner/name/pulls/123 --jq '.state'           # 任意 REST，--paginate 翻页
```

写操作（comment / review / PR / merge）先确认，再执行。

注意：`gh search code` 走的是 GitHub 旧版代码搜索，**不支持 regex**（`gh search code --help` 原文如此），结果也可能与网页不一致。要正则 / 精确模式 / 跨仓库用法参考，用 `gh_grep`。

## codegraph

先看有没有索引——没有就先建（会写 `.codegraph/`）：

```bash
codegraph status [path]        # initialized? lastIndexed?
codegraph init [path]          # 首次建索引
codegraph sync [path]          # 改过代码后增量同步
```

查（**替代「通读仓库」**）：

```bash
codegraph query "auth token" -l 20 -k function     # 符号搜索；-j 出 JSON
codegraph explore "支付 checkout 流程" --max-files 6   # 一片区域的源码 + 调用路径
codegraph node applyPatch                          # 单个符号源码 + 调用者/被调用者
codegraph node -f src/a.ts --offset 40 --limit 60  # 按行读文件 + 依赖
codegraph callers applyPatch                       # 谁调用它
codegraph callees applyPatch                       # 它调用谁
codegraph impact applyPatch                        # 改动影响面
codegraph affected src/a.ts src/b.ts               # 受影响的测试
```

本机没有 LSP：需要符号级导航（定义 / 引用 / 实现）就用 `codegraph node` + `callers` + `callees`，再补 grep；不要为此装 LSP 插件。

CLI 与 DSH 里的 `codegraph_*` 工具同源、能力等价：装了 `@jiangzhenguo/dsh-codegraph` 才有那 4 个工具（`surface: core` 只开 `status/init/sync/explore`），插件卸载后 CLI 照常可用（插件没有 dependencies，不打包 CLI）。**不要跑 `codegraph install`**——那是把 codegraph 装成 MCP server，与 MCP 路由的方向相反。

## playwright-cli（`playwright-cli --version` 可验证）

给 agent 用的精简浏览器驱动，按引用操作，不加载大 schema：

```bash
playwright-cli open https://example.com
playwright-cli snapshot                 # 拿到 e1/e2… 元素引用
playwright-cli click e3
playwright-cli fill e5 "user@x.com" --submit
playwright-cli type "search query"
playwright-cli find "Sign in"           # 在快照里定位
playwright-cli eval "document.title"
playwright-cli close
```

另有 `goto / go-back / reload / hover / select / check / uncheck / upload / drag / drop / resize / press / dialog-accept / attach`；并发或隔离用 `-s=<session>`。要静态截图或 PDF，用主包：`npx playwright screenshot <url> <out.png>`、`npx playwright pdf <url> <out.pdf>`。

未安装的机器：`npm i -g @playwright/cli`（bin 名 `playwright-cli`），浏览器 `npx playwright install chromium`。

只读文本的页面不要开浏览器——`read_page` 更快。

## web 工具

- `web_search(queries[])`：1–4 条查询合并返回，附 URL。
- `web_fetch(url)`：原始文本；拿到 404/空壳再换路径。
- `read_page(url, query)`：结构化摘要 + 出链，JS 渲染页优先用它。
- `x_search(query)`：X/Twitter 帖子与舆情。

有这些就够，不需要 exa MCP。引用外部内容时给 markdown 链接。
