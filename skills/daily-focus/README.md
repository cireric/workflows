# daily-focus｜每日聚焦与优先级筛选

`daily-focus` 是一个独立、跨 harness 通用的**每日聚焦与优先级筛选**技能（纯显式调用）。它帮你在信息杂乱的早晨做减法：轻量收尾上日 Top 3、批量整合常驻待办与跨天延续、用重要-紧急矩阵筛出今日 Top 3、落实可立刻动手的下一步动作与容量预警，并按标准格式落盘每日聚焦清单。

## 设计取舍

- **纯显式调用（零常驻上下文）**：设置 `disable-model-invocation: true` 与 `argument-hint: "[quick]"`，仅在用户主动调用时启动，避免平时随口吐槽“事情好多”时误触发，也因此不维护 `trigger-evals.json`。
- **跨 harness 与跨项目个人目录**：移除旧版 `.omo/daily-focus` 宿主绑定路径，默认迁至 `~/.local/share/daily-focus/`（含 `todo.md` 与 `archived/`），切换仓库不割裂个人待办；支持口头覆盖路径，无写权限或要求「不保存」时在对话内完整交付 Markdown。
- **单一事实源与去重复**：移除 `config.json`（稳定默认值内联 `SKILL.md` 并支持口头覆盖）；将 `templates/daily-focus.md` 与占位说明、回写标注合并至 [references/daily-focus-format.md](references/daily-focus-format.md)；修复 Next Action 无落盘槽位、冗余 `未完待续` 空区与 `>` 注释行过滤冲突三处缺陷（决策见 [ADR-0006](docs/adr/0006-cross-harness-refactor.md)）。
- **防审讯疲劳与快速模式**：步骤 4 从逐条两问（2×N 轮）改为「批量初筛草案 + 仅追问边界项」；超过 7 天且含未完成任务的旧文件在标准模式合并为 1 次批量提示（`quick` 模式仅静默归档已完成文件并轻提待清理数量）。

## 核心机制

1. **同日复看幂等分支**：当日文件已存在时优先建议在原文件「执行记录」区补记完成情况（无复选框行），避免晚间重跑覆盖早晨计划。
2. **上日收尾与隔天回退**：优先核对昨日文件 Top N；昨日不存在时回退检查近 7 天内最近一次未收尾的运行日（如周一对应上周五）。未完成项直接进入今日池并标注 `→ 移入 YYYY-MM-DD` 防止重复计数。
3. **三来源建池与忽略冷却**：合并脑暴输入（拆分复合动作、澄清模糊项、愿景分流 `todo.md`）、`todo.md` 状态标记（`[someday:YYYY-MM-DD]` / `[doing]` / `[delegated:名字]` 与格式错误降级）以及近 7 个历史文件的跨天延续（按源文件分组批量询问，未选标注 `→ 已忽略（YYYY-MM-DD）`，1 天冷却期，兼容无日期旧标注）。
4. **批量初筛与 Top N 吃青蛙**：结合旧重要度、`[doing]` 与截止信号一次给出四象限初判草案，仅对模糊或竞争 Top N 席位的边界项追问 1–2 句；象限④ 每条保留真实搁置原因；Top N 按难度降序排列。
5. **Next Action 与容量预警**：标准模式落实每条 Top N 的具体物理动作与三档耗时（`<30 分钟` / `30 分钟–2 小时` / `半天以上`），超载时明确预警减负；`quick` 模式一次圈选、跳过细化与预估，仍输出近似四象限总览。

## 使用示例

### 1. 标准晨间聚焦

```text
/daily-focus
```

按“开场与上日收尾 → 轻量历史归档 → 建池 → 批量初筛定 Top 3 → 细化 Next Action 与容量预警 → 落盘”推进；支持对话中口头覆盖目录或数量（如“今天用 `~/notes/focus/`，选 Top 5”）。

### 2. 时间紧时快速聚焦

```text
/daily-focus quick
```

仅执行静默归档与建池，一次性展示全来源任务池由你圈选「今天必做」，跳过逐项追问、难度排序讨论与耗时细化。

### 3. 晚间同日复看 / 临时不落盘

```text
/daily-focus 今天 Top 3 我做完了前两条，帮我补记一下
```

```text
/daily-focus 今天先不保存文件，直接给我聚焦清单
```

## 目录结构

```text
daily-focus/
├── SKILL.md                           # 核心流程、默认值、控制词与状态标记表（单一事实源）
├── README.md                          # 使用说明、设计取舍与目录结构
├── references/
│   └── daily-focus-format.md          # 每日文件模板、路径回退、回写标注与 todo.md 头部注释范例
├── docs/adr/
│   ├── 0001-daily-focus-enhancements.md
│   ├── 0002-time-based-archive.md
│   ├── 0003-archive-threshold-configurable.md
│   ├── 0004-interaction-config-consistency.md
│   ├── 0005-carryover-batching-template-hygiene.md
│   └── 0006-cross-harness-refactor.md
└── evals/
    ├── evals.json                     # 4 组对抗性场景评测集（无 trigger-evals，因纯显式调用）
    └── fixtures/                      # 同日复看+只读回退 / 延续冷却+标记 / quick 模式 / 超载做减法+模糊拆解
```

## 维护与验证

- 修改本目录 Markdown 后，在仓库根目录运行 `make test`，确认结构契约测试（`tests/test_skill_contract.py`）通过。
- 本技能采用 `disable-model-invocation: true`（零自动触发），质量回归聚焦 `evals/evals.json` 的 4 组场景，通过 `with_skill` vs `without_skill` 全文盲评验证。
