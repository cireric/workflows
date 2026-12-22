# Algorithm and Experiment Traps

Consult this file when auditing a proposed algorithm, benchmark, or tuning iteration for failure modes LLMs routinely introduce.

## Deterministic design traps

### 1. Asymptotic worship at small `N` / hidden `O(N^2)` at large `N`
- **Signal:** Adding a trie, segment tree, or lock-free ring buffer when `N <= 500`, or nesting list scans / string concatenation / backtracking regexes in a loop when `N` can reach `10^5+`.
- **Why it fails:** Big-O hides constant factors and maintenance cost at small `N`, while hiding superlinear blowups under real growth at large `N`.
- **Countermeasure:** Anchor on target-scale `N` and growth headroom. Keep the stdlib linear/hash/sort baseline until it breaches or projects past the budget; check loop nesting and allocations on hot paths.

### 2. Average-case blindness and adversarial skew
- **Signal:** Relying on average bounds ("hash lookup is `O(1)`", "quicksort is `O(n log n)`", "balanced shards") without inspecting key distribution.
- **Why it fails:** Hot keys, all-equal items, pre-sorted inputs, collisions, or Zipfian skew turn nominal linear/log-linear paths into `p99` spikes, OOMs, or quadratic stalls.
- **Countermeasure:** Test degenerate and skewed inputs explicitly. Distinguish expected vs. worst-case bounds and define a deterministic fallback or cap for skew.

### 3. Missing invariants, tie-breaking, or silent boundary corruption
- **Signal:** Hand-waving boundary checks (`<=` vs. `<`), unspecified ordering on equal keys, silent float precision drift, or unguarded integer overflow.
- **Why it fails:** Outputs look plausible on happy-path samples while drifting nondeterministically, dropping boundary items, or looping on ties.
- **Countermeasure:** State invariants and tie-break rules before coding, handle empty/single/duplicate/missing inputs explicitly, and check against a brute-force reference oracle on small random cases.

### 4. Premature approximation or streaming
- **Signal:** Introducing Bloom filters, HyperLogLog, sampling, or lossy sketches before checking whether exact state fits in RAM at target `N`.
- **Why it fails:** Approximate structures trade debuggability, determinism, and error-bound tuning for memory savings the workload does not need.
- **Countermeasure:** Estimate exact state size first (`entries * bytes`). Use approximations only when exact state exceeds the real ceiling, and quantify acceptable error rate.

## Heuristic and evaluation traps

### 5. Hold-out contamination and overfitting to debug cases
- **Signal:** Writing rules after inspecting failures and reporting improved accuracy on those exact samples (or tuning thresholds until fixtures pass).
- **Why it fails:** Metrics measure memorization of known bugs rather than generalization; performance collapses on unseen or future traffic.
- **Countermeasure:** Freeze an untouched held-out or time-split eval set before tuning. Use debug cases only to form hypotheses; validate gains on the held-out split and an independent regression set.

### 6. Goodharting proxy metrics and symmetric cost illusion
- **Signal:** Optimizing overall accuracy, F1, or mean latency without checking class imbalance, `p99` tails, or the business cost ratio of FP vs. FN.
- **Why it fails:** Majority-class guesses score high accuracy on imbalanced data; convenient proxies erode the real goal when FP and FN carry asymmetric cost.
- **Countermeasure:** State the proxy's blind spot, track slice and tail metrics alongside aggregates, and weight FP vs. FN by real failure cost.

### 7. Confounded multi-variable ablations
- **Signal:** Bundling preprocessing cleanup, feature changes, and threshold retuning into one run, then attributing the gain to a single tweak.
- **Why it fails:** Positive and negative effects cancel silently, hiding which change helped, hurt, or merely added complexity.
- **Countermeasure:** Change one variable per comparison row against the same baseline, dataset, and seed; run ablations to isolate bundled changes.

### 8. Toy-data or missing-baseline benchmarks
- **Signal:** Claiming "`2x` faster" or "`92%` accurate" using synthetic uniform data, cold-vs-warm cache mismatch, or no baseline run in the same environment.
- **Why it fails:** Toy distributions miss real variance, skew, and I/O bottlenecks; raw numbers without a baseline are uninterpretable.
- **Countermeasure:** Benchmark alongside the current or dumb baseline on identical representative data with matching warmup and cache state. Label synthetic runs directional, not production proof.

### 9. Schema-trust blindness
- **Signal:** Writing rule logic directly against field docs, API specs, or SQL schemas without inspecting actual payload samples.
- **Why it fails:** Real data carries undeclared nulls, sentinel strings, unit mismatches, format drift, and stale fields that trigger silent default branches.
- **Countermeasure:** Run the 4-step real-data inspection before designing rules. Treat docs as hints; treat observed samples as ground state.
