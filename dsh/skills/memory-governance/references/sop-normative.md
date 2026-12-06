# 治理规范（触发器表 + 审批矩阵）

> 执行规范唯一事实源（本技能目录内），自包含。T1 的「六步」= SKILL.md 执行指令。

## 触发器规则表（信号 → 动作）

| # | 信号 | 阈值（可调） | 动作 | 责任 |
|---|---|---|---|---|
| T1 | 每周例行 | 每周五（或自定义） | 完整**六步**治理复盘（SKILL.md） | Agent 发起并执行；候选动作待用户审批 |
| T2 | MEMORY.md 容量 | ≥ 80%（默认 10 KiB；以 `mnemon.runtimeMemory.memoryLimitBytes` 为准） | 按「Runtime 退役决策」清理：低价值直接退役，有价值才去 Documents/Space | Agent 主动；勿假设溢出自动兜底 |
| T3 | USER.md 容量 | ≥ 80%（默认 4 KiB；以 `mnemon.runtimeMemory.userLimitBytes` 为准） | 保守合并画像条目；**不送** Memory Space | Agent 主动；系统超限自动兜底 |
| T4 | Documents active 容量 | ≥ 80%（≈ 8 MiB / 10 MiB）⚠️ 控制台 A 级；可读 `index.json` B 级 | 冷热分层审视，生成 LRU 归档候选（读 `lastAccessedAt`）；不可读 → 未覆盖 | Agent 出候选，用户审批 |
| T5 | 记忆体零召回 | 连续 ≥ 14 天无召回/写入 ⚠️ 控制台数据 | 过时 / 停用 / 迁移候选；工具面不可得 → 未覆盖，不得推断 | Agent 出候选 |
| T6 | 发现记忆错误/冲突 | 与当前证据明显矛盾 | 呈证 → **用户确认后** replace / remove | Agent 呈证，用户决策 |
| T7 | 插件 / dsh 版本变更后 | 每次升级、安装、卸载 | mnemon_status 快照 + Pack 基线（人工导出） | Agent 触发，用户执行导出 |
| T8 | 治理前备份 | 任何**删除/归档/合并**前 | 优先运行技能内 `scripts/mnemon-pack-export.mjs`（默认 `~/.mnemon/backup/`；同格式 ZIP，含 manifest+checksums；`--out` / `--package` / `--keep` 可选）；也可走控制台：设置 → 记忆系统 → 备份与迁移 → 导出 ZIP；**不含三方 Provider 数据与 state/ 凭据**；路径未取得 → 阻断破坏性动作 | Agent 触发并校验（脚本执行或用户导出） |
| T9 | 同主题多次召回 miss | 连续 3 次查询无命中 ⚠️ 会话内可观察；跨会话无计数工具 | 会话内即登记候选池；跨会话不可得 → 未覆盖 | Agent 出候选 |
| T10 | 记忆体目录异常 | unhealthy / 连接失败 | 诊断（Provider 能力对照），不删除数据 | Agent 排查 |
| T11 | 长任务/会话收尾 | 产出可复用经验 | 自检 ≤1 条即时写候选池 | Agent |
| T12 | 周治理会话扫描 | 每轮 T1 时 | 近 7 天会话提取失败/踩坑/新结论入候选池（方法见 SKILL 步骤 5；**核心层不依赖第三方插件**，`session_health` 仅可选增强） | Agent |
| T13 | 复用旧经验失败/被纠正 | 事件发生即登记 | 负样本入候选池（同一观察项**累加计数**，不新增重复行）；累计 2 次 → 降级/删除候选（D 级起） | Agent |
| T14 | Documents 过程记录堆积/语义重复 | 项目簇 ≥10 篇，或过程记录标题占比 ≥50%，或同特性 ≥3 篇，或特性已关闭/合并/发版 | 按 `references/documents-governance.md` 出「保留/收口/蒸馏合并/归档/删除」候选；关闭事件先写收口或 canonical；同主题 ≥2 篇优先蒸馏合并 | Agent 出候选，用户审批 |

## 审批矩阵（治理边界）

| 动作 | 工具 | 需要用户审批？ | 可逆性 | 前置条件 |
|---|---|---|---|---|
| Runtime `add` | mnemon_runtime_memory | 否（用户已提供事实） | 可逆（replace/remove） | — |
| Runtime `replace` / `remove` | mnemon_runtime_memory | **是**（用户更正/撤回时除外） | replace 可逆；remove 后不可恢复 | old_text 唯一命中；**remove 先触发 T8**（replace 可逆不强制） |
| 多条 replace/remove（含**碎片合并**） | 同上 | **是**，清单逐项、可整批一次确认 | 同上 | 先触发 T8 备份 |
| Document `create` / `update` | mnemon_document_manage | 否 | 可逆（revision 递增） | 内容 UTF-8、容量内 |
| Document `archive` | mnemon_document_manage | **是**（单向） | **不可逆**（产品层面） | 先触发 T8；工具内部先建冷索引，Host 验证后才移动原文 |
| 批量 Document `archive` | mnemon_document_manage | **是**，逐项 | **不可逆** | 每项有收口/替代文档；T8；每批 ≤20 篇 |
| 蒸馏合并（create/update canonical + archive/delete 旧件） | mnemon_document_manage / UI | **是**，逐项 | canonical update 可逆；archive/delete 不可逆 | 覆盖矩阵通过；先 create/update 拿 revision；T8；旧件逐项确认 |
| Document `delete`（单篇） | mnemon_document_manage（若 action 含 delete）/ UI | **是** | **不可逆**（无冷索引） | T8；canonical 完全覆盖；`confirmed: true` + `expectedRevision` + `fileRevision`；记录 ID/hash |
| 批量 Document `delete` | 同上 | **是**，逐项 | **不可逆** | 每项有 canonical + 覆盖矩阵；T8；每批 ≤20；工具未暴露 delete 时只出候选 |
| 手动删文档文件 | ❌ 禁止 | — | — | 会破坏 index / 冷引用一致性 |
| `mnemon_remember` / `mnemon_link` | mnemon_remember / link | 否（普通长期写入） | 按 Provider 能力 | 先 recall 查重 |
| `mnemon_forget` | mnemon_forget | **是** | 软删除（Native）/ Provider 语义 | Provider 支持 forget；**先触发 T8**（三方删除可能不可逆） |
| 记忆体停用/删除 | mnemon_memory_body_update / 概览 UI（删除） | 删除**是**；停用否 | 停用可逆；删除不可逆（三方=断开登记） | 删除**先触发 T8**；最后一个原生 Store 不可删 |
| 记忆体合并 | mnemon_memory_body_merge | **是** | 非破坏性（来源库保留、默认停用） | 仅 Native；**先触发 T8** |
| Pack 备份 / 恢复 | 控制台导出 / 导入 | 恢复**是** | 备份可逆 | 校验 checksum / JSON schema |

