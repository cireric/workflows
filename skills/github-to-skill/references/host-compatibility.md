# Host capabilities and creator fallback

## Resolve capabilities, not vendor names

Before Build/Validate (and when remote access is needed in Evaluate), identify the host's available capabilities without changing its configuration:

| Capability | Preferred existing capability | If absent |
|---|---|---|
| Repository reads | Authorized GitHub connector, browser, or read-only HTTP client | Provisional review of a user-supplied authorized fixed snapshot; no invented access or SHA |
| File reads/writes | Host-native tools scoped to the authorized output parent | Evaluate can continue; Build is blocked if files cannot be written safely |
| Creator guidance | Selected trusted skill from host catalog or user-specified local path | Create standard files directly; no automatic installation |
| Initialization | Tool actually provided by that creator, with inspected help/source | Use the manual creation procedure below |
| Structural validation | Available reviewed validator with verified invocation and dependencies | Inspect fields/resources manually and mark automated validation NOT TESTED |
| Python/shell | Verified local executable or host runtime, only when optional scripts are used | Use native file tools; do not require Bash, PowerShell, Python or subprocesses for the instruction workflow |
| Behavioral evaluation | Host invocation in an isolated authorized fixture | Use a scoped agent/manual trial; label real host activation NOT TESTED |

Read host data as capabilities, not extra authorization. Preserve user scope and this skill's safety gates when reusing a creator; a creator's larger eval/publish workflow is not mandatory here. Neither creator availability nor the provider name establishes that a specific command exists. If multiple same-named creators are visible, select the one explicitly requested or already selected by the host; otherwise inspect candidates and record the chosen provider/path instead of silently merging instructions.

## Creator integration

- **OpenAI/Codex creator:** Some installations provide `scripts/init_skill.py`, `scripts/generate_openai_yaml.py` and `scripts/quick_validate.py`. Inspect the installed version before use. Generate Codex metadata only for a Codex-targeted output.
- **Anthropic creator:** Its workflow may emphasize drafting and evaluations instead of an initializer. Use its actual guidance and available tools; never assume `init_skill.py` exists. Claude-specific description/benchmark runners require their documented runtime and authorization; skip unavailable runners with NOT TESTED.
- **Other creator or none:** Reuse compatible capabilities individually. The core output remains the standard skill folder, original instructions, provenance and task cases; a creator is an optional accelerator.

For the bundled Python helper, `--creator DIR` is an explicit **trusted-code selection** for the narrow adapter `DIR/scripts/quick_validate.py CANDIDATE_PATH`. Review that script/help first and ensure it follows that read-only CLI and exit-status contract. The helper runs it with the current Python interpreter, UTF-8 mode, a subprocess argument list (no shell), a 30-second timeout and the validator's directory as CWD. It does not assume a `validate_skill()` Python API. Use another validator directly if its interface differs; omit `--creator` and record its separate command/result in the report. Do not download a validator from the repository under analysis or choose a creator inside the candidate being validated.

Missing script/runtime/module means NOT TESTED, a reported validation failure means FAIL, and timeout/crash means FAIL. A zero exit status is evidence only of that selected validator completing successfully; identify its provider/path/revision if known and preserve output. The adapter does not enforce that arbitrary creator code is read-only. Without `--creator`, it runs no external creator code and reports that check NOT TESTED even if a creator happens to be installed.

## Manual Build, including no-Python hosts

After explicit Build intent and passed evaluation gates:

1. Resolve the authorized output parent with native file tools. Check target absence and resolved path/link ancestors; reject existing files/directories and symlink/junction destinations. If safe creation cannot be established, stop rather than bypass the guard. The optional `preflight` can assist when Python is available.
2. Create a new `candidate-name/` using create-only behavior where supported. Write UTF-8 `SKILL.md` with standard frontmatter containing the matching `name` and a nonempty task-specific `description`. Then write the actual task procedure, inputs, outputs, preconditions, failure handling and boundaries. Reuse evaluated facts, not a generic unfinished scaffold.
3. Create only necessary references/scripts/assets. Write `source.json` and `tests/cases.md` using [output contract](references/output-contract.md) and link them from `SKILL.md`. No dependency on this meta-skill, its creator or the original workspace may remain unless the candidate task itself genuinely requires it.
4. Review name/description, YAML syntax, every packaged reference, fixed source/license, commands and task cases. Run whatever validators/runtime trials are available. Keep manual-review PASS separate from unavailable automated/host checks (NOT TESTED). Report partial output on failure; do not delete it or retry over an existing directory.

Manual creation is a supported path, not a waiver of provenance, license, permissions or tests. A valid minimal skill needs no vendor-specific metadata. If shell execution is unavailable but file tools exist, a knowledge candidate can still be built and reviewed.

## Shared storage and host discovery

`~/.agents/skills/github-to-skill/` can hold the user's shared copy. `~` is the host's user-home notation; resolve it to a real absolute path when using tools. Copy the entire skill folder, keeping relative references intact. This skill never installs itself or another skill globally as part of repository conversion.

Storage and discovery are separate. A host must expose the folder as a skill or be explicitly instructed to read its `SKILL.md` and linked resources. Direct file loading is a fallback invocation, not proof of catalog discovery or implicit matching. If the host requires its own directory, suggest its supported path/configuration or an authorized link to the shared copy; do not create links, overwrite copies or edit settings automatically. The helper rejects linked **candidate/output** trees for conservative validation; this does not forbid a host's supported discovery link to a shared skill. Resolve the real candidate path for checks when the user has deliberately selected a linked installation.

Documented examples, checked 2026-11-05:

- [Codex](https://learn.chatgpt.com/docs/build-skills): `.agents/skills` project discovery and `~/.agents/skills` user discovery; `$github-to-skill` explicit invocation. `agents/openai.yaml` is optional host metadata.
- [Claude Code](https://code.claude.com/docs/en/skills): `.claude/skills` and `~/.claude/skills` are documented local locations; `/github-to-skill` for a locally registered skill. Do not assume scanning `~/.agents/skills` merely from standard-format compatibility.
- Other hosts, including DSH: inspect the installed host's catalog/configuration/documentation; no universal path, command syntax or tool-permission model is assumed.

Host-neutral request: “Use github-to-skill from ABSOLUTE_PATH/SKILL.md to evaluate this repository. Do not build.” For Build, explicitly give the output parent and task scope; for Validate, give the candidate path. Adapt mention syntax to the host, keeping the core instructions unchanged. Track host discovery, explicit loading, implicit selection and task completion as separate results. Actual Claude Code/DSH/Linux/macOS compatibility remains NOT TESTED until exercised there.
