---
name: ffmpeg-toolkit
description: >
  Process local video and media files via ffmpeg/ffprobe: convert formats, resize,
  compress, trim, concat, extract/replace/mute audio, make GIFs, change speed,
  rotate/flip, or inspect local media metadata (本地视频处理：格式转换、改分辨率、压缩、裁剪/拼接、提取/替换/静音音频、转 GIF、倍速、旋转/翻转、查看本地视频信息).
  Skip downloading online videos or extracting audio from URLs, archiving web articles,
  subtitle text editing, and general codec/conceptual questions.
---

# FFmpeg Toolkit 本地视频处理

通过本 skill 的 `scripts/ffmpeg_toolkit.py` 完成本地视频/媒体文件处理。**绝不直接手拼原生 `ffmpeg`/`ffprobe` 命令。**

## 核心红线

- **仅走 `scripts/ffmpeg_toolkit.py`**：该 CLI 负责参数校验、默认编码器选择、无 `shell=True` 与覆盖保护。若用户明确要求 CLI 未暴露的参数，先说明限制并征得用户确认后再直连 `ffmpeg`，绝不悄悄绕过。
- **覆盖保护与退出码**：输出已存在默认拒绝（退出码 `2`），**禁止擅自加 `--overwrite`**，须先询问用户。退出码：`0` 成功 · `1` ffmpeg/ffprobe 失败（读 stderr）· `2` 参数/校验错误。
- **禁止编造输出与半成品提醒**：仅在核验输出文件后报告成功；执行失败（退出码 `1`）时必须检查输出路径是否遗留半成品/损坏文件并提醒用户清理。

## 可移植调用

将 `<SKILL_DIR>` 解析为本 `SKILL.md` 所在绝对目录（任意工作目录均可用）。在要求 venv 的仓库内使用 `.venv/bin/python`，其他环境使用任意 Python 3.9+（纯 stdlib，依赖系统 `ffmpeg` + `ffprobe`，检测：`which ffmpeg ffprobe`）：

```bash
<python> "<SKILL_DIR>/scripts/ffmpeg_toolkit.py" <operation> [options] <input...> [output]
```

全局 flag `--overwrite`（覆盖已存在输出）与 `--verbose`（打印完整命令）可放在子命令前或后。

## 核心流程

1. **澄清需求与划定边界**：遇模糊请求（如「压小一点」「转个 GIF」），先问清目标格式/分辨率/体积或 CRF、裁剪起止或时长、倍速倍数及输出文件名（默认 `<原名>_<操作>.<扩展名>`，放输入同目录）。明确排除在线视频下载/从 URL 抽音频、网页转 Markdown 归档等超出本 skill 范围的请求。
2. **先探源文件**：不确定源视频时长、分辨率或编码时，先跑 `info`，禁止瞎猜参数。
3. **执行子命令**：

| 子命令 | 用途 | 关键参数 / 易错点 |
|---|---|---|
| `info <in>` | 查看元数据 | 输出时长、分辨率、视/音频编码、文件大小 |
| `convert <in> <out>` | 格式转换 | `--video-codec`；支持 `.mp4 .mkv .webm .mov .avi .m4v .ts` |
| `scale <in> <out>` | 分辨率修改 | `--width` / `--height`（默认保比例 `-2`），`--force` 强制拉伸 |
| `compress <in> <out>` | 压缩/码率控制 | `--crf 0–51`（默认 23），`--codec h264\|h265\|vp9` |
| `trim <in> <out>` | 裁剪片段 | `--start` +（`--duration` 或 `--end`），始终重编码 |
| `concat <out> <in1> <in2>...` | 拼接多文件 | **输出文件在前**；默认 `-c copy`，编码/分辨率不一致加 `--reencode` |
| `audio <in> <out>` | 音频操作 | `--extract` / `--replace <file>` / `--mute`（三模式互斥） |
| `gif <in> <out.gif>` | GIF 制作 | `--width`、`--fps`、`--start`、`--duration`（palette 两遍法） |
| `speed <in> <out>` | 倍速 | `--factor 0.25–4.0`（视频 setpts + 音频 atempo 链自动同步） |
| `rotate <in> <out>` | 旋转 | `--degrees 90\|180\|270`（90 为顺时针） |
| `flip <in> <out>` | 翻转 | `--horizontal` / `--vertical`（至少其一） |

4. **核验输出**：视频输出跑 `info <输出>` 确认时长与分辨率；GIF/音频提取确认文件已生成。

## 参考文档

- 11 子命令完整参数、扩展名白名单、取值范围、编码器映射与 `config.json` 配置说明：需要选定具体选项、编码器或默认值时阅读 [references/commands-and-config.md](references/commands-and-config.md)。
- 依赖安装、常见 stderr 排查、半成品残留清理与未暴露参数升级流程：命令失败或缺少 `ffmpeg`/`ffprobe` 时阅读 [references/troubleshooting.md](references/troubleshooting.md)。
- 人类快速上手与单元测试说明：[README.md](README.md)。
