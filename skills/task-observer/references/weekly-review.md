# Comprehensive Review — Manual Trigger

Adapted from rebelytics/one-skill-to-rule-them-all (CC BY 4.0).

Cross-checks all OPEN observations against all skills, propagates cross-cutting
principles, and stages approved improvements safely under `.tob/skill-updates/`.
Triggered by the user via `/task-observer review`.

**CLI convention:** `TOB` = `python3 <skill-dir>/scripts/task_observer.py` (runtime dir resolves `TASK_OBSERVER_DIR` > `./.tob/` > `~/.tob/`).

## Approval Policy

**Interactive (user present):** always present observations grouped by skill
(number, title, confidence, one-sentence summary), flag judgment calls as
"needs your input", and wait for blanket or selective approval before editing.

**Escalate without applying** when:
1. The observation proposes a NEW skill (naming/scope/type/licence need the user).
2. It removes or substantially restructures existing content.
3. Its confidence is `low` (single unvalidated hunch — wait for recurrence).
4. It self-flags uncertainty, or two observations conflict.

## Steps

**Step 1 — archive and load.** Move previously resolved entries older than
`archive_after_days` out of the active log:

```bash
TOB archive
```

Then read active `log.md` (and `cross-cutting-principles.md` if present — optional). Enumerate all
`### Observation N:` headers and classify each entry's status. Treat missing,
blank, or non-`ACTIONED`/`DECLINED` statuses as OPEN. **Reconciliation guard:**
assert that header count equals classified entry count (cross-check with
`TOB status`). If there are no OPEN observations and no outstanding principles:
report "no open observations", run `TOB next-review`, and stop.

**Step 2 — inventory skills.** Run `TOB scope` first to get the configured
owned-skill allowlist (from `observed_skills` / `observed_skill_dirs`). If
unconfigured (`all skills`), enumerate user-owned custom skills from the repo's
`skills/`, `pi/skills/`, `dsh/skills/`, or `<available_skills>`. Only user-owned
custom skills can be updated; third-party/community skills outside scope are
skipped (or routed to a complementary `{skill}-extras` candidate / `learnings`).

**Step 3 — cross-check observations.** Evaluate every OPEN observation against
every relevant skill — not just the skill named in its header; Principles often
generalise. Present grouped findings and await user approval.

**Step 4 — cross-check principles (optional).** If `cross-cutting-principles.md`
exists, flag any skill that does not yet comply with an active principle. (In
small personal skill repos, repo-level `docs/agents/skill-contract.md` or
`AGENTS.md` may serve as the single source instead.)

**Step 5 — stage and apply.** For each skill with approved items:
1. Initialize a clean staging copy from the live skill directory:
   ```bash
   TOB stage init <skill-path>
   ```
   (Refuses to overwrite an existing same-day staged copy unless `--force` is
   explicitly passed.)
2. Edit ONLY the staged files under `.tob/skill-updates/{date}/{skill-name}/`.
   Integrate insights into the sections where they belong (never dump an
   observations list at the bottom); preserve structure, voice, and attribution.
   Follow `references/skill-authoring.md` for substantial changes.
3. Inspect the full recursive diff against the live skill:
   ```bash
   TOB stage diff <skill-path>
   ```

**Step 6 — pre-delivery validation gate.** Run the automated gate on every
staged skill before presenting:

```bash
TOB stage validate <skill-path>
```

The gate checks: (1) valid YAML frontmatter (`name` matches directory slug,
non-empty `description`); (2) every `references/`, `scripts/`, `assets/` path
cited in `SKILL.md` exists in the staged copy; (3) no leftover build/OS
artifacts (`__pycache__`, `.pyc`, `.DS_Store`). Fix any failure before delivery.

**Step 7 — mark resolved and prune.** For each applied or declined observation:

```bash
TOB mark --number N --new-status ACTIONED --reason "Staged for [skill-name] (review)"
```

Update the review timestamp and enforce the keep-two snapshot rule:

```bash
TOB next-review
TOB stage prune
```

**Step 8 — deliver and apply on sign-off.** Report each staged path and its diff summary. Only after explicit user approval, promote a validated staged copy back to live (auto-backs up live to `.backups/`):

```bash
TOB stage apply <skill-path>
```

Summary format:

```markdown
## Skill Review Complete — [date]

Staged skill updates ([N] observations, [N] principles applied):

- **[skill-name]** → `.tob/skill-updates/[date]/[skill-name]/` — [1-sentence summary]; observations #[N], #[N]

### Observations Actioned
- #[N]: [title]

### Skipped / Deferred (needs manual review or recurrence)
- #[N]: [reason]
```

## Constraints

- Never modify observation entries beyond their `**Status:**` field (always via `TOB mark`).
- Never create new skills during a review — list candidates for the user to initiate.
- Unsure how to integrate an observation → skip it and explain why in the summary.
- Never write directly to live skill files during review — always stage first, and run `TOB stage apply` only after explicit user sign-off.
- Optional: if sharing a multi-file skill externally, zip the validated staged directory into a `.skill` archive after passing `TOB stage validate`.
