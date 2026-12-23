# Benchmarking VectorForge 3.2 vs. OpenIdx on High-Concurrency OLTP Writes

*Published: November 2026 | Author: VectorForge Engineering Team*

*Disclosure: We build and sell VectorForge. Because vendor benchmarks deserve scrutiny, we are publishing our exact Docker harness, dataset generator, config files, and raw CSV outputs in `github.com/vectorforge/oltp-bench-2026` (commit `8e4f2a1`).*

## Test Environment & Workload
- **Hardware:** Dedicated `c7i.4xlarge` equivalent with local Gen4 **NVMe SSD** (2×1.92 TB, RAID-0, ext4), 32 GB RAM, Linux 6.8.
- **Dataset:** 20M mixed JSON/vector documents (~38 GB on disk), zipfian key skew (`s=1.05`), 70% reads / 30% concurrent updates at 250 client threads.
- **Versions & tuning:** VectorForge `3.2.1` and OpenIdx `2.8.4` (community-recommended production config reviewed in OpenIdx's docs, matching durability `fsync=on` on both engines).

## Results (Steady State, 30-Min Run After 10-Min Warmup)

| Metric | VectorForge 3.2.1 | OpenIdx 2.8.4 | Notes |
| --- | ---: | ---: | --- |
| Write throughput (ops/s) | 14,820 | 11,150 | VectorForge +32.9% |
| Read latency `p50` / `p95` / `p99` | 1.9 / 5.4 / 11.2 ms | 2.3 / 7.8 / 18.6 ms | NVMe local disk |
| Update latency `p99` | 24.5 ms | 41.0 ms | `fsync=on` |
| Analytical full-scan (`SELECT COUNT/AVG` over 20M docs) | 19.4 s | **10.8 s** | **OpenIdx 1.8x faster** |
| Peak RSS memory | 23.1 GB | 19.6 GB | OpenIdx uses 15% less RAM |

## Where VectorForge Loses & Scope Limits
1. **Analytical scans:** OpenIdx's columnar segment layout beats us cleanly by **1.8×** on full scans—if your workload is scan-heavy, OpenIdx is faster.
2. **Memory footprint:** VectorForge uses ~3.5 GB more RSS at 20M docs.
3. **Storage premise:** All runs used **local NVMe**. We have **not** tested network-attached block storage (AWS EBS `gp3` or GCP Persistent Disk), where fsync tail latency can shift rankings.
