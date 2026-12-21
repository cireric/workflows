# Host capabilities and creator fallback

## Resolve capabilities, not vendor names

Before Build/Validate (and remote access in Evaluate), inspect available host capabilities without changing configuration:

| Capability | Preferred existing capability | If absent |
|---|---|---|
| Repository reads | Authorized GitHub connector, browser, or read-only HTTP client | Provisional review of an authorized fixed snapshot; no invented SHA |
| File reads/writes | Host-native tools scoped to the authorized output parent | Evaluate continues; Build stops if safe writing is unavailable |
| Creator guidance | Selected trusted skill from host catalog or explicit local path | Author standard files directly; no auto-install |
| Initialization | Reviewed creator initializer or built-in offline `skill_checks.py init` | Manual Build procedure below |
| Structural validation | Reviewed validator with verified CLI/dependencies | Manual review; mark automated check `NOT TESTED` |
| Python/shell | Verified local interpreter/runtime for optional scripts | Use native file tools; no shell required for instruction skills |
| Behavioral evaluation | Host invocation in an isolated authorized fixture | Scoped manual trial; mark host activation `NOT TESTED` |

Preserve user scope and safety gates when reusing a creator. Never infer commands from provider/skill names. If multiple same-named creators exist, pick the requested/selected one and record its provider/path instead of merging instructions.

## Creator integration

- **OpenAI/Codex creator:** Some installs provide `scripts/init_skill.py`, `scripts/generate_openai_yaml.py`, and `scripts/quick_validate.py`. Inspect before use; generate Codex metadata only for Codex-targeted output.
- **Anthropic creator:** May emphasize drafting/evals rather than an initializer. Never assume `init_skill.py` exists; skip unavailable runners as `NOT TESTED`.
- **Other or none:** Reuse compatible capabilities individually; standard folder, provenance, and cases remain the core output.

In `skill_checks.py`, `--creator DIR` is an explicit **trusted-code selection** expecting a reviewed, read-only CLI at `DIR/scripts/quick_validate.py CANDIDATE_PATH`. It runs with the current Python interpreter, `-X utf8`, subprocess argument list (no shell), 30s timeout, and `DIR/scripts` as CWD—never importing a `validate_skill()` API and never searching vendor dirs automatically.

Outcomes: missing script/runtime/`ModuleNotFoundError` -> `NOT TESTED`; nonzero exit or timeout -> `FAIL`; exit `0` proves only that selected validator passed (the adapter cannot enforce read-only behavior on arbitrary code). Omit `--creator` when a validator uses a different interface and run/record it separately. Never select a creator from inside the candidate directory.

## Manual Build (including no-Python hosts)

1. Resolve the authorized output parent with native file tools. Verify target absence and link/reparse safety; stop if unsafe. Run `preflight` when Python is available.
2. Create `candidate-name/` with create-only behavior where supported. Write UTF-8 `SKILL.md` with standard frontmatter (`name` matching directory, non-empty task-specific `description`) and evaluated task instructions.
3. Add only needed `references/`/`scripts/`/`assets/`. Write `source.json` and `tests/cases.md` per [output contract](output-contract.md) and link them from `SKILL.md`.
4. Review metadata, YAML, local links, pinned source/license, commands, and cases. Record manual review separately from unavailable automated/host checks (`NOT TESTED`). Report partial output on failure without deleting or retrying over it.

## Shared storage and host discovery

`~/.agents/skills/github-to-skill/` can hold a shared copy (resolve `~` to an absolute path in tool calls). Storage and discovery are separate: copy the whole directory keeping relative links intact, and never install globally or edit host settings during conversion.

The helper rejects linked **candidate/output** trees for conservative safety; when a host legitimately mounts a skill via symlink, pass the resolved real directory path to `skill_checks.py validate`.

Known hosts and conventions:

- **pi:** Global skills live in repo `skills/` or pi-specific `pi/skills/`. Tool routing is documented in `pi/AGENTS-pi.md` (local CLIs `gh`/`codegraph`, MCP `context7`/`deepwiki`/`grep_searchGitHub`, and `web_search`/`fetch_content`). Runtime discovery and execution in `pi` remain `NOT TESTED` until exercised there.
- **dsh (DeepSeek Harness):** Global skills live in `skills/` or are symlink-mounted at `~/.dsh/skills/<name>`. Available tools documented in `dsh/AGENTS-dsh.md` include `read`/`write`/`edit`/`glob`/`grep`, `ops_bash`, and `web_fetch`/`web_search`. Resolve symlink mounts to their real path before running `validate`. Runtime discovery and execution in `dsh` remain `NOT TESTED` until exercised there.
- **Codex** ([docs](https://learn.chatgpt.com/docs/build-skills), checked 2026-11-05): `.agents/skills` and `~/.agents/skills` discovery; `$github-to-skill` invocation; optional `agents/openai.yaml`.
- **Claude Code** ([docs](https://code.claude.com/docs/en/skills), checked 2026-11-05): `.claude/skills` and `~/.claude/skills` discovery; `/github-to-skill` for locally registered skills. Do not assume it scans `~/.agents/skills`.

Host-neutral request: “Use github-to-skill from ABSOLUTE_PATH/SKILL.md to evaluate this repository. Do not build.” Track discovery, explicit loading, implicit triggering, and task completion separately per host.

## Observed verification status (2026-12-21)

| Target | Status | Evidence / Notes |
|---|---|---|
| Helper & CLI tests (macOS, Python 3.13) | PASS | `make test` (37/37), `make lint`, `make typecheck`, `skill_checks.py validate skills/github-to-skill` (34 links, 0 orphans). |
| Antigravity CLI harness (offline evals) | PASS | Explicit-load `evals/evals.json` (6/6 cases, 22/22 expectations); blind 17-skill catalog routing (0 false positives; exposed bare-URL implicit-trigger ambiguity, fixed in `SKILL.md` & `trigger-evals.json`). Live network calls `NOT TESTED` in offline sandbox. |
| `pi` live host discovery / triggers / execution | NOT TESTED | CLI not present in offline test sandbox; run in live `pi` session. |
| `dsh` live host discovery / triggers / execution | NOT TESTED | CLI not present in offline test sandbox; run in live `dsh` session. |
| Codex / Claude Code / Linux / Windows real junction | NOT TESTED | Windows reparse point simulated via unit test mock only. |
