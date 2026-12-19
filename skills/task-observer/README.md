# task-observer

持续捕获技能改进机会的通用元观察者 skill（跨 `pi`、`dsh`、Claude Code、Codex、Cursor 等任意 Agent Harness）。在真实任务执行与评审中发现 skill 文件缺陷（L1）、协作断裂（L2）、流程缺口（L3），以零依赖纯 Python stdlib CLI 安全记入 `.tob/` 运行时目录，供定期 review 与暂存演进。

## 特性亮点

- **零第三方依赖**：纯 Python 3 标准库实现（跨平台原子锁 + 原子写 + 单调递增编号），挂载到任意项目开箱即用。
- **独立运行时目录 `.tob/`（全局优先）**：按 `TASK_OBSERVER_DIR` > 当前项目 `./.tob/`（若存在）> 全局 `~/.tob/` 解析，跨项目开发时自动汇总自有技能观察。
- **无需钩子即可使用**：默认支持按需/收尾显式触发；需要更高激活率时再按需接入 `AGENTS.md` 或宿主扩展（`pi` / `dsh`）。
- **低 Token 上下文读取**：提供 `scan`（启动紧凑摘要）与 `lookup --skill <name>`（按技能按需检索），避免整份 `log.md` 撑爆上下文。
- **安全暂存交付门控**：`stage init / diff / validate / apply / prune` 全链路闭环，校验通过并人工确认后才备份覆写 live skill。
- **自有技能范围过滤**：支持通过 `observed_skills` / `observed_skill_dirs` 仅观察自己维护的技能，自动屏蔽 `~/.agents/skills/` 等社区第三方技能噪音。

## 快速开始

### 1. 直接运行 CLI

```bash
# 仓库内可用 .venv/bin/python；跨项目可直接用 python3 <skill-dir>/scripts/task_observer.py
TOB=".venv/bin/python skills/task-observer/scripts/task_observer.py"

# 初始化全局 ~/.tob/（推荐跨项目共用）或局部 ./.tob/（项目隔离）
$TOB init --global
$TOB init --local

# 查看统计与 review 到期状态
$TOB status

# 查看当前生效的观察范围（白名单）
$TOB scope

# 启动紧凑扫描（范围 + OPEN 标题 + 通用原则）
$TOB scan

# 按技能检索相关 OPEN 观察（含 All skills）
$TOB lookup --skill tdd

# 记录一条观察
$TOB append \
  --session-context "正在做什么任务" \
  --skill "tdd" \
  --type internal \
  --phase "red 阶段" \
  --title "明确 Behavioral Red 示例" \
  --confidence high \
  --issue "发生了什么" \
  --improvement "具体改哪一节" \
  --principle "可推广的原则"
```

### 2. 配置仅观察自有技能（推荐）

默认情况下（`observed_skills` 与 `observed_skill_dirs` 均为空）会观察所有技能。若只想盯着自己维护的技能、忽略 `~/.agents/skills/` 等社区技能，在 `.tob/config.json` 中配置白名单：

```json
{
  "observed_skills": [],
  "observed_skill_dirs": ["skills", "pi/skills", "dsh/skills"]
}
```

- 有效范围 = `observed_skills` ∪ `observed_skill_dirs` 下所有含 `SKILL.md` 的子目录名（支持 `~` 与相对路径）。
- `All skills`（跨技能原则）与 `New skill candidate: ...`（新技能候选）默认豁免。
- 传入范围外技能时，`append` 会硬拦截报错（如需人工破例可加 `--force-scope`），`lookup` 直接跳过。

### 3. 触发与多 Agent 适配（无需强制 Hook）

| 触发方式 | 适用 Agent | 特点 |
|---|---|---|
| **显式调用 `/task-observer [subcmd]`** | 所有 Agent（`pi`、`dsh`、Claude Code 等） | 零配置、零空闲开销、100% 确定触发 |
| **`AGENTS.md` 2 行引导** | `pi`（`AGENTS-pi.md`）、`dsh`（`AGENTS-dsh.md`）、通用 | 无需写插件，适合常驻观察模式 |
| **宿主扩展 / 插件（可选）** | `pi` extension / `dsh` Cordis plugin / Claude Code hook | 仅当需要最高自动激活率时启用 |

各宿主详细挂载与配置方案见 [references/environments.md](references/environments.md)。

## 工作流程

```text
[会话开始/按需触发] → init + scan → 执行前 lookup --skill
       ↓
[全程静默观察] → 发现 L1–L3 信号 → append 落盘
       ↓
[会话收尾浮现] → 按 skill 分组摘要（默认 log-and-defer，不擅自改动）
       ↓
[定期 Review] → /task-observer review → archive → 交叉比对与审批 → mark + next-review
       ↓
[安全暂存交付] → stage init → 编辑暂存副本 → stage diff → stage validate → 确认后 stage apply → stage prune
```

## 调用入口与子命令

| 调用 / CLI 子命令 | 用途 |
|---|---|
| `/task-observer init` / `init` | 初始化 `.tob/` 目录与项目级 `config.json` |
| `/task-observer status` / `status` | 查看 OPEN / ACTIONED / DECLINED / NO STATUS 统计与到期天数 |
| `/task-observer scan` / `scan` | 输出低 Token 的启动概览（范围 + review 状态 + OPEN 标题 + 通用原则） |
| `/task-observer scope` / `scope` | 输出解析后的观察技能白名单 |
| `/task-observer lookup <skill>` / `lookup --skill <name>` | 仅检索目标技能相关的 OPEN 观察 |
| `/task-observer review` | 加载 `references/weekly-review.md` 执行完整 review |
| `append` / `mark` / `archive` / `next-review` | 观察记录、状态更新、归档、更新 review 日期 |
| `stage init \| diff \| validate \| apply \| prune` | 暂存 live skill、递归 diff、发布前门控校验、人工确认合入、保留最近 N 版 |

## 观察范围（L1–L3）

- **L1** — skill 文件缺陷（规则模糊、缺失、反复违规）
- **L2** — skill 间协作断裂
- **L3** — 工作流 / 方法论缺口

项目级经验（L4 agent 行为、L5 工具/环境 quirks）归 `learnings` skill。

## 运行时目录结构（`~/.tob/` 或 `./.tob/`）

```text
~/.tob/  (或 ./.tob/)
├── config.json                  # 配置（白名单、归档天数等，不污染 skill 源码）
├── log.md                       # 活跃观察日志（追加式）
├── counter.txt                  # 单调递增编号（归档后永不复用旧编号）
├── last-review-date.txt         # 上次 review 日期
├── .backups/                    # mark/archive/stage apply 自动轮转备份（保留 3 份）
├── archive/                     # 历史已解决观察归档（log-YYYY-MM-DD.md）
└── skill-updates/               # skill 修改暂存区（YYYY-MM-DD/<skill-name>/）
```

## 参考文档

| 文件 | 用途 |
|---|---|
| `SKILL.md` | Agent 行为协议（核心指令） |
| `references/weekly-review.md` | 周期 review 流程、审批策略与暂存校验门控 |
| `references/skill-authoring.md` | 创建/编辑 skill 的分类、保密分层与规范 |
| `references/environments.md` | 多 Agent（`pi` / `dsh` / 通用）挂载、触发层级与迁移指南 |
