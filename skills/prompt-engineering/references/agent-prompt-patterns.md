# Agent Prompt & Instruction-Doc Patterns

Consult this file only when designing or auditing multi-step agents,
long-session decay-prone models, `SKILL.md` skills, or `AGENTS.md` files.

## 1. Hybrid architecture matched to model reliability
- **Strong low-decay models:** rely on a thin principle layer (clear goal,
  constraints, completion standard) and let the model plan reversible tactics.
- **Mid-tier or decay-prone models:** keep planning/goals principle-driven, but
  pair them with compact protocol checkpoints at high-risk phase transitions.
- **Avoid both extremes:** pure principles fail silently when a model drops
  constraints after several turns; pure rigid scripts waste capable models'
  planning judgment and create rubber-stamping fatigue.

## 2. Reversibility-based guardrail placement
Place friction strictly according to **failure reversibility and blast radius**:

| Phase / Action | Reversibility | Prompt strength |
| --- | --- | --- |
| Drafting, formatting, local refactors | Reversible | Goal + checkable criterion (no heavy form) |
| Problem framing / discovery scope | Irreversible (propagates downstream) | Explicit gap declaration & scope boundary |
| Destructive edits, deletes, DB/history ops | Irreversible / high blast radius | Hard invariants + explicit pre-action checkpoint |
| Verification & final delivery | Irreversible once shipped | Observable execution evidence (reading code ≠ passing) |

Keep hard invariants short and unambiguous (e.g., never delete failing tests,
weaken linters to hide new errors, or fabricate command output). Do not bury
hard invariants inside long narrative paragraphs.

## 3. Long-session decay defense & anti-rubber-stamping
- **Restate only what decays:** At major phase boundaries (before destructive
  execution or final sign-off), re-anchor the 3–5 non-negotiable constraints
  in a compact block—never repeat the full manual every turn.
- **Make skipping observable:** Prefer structured fields tied to real evidence
  (e.g., *confirmed facts / open gaps / exact command + exit status*) over
  yes/no self-checklists, which models reflexively tick without doing the work.
- **Bound retries and distinguish failure types:** Cap consecutive failures
  (e.g., 2–3 attempts) and separate *misunderstood requirement* (re-read request
  and re-check facts) from *implementation mistake* (change approach in place).
- **Hide post-completion temptation when needed:** When a later step causes an
  agent to rush an earlier verification step, split them across a real context
  boundary (separate turn or subagent) rather than merely bolding "do not skip."

## 4. Context load & progressive disclosure (`SKILL.md` / `AGENTS.md`)
Always-loaded material spends attention on **every** turn whether or not it
applies:
- **Context pointers:** front-load the leading trigger concept, list one crisp
  trigger per distinct branch, and cut identity already stated in the body.
  Include `Skip for` exclusions whenever neighboring tools or skills overlap.
- **Information ladder:**
  1. Ordered steps and universal invariants live inline in the main file.
  2. Flat rules consulted on most runs live inline as peer sections.
  3. Branch-only checklists, examples, and domain tables move into
     `references/` behind an explicit condition ("Read at most one, only when...").
- **Single source of truth:** keep operational detail in one file; elsewhere,
  write a one-line intent summary pointing to it. Do not duplicate environment
  facts already easy to inspect (`package.json`, directory tree, `--help`).
- **Co-location:** keep a rule, its rationale, and its exceptions under one
  heading so reading one brings its neighbors with it.
