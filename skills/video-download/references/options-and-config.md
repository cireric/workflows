# Options, format selectors, and config

Read this when customizing quality selectors, subtitles, proxies, cookies, playlists, or `config.json` defaults.

## Common `--format` selectors

Pass via `--format "<selector>"` (merging separate video + audio streams requires `ffmpeg`):

| Goal | Selector |
|---|---|
| Best up to 1080p | `bv*[height<=1080]+ba/b` |
| Best up to 720p | `bv*[height<=720]+ba/b` |
| H.264/H.265 compatible video | `bv*[vcodec~='^((he|a)vc|h26[45])']+ba/b` |
| Exact stream from `formats` | `<format_id>` (e.g., `22` or `137+140`) |

## Full CLI flags

`info` and `formats` accept `<url>` and `--verbose`. `version` takes no flags.

`download` and `audio` share:

| Flag | Values / Example | Notes |
|---|---|---|
| `--output-dir` | `~/Downloads` | Auto-created; overrides `config.json["output_dir"]` |
| `--format` | `"bv*[height<=720]+ba/b"` | Overrides `config.json["format"]`; rejects `\r`, `\n`, `\x00` |
| `--audio-only` | flag | Extract audio track after download (always enabled for `audio`) |
| `--audio-format` | `mp3`, `m4a`, `opus`, `wav`, `flac`, `aac` | Default from `config.json["audio_format"]` (`mp3`) |
| `--playlist` | flag | Fetch entire playlist (default: `--no-playlist`) |
| `--playlist-items` | `"1:3,5"` | Regex `^[0-9:,\-*]+$` |
| `--limit-rate` | `"500K"`, `"4.2M"`, `"1G"` | Regex `^\d+(\.\d+)?[KMG]?$` |
| `--cookies-from-browser` | `chrome`, `chromium`, `edge`, `firefox`, `safari`, `brave`, `opera`, `vivaldi`, `whale` | Prefer a dedicated profile |
| `--cookies` | `<existing-file>` | Netscape cookie file provided by user; never export browser cookies to disk |
| `--proxy` | `"socks5://127.0.0.1:1080/"` | Must start with `http://`, `https://`, `socks4://`, `socks5://`, `socks4a://`, or `socks5h://` |
| `--impersonate` | flag | Passes `--extractor-args generic:impersonate` (needs `curl_cffi`) |
| `--subs` | flag | Writes manual and auto subtitles |
| `--sub-langs` | `"en.*,zh.*"` | Defaults to `config.json["default_sub_langs"]` |
| `--embed-thumbnail` | flag | Embeds cover art |
| `--restrict-filenames` | flag | ASCII-only filenames without spaces |
| `--overwrite` | flag | Maps to `--force-overwrites` (default: `--no-overwrites`) |
| `--verbose` | flag | Prints exact `yt-dlp` command |

## `config.json` defaults

Located at `<SKILL_DIR>/config.json` (user-editable, never mutated at runtime):

| Key | Default | Meaning |
|---|---|---|
| `output_dir` | `""` | Default output directory (empty = current working dir) |
| `format` | `""` | Default `--format` selector (empty = yt-dlp default best quality) |
| `audio_format` | `"mp3"` | Default codec for `audio` / `--audio-only` |
| `overwrite` | `false` | Global default for overwriting existing files |
| `metadata_timeout` | `120` | Timeout in seconds for `info` / `formats` |
| `default_sub_langs` | `"en.*,zh.*"` | Default subtitle languages when `--subs` is set |

Validation whitelists and safety constraints are hardcoded in `video_download/cli.py` — `config.json` cannot weaken them.
