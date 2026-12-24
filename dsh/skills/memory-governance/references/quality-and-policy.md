# 质量模型、Runtime 退役与治理策略

> 入口：SKILL.md 步骤 2–3。硬性门控（逐项确认、部分批准、`critical` 保护、T8 阻断、零编造）唯一定义见 [SKILL.md](../SKILL.md)。
> 判断不清回 §1 质量模型，执行权限回 §4 审批矩阵。

## 1. 判断层：记忆质量模型

### 三条元原则

1. **记忆的敌人不是「少」，是「不可判」。** 无法判定真/假、用/不用的条目是噪声，维护成本高于重写。
2. **举证责任在「保留」一方。** 留驻热记忆或常驻文档必须说清将来在什么场景被调用；答不出即候选退役/删除（执行仍需确认）。
3. **归档不是仓库，是待处理队列。** `archived > 0` 代表还有内容未蒸馏、未判死或待裁决；有价值应进 `active`，无价值应清理。

### 四维质量

| 维度 | 合格 | 反例 | 自检问句 |
|---|---|---|---|
| 可复用性 | 判据、取舍、边界、被证伪方案 | 过程账本、完成日志、票面 | 下次遇同类问题会改变做法吗？ |
| 唯一性 | 一处定义，他处 ≤1 行指针 | 双写、并行维护第二套 | 改这条要改几处？（>1 不合格） |
| 可验证性 | 证据级 + 复算口径 + 失效条件 | 裸结论、无口径快照数字 | 别人凭什么信、怎么复算？ |
| 时效性 | 不变量、慢变量 | 版本号、价格、跑分、单机状态 | 多久后会被现实推翻？ |

### 半衰期分层与五路决策树

| 半衰期 | 典型内容 | 归属（只能一层做主） |
|---|---|---|
| 不变量（年+） | 平台机制约束、协议语义、领域规则 | skill / canonical |
| 慢变（季度） | 决策与否决理由、架构取舍、高复现成本坑 | Documents canonical |
| 快变（周/月） | 版本号、模型对比、价格、单机配置 | 不写结论，只写取结论的方法与核对命令 |
| 一次性 | 过程账本、票号、提交号、测试计数 | 不记 |

```text
① 每轮都要知道且可压成一句话？        → Runtime（USER.md / MEMORY.md）
② 需完整阅读（设计/调查/复盘/交接）？   → Documents（canonical）
③ 跨会话事实/实体关系，适合按需召回？   → Memory Space
④ 「怎么做」的可复用操作步骤？          → skill
⑤ 以上都不是                            → 不记
```

### 价值四问（全技能唯一定义）

1. **将来在什么场景被调用？** 说不出 → 否。
2. **现在仍真、未被取代？** 过期 → 否。
3. **能否一条命令 / 一次 grep 从仓库推导？** 能 → 否（仓库有的是**代码**，不是**为什么这么写**，后者仍可留）。
4. **删掉后是否会有人因此做错决策？** 不会 → 否。

四问全「是」→ 保留或升级层级；任一「否」→ 候选退役/删除或降级为指针。**压缩 ≠ 删证据**：裁剪时效细节时保留结论来源指针（口径/日期、文档 ID 或 T8 Pack 路径）。

## 2. Runtime 准入门槛与冲突检查

五条全过才够格常驻热记忆：① **可复用**（非「X 已完成」）；② **非易复现**（命令查得到的不记）；③ **唯一归属**（无双归属）；④ **最具体层级**（细节下沉文档/技能，热记忆留薄指针）；⑤ **未过时**。

同步检查冲突（T6）：同一实体/路径/版本/规则出现多值、日期状态句、双归属、被新证据推翻 → 呈证后交用户裁决。

| 信号 | 类型 | 建议动作 |
|---|---|---|
| 一次性流水账 / 完成日志 / 可复现事实 / 日期状态句 | 衰减 | `remove`（不进 Documents） |
| 双归属 / 已被 SOP·技能覆盖 / 同主题碎片 | 重复 | 去重合并，留唯一事实源 |
| 被新证据推翻 / 版本号过期 | 过时 | `remove` 或 `replace` |
| 两处互相矛盾 | 冲突 | 呈证 → 用户裁决 → `replace` |
| 引用目标已删 / 无引用 | 孤儿 | 修指针或保留观察 |
| 成熟跨会话知识 | 蒸馏 | → Documents / Space / Skill 候选 |
| 密钥 / 原始输出 / 问题·猜测 | 跳过 | 不记 |

## 3. Runtime 退役决策

Runtime、Documents、Memory Spaces 是三个独立 Source；**`archive` 只属于 Documents，Runtime 无归档语义**。

1. **`target=user`**：只在 `USER.md` 内保守合并或精简，**永不送 Memory Space**。
2. **`target=memory` 先判价值**（任一为否 → **直接退役候选**，不强制先搬进 Memory Space；`critical` 须先单独确认）：①将来会跨会话复用？②仍真且未取代？③未被更具体文档/技能覆盖？
3. **三问全为是 → 按形态选去向**：
   - 每轮必知一句话 → 留 Runtime（精简/去重）；
   - 需完整阅读的设计/调查/复盘 → Documents（`mnemon_document_manage` create/update）；
   - 跨会话事实/决策/图关系 → Memory Space（`mnemon_remember`，先 recall 查重、选最窄空间）；
   - 介于两者 → 最具体层 + Runtime 薄指针（指针足够后再 remove 原条）。
