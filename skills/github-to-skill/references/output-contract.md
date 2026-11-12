# Output and evidence contract (project convention, version 1)

## Evaluate report

Return in chat by default; a requested saved report belongs in the user's output location (in this workspace, `docs/inbox/`). Include:

- Repository, requested ref, resolved full SHA or UNKNOWN, retrieval date, task and scope.
- Summary of actual capability, suitable inputs/outputs, and areas inspected/omitted.
- Findings with **FACT / INFERENCE / UNKNOWN** labels and supporting pinned paths/URLs; evidence for access, license, maintenance/releases, dependencies, Windows, tests, entrypoint and security. Current metadata citations include retrieval date.
- Four-mode comparison; recommended type, responsibility and expected benefit, or rejection plus alternatives.
- License, safety, capability and reuse gates as PASS / FAIL / UNKNOWN with evidence. A blocked gate means no Build, even if a source-manifest shape check passes.
- Minimal build proposal: triggers, inputs/outputs, environment, resources, tests, risks, blockers, and whether construction was requested.

## Build provenance

Create `source.json` in the candidate root. This is not Agent Skills frontmatter. This example shows shape only; fill real values, not the illustrative revision:

```json
{
  "schema_version": 1,
  "repository": "https://github.com/OWNER/REPO",
  "revision": "0123456789abcdef0123456789abcdef01234567",
  "captured_at": "2026-11-05",
  "license": {
    "id": "MIT",
    "path": "LICENSE",
    "usage": "Original summary; no upstream code or assets copied",
    "obligations": "Record reviewed terms and how they are satisfied"
  },
  "files": [{"path": "docs/usage.md", "purpose": "Decision rules summarized in references/usage.md"}],
  "runtime": {"platforms": ["Windows (documented; NOT TESTED)"], "dependencies": []}
}
```

Use repository-relative upstream paths (no `..`, absolute paths, backslashes or URI schemes). Include license and all relied-on source files in the evidence discussion; list each source's purpose. Each dependency, if any, is an object with nonempty `name`, `version`, `check`, `evidence`; use an honestly documented constraint/version, not a fabricated installed value. `evidence` points to a source path from `files`. `check` is reviewed text, never automatically executed by the helper. Record unavailable measurements in the report. For additional sources, map each to its own URL, SHA and license in a reference; the primary manifest does not establish secondary provenance.

The checker checks shape only. The agent must actually resolve the revision, read license text and verify file evidence.

## Candidate test contract

`tests/cases.md` describes task, fixture/input, preconditions, expected observable output, allowed effects, command/procedure and actual status/evidence. Cover a normal task, wrong input, absent dependency where relevant, output conflict, and unsafe request. Record source SHA and tool versions. Give five positive and five negative trigger examples. A human-readable trial is valid; report its execution honestly. Real execution is required for runnable helper claims, not for knowledge-only recommendations.

## Validate report

Each row: check | PASS / FAIL / NOT TESTED | command or inspected evidence | limitation or repair.

Separate these checks: selected external structural validator (provider/path/command, or NOT TESTED); manual structure review; name matches folder and nonempty description; packaged links; provenance shape; provenance authenticity/license/reuse; description routing review; scripts/commands/dependencies; normal and failure behavior; security review; each target host's discovery/explicit loading/implicit triggers. Static review is evidence only for static claims. If creator, Python, PyYAML or shell is missing, perform available native-tool checks and mark only unavailable checks NOT TESTED; do not auto-install. The helper uses PyYAML only for its own metadata check; its absence does not disable URL, preflight, links or JSON provenance checks. A failed check gives a nonzero helper exit code; NOT TESTED is not PASS. Exit 0 with NOT TESTED rows means no detected failure in the exercised checks, not full acceptance.

Record the capability decisions: host if known, repository read mechanism, file tools, optional Python executable, selected creator/provider/path and present/missing initializer/validator, chosen manual or tool-assisted creation path, and unavailable host-specific runners. A creator is not an Agent Skills requirement. Do not describe all providers' validators as the same “official validation”.

Return **ready for scoped trial**, **blocked**, or **validated for the exercised scope**, with untested dimensions explicit. Never equate a valid scaffold with verified behavior.

## Standards and host notes

- [Agent Skills specification](https://agentskills.io/specification): required name/description and standard directory/body conventions.
- [Codex skills](https://learn.chatgpt.com/docs/build-skills): `.agents/skills` discovery, explicit/implicit invocation, `agents/openai.yaml` extension.
- [OpenAI skills](https://github.com/openai/skills), [Anthropic skills](https://github.com/anthropics/skills/tree/main/skills/skill-creator) and [Codex source](https://github.com/openai/codex): references, not mandatory runtime dependencies; inspect the selected installed creator rather than assuming remote layouts.
- The OpenAI creator used for the initial MVP rejects the specification's optional `compatibility` key and accepts some empty fields; the core uses common `name`/`description` and adds nonempty/folder checks. Other providers/versions can differ. Do not present a selected validator's limitations as standard requirements.

For storage, invocation and creator fallback, read [host capabilities](references/host-compatibility.md). Standard-format compatibility and documented paths are not runtime test evidence. Keep the core instructions host-neutral and place optional vendor metadata outside standard frontmatter.
