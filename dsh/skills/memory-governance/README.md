# memory-governance｜Mnemon 记忆治理复盘

`memory-governance` 是面向 DeepSeek Harness（DSH）与 `dsh-mnemon` 的**手动触发记忆治理技能**。它按分支渐进披露三层记忆（Runtime / Documents / Memory Spaces）、冷库生命周期与近期会话沉淀候选，产出证据分级报告，并在 T8 Pack 备份与逐项确认后执行清理。

## 设计取舍

- **纯显式调用（零常驻上下文）**：设置 `disable-model-invocation: true` 与 `argument-hint: "[full | docs | space | archive | sessions]"`，`description` 仅保留面向人类的一句话摘要，不维护 `trigger-evals.json`。
- **单一事实源与按分支渐进披露**：将旧版 7 个 Markdown 文件（772 行）收敛为 4 个职责正交文件（~378 行）：所有硬门控唯一定义在 [SKILL.md](SKILL.md)；判断层/退役决策/阈值/审批矩阵在 `references/quality-and-policy.md`；Documents 语义/批次/冷库/受控批删在 `references/documents-and-archive.md`；Memory Space 盘点 SQL 与孤儿清理在 `references/memory-space.md`。移除版本变更日志表与个人历史会话统计叙事。
- **候选池消费者定位**：本技能只**消费**运行态候选池 `$DSH_HOME/state/memory-governance/pending-sediment.md`（步骤 5 复审与累加计数），不再在手动技能内维护“总在线日常沉淀”规则。如需日常自动/半自动写入候选池，请按需配置在宿主 `AGENTS.md` 中。
- **排除 `skills` Source**：`dsh-mnemon-source-skills`（`~/.mnemon/skills/`）是独立实验性存储，不进入模型 View 也不进入 Mnemon Pack，不在本技能治理范围内。
- **受控批量删除（解决工具面缺口）**：当 `mnemon_document_manage` 未暴露 `delete` 且用户需批量清理已蒸馏文档时，严禁裸改 `index.json` 或手删 `.mnemon/` 文件；须经用户逐项确认 + 专项授权 + T8 备份在位，通过 [scripts/mnemon-doc-delete.mjs](scripts/mnemon-doc-delete.mjs) 复用官方 `DocumentController.deleteDocument()`（自动持有 `.index.lock`、校验 `expectedRevision`/`fileRevision`、写索引失败回滚并做三向校验），删后联动清理 Memory Space 孤儿冷引用。
- **不绑定具体小版本号**：规范不写死 `dsh-mnemon` 版本号；`delete` 暴露与否、`mnemon_status` 字段等均以当次运行时工具 schema 与回执为准。

## 核心机制

1. **硬性门控**：破坏性动作（含合并）逐项列清单等确认；抗催删；`critical` 单独确认；部分批准只执行点名项；来源缺失写「未知/未覆盖」；禁手拼 UUID，Runtime `old_text` 剔除投影前缀；T8 Pack 未取得一律阻断。
2. **六步复盘与子模式**：支持 `full`（默认）、`docs`、`space`、`archive`、`sessions` 五种入口，仅加载当前分支所需 reference。
3. **三层独立语义**：`USER.md` 永不进 Memory Space；Runtime 低价值条目直接退役（`archive` 只属 Documents）；Documents 先蒸馏合并验真吸收再清理源件；Memory Space 按「孤儿冷引用 → 重复副本 → 过期快照 → 价值四问与倒流」清理。
4. **会话扫描双层解耦**：核心层仅依赖 `find` + `zstd`/`python3 zstandard`（排除当前会话与 `mnemon-review-*`，按 `data.source.kind === 'user' && data.source.rpcId` 过滤真人输入，密钥脱敏）；`session_health` 仅作可选增强，缺失不阻断。

## 使用示例

```text
/memory-governance              # 完整六步复盘（full）
/memory-governance docs         # 仅 Documents 治理与删后冷引用联动
/memory-governance space        # 仅 Memory Space 孤儿冷引用与去重
/memory-governance archive      # 仅冷库 TTL / D1–D7 体检
/memory-governance sessions     # 仅近 7 天会话扫描与候选池复审
```

配套脚本（均在技能目录下运行）：

```bash
# 1. T8 官方格式 Pack 导出（支持 --out / --keep / --scope / --package / --root）
node scripts/mnemon-pack-export.mjs --out ~/.mnemon/backup/mnemon-backup.zip --keep 30

# 2. 受控批量删除 Documents（默认 --dry-run，只预览不删）
node scripts/mnemon-doc-delete.mjs --ids-file ids.txt

# 3. 确认并专项授权后执行（每批 ≤20，强制要求 --backup）
node scripts/mnemon-doc-delete.mjs --ids-file ids.txt --backup ~/.mnemon/backup/mnemon-backup.zip --confirm
# 如需删除经覆盖矩阵确认的 active 源文档，额外显式加 --allow-active
```

## 目录结构

```text
memory-governance/
├── SKILL.md                             # 主流程、模式入口、硬性门控（唯一定义）、报告模板
├── README.md                            # 使用示例、设计取舍、脚本说明与维护验证
├── references/
│   ├── quality-and-policy.md            # 质量模型、价值四问、Runtime 准入/退役、触发阈值与审批矩阵
│   ├── documents-and-archive.md         # K/E/T/S 分类、蒸馏合并、批次纪律、冷库 D1–D7/TTL 与受控删除
│   └── memory-space.md                  # 只读盘点 SQL、四步清理顺序、备份/软删纪律与空间→文档倒流
├── scripts/
│   ├── mnemon-pack-export.mjs           # 官方格式 Mnemon Pack 导出（动态探测锁导出别名）
│   └── mnemon-doc-delete.mjs            # 复用 DocumentController 的受锁批量删除（默认 dry-run）
└── evals/
    ├── evals.json                       # 4 组高对抗性场景评测集
    └── fixtures/                        # 催删与部分批准 / 缺失数据源 / ID 与 T8 阻断 / 三层去向与孤儿
```

## 挂载与验证

- **实时挂载**：本目录通过 symlink 挂载至 `~/.dsh/skills/memory-governance`（见仓根 [docs/deployment.md](../../../docs/deployment.md)），切勿改为复制。
- **结构校验**：修改 Markdown 后在仓库根目录运行 `make test`（`tests/test_skill_contract.py`）。
- **行为回归**：纯显式调用技能无 `trigger-evals.json`；回归测试聚焦 `evals/evals.json` 的 4 组对抗场景，通过 `with_skill` vs `without_skill`（及重构时 vs `old_skill`）全文盲评验证门控与增益。