4. **执行顺序**：迁移型必须**先写目标层并拿到精确终态回执**（Document revision / `remember` 回执；跳过重复需 recall 证据）→ 再 `remove`。直接退役型经审批与 T8 后 `remove`。
5. **溢出维护边界**：自动维护取决于当前主策略是否声明 `runtime-capacity` workflow（默认分层策略声明并会在获授权写入时触发本地压缩/归档；其他策略可能不触发）。容量超限应主动精简非 `critical` 条目或调整 `mnemon.runtimeMemory.*` 上限，**不要假设自动兜底**。

## 4. 治理触发器与审批矩阵

### 治理触发信号（阈值可调）

| # | 信号 | 阈值 | 动作 |
|---|---|---|---|
| T1 | 每周例行 | 每周五（或自定义） | 完整六步复盘（SKILL.md） |
| T2 | `MEMORY.md` 容量 | ≥80%（默认 10 KiB，以 `mnemon.runtimeMemory.memoryLimitBytes` 为准） | 按 §3 主动清理 |
| T3 | `USER.md` 容量 | ≥80%（默认 4 KiB，以 `mnemon.runtimeMemory.userLimitBytes` 为准） | 仅在 `USER.md` 内保守合并 |
| T4 | Documents active 容量 | ≥80%（默认 10 MiB） | LRU（`lastAccessedAt`）与语义治理 |
| T5 | 记忆体零召回 | 连续 ≥14 天无召回/写入（控制台数据） | 工具不可得 → 未覆盖，不推断 |
| T6 | 记忆错误/冲突 | 与当前证据矛盾 | 呈证 → 用户裁决 |
| T7 | `dsh`/插件版本变更 | 每次升级/安装/卸载 | `mnemon_status` 快照 + Pack 基线 |
| T8 | 破坏性动作前 | 任何删除/归档/合并前 | Pack 导出并校验（SKILL.md 硬性门控 §5） |
| T9 | 多次召回 miss | 连续 3 次无命中（仅会话内可观） | 跨会话不可得 → 未覆盖 |
| T10 | 记忆体健康异常 | unhealthy / 连接失败 | Provider 能力诊断，不删数据 |
| T12 | 会话扫描 | 每轮 T1 时 | 近 7 天核心层扫描 + 复审外部写入的 `pending-sediment.md`（SKILL.md 步骤 5） |
| T14 | Documents 堆积/重复 | 项目簇 ≥10 篇，或过程记录占比 ≥50%，或同特性 ≥3 篇，或特性关闭 | 走 [documents-and-archive.md](documents-and-archive.md) |

### 审批矩阵

| 动作 | 工具 / 路径 | 审批 | 可逆性 | 前置条件 |
|---|---|---|---|---|
| Runtime `add` | `mnemon_runtime_memory` | 否（用户已提供事实） | 可逆 | 过五判据 |
| Runtime `replace` | `mnemon_runtime_memory` | 是（用户当轮更正/撤回除外） | 可逆 | `old_text` 唯一命中（不含投影注解） |
| Runtime `remove` / 碎片合并 | `mnemon_runtime_memory` | 是（逐项，`critical` 单独） | remove 不可恢复 | `old_text` 唯一命中 + **T8** |
| Document `create` / `update` | `mnemon_document_manage` | 否 | 可逆（revision 递增） | UTF-8、容量内、工作区核对 |
| Document `archive`（单/批） | `mnemon_document_manage` | 是（逐项） | 产品层不可逆（原文保留） | 有收口/canonical + **T8** + 每批 ≤20 |
| 蒸馏合并 | `mnemon_document_manage` + 删除路径 | 是（逐项） | 源件清理不可逆 | 覆盖矩阵通过 + canonical 先拿 revision + **T8** |
| Document `delete`（单/批） | 工具支持时走 tool；否则专项授权运行 `scripts/mnemon-doc-delete.mjs` 或 WebUI | 是（逐项 + 批删专项授权） | 永久不可逆 | D1–D7 + **T8** + 每批 ≤20 + `expectedRevision`/`fileRevision` |
| 裸改/裸删 `.mnemon/` 文件 | ❌ 禁止 | — | — | 会破坏锁、索引与双写一致性 |
| `mnemon_remember` / `mnemon_link` | 同名工具 | 否 | 按 Provider 能力 | 先 recall 查重 |
| `mnemon_forget` | `mnemon_forget` | 是（逐项） | Native 软删 / 三方视实现 | `capabilities.forget=true` + **T8** |
| 记忆体停用 / 删除 | `mnemon_memory_body_update` / WebUI | 删除是；停用否 | 停用可逆；删除不可逆 | 删除前 **T8**；最后原生 Store 不可删 |
| 记忆体合并 | `mnemon_memory_body_merge` | 是 | 非破坏性（源库保留并默认停用） | 仅 Native + **T8** |
| Pack 恢复 | WebUI 导入 | 是 | 可逆 | 校验 checksum / schema |
