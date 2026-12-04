---
name: hn-collect
description: 'Use when the user wants to collect, archive, or catch up on Hacker News, or maintain and search a running HN knowledge base — e.g. "HN 今天有什么值得看的" "收集 HN 热帖" "HN 归档" "catch me up on Hacker News" "我收过的 HN 里有没有 X" "HN 档案清一下". Trigger for whole-site catch-up — after days away, early stories that never reached the front page, tag/time/score lookups in an existing archive, and pruning an archive that grew too large. Also use when the user asks how this HN collection works or what one of its flags means. Not for a one-off summary of a single link, or for searching the live web.'
---

# HN 热帖收集

Hacker News 的首页榜只记录「此刻的排名」：没上榜的好帖，以及你上次看过之后冒头又沉下去的帖，都抓不回来。这个技能按时间扫全站、用固定公式打分、把每轮取舍落成 JSONL 档案——于是「今天值得看什么」和「我以前收过什么」都变成可重算的查询。

**档案是产品，叙述只是投影。** 分数、排序、去留都由脚本算；agent 做的是调用、打标、把取舍如实报出来。自己取数或自拟门槛，就会退化成「抓首页 + 拍脑袋排序」——首页只看得见已经排上去的帖，早期好帖在你看清它之前就沉了。

## 契约

| 事实 | 来源 | 规则 |
|---|---|---|
| 候选池 | Algolia `search_by_date` 按 `created_at` 翻页 | 主窗 48h + 新鲜窗 6h；任一页失败整轮作废，不落半截数据 |
| 分数 | `scripts/lib/score.mjs` | `gravity = (points-1)/(age_h+2)^1.8`，加 `0.3 × 评论/小时`；时点快照，跨条目不可比 |
| 入库 | 分数降序 + `--top` 配额 | 24h 以上且 300 分以上的迟到爆款最多占 `--late-reserve` 个名额 |
| 去重 | `url_key` 归一 | 同 URL 多次投稿都保留，`duplicate_of` 指向最早那条 |
| 标签 | 12 个受控标签 | 词表外丢弃并告警；只写 note 不算打标完，条目仍是 pending |
| 清理 | `curate.mjs` 三条同时成立 | `age > 90d`、`observations ≤ 1`、`note` 为空；`--apply` 先备份再移入冷档，不删除 |

## 工作流

命令里的 `<skill base directory>` 指本技能目录。CWD 每轮都不同，路径一律写成绝对的。工作区 `AGENTS.md` 约定了文档目录时，跟随其约定并用 `--out` 指过去。

**1. 收集** —— 默认参数已调好，先按默认跑。

```bash
node "<skill base directory>/scripts/collect.mjs" --out <工作区>/docs/hackernews
```

`--top` 是每轮入库配额，不是档案上限；要更多才调它。`--min-interval 6h` 挡住 6 小时内的重跑——这段时间里只更新已有条目、不新增，并给 stderr 告警；要补新帖才显式加 `--min-interval 0`。

隔了超过 56 小时的缺口：用 `--now` 指向每段末尾，按 48–56h 一段从最早正序补，最后一段指回当前时间，直到 stderr 不再报「未覆盖」。跑完转述 `[collect]` 摘要：正常运行给过阈值 / 入库 / 未入库，「间隔不足」运行给「过阈值候选 N 条待下次入库」。

**2. 打标** —— 收集后立刻做，否则条目停在 pending。

读 `<out>/new.json`（按分数降序，含历史积压，可能多于本轮 `--top`）。每批最多 15 条，分批读完，为每条从词表选 1–3 个标签、写一句中文备注，累积写入 `<out>/review.json`：

```json
{"50019911": {"tags": ["infra"], "note": "Cloudflare 收购 Deno"}}
```

`review.json` 要到下一次 `collect.mjs` 运行才合并进档案，所以写完跑一次 `--merge-only`：只合并标签、刷新 `new.json` 与 `index.html`，不联网、不写 `.state.json`，因此不会挡住之后的正常收集。

**3. 检索** —— 内容检索走 `query.mjs`；只数行数用 `wc -l`。

```bash
node "<skill base directory>/scripts/query.mjs" --out <out> [--tag security] [--q cloudflare] [--since 7d] [--all] [--include-cold] [--sort seen|score|points|created] [--top 20] [--json]
```

