# ffmpeg-toolkit

封装系统 `ffmpeg`/`ffprobe` 的本地视频处理技能，提供参数校验、默认编码器选择、覆盖保护（默认拒绝覆盖）和可预期退出码（`0` 成功 / `1` ffmpeg 失败 / `2` 参数校验错误）。

## 前置条件

- 系统安装 `ffmpeg` 与 `ffprobe`（检测：`which ffmpeg ffprobe`）
- Python 3.9+（纯标准库，无额外 pip 依赖；本仓内统一使用 `.venv/bin/python`）

```bash
# 在任意工作目录均可运行（将 <SKILL_DIR> 替换为本技能绝对路径）
python3 "<SKILL_DIR>/scripts/ffmpeg_toolkit.py" --help

# 在本仓库根目录
.venv/bin/python skills/ffmpeg-toolkit/scripts/ffmpeg_toolkit.py --help
```

## 快速上手

对话中直接说明本地视频处理需求即可自动触发（或显式使用 `/ffmpeg-toolkit`）：

- 「查一下 `~/Movies/demo.mp4` 的分辨率、编码和时长」
- 「把这个视频压缩一下，控到 28 左右 CRF」
- 「截取 `demo.mp4` 1:30 开始的 30 秒，再做成 GIF」

直接命令行调用示例：

```bash
python3 "<SKILL_DIR>/scripts/ffmpeg_toolkit.py" info demo.mp4
python3 "<SKILL_DIR>/scripts/ffmpeg_toolkit.py" convert demo.mp4 demo.mkv
python3 "<SKILL_DIR>/scripts/ffmpeg_toolkit.py" scale demo.mp4 demo_720p.mp4 --height 720
python3 "<SKILL_DIR>/scripts/ffmpeg_toolkit.py" compress demo.mp4 demo_small.mp4 --crf 28
python3 "<SKILL_DIR>/scripts/ffmpeg_toolkit.py" concat merged.mp4 part1.mp4 part2.mp4 --reencode
```

## 运行测试

从仓库根目录运行（使用 fake `ffmpeg`/`ffprobe`，不依赖真实 ffmpeg、不转码真实大文件）：

```bash
.venv/bin/python -m pytest skills/ffmpeg-toolkit/tests/ -v
```

共 66 个单元测试（覆盖 11 个子命令构建、参数白名单、退出码、`config.json["overwrite"]` 布尔严格校验与失败路径）。

## 文档索引

- [SKILL.md](SKILL.md)：Agent 执行入口（核心红线、可移植调用、4 步流程与 11 子命令索引）
- [references/commands-and-config.md](references/commands-and-config.md)：11 子命令完整参数、白名单、编码器映射与 `config.json` 说明
- [references/troubleshooting.md](references/troubleshooting.md)：依赖安装、stderr 排查矩阵、半成品残留核查与未暴露参数升级流程
- [docs/adr/0001-ffmpeg-toolkit-design.md](docs/adr/0001-ffmpeg-toolkit-design.md)：设计决策记录
