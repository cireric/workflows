# Experiment and Data Checklist (Mode B)

Consult this file when designing or executing a Mode B heuristic, rule, or
data-driven algorithm experiment. Skip sections that do not apply to the task.

## 1. Real-data inspection (4-step sequence)

Run in order before writing rule logic or picking thresholds:

1. **Read raw samples.** Pull actual records from the real source rather than
   relying on schema docs or type definitions. Verify units, encoding, and
   nesting.
2. **Profile distributions.** Record count, min/max, key quantiles (`p50`, `p95`,
   `p99`), null/missing rate, cardinality, skew (top-k share), and time range.
3. **Hunt edge and malformed cases.** Explicitly search for empty strings, zero
   and negative values, sentinel defaults (`-1`, `"N/A"`, `1970-01-01`),
   duplicates, extreme outliers, and inconsistent formats.
4. **Verify field existence.** Confirm every field, key, or derived property the
   candidate algorithm expects is populated and meaningful in real samples.

**Self-check:** If observed data contradicts a design assumption, revise the
assumption—never filter or alter reality to rescue the hypothesis.

## 2. Hypothesis quality check

Use this template for every experiment iteration:

```text
In [scenario], changing [single variable] should shift [observable metric]
because [causal mechanism]; falsified if [specific counter-observation].
```

| Dimension | Good | Bad |
| --- | --- | --- |
| Specificity | Names slice, variable, and direction | "The threshold is probably off" |
| Falsifiability | Defines metric, threshold, and counter-observation | "Let's try tweaking it" |
| Causality | Explains the mechanism driving the change | "Raising this value should be better" |

## 3. Controlled ablation matrix

Every experiment table must enforce these rules:

- **Row 0 is the baseline** (current implementation or dumb single-rule baseline).
- **One variable per row** relative to its parent row; hold dataset, split,
  preprocessing, and random seed constant.
- **Dedicated `val` split vs. `frozen test`:** run iterative single-variable
  ablations and threshold selection on `val`; keep `frozen test` untouched for
  final Go/No-Go acceptance so selection noise does not leak into acceptance.
- **Computable, reproducible, baselined metrics:** state the exact formula or
  decision rule, confirm repeat runs match, and report deltas against Row 0.

Example layout:

| Run | Single change vs. parent | Eval split | Primary metric (Δ vs. R0) | Slice / tail check | FP / FN note | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| R0 | Baseline (current / dumb rule) | val | — | — | — | Experiment |
| R1 | Adjust `X` from `a` to `b` | val | ... | ... | ... | Experiment |

## 4. Ground truth, slices, and error bucketing

- **Ground truth status.** Use verified labels or user corrections as the source
  of truth. When none exist, explicitly label: *"No ground truth; evaluation
  relies on indirect proxy metrics"* and state what the proxy can miss.
- **Sample-size / minority-slice power.** Check how many positive or high-cost
  records actually sit in each split (e.g., 6% of 500 is ~30 positives, ~3.3 pp
  per case) so single-case noise is not mistaken for a real gain.
- **Slice and tail checks.** Report results on imbalanced classes, high-cost
  slices, and worst-case latency/memory tails—not only overall averages.
- **FP/FN root-cause buckets.** Classify sampled errors by underlying cause
  rather than counting them:
  - *Data quality:* missing, corrupted, stale, or mis-labeled input.
  - *Missing signal:* required discriminating feature is absent from the input.
  - *Threshold / boundary:* signal exists, cutoff sits in the wrong place.
  - *Model / assumption mismatch:* rule logic does not match real domain mechanics.

Weight prioritization by business cost (e.g., 1 critical FP may outweigh 20
minor FNs).

## 5. Regression guard and backtracking rule

- **Independent regression check.** Verify accepted changes on a separate
  regression set covering previously passing behaviors so fixing case A does not
  silently break case B.
- **Stop condition.** After 2–3 consecutive single-variable iterations with flat
  gains, oscillating FP/FN trade-offs, or regressions on key slices, stop tuning.
- **Backtrack anchor.** State the stop reason explicitly (*diminishing returns —
  problem framing or signal set may be incomplete*), then return to framing and
  real-data inspection anchored on the strongest passing ground-truth or
  reference-oracle test.
