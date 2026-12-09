# GitHub Trending 技能使用手册

面向人的完整说明。技能给 agent 用，这份给你用。

## 它做什么

每天把 `github.com/trending` 的 daily / weekly / monthly 三档榜单存成 JSONL 档案，并按固定口径生成中文日报、周报、月报。回答两个问题：**现在有哪些项目值得看**，**这段时间 GitHub 在往哪走**。

不做：实时监控、个性化推荐、刷榜判定。

## 目录

```
~/.dsh/skills/github-trending/     技能本体
  scripts/collect.sh               采集入口（取 token → 调 collect.mjs）
  scripts/collect.mjs              抓取 + 补全 + 分类 + 落盘
  scripts/analyze.mjs              只读聚合，出 Markdown 报告
  scripts/query.mjs                只读检索
  scripts/lib/                     fetch / parse / store / taxonomy / metrics / stats
  scripts/tests/all.mjs            单进程跑全部测试
  scripts/fixtures/                真实页面快照，parser 测试用

docs/github-trending/              数据（跟着工作区走）
  data/2026-12-02.daily.jsonl
  data/2026-12-02.weekly.jsonl
  data/2026-12-02.monthly.jsonl
  reports/2026-12-02-daily.md
  reports/2026-W49-weekly.md
  reports/2026-12-monthly.md
```

## 采集

```bash
bash scripts/collect.sh --out docs/github-trending --since all
```

| 参数 | 说明 |
|---|---|
| `--out <dir>` | 数据根目录，默认 `GITHUB_TRENDING_DATA` 或 `config.local.json` 的 `dataDir` 或 `./docs/github-trending` |
| `--since all\|daily\|weekly\|monthly` | 抓哪几档，默认 all |
| `--date YYYY-MM-DD` | 落成哪天的快照，默认今天；补采用 |
| `--language <lang>` | 只抓某个语言榜，如 `python`。落成 `YYYY-MM-DD.<band>.<lang>.jsonl`，与全局榜互不覆盖；只接受字母数字和 `+ # . _ -`，自动转小写 |
| `--proxy <url>` | 临时覆盖代理；不传则读 `GITHUB_TRENDING_PROXY` 或 `config.local.json` |
| `--no-enrich` | 跳过 API 补全，只留页面字段 |
| `--min-interval <dur>` | 距上次快照不足该时长就跳过，默认 `6h`（同日重跑会覆盖，等于换了一份事实） |
| `--force` | 忽略 min-interval；覆盖会记一行 `data/.overwrites.jsonl` |

退出码：`0` 正常，`2` 部分补全失败，`3` 抓取失败，`4` 页面无条目需人工核对。抓取失败留 `data/.failed-<date>-<since>.json`，下次带着这个日期补采即可。

`4` 是「抓取成功但页面上一个 `<article class="Box-row">` 都没有」。页面自己给了判据：空榜会渲染空状态文案。有文案 → 可确认该榜此刻确实为空（`confirmed_empty: true`）；无文案 → 疑似页面改版（`confirmed_empty: false`），两者处理方式相反。此时写 `data/.review-<date>-<since>.json`，里面带 `page_url`、响应字节数和三条核对步骤；不写快照、不重试。把 `page_url` 原样交给用户打开确认：页面有条目 → 技能解析器跟不上结构（存 HTML 更新 `scripts/fixtures/`，再改 `lib/parse.mjs`）；确实为空 → 属页面事实，删掉该标记后按需处理。采集成功会清掉同日同档的 `.review-*`。

`analyze.mjs` 另有退出码 `1`：分析失败。常见于 daily 档缺失——日报当天没有 daily 快照，或周报/月报窗口内一条 daily 都没有。此时**不会**生成报告，也不会拿 weekly/monthly 的数字顶替；照实说缺哪一天的数据即可。

## 报告

