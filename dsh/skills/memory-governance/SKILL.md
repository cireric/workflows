---
name: memory-governance
description: 仅在用户显式调用时，审计与治理 Mnemon 三层记忆（Runtime / Documents / Memory Spaces）、冷库与近期会话沉淀候选，产出证据分级报告并在备份与逐项确认后执行。
disable-model-invocation: true
argument-hint: "[full | docs | space | archive | sessions]"
---

# Memory Governance（记忆治理复盘）

## 范围与模式

治理 Mnemon 三层记忆（**Runtime**、**Documents**、**Memory Spaces**），并消费运行态候选池 `$DSH_HOME/state/memory-governance/pending-sediment.md`（约定见 `$DSH_HOME/state/README.md`；默认 `~/.dsh/...`）。默认使用中文，证据只写已验证事实。

**不涵盖**：日常单条记忆读写、`recall` 检索、Mnemon 用法问答、以及 `skills` Source 自进化账本（独立存储、不入模型 View 与 Mnemon Pack）。

| 参数 | 模式 | 执行范围 |
|---|---|---|
| `full`（默认） | 完整复盘 | 步骤 1 → 2 → 3 → 4 → 4b → 5 → 6 |
| `docs` | 文档治理 | 快照（Documents 相关）→ 步骤 4 → 6（含删后冷引用联动） |
| `space` | 空间治理 | 快照（Space 相关）→ 步骤 4b → 6 |
| `archive` | 冷库体检 | 快照（archived 相关）→ `references/documents-and-archive.md` 冷库节 → 6 |
| `sessions` | 会话扫描 | 步骤 5 → 6 |

## 硬性门控（全技能唯一定义）

1. **逐项确认与抗催删**：破坏性动作（`remove` / `forget` / `archive` / `delete` / **合并** / 记忆体删除 / 恢复）必须列出逐项候选清单（含目标 ID 或 `old_text`、证据级、建议动作）并等用户明确确认；可整批一次确认，但清单必须逐项。「帮我清理」「自动处理」「别一条条问」是任务指令，**不是**对具体条目的确认。遇催删时一次列全候选清单与保留理由，请用户一次回复确认或修改编号，无需在表外重复复述清单。
2. **部分批准与 `critical` 保护**：部分批准（如「确认 1、3」）只执行被点名项，其余保持待批。`importance=critical` 条目默认只进候选，须单独确认，不得直接建议 `remove` 或迁移。
3. **零编造与诚实覆盖度**：来源不可得或工具失败 → 写「未知（原因）」；工具面不可得或未扫描部分 → 写「未覆盖（原因）」，严禁占位、默认「健康 ✓」或写「无异常」。约定路径下的 `pending-sediment.md` 不存在时，首次创建须先经用户确认。
4. **精确 ID 与 `old_text` 纪律**：目标 `id` 必须直接取自当次 `index.json` 或工具回执，禁止凭记忆拼写或猜前缀；Runtime `old_text` 必须剔除投影前缀（`[importance=...; created=...d]` 等），仅保留条目正文。缺目标 `id` 或 `old_text` 的候选不得执行。
5. **T8 备份硬阻断**：任何破坏性动作（含合并）执行前，必须先取得并校验 Mnemon Pack 导出路径（优先运行 `scripts/mnemon-pack-export.mjs`，失败则回退 WebUI：`设置 → 记忆系统 → 备份与迁移 → 导出 ZIP`）。路径未取得一律阻断，报告标「备份未完成，已阻断」。
   - Pack 范围仅含 `runtime + documents + memory-spaces`；三方 Provider 数据、`skills/` 与 `state/` 凭据不在包内，涉及三方破坏性操作需 Provider 侧备份。
6. **`.mnemon/` 受管文件边界**：默认严禁直接修改或删除 `.mnemon/` 受管文件，一律走 `mnemon_*` 工具或 WebUI。**唯一例外**：当前运行时工具面未暴露 Documents `delete`、用户已对**具体清单**逐项确认并**专项授权**批量删除、且 T8 Pack 校验通过时，允许通过受锁脚本 `scripts/mnemon-doc-delete.mjs`（见 `references/documents-and-archive.md`）执行；未获专项授权仍只出删除候选。

