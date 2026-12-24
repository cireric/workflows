# Evaluation

Choose the smallest check that supports the claim. Higher levels add evidence; they do not replace earlier checks.

## 1. Structure — every change

Use the project's validator when available. Check metadata, directory identity, links, referenced resources and required capabilities. Look for stale assumptions about installed peers or host interfaces. For a wording-only correction with unchanged meaning, this may suffice. A parser passing says nothing about selection or task quality.

## 2. Behavior — new or changed instructions

Before running, record a realistic request, starting state, expected observable outcome and unacceptable effects. Use a disposable fixture for writes. Replace live publication or destructive actions with a safe simulation and state what it cannot prove.

- **Selection:** include a positive request and a close negative. Test discovery separately from explicit loading as described in [Trigger design](trigger-design.md).
- **Standalone:** supply normal inputs without optional skills. Inspect the result, not just a statement that the steps were followed.
- **Composition:** when collaboration matters, supply a plausible prior result. Check that the skill uses valid evidence, flags missing assumptions and stops before another actor's responsibilities. Try a downstream consumer with just the handoff.
- **Failure:** remove a required input or capability. Expect a specific limitation or a valid alternative, never a fabricated result.

For a pure review, inspect existing evidence or use a read-only walkthrough. Do not execute state-changing examples merely to verify them.

## 3. Comparison — high risk or claims of improvement

Compare a new skill with the same task without it, or a revision with its previous version. Keep the model, permissions, inputs, available peers and starting files comparable. Use independent contexts and reset fixtures between trials. Include a previously successful case and an unseen variant.

Before seeing results, fix the scoring and release rules:

- Define each metric's unit, numerator and denominator. Count missing, invalid and partial outputs explicitly. For example, measure missed amounts over all expected amount fields: invalid JSON misses every expected field on that invoice; a partial record misses only absent or empty fields. Track wrong and invented values separately.
- Set the minimum useful gain and acceptable regressions from failure costs and task requirements. If those trade-offs are unknown, report the evidence without inventing a release threshold.
- Preselect a repeat schedule shared by both versions. Report unique inputs separately from runs: repeating 20 inputs three times still tests 20 inputs. If only disagreements get retries, report those as diagnostics rather than pooling them into the primary rates.

Treat required behavior and authorization boundaries as pass/fail. Among passing results, compare useful properties such as omissions, rework, time or user preference. Prefer deterministic checks for objective outputs. For subjective work, define criteria first and hide variant labels from reviewers where feasible.

Report observations per case, including regressions. If isolation, execution or selection telemetry is unavailable, label the affected checks unverified. A walkthrough can expose an ambiguity but cannot establish a measured improvement. Revise the underlying rule, then rerun the failing case and its closest passing neighbor.
