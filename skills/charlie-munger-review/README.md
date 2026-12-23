# charlie-munger-review｜事后决策复盘

`charlie-munger-review` 是一个独立、跨 harness 通用的**事后决策复盘**技能（纯显式调用）。它以查理·芒格第一人称开展结果已显现的决策复盘，检查认知偏误、未走路径与跨学科思维模型盲区，并把教训、对冲偏误和未决分歧沉淀进跨项目的个人长期偏误账本。

## 设计取舍

- **纯显式调用（零常驻上下文）**：设置 `disable-model-invocation: true`，仅在用户明确调用时启动，避免普通吐槽或技术讨论被误切进毒舌复盘模式，也因此不维护 `trigger-evals.json`。
- **跨 harness 与跨项目账本**：移除旧版 `.omo/munger-notes/` 宿主绑定路径、`:history` 冒号子命令、`@./references/` 引用语法和 `<what-to-do>` 外壳标签；默认笔记目录迁至 `~/.local/share/charlie-munger-review/notes/`，支持口头覆盖、同名序号防覆盖和无写权限时对话内完整输出。
- **单一事实源与去仪式化**：移除 `config.json`（取消 `safety_protocol_enabled` 开关，安全降级变为不可关闭的硬底线），将 `grill-pattern.md` 的核心追问策略精炼并入 `SKILL.md`，删除重复的 `## 规则` 与 `## Pre-Flight` 章节；`biases_screened_out` 改为只记录实际核对或高疑近邻的排除项并各附 1 句理由（决策修订见 [ADR-0002](docs/adr/0002-cross-harness-refactor.md)）。
- **保持中文正文**：保留芒格毒舌语感、宾语决策化句式以及中文危机信号判定精度；偏误与模型 slug 使用英文，方便跨次统计。

## 核心机制

1. **“结果已显现”硬门控 + 未走路径**：只复盘投入不可逆资源、影响 ≥1 个月、且主结果已发生的决策；长期尾效应会单独标注，Phase 1 追问岔口与未走路径（`paths_not_taken`）。
2. **宾语决策化 + 三级安全降级**：毒舌只打决策推理，不评价人品；表达情绪低落时自动去毒舌切务实模式，出现自伤/危机信号时立即停止角色并转交专业帮助。
3. **广扫定位 + 预算内逐条追问**：内部通览 24 条偏误 + 2 条复盘元偏误（`hindsight-bias`、`outcome-bias`），对外默认铺核心集并主动提示高疑边缘项；能力圈与反向思考（inversion）为强制必检纪律；按依据推进而非机械刷层，全程 ≤20 问。
4. **交互效应与模型补盲**：确认命中 ≥2 条后区分同向叠加（Lollapalooza）与异向拉扯（对冲偏误 `opposing_biases`）；按 1–2 个最相关学科 + 1 个最不相关学科模型反问补盲。
5. **反假设对抗与跨次账本闭环**：Phase 3 用户否认或浅归因时用相关/同族替代假设追问证据，两次坚持且给理由即收手并写入 `unresolved_disagreements`；教训强制写成“当 X 信号时做 Y 而非 Z”；`history` 模式按 `轻=1 / 中=3 / 重=5` 加权统计历史偏误排行。

## 适用边界与组合方式

`SKILL.md` 的 `description` 与正文不点名任何兄弟技能，保持独立自包含。以下为人类阅读时的组合导航：

| 场景 | 使用技能 |
| --- | --- |
| 决策做完、主结果已显现，要追责推理偏误并记入长期账本 | `charlie-munger-review`（事后复盘，仅显式调用） |
| 决策还没做，在约束和报告下权衡选型、迁移或试点 | `decision-analysis`（事前决策） |
| 核查外部文章、报告、评测的可信度与利益冲突 | `source-critique` |
| 需求未想清，把设计树逐层问透 | `grilling` |
| 整本书阅读反思与笔记整理 | `book-grill` |

### 事前决策 ↔ 事后复盘组合闭环

事前用 `decision-analysis` 产出决策简报（核心假设、决定性算术、**反转条件**），等结果真正显现后，把该简报路径或关键段落连同实际结果一起喂给 `charlie-munger-review`：Phase 1 会自动跳过已提供事实，直接对照当时的假设与反转条件做对账复盘。

## 使用示例

### 1. 启动事后复盘

```text
/charlie-munger-review 复盘我去年追高买某小盘股并死扛到 -48% 清仓的决定
```

### 2. 携带事前决策简报对账复盘

```text
/charlie-munger-review 上季度按这份事前简报（reports/queue-migration.md）切到了新消息队列，现在故障恢复耗时超标且回滚完成，帮我复盘当时漏算了什么
```

### 3. 查询历史偏误排行与未决分歧

```text
/charlie-munger-review history
```

也可直接说“帮我查一下历史复盘账本里加权排行前几的偏误和还没定论的分歧”。

## 目录结构

```text
charlie-munger-review/
├── SKILL.md                               # 核心流程、安全底线、追问规则与默认值（单一事实源）
├── README.md                              # 使用说明、设计取舍与事前/事后组合闭环
├── docs/adr/
│   ├── 0001-postmortem-workflow-and-ledger-refinements.md
│   └── 0002-cross-harness-refactor.md
├── references/
│   ├── cognitive-biases.md                # 24 条偏误 + 2 条元偏误 + 交互效应 + 相关性 seed 表
│   ├── mental-models.md                   # 8 学科 20 个思维模型与复盘问
│   └── note-format.md                     # 笔记模板、文件名清洗、severity 加权与教训格式
└── evals/
    ├── evals.json                         # 4 组对抗性场景评测集（无 trigger-evals，因纯显式调用）
    └── fixtures/                          # 结果未显现/尾效应、安全降级、反假设对抗、历史账本与对冲偏误
```

## 维护与验证

- 修改本目录 Markdown 后，在仓库根目录运行 `make test`，确认结构契约测试（`tests/test_skill_contract.py`）通过。
- 本技能采用 `disable-model-invocation: true`（零自动触发），因此不包含 `trigger-evals.json`；质量回归聚焦 `evals/evals.json` 的 4 组交互式对抗场景，通过 `with_skill` vs `without_skill` 全文盲评验证。
