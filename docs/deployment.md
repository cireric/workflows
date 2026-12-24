# 部署 / 挂载映射

本仓库是元数据的源头；宿主配置目录通过 symlink 指回仓库。以下是当前本机的挂载快照（2026-12-24，只列指向本仓库的链接）：

| 仓库路径 | 宿主路径 |
|---|---|
| `pi/prompts/` | `~/.pi/agent/prompts` |
| `pi/docs/` | `~/.pi/agent/docs` |
| `pi/extensions/pi-prompt-refiner/` | `~/.pi/agent/extensions/pi-prompt-refiner` |
| `pi/extensions/diff/` | `~/.pi/agent/extensions/diff` |
| `dsh/AGENTS-dsh.md` | `~/.dsh/AGENTS.md` |
| `dsh/skills/gating-upgrades/` | `~/.dsh/skills/gating-upgrades` |
| `dsh/skills/memory-governance/` | `~/.dsh/skills/memory-governance` |
| `dsh/skills/ultra-research/` | `~/.dsh/skills/ultra-research` |

上表之外的内容（如 `pi/settings.json`、`pi/skills/` 的其他 skill、`dsh/skills/` 的其他 skill）没有观察到指向本仓库的 symlink，使用前先确认是否另行复制或尚未挂载。

## 新增挂载

```bash
ln -sfn "$(pwd)/pi/prompts" ~/.pi/agent/prompts
ln -sfn "$(pwd)/dsh/skills/<name>" ~/.dsh/skills/<name>
```

新增或调整挂载后，把对应行补进上表。不要改成复制：复制会让仓库失去唯一事实源。
