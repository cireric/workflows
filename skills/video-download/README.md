# video-download

封装系统 `yt-dlp` 的视频下载技能，提供参数校验、默认安全策略（不覆盖、无 shell、单视频）和可预期退出码（`0` 成功 / `1` yt-dlp 失败 / `2` 参数校验失败）。

## 前置条件

- 系统安装 `yt-dlp` 与 `ffmpeg`（检测：`which yt-dlp ffmpeg`）
- Python 3.9+（纯标准库，无额外 pip 依赖；本仓内统一使用 `.venv/bin/python`）

检查运行环境（含 Cloudflare `curl_cffi` impersonation 可用性）：

```bash
# 在任意工作目录均可运行（将 <SKILL_DIR> 替换为本技能绝对路径）
python3 "<SKILL_DIR>/cli.py" version

# 在本仓库根目录
.venv/bin/python skills/video-download/cli.py version
```

## 快速上手

对话中直接说明目标即可自动触发（或显式使用 `/video-download`）：

- 「把这个 B 站视频下载到桌面：`https://www.bilibili.com/video/BVxxxxxx`」
- 「查一下这个 YouTube 视频有哪些清晰度」
- 「把 `https://youtu.be/xxxx` 提取为 mp3 放到 `~/Music`」

直接命令行调用：

```bash
python3 "<SKILL_DIR>/cli.py" info "https://www.youtube.com/watch?v=ID"
python3 "<SKILL_DIR>/cli.py" formats "https://www.bilibili.com/video/BVxxxxxx"
python3 "<SKILL_DIR>/cli.py" download "https://www.youtube.com/watch?v=ID" --output-dir ~/Downloads
python3 "<SKILL_DIR>/cli.py" audio "https://youtu.be/xxxx" --output-dir ~/Music --audio-format m4a
```

## 运行测试

从仓库根目录运行（使用 fake `yt-dlp`，不联网、不真实下载）：

```bash
.venv/bin/python -m pytest skills/video-download/tests/ -v
```

共 33 个单元测试（覆盖命令构建、参数白名单、退出码、`config.json` 回退与 `version` 探测）。

## 文档索引

- [SKILL.md](SKILL.md)：Agent 执行入口（边界、可移植调用、核心流程与子命令速查）
- [references/troubleshooting.md](references/troubleshooting.md)：依赖安装、stderr 故障排查、Cloudflare 403 升级链与反爬隐私优先级
- [references/options-and-config.md](references/options-and-config.md)：`--format` 选择器、完整参数表与 `config.json` 字段说明
- [docs/adr/0001-video-download-design.md](docs/adr/0001-video-download-design.md)：设计决策记录
