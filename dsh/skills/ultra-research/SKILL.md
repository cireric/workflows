---
name: ultra-research
description: 用 DSH workflow 并行调查公开来源、追查反证并交付可引用的研究或档案。用于用户点名 ultra-research，或要求「收全」「多轮追查」「多平台覆盖」「系统核验」的复杂问题。单点问答走轻量流程；全量清单需先约定枚举范围与来源边界。
disable-model-invocation: true
---

# Ultra-research

把研究拆成 4—8 条独立轴，每条轴跑 `harvest → expand → verify`，用文件交接；再按用户要的交付物归约。默认交付「带引用的研究报告」；人物/机构档案、表格、严格审计报告是同一工作流的不同 profile。

## 1. 先定交付物

读 [protocol.md](references/protocol.md) 的简报与预算规则。从用户请求判断交付物，不要默认写报告：

| profile | 用于 | 主要产物 |
|---|---|---|
| `report` | 一个问题、一个判断、一次调研 | `report.md` + 主张表 + 缺口 |
| `person` | 人物/机构生平、思想、言论、渠道 | `archive/` 下 profile、timeline、ideas、quotes、channels、sources、README |
| `table` | 清单、对比、选型、排名 | `report.md` 内的 Markdown 表 + 来源 |
| `reader` | 对外/关键决策、需要逐句审计 | reader-v4 报告 + 逐句复核 |

用户说「应收尽收」时，先写清枚举边界（平台、年份、内容类型），再选 `person` 或 `table`；不要假装报告等于全量清单。

如果项目里已有 `docs/<topic>/` 档案或 `_research/gaps.md`，先读现有文件与未闭合缺口，把缺口写成 `requiredQuestions` 或新轴；本次只补缺口，不重跑已完成部分。输出时更新同一档案目录，保留旧文件。

## 2. 初始化与简报

从目标项目目录或其子目录运行；路径从技能安装位置解析。已知项目边界时传入项目根目录：

```text
node "<技能绝对路径>/scripts/init-run.mjs" [项目根目录]
```

采用返回的绝对 `outDir`。在 `outDir/brief.md` 写：核心问题、必答问题、每条轴的覆盖边界、研究截止日期、软截止、交付 profile、读者、语言、已知访问限制。轴 ID 按 `angles` 数组顺序固定为 a1、a2…。

## 3. 调用 workflow

读 [run.workflow.js](scripts/run.workflow.js) 全文，作为 `script` 原样提交：

```js
workflow({
  meta: { name: "ultra-research", description: topic },
  script: workflowSource,
  args: {
    topic, angles, outDir, language, requiredQuestions, coreAxes, asOf,
    budget, timeBudgetMs,
    deliverable: { profile, title, audience, sections, columns, files, maxBytes },
  },
  run_in_background: true,
})
```

`topic`、`angles`、`outDir` 必填。`requiredQuestions` 原样传入；`coreAxes` 用 1 起始下标标出对核心判断最重要的轴。`budget` 默认 standard（24 次调用、30 分钟软截止）；deep 为 40 次、60 分钟；small 为 12 次、15 分钟。到软截止后停止派发新采集/扩展/轴内核验，完成在途任务、交叉核验与归约。

`deliverable.profile` 默认 `report`。`person` 的默认文件集是 `README.md/profile.md/timeline.md/ideas.md/quotes.md/channels.md/sources.md`；`table` 必须给 `columns`。`sections` 对 `report` 与 `person` 的综合报告生效。`maxBytes` 控制单文件目标大小，默认 16000。

调用前把 `run.json` 状态设为 `running`，记录 DSH 版本、profile、模型；后台返回 job ID 后立即记录，`job_output` 结算后把脚本结果合入 `run.json`。失败/取消按 protocol 的中断与恢复处理。

## 4. Replay 与跨运行账本

### Replay：只重做交付物，不重采

已有 run 的 `waves/`、`verified-claims.json`、`lead-ledger.json` 可复用：

```text
node "<技能绝对路径>/scripts/prepare-replay.mjs" "<sourceRun>" --profile person --out "<target>"
```

然后读 [replay.workflow.js](scripts/replay.workflow.js) 全文，调用 `workflow`，`args` 传 `sourceDir`、`outDir`、`profile`、`title`、`requiredQuestions`、`files`。它只跑 1 个 reduce agent；完成后用 `validate-generic.mjs` 校验。适用于换格式、补档案、修复此前被路径问题漏掉的 handoff。

### 跨运行账本

在主题档案旁维护 `docs/<topic>/_research/index.json`：

```text
node "<技能绝对路径>/scripts/coverage.mjs" init "<index>" --topic "<topic>"
node "<技能绝对路径>/scripts/coverage.mjs" add-run "<index>" "<runDir>"
node "<技能绝对路径>/scripts/coverage.mjs" list "<index>"
node "<技能绝对路径>/scripts/coverage.mjs" close "<index>" G1 --note "已补"
```

新运行前先 `list`，把 open gaps 写成 `requiredQuestions` 或新轴；本次只补这些缺口。运行结束 `add-run`，账本会用失败任务和未闭合线索生成稳定 G ID，并记录来源域与计数。

## 5. 核对交付

先看 `run.reportFormat`：

- `generic-v1`：执行 `node "<技能绝对路径>/scripts/validate-generic.mjs" "<outDir>"`。检查报告非空、来源定义、主张表、缺口、档案文件/表格列。
- `reader-v4`：按 [report-gates.md](references/report-gates.md) 执行 `validate-delivery.mjs` 的 `--review-inputs` → 编辑复核 → `--review`。

校验失败先修，不要用「内容差不多」跳过。通用档只查结构与引用；语义核对由编排 agent 做：抽查高风险数字、日期、因果与限定条件，回查原文和反证。

`run.json` 状态：归约成功但未校验为 `pending_validation`；通用/严格校验通过后改 `validated`。交付时标明部分答案、未决问题和访问限制；对外/关键决策用途在人工签发前标「待签发稿」。

## 6. 完成判据

- 每个必答问题有答案、部分答案或未决说明。
- 每条事实有来源；高风险 supported 有双源或单源理由。
- `gaps.md` 列出失败轴、缺失交接、访问限制、未闭合线索。
- 档案 profile 的每个文件都存在且非空；表格 profile 的列齐全。
- 不把「报告写完」当成「研究完成」；证据不足就收窄结论或标未决。
