# Calibration: Same Surface, Opposite Verdict

Consult this file only when two reasonable heuristics pull in opposite
directions. Hold the surface pattern fixed and look for the deciding fact in
the actual code or requirements. If that fact is unknown, give a conditional
answer rather than treating either side as a default.

| Surface pattern | Keep / do not change | Change / consolidate | Deciding evidence |
| --- | --- | --- | --- |
| Identical constants or formulas | Separate policy owners happen to agree today (e.g., marketing vs. fraud threshold) | Both sites must obey one published rule | Who can change each rule independently |
| Repeated validation check | An alternate constructor/deserializer bypasses the entry parser, or state can change between checks | Every path passes through one validated immutable boundary | Alternate construction sites and mutability |
| Long linear function | One cohesive flow whose steps share local state | Independent sub-policies obscure each other or have a second caller/test need | Whether a split lets readers forget internals |
| One-use wrapper | Owns a stable domain promise, locking, or compatibility seam | Pure forwarding layer repeating every arg and error | What the caller can stop knowing |
| Two boolean flags | Both true is a valid domain combination | Outcomes are mutually exclusive | Valid simultaneous case vs. exclusion rule |
| Config / extension point | Real deployment or external plugin varies today | All supported deployments require one behavior | Actual consumer of the variation |
| Explanatory comment | Captures a non-obvious external or compatibility constraint | Restates the syntax | Decision lost if the comment disappears |

## Classic conflict: DRY vs. boundary validation

A preview endpoint and a booking endpoint both check `available(slot)`.
"Avoid duplication" suggests reusing the preview result; "validate at the
boundary" suggests checking again.

Separate **the rule** from **the moment it is evaluated**:
- Share the *rule* (`available`) if both obey the same policy.
- Re-evaluate at booking time because state can change between preview and
  commit (note: re-checking still does not by itself guarantee concurrency
  atomicity—flag concurrency/transaction semantics separately if relevant).
- If preview intentionally uses a looser rule (e.g., showing expired quotes for
  comparison), do not share the rejection policy at all.
