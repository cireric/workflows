# 04 · 实际使用分析（2026-11-27 — 2026-12-03）

> **文档状态：现场分析（2026-12-04）** — 优化依据与故障证据，不是操作手册。当前架构见 [00-architecture.md](00-architecture.md)。
>
> 数据来源：`.ultra-research/` 下 7 个运行 + 9 个会话（含用户后续追问）
> 目的：用真实运行结果决定优化方向，而不是凭设计意图。

---

## §1 运行总览

| 运行 | 主题 | 状态 | agents | 波次 | 停止原因 | 采集 |
|---|---|---|---:|---:|---|---|
| 20261127-024710 | Mario Zechner（早期） | completed | 8 | — | — | partial |
| 20261127-051751 | Linus Torvalds | delivered_manual | 28 | 2 | max_waves | partial |
| 20261127-102517 | Ken Thompson | completed | 8 | — | — | — |
| 20261130-092820 | Simon Willison | completed | 31 | 1 | time_budget | partial |
| 20261201-075257 | 50 本科幻书单 | cancelled | — | — | — | partial |
| 20261203-053759 | Warren Buffett | validated | 23 | 1 | time_budget | partial |
| 20261203-081946 | Charlie Munger | pending_validation | 22 | 1 | time_budget | partial |

会话侧另有：Matt Pocock、Armin Ronacher、Peter Norvig、Karpathy、Benjamin Franklin 等任务。人物档案是绝对主力；「收全、补缺口、继续」是最高频的用户指令。

---

## §2 五个结构性问题

### 2.1 交接路径严格相等 → 大量已完成工作被判失败

`handoff()` 要求 `result.path === 脚本指定绝对路径`。实际 agent 经常返回相对路径、反斜杠路径或不同前缀，但文件确实写到了 `waves/`。

证据：

- Linus：`a2`、`a4` 的 harvest 文件存在，仍被标 `harvest_failed (path-mismatch envelope)`。
- Buffett：5 个任务失败，其中 4 个是「交接路径不符」；`gaps.md` 写明「文件均在 waves/ 下且可读」。
- Munger：6 个任务失败，`gaps.md` 写「15 条路径逐一检查，全部存在且可读……但对应任务仍按失败处理」。
- 全部运行合计 **13 次**「交接路径不符/没有有效成功信封」，至少 4 个轴因此被判失败。

后果：66—77 分钟的研究里，接近一半的采集结果没有进入结论。这是当前最大的质量漏洞，且修复成本最低。

### 2.2 时间预算与线索规模不匹配

- 3 个运行以 `time_budget` 结束：Simon（31 agents）、Buffett（77 分钟）、Munger（66 分钟）。
- Buffett / Munger 各发现 37 条线索，只关闭 10 / 11 条，**26 条 pending**。
- standard 默认软截止 20 分钟；deep 没有默认软截止，实际跑到 66—77 分钟。
- 8 轴 × 3 段 + 1 波 + cross-verify + reduce 的固定成本，已经超过 45 分钟。

后果：报告被迫在「大量未闭合线索」状态下交付；用户看到的是 partial，且不知道为什么。

### 2.3 交付物格式被 reader-v4 绑死

7 个运行里，用户真正保留的是 `docs/<person>/` 下的 6—10 个档案文件（README、profile、timeline、ideas、quotes、channels、sources），不是 `report.md`。

- Mario / Matt / Armin：6 文件档案。
- Munger：10 文件档案（00—09）。
- Buffett：10 文件档案 + speeches/letters。
- Linus：用户明确要 16 章结构，跳过了 reader-v4 校验。
- 50 本科幻书单：用户要 50 行表格；因为 reducer 只会写 reader-v4，运行被取消。

后果：skill 产出「过程稿」，用户或主 agent 再手工做档案；格式一变就要重跑或取消。

### 2.4 校验器把「格式」当成「质量」

Munger 的 reader-v4 校验失败：无源元主张 C15/C23、数字未入主张表、证据值/单位绑定不一致。但用户最终保留的是 10 文件档案，report.md 只是过程稿。

reader-v4 的 6 个 HTML 注释章节、逐句 review 标记、key-evidence 绑定，对「内部研究报告」有价值；对「人物档案 / 表格 / 清单」是过度约束。

