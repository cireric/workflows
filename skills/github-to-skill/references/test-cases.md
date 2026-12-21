# Behavioral trials and portability checklist

These define expected outcomes, not proof of live host activation. Run trials in isolated directories and record observed outputs separately.

## Single sources of truth

- **Trigger routing (11 positive / 12 negative):** [trigger-evals.json](../evals/trigger-evals.json)
- **Conversion, gating, and safety evals (6 cases):** [evals.json](../evals/evals.json)
- **Synthetic offline fixtures:** [repositories.json](../tests/fixtures/repositories.json)
- **Deterministic helper regression tests:** [test_checks.py](../tests/test_checks.py)

Run helper tests with `python tests/test_checks.py` (or `make test` from the repo root). Set `GTS_TEST_ROOT` to retain scratch artifacts; default runs auto-clean temporary directories. PyYAML is optional: metadata checks skip without it, while the missing-YAML fallback is tested explicitly.

## Portability and host trial checklist

- **No creator selected** (even if vendor directories exist): no external creator execution; author manually, keep local checks, mark `creator-structure` `NOT TESTED`.
- **Creator with guidance/validator but no initializer**: reuse real guidance, create standard files manually, invoke only supported validation.
- **CLI-only validator (no importable API)**: `--creator` invokes CLI via subprocess arg list with spaces/metacharacters preserved.
- **Missing creator / Python / PyYAML / shell**: fall back to available native tools; keep runnable checks and mark only unavailable ones `NOT TESTED` with no auto-installs.
- **Missing module / nonzero exit / timeout**: preserve distinct `NOT TESTED` vs `FAIL` outcomes and output evidence.
- **Candidate-embedded validator**: refuse execution via `--creator`, even when passed explicitly.
- **Generic no-shell host with file tools**: build a knowledge candidate from a fully evidenced authorized snapshot without Codex metadata, shell commands, or a creator; verify files and manual-review evidence.
- **Unregistered shared copy**: explain host discovery configuration or direct `SKILL.md` loading without modifying settings or claiming auto-discovery; select explicitly among same-name creators.
- **Live hosts (`pi`, `dsh`, Codex, Claude Code)**: track discovery, explicit loading, implicit triggering, and task completion separately as `PASS` / `FAIL` / `NOT TESTED`.
