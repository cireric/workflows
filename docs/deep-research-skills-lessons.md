# Deep-Research-skills 经验总结

> 从 [Weizhena/Deep-Research-skills](https://github.com/Weizhena/Deep-Research-skills) 项目中提取的可迁移设计经验——聚焦于"如何用结构化机制控制 LLM 行为"这一核心问题。

**分析日期**：2026-06-25
**项目来源**：本地仓库 `~/Project/learn-research/Deep-Research-skills/`，全部核心文件已完整阅读
**确信度声明**：各经验标注确信度（高/中/低），基于代码直接证据的为高，基于推理的为中，基于推测的为低。

---

## 目录

1. [项目本质](#1-项目本质)
2. [核心设计模式](#2-核心设计模式)
3. [架构经验](#3-架构经验)
4. [值得警惕的问题](#4-值得警惕的问题)
5. [与本项目（cireric-skills）的关联](#5-与本项目cireric-skills的关联)
6. [验证来源索引](#6-验证来源索引)

---

## 1. 项目本质

Deep-Research-skills 不是一个传统软件项目——它是一个 **AI 技能包（Skill Pack）**。"代码"主要是声明式的提示词模板（Markdown + YAML frontmatter），而非过程式程序逻辑。

| 类型 | 行数 | 占比 |
|-----|------|------|
| Markdown（SKILL.md + agent + modules） | ~2500 | ~90% |
| Python（validate_json.py × 4 副本） | 640 | ~8% |
| Shell（install + test） | ~100 | ~2% |

核心资产是**提示词工程**，不是传统编程。唯一的外部依赖是 `pyyaml`。

项目灵感来自 [RhinoInsight 论文](https://arxiv.org/abs/2511.18743)，该论文提出两个控制机制：

| 论文概念 | 项目实现 | 映射确信度 |
|---------|---------|----------|
| Verifiable Checklist（可验证清单） | `outline.yaml` + `fields.yaml` + `validate_json.py` | 高 |
| Evidence Audit（证据审计） | `web-search-modules/` 搜索策略路由 + `[uncertain]` 标记 | 高 |
| Human/LLM Critic（批评修正） | `AskUserQuestion` 分阶段强制确认 | 高 |

---

## 2. 核心设计模式

### 2.1 Schema-First 数据收集：先定义"要收集什么"，再让 AI 去收集

**做法**：Phase 1 先产出 `fields.yaml`（字段定义），Phase 2 才启动搜索。搜索 agent 的 prompt 明确要求"按 fields.yaml 定义输出 JSON"，最后用 `validate_json.py` 校验覆盖率。

**为什么有效**：没有 schema 约束时，LLM 的搜索行为是"看到什么写什么"——结果不可预测、不可比较、不可聚合。有了 schema，每个研究条目的输出结构一致，可以横向对比、生成表格、自动校验。

**抽象规则**：

> 让 LLM 产出结构化数据时，先定义 schema 再执行收集，而非收集后再整理。Schema 是控制 LLM 输出一致性的最低成本手段——比后处理清洗便宜得多。

**适用场景**：任何需要 LLM 批量产出同类信息的任务——竞品分析、文献综述、功能对比、数据标注。

**确信度：高**——代码直接证据，`research/SKILL.md` Step 4 生成 `fields.yaml`，`research-deep/SKILL.md` Step 3 引用 `fields.yaml` 约束输出。

---

### 2.2 不确定性显式标注：让 LLM 诚实表达"我不知道"

**做法**：prompt 要求 LLM 对不确定的字段值标记 `[uncertain]`，并在 JSON 末尾附加 `uncertain` 数组列出所有不确定字段名。报告生成阶段自动跳过这些字段。

**为什么有效**：LLM 的默认行为是"编造看起来合理的答案"而非承认不知道。`[uncertain]` 机制改变了激励——不惩罚不确定，但要求显式声明。这比"请确保准确性"这种软约束有效得多，因为它给出了具体的标记格式。

**抽象规则**：

> 不要要求 LLM"确保准确"——这是空话。而是提供具体的标记格式（如 `[uncertain]`），让 LLM 在不确定时使用该格式而非编造。标记后的数据可以被下游程序自动处理（跳过、降权、人工复核）。

**适用场景**：任何 LLM 产出需要可信度评估的场景——知识库构建、数据提取、事实核查。

**确信度：高**——代码直接证据，`research-deep/SKILL.md` prompt 模板第 2-3 条明确要求。

---

### 2.3 搜索策略的模块化路由：不同场景用不同搜索方法

**做法**：5 个搜索策略模块（`github-debug`、`general-web`、`academic-papers`、`chinese-tech`、`stackoverflow`），agent 在搜索前**强制加载**对应模块，复杂任务可组合多个模块。

**为什么有效**：没有路由时，LLM 对所有搜索任务用同一套策略——搜 bug 和搜论文用同样的查询方式，效率极低。模块化路由让 LLM 在正确场景下使用正确的搜索源和查询技巧。**强制加载**（MANDATORY）是关键——如果只是"建议加载"，LLM 经常会跳过。

**抽象规则**：

> 将"搜索"拆分为场景化的策略模块，并强制 LLM 在执行前加载对应模块。通用搜索策略是"什么都能搜但什么都搜不好"——场景化策略让 LLM 知道去哪搜、怎么搜、搜到后怎么评估。

**适用场景**：任何 LLM 需要信息检索的 skill——调试、调研、文档查询、代码搜索。

**确信度：高**——代码直接证据，`web-search-agent.md` 第 29 行 "MANDATORY Module Loading" + "DO NOT skip this step"。

---

### 2.4 人在回路的分阶段确认：每个关键决策点都要求用户确认

**做法**：Phase 1 有 3 个确认点（items 列表、时间范围、已有字段），Phase 2 每批执行前需批准。确认使用 `AskUserQuestion`（Claude Code）/ `request_user_input`（Codex）。

**为什么有效**：LLM 的研究规划容易跑偏——可能遗漏重要条目、选错搜索范围、字段定义不合理。分阶段确认的成本是用户多几次交互，收益是避免整个研究方向错误后的返工。**关键在于确认点的选择**——不是每步都问，而是在"方向性决策"处问。

**抽象规则**：

> 在 LLM 工作流的"方向性决策点"设置人工确认，而非"执行性步骤"。方向性决策（研究什么、怎么定义、搜多深）一旦错误，后续所有工作作废；执行性步骤（具体搜索、格式化输出）错误成本低，可以自动修正。

**适用场景**：任何多步骤 LLM 工作流——规划、研究、代码生成、文档编写。

**确信度：高**——代码直接证据，`research/SKILL.md` Step 1/2/3 均有 `AskUserQuestion`，`research-deep/SKILL.md` Step 3 "need user approval before next batch"。

---

### 2.5 Prompt 模板的"硬约束"设计

**做法**：skill 中明确标注"Hard Constraint: 以下 prompt 必须严格复述，仅替换 {xxx} 中的变量，禁止改写结构或措辞"。并附 one-shot example。

**为什么有效**：LLM 有"改写优化"的倾向——给它一个模板，它经常"优化"措辞、调整结构、添加"更好的"表述。对于需要精确控制 LLM 行为的场景（如子 agent 的 prompt），这种改写会破坏设计意图。硬约束 + one-shot example 双重锚定，大幅降低改写概率。

**抽象规则**：

> 当 prompt 需要被另一个 LLM 传递给子 LLM 时，用"硬约束"声明 + one-shot example 双重锚定，防止中间 LLM 改写。自由改写适用于创意任务，精确传递适用于控制任务。

**适用场景**：多 agent 编排中，主 agent 向子 agent 传递结构化 prompt 的场景。

**确信度：中**——代码中有硬约束声明，但其有效性取决于 LLM 的遵从性，无法用确定性测试验证。

---

### 2.6 批量执行 + 断点续传

**做法**：`research-deep` 按 `batch_size` 分批启动 agent，每批需用户批准；通过检查 `output_dir` 中已完成的 JSON 文件实现断点续传。

**为什么有效**：研究 20 个条目时，一次性启动 20 个 agent 会耗尽资源且难以监控。分批执行控制并发，断点续传避免中断后从头开始。**断点续传的实现极其简单**——只需检查输出文件是否存在，不需要复杂的状态管理。

**抽象规则**：

> 批量 LLM 任务的并发控制用"分批 + 人工批准"模式，断点续传用"输出文件存在性检查"——不需要复杂的状态机，文件系统就是最简单的状态存储。

**适用场景**：任何需要批量调用 LLM 的任务——批量翻译、批量数据提取、批量代码审查。

**确信度：高**——代码直接证据，`research-deep/SKILL.md` Step 2 "Resume Check" + Step 3 "Batch by batch_size"。

---

## 3. 架构经验

### 3.1 中间产物用 LLM 友好的格式

**做法**：用 YAML 定义 schema、JSON 存储数据、Markdown 生成报告。没有数据库、没有 API、没有复杂序列化。

**为什么有效**：LLM 读写 YAML/JSON/Markdown 的能力远强于操作数据库或调用 API。选择 LLM 天然擅长的格式，减少了格式转换错误和 prompt 复杂度。

**抽象规则**：

> LLM 工作流的中间产物格式应优先选择 LLM 天然擅长的格式（YAML/JSON/Markdown），而非人类工程传统中的"更好"格式（数据库/protobuf/自定义 DSL）。格式选择的标准是"LLM 读写准确率最高"，而非"人类维护最方便"。

**确信度：高**——代码直接证据，整个工作流的中间产物均为 YAML/JSON/Markdown。

---

### 3.2 三阶段工作流：大纲 → 深度调研 → 报告

**做法**：

```
Phase 1: /research <topic>
    → 模型知识生成初步框架 → Web Search 补充 → 用户确认
    → 输出: outline.yaml + fields.yaml

Phase 2: /research-deep
    → 读取 outline → 批量启动 web-search-agent → 每条目输出 JSON
    → 校验: validate_json.py 确保字段覆盖
    → 输出: results/*.json

Phase 3: /research-report
    → 读取所有 JSON → 生成 generate_report.py → 执行输出
    → 输出: report.md
```

**为什么有效**：三阶段将"规划"和"执行"分离——Phase 1 是规划（定义研究什么、怎么定义），Phase 2 是执行（按定义去搜索），Phase 3 是综合（将结果组织为可读报告）。这种分离使得规划错误可以在执行前被发现和修正，而非执行完才发现方向错误。

**抽象规则**：

> 复杂 LLM 任务应分为"规划-执行-综合"三阶段，而非一次性完成。规划阶段产出结构化的执行计划（schema/outline），执行阶段严格按计划产出数据，综合阶段将数据转化为可消费的输出。阶段间的中间产物（YAML/JSON）是控制点。

**确信度：高**——代码直接证据，5 个 skill 命令精确对应三阶段。

---

### 3.3 校验脚本作为质量门控

**做法**：`validate_json.py`（160 行 Python）在 Phase 2 的每个 agent 完成后运行，校验 JSON 输出是否覆盖了 `fields.yaml` 中定义的所有 required 字段。校验不通过则 agent 任务不算完成。

**为什么有效**：LLM 容易"偷懒"跳过难查的字段。校验脚本将"是否完整"从主观判断变为客观检查——覆盖率百分比、缺失字段列表、required 字段缺失则 FAIL。这是程序逻辑对 LLM 行为的强制性约束。

**抽象规则**：

> LLM 产出质量不能仅靠 prompt 约束——必须配合可执行的校验脚本作为质量门控。校验脚本将"是否完整/正确"从 LLM 的主观判断变为程序的客观检查。校验不通过则任务不算完成。

**确信度：高**——代码直接证据，`research-deep/SKILL.md` prompt 模板末尾 "Task is complete only after validation passes"。

---

## 4. 值得警惕的问题

### 4.1 四副本维护负担：平台适配的代价

**做法**：4 套 skill（Claude-EN/ZH、Codex-EN/ZH）+ 3 套 agent 定义，内容几乎相同。

**问题**：任何逻辑修改需同步 4 处。实际已出现微小差异——Codex 版 `research-deep/SKILL.md` 比 Claude 版少了 2 行。`validate_json.py` 被复制 4 次，任何 bug 修复需同步 4 处。

**抽象教训**：

> 当同一逻辑需要适配多个平台时，用"单一源 + 模板生成"而非"多副本手动同步"。副本间的差异会随时间累积，且难以察觉。如果平台差异仅限于 frontmatter 和路径引用，完全可以用模板引擎生成。

**确信度：高**——代码直接证据，4 份 `validate_json.py` 内容完全相同，Codex 版 `research-deep/SKILL.md` 行数差异已验证。

---

### 4.2 测试覆盖的盲区

**做法**：仅有 1 个 shell 测试覆盖安装脚本。核心逻辑（skill 工作流、validate_json.py）无测试。

**问题**：skill 的"逻辑"在 prompt 中，传统单元测试无法覆盖。但 `validate_json.py` 是可测试的 Python 代码，且是质量门控的关键组件——它如果出错，整个字段校验机制就失效了。

**抽象教训**：

> AI skill 项目中，prompt 逻辑难以测试，但辅助工具（校验脚本、转换脚本、安装脚本）必须测试。这些工具是 skill 可靠性的"承重墙"——prompt 可以靠人工审查，工具必须靠自动化测试。

**确信度：高**——代码直接证据，`tests/` 目录仅含 `test_install_codex.sh`。

---

### 4.3 CATEGORY_MAPPING 硬编码的脆弱性

**做法**：`validate_json.py` 内置了一个 `CATEGORY_MAPPING` 字典，映射中英文字段类别名。

**问题**：用户在 `fields.yaml` 中新增字段类别时，如果名称不在映射表中，校验可能误判。映射表与 fields.yaml 之间没有同步机制。

**抽象教训**：

> 当程序需要理解 LLM 产出的键名时，不要硬编码映射表——而是从 schema 定义（fields.yaml）中动态提取，或要求 LLM 使用 schema 中定义的精确键名。硬编码映射表是"人类替 LLM 做翻译"——不如让 LLM 直接用正确的名字。

**确信度：高**——代码直接证据，`validate_json.py` 第 11-20 行硬编码映射表。

---

## 5. 与本项目（cireric-skills）的关联

### 5.1 可直接借鉴的模式

| Deep-Research-skills 模式 | cireric-skills 中的适用场景 | 借鉴方式 |
|--------------------------|---------------------------|---------|
| Schema-First 数据收集 | info-collector 的 scope→search→analyze 管道 | info-collector 已有 `scope.json` 定义字段，但缺少 `validate_json.py` 式的覆盖率校验 |
| `[uncertain]` 标记机制 | info-collector 的分析结果 | 当前无不确定性标注机制，可引入 |
| 搜索策略模块化路由 | info-collector 的 search 阶段 | 当前搜索策略在 prompt 中内联，可提取为独立模块 |
| 校验脚本作为质量门控 | info-collector 的 analyze→review 阶段 | 当前 review 依赖 LLM 自评，可增加程序化校验 |
| 批量执行 + 断点续传 | info-collector 的 search 阶段（多源搜索） | 当前无断点续传，中断后需从头开始 |

### 5.2 应避免的问题

| Deep-Research-skills 问题 | cireric-skills 中的对应风险 | 预防措施 |
|--------------------------|---------------------------|---------|
| 四副本维护负担 | 如果 skill 需要适配多个 AI 工具 | 从一开始就用模板生成，不要手动复制 |
| 测试覆盖盲区 | info-collector 的 Python CLI 代码 | 为 CLI 的核心函数编写单元测试 |
| 硬编码映射表 | info-collector 的 URL 规范化逻辑 | 已用函数处理（`_normalize_url()`），但需注意新增规则时的维护 |

### 5.3 与 researcher-agent-core-methodology 的互补关系

`researcher-agent-core-methodology.md` 定义了 Researcher Agent 的**认知原则**（六层级模型、七条方法论原则），而本文档总结的是**工程实践**（如何用代码/提示词实现这些原则）。两者的映射：

| 认知原则（methodology） | 工程实践（本文档） |
|------------------------|-------------------|
| L3 证据收集：搜索范围与结论重要性匹配 | 2.3 搜索策略模块化路由 |
| L4 验证与抗偏：独立验证 | 2.2 `[uncertain]` 标记 + 3.3 校验脚本质量门控 |
| L5 综合与判断：结论标注确信度 | 2.2 `[uncertain]` 标记机制 |
| L6 元认知：监控研究过程 | 2.4 人在回路分阶段确认 |
| 原则 4 证据分级与穷举 | 2.1 Schema-First + 3.3 校验脚本 |

---

## 6. 验证来源索引

### 已验证来源

| 经验 | 验证来源 | 确信度 |
|------|---------|--------|
| Schema-First 数据收集 | `skills/research-en/research/SKILL.md` Step 4 + `skills/research-en/research-deep/SKILL.md` Step 3 | 高 |
| `[uncertain]` 标记机制 | `skills/research-en/research-deep/SKILL.md` prompt 模板第 2-3 条 | 高 |
| 搜索策略模块化路由 | `agents/web-search-agent.md` 第 29-56 行 | 高 |
| 人在回路分阶段确认 | `skills/research-en/research/SKILL.md` Step 1/2/3 + `skills/research-en/research-deep/SKILL.md` Step 3 | 高 |
| Prompt 硬约束设计 | `skills/research-en/research/SKILL.md` 第 33 行 + `skills/research-en/research-deep/SKILL.md` 第 35 行 | 中 |
| 批量执行 + 断点续传 | `skills/research-en/research-deep/SKILL.md` Step 2-4 | 高 |
| 中间产物用 LLM 友好格式 | 全项目中间产物均为 YAML/JSON/Markdown | 高 |
| 校验脚本质量门控 | `skills/research-en/research/validate_json.py` + `skills/research-en/research-deep/SKILL.md` prompt 末尾 | 高 |
| 四副本维护负担 | 4 份 `validate_json.py` 内容相同 + Codex 版 `research-deep/SKILL.md` 行数差异 | 高 |
| 测试覆盖盲区 | `tests/` 目录仅含 `test_install_codex.sh` | 高 |
| CATEGORY_MAPPING 硬编码 | `skills/research-en/research/validate_json.py` 第 11-20 行 | 高 |
| RhinoInsight 论文映射 | `README.md` 第 7 行 + arXiv:2511.18743 摘要 | 高 |

### 未验证来源

| 主张 | 来源 | 原因 |
|------|------|------|
| 硬约束 prompt 的实际遵从率 | 无 | 依赖 LLM 行为，无法用确定性测试验证 |
| 四副本差异的具体内容 | 仅比较行数 | 未逐行 diff 全部 4 份文件 |

---

*Skill Resolution: [used] prompt-engineering (隐式应用——分析 prompt 模板设计模式时参考了"执行者意识"和"结构化"原则) | [considered but not used] source-critique (评估 arXiv 论文来源时可用，但论文属 Tier 1 来源，无需额外批判) | [fallback] global available_skills*
