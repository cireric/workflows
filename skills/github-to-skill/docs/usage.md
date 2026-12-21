# 使用指南

本文中的文件路径均相对 `github-to-skill/` 技能根目录；请求和命令中的路径占位符需要替换为真实路径。

## 1. 让 Agent 加载技能

把完整技能目录放入目标宿主支持的位置，或让其按支持的方式注册共享副本。`~/.agents/skills/github-to-skill/` 可以作为共享存放位置，但不能据此假定所有宿主都会扫描它。

具体宿主路径、提及语法、权限和 creator 接入说明见 `references/host-compatibility.md`。如果技能暂未出现在目录中，可以明确请求：

```text
请读取「技能实际绝对路径/SKILL.md」及本次任务需要的引用资料，
使用 github-to-skill 评估下面的仓库。
```

直接读取文件可以使用其中的流程，但不证明宿主已自动发现或正确隐式匹配。全局安装、创建链接和修改宿主配置应作为独立请求处理。

## 2. 准备输入

最少提供 GitHub 仓库根地址，例如 `https://github.com/OWNER/REPO`。尽量补充希望重复完成的任务，避免只以仓库规模或知名度判断价值。

| 输入 | 何时需要 |
|---|---|
| 具体任务、典型输入和期望结果 | 帮助评估职责与复用收益 |
| 目标平台或 Agent | 有兼容性、执行或发现要求时 |
| 希望使用的分支、标签或完整 SHA | 需要固定特定版本时，另行写明 |
| 新候选的输出父目录 | Build 必需；已有目标不会被自动覆盖 |
| 已有候选路径 | Validate 必需 |
| 授权快照或本地 git checkout | 离线或无法访问远端时：本地 git 目录只读查 `HEAD` SHA、确认工作区干净及 `origin`；非 git 快照仅作临时评估 |

默认 URL 检查接受 HTTPS GitHub 仓库根地址（允许末尾 `.git` 和斜杠），拒绝带凭证、query 或 fragment 的地址；遇到 `tree/` 或 `blob/` 地址时可加 `--allow-subpath` 做语法拆解，再结合远端 refs 消歧分支与子路径。不要在请求中粘贴密钥。

## 3. 只读评估：Evaluate

```text
使用 github-to-skill，评估 https://github.com/github/gitignore。
我希望反复为项目选择合适的 ignore 模板。
请比较四种封装模式，说明是否值得构建。只读，不构建。
```

默认在聊天中返回报告，包含实际能力、许可、安全、依赖、维护、平台情况、推荐模式与最小方案，并区分事实、推断和未知项。重要结论应能定位到固定版本的文件证据。

评估不会安装依赖、克隆仓库、执行上游脚本或修改用户项目。如果你需要保存报告，请另行给出报告路径；只读请求不应同时要求写文件。

## 4. 创建候选：Build

```text
使用 github-to-skill，将 https://github.com/github/gitignore
中关于模板分类与版本选择的知识封装成一个候选技能。
先评估许可、安全、能力与复用价值，通过后再构建。
输出父目录：/path/to/skill-candidates。
不要安装到全局，也不要覆盖已有候选。
```

Agent 会先评估或复核相同固定版本的有效评估，再选择封装方式。许可、安全、能力或复用门槛失败/未知时，应解释阻断和替代方案，不继续生成。明确请求并通过门槛后，无需再重复询问一般性的构建许可。

输出通常类似：

```text
候选名/
├── SKILL.md
├── source.json
├── references/       按需
├── scripts/          按需
├── assets/           按需
└── tests/cases.md
```

目录按实际任务选择，不要求复制整个上游。`source.json` 和测试契约是本项目约定；标准结构、来源字段与报告契约以 `references/output-contract.md` 为准。

构建优先复用当前环境可用且已核对的 creator 工具；若无 creator 或初始化器，可先用内置离线的 `skill_checks.py init` 生成最小合规骨架（替换全部 `TODO:` 标记后再校验），或直接用原生文件工具创建标准文件。若宿主没有安全写入能力，或无法确认目标目录安全，则停止构建。

## 5. 检查候选：Validate

```text
使用 github-to-skill，验证 /path/to/skill-candidates/候选名。
检查结构、引用、来源、许可、命令依据与异常处理。
请分开报告静态检查、任务行为和当前宿主发现/触发结果。
没有实际执行的项目标记 NOT TESTED。
```

验证不是执行上游软件或安装缺失工具的授权。可安全执行的本地结构检查与需要额外环境的行为试验，应分别给出证据。