> 补充边界（v2.10）：
> - Runtime 退役先判价值：低价值/过时/可复现 → 直接 remove；有价值再按形态去 Documents 或 Memory Space，且先拿到精确终态回执再 remove（详见 SKILL「Runtime 退役决策」）。**archive 只属于 Documents，Runtime 无归档语义。**
> - `critical` 条目（importance=critical）默认只进候选，须单独确认；**禁止直接建议 remove/迁移**。
> - 部分批准（如「确认 1、3」）只执行被点名条目，其余保留待批。
> - T4 的 Documents 容量/LRU 可只读 `<storageRoot>/documents/index.json`（B 级回退，root 已知时；控制台 A 级优先）；T5 零召回天数仍无对应工具 → 未覆盖，不得推断。
> - Pack/ZIP 只含 Runtime + Documents + Mnemon Native Memory Spaces；三方 Provider 数据与 `state/` 凭据不在包内，针对三方的破坏性动作需 Provider 侧备份。
> - **凡 T8 覆盖的破坏性动作（remove / forget / archive / 合并 / 记忆体删除），Pack 路径未取得 → 一律阻断**，报告标「备份未完成，已阻断」。
> - Documents 语义治理按 `references/documents-governance.md`：**无收口/canonical 不归档、不删除**；唯一证据/K 类不归档；仅标题/日期（D）不得执行；项目索引引用不计入 ≥3 次恢复阈值。
> - **文档删除只用于蒸馏合并后完全被 canonical 覆盖的重复件**：T8 + 逐项确认 + `confirmed` + `expectedRevision` + `fileRevision`；K/唯一证据/unknown/有活跃依赖不删；工具未暴露 delete 时只出候选，禁止手动删 `.mnemon` 文件或用 update 伪造。

## 版本

| 日期 | 版本 | 变更 |
|---|---|---|
| 2026-09-06 | v2.0 | 自包含唯一事实源；T1 修「五步→六步」；T8 明确含合并并补 Pack 导出路径；审批矩阵补「碎片合并」行 |
| 2026-09-08 | v2.1 | P0 同步：T4/T5 标注控制台数据依赖（不可得→未覆盖）；T8 改硬 gate（路径未取得→阻断）；审批矩阵补 Runtime 退役顺序、critical 保护、部分批准边界 |
| 2026-09-08 | v2.2 | 依官方文档修订：T2/T3 阈值改为以 `mnemon.runtimeMemory.*` 配置为准；T8 补精确 UI 路径与 Pack 覆盖范围；退役规则改为「先判价值再定去向」，删除「一律先写 Space」 |
| 2026-09-08 | v2.3 | T9 标注跨会话无计数工具（不可得→未覆盖）；T13 明确同一观察项累加计数、不新增重复行 |
| 2026-09-08 | v2.4 | 候选池落点迁至 `$DSH_HOME/state/memory-governance/pending-sediment.md`（规范无变化，仅运行态路径） |
| 2026-09-08 | v2.5 | T4 补 `index.json` 只读 B 级回退（计数/size/lastAccessedAt）；补充边界同步 T4/T5 可得性区分 |
| 2026-09-08 | v2.6 | T12 标注核心层不依赖第三方插件（`session_health` 仅可选增强，缺失不阻断） |
| 2026-09-08 | v2.7 | 审批矩阵补 T8 前置（单条 remove/forget/archive/记忆体删除）+ 记忆体合并行；T4 单位改 MiB；补充边界加「T8 未满足即阻断」 |
| 2026-12-04 | v2.8 | 新增 T14（Documents 过程记录堆积/语义重复）；审批矩阵补批量 archive 与合并（update+archive）；补充边界同步 `documents-governance.md` |
| 2026-12-04 | v2.9 | T8 增加技能内 `scripts/mnemon-pack-export.mjs` 一键导出（默认 `~/.mnemon/backup/`）；控制台导出保留 |
| 2026-12-05 | v2.10 | Documents 蒸馏合并与删除：T14 扩为保留/收口/蒸馏合并/归档/删除；审批矩阵补 delete（单篇/批量）与蒸馏合并；补充边界同步 |
