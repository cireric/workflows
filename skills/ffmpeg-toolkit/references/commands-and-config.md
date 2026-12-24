# 命令参数、白名单与配置参考

选定具体选项、编码器映射、取值范围或 `config.json` 默认值时阅读本文件。

## 全局选项

可放在子命令**前或后**，所有子命令通用：

| 选项 | 说明 |
|---|---|
| `--overwrite` | 覆盖已存在输出（映射到 ffmpeg `-y`；默认 `-n` 且提前以退出码 `2` 拒绝） |
| `--verbose` | 打印实际执行的 ffmpeg 命令 |

注意：`overwrite` 命令行 flag 优先级高于 `config.json`；`config.json["overwrite"]` 仅在严格为 JSON 布尔值 `true` 时生效。

## 11 个子命令详表

### 1. `info <input>`
- 调用 `ffprobe` 输出：时长（`MM:SS`）、分辨率、视频编码、音频编码、文件大小（≥1 MB 显示 `MB`，否则 `KB`）。
- 退出码：`0` 成功；`1` ffprobe 失败；`2` 输入文件不存在。

### 2. `convert <input> <output> [--video-codec CODEC]`
- 输出白名单：`.mp4 .mkv .webm .mov .avi .m4v .ts`
- `--video-codec`：可选，覆盖容器默认视频编码器（如 `libx265`、`libvpx-vp9`）。

### 3. `scale <input> <output> [--width W] [--height H] [--force]`
- 输出白名单：`.mp4 .mkv .webm .mov`
- `--width`：`16–7680`；`--height`：`16–4320`（两者至少提供其一）。
- `--force`：必须同时指定 `--width` 和 `--height`，强制拉伸为 `scale=W:H`；不加时保持宽高比（另一边自动 `-2` 保证偶数像素）。若未加 `--force` 但同时传入宽高，以 `--width` 为准等比缩放。

### 4. `compress <input> <output> [--crf N] [--codec h264|h265|vp9]`
- 输出白名单：`.mp4 .mkv .webm`
- `--crf`：`0–51`，默认值取 `config.json["default_crf"]`（默认 `23`）。**数值越大体积越小、画质越低**。
- `--codec`：`h264`（默认）→ `libx264`、`h265` → `libx265`、`vp9` → `libvpx-vp9`；固定 `-preset medium -c:a aac`。
- CRF 经验值（H.264）：`23` ≈ 原质量，`26–28` 明显缩小且观感可接受，`30+` 画质损失明显（`32` 以上适合不敏感存档）。

### 5. `trim <input> <output> [--start T] (--duration D | --end E)`
- 输出白名单：`.mp4 .mkv .webm .mov`
- `--start`：默认 `"0"`；时间格式支持秒数（如 `30`、`10.5`）或 `MM:SS` / `HH:MM:SS`。
- `--duration` 与 `--end` 必选其一且互斥；使用 `--end` 时必须大于 `--start`。
- 始终使用 `-c:v libx264 -c:a aac` 重编码以保证帧级/关键帧精确。

### 6. `concat <output> <input1> <input2> [<input3> ...] [--reencode]`
- **注意参数顺序：输出文件 `<output>` 在前**，至少提供 2 个输入文件。
- 输出白名单：`.mp4 .mkv .webm .mov`
- 默认 `-c copy` 流拷贝（快且无损，要求各片编码、分辨率、音轨一致）；任一片不一致或拼接后音画不同步时加 `--reencode`（统一 `-c:v libx264 -c:a aac` 重编码）。

### 7. `audio <input> <output> (--extract | --replace AUDIOFILE | --mute)`
- 三个模式**必选其一且互斥**：
  - `--extract`：`-vn` 提取音轨；输出白名单 `.mp3 .m4a .aac .wav .flac .ogg`。
  - `--replace AUDIOFILE`：用 `AUDIOFILE` 替换原音轨（`-map 0:v -map 1:a -c:v copy -c:a aac`）；输出白名单 `.mp4 .mkv .mov .webm`；会校验 `AUDIOFILE` 存在。
  - `--mute`：`-c:v copy -an` 去除音轨；输出白名单 `.mp4 .mkv .mov .webm`。

### 8. `gif <input> <output.gif> [--width W] [--fps F] [--start T] [--duration D]`
- 输出白名单：仅 `.gif`。
- `--width`：`16–7680`，默认取 `config.json["gif_default_width"]`（`480`）。
- `--fps`：`1–30`，默认取 `config.json["gif_default_fps"]`（`10`）。
- `--start` / `--duration`：可选，支持秒数、`MM:SS` 或 `HH:MM:SS`。
- 内部使用 `scale=W:-1:flags=lanczos` + `palettegen` / `paletteuse` 两遍法并设置 `-loop 0`。

### 9. `speed <input> <output> --factor X`
- 输出白名单：`.mp4 .mkv .webm .mov`
- `--factor`：必填，`0.25–4.0`（`>1` 加速，`<1` 慢放）。
- 视频使用 `setpts=PTS/<factor>`，音频自动拆分 `atempo` 链保持同步（如 `2.5` → `atempo=2.0,atempo=1.25`，`0.4` → `atempo=0.5,atempo=0.8`）。

### 10. `rotate <input> <output> --degrees 90|180|270`
- 输出白名单：`.mp4 .mkv .webm .mov`
- `--degrees`：必填，仅接受 `90`（顺时针 `transpose=1`）、`180`（`hflip,vflip`）、`270`（逆时针 `transpose=2`）。

### 11. `flip <input> <output> [--horizontal] [--vertical]`
- 输出白名单：`.mp4 .mkv .webm .mov`
- `--horizontal`（`hflip`）、`--vertical`（`vflip`）至少选一个；同时指定则水平+垂直翻转。

## `config.json` 配置

位于 `<SKILL_DIR>/config.json`（用户可编辑，运行期不可改，改动立即生效）：

| 字段 | 默认值 | 说明 |
|---|---|---|
| `default_crf` | `23` | `compress` 未传 `--crf` 时的默认值 |
| `gif_default_width` | `480` | `gif` 未传 `--width` 时的默认值 |
| `gif_default_fps` | `10` | `gif` 未传 `--fps` 时的默认值 |
| `overwrite` | `false` | 全局默认是否覆盖输出（仅 JSON 布尔 `true` 开启；CLI `--overwrite` 优先） |

说明：各子命令的输出扩展名白名单与数值范围是硬编码在 `scripts/ffmpeg_toolkit.py` 中的安全约束，`config.json` 无法放宽。输出父目录不存在时会自动创建。