```bash
node scripts/analyze.mjs --data docs/github-trending --format daily
node scripts/analyze.mjs --data docs/github-trending --format weekly  --window last-week
node scripts/analyze.mjs --data docs/github-trending --format monthly --window last-month
```

周报/月报按自然周期生成：`last-week` 取最近完整 ISO 周（周一~周日），`last-month` 取最近完整自然月（1 号~月末）。`7d/30d/90d` 仍可用于临时滚动快照。

| 参数 | 说明 |
|---|---|
| `--format` | `daily` / `weekly` / `monthly` |
| `--window` | `7d` / `30d` / `90d` / `all` / `last-week` / `last-month`；周报/月报用自然周期 |
| `--date` | 以哪天为窗口终点，默认**当天**；当天没有 daily 快照会报错退出，不回退到档案里最新那天 |
| `--out` | 指定输出文件 |
| `--json` | 输出指标原始值（含 `window.coverage`），不写报告 |

**三个核心指标怎么读**：

- **主题份额 + Δpp**：某类项目在本期样本里的占比，和上期比涨跌几个百分点。样本 <100 条时别当趋势，当快照看。
- **新仓占比**：90 天内创建的仓库占比。高＝榜单在推新人，低＝老项目在翻红。补全覆盖低于 60% 时显示 `—` 而不是 0%——那是数据缺失，不是结论。
- **上榜天数中位数 / 跨档重合数**：衡量「真热」还是「日抛」。中位数 1 天、跨档重合少，说明大部分是单日噪音。

报告头部会标注样本天数；不足 3 天会写明「趋势结论不可用」。头部同时给出 `数据覆盖 X/Y 天（Z%）`；月报覆盖率低于 50% 时标题会标「数据不足，仅快照」，可用 `--json` 的 `window.coverage` 复核。

报告末尾有一行**未分类（other）占比**：超过 15% 说明固定词表跟不上榜单了，该加类并升 `TAXONOMY_VERSION`——否则所有主题的份额都会被稀释。

**日报的四个判断段**（信号来自档案，不联网）：

| 段 | 依据 |
|---|---|
| 今天值得看的 | 首次上榜 / 名次跃升 / 相对体量增速，三个角度各取一条，理由跟条目走；近 3 天推过的会冷却，避免天天同一批 |
| 反常 | 主题占比偏离近 14 天均值 ≥8pp、热度 ≥ 当日中位数 2.5 倍、名次掉 ≥5 位 |
| 你可能错过 | 排名 >10 但相对体量增速进前 25%，或小众语言（近 30 天占比 <5%）里的高热度 |
| 不建议追 | 合集/教程类；只打标，报告里点名，档案不删 |

**周报的「新面孔与退潮」**：本周第一次出现且撑过 3 天的仓库占比（存活率），以及上周在榜、本周消失的条目。「新面孔」按**全历史**判定——两周前上过、这周回来的项目不算新人。

**推荐冷却期**：日报「今天值得看的」会跳过近 3 天推过的仓库，除非它出现新信号（首次上榜 / 名次跃升 ≥3 位）。记录在 `reports/.picks-history.jsonl`，想重置就删掉它。这也是为什么某天可能只推 1 个——榜单没换人时，宁可不凑数。

信号需要历史：第 1 天只有当期信号，第 2 天起才有「变化」类结论。`--json` 的 `signals` 字段给出同一批数字，写解读时用它。

## 检索

```bash
node scripts/query.mjs --data docs/github-trending --language python --top 10
node scripts/query.mjs --data docs/github-trending --repo langgenius/dify
node scripts/query.mjs --data docs/github-trending --category ai-agent --from 2026-12-01
```

## 定时任务

| 任务 | 时间 | 做什么 |
|---|---|---|
| 每日采集 | 每天 09:00 | `collect.sh --since all` + 日报 |
| 周报 | 周一 09:30 | 数据齐全则跳过采集，只跑 `analyze --format weekly --window last-week` |
| 月报 | 每月 1 号 09:30 | `analyze --format monthly --window last-month` |