| 状态 | 如何理解 |
|---|---|
| PASS | 指定检查在报告的范围内通过，有检查或执行证据 |
| FAIL | 发现问题，或校验/运行明确失败，需要修复 |
| NOT TESTED | 缺环境、工具、授权或尚未执行，不能当作通过 |

使用候选前，先看阻断项，再核对目标任务是否真的跑过，以及目标宿主是否已发现、加载和正确匹配。结构合法不代表工具依赖已安装，也不代表跨宿主行为已验证。

## 6. 变更比对：Update

```text
使用 github-to-skill，检查 /path/to/skill-candidates/候选名
相对 main 是否有需要同步的上游变更。只读，不覆盖。
```

Agent 会读取候选的 `source.json`（旧 40 位 SHA、`files[]`、`license.path`、`license.extra_paths` 及可选 `subpath`），将目标 ref 解析为新的完整 40 位 SHA，对比变更影响、复核许可/安全/能力门控，并列出需重跑的 `tests/cases.md` 案例。发现需更新时，只建议在新目录另行构建，绝不自动覆盖旧候选。

## 7. 可选本地辅助命令

先确认可用的 Python 3.10+ 解释器。下面以 `python` 为示意；替换技能、输出和候选的绝对路径后，按当前 shell 的调用方式执行。命令不会下载仓库或执行候选中的依赖检查文本。

```text
python "/实际技能路径/scripts/skill_checks.py" url https://github.com/OWNER/REPO [--allow-subpath]
python "/实际技能路径/scripts/skill_checks.py" preflight --output "/输出父目录" --name candidate-name
python "/实际技能路径/scripts/skill_checks.py" init --output "/输出父目录" --name candidate-name --repo https://github.com/OWNER/REPO --sha 40位SHA --license MIT [--ref 分支或标签] [--subpath 子路径] [--resources references,scripts]
python "/实际技能路径/scripts/skill_checks.py" validate "/输出父目录/candidate-name" --candidate
```

`url` 只校验地址语法（加 `--allow-subpath` 可拆解 `tree/`、`blob/` 并提示远端消歧 ref，不验证可访问）；`preflight` 只读检查目标与链接祖先，不保证写入权限；`init` 原子创建含 `TODO:` 标记的最小合规骨架（替换全部 `TODO:` 后才能通过 `validate --candidate`）；`validate` 检查字段、资源链接、孤儿文件提示、非标准 frontmatter 键、未替换的 `TODO:`/模板占位符、来源记录及候选交叉一致性（`SKILL.md` 是否链接 `source.json`/`tests/cases.md`，以及 `tests/cases.md` 中的 SHA 是否与 `source.json` 一致），不自动寻找 creator。

如需让辅助脚本调用某个 creator，请先审阅其真实接口。只有兼容 `scripts/quick_validate.py 候选路径` 的可信 CLI 才使用：

```text
python "/实际技能路径/scripts/skill_checks.py" validate "/候选绝对路径" --candidate --creator "/可信creator绝对路径"
```

creator 接口不同则按其说明单独调用并记录结果。PyYAML 缺失时 YAML 检查标为 NOT TESTED，其他可运行检查继续；不要为了继续检查擅自全局安装依赖。退出码 0 只表示已运行检查未发现 FAIL，还要阅读输出中的 NOT TESTED。

## 8. 常见问题

**仓库不可访问怎么办？** 返回具体访问限制，不猜仓库不存在，也不编造 SHA。可以核对授权，或提供合法取得、带固定版本和来源说明的快照继续有限评估。

**没有 LICENSE 能否直接构建？** 当前 MVP 将许可不明视为阻断。可以申请许可、选择其他来源，或仅做带链接的研究说明；公开可见不等于允许复制再分发。

**目标目录已经存在怎么办？** 保留已有内容，另选名称或新目录。更新、覆盖和安装需要明确的新任务范围，不通过删除目录重试。

**需要携带其他外部文件吗？** 不需要。完整技能目录已包含使用文档和运行所需资源，无外部工作区依赖。

**支持多个 Agent 就代表全部测试过吗？** 不代表。核心遵循标准格式并按宿主能力降级，真实发现、触发、权限与任务行为仍需在对应宿主验证；未测项保留 NOT TESTED。

**如何维护生成的技能？** 发起只读 Update 请求（例如：`使用 github-to-skill，检查 /path/to/candidate 相对 main 是否有需要同步的上游变更。只读，不覆盖。`），比较新旧完整 SHA、许可、依赖与 `files[]` 变化，再决定是否在新目录构建并重跑原案例。不自动跟随上游覆盖。
