# ADR-0002: 跨 Harness 重构与去仪式化精简

**Status:** Accepted
**Date:** 2026-12-23
**Amends:** `0001-postmortem-workflow-and-ledger-refinements.md`

## Context

`charlie-munger-review` 初版及 ADR-0001 落地了复盘账本、未走路径、未决分歧与安全分级等高价值机制，但在跨 harness 通用化与实际执行审视中暴露出 6 个结构性问题：

1. 旧版正文未设置 `disable-model-invocation: true`，`description` 冗长且暴露内部流程与私有路径，容易在无关场景误触并浪费常驻上下文。
2. 存储路径硬编码 `.omo/munger-notes/` 且含 `:history` 冒号子命令语法、`<what-to-do>` 非标准标签及 `@./references/` 旧引用语法，绑定单一宿主且换项目即割裂个人账本。
3. `config.json` 将 `safety_protocol_enabled` 暴露为可关闭配置，违背安全底线原则，且多一次文件读取成本。
4. ADR-0001 要求“内部穷尽 24+2 偏误 × 20 模型 × 反演死法，并将所有未命中项逐条记入 `biases_screened_out`”，易诱发橡皮图章式的 20+ 条无关凑数清单，反而稀释对高疑近邻的真实核对。
5. `SKILL.md` 的 Phase 0–4、`## 规则`、`## Pre-Flight` 以及 `references/grill-pattern.md` 存在多重规则复述，维护成本高且注意力分散。
6. 正文虽声明中文与芒格语感，需明确与仓内纯英文方法论技能之间的语言边界及与事前决策技能的零耦合组合方式。

## Decisions

1. **保持中文正文**：保留芒格毒舌语感、宾语决策化句式与中文安全危机信号判定精度，偏误与模型 slug 维持英文，回复跟随用户语言。
2. **跨项目统一账本路径**：默认存储迁移至 `~/.local/share/charlie-munger-review/notes/`，支持口头覆盖路径、同名文件追加序号防覆盖、无写权限或用户拒存时对话内完整交付。
3. **移除 `config.json`**：将稳定默认值内联进 `SKILL.md` 作为单一事实源（允许对话中口头覆盖）；彻底取消 `safety_protocol_enabled` 开关，安全分级降级为无条件硬底线。
4. **修订扫描与 `biases_screened_out` 协议**：保留内部通览全库偏误与边缘项主动提示，取消 26×20 组合穷举与全量凑数抄写；`biases_screened_out` 改为仅记录本次实际核对过或高疑近邻但最终排除的偏误，并各附 1 句排除理由。
5. **合并 `history` 入口**：取消 `/charlie-munger-review:history` 冒号子命令，统一为同 skill 参数或自然语言模式（`argument-hint: "[history | 决策简述]"`）。
6. **纯显式调用与精简重构**：front matter 增加 `disable-model-invocation: true` 与精简人读 `description`（零兄弟技能点名耦合）；将 `grill-pattern.md` 核心追问策略精炼并入 `SKILL.md` 后删除，清除 `<what-to-do>`、`## 规则`、`## Pre-Flight` 三重冗余。

## Preserved from ADR-0001

“结果已显现”硬门控 + 长期尾效应分档、Phase 1 未走路径（`paths_not_taken`）、必检 2 纪律（能力圈 + inversion）、2 条复盘元偏误（`hindsight-bias`、`outcome-bias`）、Lollapalooza 与对冲偏误（`opposing_biases`）、Phase 3 反假设对抗与未决分歧闭环（`unresolved_disagreements`）、“当 X 信号时做 Y 而非 Z”教训格式、`severity` 三档加权口径（`轻=1 / 中=3 / 重=5`）以及安全分级边界样例均完整保留。
