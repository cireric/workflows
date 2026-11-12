---
name: mcp-routing
description: 外部知识查询的路由。**调用 context7_*、grep_searchGitHub、mcp__deepwiki 或 web_search 之前，先用 read 打开本 skill 的 SKILL.md**（里面写了选哪个源、参数怎么填、以及本地优先与隐私红线）。Use when 查第三方库/框架的当前 API 与配置写法、真实代码用法、公开 GitHub 仓库的架构，或不确定一个"查一下"的问题该走本地还是外部。不用于本仓库代码、私有代码与私有仓库信息。
---

# MCP 外部知识路由

两个前提：**先本地，后外部**；**先窄，后宽**。

> 前置：`~/.pi/agent/mcp-adapter.json` 里已配好 context7 / grep / deepwiki（工具名 `context7_*`、`grep_searchGitHub`、`mcp__deepwiki`）。名字对不上时走 §3，改配置见 `references/maintenance.md`。

## 0. 先定问题类型，再决定源

| 问题是什么 | 源 | 为什么是它 |
|---|---|---|
| 本仓库/本机的代码；pi 自身、扩展、CLI 的用法 | `codegraph_explore` / `read` / `rg`；本地 docs 与包 README | 答案在本地，外发只是浪费 |
| 第三方库/框架**应该怎么写**、配置项、版本变更 | **context7** | 官方文档切片，带版本 |
| 别人**实际怎么写**、真实调用长什么样 | **grep_searchGitHub** | 百万级公开仓库的字面代码检索 |
| 公开仓库**内部怎么组织**、某功能在哪个模块、为什么这么设计 | **mcp__deepwiki** | 对整仓做过索引，能直接定位到模块 |
| 非代码事实、新闻、没文档站的项目 | `web_search` / `fetch_content` | 泛网 |

**先看问题类型，不是从第 1 行往下爬。** 问“golang/go 里 GODEBUG 在哪解析”属于第 4 行（仓库内部实现），
应该直接 `ask_wiki_question`；拿 grep 逐行扫只是在用检索代替理解，十几次调用也拼不出调用链。
“本地优先”只意味着：**能靠本地数据回答的，不发外部请求**；它不意味着“先试 grep 再试 wiki”。

**隐私**：私有代码、内部仓库名、密钥、未公开 API 一律不进 query，先抽象成 `getServerSession(` 这类通用片段。

## 1. 调用配方

### context7（顺序不能反）

1. `context7_resolve-library-id({ libraryName: "Next.js", query: "怎么配置 middleware" })`
   - `libraryName` 用官方大小写与标点：`Next.js` 不是 `nextjs`，`Three.js`、`Customer.io`；`query` 写真实问题，参与排序。
2. `context7_query-docs({ libraryId: "/vercel/next.js", query: "middleware 如何匹配路由", language: "TypeScript" })`
   - 一次一个概念，多主题就多调一次；别把 "routing 和 auth 和 caching" 塞进一个 query。
   - 已知版本直接传 `/org/project/version`（如 `/vercel/next.js/v16.2.9`），跳过第 1 步。
- **查不到这个库**（resolve 返回空或全不相关）：转 grep，再不行 `web_search`；不要换拼写反复 resolve（上限 3 次）。

### grep（direct 工具）

`grep_searchGitHub({ query: "useState(", language: ["TSX"], repo: "vercel/ai" })`

- `query` 必须是会出现在文件里的字面代码：`getServerSession(`，不是 "next auth usage" 也不是问句。语义/结构模式加 `useRegexp: true`，多行加 `(?s)`。
- 过滤器：`repo`（支持 `vercel/` org 前缀）、`path`（支持 `/route.ts` 后缀片段）、`language`、`matchCase`、`matchWholeWords`。
- 结果**有上限、是被截断的采样**且没有翻页：用来判断"还有没有这种写法"，**不要**用来数比例或"有多少仓库在用"。
- 零结果不等于不存在：换更短的模式 / 去掉过滤器 / 关 `matchWholeWords` 再试一次。

### DeepWiki

| 需求 | 调用 |
|---|---|
| 先看有哪些主题（秒回，用来决定问什么） | `mcp__deepwiki({ tool: "read_wiki_structure", args: { repoName: "owner/repo" } })` |
| 问具体实现（默认选它） | `mcp__deepwiki({ tool: "ask_wiki_question", args: { repoName: "owner/repo", question: "…" } })` |
| 通读整篇 wiki（几十万字符，最后一招） | `mcp__deepwiki({ tool: "read_wiki_contents", args: { repoName: "owner/repo" } })` |

- 问题要窄（"HTTP 层重试逻辑在哪个模块、参数怎么传"），不要"讲讲这个项目"；`repoName` 可传数组（≤10）做对比。
- **只覆盖公开仓库，且 wiki 通常滞后于最新提交**：返回 not found / 空目录就是没收录，转 grep 或 `fetch_content` 抓 README/docs；近期的行为别信 wiki。
- 答案 15–25s 且是 AI 摘要：慢是服务端在生成，**别重发**；结论要落到文件/符号时，用 grep 或 `fetch_content` 复核。
- 仅当工具列表里没有 `mcp__deepwiki` 时才用备用形式：`mcp({ tool: "deepwiki_ask_wiki_question", args: {…} })`。

## 2. 组合与收尾

- **一次只用一个主源**，拿到答案就写；不要把三个源都跑一遍当“保险”。
- **grep 是定位工具，不是穷举工具**：连打 5 次还没定位到，就应该换成 `ask_wiki_question` 问“这块在哪个模块、怎么串起来”。
- **交叉验证**：文档说“已废弃”时，用 grep 确认真实仓库里**还在不在用**（是/否，不是比例）。
- **给出处**：回答里点明来源（"context7 /next.js v16"、"grep.app 上 3 个仓库"、"DeepWiki 摘要，未复核源码"）。
- **同一源 3 次无进展** → 换源或直接问用户。

## 3. 失败时

| 症状 | 动作 |
|---|---|
| `requires approval, but no interactive UI is available` | 不重试，直接换源；确实必须用该源就把结论交回父会话或报告用户 |
| 工具名找不到 / 参数不明 | `mcp({ search: "…" })` → `mcp({ describe: "…" })`；或 `mcp({ server: "deepwiki" })` 列清单 |
| 连不上 / 5xx / 要重连 | `mcp({ connect: "deepwiki" })`；grep.app 的 500 多半是 pattern 括号不配平，补成完整片段再试 |

改配置、加 server、权限规则、日志与缓存：`references/maintenance.md`（运维向，日常查询不用读）。
