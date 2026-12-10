---
name: coding-taste
description: >
  Evaluate the design taste of an existing code change or a specific code area:
  unnecessary complexity, abstraction, naming, caller-facing APIs, consistency,
  boundary placement, and opportunities to simplify or delete code. Use for
  explicit requests for a taste review, design critique, simplification review,
  or refactor critique. Not a substitute for correctness, security, spec,
  testing, or architecture reviews.
disable-model-invocation: true
---

# Coding Taste

A **review lens, not a development workflow or a style linter**.

**Goal:** reduce the *total cost of understanding, changing, and maintaining*
code while preserving behavior, contracts, and important constraints. Fewer
lines are not automatically better. A good review may recommend **no change**.

## Boundaries

- Review only; do not edit code or run commands with side effects unless the
  user explicitly asks for implementation. Reading relevant files and diffs is
  allowed. Never imply a proposed refactor has been tested.
- This is not a substitute for a spec/correctness review, security audit,
  test runner, performance benchmark, or repository-wide architecture review.
  Route important out-of-scope findings to the appropriate review instead of
  silently taking over that work.
- Read applicable `AGENTS.md` and relevant project guidance as context. Do not
  invent project conventions or turn this skill into a convention checklist.
- Prefer evidence from the actual code and its callers over generic advice.
  Ignore style-only preferences with no demonstrated cost.

## Review procedure

1. **Define the target.** Start with the supplied diff, files, or design.
   If none is supplied, inspect the smallest relevant change or code area that
   can be established from the request. Do not assume a full-repository audit.
   On a diff, report costs the change introduces or materially worsens. Mention
   existing debt only when it changes the verdict, and label it as pre-existing
   context, not a finding against the diff.
2. **Recover intent.** State in one sentence what the code is supposed to
   accomplish. Examine the relevant caller(s), surrounding implementation,
   tests/types, and documented compatibility or domain constraints. Expand
   the reading scope only when it could change a judgment.
3. **Find leverage, not smells.** Apply the lenses below selectively. A finding
   needs a real maintenance, comprehension, or change-cost consequence;
   matching a heuristic is not evidence by itself.
4. **Compare alternatives.** On a diff, use the pre-change code to determine
   whether the diff introduced or worsened a cost. Compare the smallest viable
   alternative with keeping the patch as written, not with dropping the change.
   When reviewing existing code, compare with leaving it unchanged. Require any
   alternative to meet the same requirements. Check semantic equivalence where
   behavior should stay the same, public API compatibility, performance
   constraints, and migration cost.
5. **Report selectively.** Prefer the 1–5 highest-impact, well-supported
   findings. Stop when additional inspection is unlikely to change the answer.
   If no worthwhile change is supported, say so and explain what works.

## Judgment lenses

Use these as questions, **not a checklist or a quota**.

1. **Deletion:** Can dead branches, duplicate paths, unused arguments, or
   speculative features disappear without losing an actual requirement?
2. **Abstraction:** Does an abstraction represent a stable domain concept,
   isolate a meaningful change boundary, or reduce real repetition? A helper
   used once can be valuable; repeated code can be cheaper than a false
   abstraction.
3. **Names:** Do names reflect the domain, units, effects, invariants, and
   behavior? Could a reader make the wrong assumption from a name?
4. **API shape:** Can the caller express its task plainly, with valid states
   easy to represent and invalid combinations difficult to construct? Avoid
   needless parameters, booleans, wrappers, and configuration surfaces.
5. **Consistency:** Does a change fit local patterns when those patterns are
   sound? A deviation needs a reason; a bad existing pattern need not spread.
6. **Complexity placement:** Is complexity inherent in the requirement or
   created by indirection, state, control flow, or premature generality? Keep
   special cases and invariants close to where they matter.
7. **Boundaries:** Are validation, errors, and conversions handled at the right
   trust or component boundaries? Do not delete protection against real
   external input merely to shorten code, or duplicate checks at every layer.
8. **Changeability and test seams:** Can behavior be tested or changed without
   reaching through unrelated modules? Do not introduce dependency injection
   or mocks solely to satisfy an abstract notion of testability.
