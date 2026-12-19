---
name: task-observer
description: >
  Monitors task execution for skill improvement opportunities across any agent
  harness (pi, dsh, Claude Code, Codex, Cursor). Use during substantive
  multi-step tasks, post-task feedback/review discussions, or whenever the user
  invokes /task-observer (init, status, scan, scope, lookup <skill>, review) or
  mentions skill observations, observation logs, or skill improvements.
argument-hint: "[init|status|scan|scope|lookup <skill>|review]"
---

# Task Observer — Continuous Skill Improvement

**Adapted from [rebelytics/one-skill-to-rule-them-all](https://github.com/rebelytics/one-skill-to-rule-them-all)**
by Eoghan Henn / rebelytics.com (CC BY 4.0).

Capture skill friction during real work so skills evolve from evidence.

**CLI (`TOB`):** pure Python 3 stdlib, zero dependencies:
```bash
python3 <skill-dir>/scripts/task_observer.py <subcommand>
# In this repo: .venv/bin/python skills/task-observer/scripts/task_observer.py <subcommand>
```
**Runtime dir:** `TASK_OBSERVER_DIR` > `./.tob/` (if present) > `~/.tob/` (global default). Use `TOB init --local` for a project-only log or `TOB init --global` for a shared cross-repo log.

## Operating Modes (No Hook Required)

- **On-demand / Post-task (default, zero overhead):** invoke `/task-observer` after a task or on friction to log, and `/task-observer review` periodically.
- **Continuous mode (opt-in via `AGENTS.md` or host hook):** run `TOB init` + `TOB scan` at session start (offer overdue review in one line; never block user work), load relevant skills **before planning**, and run `TOB lookup --skill <name>` before applying a skill.

## Scope & Division of Labor

- **Observe L1–L3:** L1 skill file defects (ambiguous/missing/violated rules), L2 skill inter-op gaps, L3 missing workflow steps or new skill candidates.
- **Delegate L4–L5:** project-level pitfalls, agent habits, and tool quirks belong in `learnings`. When L3 overlaps, log the normative skill fix here and the experiential lesson in `learnings`.
- **Owned-skill allowlist:** configure `observed_skills` and/or `observed_skill_dirs` in `config.json` (e.g. `["skills", "pi/skills", "dsh/skills"]`) to ignore third-party skills under `~/.agents/skills/`. When set, `TOB append` rejects out-of-scope skills (`All skills` and `New skill candidate:*` remain exempt; `--force-scope` overrides only on user request).
- **Do NOT log:** one-off fixes that do not generalise, preferences already in a skill, pure tool bugs, or out-of-scope third-party skills.

## Reference Files (Load on Demand)

- `references/weekly-review.md` — review, approval, staging, `stage apply` promotion. Load for `/task-observer review`.
- `references/skill-authoring.md` — taxonomy, confidentiality layers, editing & staging rules. Load before creating or substantially editing a skill.
- `references/environments.md` — `pi`/`dsh`/multi-agent setup, optional hooks, migration. Load for setup questions.

## Core Loop

1. **Watch for signals:**
   - *New skill:* reusable multi-step workflow or recurring task structure.
   - *Improve skill:* rule violated (add structural check, not louder prose), user correction exposing missing edge case, better workflow, or cross-cutting principle.
   - *Simplify skill:* dead sections, unvalidated rules, or steps users consistently shortcut.
2. **Quality gate before logging:** assign `--confidence` (`high` = ≥2 tasks or broke explicit rule; `medium` = clear generalisable gap; `low` = tentative hunch, wait for recurrence). Skip purely session-local noise.
3. **Log silently & immediately:** never batch mentally; flush via CLI on deliverable or phase boundaries:
   ```bash
   TOB append \
     --session-context "task summary" \
     --skill "skill-name | All skills | New skill candidate: [name]" \
     --type internal --phase "area" --title "Short title" --confidence medium \
     --issue "What happened" --improvement "Concrete section/rule change" \
     --principle "Generalisable takeaway (strip private info if open-source)" \
     [--reference-file "path/to/context"]
   ```
   When citing an observation, use only its literal `### Observation N:` ID.
4. **Surface at end of session (log-and-defer):** present a concise grouped summary (one sentence + type/confidence per item) and state that items are logged for `/task-observer review`. Do NOT routinely ask "apply now vs later?" — edit in-session only if explicitly asked or if a skill is actively producing wrong output.
5. **Act safely:** small additive fixes may be staged directly; substantial changes/new skills require `references/skill-authoring.md`. Never edit live skills during review — always stage first (`TOB stage init <path>` → edit → `diff` → `validate`), and run `stage apply` only after explicit user sign-off.

## Commands & Quick Reference

| Invocation / Command | Purpose |
|---|---|
| `/task-observer init [--global\|--local]` | Initialize `~/.tob/` or `./.tob/` |
| `/task-observer status` / `scan` | Counts + review-due check / compact startup overview |
| `/task-observer scope` | List resolved owned-skill allowlist |
| `/task-observer lookup <skill>` | Show OPEN observations for `<skill>` + `All skills` |
| `/task-observer review` | Load `references/weekly-review.md` and run review |
| `/task-observer` | Capture observations from current session and summarize |
