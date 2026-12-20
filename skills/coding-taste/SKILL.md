---
name: coding-taste
description: >
  Design-taste discipline for building, refactoring, and reviewing code. Use
  when introducing a new abstraction, interface, data model, or config option,
  when comparing competing designs, or when reviewing a diff or existing code
  for simplification, over-engineering, or boundary defects—even if the user
  does not mention "taste". Skip for trivial one-line edits, pure formatting,
  or straightforward bug fixes with an obvious local cause.
---

# Coding Taste

Good code exposes the problem's real constraints and puts each policy in one
clear owner. Judge designs by the total cost of reading, modifying, and
preserving invariants—not by line count or abstraction elegance. **Keeping the
current design is a valid outcome.**

## Choose your mode

- **Build / Refactor mode** (implementing features, changing APIs, or
  refactoring): Apply the **Build Gate** before adding a layer, class,
  configuration knob, or helper split.
- **Review / Comparison mode** (reviewing a diff, evaluating cleanup, or
  comparing options): Keep repository files read-only unless implementation is
  requested; gather caller and contract evidence before judging.

## Build Gate (when writing or changing code)

LLMs default toward premature frameworks, duplicated defensive checks, and
fragmented helpers. Run these five checks before committing to a structure:

1. **Smallest complete baseline first.** Build the simplest complete solution
   that satisfies *today's* contract and edge cases. Defer registries,
   strategy/factory hierarchies, plugin hooks, and runtime config knobs until a
   second real consumer exists—especially when a speculative future format or
   backend may need a different I/O contract (e.g., streaming text vs. binary
   batch).
2. **Single authoritative boundary.** Validate inputs and invariants once at
   the real entry or construction boundary, then catch and translate errors at
   outer edges (CLI/HTTP) instead of duplicating validation rules across layers.
   Preserve meaningful distinctions between absent, empty, and failed rather
   than silently collapsing them into defaults (`or []`, `return None`).
3. **Narrow, unambiguous interfaces.** Use keyword-only parameters for optional
   bounds or flags that would be ambiguous positionally. Keep fixed business
   rules fixed instead of adding unused toggle parameters. Hide internal
   unvalidated helpers (nested functions or private scope) so callers cannot
   bypass validation guards.
4. **Explicit data flow over shared mutable bags.** Extract a helper only when
   its signature lets readers *forget* its internals via explicit inputs and
   return values. Keep a cohesive linear flow inline rather than splitting it
   into `step(ctx) -> None` helpers communicating through hidden mutations.
5. **Policy ownership over surface similarity.** Deduplicate only when two
   sites must obey the *same* policy owner. Leave coincidentally identical
   thresholds or formulas independent when different teams or policies can
   change them separately.

## Review and comparison protocol

1. **Verify the deciding fact before recommending a change.** Before proposing
   deletion, consolidation, or a signature change, inspect callers, alternate
   construction or deserialization paths, docstrings/contracts, and tests.
   Immutability (`frozen=True`) or type annotations do not prove every instance
   passed through a single parser. When a deciding fact is outside the codebase
   (external callers, wire format, retry/DLQ semantics), surface it explicitly
   and prefer a low-risk default over pushing a breaking refactor.
2. **Attribute costs strictly.**
   - *Diffs:* Judge only costs introduced or worsened by the change. A semantic
     or contract regression (such as breaking batch atomicity) is a `blocker`
     and should also be flagged for correctness/test verification. Mention
     relevant pre-existing bugs or debt only as brief, clearly labeled
     non-blocking context—and verify concrete edge-case behavior if you cite it.
   - *Existing code / proposals:* Compare the smallest concrete improvement
     against leaving the code alone, holding required behavior constant.
3. **Name the reversal condition.** For each key choice or "keep as-is"
   verdict, state the concrete fact or requirement change that would flip the
   decision.

## Proportional output

Match length and ceremony to the target's complexity—do not wrap a small diff
or clean file in repetitive audit-form boilerplate. Verify exact `file:line`
numbers against the file before citing them.

- **Review:** Lead with the verdict. Give 0–5 prioritized findings (`blocker`,
  `major`, `minor`). Zero findings is a complete answer when nothing earns a
  change—briefly explain what to preserve and why. When recommending a concrete
  alternative, a short, focused code sketch (5–20 lines) is welcome to make the
  direction immediately actionable; never edit files unasked or imply a sketch
  was tested.
- **Comparison / Build rationale:** State the chosen design, the concrete cost
  avoided over the main alternative, and the condition that would reverse the
  choice.

## Optional references

Most tasks need no reference file at all. Read **at most one**, and only when
the specific situation applies:

- Unsure whether a planned abstraction, parameter, or helper split is typical
  LLM over-engineering → [LLM anti-patterns](references/llm-anti-patterns.md)
- Two sensible design heuristics directly conflict (e.g., DRY vs. boundary
  validation, long function vs. extraction) → [Calibration cases](references/calibration.md)
