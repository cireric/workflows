---
name: github-trending
description: Use when the user wants to collect GitHub trending projects, keep a running archive of what GitHub's front page promotes, or understand where open source is moving over weeks and months — e.g. "今天 GitHub trending 有什么", "GitHub 热榜", "收集 GitHub 热点项目", "最近 GitHub 上什么火", "哪些项目在涨", "GitHub 趋势周报". Trigger even when the user only asks "看看开源圈最近在流行什么", wants a weekly/monthly digest, searches an existing archive, or when a scheduled task runs the daily collection.
---

# GitHub Trending

trending 页只显示「此刻」，官方无 API。本技能每天把三档榜单存成快照，再从档案推出周/月结构变化。

**档案是产品，报告只是投影。** 报告里每个数字都要能从 `data/` 重算；数据支撑不了的判断写成缺口，不要写成句子。

## 契约

| 事实 | 来源 | 规则 |
|---|---|---|
| 榜单 / 名次 / 描述 | trending 页面 | 每天每档一份 `data/YYYY-MM-DD.<band>.jsonl`；同日重跑覆盖，记 `data/.overwrites.jsonl`（带 language） |
| 语言榜 | trending 页面 | `--language` 落成 `data/YYYY-MM-DD.<band>.<language>.jsonl`；采集便利，不是档案口径——时间序列只读全局榜 |
| 周/月榜快照 | trending 页面 | `.weekly` / `.monthly` 是当天看到的官方榜，不是汇总；只用于 `crossBand` 与证据 |
| `heat` | 页面原文 | `stars today / this week / this month`。不由本技能计算——滚动估算，两次快照相减会在漏采日造假峰值 |
| 仓库元数据 | GitHub GraphQL | `created_at / stars_total / topics / license`；单条失败写 `enrich_error`，行保留 |
| 主题 | 固定词表 | `scripts/lib/taxonomy.mjs`。只按词表命中，模型不参与——否则跨周 Δpp 不可比 |
| 噪音 | 规则打标 | `is_noise` 只标记不删除：今天判为噪音的明天可能是信号 |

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

`last-week` 取最近完整 ISO 周（周一~周日），`last-month` 取最近完整自然月；`7d/30d/90d/all` 留作临时快照。

**解读**：日报四段——今天值得看的、反常、你可能错过、不建议追，每段带信号与理由标签。挑出真正值得追的一条说清为什么，不要复述四段。

**检索**：`query.mjs`，参数见 `references/USAGE.md`。

## 判断规则

- **判断要挂在信号上。** 「值得看」必须指回一条信号——首次上榜、名次跃升、相对体量增速、主题偏移；指不回去的就是感受。
- **没有基线，不下趋势结论。** 窗口不足 3 天时报告会标「只作快照」，转述时保留；月报覆盖率低于 50% 时标题标「数据不足，仅快照」。
- **数字从 `--json` 取。** 每个数都要能指回一次重算命令。`--json` 只输出指标，不写报告。
- **时间序列口径统一用 daily 档。** 主题份额、语言、项目地图、新面孔/退潮都只读 `.daily.jsonl`；`.weekly` / `.monthly` 只用于 `crossBand` 和证据对照。
- **补全失败不是采集失败。** 退出码 `2` 表示档案可用、元数据有洞：报告写覆盖不足，不把 0% 当结论。洞用 `scripts/repair.sh` 回补，只补元数据、不重抓榜单。
- **条数以页面为准，解析失败才炸。** 页面给几条存几条，不设下限、不与历史比。判据只有一条：解析行数必须等于页面 `<article class="Box-row">` 条目数，不等即抛错（漏读比空档案更危险）。
- **页面零条目要请人核对。** 抓取成功但页面无条目时，页面自己给判据：空榜会渲染空状态文案。
  - **有文案** → 该榜此刻确实为空。写 `data/.review-<date>-<since>.json`（`confirmed_empty: true`）并退出码 `4`，措辞为「可确认该榜为空，是否补采由你决定」。
  - **无文案** → 疑似改版或抓取降级，属技能缺陷。同样退出码 `4` 写凭据（`confirmed_empty: false`），把 `page_url` 交给用户核对。

  两种都不写快照、不重试、不记 `.failed-*`（那是网络失败，重试有意义）。确认前不补采、不出报告、不改阈值。采集成功清掉同日同档 `.review-*`。
- **缺 daily 就不出报告，不拿别的档顶替。** `analyze.mjs` 在日报当天无 daily、或周/月报窗口内无 daily 时抛错（退出码 `1`）；`computeStats` 同样拒绝。如实说「缺 daily 数据，出不了报告」，不要拼凑、不要手写。
- **不手改 `data/`。** 要修正就重跑对应日期；快照必须和页面可对账。

## 完成判据

- 采集完成：三档文件齐全、行数与页面一致、对应 `.failed-*` 与 `.review-*` 已清除。
- 报告完成：结论带样本量与基线、表格对得上 `--json`、头部有数据覆盖率、末尾有重算命令。
- 改动完成：`node scripts/tests/all.mjs` 全绿（当前 71 条）。

## 定时任务

无人应答时：先读 `data/.failed-*.json` 补采，再抓当天。退出码 `3` 停止并原样报错；`2` 继续出报告并注明缺口；`4` 停下并把 `.review-*.json` 的 `page_url` 原样贴进摘要、注明「需人工核对页面」，不出报告、不补采、不改判据；`1` 停下并如实说缺数据、指出缺哪一天。最后一行摘要 + 报告路径。不提问，不猜数据。

## 换机器 / 换网络

代理、时区、数据目录这类只在本机成立的值放 `config.local.json`（模板 `config.local.example.json`）。解析顺序 `--proxy` > `GITHUB_TRENDING_PROXY` > 配置文件 > 直连；数据目录 `GITHUB_TRENDING_DATA` > 配置的 `dataDir` > `./docs/github-trending`。正文不写地址。

## 参考

- `references/USAGE.md` — 全部参数、字段表、常见问题
- `evals/evals.json` — 4 条行为用例（日报、周报、档案检索、页面零条目）。改判断规则或退出码语义后必须重跑
- `scripts/tests/all.mjs` — 71 条测试（日报 golden、采集编排与退出码、项目地图去重、自然周/月窗口、`--json` 不落盘）；改 parser、词表或模板必须跑
