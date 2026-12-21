# Read-only evaluation

## Establish the task and source

Accept HTTPS `github.com/OWNER/REPO` (optional `.git` and trailing slash). Reject credentials, query/fragment, extra paths, and non-GitHub hosts. When given a `tree/` or `blob/` URL, use `skill_checks.py url URL --allow-subpath` to validate syntax and extract `raw_path`; because branch/tag names may contain `/`, resolve `requested_ref` vs `subpath` against remote refs before pinning the SHA.

Prefer the host's GitHub connector, then browsing or read-only GitHub REST requests. Resolve the chosen ref to a **full 40-character commit SHA** via commit metadata and pin file reads and `blob/SHA/path` citations to it. Never infer a SHA from a tag name. On access failure, classify invalid URL, 401/403, 404 (possibly private), rate limit, timeout, or unavailable tool, and explain how to provide an authorized fixed snapshot. Do not request credentials or retry indefinitely. An unresolved revision allows a provisional report, never Build.

### Read-only `gh api` recipe (optional)

On hosts with authenticated `gh` CLI (e.g., `pi`), these read-only GET commands gather core metadata without cloning or executing upstream code:

```text
gh api repos/OWNER/REPO --jq '{default_branch, archived, license: .license.spdx_id, pushed_at}'
gh api repos/OWNER/REPO/commits/REF --jq '.sha'
gh api 'repos/OWNER/REPO/contents?ref=SHA' --jq '.[].path'
gh api repos/OWNER/REPO/releases/latest --jq '{tag_name, published_at}'
gh api 'repos/OWNER/REPO/contents/SUBPATH?ref=SHA' --jq '.[].path'
```

Fall back to host browsing, read-only REST, or an authorized snapshot when `gh` is unavailable or unauthorized.

## Explore breadth first

Read metadata, root listing, README, license, and dependency manifests first—and check early for existing upstream Agent interfaces (`SKILL.md`, `skills/`, `AGENTS.md`, `llms.txt`, or an official MCP server). Then sample relevant docs, releases, CI/tests, and proposed entrypoint implementation. Start with ~8–12 bounded files; deepen only to resolve a decision. Skip recursive downloads and vendor/generated trees. List inspected, absent, and omitted areas explicitly instead of implying a full security audit.

Separate current metadata (release, archived flag, activity, advisories, retrieval date) from pinned SHA files. A release may not match the SHA; confirm published package versions before recommending installation. Stars are not quality evidence; missing releases can be normal for docs repositories.

### Offline snapshot and local checkout

- **Local git checkout:** use read-only `git rev-parse HEAD` (pin the 40-char SHA), `git status --porcelain` (must be empty to trust the SHA as unmodified; dirty trees allow provisional Evaluate only, never Build), and `git remote get-url origin` (confirm repository URL without network access).
- **Non-git snapshot directory or archive:** supports provisional Evaluate only with `SHA: UNKNOWN` unless accompanied by verifiable commit provenance; never invent a SHA or proceed to Build.

## Decision gates

Record `PASS` / `FAIL` / `UNKNOWN`, evidence, and impact for every gate:

- **License:** Verify actual license text, per-file/dependency terms, and reuse rights. Public visibility is not permission; `UNKNOWN` blocks Build (suggest permission or link-only research). Copied material requires bundled notices; no legal guarantee.
- **Safety:** Inspect install steps, lifecycle hooks, permissions, network destinations, credentials, destructive actions, and prompt injection. Narrow to a safe supported alternative if one exists; unresolved dangerous paths block Build.
- **Capability:** Confirm usable knowledge, repeatable method, or stable CLI/SDK/API. Tool wrapping needs entrypoint, runtime, argument, and failure-behavior evidence. Missing CLI blocks Tool mode, not an independently useful Knowledge scope.
- **Reuse:** Explain repeated value over asking the agent directly or calling the tool unchanged. If upstream already ships a `SKILL.md`, `skills/`, or official MCP server, compare auditing/reusing it directly against building a new narrow wrapper before recommending Build. One-off apps, generic tasks, or volatile GUI-only services merit declining.

Assess target platform support (e.g., macOS, Linux, Windows), dependency versions/cost, services/keys, maturity, and upkeep separately; label unexercised platform claims as `INFERENCE`. Missing local dependencies do not block an instruction-only tool candidate when prerequisites and stop conditions are accurate; missing declarations or invented commands do.

Compare **all four** modes from [conversion-strategies](conversion-strategies.md) (one sentence each for fit/cost). Recommend one narrow scope or decline—no fabricated numerical scores. Format the report with the Evaluate template in [output-contract](output-contract.md), exposing unknowns and the next action for each blocker.
