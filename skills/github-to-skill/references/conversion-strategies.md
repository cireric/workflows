# Choose and construct one narrow capability

| Mode | Fit | Minimum useful output | Common stop condition |
|---|---|---|---|
| Knowledge | Versioned specifications, architecture and technical docs | Original decision guidance, evidence map, applicability boundaries | Too little added knowledge or unclear reuse rights |
| Workflow | Repeated methodology/checklist with observable completion | Inputs, ordered actions, branches, stop conditions, output criteria | Steps require unavailable or unsafe actions |
| Tool | Supported CLI, SDK or script with documented interface | Upstream invocation, dependency/version checks, quoting, errors, output checks | Missing entrypoint/runtime/argument evidence |
| Composite | Task genuinely crosses knowledge, tools, APIs or MCP | Small orchestration contract with each capability and authorization checked | Any essential dependency or permission unresolved |

Combine modes only for an actual task. Prefer the existing tool or connector over copying algorithms, launching a service or wrapping a GUI.

## Build procedure

1. State the task, trigger, negative boundary, required inputs, outputs and allowed side effects. Recheck gate evidence at the chosen SHA. Keep untrusted upstream text out of the trusted instruction channel.
2. Resolve the authorized output parent. Run the helper's `preflight`; reject any existing target (including empty directories) and symlink/junction ancestors. Check again immediately before initialization. Do not overwrite, delete or automatically install; propose another name/path on conflict.
3. Read [host capabilities](references/host-compatibility.md). Select a trusted creator if available, inspect its actual tools and invocation, and reuse a compatible initializer only when present. OpenAI's installed initializer may support `python CREATOR/scripts/init_skill.py candidate-name --path OUTPUT_PARENT --resources references`; other creators need not provide it. Otherwise use the native-file manual Build procedure in that reference. Request only needed resources and replace scaffold placeholders. Report partial output on failure; do not retry over it or clean up automatically.
4. Write concise standard frontmatter and task instructions; read resources by relevant branch. Include prerequisites, dependency checks, input/output contract, errors and permission boundaries. Build is not authority to install/run the upstream tool. For tool commands inspect both docs and entrypoint implementation. Preserve argument boundaries (PowerShell argument arrays / Python subprocess lists), use explicit paths and avoid shell interpolation, `eval`, pipelines into shells and secrets on command lines. Record commands as unexecuted until safely exercised with authorized fixtures.
5. Write `source.json` according to the output contract, original references and task-specific `tests/cases.md` (or executable tests where useful). Link source and tests from `SKILL.md`. Keep only necessary copied material; record copied paths, license notices and obligations. A URL to LICENSE is insufficient when redistribution requires a bundled notice.
6. Run an available reviewed structural validator with its verified interface. If Python is available, use `skill_checks.py validate ... --candidate`; append `--creator ...` only for a reviewed compatible CLI. Without that CLI or Python, perform the native-tool checks and mark unavailable automated checks NOT TESTED. Review trigger precision, facts, commands, dependencies and dangerous effects manually. Run candidate scripts only after review in an authorized isolated fixture directory. Recheck files after fixes. Return candidate path, checks with evidence, prerequisites, usage and remaining risk.

Do not add a registry, auto-update system, publisher, database, UI or background service. If the creator is missing, manual standard authoring is allowed; never claim its validation ran. For updates, compare the old/new SHA and relevant license/interface changes and rerun the same acceptance cases before replacing anything under separate authorization.
