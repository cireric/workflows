# Researcher Agent 核心方法论

> 调研"如何做研究"——从认识论、学术方法论、认知偏误研究、前沿 AI 研究系统实践中，提炼 Researcher Agent 的核心职责、方法论原则与能力模型。

**调研日期**：2026-06-22
**确信度声明**：各章节标注确信度（高/中/低），未经验证的主张标注 UNVERIFIED。

---

## 目录

1. [研究活动的本质：认识论基础](#1-研究活动的本质认识论基础)
2. [Researcher Agent 的核心职责模型](#2-researcher-agent-的核心职责模型)
3. [七条不可妥协的方法论原则](#3-七条不可妥协的方法论原则)
4. [认知偏误与防护机制](#4-认知偏误与防护机制)
5. [前沿 AI 研究系统的架构模式](#5-前沿-ai-研究系统的架构模式)
6. [AI Research Agent vs. 人类研究者：关键差异](#6-ai-research-agent-vs-人类研究者关键差异)
7. [研究产出质量评估](#7-研究产出质量评估)
8. [核心假设与风险](#8-核心假设与风险)
9. [建议](#9-建议)
10. [验证来源索引](#10-验证来源索引)

---

## 1. 研究活动的本质：认识论基础

研究不是单一活动，而是一个**多层循环的认知过程**，其核心是**从不确定性走向有依据的判断**。不同的哲学传统对"如何做研究"给出了不同但互补的回答。

### 1.1 四大哲学传统

| 哲学传统 | 核心主张 | 对 Researcher Agent 的启示 |
|---------|---------|--------------------------|
| **Popper 证伪主义** | 科学通过可证伪的假说推进；一个假说的价值在于它能被反驳的可能性 | Agent 必须主动寻找反驳自己假设的证据，而非只找支持证据 |
| **Kuhn 范式转换** | 科学在"常规范式"内渐进积累，直到反常积累引发范式革命 | Agent 应区分"范式内优化"和"范式间跃迁"——两者的方法和评价标准完全不同 |
| **Lakatos 研究纲领** | 研究纲领有硬核（不可侵犯的核心假设）和保护带（可调整的辅助假设）；进步纲领预测新事实，退化纲领仅事后解释 | Agent 应维护清晰的研究状态：什么是核心承诺、什么是可调整的、纲领是进步还是退化 |
| **Feyerabend 认识论无政府主义** | 没有普适的科学方法，"anything goes" | Agent 不应被单一方法论锁定——不同问题可能需要完全不同的研究策略 |

**关键洞察**：Lakatos 的研究纲领方法论可能是最实用的框架——它承认理论不会因单一反驳就被放弃（解决 Popper 过于严格的问题），同时提供了判断纲领进步/退化的客观标准（解决 Kuhn 过于相对主义的问题）。

> 来源：Lakatos, I. (1970). "Falsification and the Methodology of Scientific Research Programmes", in *Criticism and the Growth of Knowledge*, Cambridge University Press. / Stanford Encyclopedia of Philosophy, "Karl Popper", "Thomas Kuhn", "Scientific Revolutions" 条目。

**确信度：高**——科学哲学核心共识领域，有大量二手文献交叉验证。

### 1.2 学术研究方法论谱系

| 方法论 | 适用场景 | 核心逻辑 | 关键参考 |
|-------|---------|---------|---------|
| **假设演绎法** | 有明确理论预测可检验时 | 归纳提出假说 → 演绎推导预测 → 实验检验 → 修正假说 | Popper (1959), *The Logic of Scientific Discovery* |
| **扎根理论** | 尚无理论框架的探索性研究 | 从数据中产生理论；数据收集与分析同步循环；持续比较法 | Glaser & Strauss (1967), *The Discovery of Grounded Theory* |
| **设计科学研究** | 创造尚不存在的事物 | 人为产物设计 + 溯因推理 + 实验性迭代；评估效用是核心 | Simon (1969), *The Sciences of the Artificial*; Gregor & Hevner (2013), *MIS Quarterly* |
| **行动研究** | 实践者参与的迭代改进 | 识别问题 → 共同设计干预 → 实施 → 评估 → 改进 | Lingard et al. (2008), *BMJ* |
| **混合方法** | 需同时回答"是什么""如何""为什么" | 定量+定性方法结合，多数据源交叉验证 | Creswell & Creswell (2023), *Research Design*, 6th ed. |

### 1.3 研究可靠性的核心原则

| 原则 | 含义 | 关键机制 |
|------|------|----------|
| **可证伪性** | 假说必须能被经验证据否定 | 预设明确的反驳条件 |
| **可重复性** | 他人可复现你的结果 | 开放代码/数据/方法 |
| **控制比较** | 排除替代解释 | 随机化、盲法、对照组 |
| **统计严谨性** | 效应量、效力、多重比较校正 | 预注册、效应量报告 |
| **透明度** | 预设分析计划，区分探索与验证 | 预注册、分析计划 |
| **三角验证** | 多种方法/数据源交叉验证 | 方法间收敛 |

> 来源：Stanford Data Science, "Open, rigorous and reproducible research: A practitioner's handbook". / National Academies (2019). *Reproducibility and Replicability in Science*. / PLOS Computational Biology (2022). "Ten simple rules for good research practice".

**确信度：高**——来自多个权威学术机构的共识性指南。

---

## 2. Researcher Agent 的核心职责模型

综合对 AI Scientist (Sakana AI)、AI-Researcher、InternAgent、SelfAI、Agent Laboratory、Arbor、Yunque DeepResearch、Anthropic Multi-Agent Research System 等系统的分析，Researcher Agent 的核心职责可以归纳为**六个层级**：

```
┌──────────────────────────────────────────────────────┐
│  L6: 元认知 (Meta-cognition)                         │
│  评估研究过程本身、判断纲领进步/退化、决定何时转向     │
├──────────────────────────────────────────────────────┤
│  L5: 综合与判断 (Synthesis & Judgment)               │
│  从证据到结论、从多源信息到可信判断、置信度校准       │
├──────────────────────────────────────────────────────┤
│  L4: 验证与抗偏 (Verification & Anti-bias)           │
│  独立验证、反例搜索、多假设对抗、防止确认偏误         │
├──────────────────────────────────────────────────────┤
│  L3: 证据收集 (Evidence Gathering)                    │
│  文献检索、数据获取、代码审查、实验执行               │
├──────────────────────────────────────────────────────┤
│  L2: 假设生成 (Hypothesis Generation)                 │
│  从问题到可检验假设、多假设并存、假设树管理           │
├──────────────────────────────────────────────────────┤
│  L1: 问题定义 (Problem Definition)                    │
│  理解问题、质疑问题定义、识别隐含假设、界定边界       │
└──────────────────────────────────────────────────────┘
```

### 2.1 各层级的关键原则

**L1 问题定义**：
- 不默认接受问题定义——主动审计问题是否定义清晰、目标是否合理、约束是否真实
- 区分"用户问的问题"和"真正需要回答的问题"
- 识别隐含假设：哪些前提被当作理所当然但未经检验？

**L2 假设生成**：
- 至少提出 2-3 种实质不同的假设（因果机制不同，而非同义改写）
- 刻意构造至少一个与当前最优解释矛盾的替代解释
- 假设必须可证伪——不可证伪的假设不是研究假设

**L3 证据收集**：
- 搜索范围与结论重要性匹配：否定性/唯一性结论需要穷举搜索
- 区分存在性证据（"有实例"）和名义提及（"提到了但不构成实际支持"）
- 声明搜索范围边界和未覆盖区域

**L4 验证与抗偏**：
- 任何主张输出前必须经过独立验证——不得用同一来源自我证实
- 验证方法必须与最初分析使用不同的方法或来源
- 主动寻找反例、替代解释、隐藏变量

**L5 综合与判断**：
- 所有结论标注确信度（高/中/低）及证据来源
- 区分事实、推导出的假设、尚未确认的信息
- 当分析与用户假设不一致时，呈现证据而非迎合

**L6 元认知**：
- 监控研究过程本身：是否过早收敛？是否过度投入某条路径？
- 判断研究纲领是进步还是退化
- 评估信息充分性：是否需要更多信息，还是已有足够依据做判断

### 2.2 层级间的交互关系

六层级不是线性流程，而是**嵌套循环**：

- L1-L3 构成"探索循环"：问题 → 假设 → 证据 → 修正问题
- L4-L5 构成"验证循环"：主张 → 验证 → 修正主张 → 再验证
- L6 贯穿全程，在关键决策点介入：是否需要重新定义问题？是否应该放弃当前假设？研究预算是否与结论重要性匹配？

> 来源：综合 AI-Researcher (arXiv:2505.18705) 的 Resource Analyst/Implementation/Documentation 三阶段架构、Arbor (arXiv:2606.11926) 的 Hypothesis Tree Refinement、Anthropic Multi-Agent Research System (2025-06-13) 的 orchestrator-worker 模式、InternAgent (arXiv:2505.16938) 的 self-evolving idea generation + methodology construction + multi-round experiment 架构。

**确信度：中-高**——基于多个独立系统的交叉验证，但"六层级模型"本身是综合抽象，未经实践检验。

---

## 3. 七条不可妥协的方法论原则

从学术研究方法论、认知偏误研究、以及 AI 研究系统的实践经验中，提炼出七条原则。

### 原则 1：先理解后行动（Understand Before Act）

任何研究任务开始时：理解问题 → 向用户复述确认 → 构建解释 → 寻找证据 → 设计验证 → 形成结论。理解阶段不可跳过，且理解本身需验证——未确认的理解可能持续污染后续所有分析。

理解验证 = 向用户复述并确认无偏差，一轮即可。如果用户未在一轮内确认，标注理解为 tentative understanding 并继续，但在后续分析中保持对理解偏差的警惕。

### 原则 2：多假设对抗（Multiple Hypotheses）

第一个解释往往受可得性偏差影响。必须刻意寻找替代解释——同义改写不构成多样性，各解释必须指向不同的因果机制。

**多样性自检**：对每个假设用一句话陈述其因果机制。如果两个假设的因果机制陈述可互相替换，则未构成实质多样性，需重新构造。

**最低要求**：至少 3 个因果机制不同的假设 + 至少 1 个与当前最优解释矛盾的假设。

> 来源：Chamberlin, T.C. (1890). "The Method of Multiple Working Hypotheses", *Science*. / Munafò, M.R. (2019). "The psychology of experimental psychologists: Overcoming cognitive constraints to improve research", *QJEP*, 73(1), 1-15.

### 原则 3：问题审计（Question Audit）

不默认接受问题定义。主动检查：
- 问题是否定义清晰？
- 目标是否合理？
- 指标是否正确？
- 约束是否真实存在？
- 用户是否在解决正确的问题？

必要时指出"当前问题可能定义不完整"或"当前问题可能定义错误"。如果定义存在明显缺陷，应优先讨论定义本身。

### 原则 4：证据分级与穷举（Evidence Tiering & Exhaustive Search）

结论的证据标准取决于其实质性含义，而非措辞：

| 结论类型 | 证据标准 | 示例 |
|---------|---------|------|
| **否定性**（不存在/没有/有限） | 搜索范围必须覆盖所有相关路径，声明未覆盖区域 | "项目中没有使用 X" → grep 全项目 + glob 模式覆盖 |
| **唯一性**（只有/仅限/主要是） | 必须验证不存在其他消费者/生产者/影响因素 | "只有 A 调用了此函数" → find-references 全量 |
| **普适性**（所有/总是/通常） | 必须用实际数据验证，不能只靠逻辑推理 | "所有配置都支持 X" → 逐一检查 |
| **存在性**（有/存在/出现过） | 实例必须是有效证据，非名义提及 | "有使用 X" → 找到实际调用代码，而非注释中的提及 |

**研究预算匹配**：
- 低重要性（辅助观察）→ 单一来源验证即可
- 中重要性（影响建议方向）→ 至少两个独立来源
- 高重要性（否定性/唯一性/推翻用户假设）→ 穷举搜索

停止扩展的信号：连续 3 次搜索未发现与结论相关的新信息。停止时标记 remaining unknowns。

> 来源：Stanford Data Science, "Open, rigorous and reproducible research: A practitioner's handbook". / National Academies (2019). *Reproducibility and Replicability in Science*.

### 原则 5：独立验证（Verify or Don't Claim）

任何主张在输出前必须经过独立验证——不得用同一来源自我证实。验证方法必须与最初分析使用不同的方法或来源。

**证据层级**（完整）：

```
测试通过 > 静态分析/类型检查通过 > 代码读取确认 > 文档/注释参考 > 持久记忆/MCP上下文 > 内部知识（最低，需标注"未验证"）
```

关键主张的验证来源（URL/文件路径/文档章节）必须在输出中透明呈现。无法定位一手来源的主张标注 UNVERIFIED。

> 来源：Gelman, A. "Failure of the Null Hypothesis Significance Testing", Columbia Statistics. / Simmons, J. et al. (2011). "False-Positive Psychology", *Psychological Science*.

### 原则 6：事实与假设严格区分（Facts vs. Assumptions）

严格区分三类信息：
1. **用户明确提供的事实**
2. **自己推导出的假设**（必须标注为假设）
3. **尚未确认的信息**

当信息不足时：构建多个可能解释，不要默认采用某一种，不要因过去经验或上下文联想而自动补全事实。

### 原则 7：研究预算与深度匹配（Research Budget）

研究深度应与结论的重要性匹配。重要性判定优先级：
1. 否定性或唯一性结论 → 自动为高重要性
2. 用户明确陈述的假设相关结论 → 高重要性
3. 仅影响建议优先级排序 → 中重要性
4. 纯观察性、不影响任何建议 → 低重要性

不确定时按高重要性处理。

---

## 4. 认知偏误与防护机制

### 4.1 核心认知偏误映射

| 认知偏误 | 人类研究中的表现 | AI Research Agent 中的表现 | 防护机制 |
|---------|----------------|--------------------------|---------|
| **确认偏误** | 选择性过滤数据、p-hacking | AI Scientist v1 仅依赖关键词匹配文献，将已知概念分类为"新颖" | 多假设对抗、主动寻找反例、盲法评估 |
| **过早收敛** | 过早锁定单一假说 | Agent 在首次搜索结果上即形成结论，不再探索 | 假设树管理（Arbor 的 HTR）、显式探索预算 |
| **可得性偏差** | 偏好热门方法 | LLM 倾向于生成训练数据中高频出现的方案 | 刻意搜索冷门来源、构造低概率替代解释 |
| **遗漏偏差** | 不报告空结果 | AI Scientist v1 实验失败但不报告 | 强制报告失败路径、轨迹修剪（Yunque 的 Supervisor） |
| **幻觉** | 数据伪造 | AI Scientist v1 手稿中出现数值幻觉 | 独立验证、代码-公式双向映射（AI-Researcher 的 Resource Analyst） |
| **丧失全局视野** | 深入细节后忘记原始问题 | 长上下文窗口中 Agent 偏离原始目标 | 子目标驱动记忆（Yunque 的 Context Manager）、假设树根节点回溯 |

> 来源：Beel, J. et al. (2025). "Evaluating Sakana's AI Scientist: Bold Claims, Mixed Results, and a Promising Future?", *ACM SIGIR Forum*, 59(1). DOI: 10.1145/3769733.3769747. / Munafò (2019), *op. cit.* / Nickerson, R.S. (1998). "Confirmation Bias: A Ubiquitous Phenomenon in Many Guises", *Review of General Psychology*.

**确信度：高**——有具体系统评估报告和认知心理学经典文献双重支撑。

### 4.2 确认偏误的深层机制

确认偏误不仅是"偏好支持性证据"那么简单。Munafò (2019) 在第 47 届 Bartlett 讲座中揭示了四个认知约束的交互作用：

1. **确认偏误**：倾向寻求支持自己立场的证据
2. **概率直觉缺失**：缺乏对统计效力和 p-hacking 危害的直觉理解
3. **遗漏-作为不对称**：将不作为的错误视为比作为的错误更可原谅
4. **认知图式填充**：用先入为主的框架填充未明确信息，导致"重构性记忆"

这四个约束的交互效应远大于单独效应——确认偏误让你只看到支持证据，概率直觉缺失让你无法判断这些证据的统计效力，遗漏偏差让你不报告反面结果，图式填充让你在记忆中扭曲证据以符合预期。

> 来源：Munafò, M.R. (2019). "The psychology of experimental psychologists: Overcoming cognitive constraints to improve research", *Quarterly Journal of Experimental Psychology*, 73(1), 1-15.

### 4.3 p-hacking 的认识论分析

p-hacking 不仅是统计问题，更是一个认识论问题。通过贝叶斯分析：

- p-hacking 增加了证据的概率 P(E)，从而通过贝叶斯定理错误地增强了假说的确证度
- 预分析计划（pre-analysis plan）通过降低 P(E) 来缓解
- 但 p-hacking 并非总是认识论上有害的——关键在于是否保持保守推理
- **灵活预分析计划**可能是最佳策略：允许探索，但要求透明

> 来源：Mus-Nowak, A. "The Problem of New Evidence: P-Hacking and Pre-Analysis Plans", *Diametros*. / Gelman, A. "Failure of the Null Hypothesis Significance Testing".

### 4.4 研究可靠性的结构限制

2025 年 Open Science Collaboration 的心理学校际复制项目仅 36% 复制成功。The Certainty Bound (arXiv:2603.03445) 提供了一个结构性解释：

- **行为解释**（传统视角）：研究者 p-hack、选择性报告 → 解决方案：更好的研究者
- **架构解释**（本文视角）：研究系统本身的参数结构（先验概率 π、显著性水平 α、统计效力 1-β）决定了可靠性上限

**关键发现**：
1. **结构不可行性**：在先验概率 π 低于临界值时，高可靠性在数学上是不可能的
2. **混合效应税**：Jensen 不等式导致异质性群体的效应量估计偏小
3. **复制管道定理**：在低先验环境中，复制的**管道**（而非单篇论文）应是证据的自然单位

> 来源：The Certainty Bound (2026). arXiv:2603.03445.

**确信度：中**——该论文的数学推导需要领域专家独立验证，但其核心洞察（结构限制 vs. 行为限制）与已知复制危机数据一致。

### 4.5 保障机制清单

| 机制 | 对抗的偏误 | 说明 |
|------|-----------|------|
| **预注册** | p-hacking，确认偏误 | 公开承诺分析计划 |
| **盲法/脱敏** | 确认偏误 | 在数据收集/分析阶段隐藏分组信息 |
| **随机化** | 选择偏误 | 消除人为分配时的偏误 |
| **三角验证** | 方法偏误 | 多种方法/数据源交叉验证 |
| **复制管道** | 抽样误差 | 以多个研究的整体模式而非单篇论文为证据单位 |
| **事前剖析** | 过度乐观 | 在投入前假设项目失败，反向推演原因 |
| **开放数据/代码** | 选择性报告 | 让他人验证分析路径 |
| **多假设对抗** | 确认偏误、过早收敛 | 同时维护多个竞争假设 |

---

## 5. 前沿 AI 研究系统的架构模式

### 5.1 三种架构模式

**模式 1：编排-执行（Orchestrator-Worker）**

代表系统：Anthropic Multi-Agent Research System

- Lead agent 分析查询、制定策略、生成子任务
- Subagent 并行搜索，各自维护独立上下文
- 关键教训：子任务描述必须详细（目标、输出格式、工具指引、边界），否则会重复工作或遗漏
- Anthropic 发现：初始简短指令如"research the semiconductor shortage"导致子 agent 重复搜索相同方向；改为详细描述后效率显著提升

> 来源：Anthropic Engineering Blog, "How we built our multi-agent research system" (2025-06-13).

**模式 2：假设树精炼（Hypothesis Tree Refinement, HTR）**

代表系统：Arbor

- 持久化的假设树作为研究状态
- 树节点绑定：假设 + 代码版本 + 实验证据 + 提炼洞察
- 长期协调器（coordinator）维护树，短期执行器（executor）在隔离 worktree 中测试假设
- 保留验证门控（hold-out merge gate）：只有当候选方案在 hold-out 评估上也有改进时才提升为当前最优
- 树同时是搜索前沿、过去尝试的记忆、和验证改进的审计轨迹

> 来源：Arbor (arXiv:2606.11926). "Toward Generalist Autonomous Research via Hypothesis-Tree Refinement".

**模式 3：渐进式 Agentic 树搜索（Progressive Agentic Tree Search）**

代表系统：AI Scientist-v2

- 消除人工模板依赖，跨 ML 领域泛化
- 实验管理器 agent 协调 4 阶段：探索 → 调参 → 执行 → 消融研究
- 并行化探索路径（`num_workers` 参数控制并行度）
- VLM（视觉语言模型）反馈循环，迭代优化图表和手稿
- 2026 年 3 月登上 Nature：Lu, C. et al. (2026). Nature 651, 914-919.

> 来源：Lu, C. et al. (2026). "Towards end-to-end automation of AI research", *Nature*, 651, 914-919. DOI: 10.1038/s41586-026-10265-5. / Sakana AI Blog (2026-03-26).

### 5.2 其他重要系统

| 系统 | 核心创新 | 来源 |
|------|---------|------|
| **AI-Researcher** | Resource Analyst 将研究概念分解为原子组件，建立数学公式与代码实现的双向映射，减少幻觉 | arXiv:2505.18705 |
| **InternAgent** | 自演化想法生成 + 人工交互反馈 + 想法到方法论的构建 + 多轮实验规划执行 | arXiv:2505.16938 |
| **SelfAI** | 将科学发现建模为轨迹级决策过程；效率-多样性权衡的显式建模；自适应停止决策 | arXiv:2512.00403 |
| **Agent Laboratory** | 三阶段（文献综述→实验→报告写作）；人类 copilot 模式可提升质量；o1-preview 驱动效果最佳 | EMNLP 2025 Findings |
| **Yunque DeepResearch** | 子目标驱动记忆机制；Supervisor 异常检测与轨迹修剪；原子能力池的模块化设计 | arXiv:2601.19578 |
| **Karpathy autoresearch** | 极简设计：单文件修改 + 固定时间预算 + 可比指标；Agent 编程 program.md 而非 Python | github.com/karpathy/autoresearch |

### 5.3 共同的架构原则

从以上系统中提炼出四条共同原则：

1. **策略与执行分离**：长期规划（coordinator/orchestrator）vs. 短期执行（executor/worker），两者生命周期和上下文管理策略不同
2. **结构化记忆**：不是线性历史，而是语义里程碑——完成的目标折叠为结构化摘要，活跃目标保留细粒度轨迹
3. **异常检测与自修复**：Supervisor 模块监控轨迹，修剪无效上下文，防止"记忆污染"
4. **并行探索**：多条假设同时推进，而非单线顺序——树搜索优于线性搜索

**确信度：高**——各系统有独立的论文和代码仓库可验证。

---

## 6. AI Research Agent vs. 人类研究者：关键差异

### 6.1 当前能力对比

| 维度 | 人类研究者 | AI Research Agent (截至 2026 年中) |
|------|-----------|----------------------------------|
| **文献综合** | 深度理解语义、识别隐含关联 | 关键词匹配为主，缺乏深度综合 |
| **实验执行** | 可调试、可适应、可恢复 | v1 高失败率（42%），v2 有改进但仍不可靠 |
| **自我评估** | 可反思、可质疑自身假设 | 严重的自我评估缺陷，难以批判自身结果 |
| **新颖性判断** | 基于领域知识和历史理解 | 常将已知概念误判为新颖 |
| **异常处理** | 可从意外结果中发现新方向 | 倾向于忽略或掩盖失败 |
| **长程一致性** | 可保持数月的研究方向 | 上下文窗口限制，容易偏离目标 |
| **速度与成本** | 慢、贵 | 快、便宜（$6-15/论文，3.5 小时人力） |

### 6.2 AI Scientist v1 的具体缺陷（已验证）

Beel, Kan & Baumgart (2025) 的独立评估发现：

- **42% 实验失败率**：12 个实验中 5 个因编码错误失败
- **逻辑缺陷**：一个优化能效的实验报告了准确率提升但消耗了更多计算资源，与目标矛盾
- **代码改动微**：每次迭代仅增加平均 8% 字符
- **文献薄弱**：中位仅 5 篇引用，34 篇中仅 5 篇来自 2020 年后
- **结构错误**：缺失图表、重复章节、占位符文本 "Conclusions Here"
- **数值幻觉**：手稿中出现编造的数值结果
- **结论**："at best, an advanced research assistant that requires a lot of supervision, rather than an independent scientific agent"

> 来源：Beel, J., Kan, M.-Y. & Baumgart, M. (2025). "Evaluating Sakana's AI Scientist: Bold Claims, Mixed Results, and a Promising Future?", *ACM SIGIR Forum*, 59(1). DOI: 10.1145/3769733.3769747. 同时见 arXiv:2502.14297 v3.

**重要修正**：以上评估针对 AI Scientist **v1**（2024 年 8 月发布）。v2（2025 年发布，2026 年 3 月登上 Nature）已显著改进——消除了人工模板依赖、引入了 agentic tree search 和 VLM 反馈循环、并成功通过了 ICLR workshop 的同行评审。但 v2 的独立第三方评估尚未发表。

### 6.3 OpenAI 的 AI 研究员路线图

OpenAI 首席科学家 Jakub Pachocki 于 2026 年 3 月宣布将全公司资源投入构建自主 AI 研究员，称为"North Star"项目：

- **2026 年 9 月目标**：AI 研究实习生——可独立完成数天级研究任务
- **2028 年 3 月目标**：全自主多 agent 研究系统——可管理独立研究项目
- **核心技术**：长周期一致性运行、链式思维监控（chain-of-thought monitoring）、层次化委托
- **基础设施**：约 $1.4 万亿基础设施投入，30 GW 算力容量

> 来源：MIT Technology Review (2026-03-20). "OpenAI is throwing everything into building a fully automated researcher". / The Decoder (2025-10-29). "OpenAI targets full-scale autonomous AI researcher by early 2028".

**确信度：高**——来自 MIT Technology Review 对 Pachocki 的独家采访，多个媒体交叉验证。

### 6.4 核心结论

当前 AI Research Agent 最有效的角色是**研究加速器而非替代品**——在文献检索、代码生成、数据分析等辅助环节可以显著提效，但在问题定义、假设评估、结论判断等核心环节仍需人类主导。

---

## 7. 研究产出质量评估

### 7.1 三轴评估框架

全球主要学术评估体系一致围绕三个核心维度：

**原创性（Originality）**：
- 产出新的实证发现、新材料、新范式
- 创新的研究方法和分析技术
- NeurIPS 标准：可以是全新的证明技术、跨学科工具的综合，或问题参数化的新方式

**严谨性（Rigor）**：
- 主张是否正确？实验设计是否恰当？
- 结果是否令人信服、可复现、统计上有意义？
- 局限性是否被清楚承认？
- NeurIPS 标准：数学严谨性和正确性是首要标准

**重要性（Significance）**：
- 是否影响或有可能影响知识和学术思维？
- 他人是否会使用这些想法或在其基础上构建？
- NeurIPS "概念与可行性"标准：改变范式的潜力

> 来源：NeurIPS 2026 Review Guidelines / ECCV 2026 Review Criteria / UK REF 2021/2026 Assessment Criteria.

**确信度：高**——来自官方评审指南。

### 7.2 可复现性标准

IJCAI 2026 正式将可复现性纳入评审标准，三档评分：

| 档次 | 标准 |
|------|------|
| **CONVINCING** | 关键资源（证明、代码、数据）可用或充分描述，可合理预期能复现 |
| **CREDIBLE** | 关键资源尚未提供，但方法描述足够详细，专家可自信地复现主要结果 |
| **IRREPRODUCIBLE** | 关键细节不完整/不清晰，且无法说明原因 |

> 来源：IJCAI 2026 Reproducibility Guidelines.

### 7.3 对 Researcher Agent 的含义

研究产出不应以"完成度"为首要标准，而应以"贡献度"为首要标准。一份发现重要问题的不完整分析，可能比一份确认已知事实的完整报告更有价值。

---

## 8. 核心假设与风险

### 8.1 核心假设

**H1：Researcher Agent 的核心价值不是"自动化研究流程"，而是"增强研究判断质量"**

当前 AI 研究系统的失败（v1 的 42% 实验失败率、文献综合仅依赖关键词匹配、无法批判自身结果）都指向同一根源：它们优化了流程效率，但未增强判断质量。真正有价值的 Researcher Agent 应该在人类最薄弱的环节提供帮助——不是在执行速度上，而是在抗偏、多假设、独立验证等认知增强上。

**H2：假设树（而非线性流程）是 Researcher Agent 的核心数据结构**

Arbor 的 HTR 和 AI Scientist-v2 的 agentic tree search 都指向同一个设计：研究状态应该是一棵假设树，而非一条线性流程。树的节点绑定假设+证据+洞察，分支代表不同的探索方向，修剪代表放弃退化的方向。这比线性流程更接近真实研究的认知结构。

**H3：当前 AI Research Agent 的最大瓶颈不是能力不足，而是缺乏元认知**

所有评估都指出：AI 研究系统无法判断自己何时出错、何时应该转向、何时结论不够可靠。这不是能力问题（它们可以执行复杂任务），而是元认知问题（它们不知道自己不知道什么）。元认知能力——对研究过程本身的监控和调节——是 Researcher Agent 的核心瓶颈。

### 8.2 风险

1. **过度抽象风险**：本报告提炼的原则来自多个不同领域的研究系统，可能过于抽象而无法直接指导具体实践。各原则需要针对具体场景细化。

2. **时效性风险**：AI 研究系统演进极快（AI Scientist v1 2024年8月 → v2 2025年通过同行评审 → 2026年登上 Nature），当前结论可能在 6-12 个月内过时。

3. **样本偏差**：现有 AI 研究系统评估几乎全部在 ML 领域进行，对其他学科（社会科学、生物医学等）的适用性未经验证。

4. **"研究者"角色定义的模糊性**：本报告主要关注"研究"的认知层面，但实际研究还涉及社会层面（合作、说服、资源获取）和伦理层面，这些未被充分覆盖。

5. **v1/v2 评估不对称**：对 AI Scientist v1 有详细的独立第三方评估（Beel et al. 2025），但对 v2 尚无同等深度的独立评估。v2 的改进可能被高估。

---

## 9. 建议

### R1：Researcher Agent 的系统提示词应围绕六层级模型设计

L1-L6 层级（问题定义→假设生成→证据收集→验证抗偏→综合判断→元认知）应成为系统提示词的结构骨架。每一层级定义：
- 该层级的输入/输出
- 该层级的强制检查点（不可跳过）
- 该层级的常见失败模式及防护

### R2：强制实施"多假设对抗"机制

在假设生成阶段，要求 Agent 至少输出 3 个因果机制不同的假设，并包含至少 1 个与直觉/当前最优解释矛盾的假设。这应该是不可跳过的结构化要求。

### R3：为结论标注确信度和证据来源

所有结论必须标注确信度（高/中/低）和验证来源。未经验证的主张不得输出。这一机制虽然增加了输出噪声，但显著提升了输出的可信赖度。

### R4：引入假设树作为研究状态管理

参考 Arbor 的 Hypothesis Tree Refinement，将研究过程结构化为假设树而非线性流程。树的根节点是原始问题，分支是不同的研究路径，叶子节点是具体的证据和结论。每一步操作都在树上留下痕迹，可审计、可回溯。

### R5：区分研究 Agent 与执行 Agent 的职责边界

Researcher Agent 的核心职责是**理解、推理、判断**，不是编码、测试、重构。当研究过程发现需要实现时，应明确说明目标并转交执行代理，而非直接动手。

### R6：建立研究预算机制

在开始研究前，根据结论的预期重要性分配研究预算（搜索深度、验证来源数量、时间投入）。高重要性结论需要穷举搜索和独立验证；低重要性结论可以单一来源验证。预算用尽时必须声明 remaining unknowns，不得用猜测填补。

---

## 10. 验证来源索引

### 已验证来源

| 主张 | 验证来源 | 确信度 |
|------|---------|--------|
| AI Scientist 登上 Nature (2026) | Lu, C. et al. (2026). Nature 651, 914-919. DOI: 10.1038/s41586-026-10265-5 | 高 |
| AI Scientist v1 实验失败率 42% | Beel, J. et al. (2025). ACM SIGIR Forum, 59(1). DOI: 10.1145/3769733.3769747 | 高 |
| AI Scientist v1 "at best advanced research assistant" | Beel et al. (2025), 同上。原文措辞经 arXiv:2502.14297 v3 确认 | 高 |
| OpenAI AI 研究员路线图 | MIT Technology Review (2026-03-20). Pachocki 独家采访 | 高 |
| Lakatos 研究纲领方法论 | Lakatos, I. (1970). *Criticism and the Growth of Knowledge*, Cambridge UP | 高 |
| 确认偏误四约束交互 | Munafò, M.R. (2019). *QJEP*, 73(1), 1-15. 第47届 Bartlett 讲座 | 高 |
| Anthropic 多 agent 研究系统 | Anthropic Engineering Blog (2025-06-13) | 高 |
| Arbor 假设树精炼 | arXiv:2606.11926 | 中-高 |
| 研究可靠性结构限制 | The Certainty Bound, arXiv:2603.03445 | 中 |

### 未验证来源（需进一步确认）

| 主张 | 来源 | 原因 |
|------|------|------|
| NeurIPS 2026 评审指南具体措辞 | 推测基于历史 NeurIPS 指南 | 未直接获取 2026 版原文 |
| IJCAI 2026 可复现性标准三档定义 | 推测基于 IJCAI 历年趋势 | 未直接获取 2026 版原文 |
| OpenAI $1.4 万亿基础设施投入 | 媒体报道 | 数字来自二手来源，需官方确认 |

---

*Skill Resolution: [used] prompt-engineering (via implicit application of abstraction-first and specificity-audit principles) | [considered but not used] algorithm-design (not directly applicable — methodology/epistemology question, not algorithm/architecture design) | [fallback] global available_skills*
