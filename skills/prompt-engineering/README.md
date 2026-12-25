# prompt-engineering｜提示词设计与审查

`prompt-engineering` 是一个独立、跨 harness 通用的**提示词工程与指令文档审查**技能。它面向 LLM 执行者设计、改写、审计与瘦身单轮 API/抽取模板、子代理委派 prompt、长程 Agent 系统提示词以及 `AGENTS.md` / `CLAUDE.md` 指令文档。

## 设计取舍

- **去耦合为独立通用技能**：移除了早期对 `agents/researcher.md` 系统提示词（`ABSTRACTION FIRST` 与“与系统提示词的接口”冲突裁决表）的硬依赖，脱离特定 Agent 即可自包含运行。
- **全场景双模式（1A）**：同时覆盖**编写/改写**（Author / Rewrite）与**审查/诊断/瘦身**（Audit / Diagnose），明确排除 Agent Skill 编写/评审（`skill-authoring`）、面向人类读者的文案写作（邮件、PRD、宣传稿）与 GitHub 仓库封装（`github-to-skill`）。
- **解开“抽象化 vs 上下文具体性”的张力**：清晰区分**可复用规则层**（移除项目/案例名后仍成立）与**任务上下文层**（路径、Schema、命令、边界示例必须具体无歧义），避免机械去具体化导致子代理盲飞。
- **吸收仓库沉淀并保持泛型（2R1）**：将本仓多份提示词设计经验（正向表述、单一事实源、可逆性护栏分布、防长会话衰减、渐进披露）完全去项目名后沉淀到按需参考文件 `references/agent-prompt-patterns.md` 与 `references/prompt-anti-patterns.md`，单次最多读一个。
- **反过度设计校准**：明确“删减冗余或保持精简是合法结论”，抵制给短小干净的 API prompt 强加角色扮演、空洞 CoT 和十条 `NEVER` 禁令。

## 核心纠偏闸门

1. **执行者与上下文边界（逐条过滤器）**：先定目标模型能力/衰减特性、运行形态和可见信息状态；补齐执行者看不到的事实与契约，并按执行者过滤删掉默认已做到或做不到的废话。
2. **原理替代补丁与分层抽象**：用规则 + 因果理由（why）替换历史事故禁令与点名案例补丁；正向引导优先，必要硬禁令须配正向替代；规则层保持抽象，任务层保持具体。
3. **护栏匹配可逆性与失败代价**：可逆且模型擅长的步骤保持原则驱动；不可逆高代价入口（框架/发现、破坏性变更、验证交付）放置硬不变量、检查点与可观察证据门槛。
4. **信息层级与单一事实源**：高杠杆约束与可判定完成标准前置、同类共置、同一规则只在一个权威位置定义、分支细节通过显式指针渐进披露。
5. **失败驱动核验**：用上下文盲区、规则冲突、边界/异常输入和“删掉此句是否影响行为”反查草稿；按任务规模输出且不泄露内部协议标签。

## 适用边界

| 场景 | 使用技能 |
| --- | --- |
| 编写、改写、审查或瘦身 API prompt、子代理委派 prompt、Agent 系统提示词、评测裁判 prompt、`AGENTS.md` / `CLAUDE.md` | `prompt-engineering` |
| 创建、改进、评审、瘦身或诊断单个 Agent Skill（含 `SKILL.md` 触发、目录分层与可移植性） | `skill-authoring` |
| 评估或把某个 GitHub 仓库转换为 Agent Skill | `github-to-skill` |
| 程序代码、接口设计、抽象过度/重复校验与 diff 简化 | `coding-taste` |
| 算法/数据结构设计，或内部离线规则调优与消融实验 | `algorithm-design` |
| 模型/工具/技术栈选型与迁移的事前决策 | `decision-analysis` |
| 评估外部文章、报告、评测、预印本或社区帖的可信度与溯源 | `source-critique` |
| 人类文案（邮件、PRD、周报）或日常一次性简单提问 | 无需加载额外技能 |

## 使用示例

支持模型按场景自动触发，也支持显式调用（如 `/skill:prompt-engineering`）。

### 1. 审查并瘦身臃肿 Agent 提示词

```text
/skill:prompt-engineering 结合最近几条工单失败记录，诊断这份客服退款 Agent 提示词里的规则冲突和补丁膨胀；
先给根因和瘦身策略，再输出去补丁后的精简版（不要继续往末尾打第 7 个补丁）。
```

### 2. 审查短 API 模板（反过度扩写）

```text
/skill:prompt-engineering 同事建议把这份 35 行的发票 JSON 抽取 prompt 扩成 150 行（加角色扮演、CoT 和十条禁令）。
请判断哪些改动真有必要、哪些是噪音，只修真正影响准确率的边界歧义。
```

## 目录结构

```text
prompt-engineering/
├── SKILL.md                             # 核心双模式五闸门协议（自包含，大多数任务无需读参考文档）
├── README.md                            # 使用说明、设计取舍与适用边界
├── references/
│   ├── prompt-anti-patterns.md          # 高频提示词反模式 Before/After 对照
│   └── agent-prompt-patterns.md         # 复杂 Agent / 衰减模型 / AGENTS.md / CLAUDE.md 通用模式
└── evals/
    ├── evals.json                       # 4 组带多文件 fixture 的对抗性评测集
    ├── trigger-evals.json               # 21 条触发/防误触测试集（10 正 11 负）
    └── fixtures/                        # 补丁膨胀冲突、子代理上下文盲区、可逆性护栏错配、干净短 prompt 校准
```

## 维护与验证

- `evals/evals.json` 的 4 组用例均配有 `evals/fixtures/` 多文件材料，覆盖事故补丁堆砌与自相矛盾规则、隔离子代理上下文盲区与无效说教、按可逆性与长会话衰减重配护栏、以及干净短 API prompt 的反过度扩写校准，适合运行 `with_skill` vs `without_skill` 盲评验证。
- 修改本目录 Markdown 后，在仓库根目录运行 `make test` 确认结构契约测试（`tests/test_skill_contract.py`）通过。
- 若未来出现真实提示词任务中的重复失效模式，优先补入 `references/prompt-anti-patterns.md` 或 `references/agent-prompt-patterns.md`，保持 `SKILL.md` 精简稳定。
