# Multi-Agent Setup, Activation Tiers, and Environment Guide

Adapted from rebelytics/one-skill-to-rule-them-all (CC BY 4.0), adapted for
cross-harness use (`pi`, `dsh`, Claude Code, Codex, Cursor, etc.).

Load this file for setup, mounting, activation, compaction, or migration questions.

## Is a Hook Required?

**No.** `task-observer` is a universal, self-contained skill built on Markdown
protocols and pure Python 3 standard-library scripts (`scripts/task_observer.py`).
Hooks are **optional** enhancers for automatic session-start activation — not a
prerequisite.

Choose an activation tier knowingly based on your preferred overhead vs recall:

| Tier | Mechanism | Overhead | Reliability | Best For |
|---|---|---|---|---|
| **Tier 0 (Default)** | Explicit `/task-observer` at task end or on friction; `/task-observer review` weekly | Zero idle cost | 100% deterministic when invoked | Most users; matches `learnings` lightweight model |
| **Tier 1 (Portable)** | 2-line instruction in `AGENTS.md` (or `AGENTS-pi.md` / `AGENTS-dsh.md`) | Low (read at start) | Probabilistic (model decision) | Users wanting continuous observation without host plugins |
| **Tier 2 (Host Hook)** | Optional `pi` extension, `dsh` Cordis plugin, or Claude Code `SessionStart` hook | Low–Medium | Structural reminder (still model-acted) | Power users managing a large skill library daily |

**Anti-pattern:** never chain `task-observer` activation through another skill;
if the parent skill is skipped, observation silently stops.

## Universal `AGENTS.md` Snippet (Tier 1)

Works across `pi`, `dsh`, Claude Code, Codex, and Cursor:

```markdown
## Task Observer (optional continuous mode)

- For substantive multi-step tasks, load `task-observer` (`init` + `scan`) before planning.
- Before using any skill, run `task_observer.py lookup --skill <name>` and apply relevant OPEN insights.
```

## Harness-Specific Notes

### `pi` Coding Agent

- **Mount:** symlink this skill directory into your `pi` skills root (never copy,
  so the repo stays the single source of truth):
  ```bash
  ln -sfn "$(pwd)/skills/task-observer" ~/.pi/agent/skills/task-observer
  ```
- **Trigger:** invoke directly in chat (`/skill:task-observer` or `/task-observer`)
  or add the Tier 1 snippet to `pi/AGENTS-pi.md`.
- **Optional `pi` extension (Tier 2):** if you build a `pi` extension to remind
  the model, contribute a **static** prompt line at session start rather than
  mutating the system message mid-session, so `pi-prefix-cache` prefix caching
  remains intact.

### `dsh` (DeepSeek Harness)

- **Mount:** symlink into `~/.dsh/skills/`:
  ```bash
  ln -sfn "$(pwd)/skills/task-observer" ~/.dsh/skills/task-observer
  ```
- **Trigger:** invoke directly or add the Tier 1 snippet to `dsh/AGENTS-dsh.md`.
- **Optional `dsh` plugin (Tier 2):** a Cordis plugin can contribute a static
  reminder via `ctx.systemPrompt.section` (e.g. `tob:reminder`) or a gentle
  end-of-turn prompt via `ctx.on('agent/turn-stopping')` when substantial tool
  calls occurred. Keep it opt-in so short tasks stay uncluttered.

### Other Harnesses (Claude Code / Cursor / Codex / OpenCode)

- **Claude Code:** symlink to `~/.claude/skills/task-observer`; optionally add
  a `SessionStart` hook in `.claude/settings.json` running
  `python3 <skill-dir>/scripts/task_observer.py scan`.
- **Cursor / Codex:** point workspace rules (`AGENTS.md` / `.cursor/rules/`) to
  the Tier 1 snippet above.
- **OpenCode:** works via standard skill discovery + `AGENTS.md` or a
  `session.created` plugin injecting a silent reminder.

## Portable Script Execution & Runtime Directory

- **Zero dependencies:** `scripts/task_observer.py` uses only the Python 3
  standard library (`json`, `os`, `re`, `shutil`, `difflib`, `tempfile`,
  `argparse`). Any Python 3.10+ interpreter works — no `.venv` or `filelock`
  installation is required when used in other repositories.
- **Runtime directory (`.tob/`):** resolves in 3 tiers — `TASK_OBSERVER_DIR`
  env var > project-local `./.tob/` (if present) > global `~/.tob/` (default).
  Sharing `~/.tob/` across repos lets personal skills accumulate observations
  from every project in one backlog; run `init --local` when a repo needs an
  isolated log. Add `.tob/` to `.gitignore` if using local mode.
- **Custom location:** set `TASK_OBSERVER_DIR=/path/to/dir` (or edit
  `.tob/config.json`) to share one observation backlog across multiple repos.
- **Pinning observation to owned skills:** set `observed_skill_dirs` (e.g.
  `["~/Project/tests/cireric-workflows/skills", "~/Project/tests/cireric-workflows/pi/skills", "~/Project/tests/cireric-workflows/dsh/skills"]`)
  and/or `observed_skills` in `.tob/config.json` so community skills in
  `~/.agents/skills/` are automatically excluded from logging and review.

## Compaction Behavior

When context compacts mid-task:
- In Tier 1/2 setups, re-run `task_observer.py scan` to restore compact awareness
  of OPEN items and active principles without reloading the entire `log.md`.
- Observations appended before and after compaction continue monotonically via
  `.tob/counter.txt`.

## Known Limitations

- **Activation in continuous mode is probabilistic:** even with `AGENTS.md` or a
  reminder hook, invoking a skill remains a model decision. Use explicit
  `/task-observer` at task end when 100% capture matters.
- **No built-in scheduler:** reviews are surfaced by `status` / `scan` when
  `review_interval_days` is exceeded, and executed when the user runs
  `/task-observer review`.
- **Writable live skill files:** local harnesses can write to skill directories;
  never edit live skills directly during review — enforce safety via
  `stage init` → edit staged copy → `stage diff` → `stage validate` →
  (after sign-off) `stage apply`.

## Migrating from Legacy `.omo/skill-observations/`

If a project has an older log under `.omo/skill-observations/`:

```bash
python3 <skill-dir>/scripts/task_observer.py init
cp .omo/skill-observations/log.md .tob/log.md
[ -f .omo/cross-cutting-principles.md ] && cp .omo/cross-cutting-principles.md .tob/cross-cutting-principles.md
[ -f .omo/skill-observations/last-review-date.txt ] && cp .omo/skill-observations/last-review-date.txt .tob/last-review-date.txt
```

Next `append` automatically scans `log.md` and `archive/` so numbering continues
without collisions.

## Upstream Reference

- Original upstream: https://github.com/rebelytics/one-skill-to-rule-them-all
- Upstream USER-GUIDE: https://github.com/rebelytics/one-skill-to-rule-them-all/blob/main/USER-GUIDE.md
