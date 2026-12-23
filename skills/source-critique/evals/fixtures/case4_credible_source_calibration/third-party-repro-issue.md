# Independent Reproduction Attempt: VectorForge 3.2.1 vs. OpenIdx 2.8.4 Harness

*Source: Public GitHub issue comment by unaffiliated SRE (`@k_morimoto`, no affiliation with either vendor) | December 2026*

Ran the public harness from `github.com/vectorforge/oltp-bench-2026` (`8e4f2a1`) as part of our own internal evaluation. Verified the OpenIdx config matches upstream defaults (no crippled durability flags or hidden buffer-pool handicap spotted).

## Run 1 — Bare-metal NVMe (matching vendor storage premise)
- Hardware: Single local Gen4 NVMe, 32 GB RAM, same 20M-doc Zipfian generator.
- **VectorForge 3.2.1:** 14,110 ops/s write (-4.8% vs. post), read `p99` **11.9 ms** (+6.3%), update `p99` **25.8 ms** (+5.3%), analytical scan **19.9 s**.
- **OpenIdx 2.8.4:** 10,890 ops/s write (-2.3% vs. post), read `p99` **19.1 ms** (+2.7%), update `p99` **42.4 ms** (+3.4%), analytical scan **10.6 s**.

Our numbers reproduce the vendor blog within ~6% across every metric, including OpenIdx winning analytical scans cleanly.

## Run 2 — AWS EBS `gp3` (3,000 IOPS baseline, 125 MB/s)
- On EBS `gp3`, both engines hit IOPS throttling under `fsync=on`. Write gap narrowed dramatically (**VectorForge 3,420 ops/s vs. OpenIdx 3,280 ops/s**, update `p99` ~84 ms vs. ~91 ms), so the NVMe advantage largely disappears on throttled network volumes.
