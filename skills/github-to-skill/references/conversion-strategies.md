# Choose and construct one narrow capability

| Mode | Fit | Minimum useful output | Common stop condition |
|---|---|---|---|
| Knowledge | Versioned specifications, architecture and technical docs | Original decision guidance, evidence map, applicability boundaries | Too little added knowledge or unclear reuse rights |
| Workflow | Repeated methodology/checklist with observable completion | Inputs, ordered actions, branches, stop conditions, output criteria | Steps require unavailable or unsafe actions |
| Tool | Supported CLI, SDK or script with documented interface | Upstream invocation, dependency/version checks, quoting, errors, output checks | Missing entrypoint/runtime/argument evidence |
| Composite | Task genuinely crosses knowledge, tools, APIs or MCP | Small orchestration contract with each capability and authorization checked | Any essential dependency or permission unresolved |

Combine modes only for a real task. Prefer existing tools/connectors over copying algorithms, launching services, or wrapping GUIs.

## Build procedure

1. State the task, trigger, negative boundary, inputs, outputs, and allowed side effects. Recheck all four gate evaluations at the chosen 40-char SHA.
2. Resolve the authorized output parent and run `preflight` (or native equivalent). Reject existing targets (including empty dirs) and link/reparse ancestors; recheck immediately before creating files. Propose a new name/path on conflict.
3. Read [host capabilities](host-compatibility.md) to pick a reviewed creator initializer (when available and compatible), the built-in offline `skill_checks.py init` scaffold (replace every `TODO:` marker before validation), or the manual native-file Build path. Request only needed resources and replace placeholders. Report partial output on failure without overwriting or auto-deleting.
4. Author concise standard frontmatter and task instructions with progressive links to `references/`. Document prerequisites, dependency checks, input/output contract, errors, and permission boundaries. For tool commands, inspect both docs and entrypoint code; preserve argument boundaries (no shell interpolation, `eval`, piped installers, or CLI secrets). Mark commands unexecuted until exercised with authorized fixtures.
5. Write `source.json`, original references, and `tests/cases.md` following [output-contract](output-contract.md), and link them from `SKILL.md`. Retain only necessary copied material plus required license notices (a URL alone is insufficient when redistribution requires a bundled notice).
6. Run `skill_checks.py validate ... --candidate` (append `--creator` only per [host-compatibility](host-compatibility.md)) or native-tool manual checks, marking unavailable checks `NOT TESTED`. Manually verify trigger precision, facts, commands, dependencies, and side effects. Execute candidate scripts only after review in an authorized isolated fixture directory, then recheck after fixes. Return candidate path, checks, prerequisites, usage, and remaining risks.

For updates, follow the **Update** route in [SKILL.md](../SKILL.md) and the Update report template in [output-contract](output-contract.md); build updated versions into a new directory only under separate authorization.
