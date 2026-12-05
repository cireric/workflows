---
name: github-trending
description: Use when the user wants to collect GitHub trending projects, keep a running archive of what GitHub's front page promotes, or understand where open source is moving over weeks and months — e.g. "今天 GitHub trending 有什么", "GitHub 热榜", "收集 GitHub 热点项目", "最近 GitHub 上什么火", "哪些项目在涨", "GitHub 趋势周报". Trigger even when the user only asks "看看开源圈最近在流行什么", wants a weekly/monthly digest, searches an existing archive, or when a scheduled task runs the daily collection.
---

# GitHub Trending

trending 页只显示「此刻」：昨天的榜单抓不回来，官方也没有 API。这个技能每天把三档榜单原样存成快照，再从这份档案里推出周/月尺度的结构变化。

**档案是产品，报告只是投影。** 报告里每个数字都要能从 `data/` 重算；数据支撑不了的判断写成缺口，不要写成句子。

## 契约

| 事实 | 来源 | 规则 |
|---|---|---|
| 榜单 / 名次 / 描述 | trending 页面 | 每天每档一份 `data/YYYY-MM-DD.<band>.jsonl`；同日重跑覆盖，覆盖记 `data/.overwrites.jsonl`（带 language） |
| 语言榜 | trending 页面 | `--language` 抓的单语言榜落成 `data/YYYY-MM-DD.<band>.<language>.jsonl`。它是采集便利，**不是档案口径**：时间序列只读全局榜，语言榜混进来会让主题份额失真 |
| 周/月榜快照 | trending 页面 | `.weekly.jsonl` / `.monthly.jsonl` 是当天看到的官方周/月榜，不是周/月汇总；时间序列统计只用 `.daily.jsonl`，它们只用于 `crossBand` 与证据 |
| `heat` | 页面原文 | `stars today / this week / this month`。不由本技能计算——页面的数是滚动估算，拿两次快照的总 star 相减会在漏采日造出假峰值 |
| 仓库元数据 | GitHub GraphQL | `created_at / stars_total / topics / license`；单条失败写 `enrich_error`，行保留 |
| 主题 | 固定词表 | `scripts/lib/taxonomy.mjs`。采集时只按词表命中，模型不参与——否则跨周 Δpp 没有可比性 |
| 噪音 | 规则打标 | `is_noise` 只标记不删除：档案是证据，今天判为噪音的明天可能是信号 |

## 工作流

**采集**：先补失败日，再抓当天。

```bash
bash "<skill base directory>/scripts/collect.sh" --out <data-dir> --since all
```

**分析**：只读 `data/`，写 `reports/`。

```bash
node "<skill base directory>/scripts/analyze.mjs" --data <data-dir> --format weekly --window last-week
node "<skill base directory>/scripts/analyze.mjs" --data <data-dir> --format monthly --window last-month
```

周报/月报按自然周期：`last-week` 取最近完整 ISO 周（周一~周日），`last-month` 取最近完整自然月（1 号~月末）；窗口模式 `7d/30d/90d/all` 仍保留作临时快照。

**解读**：日报给四个判断段——今天值得看的、反常、你可能错过、不建议追；每段都带信号和理由标签。你要做的是挑出真正值得追的一条并说清为什么，而不是把四段复述一遍。

**检索**：查历史用 `query.mjs`，参数见 `references/USAGE.md`。

## 判断规则

