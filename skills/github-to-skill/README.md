# github-to-skill

把 GitHub 仓库中的一项可复用能力，整理为有明确职责、来源和验收依据的 Agent Skill。

给 Agent 一个仓库地址，默认先得到只读评估；明确要求构建并通过门槛后，才生成候选技能。你可以只做评估，也可以单独验证已有候选。

## 文档入口

- [背景与设计原则](docs/background.md)：为什么需要这个元技能，GitHub、Skill、工具与宿主如何分工。
- [使用指南](docs/usage.md)：准备条件、调用示例、产物检查、辅助命令与常见问题。
- [Agent 执行入口](SKILL.md)：供 Agent 按需加载的实际指令。

这份 README 与 `docs/` 面向使用者；`references/` 保存执行时需要的详细规则。Agent 处理仓库时从 `SKILL.md` 开始，不必预先加载整套用户文档。

## 能完成什么

| 模式 | 你提供什么 | 得到什么 |
|---|---|---|
| Evaluate，默认 | GitHub 仓库根地址，最好补充希望重复完成的任务 | 能力与风险分析、四种封装方式比较、推荐或拒绝理由、来源与未知项 |
| Build，显式请求 | 仓库、目标任务、新输出目录；可以补充已评估的固定版本 | 候选 Skill 目录、完整 SHA 与许可记录、必要资源、测试契约及验证结果 |
| Validate | 候选目录和希望验证的环境/行为 | 分项 PASS / FAIL / NOT TESTED、证据、阻断项与修复建议 |
| Update | 已有候选目录与目标分支/标签/SHA | 新旧 SHA 间 `files[]` 与许可差异、门控复核及需重跑的案例（只读） |

支持知识型、工作流型、工具型和组合型封装。封装前核对许可、安全、实际能力和复用收益；不适合的仓库可以拒绝构建。它优先复用上游成熟工具，不重写上游核心功能，也不把整个仓库塞进提示词。

## 最快开始

让宿主加载该技能，再给出请求：

```text
使用 github-to-skill，评估 https://github.com/github/gitignore
能否帮助我反复选择合适的 ignore 模板。只读，不构建。
```

宿主尚未注册技能时，可以明确提供 `SKILL.md` 的真实绝对路径，让 Agent 读取它及相关资源。具体提及语法和加载路径由宿主决定，详见使用指南。

## 使用条件与边界

- 评估远端仓库需要宿主提供已授权的仓库读取或浏览能力；离线快照可以用于有明确限制的评估。
- 构建需要安全的文件写入能力。`skill-creator` 是可选复用能力；没有初始化器时可直接创建标准文件。
- Python 3.10+ 仅用于可选辅助脚本。PyYAML 仅用于 YAML 检查和需要它的外部校验器。
- 默认不安装全局技能、不覆盖已有目录、不执行上游安装脚本、不修改系统设置、不发布远端。
- 标准格式可复用，不代表所有 Agent 都已完成发现、触发和执行验证；未测的环境必须单列。

## 文件分工

```text
github-to-skill/
├── README.md                 使用者入口与功能概览
├── SKILL.md                  Agent 执行入口
├── docs/
│   ├── background.md         背景、概念与设计取舍
│   └── usage.md              使用方式与常见问题
├── references/               按需加载的执行规则
├── scripts/
│   ├── skill_checks.py       可选本地检查与脚手架入口
│   ├── _provenance.py        来源、URL 与基础字段校验
│   ├── _validators.py        Markdown、元数据、测试契约与交叉一致性校验
│   └── _scaffold.py          最小候选骨架生成
├── evals/
│   ├── trigger-evals.json    正反路由触发评测集
│   └── evals.json            夹具门控与行为评测集
├── tests/                    回归测试与受控夹具
└── agents/openai.yaml        可选 Codex 元数据
```

详细规则：

- [评估依据](references/evaluation-guide.md)
- [封装与构建策略](references/conversion-strategies.md)
- [报告、来源、模板与验收契约](references/output-contract.md)
- [宿主能力与 creator 降级](references/host-compatibility.md)
- [行为测试索引与可移植检查](references/test-cases.md)

完整复制此目录即可携带用户文档与技能资源，无外部工作区运行依赖。

## 与技能打磨工作流组合

`github-to-skill` 负责**源头把关**（仓库评估、候选骨架、来源记录 `source.json` 与上游漂移检查 `Update`）；日常技能迭代（触发词瘦身、渐进式信息分层、可移植性改造与离线行为评测）适合交给通用的技能编写/评审工作流，两者通过产出内容衔接，不在 `SKILL.md` 间建立硬耦合：

- **交接输入**：先运行只读 `Validate`（或 `skill_checks.py validate <dir>`），把分项 `PASS / FAIL / NOT TESTED` 证据直接作为后续重构的诊断基线，避免重复查证。
- **候选毕业时机**：当衍生技能演进为独立自维护工具/包装器（例如仅调用本机系统二进制、实际兼容性跟随用户升级工具而非镜像上游仓库文档）时，可以退出 `--candidate` / `Update` 契约，不必强补 `source.json` 与 `tests/cases.md`，改按独立技能的 `evals/` 与单元测试维护；偶发核对上游变化时临时跑一次只读 `Evaluate` 即可。
- **结构复用**：毕业后仍可按需复用非候选模式 `skill_checks.py validate <dir>` 做元数据、相对链接与孤立文件检查。
