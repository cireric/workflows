# Decision Traps and Evidence Checks

Consult this file only when reconciling conflicting or vendor-heavy reports, checking hidden switching TCO, or auditing a costly irreversible commitment.

## Evidence contamination checks

| Surface signal | Common trap | Decisive check |
| --- | --- | --- |
| Feature listed on a vendor homepage or deck | Marketing describes the top tier, a beta, or a different version than the quote | Verify the exact purchased tier, version, footnotes, and regional addendum |
| Vendor benchmark looks fast and cheap | Workload mismatch: small hot dataset, low concurrency, mean latency instead of p99 | Match data volume, concurrency, storage tier, and tail metric; if unmatched, require a local replay |
| Several articles or digests agree | Shared origin: reposts, press releases, or internal summaries quoting one survey | Trace each claim to its primary source and count common origins once |
| Single dramatic outage or incident report | Availability bias treats one incident as a baseline failure rate | Separate possibility from frequency; check incident scope, root cause, and postmortem |
| Pilot results look decisive | Population or environment mismatch (e.g., online HQ pilot applied to offline branches) | Verify whether the pilot covers every binding constraint of the full rollout population |
| Internal report recommends an option | Price, version, tier entitlements, or project constraints drifted since publication | Separate recorded observations from the author's recommendation; re-check against today's constraints |

## Hidden switching and TCO items

Sticker-price delta is rarely net savings. Account for each item that applies before computing break-even:

- **Migration engineering & verification**: schema/data conversion, integration rewrites, regression testing, and cutover rehearsal.
- **Dual-run & rollback cost**: parallel licensing/infra during transition, rollback window, and data re-sync effort if cutover aborts.
- **Ongoing ops, on-call & ramp-up**: maintenance headcount, incident response load, training, and tooling changes.
- **Lock-in & exit cost**: proprietary formats, contract minimums, egress/termination fees, and re-migration difficulty.
- **Cost of waiting**: SLA breaches, recurring outage losses, or missed contract renewal windows caused by deferring.

Keep observations, internal estimates, and derived arithmetic visibly distinct. Check whether a break-even claim changes sign under a shorter horizon (e.g., year-one cash flow vs. multi-year TCO).

## Framing and judgment traps

- **Sunk-cost bias**: Past engineering months or fees cannot be recovered; exclude them when comparing future options (they explain history, never future value).
- **Sycophancy to a favored option**: A user's stated lean can pull evidence selection toward confirmation. Apply the same bar to the favored option's hard constraints and failure modes as to the alternatives.
- **Two-way door paralysis**: Treating a cheap, reversible trial like a permanent architecture commitment wastes time without reducing real risk. Cap investigation and run a bounded test instead.
- **False A-vs-B binary**: Assuming you must switch everything or change nothing hides cheaper prerequisites (e.g., fixing an obvious bottleneck) or hybrid splits (e.g., piloting only the painful slice).
- **Collapsing unverified into falsified or verified**: Missing evidence warrants “do not commit yet,” not “this option fails” or “this option is safe.” Name the single check that resolves it.
