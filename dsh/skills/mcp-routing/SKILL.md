---
name: mcp-routing
description: 在 MCP 与本地 CLI 之间做工具选型：本地 CLI 优先，MCP 只用于本地根本不存在的远端知识（context7 查库文档、gh_grep 搜公开代码、deepwiki 看仓库综述）。当你要查库/框架的官方文档与 API 用法、找真实项目里的代码写法、判断陌生仓库的分层，或在 gh / codegraph / playwright-cli / web_search 与 MCP 之间犹豫时，先读本技能（哪怕只是问「这个有没有本地替代」）。Read this before any mcp__* call or any tool-choice question about docs, code search, repository overview, or browser automation.
license: MIT
compatibility: 面向 DeepSeek Harness（DSH）web profile。MCP 依赖 dsh-mcp-client 插件，本地 CLI 依赖 PATH。
metadata:
  author: Eric
  version: "1.4.0"
---

# MCP 路由

## 规则（一句话）

**本地能做的用本地；MCP 只用于「外部知识查询」——本地根本不存在的远端知识。**
判断顺序：本机 CLI → DSH 内置/插件工具 → MCP。

为什么：MCP 多一次网络跳转和 schema 开销，失败点在远端且不可控；CLI 可组合、可管道、可离线、结果可复现。MCP 的唯一价值是把远端知识库搬进上下文（库文档、公开代码、仓库综述）。

## 决策表

| 需求 | 首选 | 备选 | 不要 |
|---|---|---|---|
| 库/框架官方文档、API 用法、版本迁移 | MCP `context7` | `web_search` + `web_fetch` | 凭记忆写 API |
| 搜公开 GitHub 代码、找真实用法 | MCP `gh_grep` | `gh search code` | 编造示例 |
| GitHub 仓库操作（PR / issue / release / Actions / 任意 API） | `gh` CLI | — | GitHub MCP |
| 浏览器自动化、截图、填表、页面快照 | `playwright-cli` | `read_page`（只需读文本） | Playwright MCP |
| 网页搜索 / 抓取 | `web_search` / `web_fetch`（modsearch 供电） | `read_page` | exa MCP |
| 代码结构、符号、调用链、影响面 | `codegraph` CLI（或 `codegraph_*` 工具） | 精确 grep | 全仓库通读 |
| 第一次接触陌生仓库，要「这项目分几层」 | MCP `deepwiki`：先看结构再问 | `gh` + 本地阅读 | 把生成物当事实 |
| 查仓库自带文档 / 具体某行代码 | `gh api` 取文件、本地 `read`/`grep` | clone | 拿 deepwiki 代替源码 |

## 1. 先确认 MCP 现状，别背表

挂载了哪些 server，以 `~/.dsh/profiles/web/cordis.patch.yml` 里的 `serverName` 为准（改这个文件会热加载，不必重启）。某个 server 是否活着，用 `list_mcp_resources('<server>')` 验一下最快——有返回即通。

下面是 2026-11-09 的快照，仅供快速对照；和实际不一致时以现场查询为准：

| serverName | URL | 工具 |
|---|---|---|
| `context7` | `https://mcp.context7.com/mcp` | `resolve-library-id`、`query-docs` |
| `gh_grep` | `https://mcp.grep.app` | `searchGitHub` |
| `deepwiki` | `https://mcp.deepwiki.com/mcp` | `read_wiki_structure`、`read_wiki_contents`、`ask_wiki_question` |

## 2. context7（库文档，唯一高频 MCP）

1. `resolve-library-id(libraryName, query)` → 得到 `/org/project`（或 `/org/project/version`）。
2. `query-docs(libraryId, query, language)` → 只问**一个**概念；多概念拆成多次调用。

纪律：

- 问到第三次还没拿到完整答案，通常说明这个库不适合走 MCP——换 `web_fetch` 直接抓官方文档页更快。
- 不把密钥、私有代码、内网地址放进 query。
- **本机已装的库先看本地**：`node_modules/**/index.d.ts`、源码、`package.json` 版本，比文档的 latest 更准（你锁的可能是旧版）。

## 3. gh_grep（公开代码搜索）

搜的是**字面代码**，不是关键词：

```
✅ 'useState('  'export function'  'CORS('
❌ 'react tutorial'  'best practices'
```

参数：`useRegexp=true` 配 `(?s)` 做跨行；`language=['TypeScript','TSX']`；`path='/route.ts'`；`repo='vercel/next.js'`；`matchCase`、`matchWholeWords` 收窄。

目的是拿到正确写法，不是做统计——1～3 个真实用例就够，继续翻只是重复消耗上下文。

## 4. deepwiki（仓库综述，按需）

它是「别人替你先读了一遍仓库」：把公开 GitHub 仓库切成章节写成的 wiki，不是仓库自带文档，clone 拿不到。

用法：`read_wiki_structure(repoName)` 看目录 → 只对相关章节 `read_wiki_contents` 或 `ask_wiki_question`。别一上来就 `read_wiki_contents` 全量，那是几十页。

边界：

- **只覆盖公开且已被索引的仓库**；私有仓库、刚建的新仓库没有。
- **AI 生成的二手内容，可能串版本**。实测：问 DSH 的工具如何进入 prompt，它把 0.2.1 的 `PromptAssembly` 与 0.2.2 的「tools 归 provider 所有」揉在一起。
- 因此：定位、扫盲、建立地图可以用它；**当事实用的结论必须回源码核对**（`gh api` 打开对应文件，或本地 `read`/`grep`），别把它的措辞当接口签名。

## 5. 本地 CLI：用到哪个读哪个

细节在 [references/local-cli.md](references/local-cli.md)，按需加载，不必提前读（gh / codegraph / playwright-cli / web 工具四节，含具体命令）。先记住三条最常用的：

- GitHub 写操作（评论、PR、merge）走 `gh`，先确认再执行。
- 符号级导航先用 `codegraph status [path]` 看有没有索引，没有就先建。
- 只读文本的页面用 `read_page`，不要开浏览器。

## 6. 失败处理

- **MCP 超时/不可达** → 换本地或 web 路径，并在回答里说明「用了降级路径/未验证」。
- **CLI 缺失** → 直接给安装命令；不要因为缺 CLI 就退回 MCP（那会让下次也缺）。
- **结果为空** → 依次确认：索引是否存在（codegraph）、语言/路径过滤是否过窄（gh_grep）、仓库/分支是否正确（gh）、仓库是否被 DeepWiki 索引，再换工具。
- **需要写操作**（GitHub 评论、发 PR、装插件）→ 先确认再执行，不走 MCP。
