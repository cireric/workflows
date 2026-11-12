---
name: hn-collect
description: Use when the user wants to collect, archive, or catch up on Hacker News top or high-value stories, or maintain a running HN knowledge base — e.g. "HN 今天有什么值得看的", "收集 HN 热帖", "HN 归档", "catch me up on Hacker News". Also use when searching a previously collected HN archive.
---

# HN 热帖收集

## 概览

三个脚本 + 一份 JSONL 档案：`collect.mjs` 取数评分落盘，`query.mjs` 只读检索，`curate.mjs` 分层与清理候选。**分数由脚本算，你只负责调用和打标。**

用户问「这个技能怎么用 / 能做什么 / 参数是什么意思」时，读同目录的 `USAGE.md` 并据此回答——那是面向人的完整手册，不要凭记忆复述。

**核心原则：不要自己写取数、不要自己发明评分、不要自己定筛选门槛。** 这个 skill 的全部价值在于「全站扫描 + 可复现的排序 + 跨次累积」，任何一环自己重写都会退化成「抓首页 + 拍脑袋排序」——那是别人已经做过、且被证明会漏掉早期好帖的做法。

## 何时使用

- 用户要「HN 今天/最近有什么值得看的」「收集 HN 热帖」「建 HN 档案」「catch up on HN」
- 用户要「按主题/标签查我之前收的 HN」
- 用户要定期跑一次收集

**不使用**：只要一次摘要（那是一次性写作任务）；要搜特定关键词（用搜索类工具）；用户只想看首页那 30 条（明确说明这不是本 skill）。

## 怎么跑

`<skill base directory>` 是本 SKILL.md 所在目录，DSH 会在加载时注入这一行。**CWD 千变万化，绝不能用相对路径。**

```
node "<skill base directory>/scripts/collect.mjs" --out <工作区>/docs/hackernews
```

默认参数已经调好（48h 窗口 + 6h 新鲜窗口、`--top 20`、`--min-gravity 0.2`、`--late-reserve 4`、`--min-interval 6h`）。**先按默认跑**；用户要求更多时才调 `--top`。

`--top` 是**每次运行的入库配额**，不是档案上限。所以 `--min-interval 6h` 会拦住「同一天跑两次」——第二次只更新已有条目、不新增，并给 stderr 告警。要补档就显式加 `--min-interval 0`。**不要为了「多收点」反复重跑**：那只会把 2 分的帖也收进来。

跑完读 stdout 的三行摘要，然后：

1. 读 `<out>/new.json`（待打标队列，按分数降序）
2. 每批最多 15 条，为每条从下面的词表选 1–3 个标签 + 写一句中文备注
3. 写入 `<out>/review.json`，形如 `{"50019911":{"tags":["infra"],"note":"Cloudflare 收购 Deno"}}`
4. 下次 `collect.mjs` 运行时会自动合并并清空它

**打标不决定去留。** 入库完全由分数决定；你只加语义层。

## 受控标签词表（只能用这些）

| 标签 | 含义 |
|---|---|
| `ai` | 模型、训练、推理、AI 产业 |
| `infra` | 云、网络、数据库、分布式系统、运维 |
| `security` | 漏洞、攻击、供应链安全 |
| `privacy` | 追踪、加密、监管下的个人数据 |
| `web` | 浏览器、前端、Web 平台 |
| `languages` | 编程语言、编译器、类型系统 |
| `hardware` | 芯片、设备、嵌入式 |
| `science` | 论文、研究、自然科学 |
| `business` | 融资、收购、公司战略 |
| `policy` | 法律、政府、地缘 |
| `culture` | 行业文化、职业、社区 |
| `other` | 以上都不沾；此时 `note` 必须写清是什么 |

词表外的标签会被脚本丢弃并告警。要加新标签，先改这张表。

## 检索

```
node "<skill base directory>/scripts/query.mjs" --out <工作区>/docs/hackernews [--tag security] [--top 20] [--since 7d] [--all] [--json]
```

**永远不要为了回答「我之前收过什么」而去读整个 archive.jsonl**——那是几千行，一次就吃掉大量上下文。`query.mjs` 默认按 `last_seen` 降序（最近的先看），`--json` 给机器读。

