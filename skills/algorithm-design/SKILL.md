---
name: algorithm-design
description: >
  Methodology for algorithm and data-structure design under real constraints and
  for rigorous offline experiments, baselines, and heuristic tuning (算法设计、数据结构选型、
  复杂度与最坏情况分析、基准测试与对照实验、规则/阈值调优、误分类归因). Use when choosing or
  designing algorithms/data structures under scale, latency, or memory limits,
  inspecting real data before building rules, designing verification experiments
  or benchmarks, or iterating on scoring, ranking, matching, dedup, or anomaly
  heuristics. Skip for module decomposition, interfaces, or abstraction
  refactoring (use coding-taste), vendor/stack adoption decisions (use
  decision-analysis), obvious local bug fixes, and straightforward stdlib use.
---

# Algorithm Design

Design from problem constraints and real inputs, never from textbook habit or
cleverness. A candidate algorithm must beat a simple baseline at target scale,
survive worst-case inputs, and declare what observation would invalidate it.
**Keeping a simpler algorithm is a valid outcome.**

## Choose your mode

- **Mode A — Deterministic Algorithm & Data Structure Design** (exact computation,
  indexing, caching, scheduling, graph/tree/string/parsing, streaming state).
- **Mode B — Heuristic, Rule, or Data-Driven Tuning** (thresholds, scoring,
  ranking, matching, classification, deduplication, anomaly detection).
- **Hybrid:** apply Mode A to the structural core and Mode B to the scoring or
  decision logic.

## Frame constraints first

Run this short gate before choosing an algorithm or writing rules:

1. **Contract and failure cost.** Define inputs, outputs, invariants, and what
   happens on wrong or missing output (hard error vs. graceful degradation;
   asymmetric FP vs. FN business cost).
2. **Scale and resource envelope.** Bound order-of-magnitude `N`, growth rate,
   read/write ratio, tail latency (`p99`), and memory ceiling. Challenge
   unexamined constraints (e.g., is "`O(1)`" or "exact" a real requirement or a
   modeling habit?).
3. **Dumb baseline first.** Name the simplest complete baseline (linear scan,
   stdlib sort/hash, single-threshold rule, or current implementation). Added
   complexity must earn measurable benefit at target scale.

## Mode A — Deterministic design protocol

1. **Core invariant and real cost.** State the invariant the algorithm preserves,
   worst-case and amortized time/space complexity, and constant-factor/memory
   reality at target `N` (cache locality, allocation overhead, recursion depth).
2. **Attack worst-case and degenerate inputs.** Check empty, single-item,
   all-equal, pre-sorted/reverse-sorted, adversarial skew/hot keys, duplicate
   keys, missing/malformed fields, and integer/float overflow or precision loss.
   Define deterministic tie-breaking and explicit degradation behavior.
3. **Specify breaking verification.** Pair boundary unit tests with an invariant
   or reference-oracle property check (e.g., comparing against a brute-force
   oracle on small random inputs). Benchmark on representative target-scale data
   before claiming a speedup.

## Mode B — Heuristic and experiment protocol

1. **Inspect real data before writing rules.** Follow four steps in order:
   read raw samples -> profile distributions (quantiles, nulls, skew, outliers)
   -> hunt edge and malformed cases -> verify every referenced field/structure
   exists in real samples. When data contradicts an assumption, revise the
   assumption—never massage the data.
2. **Lock a leak-free baseline and 3-way split.** When iterating, separate
   `dev` (inspect errors, form hypotheses), `val` (single-variable ablations,
   threshold choice), and a `frozen test` split (touched once for Go/No-Go;
   time-split when order or drift matters). State whether ground truth exists;
   if using a proxy metric, name the blind spot where it diverges from the goal.
3. **Form falsifiable hypotheses and run single-variable ablations.** Write each
   hypothesis as: `In [scenario], changing [single variable] shifts [metric]
   via [mechanism], falsified if [observation]`. Evaluate baseline and
   candidates on the identical `val` split and preprocessing—one variable per
   row, keeping the `frozen test` split untouched until final acceptance.
4. **Diagnose FP and FN root causes.** Group false positives and false negatives
   by failure bucket weighted by asymmetric cost, not just total counts. Check
   slice and tail regressions and run independent regression tests before
   accepting a change.
5. **Stop or backtrack on diminishing returns.** After 2–3 flat or oscillating
   iterations, halt parameter tweaking and return to problem framing and data
   inspection—anchored on the strongest passing ground-truth or oracle test.

## Evidence hierarchy and claim discipline

Strongest to weakest: **reproduced benchmark or oracle test > complexity or
invariant proof & static analysis > code inspection > docs or papers >
unverified hypothesis**. Higher-weight evidence overrides lower-weight;
investigate same-weight conflicts. Label toy runs, synthetic inputs, and
theoretical bounds plainly—never present them as production proof.

## Proportional output

Write in plain engineering language in the user's language; describe evidence
concretely (e.g., "18-row dev sample", "static code check", "unmeasured")
rather than surfacing internal protocol labels (`Mode A/B`, `Tier`/`Level`
numbers).

Match length to stakes: for a small-`N` choice or an explicit request for a
concise answer, reply in 1–2 tight paragraphs or a short checklist (verdict,
deciding constraint/edge cases, verification, reversal condition)—skip
multi-section boilerplate and avoid repeating edge cases across sections.
Reserve full tables for complex or high-stakes designs/audits:

- **Design recommendation:** chosen algorithm, why the simple baseline fails
  (or wins) at target `N`, invariant and worst-case/degradation behavior,
  verification plan, and invalidation condition.
- **Experiment / tuning report:** hypothesis, real-data findings, baseline vs.
  candidate table (`val` metrics, slice/tail, cost note), FP/FN root causes,
  evidence source (noting missing ground truth), and next single-variable step
  or stop decision.

## Optional references

Read **at most one** unless the task spans both failure review and Mode B
execution:

- Unsure whether a design, metric, or benchmark hides a classic failure mode ->
  [Algorithm and experiment traps](references/algorithm-traps.md)
- Running Mode B data inspection, ablation matrix design, error bucketing, or
  iteration backtracking ->
  [Experiment and data checklist](references/experiment-checklist.md)
