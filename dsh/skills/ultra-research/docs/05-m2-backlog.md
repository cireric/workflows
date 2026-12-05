# 05 · M2 状态与后续

> **文档状态：M2 状态（2026-12-05）** — 记录 M2 范围决定、完成情况与未纳入项。当前架构见 [00-architecture.md](00-architecture.md)。
>
> 日期：2026-12-04｜依据：7 个真实运行、9 个会话、Munger replay
> 状态标记：✅ 已验证｜🟡 部分实现｜⬜ 未实现
> **2026-12-05 范围决定**：M2 只做 Replay、轻量 coverage 账本、3 题回归；其余转为后续 backlog 或不纳入（见各项标注）。

---

## P0 — 先把「已有结果」用起来

### 1. Replay / 重归约命令 ✅（已固化）

**问题**：用户经常只想换格式、补档案、重做报告，不想重跑 20 个 agent。

**目标**：`replay <sourceRun> --profile person --out <target>`：
- 读源 run 的 `waves/*.md`、`verified-claims.json`、`scratch/lead-ledger.json`、`brief.md`；
- 只跑 1 个 reduce agent；
- 输出目标 profile 的档案/报告；
- 不新增检索，不引入源外事实。

**验收**：Munger replay 已通过：1 agent、约 10 分钟、7 个档案文件、`validate-generic` 通过。已固化为 `scripts/prepare-replay.mjs` + `scripts/replay.workflow.js`，SKILL.md 有命令。

### 2. 跨运行 coverage / gap 账本 ✅（轻量版）

**问题**：用户反复说「补 G1」「G3 & G2」「继续 G5—G7」；当前靠对话手工维护，Armin 起了 6 个独立 workflow。

**目标**：
- 每个主题在 `docs/<topic>/_research/index.json` 记录：来源域、已枚举条数、已读条数、已摘要条数、缺口 ID、最后运行；
- 缺口 ID 稳定（G1、G2…），跨运行不重置；
- 新运行先读账本，只补未闭合项；
- `gaps.md` 与账本双向对应。

**验收**：同一主题第二次运行能列出「上次缺口 → 本次处理」表，不重复采集已关闭项。已实现 `scripts/coverage.mjs` 的 `init` / `add-run` / `list` / `close`。

---

## P1 — 通用研究能力

### 3. Inventory / catalog 模式 ⬜（M2 外，另立 skill）

**问题**：X 177 条只取 20、B 站 146 条只取 38、博客 359 条要按年摘要；`report`/`person` 都做不到逐条清单。

**目标**：
- `deliverable.profile: "catalog"`；
- 每条轴增加一个「枚举 agent」：先枚举条目（标题、日期、URL、类型），再抽样阅读；
- 输出 `archive/catalog.md`（分组表）+ `archive/coverage.md`（枚举率/缺失原因）；
- 支持 `enumerateLimit` 与 `readLimit`，明确「枚举全量、阅读抽样」。

**验收**：给定一个有公开列表的账号，枚举率 ≥80%，每条有 URL；登录墙/分页上限写进 coverage。

### 4. 档案增量更新 ⬜（M2 外）

**问题**：Buffett 先有 10 文件档案，再要 letters/speeches；当前 replay 会覆盖或另起目录。

**目标**：
- `--merge <docs/topic>`：读现有档案，只更新受影响的文件；
- 保留旧文件与来源；新增内容进对应章节；
- 冲突时写 `contradictions.md`，不静默覆盖。

**验收**：在现有 `docs/charlie-munger/` 上补一个缺口，旧文件不被删除，新内容带来源。

### 5. 后台任务进度与心跳 🟡（M2 外，文档说明）

**问题**：用户问「background job 一直在运行，这个是否已经卡死了？还有用吗？」。

**目标**：
- `run.json` 在每个 phase 更新 `phase`、`agents_started`、`last_heartbeat`；
- SKILL.md 在启动时告诉用户预计时长与检查方式；
- 卡住时能看出是「在途 agent」还是「deadline 等待」。

**验收**：运行 20 分钟后，用户能从 `run.json` 看出当前阶段、已完成轴、剩余预算。

---

## P2 — 质量与体验

### 6. 线索自动收口 ⬜（M2 外）

**问题**：Buffett/Munger 各 37 条线索，只关闭 10—11 条，26 条 pending；报告只能 partial。

**目标**：
- 按 `requiredQuestions`/`coreAxes` 给 lead 打分；
- 低价值 lead 自动关闭并写理由；
- 输出「未闭合线索 Top N」而不是 26 个 ID。

### 7. Practice profile 通用化 ⬜（M2 外）

**问题**：`practice` 仍绑 reader-v4 的 HTML 注释与逐句 review；通用实践指南不需要这么重。

**目标**：`deliverable.profile: "practice"` 走 generic 校验，输出「适用条件 / 第一步 / 验收 / 失效边界」，不再要求 reader-v4。

### 8. 质量指标与回归集 ✅（3 题版）

**问题**：目前只有 2 个测试脚本；没有跨任务的覆盖率/引用率基准。

**目标**：
- 固定 5 个回归题：人物档案、技术选型、事件核查、清单、实践指南；
- 指标：独立来源数、引用完整率、高风险双源率、未闭合 lead 数、用时、agent 数；
- 每次改 skill 跑一遍，记录到 `docs/evals/`。

---

## M2 完成情况（2026-12-05）

已完成：

1. **Replay 命令化**：`prepare-replay.mjs` + `replay.workflow.js`，1 个 reduce agent，不重采。
2. **轻量 coverage 账本**：`coverage.mjs` 的 `init` / `add-run` / `list` / `close`，稳定 G ID。
3. **3 题回归集**：`evals/cases.json` + `regression.test.mjs`（person / report / table）。

未纳入 M2：

- Inventory / catalog：另立 skill，不塞进通用研究编排。
- 档案增量更新、进度心跳、线索自动收口、practice 通用化：保持手工/现状。
- reader-v4 逐句证据绑定：保留为严格档，不重写。

**回归命令**：

```text
node scripts/workflow.test.mjs
node scripts/validate-generic.test.mjs
node scripts/replay.test.mjs
node scripts/coverage.test.mjs
node scripts/regression.test.mjs
```
