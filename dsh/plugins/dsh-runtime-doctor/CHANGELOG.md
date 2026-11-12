# Changelog

## 0.1.0 — 2026-11-05

- Initial local-test MVP.
- `plugin_check`: manifest, `dsh.bundle.patch` (string/string[]), patch rows/ids, TypeScript build pitfalls, DSH 0.2 compatibility, install docs.
- `security_audit`: 0.2 profile patch/config, credentials metadata, plugin provenance/install scripts, session structure, network config, log secret scanning, skills frontmatter/duplicate/script-capability scanning, MCP client command/URL/headers scanning.
- `session_health`: v3/v4 `session.v*.jsonl.zstd`, torn/corrupt/empty/stray detection, optional deep event statistics.
- Pure ESM, read-only, no subprocess/network; the only runtime dependency is `@deepseek-ai/schemastery` for `Config`. Reports are not persisted.
- `npm run build` produces a self-contained `lib/` for local install; `prepare`/`prepack` build automatically.