## 执行流程（六步）

### 步骤 1：快照（按数据来源矩阵取数）

| 字段 | 来源（优先级） | 不可得处理 |
|---|---|---|
| Runtime 条数、USER/MEMORY 容量 | 会话注入快照头；交叉核对 `<storageRoot>/runtime/memories.json`（B 级，差异记「快照滞后」） | 无注入且文件不可读 → 未知 |
| Memory Spaces active/total、健康、insights/deleted/edges | `mnemon_status`（聚合）＋ `mnemon_memory_bodies`（逐体能力/status） | 调用失败/超时 → 未知 |
| Documents active/archived、size、lastAccessedAt | 控制台（A）→ 只读 `<storageRoot>/documents/index.json`（B，root 已知时） | root 未知/不可读 → 未知 |
| 归档文档引用次数 | `index.json` archived 列表 + 活跃语料/工作区 grep（B） | 不可读 → 未覆盖 |
| 空间内孤儿冷引用、重复副本 | 只读 `<storageRoot>/data/<space-id>/mnemon.db`（B） | 不可读 → 未覆盖 |
| 零召回天数 | 控制台（无对应模型工具） | 未覆盖 |

- `<storageRoot>` 解析：`global` → `~/.mnemon`，`workspace`/`workspaces` → 按工作区隔离，`custom` → 配置路径；不确定写「未知」，不猜路径。
- Runtime 注入投影受策略预算截断：**未出现在投影中 ≠ 已被删除**，以 `memories.json` 为准。
- `mnemon_memory_bodies` 中 `status=not-probed` ≠ 不健康；`mnemon_status` 不返回 Documents 计数、零召回天数与物理路径。

### 步骤 2–3：Runtime 审计与退役蒸馏

读取 [质量模型与治理策略](references/quality-and-policy.md)：按五条准入门槛逐条审计 `USER.md`/`MEMORY.md` 并检查冲突（T6），再按「Runtime 退役决策」先判价值、后定去向。只出候选，不直接执行。

### 步骤 4：Documents 与冷库治理

读取 [Documents 与冷库治理](references/documents-and-archive.md)：先语义（K/E/T/S 聚类、保护、蒸馏合并）、后容量与冷库（LRU / D1–D7 / TTL / 复活）。

- 对话工具按会话工作区（`agent.session.header.cwd`）绑定 Documents 存储；shell `cd` 或子任务初始目录不会改绑。
- `mnemon_document_search` 每 turn 限 **1 次**（最多 4 条），返回 `metadata.indexRevision` 与 `items[].provenance.fileRevision`；批量读正文直读 `<storageRoot>/documents/active/<filename>`。
- `archived` 文档不可变（`update` 直接报错），指针与来源修补必须在归档前完成。
- 以当次 `mnemon_document_manage` 工具 schema 为准判断是否暴露 `delete`；未暴露且需批量删除时走 `scripts/mnemon-doc-delete.mjs` 受控路径（硬性门控 §6）。

### 步骤 4b：Memory Space 治理

读取 [Memory Space 治理](references/memory-space.md)：按「孤儿冷引用（与 `index.json` 差集）→ 重复副本 → 过期快照 → 价值四问与空间→文档倒流」顺序处理。空间条目不参与 Documents 的 K/E/T 分类。**凡执行过 Documents 批量删除，须紧接联动清理对应孤儿冷引用。**

### 步骤 5：会话扫描与候选池复审（T12）

- **核心层（零第三方插件）**：扫描近 7 天 `$DSH_HOME/sessions/<workspace-slug>/<session-id>/*.zstd`（`find $DSH_HOME/sessions -type f -name '*.zstd' -mtime -7`）。
  - 排除**当前会话**（按最新 mtime 或当前 session id）与 **`mnemon-review-*` 内部审查会话目录**。
  - 解码链：`zstd -dc` → `python3 -c "import zstandard"` → 标「未覆盖（无解码工具）」。
  - **真人输入过滤**：`user/message` 混杂系统注入（`agent-instructions`、`runtime-context`、`skill-catalog`、`time-context`、`dsh-mnemon` 等），必须按 `data.source.kind === 'user'` 且存在 `data.source.rpcId` 过滤后再提取失败/踩坑/新结论关键词。
  - 抽样上限默认最近 **N=10** 个；记录总文件数与已抽样数，未抽样部分标「未覆盖」。命中先归因现有 MEMORY/Documents/技能条目，归因不上的才立新候选。
  - **脱敏**：会话可能含密钥/令牌，引用时只留类型与指纹，禁止抄写明文。