**默认只查最近 30 天**（按 `last_seen`）。档案只增不减，默认视图必须有界；要看更早的加 `--since 90d` 或 `--all`。回答「我收过什么」时，先说清你用的是哪个窗口。

## 分层与清理

`curate.mjs` 按 `first_seen` 把档案分成热（≤14 天）/ 温（≤90 天）/ 冷（>90 天），并列出清理候选：

```
node "<skill base directory>/scripts/curate.mjs" --out <工作区>/docs/hackernews [--apply]
```

候选要**三条同时成立**：`age > 90d`、`observations ≤ 1`、`note` 为空。默认 dry-run 只报告；`--apply` 先备份 `archive.jsonl.bak.<时间戳>`，再把候选移到 `archive-cold.jsonl`（冷档，数据不丢）。

- **不要用 `score` 当清理门槛**：它是时点快照，跨条目不可比。
- **不要把 `--min-age-days` 调到很小**：新收的帖 `observations` 也是 1，会连同最新一批一起被当成噪音。
- 想少收就调 `--top` / `--min-gravity`（入口控制），而不是事后删（出口清理）。

## 自检（可选）

技能自带测试，全在 `scripts/tests/`，零外部依赖、不联网：

```
node "<skill base directory>/scripts/run-tests.mjs"
```

改过脚本后跑一次，必须 107 条全绿。

## 档案在哪

`<工作区>/docs/hackernews/`，五个文件：`archive.jsonl`（累积档）、`new.json`（待打标）、`review.json`（你写）、`.state.json`（上次成功时间）、`index.html`（给人看的单页视图；每轮 collect 结束自动重新生成，不用手动跑）。跑过 `curate.mjs --apply` 之后会多出 `archive-cold.jsonl`（冷档，只读归档）。

如果工作区有 `AGENTS.md` 规定文档目录，跟随其约定并用 `--out` 指过去。

## 常见走偏（RED 基线实测，每条都真的发生过）

| 走偏 | 为什么错 | 正确做法 |
|---|---|---|
| 抓 `hacker-news.firebaseio.com/v0/topstories.json` | 那是**首页排名**，不是全站。5 小时 150 分但没上首页的帖永远看不到 | 用 `collect.mjs`（内部走 Algolia `search_by_date` 按时间翻页） |
| 自己写打分公式（`(points+0.6c)/(age+2)^1.5` 之类） | 每题一个系数，事后无法复现，也无法跨次比较 | 分数已算好，直接从 `new.json` 读 |
| 自己定 `score>=40 && comments>=8` 这类硬门槛 | 流量低谷那天会一条都收不到；门槛还挡住了早期帖 | 门槛只是噪音地板，限量阀是 `--top` |
| 用正则词表给标题打标 | 一篇讲「LLM 成本下降导致裁员」的帖会被标成 ai+business+career，噪声大 | 用上面的 12 个标签 + 一句话备注 |
| 把 120 条候选读进上下文再筛 | 违背「几乎不消耗上下文」；脚本已经筛过了 | 只读 `new.json`（≤ `--top` 条） |
| 用 `cat archive.jsonl` 回答检索问题 | 几千行进上下文 | 用 `query.mjs` |
| 自己拍一个「score 低于 X 就删」的清理规则 | score 是时点快照，跨条目不可比；而且会先删掉最新那批 | 用 `curate.mjs` 的默认判据（age + observations + note） |

## 红旗 — 出现即停手

- 你正在写 `fetch('https://hacker-news.firebaseio.com...')`
- 你正在为「值得看」设计一套自己的评分
- 你打算 grep 整个 archive.jsonl
- 你在 `review.json` 里写了词表外的标签
- 你为了让「结果更多」而调 `--window` 到几天以上（Algolia 单查询上限 1000 条，翻不全会静默丢最老那段）
- 你正在用 `score` 给档案定去留门槛（那是清理判据里明确禁止的一项）
- 你准备手改 `archive.jsonl` 删行（要用 `curate.mjs --apply`，它会备份并写冷档）