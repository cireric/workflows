---
name: decision-analysis
description: >
  Recommend what to do under real constraints, including when asked to decide
  from existing research reports (根据调研报告做决策、选型、是否值得迁移、采购、上线取舍).
  Use for adopt or stay, build or buy, pilot or commit, even when phrased as
  “research whether we should”. Skip report summaries, neutral comparisons,
  fact-finding alone, code-level implementation/refactoring choices, postmortems,
  and implementation of a decision already made.
---

# Decision analysis

Start with the evidence already available. Give the user a recommendation they can challenge: **what to do now, why, and what would change your mind**.

## 1. Frame the choice

State the decision in one sentence: who needs to choose what, by when, and against which baseline? Include staying put or deferring where feasible, and account for the cost of waiting as well as switching.

- **Classify reversibility.** For a **two-way door** (cheap to reverse), prefer a bounded trial over heavy research. For a **one-way door** (costly or hard to reverse), require independent corroboration, a rollback path, or a split into a reversible pilot.
- **Separate hard requirements from preferences.** A failed hard requirement vetoes an option; preferences are trade-offs. Use the user's priorities, never an invented weighted score.
- **Drop sunk costs and avoid narrow framing.** Compare only future incremental value, opportunity cost, and full switching/exit cost (migration engineering, dual-run, ops/on-call, lock-in)—never justify continuing by past spend. When an obvious hybrid split or cheaper prerequisite avoids a false A-vs-B binary, include it without padding options.
- **Recover constraints before asking.** Pull constraints from the conversation and project material first. When only a subjective preference or private fact is missing, ask at most 1–2 decision-flipping questions—or give a concise conditional branch—rather than running a multi-round interview. Do not ask users to choose a research method. If no pending choice exists, answer the actual information request directly.

## 2. Identify what could reverse the choice

Turn the decision into the fewest questions that distinguish the options. For each, name the observation that would flip the action **before** searching, starting with the cheapest potential veto and then the largest uncertain trade-off.

Example: replace “How fast is B?” with “Can B meet our p99 target at peak load? If not, keep A regardless of savings. If unknown, test before switching.” When no threshold is supplied, derive a break-even point from known costs or show where different priorities change the choice.

**Show decisive math.** Whenever quantities drive the choice, write out the arithmetic, labeled assumptions, and exact break-even/reversal threshold using full switching cost—not just sticker-price gap.

## 3. Weigh existing reports first

Read the relevant sections of supplied reports, notes, and project records. Group findings by decision question, not by report, and compare baseline and contenders on identical criteria.

- **Separate observation from recommendation.** Check whether each report author's advice still holds under today's constraints, versions, and pricing tiers.
- **Resist sycophancy.** When the user expresses a lean, test contrary evidence to the same standard as supporting evidence. If a favored option fails a hard requirement, flag or veto it directly instead of hedging.
- **Reconcile conflicts and deduplicate.** Check dates, versions, tiers, populations, and methods before treating reports as contradictory. Trace shared citations so reposts count as one observation. Cite the report and section (or `file:line`) you actually read, and flag unverified underlying sources.

If existing material settles the choice—or scope is restricted to supplied material—skip Section 4 and go straight to the brief (giving a conditional verdict or deferral with named missing evidence when needed).

## 4. Fill only gaps that could change the action

Resolve small factual gaps directly. Invoke the `research` skill only if it is available, background delegation is authorized, and saving a research note fits the request; otherwise investigate within the permitted scope or mark the gap unresolved.

Pass `research` only the unanswered decision-flipping factual questions, applicable versions/tiers/conditions, established facts, and what would support or refute each option. Keep trade-offs and the recommendation here.

- **Distinguish external facts from local measurements.** Check contracts, specs, and pricing tiers in primary sources; for local properties (target-load p99, migration time, offline behavior), propose a bounded local test rather than substituting a public benchmark.
- **Stop when more evidence cannot change the action.** For costly or one-way commitments, independently corroborate the decisive premise before recommending commitment.

## 5. Deliver the decision brief

Lead with the action in the user's language. Scale length to the stakes: a low-risk two-way door can be 1–2 short paragraphs (recommendation + bounded trial + exit trigger). Reserve the full four-part structure below for meaningful or multi-report decisions. Default to an inline answer; when a saved file is requested or expected, write one Markdown file at the requested path, the project's research-notes location, or `reports/<decision-slug>.md`, keeping it separate from source reports.

1. **Recommendation** — choose, stay, pilot, or defer. State the binding constraint or trade-off and why the strongest alternative loses.
2. **Decision questions** — answer each once with supporting evidence, decisive math, and consequence. Mark unresolved ones explicitly; use a table only when it clarifies comparison.
3. **Case against** — give the strongest contrary evidence, whether it applies, and the specific threshold or condition that would reverse the recommendation.
4. **Next action** — if uncertainty matters, specify the smallest safe check, observable pass/fail criteria, and what to do in either case. Analysis never authorizes implementation, purchases, or deployment.

Before returning, trace every decisive statement back to a cited source or labeled assumption. Distinguish “do not commit yet” (unverified) from “cannot work” (falsified). Cut background that changes neither the choice nor the next action.

## Optional reference

Read [Decision traps and evidence checks](references/decision-traps.md) **only when** reconciling conflicting or vendor-heavy reports, checking hidden switching TCO, or auditing a costly irreversible commitment.
