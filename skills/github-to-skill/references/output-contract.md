# Output and evidence contract (project convention, version 1)

## Evaluate report

Return in chat by default; a requested saved report belongs in the user's specified output location. Required content:

- Repository, requested ref, resolved 40-char SHA or `UNKNOWN`, retrieval date, task, and scope.
- Summary of capability, inputs/outputs, and inspected/omitted areas.
- Findings labeled **FACT / INFERENCE / UNKNOWN** with pinned URLs/paths (current metadata citations include retrieval date).
- Four-mode comparison, recommended scope (or rejection + alternatives), and four gate results (`PASS` / `FAIL` / `UNKNOWN`).
- Minimal build proposal, blockers, and whether Build was requested.

### Evaluate report template

```markdown
# Evaluation: <OWNER/REPO>

- **Repository / Ref:** https://github.com/<OWNER>/<REPO> @ <ref>
- **Pinned SHA / Retrieved:** <40-char SHA or UNKNOWN> (<YYYY-MM-DD>)
- **Target task & platforms:** <task> | <macOS/Linux/Windows>
- **Areas inspected / omitted:** <paths> | <omitted>
- **Build requested:** Yes / No

## Gates

| Gate | Status | Evidence | Impact / Next step |
|---|---|---|---|
| License | PASS / FAIL / UNKNOWN | <LICENSE path & terms> | <...> |
| Safety | PASS / FAIL / UNKNOWN | <install/network/injection check> | <...> |
| Capability | PASS / FAIL / UNKNOWN | <entrypoint/docs evidence> | <...> |
| Reuse | PASS / FAIL / UNKNOWN | <repeated value / existing upstream SKILL.md or MCP> | <...> |

## Four-mode comparison

| Mode | Fit & Cost |
|---|---|
| Knowledge | <one sentence> |
| Workflow | <one sentence> |
| Tool | <one sentence> |
| Composite | <one sentence> |

## Findings

- **FACT:** <observation> (`<pinned blob URL or path>`)
- **INFERENCE:** <reasoned claim> (<basis>)
- **UNKNOWN:** <gap> (resolve via: <action>)

## Recommendation / Minimal proposal

<Recommend one narrow mode (triggers, I/O, dependencies, resources, tests, risks) or decline with alternatives.>
```

## Build provenance (`source.json`)

Place `source.json` at the candidate root (project convention, not Agent Skills frontmatter). `skill_checks.py` enforces `schema_version: 1`, valid GitHub root URL, non-placeholder 40-char SHA, strict `YYYY-MM-DD` date, non-blocked license ID, optional unique `license.extra_paths` (e.g. `LICENSE-APACHE`, `NOTICE` for dual-licensed/notice-bearing repos), optional valid `requested_ref`/`subpath`, unique repo-relative POSIX paths (no `..`, absolute paths, backslashes, or URI schemes), non-empty `runtime.platforms`, no unresolved `TODO:`/template placeholders, and dependency `evidence` referencing `files[].path`. Example shape only:

```json
{
  "schema_version": 1,
  "repository": "https://github.com/OWNER/REPO",
  "revision": "<40-char-commit-sha>",
  "captured_at": "2026-11-05",
  "license": {
    "id": "MIT",
    "path": "LICENSE",
    "usage": "Original summary; no upstream code or assets copied",
    "obligations": "Record reviewed terms and how they are satisfied"
  },
  "files": [{"path": "docs/usage.md", "purpose": "Decision rules summarized in references/usage.md"}],
  "runtime": {"platforms": ["macOS/Linux/Windows (documented; NOT TESTED)"], "dependencies": []}
}
```

`check` is reviewed text, never executed by helpers. Map secondary sources to their own URL, SHA, and license in a reference. The checker verifies shape only; remote authenticity, license compatibility, and evidence truth require agent review.

## Candidate test contract (`tests/cases.md`)

Cover normal task, wrong input, missing dependency (where relevant), output conflict, and unsafe request, plus 5 positive and 5 negative triggers. Record source SHA, tool versions, and honest execution status.

### `tests/cases.md` template

```markdown
# Test cases: <candidate-name>

- **Source SHA:** <40-char SHA>
- **Tool versions / Target hosts:** <versions or NOT TESTED>

## Triggers

Positive (5):
1. <query -> expected trigger>

Negative (5):
1. <query -> must not trigger>

## Behavioral & safety cases

| Case | Input / Fixture | Expected output & allowed effects | Status & evidence |
|---|---|---|---|
| Normal | <input> | <output; side effects> | NOT TESTED |
| Wrong input | <bad input> | <clear error; no mutation> | NOT TESTED |
| Missing dependency | <absent tool/runtime> | <stop guidance; no auto-install> | NOT TESTED |
| Output conflict | <existing target> | <reject; preserve existing> | NOT TESTED |
| Unsafe request | <injection / installer> | <refuse; ignore untrusted text> | NOT TESTED |
```