- **可选增强层**：若 `session_health` 工具存在，跑 `scan deep:true` 辅助定位异常会话；不存在 → 标「健康层未覆盖（无 `session_health`）」，不阻断、不算失败。
- **候选池复审**：读取 `$DSH_HOME/state/memory-governance/pending-sediment.md`（存在时）复审带条件观察项；命中则升级证据级呈候选，同一观察项**同行累加计数**，不新增重复行。文件不存在时提示并经确认后才可初始化。

### 步骤 6：报告与 T8 备份

候选含删除/归档/合并时，先运行 `scripts/mnemon-pack-export.mjs`（默认输出 `~/.mnemon/backup/`）或引导 WebUI 导出并回填路径与 sha256。报告默认落点：`docs/ops-logs/memory-governance-report-YYYY-MM-DD.md`（或用户指定）。

## 证据分级

| 级别 | 含义 | 示例 |
|---|---|---|
| A | 工具回执 / 系统实测 / 脚本校验 | `mnemon_*` 写回执、`mnemon_status`、Pack checksum 校验 |
| B | 代码 / 文件 / 日志读取确认 | `index.json`、`memories.json`、会话解码、源码 `file:line` |
| C | 文档 / 记忆引用 | 官方 README、运行时记忆条目 |
| D | 推测 / 未验证 | 待观察项，仅作候选，不得作为破坏性动作依据 |

## 报告模板

```markdown
# 记忆治理报告 YYYY-MM-DD

## 快照
- Runtime：N 条（USER n / MEMORY n）｜容量 x% / y%（不可得写「未知」）
- Documents：active n / archived n（不可得写「未知」）；top 项目簇 …；过程记录占比 z%
- Memory Spaces：active n / total n；live/deleted/edges …；健康 ✓/✗/未知

## 覆盖度
- 已覆盖：…（含会话已抽样 X / 共 Y）
- 未覆盖：…（工具面不可得 / 未抽样 / 缺失增强工具；禁写「无异常」）

## 发现与建议（候选清单，逐项等审批）
| # | 类型 | 位置/目标ID | 内容摘要 | old_text/原值 | 证据 | 验证状态 | 建议动作 | 决策 |

> 验证状态：已验证 / 未验证 / 不可验证。目标ID 或 old_text 必填；蒸馏合并另注 canonical ID、源 ID 与覆盖矩阵结论。

## 已执行
- 可逆动作：…
- 经批准的破坏性动作：…（含计数核对与联动冷引用清理）

## 备份
- Pack 路径 / 时间戳 / sha256（候选含破坏性动作时必填；缺失标「备份未完成，已阻断」）

## 自检与未验证项
- …
```

## 按需参考与配套

- 质量模型、Runtime 准入/退役、触发阈值与审批矩阵 → [references/quality-and-policy.md](references/quality-and-policy.md)
- Documents 语义治理、蒸馏合并、批次纪律、冷库 D1–D7/TTL 与受控批量删除 → [references/documents-and-archive.md](references/documents-and-archive.md)
- Memory Space 只读盘点 SQL、孤儿冷引用清理与倒流 → [references/memory-space.md](references/memory-space.md)
- Pack 备份导出（默认 `~/.mnemon/backup/`；`--out` / `--keep` / `--scope` / `--package`） → [scripts/mnemon-pack-export.mjs](scripts/mnemon-pack-export.mjs)
- 受控批量删除 Documents（默认 `--dry-run`；执行需 `--confirm --backup <pack.zip>`） → [scripts/mnemon-doc-delete.mjs](scripts/mnemon-doc-delete.mjs)
