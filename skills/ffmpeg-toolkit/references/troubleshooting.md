# 依赖安装、故障排查与升级流程

命令失败、退出码非 `0` 或缺少 `ffmpeg`/`ffprobe` 时阅读本文件。

## 依赖检测与安装

- 检测：`which ffmpeg ffprobe`
- 缺失时按平台安装：
  - macOS：`brew install ffmpeg`
  - Linux：`apt install ffmpeg`（Debian/Ubuntu）或 `dnf install ffmpeg`（Fedora）
  - Windows：`winget install ffmpeg`

## 退出码契约

| 退出码 | 含义 | 处理动作 |
|---|---|---|
| `0` | 成功 | 视频类跑 `info <输出>` 复核时长/分辨率；GIF/音频确认文件存在 |
| `1` | `ffmpeg`/`ffprobe` 执行失败 | 阅读 stderr 定位原因，并检查输出路径是否留下半成品文件 |
| `2` | 参数或校验错误 | 阅读 stderr 提示（文件缺失、覆盖保护、扩展名/范围越界等），修正后重试或询问用户 |

## 常见 stderr 排查矩阵

| 现象 / stderr 线索 | 原因 | 处理方式 |
|---|---|---|
| `Output file already exists: ... (use --overwrite to replace)`（exit `2`） | 默认覆盖保护 | **不要擅自加 `--overwrite`**；询问用户是覆盖、换输出文件名还是取消 |
| `Input file not found` / `Audio file not found`（exit `2`） | 输入或替换音轨路径不存在 | 核实路径与引号（尤其含空格路径），确认文件存在 |
| `Unsupported output extension`（exit `2`） | 输出扩展名不在该子命令白名单内 | 改用允许的容器格式（见 [commands-and-config.md](commands-and-config.md)） |
| `must be ...` / `required` / `Only one of ...`（exit `2`） | 参数越界、缺失或互斥冲突 | 按提示修正取值或组合后重试 |
| `Unknown encoder` / 容器与编码器不兼容（exit `1`） | 系统 ffmpeg 缺少该编码器或容器不支持 | 换用兼容编码器（如 `h264`/`libx264`）或兼容容器 |
| `concat` 报流参数不一致或成片画面/声音错位 | 各输入片编码、分辨率或音轨不一致 | 改加 `--reencode` 统一重编码；确认输出文件在输入列表**之前** |
| `Invalid data found when processing input` / `moov atom not found`（exit `1`） | 源文件损坏、截断或非合法媒体文件 | 如实报告无法处理，不编造输出 |
| 压缩后体积仍偏大 | CRF 过低或编码效率不足 | 调大 `--crf`（如 `28`–`30`）或切换 `--codec h265` |
| `FileNotFoundError`（缺少 `ffmpeg` 或 `ffprobe`） | 系统未安装依赖或不在 `PATH` | 按上文平台命令安装，或确认 `PATH` 配置 |

## 失败后的半成品文件核查

当 `ffmpeg` 以退出码 `1` 失败时，目标输出路径可能已写入截断、无法播放的半成品文件：

1. 绝不报告处理成功。
2. 检查输出路径是否已生成残留文件（如 `ls -la <输出文件>`）。
3. 若存在残留文件，明确提醒用户该文件不完整/可能损坏，并征询是否清理，不要静默删除或误当作有效成品。

## CLI 未暴露参数的升级流程

`scripts/ffmpeg_toolkit.py` 刻意将参数收口在已测试白名单内（例如未暴露字幕烧录 `-vf subtitles=...`、`-movflags +faststart` 等）。当用户明确要求 CLI 不支持的参数组合时：

1. 明确告知该参数未由 `scripts/ffmpeg_toolkit.py` 暴露，说明直连 `ffmpeg` 会绕过默认参数校验与覆盖保护。
2. 如有助排查，可先对基础命令加 `--verbose` 预览 `scripts/ffmpeg_toolkit.py` 实际生成的 `ffmpeg` 参数作为参考模板。
3. **征得用户明确确认后**，再直连 `ffmpeg` 执行；绝不悄悄绕过 `scripts/ffmpeg_toolkit.py`。