定时 prompt 里必须写明「无交互模式」：不提问、失败留标记、下次补采。见 SKILL.md 对应章节。

## 本机配置

只在这台机器成立的值（代理、时区、数据目录）放技能目录下的 `config.local.json`，不要改 SKILL.md：

```json
{ "proxy": "http://<代理地址>:<端口>", "dataDir": "docs/github-trending" }
```

- 模板：`config.local.example.json`，复制成 `config.local.json` 再改成你的地址
- 没有配置文件也能跑，只是直连；直连被掐断时会提示你去配
- 解析顺序：`--proxy` > `GITHUB_TRENDING_PROXY` > `config.local.json` > 直连
- `dataDir` 是四个脚本共用的数据根目录（`collect` 的 `--out`、`analyze`/`repair`/`query` 的 `--data` 的默认值）。相对路径按**当前工作目录**解析，所以同一份配置在多个工作区里会各自落到自己的 `docs/github-trending`；要固定到某处就写绝对路径
- `dataDir` 的解析顺序：`GITHUB_TRENDING_DATA` > `config.local.json` > `./docs/github-trending`

时区同理：`GITHUB_TRENDING_TZ` > 系统时区。快照的 `date` 按这个时区的自然日切分，`fetched_at` 统一存 UTC。

## 常见问题

**抓取超时 / `fetch failed`**：github.com 会间歇性被掐断。先确认 `config.local.json` 里配了代理（见下节），无效再临时 `--proxy <你的代理>`。脚本内已有 3 次退避重试。

**补全全是 `graphql: fetch failed`**：api.github.com 抖动，重跑即可；若 `http 401`，说明 token 失效，跑 `gh auth login`。

**历史档案里有 `enrich_error` 或缺 `created_at`**：`bash scripts/repair.sh --data docs/github-trending` 回补。它只对缺失行重跑 GraphQL 并合并写回，不重抓榜单；先加 `--dry-run` 看有多少洞。

**页面 0 条目、退出码 `4`**：先别改代码。打开 `.review-<date>-<since>.json` 里的 `page_url` 亲眼看一眼：页面上有仓库卡片 → 是解析器跟不上结构，按上一条修；页面上确实空 → 是页面事实，删掉该标记即可。分不清就原样把链接交给用户确认。

**某个仓库解析不到星数**：页面结构可能变了。跑 `node scripts/tests/all.mjs`，parse 那条会红。更新 `scripts/fixtures/` 里的页面快照，再改 `lib/parse.mjs`。

**`other` 占比太高**：词表没覆盖新主题。在 `lib/taxonomy.mjs` 加关键词并升 `TAXONOMY_VERSION`，否则跨周环比会失真。

**能补历史吗**：不能。trending 只有「此刻」的页面，档案从第一次采集开始累积；想看历史截面用 GitHub Search API（`created:>日期 sort:stars`），但那是另一个口径。

## 数据字段

`data/YYYY-MM-DD.weekly.jsonl` / `.monthly.jsonl` 是**当天抓到的官方周/月榜快照**，不是周/月汇总；报告的时间序列统计只用 `.daily.jsonl`，周/月档只用于跨档重合和证据对照。

| 字段 | 含义 |
|---|---|
| `date` / `since` | 快照日期 / 榜单档位 |
| `rank` | 榜单名次 |
| `repo` | `owner/name`，跨天主键 |
| `stars_total` / `forks` | 总 star / fork（API 优先，页面兜底） |
| `heat` + `heat_label` | 页面给的热度原文，如 `1587 stars today` |
| `created_at` | 建仓日期，判断新仓/老仓 |
| `topics` / `license` / `owner_type` | API 补全 |
| `category` | 主题分类（词表 v1） |
| `is_noise` / `noise_reason` | 合集/教程打标，不删行 |
| `enrich_error` | 补全失败原因，行保留 |
