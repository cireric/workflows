# hn-collect 使用指南

面向使用者（人）的手册。技能本身的行为约定在 [SKILL.md](../SKILL.md)，本文件讲**怎么用、会得到什么、出问题怎么办**。

---

## 一句话

对 agent 说「收集一下 HN 值得看的帖子」，它会把结果**落盘**到 `<工作区>/docs/hackernews/archive.jsonl`，下次再跑自动接着累积，不会重复。

---

## 1. 它会产出什么

### 落盘（真正的知识库）

```
<工作区>/docs/hackernews/
├── archive.jsonl   累积档案，一行一条 —— 这是唯一需要长期保存的文件
├── new.json        待打标队列：档案里所有 tag_status=pending 的条目
├── review.json     agent 写的标签（存在即待合并，合并成功后自动删除）
├── index.html      人类阅读用的单页视图，每轮收集后自动重新生成
├── .state.json     上次成功运行时间，用于漏档告警
└── archive-cold.jsonl  冷档：curate.mjs --apply 之后才有；默认不读，query --all / render --include-cold 可读
```

### index.html（给人看的）

每轮收集结束后自动重新生成一份**自包含单页**：双击用浏览器打开即可，不联网、不引用 CDN、无外部字体。内容是按分数排序的卡片列表，每张卡有标题（链到原文）、HN 讨论链接、分数 / points / 评论数 / 日期 / 作者、标签，以及 agent 写的那句中文简介。

页面顶部可以按标签筛选、按关键词搜索、切换排序（分数 / 发帖时间 / points / 评论数），以及切换**时间窗**（近 30 天 / 近 90 天 / 全部历史，默认近 30 天）。时间窗按 `first_seen` 算，所以刚补档收进来的老帖也算「近期新增」。**所有卡片都在 HTML 里**，JS 只做显示隐藏——禁用 JS 时退化成完整列表。

单独重新生成（不跑收集）：

```
node "<skill base>/scripts/render.mjs" --out <工作区>/docs/hackernews [--window 90d|all] [--include-cold] [--max-cards 500]
```

`--window` 决定页面默认时间窗（默认 `30d`；`all` 表示不限）。默认只渲染热档；加 `--include-cold` 会把 `archive-cold.jsonl` 一并渲染，卡片带「冷档」标记，顶部统计多一项冷档条数；未指定 `--window` 时页面默认切到「全部历史」，否则冷档会被 30 天窗隐藏。页面太大时加 `--max-cards N`，只渲染分数最高的 N 条并在页首提示总数。

不想在收集后生成，加 `--no-render`。渲染失败只告警，不影响档案写入。

### 对话里

只有三行摘要，外加一张精简表（如果用户要求看内容）。**不会把上百条候选灌进上下文。**

```
[collect] 过阈值 145 条（新增候选）/ 入库 20 条 / 未入库 125 条（未入库最高分 6.1）
[collect] 更新已有 0 条；档案共 20 条，其中 pending 20 条；待打标队列 .../new.json
```

「过阈值 / 入库 / 未入库」三个数是设计上的硬要求：取舍必须可见，不能静默丢弃。

---

## 2. 怎么触发

自然语言即可，无需记命令：

| 你说 | 它会做 |
|---|---|
| 收集一下 HN 今天值得看的帖子 | `collect.mjs` 跑一轮 + 打标 |
| HN 最近有什么热帖 | 同上；档案为空时先收集 |
| 我之前收的 HN 里有哪些安全相关的 | `query.mjs --tag security` |
| HN 归档里搜 cloudflare | `query.mjs --q cloudflare` |
| HN 归档现在有多少条 | `wc -l archive.jsonl`（只计数，不读内容） |

**不适合**：只要一篇摘要（那是一次性写作）；搜特定关键词（用搜索工具）；只想看首页那 30 条。

---

## 3. 收集：一次运行做什么

1. **补抓最新 6 小时**（不设分下限）—— 把「刚发布 20 分钟就冒头」的帖捞进来；
2. **主窗口 48 小时全站扫描**（Algolia `search_by_date`，翻页到底，不设硬上限）；
3. **打分**：`gravity = (points-1)/(age_hours+2)^1.8` 加 `0.3 × 每小时评论数`；
4. **排序取前 20**，其中保留最多 4 个名额给「24 小时以上且 300 分以上」的迟到爆款；
5. **去重合并**：已有条目只刷新分数与 `last_seen`，不重复入库；
6. **原子落盘**，然后输出摘要。

> 为什么不是「抓首页」：首页榜只看得到已经排上去的帖。按时间扫全站 + gravity 排序，6 小时内冒头的优质新帖才排得进来（实测前者 0 条、后者 3–5 条）。

---

## 4. 打标怎么发生

1. 收集跑完，`new.json` 里有未打标条目；
2. agent 每批读 **≤ 15 条**，从 12 个受控标签里选 1–3 个，写一句中文备注；
3. 写进 `review.json`；
4. **下一次收集时**合并进 `archive.jsonl`，`tag_status` 变 `tagged`，然后删除 `review.json`。

### 受控标签词表