默认只看最近 30 天（按 `last_seen`），只搜热档。`--all` 取消窗口并**包含冷档**；`--include-cold` 在指定窗口内也带上冷档。`--q` 是标题 / URL / 备注的子串匹配，可与 `--tag`、`--since` 叠加。多标签重复 `--tag`，默认任一命中，`--tag-mode and` 要求全中；`--sort` 默认 `seen`；`--count` 只输出条数（不受 `--top` 限制）。回答「我收过什么」时，先说明用的是哪个窗口，再给结果。

**4. 清理** —— 只走 `curate.mjs`。

```bash
node "<skill base directory>/scripts/curate.mjs" --out <out> [--apply] [--no-render]
```

默认 dry-run，只报告热 / 温 / 冷分层与候选名单。名单给人看过、得到确认再加 `--apply`；它会先备份 `archive.jsonl.bak.<时间戳>`（默认只留最近 5 个，`--keep-backups` 可调），然后把候选移入冷档，并默认自动重渲染 `index.html`（`--no-render` 关闭）。需要冷档视图时再跑 `render --include-cold`；页面太大时用 `render --max-cards 500` 只渲染分数最高的 N 条。

## 受控标签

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
| `other` | 以上都不沾；此时 note 必须写清是什么 |

词表外标签会被丢弃并告警。新增标签要同时改 `scripts/lib/review.mjs` 的 `VOCAB` 和这张表。

## 判断规则

- **扫全站时间线，不抓首页榜。** 首页只反映排名，5 小时 150 分但没上榜的帖在那里永远看不到；`collect.mjs` 按发布时间翻页才捞得到早期好帖。
- **分数与门槛归脚本。** 每轮自拟系数事后无法复现，也跨次不可比。要更多结果调 `--top`，要更严调 `--min-gravity`。
- **标签只加语义，不参与去留。** 入库由分数决定；拿打标当筛选会让档案变成「我看过的」而不是「值得看的」。
- **入口控制优于出口清理。** 嫌吵就在收的时候调门槛，别事后删——今天判为噪音的，改天可能是信号。
- **检索有界。** `archive.jsonl` 几千行，默认 30 天窗口 + `query.mjs` 的表格输出足够回答「收过什么」；要更早的显式加 `--since 90d` 或 `--all`，并把窗口写进答案。
- **冷档是档案的一部分。** `curate --apply` 只把老条目移到 `archive-cold.jsonl`：`query --all` 会搜到，`render --include-cold` 会显示。默认视图只读热档，避免页面被历史撑大。
- **清理判据只用可跨轮比较的字段。** `score` 是时点快照；`observations` 才是在噪音地板以上活了几轮。`--min-age-days` 调小会把刚收的新帖（`observations` 也是 1）一起当噪音。
- **窗口控制在 48–56h。** Algolia 单查询上限 1000 条；实测 72h 已逼近上限（复核 998 条，且随帖子涨分继续增加），再长就会被静默截掉最老一段。补档按 48–56h 分段。

## 完成判据

- **收集完成**：退出码 0，stdout 的 `[collect]` 摘要齐全，且正常运行下 `过阈值 = 入库 + 未入库`（「间隔不足」运行除外）；`new.json` 条数等于 pending 数；补档时 stderr 不再出现「未覆盖」区间。
- **打标完成**：`new.json` 每条都在 `review.json` 里出现，各有 1–3 个词表内标签和一句 note，没有词表外标签；跑过 `--merge-only` 后 `pending` 为 0。
- **检索完成**：内容检索的结果来自 `query.mjs` 而非读档案（只计数用 `wc -l`）；答案写明窗口；条数不超过 `--top`，被截断时说明；查全部历史用 `--all`（含冷档）。
- **清理完成**：先给 dry-run 名单，确认后才 `--apply`；报出备份文件名与冷档条数；`--apply` 后 `index.html` 已自动重生成（`--no-render` 时说明原因）；需要冷档视图时跑过 `render --include-cold`。
- **改过脚本**：`node "<skill base directory>/scripts/run-tests.mjs"` 退出码 0、`fail 0`。

## 定时任务

无人值守时按默认参数跑、显式传绝对 `--out`，不提问。退出码非 0 就原样报错并停下，不要拿半截结果打标；成功则打标、报三数、给档案路径。「间隔不足」的告警是设计好的保护，不要为了多收而反复重跑。

## 参考

- `references/USAGE.md` —— 全部参数、字段表、故障处理。用户问「这个技能怎么用 / 参数是什么意思」时读它并据此回答，不要凭记忆复述。
- `scripts/tests/` —— 零外部依赖、不联网；改评分、选择、解析或渲染逻辑必须重跑。