- **判断要挂在信号上。** 说「值得看」必须能指回一条信号——首次上榜、名次跃升、相对体量增速、主题偏移；指不回去的就是感受，不要写。
- **没有基线，不下趋势结论。** 窗口不足 3 天时报告会自己标「只作快照」，转述时保留这句；月报覆盖率低于 50% 时标题也标「数据不足，仅快照」。
- **数字从 `--json` 取。** 心算百分比是引入错误的免费方式；每个数都要能指回一次重算命令。`--json` 只输出指标，不写报告。
- **时间序列口径统一用 daily 档。** 主题份额、语言、项目地图、新面孔/退潮都只读 `.daily.jsonl`；`.weekly.jsonl` / `.monthly.jsonl` 不参与时间序列，只用于 `crossBand` 和证据对照。
- **补全失败不是采集失败。** 退出码 `2` 表示档案可用、元数据有洞：报告要写覆盖不足，而不是把 0% 当结论。洞用 `scripts/repair.sh` 回补，它只补元数据、不重抓榜单。
- **条数以页面为准，解析失败才炸。** 页面给几条就存几条——同一时刻全局榜 11 条、javascript 榜 6 条、typescript 榜 17 条都出现过，条数不是结构信号，不设下限、不与历史比。判据只有一条：解析出的行数必须等于页面上 `<article class="Box-row">` 的条目数；不等即抛错（漏读比空档案更危险，它会静默污染之后所有环比）。
- **页面零条目要请人核对，不要猜。** 抓取成功但页面上一个条目都没有时，页面自己会给判据：**空榜会渲染一句空状态文案**（实测 0 条目必有、有条目必无）。分两种情形，处理不同：
  - **有文案** → 可确认该榜此刻确实为空（页面事实，不是解析器坏了）。仍写 `data/.review-<date>-<since>.json`（标 `confirmed_empty: true`）并退出码 `4`，但措辞是「可确认该榜为空，是否补采由你决定」，不让人去怀疑解析器。
  - **无文案** → 既没条目也没空状态提示，疑似页面改版/被抓取降级，属技能缺陷。同样退出码 `4` 写凭据（标 `confirmed_empty: false`），把 `page_url` 交给用户核对。
  两种都不写快照、不重试、不记为 `.failed-*`（那是网络失败，重试有意义；这里重试没有意义）。确认前不要补采、不要出报告、不要改阈值。采集成功会清掉同日同档的 `.review-*`。
- **缺 daily 就不出报告，不拿别的档顶替。** `analyze.mjs` 在两种缺法下都会抛错（退出码 `1`）：日报当天没有 daily 快照，或周报/月报窗口内一条 daily 都没有。`computeStats` 也拒绝在没有 daily 时计算——因为 weekly/monthly 的行混进来后，报告上的主题份额、语言分布会变成别的榜的数字，读者从报告上看不出来。这时要做的是如实说「缺 daily 数据，出不了报告」，不要用 weekly/monthly 的数字拼一份，也不要手写报告。
- **不手改 `data/`。** 要修正就重跑对应日期；快照必须和页面可对账。

## 完成判据

- 采集完成：三档文件齐全、行数与页面一致、对应 `.failed-*` 与 `.review-*` 已清除。
- 报告完成：结论带样本量与基线、表格对得上 `--json`、头部有数据覆盖率、末尾有重算命令。
- 改动完成：`node scripts/tests/all.mjs` 全绿（当前 68 条）。

## 定时任务

没有人在旁边回答问题时：先读 `data/.failed-*.json` 补采，再抓当天；退出码 `3` 停止并原样报错，`2` 继续出报告并注明缺口；退出码 `4` 停下并把 `.review-*.json` 里的 `page_url` 原样贴进摘要，注明「需人工核对页面」，不出报告、不补采、不改判据；**退出码 `1`（分析失败，常见于 daily 档缺失）停下并如实说缺数据**——原样转述错误信息、指出缺的是哪一天，不要用 weekly/monthly 顶替，不要手写报告；最后一行摘要 + 报告路径。不提问，不猜数据。

## 换机器 / 换网络

代理、时区这类只在本机成立的值放 `config.local.json`（模板 `config.local.example.json`），解析顺序 `--proxy` > `GITHUB_TRENDING_PROXY` > 配置文件 > 直连。正文不写地址——写死就只能在作者那张网络上用。

## 参考

- `references/USAGE.md` — 全部参数、字段表、常见问题
- `evals/evals.json` — 4 条行为用例与断言（日报、周报、档案检索、页面零条目）。改判断规则或退出码语义后必须重跑
- `scripts/tests/all.mjs` — 68 条测试（含日报 golden 快照、采集编排与退出码、项目地图去重、自然周/月窗口与 --json 不落盘）；改 parser、词表或模板必须跑
