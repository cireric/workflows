# Troubleshooting & anti-bot privacy

Read this when `cli.py` fails, a dependency is missing, or a site returns an anti-bot/auth error.

## Dependencies

- Required binaries: `yt-dlp` and `ffmpeg`. Detect with `which yt-dlp ffmpeg` or run `<python> "<SKILL_DIR>/cli.py" version`.
- Install if missing:
  - macOS: `brew install yt-dlp ffmpeg`
  - Linux: `apt install yt-dlp ffmpeg` or `pipx install "yt-dlp[default]"`
  - Windows: `winget install yt-dlp`
- **Cloudflare TLS impersonation**: Homebrew's `yt-dlp` lacks `curl_cffi`. Install a build with it (`pip install "yt-dlp[curl-cffi]"`) and point the CLI at that binary via `VIDEO_DOWNLOAD_YTDLP_BIN=/path/to/yt-dlp` (e.g., a venv's `yt-dlp`). Confirm with `version` that impersonation reports `available`.

## Stderr failure matrix

| Symptom in stderr | Meaning | Action |
|---|---|---|
| `This video is DRM protected` | DRM-locked content | Not downloadable — inform the user, provide no workaround. |
| `not available in your country` | Geo-blocked | Retry with `--proxy` or `--cookies-from-browser <browser>`. |
| `Login details are needed` / `Sign in to confirm you're not a bot` | Auth wall / bot check | Retry with `--cookies-from-browser <browser>` (prefer a dedicated profile) and add `--limit-rate`. |
| `try again later` / `HTTP Error 429` | Rate-limited | Wait, slow down with `--limit-rate`, or use a proxy/fresh session. |
| `HTTP Error 403` | Cloudflare / anti-bot | Follow the 3-step escalation below. |
| `Unsupported URL` | Unsupported or incomplete URL | Verify the full URL; update `yt-dlp`. |
| `please report this issue` / extractor traceback | Site changed, extractor broken | Update `yt-dlp` (`yt-dlp -U`, or nightly) and retry. |

## Cloudflare 403 escalation chain

Cloudflare checks TLS fingerprints, so cookies alone often still fail with 403. Escalate in privacy-first order:

1. **Check impersonation first**: run `<python> "<SKILL_DIR>/cli.py" version`. If impersonation is `UNAVAILABLE`, install `yt-dlp[curl-cffi]` and set `VIDEO_DOWNLOAD_YTDLP_BIN` to that binary.
2. **Retry with `--impersonate`**: spoofs the TLS fingerprint without exposing browser credentials.
3. **Add session cookies only if still required**: if the site also demands a logged-in session after `--impersonate`, add `--cookies-from-browser <browser>` (prefer a dedicated browser profile). Never export cookies to a disk file.

## Anti-bot privacy hierarchy

| Method | Credential exposure | Policy |
|---|---|---|
| `--impersonate` (preferred) | Low (TLS fingerprint only) | Try first for Cloudflare/bot 403s. |
| `--cookies-from-browser <browser>` | Medium (live browser session) | Use when login/age/bot wall requires a session; prefer a dedicated profile. |
| `--cookies <existing-file>` | Medium-High (static credential file) | Only accept a Netscape cookie file the user already provides. **Never export or write browser cookies to disk.** |

## Unexposed CLI options

`cli.py` intentionally restricts flags to a validated surface. When the user requests a `yt-dlp` flag that `cli.py` does not expose (e.g., `--sponsorblock-remove`), state the gap clearly, explain the safety trade-offs (overwrite protection, URL quoting/no shell), and ask before running raw `yt-dlp` directly.
