# Skill 目录契约

适用于 `skills/`、`pi/skills/`、`dsh/skills/` 下的每个 skill 目录。`tests/test_skill_contract.py` 会校验其中的硬性部分。

## 必填项

- 目录名就是 skill 名：小写字母、数字和连字符（`^[a-z0-9]+(?:-[a-z0-9]+)*$`）。
- 目录内必须有 `SKILL.md`，且以 YAML front matter 开头。
- front matter 的 `name` 必须等于目录名；`description` 必须非空，并写明什么时候使用。
- 三个 skill 区之间不得出现重名 skill。

## Front matter 字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `name` | 是 | 等于目录名 |
| `description` | 是 | 触发场景（模型靠它决定是否加载） |
| `license` / `compatibility` / `metadata` | 否 | 标准 Agent Skills 字段 |
| `disable-model-invocation` | 否 | 只允许显式调用时使用 |
| `argument-hint` | 否 | 带参数调用时的提示 |
| `allowed-tools` | 否 | 标准字段，按需使用 |

不要在 front matter 里放宿主私有字段（如 `agent: researcher`）；宿主相关问题写进 SKILL.md 正文。

## 目录布局

```text
<skill>/
├── SKILL.md          必填
├── references/       可选：按需读取的方法与背景资料
├── scripts/          可选：脚本与可执行工具
├── tests/            可选：该 skill 自己的测试（统一复数）
├── evals/            可选：evals 数据
├── docs/             可选：设计文档 / docs/adr/
└── src/              可选：实现源码
```

- 测试目录统一叫 `tests/`，不要用 `test/`。
- 该 skill 自己的测试放在 skill 目录内；根 `tests/` 只放跨仓的公共校验（如 `test_skill_contract.py`）。
- Python skill 测试：在 skill 目录下运行（必要时 `PYTHONPATH=.`）；Node skill 在自己的 `package.json` 里提供 `npm test`。
- 新增或改名 skill 后运行 `make test`（结构契约）。

## 三个区怎么选

- `skills/`：pi 与 dsh 都会用的通用 skill。
- `pi/`：只属于 pi coding agent 的配置、skill、extension、prompt。
- `dsh/`：只属于 DeepSeek Harness 的 skill、plugin。