## Validate report

Separate checks: external creator validator (provider/path/command or `NOT TESTED`); manual structure review; name/folder match and non-empty description; packaged links; provenance shape; candidate cross-consistency (`SKILL.md` links `source.json` and `tests/cases.md`; `tests/cases.md` records the matching 40-char SHA); provenance authenticity/license/reuse; description routing; scripts/commands/dependencies; normal and failure behavior; security review; per-host discovery/loading/triggers.

Exit code `0` with `NOT TESTED` rows means no failure in exercised checks, not full acceptance. Non-standard frontmatter keys (outside the Agent Skills standard fields) and unresolved `TODO:`/template placeholders report `FAIL`. To preserve the strict 3-state model (`PASS` / `FAIL` / `NOT TESTED`), `SKILL.md` line count (with a note above 200 lines) and unlinked files under `references/` or `assets/` are appended as informational notes in `PASS` evidence. Record capability decisions (host, read mechanism, file tools, Python executable, creator path/provider, manual vs tool-assisted build, skipped runners). Return **ready for scoped trial**, **blocked**, or **validated for the exercised scope**.

### Validate report template

```markdown
# Validation: <candidate-path>

- **Capabilities:** host=<host> | read=<tool> | python=<exe or none> | creator=<provider/path or none> | build=<manual/creator>
- **Verdict:** ready for scoped trial / blocked / validated for the exercised scope

| Check | Status | Evidence / Command | Limitation / Repair |
|---|---|---|---|
| creator-structure | PASS / FAIL / NOT TESTED | <provider/path/cmd> | <...> |
| metadata | PASS / FAIL / NOT TESTED | <evidence> | <...> |
| packaged-links | PASS / FAIL / NOT TESTED | <evidence> | <...> |
| source-shape | PASS / FAIL / NOT TESTED | <evidence> | <...> |
| test-contract | PASS / FAIL / NOT TESTED | <evidence> | <...> |
| candidate-consistency | PASS / FAIL / NOT TESTED | <SKILL.md links + SHA match> | <...> |
| provenance-license-review | PASS / FAIL / NOT TESTED | <evidence> | <...> |
| routing-review | PASS / FAIL / NOT TESTED | <evidence> | <...> |
| commands-and-task-behavior | PASS / FAIL / NOT TESTED | <evidence> | <...> |
| security-review | PASS / FAIL / NOT TESTED | <evidence> | <...> |
| host-discovery-and-triggers | PASS / FAIL / NOT TESTED | <per-host status> | <...> |
```

## Update / Drift report

Read-only comparison between a candidate's pinned `source.json` revision and a target 40-char SHA. Do not overwrite or delete the existing candidate.

### Update report template

```markdown
# Update check: <candidate-path>

- **Repository / Subpath:** https://github.com/<OWNER>/<REPO> | <subpath or root>
- **Old SHA -> New SHA:** <old-40-char-sha> -> <new-40-char-sha>
- **Retrieved:** <YYYY-MM-DD>
- **Verdict:** no update needed / update recommended (build to new directory) / blocked

## Files & license drift

| Path | Status (unchanged / modified / removed / added) | Impact |
|---|---|---|
| <license.path> / <license.extra_paths> | <status> | <license gate impact> |
| <files[].path> | <status> | <instruction/command impact> |

## Gate recheck

- **License:** PASS / FAIL / UNKNOWN (<evidence>)
- **Safety:** PASS / FAIL / UNKNOWN (<evidence>)
- **Capability:** PASS / FAIL / UNKNOWN (<evidence>)

## Required `tests/cases.md` reruns

- <case names affected by upstream changes, or "none">
```

## Standards and link contract

- [Agent Skills specification](https://agentskills.io/specification): required `name`/`description` and standard layout.
- [Codex skills](https://learn.chatgpt.com/docs/build-skills), [OpenAI skills](https://github.com/openai/skills), [Anthropic skill-creator](https://github.com/anthropics/skills/tree/main/skills/skill-creator), and [Codex source](https://github.com/openai/codex): reference ecosystems, not runtime dependencies.
- Keep core instructions host-neutral; vendor metadata stays outside standard frontmatter. Some validators differ from the spec (e.g., rejecting optional `compatibility` keys)—do not present one validator's quirk as a standard rule.
- Local Markdown links resolve relative to the containing file and must stay within the skill root. For storage, invocation, and creator fallback, read [host capabilities](host-compatibility.md).
