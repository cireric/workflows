# domain-knowledge Skill 生态调查

> 日期：2026-06-29
> 目的：调研 GitHub 上是否已有现成的 domain-knowledge skill 项目，评估设计 novelty

---

## 核心结论

**领域知识 skill 的设计概念——将领域分析框架与判断规则打包为 Agent 可按需加载的方法论——在当前生态中尚未被实现为独立项目。**

现有项目分为两类：
1. **海量技能库**（数千个技能，但都是「如何编码」的任务性指令，无领域分析方法论）
2. **领域专属包**（金融、法律等特定领域的操作流程，但无通用方法论框架）

缺少的是：**一套通用方法论，将任意领域的分析框架和判断规则编码为 Agent 可加载的知识**。这正是 domain-knowledge skill 要填补的空白。

---

## 一、Skill 标准与规范层

| 项目 | Stars | 说明 | 与本设计的关系 |
|------|-------|------|---------------|
| [agentskills/agentskills](https://github.com/agentskills/agentskills) | 21.2k | Agent Skills 开放规范（SKILL.md 格式），Linux Foundation 下由 OpenAI/Anthropic 共建 | **本设计应遵循的格式标准**——SKILL.md + references/ + 500 行限制 + 渐进披露 |
| [agentpatterns-ai/website](https://github.com/agentpatterns-ai/website) | — | Agent Skills 标准的详细文档站点，含 progressive disclosure 模式说明 | 验证了本设计的 INDEX.md 渐进披露模式 |
| [mgechev/skills-best-practices](https://github.com/mgechev/skills-best-practices) | — | Skill 最佳实践指南——SKILL.md < 500 行、references/ 一层深度、统一术语 | 验证了本设计的行数限制和扁平 references 结构 |
| [openai/skills](https://github.com/openai/skills) | — | OpenAI 官方 skill-creator，定义 Codex 的 SKILL.md 格式 | 确认 SKILL.md 格式跨平台一致 |

**关键发现**：本设计的 SKILL.md + references/INDEX.md 结构完全符合现有开放标准，无需发明新格式。

---

## 二、大型通用技能生态

| 项目 | Stars | 技能数 | 特点 |
|------|-------|--------|------|
| [anthropics/skills](https://github.com/anthropics/skills) | 156k | 30+ | 官方 Anthropic Agent Skills，定义标准 |
| [alirezarezvani/claude-skills](https://github.com/alirezarezvani/claude-skills) | 18.6k | 337 | 覆盖工程、市场、合规、C-level、研究、学术；579 Python 工具、702 参考文档 |
| [Ocean82/Agent-Skills](https://github.com/Ocean82/Agent-Skills) | — | 20+ | 按 domain 分包：senior-engineering、frontend-design、audio-app、pricing-monetization |
| [wpank/ai](https://github.com/wpank/ai) | 10 | 115 skills, 16 agents, 48 commands | 17 类别，每个 skill 含 SKILL.md + 反模式 + 决策框架 |
| [d-padmanabhan/agent-engineering-handbook](https://github.com/d-padmanabhan/agent-engineering-handbook) | — | 50+ rules + skills | 语言、云平台、DevOps、数据、AI/ML、Zero Trust 等领域 |

**关键发现**：这些是**技能市场**，不是**方法论框架**。技能是「如何做 X」的任务性指令（写代码、部署、测试），不是「如何思考 X」的分析框架。

---

## 三、领域专属知识包（最接近本设计）

### 3.1 金融/商业领域

| 项目 | Stars | 说明 | 差异 |
|------|-------|------|------|
| [anthropics/financial-services](https://github.com/anthropics/financial-services) | 32.7k | 投行、股权研究、PE、财富管理的领域技能包。10 个 Agent + 垂直技能包 + 11 MCP 连接器 | **最接近的现有项目**。但：① 仅限金融一个领域 ② 是操作流程（如何做分析），不是分析框架+判断规则的通用方法论 |
| [anthropics/knowledge-work-plugins](https://github.com/anthropics/knowledge-work-plugins) | 22k | 39 插件、118 技能，覆盖销售、数据、产品管理、财务、法律、市场 | 按角色划分的领域知识包，但每包是独立操作流程，无统一方法论 |
| [panaversity/agentfactory-business-plugins](https://github.com/panaversity/agentfactory-business-plugins) | 19 | 伊斯兰金融、银行业（IFRS 9、Basel III/IV、AML/KYC）、法律、销售 | 编码了业务规则和监管知识，但无通用方法论 |

### 3.2 法律/合规领域

| 项目 | Stars | 说明 | 差异 |
|------|-------|------|------|
| [lawve-ai/awesome-legal-skills](https://github.com/lawve-ai/awesome-legal-skills) | — | 法律领域技能集合。含预算构建、费用管理的领域知识 | 领域操作指令，不是分析框架 |
| [VeraSuperHub/vera-eb-suite](https://github.com/VeraSuperHub/vera-eb-suite) | — | EB 签证领域的三层知识架构：① 公共领域知识 ② 模式启发式 ③ 校准 | **架构上最接近**——三层知识分层与「分析框架 + 判断规则 + 领域陷阱」结构相似。但仅限移民法一个领域 |

### 3.3 支付领域

| 项目 | Stars | 说明 | 差异 |
|------|-------|------|------|
| [unclecatvn/agent-skills](https://github.com/unclecatvn/agent-skills) | — | 5.5 万行框架知识。Odoo + 支付集成（SePay、Stripe、Paddle） | 框架的操作性知识（如何集成），不是分析框架（如何审计支付系统） |
| [sentient-agi/agent-payments-skill](https://github.com/sentient-agi/agent-payments-skill) | — | 支付专项技能。x402 链上稳定币 + AP2 协议。Stripe/PayPal/Visa 网关 | 支付执行技能，不是支付分析框架 |
| [andreascm/midtrans-agent-skills](https://github.com/andreascm/midtrans-agent-skills) | — | Midtrans 支付网关官方技能 | 特定网关的操作指令 |

### 3.4 多领域知识注入

| 项目 | Stars | 说明 | 差异 |
|------|-------|------|------|
| [mdfifty50-boop/domain-expertise-mcp](https://github.com/mdfifty50-boop/domain-expertise-mcp) | — | MCP 服务器，24 个专业领域（会计、伊斯兰金融、网络安全、房地产、HR）。三级深度注入（概览/从业者/专家） | **概念上最接近**——多领域、分级深度、含决策树。但：① 是 MCP 工具不是 SKILL.md ② 是事实性知识注入，不是分析框架+判断规则的方法论 |
| [penglidu0623-dotcom/agent-skills](https://github.com/penglidu0623-dotcom/agent-skills) | — | 物流、制造、零售、能源领域——数十年运营经验。含边缘案例和上报逻辑 | 领域操作经验，不是分析方法论 |

---

## 四、知识/规则蒸馏为 Agent 指令（概念上的近亲）

| 项目 | Stars | 说明 | 与本设计的相似度 |
|------|-------|------|-----------------|
| [ciembor/agent-rules-books](https://github.com/ciembor/agent-rules-books) | 276 | 将 14 本经典软件工程书籍（Clean Code、DDD、Refactoring、DDIA 等）蒸馏为 AGENTS.md 规则。三级压缩：full→mini→nano | **★★★★☆ 最接近**。编码了**判断框架**（软件设计原则）为可编译的 Agent 指令。但：① 仅限软件工程 ② 是静态规则集，不是加载方法论 |
| [affaan-m/ECC](https://github.com/affaan-m/ECC) | 211.9k | 跨 harness 的「操作系统」。技能 + instincts（常驻判断规则）+ memory 优化 + 安全扫描 | 「instincts」概念类似判断规则，但不是领域特化的 |
| [EvoMap/coderules](https://github.com/EvoMap/coderules) | — | 分层规则包：通用原则 + 语言语法 + 可复用架构模式 + aicoding Agent skill | 渐进披露模式（common→lang→patterns→skill），但仅限编码规范 |
| [davidkimai/Context-Engineering](https://github.com/davidkimai/Context-Engineering) | — | 上下文工程课程。定义了 domain instructions、domain knowledge、domain tools 三层 | 概念框架相似，但不是可执行 skill |

---

## 五、Cursor Rules 生态（编码规范，非领域知识）

| 项目 | Stars | Rules 数 | 说明 |
|------|-------|----------|------|
| [PatrickJS/awesome-cursorrules](https://github.com/PatrickJS/awesome-cursorrules) | 40k | 257 | 最大 Cursor 规则集合。主要是语言/框架编码规范 |
| [kszongic/cursor-rules-collection](https://github.com/kszongic/cursor-rules-collection) | — | 8 free + 5 premium | 按技术栈（Next.js、React、Python、Rust、Go）组织的规则 |
| [nedcodes-ok/cursorrules-collection](https://github.com/nedcodes-ok/cursorrules-collection) | 33 | 110+ | 含 cursor-doctor 验证工具 |

**关键区别**：Cursor Rules 告诉 Agent **如何编码**（代码风格、框架约定），domain-knowledge skill 告诉 Agent **如何分析**（检查什么维度、合格标准是什么）。这两者正交。

---

## 六、Skill 注册与分发机制

| 项目 | Stars | 技能覆盖 | 机制 |
|------|-------|----------|------|
| [ComeOnOliver/skillshub](https://github.com/ComeOnOliver/skillshub) | 52 | 10k+ | 开放注册中心。IDF 加权自然语言搜索 |
| [JayCheng113/skill-retrieval-mcp](https://github.com/JayCheng113/skill-retrieval-mcp) | 2 | 89k+ | FAISS 语义搜索。< 5ms 查询。本地运行 |
| [gengirish/skills-mcp](https://github.com/gengirish/skills-mcp) | — | 6,998 | MCP 服务器，11 仓库、20 领域的语义搜索+安装 |
| [ChronoAIProject/Ornn](https://github.com/ChronoAIProject/Ornn) | 18 | — | Skill-as-a-Service API。search→pull→execute→build→upload→share |

**启示**：分发基础设施已成熟，本设计只需遵循 SKILL.md 标准即可自动接入这些注册中心。

---

## 七、特殊参考项目

| 项目 | 说明 | 价值 |
|------|------|------|
| [PrestaShop/PrestaShop](https://github.com/PrestaShop/PrestaShop) → `.ai/skills/domain-context-generator/` | 企业项目中实际使用的 domain-context-generator skill | **真实生产用例**——大型 PHP 项目用 skill 生成领域上下文文档 |
| [benbrastmckie/nvim](https://github.com/benbrastmckie/nvim) → `.claude/extensions/founder/domain/` | 法律推理模式的领域知识文件 | 将领域推理框架（IRAC、类比推理、证据评估）编码为 Agent 可消费的知识 |
| [MODSetter/SurfSense](https://github.com/MODSetter/SurfSense) → `.cursor/skills/domain-authority-auditor/` | SEO 领域权威审计 skill，含 references/ 示例报告 | 领域审计 skill 的实际结构参考——SKILL.md + references/ + 工作流 |
| [verl-project/verl](https://github.com/verl-project/verl) | Agent 指令编辑指南。AGENTS.md < 200 行、领域指南 < 300 行 | 验证了本设计的行数约束 |
| [microsoft/vscode](https://github.com/microsoft/vscode) → `src/vs/sessions/skills/` | VS Code 内置的 skill 更新机制 | 大型项目如何管理 skill 的参考 |

---

## 八、差距分析总结

| 已有 | 缺失（本设计要填补的） |
|------|----------------------|
| 领域专属操作流程包（金融、法律、支付） | **通用方法论**——如何将任意领域的分析框架编码为 Agent 可加载知识 |
| 海量任务性技能（如何编码、部署、测试） | **分析性技能**——如何分析认证系统、支付流程、搜索架构 |
| 软件工程判断规则（agent-rules-books） | **跨领域泛化**——不限于软件工程，可扩展至认证、支付、搜索等任意业务领域 |
| 静态规则集（一次性加载） | **渐进披露 + 按需加载**——INDEX.md 路由 + references/ 懒加载 |
| 事实性知识注入（MCP 服务器、RAG） | **方法论实例化**——不是领域百科全书，是分析框架与判断规则的结构化沉淀 |
| 领域操作经验（边缘案例、上报逻辑） | **失败驱动的添加原则**——无实际失败不添加，防止知识库膨胀 |

### 本设计的 novelty 定位

1. **方法论层**：识别→检索→整合→验证→补充 五步方法论——现有项目无此通用方法论
2. **知识形态约束**：只沉淀分析框架+判断规则，排除事实性知识——现有项目无此区分
3. **失败驱动添加原则**——现有项目无此约束机制
4. **领域陷阱标记**——与通用直觉冲突的判断规则单独标记——现有项目无此概念
5. **INDEX.md 路由表外置**——关注点分离——现有 skill 通常将路由内联在 SKILL.md

---

## 九、对后续设计的建议

1. **遵循 SKILL.md 开放标准**——确保跨平台兼容（Claude Code、Codex、Cursor、OpenCode 等）
2. **深而非广**——一两个深度领域技能（如 authentication.md 含 4 条规则 + 领域陷阱标记）价值远超一百个浅层技能
3. **关注「如何分析」而非「如何操作」**——这是与现有 95%+ 技能的根本区别
4. **考虑发布为 Claude Code 插件**——最简分发路径：`/plugin marketplace add your-org/domain-knowledge`
5. **参考 vera-eb-suite 的三层架构**——公共知识→模式启发式→校准——与「分析框架→判断规则→领域陷阱」结构有相似性，可借鉴其分层思想