### 2.5 没有跨运行的覆盖账本

用户多次说「补 G1」「G3 & G2」「继续 G5→G6→G7」「剩余 359 条旧博客按年份摘要」。这些缺口目前靠主 agent 在对话里手工维护：

- Matt Pocock：G1—G14 逐个追问，跨多轮。
- Mario：多轮「继续」，从演讲索引到 359 条旧博客。
- Armin：6 个独立 workflow（post-summaries、post-index、selected-notes），2 次 error。
- Buffett：主研究后又起两个 `buffett-archive-writer`。

后果：重复采集、重复读同一批来源、缺口状态散落在对话里；skill 不能「接着上次跑」。

---

## §3 什么在正常工作

1. **per-angle 链**：6—8 条轴并行，快轴先完成，不等慢轴。
2. **交叉核验**：`verified-claims.json` 能抓出日期、口径、单位、身份误判；Buffett 有 11 条 corrections。
3. **缺口记录**：`gaps.md` 详细到错误码、登录墙、可恢复路径。
4. **线索账本**：37 条发现、10—11 条关闭，至少可审计。
5. **时间预算**：到点停止派发、保留在途、继续交叉核验与归约，行为正确。

---

## §4 优化原则

1. **先把已完成的工作接住**：路径宽容，文件存在即登记；不要因为信封字段不完美丢掉 20 分钟采集。
2. **交付物由简报决定，不由脚本决定**：report / person-archive / table / catalog / practice；reader-v4 只是其中一种严格档。
3. **校验分层**：通用档只查「引用、主张、缺口、文件齐全」；严格档再查逐句绑定。
4. **预算是第一等参数**：standard 30 分钟、deep 60 分钟；到 80% 停止开新波，保留 20% 给交叉核验与归约。
5. **覆盖账本跨运行**：`coverage.md` / `lead-ledger.json` 可被下一次运行读取，缺口有稳定 ID。
6. **不为「全量」假装全量**：登录墙、枚举上限写进 gaps；能给样本就给样本，并标明样本框。

---

## §5 优先级

| 优先级 | 改动 | 预期收益 |
|---|---|---|
| P0 | 交接路径宽容 | 挽回 13 次已完成的采集，直接提升覆盖率 |
| P0 | `deliverable.profile`：report / person / table / practice / reader | 让 7/9 的人物档案任务一次成型 |
| P1 | 预算默认：standard 30 分钟、deep 60 分钟；80% 停止开新波 | 减少 26 条 pending 线索的不可控 |
| P1 | 通用校验器 | 不再用 reader-v4 卡住档案/表格 |
| P2 | 跨运行 coverage / gap ID | 支持「补 G1」「继续」的长尾流程 |
| P2 | inventory 模式（枚举 agent + catalog） | 支持「应收尽收」的逐条清单 |

---

## §6 本次不做什么

- 不重写交叉核验与 reader-v4 的逐句证据绑定；它们是严格档，不是默认档。
- 不实现跨运行账本（P2）；本次先把 P0/P1 落地，账本作为下一版。
- 不引入新依赖；只改 skill 内的脚本、提示与校验。

---

## §7 v2 落地（2026-12-04）

已实现 P0/P1：

- `handoff()` 路径宽容：绝对/相对/反斜杠，只要 basename 匹配即登记；登记时用规范路径。
- `deliverable.profile`：`report`（默认）/ `person` / `table` / `reader`；`person` 默认产出 `archive/README.md/profile.md/timeline.md/ideas.md/quotes.md/channels.md/sources.md`。
- 预算默认：small 15 / standard 30 / deep 60 分钟；达到软截止后停止派发，完成在途、交叉核验与归约。
- `validate-generic.mjs`：通用档只查报告非空、`[S<n>]` 定义、主张表、缺口、档案文件/表格列；reader-v4 保留严格校验。
- 回归：`node scripts/workflow.test.mjs` 与 `node scripts/validate-generic.test.mjs` 均通过。

未实现：P2 的跨运行 coverage / gap 账本、inventory 枚举模式。协议已要求主 agent 在已有 `docs/<topic>/` 或 `_research/gaps.md` 时先读缺口、只补未完成项。