12 个标签及其含义见 [SKILL.md 的「受控标签」一节](../SKILL.md#受控标签)；机器可读的权威定义在 `scripts/lib/review.mjs` 的 `VOCAB`。词表外的标签会被脚本**丢弃并告警**。

**打标不决定去留**：入库完全由分数决定，标签只增加检索维度。不打标也能用（按标题/域名搜），只是"按标签找"会漏。

---

## 5. 检索

```
node "<skill base>/scripts/query.mjs" --out <工作区>/docs/hackernews [选项]
```

| 选项 | 说明 |
|---|---|
| `--tag security` | 只出该标签；可重复，默认任一命中 |
| `--tag-mode and` | 多标签语义：`or`（默认）/ `and`（要求全部命中） |
| `--q cloudflare` | 在标题、URL、备注里做子串匹配（不区分大小写） |
| `--since 7d` | 只看最近这段时间内出现过的 |
| `--all` | 取消默认窗口，检索全部历史（含冷档） |
| `--include-cold` | 在指定窗口内也带上 `archive-cold.jsonl` |
| `--sort score` | 排序：`seen`（默认，last_seen 降序）/ `score` / `points` / `created` |
| `--count` | 只输出匹配条数（不受 `--top` 限制；配 `--json` 输出 `{"count":N}`） |
| `--top 10` | 最多输出 10 条（默认 20） |
| `--min-score 1` | 只看 score 不低于该值的 |
| `--min-gravity 1` | 旧名，等价于 `--min-score`（后续移除） |
| `--json` | 输出 JSON 数组，便于二次处理 |
| `--help` | 打印说明 |

**默认只查最近 30 天**（按 `last_seen`），且只查热档：档案只增不减，默认视图必须有界。要看更早的用 `--since 90d` 或 `--all`；`--all` 会把冷档一起算进来。表格末尾会注明本次用的窗口与是否含冷档。

默认按 `last_seen` 降序 —— **不是按分数**，因为分数是运行时点的快照，跨条目、跨运行都不可比。要按分数 / points / 发帖时间排，用 `--sort score|points|created`。

---

## 6. 参数速查（收集）

```
node "<skill base>/scripts/collect.mjs" --out <dir> [选项]
```

| 选项 | 默认 | 何时改 |
|---|---|---|
| `--top` | 20 | 想要更多/更少。**这是每轮配额，不是档案上限** |
| `--merge-only` | 关 | 只合并 `review.json` 并重渲染：不联网、不写 `.state.json`，不会挡住之后的正常收集 |
| `--min-gravity` | 0.2 | 更严就调高（0.5 ≈「8 小时 33 分」），更宽就调低 |
| `--min-interval` | 6h | 不足该时长只更新不新增；补档时设 0 |
| `--window` | 48h | 补档时调大，但建议 48–56h 一段；72h 就可能撞 Algolia 1000 条上限并告警 |
| `--late-reserve` | 4 | 迟到爆款保留名额，设 0 关闭 |
| `--fresh-window` | 6h | 新鲜窗口长度，设 0 关闭（少一次请求） |
| `--fresh-pts` | 0 | 新鲜窗口的 points 下限；想只捞冒头的热帖时调高 |
| `--max-pages` | 不限 | 人为限制翻页数；设了会告警丢弃条数，正常补档不要用 |
| `--now` | 当前时间 | 注入时间，用于测试与分段补档 |
| `--skip-gap-check` | false | 跳过漏档告警 |
| `--no-render` | false（即默认会生成） | 不重新生成 `index.html` |

`--help` 是权威清单（含 `--fixture` 等测试用参数）；上表只列常改的。

---

## 7. 常见操作

### 分层与清理（curate.mjs）

```
node "<skill base>/scripts/curate.mjs" --out <工作区>/docs/hackernews [选项]
```

按 `first_seen` 把档案分成热（≤14 天）/ 温（≤90 天）/ 冷（>90 天），并列出清理候选。

| 选项 | 默认 | 说明 |
|---|---|---|
| `--min-age-days 90` | 90 | 超过 N 天才进入候选 |
| `--min-observations 1` | 1 | 只清理 `observations` 不超过该值的（这是「瞬间热度」的证据） |
| `--keep-tagged` | 关 | 有标签的一律保留 |
| `--apply` | 关 | 备份 `archive.jsonl.bak.<时间戳>`，把候选移到 `archive-cold.jsonl`，并自动重渲染 `index.html` |
| `--keep-backups 5` | 5 | 只保留最近 N 个备份；0 = 全部保留 |
| `--no-render` | 关 | `--apply` 之后不自动重渲染 |
| `--now` | 当前时间 | 注入时间，用于测试 |

默认 dry-run，只报告。**判据不用 `score`**——那是时点快照，跨条目不可比；用 `age` + `observations` + `note` 三条同时成立。

`--apply` 默认自动重渲染热档页面；需要冷档视图时再跑 `render --include-cold`。

冷档不是删除：`query.mjs --all` 会检索 `archive-cold.jsonl`，`render.mjs --include-cold` 会把它渲染出来；默认视图只读热档。

⚠️ 别把 `--min-age-days` 调到 0：刚收进来的新帖 `observations` 也是 1，会被整批当成噪音。

### 只打标，不收新帖

```
node "<skill base>/scripts/collect.mjs" --out <dir> --merge-only
```

只合并 `review.json`、刷新 `new.json` 和 `index.html`，不联网、不写 `.state.json`——所以之后的正常收集不会被「间隔不足」挡住。旧的 `--top 0 --min-interval 0` 仍能用，但它会联网刷新、推进 state，不建议再用于打标合并。

### 隔了几天没跑，要补档

缺口不超过 56 小时时，一次补齐：

```
node "<skill base>/scripts/collect.mjs" --out <dir> --window 56h --min-interval 0
```

缺口更大时按 48–56 小时分段，从最早一段开始，用 `--now` 指向每段末尾正序跑，最后一段指回当前时间：

```
node "<skill base>/scripts/collect.mjs" --out <dir> --window 56h --min-interval 0 --now 2026-11-28T00:00:00Z
node "<skill base>/scripts/collect.mjs" --out <dir> --window 56h --min-interval 0 --now 2026-12-01T00:00:00Z
node "<skill base>/scripts/collect.mjs" --out <dir> --window 56h --min-interval 0
```

单次窗口接近或超过 72 小时就可能撞到 1000 条上限（实测 72h 已逼近上限，复核 998 条且仍在涨）；此时脚本会告警明细（窗口共 N 条、只能取 M 条、丢弃最老 K 条）。补完检查 stderr 不再出现「未覆盖」区间——没有这句才算补全。

### 同一天想再收一批

```
node "<skill base>/scripts/collect.mjs" --out <dir> --min-interval 0
```

⚠️ 不建议：`--top` 是每轮配额，重跑会把 2 分的帖也收进来。实测连跑三次后第三次的未入库最高分只剩 1.7。

### 换工作区 / 换档案目录

加 `--out` 指过去即可。工作区有 `AGENTS.md` 约定文档目录时，跟随其约定。

---

## 8. 档案字段

```json
{"id":"50188948","title":"...","url":"https://eliastaylor.com/noexploit/",
 "url_key":"eliastaylor.com/noexploit","hn_url":"https://news.ycombinator.com/item?id=50188948",
 "duplicate_of":null,"author":"zkldi","points":481,"comments":262,
 "created_at":"2026-10-21T23:13:27.000Z","first_seen":"...","last_seen":"...",
 "observations":3,"score":15.44,
 "signals":{"gravity":6.563,"discussion_rate":29.5875},
 "tag_status":"tagged","tags":["security","languages"],"note":"PHP 漏洞为何无现成 exploit"}
```

| 字段 | 含义 |
|---|---|
| `id` | HN story id（字符串，不转数字） |
| `url_key` | 归一化 URL：去掉协议/www/fragment/追踪参数，**保留其余查询串**；无外链帖为 `hn:<id>` |
| `duplicate_of` | 同一 URL 被多次投稿时，指向最早那条的 id；条目本身都保留 |
| `observations` | 被观察到几次（每轮刷新 +1） |
| `score` | 时点快照，跨运行不可比 |
| `tag_status` | `pending` / `tagged` |

---

## 9. 出问题怎么办

| 现象 | 原因 | 处理 |
|---|---|---|
| `已有另一个收集进程在跑` | `.lock` 存在且进程仍活着 | 等它跑完；确认没进程后删 `.lock`（脚本会自动接管 pid 已消失的陈旧锁；长任务每 5 分钟刷新心跳，超过 10 分钟无心跳才算陈旧） |
| `距上次成功运行仅 X 小时…不新增` | `--min-interval` 保护 | 正常；真要收新帖加 `--min-interval 0` |
| `距上次成功运行 … 未覆盖` | 隔太久，中间那段没扫到 | 用 `--window` 补跑 |
| `Algolia 单查询上限 1000 条` | 窗口太大翻不全 | 缩小 `--window` 或分段补 |
| `review.json 含词表外标签` | 用了不在词表里的标签 | 该标签被丢弃，其余照常合并；改用词表内的 |
| `review.json 无法解析` | 格式坏（文件损坏，非 BOM——BOM 会被自动剥掉） | **不会删文件也不会动档案**，修好后重跑 |
| `档案有 N 行损坏` | 手改或写入中断 | 跳过损坏行，其余正常；建议从备份恢复那几行 |
| 表格中文错位 | 终端字体/编码 | 用 `--json` 或 `chcp 65001` |
| `index.html 生成失败` | 目录不可写等 | 只是告警，档案已正常写入；修好后单独跑 `render.mjs` |

---

## 10. 自检

改过脚本后跑一次，必须全绿（`fail 0`；条数以输出为准；零外部依赖、不联网）：

```
node "<skill base>/scripts/run-tests.mjs"
```

---

## 11. 它不做什么

- 不抓评论正文（只记评论数）
- 不做定时调度（自己用计划任务触发）
- 不做自动淘汰：`curate.mjs` 只报告候选，`--apply` 也要你显式确认，且是移到 `archive-cold.jsonl` 而不是删除
- 不写工作区之外的路径
