# workflows

个人 AI Agent 资产库：集中保存自建的 skills、pi 扩展与提示词、dsh 插件，以及配套的方法论文档。

## 三区

| 区 | 位置 | 作用 |
|---|---|---|
| 全局技能 | `skills/` | 跨 harness 共用的 Skill（`<name>/SKILL.md`） |
| pi 专属 | `pi/` | pi coding agent 的配置、专属 skills / extensions / prompts |
| dsh 专属 | `dsh/` | DeepSeek Harness 的专属 skills / plugins |

同一内容只放一个区：先判断归属哪个 harness——pi 用 `pi/`、dsh 用 `dsh/`，两个 harness 都该用才放 `skills/`。

## 目录地图

```text
skills/                     17 个全局 skill：SKILL.md + references/ scripts/ tests/ evals/ docs/
pi/
  AGENTS-pi.md              pi 全局指令
  settings.json             模型 / packages / subagents 配置
  mcp-adapter.json          MCP servers：context7 / grep / deepwiki
  web-search.json           web 抓取策略
  prompts/                  13 个 /command 提示词模板
  skills/tool-routing/      1 个 pi 专属 skill
  extensions/               pi-prompt-refiner、diff、pi-prefix-cache.ts 等
  docs/                     prompts.md 使用指南 + templates/PLAN.md
dsh/
  AGENTS-dsh.md             dsh 全局指令
  skills/                   3 个 dsh 专属 skill
  plugins/                  3 个 dsh plugin（package.json + cordis.patch.yml）
  docs/lsp-setup.md         DSH 官方 LSP 装配与排障
  evals/                    AGENTS-dsh.md 工具选择行为回归评测
agents/                     researcher.md、deepworker.md
docs/                       adr/（决策）、agents/（约定）、research/（本地笔记）
scripts/                    cleanup.py
tests/                      test_skill_contract.py（skill 目录结构校验）
```

## 关键入口

- Skill 目录契约：`docs/agents/skill-contract.md`
- 部署 / 挂载映射：`docs/deployment.md`
- 项目硬约束：`AGENTS.md`
- 术语表：`CONTEXT.md`
- 决策记录：`docs/adr/`
- pi 提示词使用指南：`pi/docs/prompts.md`

## 领域判断技能

按需要做的判断选择技能（默认支持自动触发与显式调用，标明“仅显式调用”的仅手动触发），链接内有调用示例、适用边界与评测集。

- [algorithm-design](skills/algorithm-design/README.md)：算法设计与验证实验——双模式覆盖确定性算法/数据结构设计与启发式/数据驱动调优（含 `references/` 与 `evals/`）
- [charlie-munger-review](skills/charlie-munger-review/README.md)：事后决策复盘（仅显式调用）——以查理·芒格第一人称毒舌复盘结果已显现的决策，检查认知偏误、未走路径与思维模型盲区，沉淀跨次偏误账本与可执行教训（含 `references/` 与 `evals/`）
- [coding-taste](skills/coding-taste/README.md)：编程品味与设计闸门——编码防过度抽象、单一权威校验、diff 简化评审（含 `evals/` 多文件 fixtures）
- [daily-focus](skills/daily-focus/README.md)：每日聚焦与优先级筛选（仅显式调用）——上日收尾、跨天延续冷却、重要-紧急矩阵批量初筛 Top 3 与 Next Action 细化，支持 `quick` 快速模式与跨项目本地落盘（含 `references/` 与 `evals/`）
- [decision-analysis](skills/decision-analysis/docs/usage.md)：事前决策分析——在现实约束与已有报告下给出可推翻的建议：行动、试点还是维持现状（含 `references/` 与 `evals/`）
- [prompt-engineering](skills/prompt-engineering/README.md)：提示词设计与审查——面向 LLM 执行者编写、诊断与瘦身 API 模板、子代理委派、Agent 系统提示词与 `SKILL.md`/`AGENTS.md`（含 `references/` 与 `evals/`）
- [source-critique](skills/source-critique/README.md)：外部信源与主张批判——评估文章、报告、评测、预印本与社区帖的可信度、利益冲突、溯源独立性与前提迁移（含 `references/` 与 `evals/`）

## 开发与验证

```bash
make install         # 创建 .venv + 安装依赖 + 注册 pre-commit
make test            # pytest：含 skill 结构契约测试
make test-structure  # 只跑 skill 结构契约测试
make lint            # ruff：覆盖 scripts/ 与 tests/ 的 Python
make typecheck       # mypy：覆盖 scripts/ 与 tests/ 的 Python
make format          # ruff format
```

`make test` 运行 `tests/test_skill_contract.py`：每个 skill 目录必须有 `SKILL.md`，front matter 的 `name` 必须等于目录名且描述非空，三区之间 skill 名不得重复。Node 项目的测试在各自包内运行（如 `skills/url2md` 的 `npm test`）。

## 环境

- **Python 3.13** — 通过 `make install` 创建 `.venv`（系统 Python 不满足要求）；所有 Python 脚本用 venv 运行
- Node 依赖按包安装（`npm ci`），`node_modules/` 不入库

## 不在版本库内

`docs/research/`、`.scratch/`、`.omo/`、`.tob/`、`.venv/` 与各包 `node_modules/` 均为本地状态，按 `.gitignore` 忽略。
