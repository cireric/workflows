---
name: video-download
description: >
  Download online videos or playlists, extract audio from video URLs, or inspect
  remote video metadata/formats via yt-dlp (下载在线视频、B站/YouTube/抖音视频、提取线上视频音频、查视频分辨率或播放列表).
  Skip local video editing/transcoding, saving web articles as Markdown, and non-video file downloads.
---

# Video Download

Fulfill online video download, audio extraction, and metadata inspection requests through this skill's `cli.py`. **Never hand-build raw `yt-dlp` commands.**

## Hard rules

- **CLI only**: `cli.py` validates arguments, disables `shell=True`, rejects `-`-prefixed URLs, and defaults to `--no-overwrites` and `--no-playlist`. If the user asks for a flag `cli.py` does not expose, explain the limitation and ask before going direct — never silently bypass it.
- **Exit codes**: `0` success · `1` yt-dlp failure (read stderr) · `2` validation/argument error.
- **No fabricated success**: Report a download as done only when stdout prints `Downloaded: <path>` **and** that path exists on disk.
- **No cookie files written**: For anti-bot walls, prefer `--impersonate` over `--cookies-from-browser`, and **never export or write browser cookies to a disk file**. `--cookies` is only for an existing file provided by the user.

## Portable invocation

Resolve `<SKILL_DIR>` to the absolute directory containing this `SKILL.md` (works from any cwd, inside or outside this repository). Use `.venv/bin/python` when the current repo mandates a venv, or any Python 3.9+ elsewhere (stdlib-only; requires system `yt-dlp` and `ffmpeg`):

```bash
<python> "<SKILL_DIR>/cli.py" <operation> [options] <url>
```

Run `version` first when unsure whether `yt-dlp`, `ffmpeg`, or Cloudflare impersonation (`curl_cffi`) is available.

## Workflow

1. **Clarify & check scope**: For vague requests ("把这个视频下载下来"), ask for URL/ID, quality preference (default: best available), audio-only?, and `--output-dir` (default: `config.json` or cwd). Leave local file editing/transcoding and web-article-to-Markdown archiving out of scope.
2. **Inspect when unsure**: Run `info` or `formats` before downloading if resolution/format matters (no bytes transferred). For direct-file URLs (e.g., plain `.mp4`), `yt-dlp` often omits duration/resolution — supplement with `ffprobe <url>` when those fields are needed instead of guessing.
3. **Run subcommand**:

| Operation | Purpose | Key options |
|---|---|---|
| `info <url>` | Title, ID, duration, resolutions (no download) | `--verbose` |
| `formats <url>` | Format table (`format_id`, ext, resolution, codecs) | `--verbose` |
| `download <url>` | Download video (single video by default) | `--output-dir`, `--format`, `--playlist`, `--playlist-items`, `--limit-rate`, `--overwrite` |
| `audio <url>` | Download and extract audio track (default `mp3`) | `--output-dir`, `--audio-format`, `--overwrite` |
| `version` | Check `yt-dlp`, `ffmpeg`, and `curl_cffi` status | — |

4. **Verify & protect**: Confirm the `Downloaded:` path exists on disk. If an output file already exists, `cli.py` skips it without overwriting — tell the user and offer `--overwrite` rather than forcing it.

## References

- Dependency install, stderr troubleshooting matrix, Cloudflare 403 escalation, and anti-bot privacy order: read [references/troubleshooting.md](references/troubleshooting.md) when a command fails or a dependency is missing.
- `--format` selectors, complete CLI flags, and `config.json` fields: read [references/options-and-config.md](references/options-and-config.md) when customizing quality, subtitles, proxy, cookies, or defaults.
- Human quickstart and unit test instructions: [README.md](README.md).
