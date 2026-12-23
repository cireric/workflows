# ADR-0006: Cross-Harness Refactor & Anti-Fatigue Simplification

**Status:** Accepted
**Date:** 2026-12-23
**Amends:** `0001`–`0005`（保留高价值核心机制，修订交互密度、归档策略、默认路径、配置与模板结构）

## Context

对 `skills/daily-focus`（189 行 `SKILL.md`、`config.json`、`templates/daily-focus.md` 及 ADR-0001–0005）进行跨 harness 通用化审视后，暴露出 7 项结构性问题：

1. **步骤 4 逐条两问导致轮次爆炸**：对任务池每条依次问「重要吗 → 等答 → 紧急吗 → 等答」（2×N 轮），10 条任务即 20 轮机械审讯，劝退日常晨间使用。
2. **步骤 2 自动归档劫持晨间流**：建池前强制对所有 >7 天且有未完成任务的旧文件逐条 4 选 1；停用两周后重启时，甚至 `quick` 模式也被迫先清陈年旧账。
3. **跨 harness 耦合与跨项目割裂**：默认 `focus_dir` 硬编码 `.omo/daily-focus`，既绑定旧宿主目录，又在切换仓库时把个人的聚焦记录与 `todo.md` 切碎到各个项目目录。
4. **规则与配置多处重复**：`quick` 模式散落在 7 处；文件格式与占位符在 `SKILL.md` 步骤 7、`## 每日文件格式`、`templates/daily-focus.md` 三处重复；配置项在 `config.json`、`## 配置` 表格、步骤 3B 注释三处重复；引用附属文件未用相对 Markdown 链接。
5. **三处隐蔽模板缺陷**：① 步骤 6A 追问出的 Next Action 在模板中无落盘槽位，存盘即丢；② 步骤 7 声明「过滤以 `>` 开头的说明行」，与模板第 3 行 `> 生成时间：…` 冲突；③ `## 未完待续` 区块永远留空（跨天延续实际扫描全文件 `- [ ]`）。
6. **触发方式与回退策略缺口**：缺少 `disable-model-invocation: true` 与 `argument-hint`，日常聊天提及「事情多」易误触且占用常驻上下文；缺少无写权限或用户要求「不保存」时的对话内完整交付回退策略。
7. **隔天收尾断点**：步骤 1 只检查「今天 − 1 天」，跳过一天后再运行（如周一）会漏掉最近一次运行日 Top N 的收尾核对。

## Decisions

1. **默认存储迁至 `~/.local/share/daily-focus/`**：移除 `.omo/daily-focus` 宿主路径，跨项目共享个人聚焦记录与 `todo.md`；支持对话口头覆盖路径，无写权限或用户说「不保存」时在对话中完整交付 Markdown。
2. **移除 `config.json`**：将稳定默认值（`~/.local/share/daily-focus/`、`todo.md`、`Top 3`、`archive_days=7`、默认中文跟随用户语言）内联 `SKILL.md` 作为单一事实源，支持口头覆盖。
3. **纯显式调用**：front matter 增加 `disable-model-invocation: true` 与 `argument-hint: "[quick]"`，`description` 精简为人读单句摘要（不点名任何兄弟技能，不建 `trigger-evals.json`）。
4. **步骤 4 改为「批量初筛 + 仅对边界任务追问」**：代理结合上下文（延续任务原重要度、`[doing]`、截止信号）一次性给出四象限初判草案供整体校准，仅对模糊或竞争 Top N 席位的少数边界条目追问 1–2 句，消除 2×N 逐条审讯。
5. **历史归档瘦身**：>7 天且无 `- [ ]` 的文件静默移入 `archived/`；有 `- [ ]` 的过期文件在标准模式合并为 **1 次批量提示**（全移入 `todo.md` / 挑几条进今日 / 全部放弃并归档 / 暂缓），取消逐条 4 选 1；`quick` 模式仅执行静默归档，跳过交互清理并在末尾轻提待清理文件数。
6. **模板整合至 `references/daily-focus-format.md`**：删除 `templates/daily-focus.md` 与空 `templates/` 目录，合并模板、字段约定、回写标注与 `todo.md` 注释范例为单一事实源；补齐 Top N 的 `下一步`（Next Action）槽位、删除冗余 `## 未完待续` 区、移除冲突的 `>` 过滤规则。
7. **隔天收尾回退**：步骤 1 优先查昨日文件；若昨日不存在，回退查找近 7 天内最近一次未收尾的 `YYYY-MM-DD.md` 进行 Top N 轻量收尾（实现 ADR-0005 Deferred 项）。

## Preserved from ADR-0001–0005

做减法选 Top N 与四象限显式舍弃（象限④自带真实搁置原因）、同日复看幂等分支（默认建议补记执行记录）、脑暴拆解/澄清/长远愿景分流、`todo.md` 三种状态标记与容错降级、近 7 个历史文件跨天延续批量化 + 带日期忽略冷却（≤1 天，兼容无日期旧标注）、`quick` 快速模式一次圈选与近似四象限落盘、吃青蛙难度降序、Next Action 物理动作细化、三档时间预估与容量预警均完整保留。
