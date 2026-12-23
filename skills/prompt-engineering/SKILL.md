---
name: prompt-engineering
description: >
  Design, rewrite, audit, and slim prompts for LLM executors (提示词工程、系统提示词设计、
  Agent/Skill/子代理指令编写、提示词审查与瘦身、消除补丁式禁令、上下文边界与护栏分层). Use when
  authoring or refining one-shot API/extraction templates, subagent briefs,
  multi-step agent system prompts, or SKILL.md/AGENTS.md instruction documents.
  Skip for human-facing prose (emails, PRDs, docs, marketing copy), evaluating
  or packaging a GitHub repository into a skill, general software code review
  or refactoring, and trivial one-off chat questions.
---

# Prompt Engineering

A prompt is an engineering interface for a specific LLM executor under finite
attention—never a wish list for an ideal human or an archive of past incident
bans. **Cutting bloat or keeping a clean prompt minimal is a valid outcome.**

## Choose your mode

- **Author / Rewrite mode:** build or rewrite a one-shot API prompt, subagent
  brief, agent system prompt, or instruction document.
- **Audit / Diagnose mode:** review or slim an existing prompt. Keep repo files
  read-only unless edits are requested; diagnose root causes (missing context,
  contradictions, misplaced guardrails, attention sprawl) before adding or
  rewriting lines.

## Five design and audit gates

### 1. Executor & context boundary (filter every line)
Before writing or editing any rule, identify the executor:
- **Capability & decay:** reasoning depth, context window, and whether it
  drops constraints over long multi-turn runs.
- **Runtime shape:** one-shot API call, tool-using agent, or isolated subagent.
- **Information state:** exact facts, schemas, paths, and prior decisions it
  actually receives.

Supply every fact, contract, and edge behavior the executor cannot see—never
assume it shares your conversation. Then **filter every line against this
executor**: drop instructions the model already obeys by default, cannot verify,
or will dilute attention on without changing behavior.

### 2. Principles over patches & abstraction boundary
Replace incident bans, named-ticket prohibitions, time-anchored patches, and
hardcoded condition combos with general rules plus *why* they hold so the
executor handles unseen cases. Prefer **positive target behavior** over bare
prohibitions that drag the forbidden pattern into focus; pair any necessary
hard prohibition with what to do instead.

Keep the two layers distinct:
- **Reusable rule layer** (system prompts, skills, general instructions): strip
  project, ticket, and case names; a rule must remain valid and clear in a
  different domain.
- **Task context layer** (subagent briefs, API prompts, repo constraints): keep
  exact paths, schemas, commands, and boundary examples concrete and
  unambiguous.

### 3. Guardrails matched to reversibility & failure cost
Place structure where failure hurts most, not everywhere:
- **Reversible, high-strength steps** (drafting, formatting, routine edits,
  local refactors): stay principle-driven—state the goal and a checkable
  completion criterion, and drop ceremonial checklists.
- **Irreversible or high-cost gates** (framing/discovery, destructive writes
  or deletes, schema/history mutations, skipping verification, final delivery):
  enforce hard invariants, pre-action checkpoints, and observable evidence bars
  (e.g., command output, not "looks right").

### 4. Information hierarchy & single source of truth
Front-load the highest-leverage constraints and checkable completion criteria
so attention hits them first. Group related rules and exceptions together. Keep
each operational rule in **one authoritative place**—intent-level summaries
elsewhere point to it instead of copying it. Resolve priority explicitly when
two goals can collide, and disclose branch-only detail behind crisp pointers
(listing distinct triggering conditions) rather than inline bloat.

### 5. Failure-driven verification
Stress-test the draft against concrete failure modes before finalizing:
- **Context gaps:** could an isolated executor run this without guessing paths,
  scope, or permissions?
- **Contradictions:** can two rules demand opposite actions on the same input?
- **Edge & malformed inputs:** is behavior defined for absent vs. `null` vs.
  empty vs. out-of-scope input?
- **No-op & sprawl check:** if deleting a sentence or persona/CoT block would
  not hurt behavior, cut it.

## Proportional output

Respond in the user's language in plain prose. Never surface internal labels
such as `Gate 1–5`, `Mode A/B`, `ABSTRACTION FIRST`, `ADR`, or `MISSION`.
Respect output boundaries: when asked to audit or draft a prompt, return the
analysis or prompt text without editing unrelated files or inventing extra
downstream artifacts.

- **Short API prompt / clean draft:** state the verdict concisely (keeping it
  as-is with a surgical fix is a complete answer), name the concrete boundary
  gap or bloat avoided, and show the minimal diff or updated prompt.
- **Complex agent, subagent, or instruction-doc audit:** lead with the verdict,
  list prioritized root causes (contradictions, irreversible gaps, context
  leaks, patch bloat, reversible ceremony), explain what to cut or move, and
  provide a slimmed rewrite only when requested or clearly helpful.

## Optional references

Most tasks need no reference file. Read **at most one**, and only when the
specific situation applies:

- Diagnosing noisy, contradictory, bloated, or context-blind prompts ->
  [Prompt anti-patterns](references/prompt-anti-patterns.md)
- Designing or auditing multi-step agents, decay-prone models, `SKILL.md`, or
  `AGENTS.md` -> [Agent prompt patterns](references/agent-prompt-patterns.md)