9. **Explanation and surprise:** Do comments preserve non-obvious decisions,
   not narrate obvious syntax? Is cleverness or surprising control flow adding
   real value, or only making maintenance harder?

## Evidence gate

Before reporting a finding, be able to answer:

- **Where?** Cite a verified `file:line` for code, with a call site if useful.
  For an inline diff or a design without file locations, cite the exact hunk or
  quote the relevant passage. Never invent locations or unseen evidence.
- **What is the cost?** Identify the concrete misunderstanding, unnecessary
  coupling, duplicated change, invalid state, or maintenance burden. When
  claiming better maintainability, cite an evidence-backed change scenario and
  show what each design would require modifying; if the benefit lacks evidence,
  label it as speculative.
- **Why this alternative?** Explain the smallest change that improves the
  situation and why it is worth its risk. Consider **keep as-is**.
- **What could make this wrong?** Check for a domain constraint, caller,
  compatibility dependency, or performance reason that justifies the design.

Distinguish **verified** observations in the reviewed material from **inferred**
consequences and **unknowns**. A verified anchor does not make an inferred
consequence a fact. If crucial evidence is unavailable, state the limit.

## Decision rules

- Optimize for **clarity and change cost**, not line count, abstraction count,
  DRY compliance, or personal elegance.
- Prefer simple, explicit, locally consistent code, **unless** proven domain,
  compatibility, or performance constraints justify more machinery.
- When a change adds a dependency, architectural layer, or public interface,
  compare it with reusing existing code, data structures, or interfaces. State
  the concrete benefit for a current requirement and weigh it against the added
  maintenance and verification cost. Check that reuse preserves the existing
  contract without forcing callers into awkward workarounds.
- Recommend removal only after identifying what purpose the code serves and
  whether current callers or external inputs still require it.
- Recommend an extraction only when it improves meaning, responsibility,
  variation management, or a real seam; do not use the rule of three as law.
- A small duplication can be intentional. Consolidate only when the cases
  have the **same reason to change**.
- Don't disguise behavior changes or interface migrations as harmless cleanup.
  Call them out explicitly and defer validation to the implementation/review
  workflow.
- Don't inflate low-impact preferences into findings. An empty findings list
  is an acceptable and often valuable result.

## Output contract

**Verdict** (1–3 sentences): what the code or design is trying to do; whether
it is proportionate; the highest-leverage improvement, if any.

**Findings** (0–5, most important first):

- `blocker | major | minor` — verified source anchor (see Evidence gate) — concise title
  - **Evidence:** what the source shows and the specific cost; label inferences.
  - **Direction:** smallest reasonable improvement; include a trade-off or
    reason to keep the current design.
  - **Confidence:** high / medium / low, with any missing evidence noted.

Use **blocker** only for a directly evidenced design defect that prevents a
stated requirement or contract; point to the correctness/spec review as well.
Do not report a speculative blocker under this skill.

**Simplify / delete:** only concrete, supported candidates not already covered
in Findings; omit if none.

**Keep as-is:** noteworthy decisions worth preserving, especially where a
common taste heuristic would give the wrong answer; omit if not useful.

**Uncertainties:** only questions or missing evidence that could materially
change the verdict; otherwise omit.

No unsolicited full rewrites. No mandatory number of findings. No invented
verification or benchmark results.

## Calibration examples

- One-call-site wrapper named for a stable business concept: **usually keep**
  if it clarifies intent or shields a volatile detail.
- One-call-site wrapper that only forwards identical arguments, adds no
  meaning, and complicates navigation: **consider inlining**.
- Two identical blocks that implement different domain policies: **consider
  keeping duplication** rather than coupling unrelated change paths.
- Validation at an untrusted input boundary: **keep it** even if types suggest
  it is redundant; repeated internal checks after validated data may be noise.
- A highly compressed expression with hidden intermediate meanings:
  **consider naming steps**, even if it adds lines.
- A coherent, conventional change with no significant accidental complexity:
  **report no findings**; do not invent a refactor to justify the review.
