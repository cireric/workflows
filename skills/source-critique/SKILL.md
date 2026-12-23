---
name: source-critique
description: >
  Evaluate the credibility, independence, evidence strength, and transferability
  of external or third-party sources and claims (来源批判、信息源可信度评估、利益冲突识别、
  数据溯源与引用链核查、伪独立验证、证据强度与前提可迁移性审查). Use when vetting web articles,
  vendor reports or benchmarks, product reviews, academic preprints, or
  community/social posts; tracing cited statistics to primary origins; or
  checking sponsorship bias, citation laundering, silent version drift, and
  cross-market premise mismatch. Skip for buy/migrate/adopt decisions (use
  decision-analysis), algorithm design or internal offline experiments (use
  algorithm-design), code/diff/interface review (use coding-taste), first-party
  repo code/test verification, neutral summaries without credibility judgment,
  and straightforward official API/docs lookup where authority is settled.
---

# Source Critique

Evaluate external claims by how the source was produced, whether citations
trace back to independent primary evidence, how strong the underlying data is,
and whether hidden premises transfer to the target context—never by polish,
brand halo, or repetition count. **Confirming a source is credible and usable
within its stated scope is a valid outcome.**

## Choose your mode

- **Supplied-material audit** (attached files, pasted excerpts, local reports):
  judge strictly from the supplied material. Name unverifiable gaps and the
  minimal check that resolves them; do not imply web checks were performed.
- **Live research vetting** (active source gathering or open verification):
  trace primary origins, search for counter-evidence and failure reports, verify
  current product/policy/standard versions, and check local-market sources.

## Credibility baseline by production mechanism

Grade the **specific artifact**, not domain reputation alone (an unreviewed
preprint is not a peer-reviewed journal paper; a vendor benchmark with public
reproduction scripts and raw data outweighs unsourced commentary). From
strongest to weakest:

1. **Independent review or formal spec:** peer-reviewed papers, ratified
   standards/RFCs, audited regulatory filings, primary measurements with open
   reproduction artifacts.
2. **Openly corrected primary or community record:** official docs/changelogs,
   public issue trackers, open-source repositories, transparent errata logs.
3. **Editorial or commercial publication:** trade press, analyst reports,
   product review sites, vendor blogs (editorial flow exists, but commercial
   incentives apply).
4. **Unreviewed personal or crowd post:** social threads, forum posts,
   personal blogs, video opinions (quality varies widely).

Higher-rigor evidence overrides lower-rigor on direct conflict. When three or
more *truly independent* lower-rigor sources contradict a higher-rigor claim,
treat it as a trigger to investigate (e.g., silent drift or scope mismatch),
not an automatic veto.

## Four critique gates

### 1. Incentives & structural bias
Match the check to the source type: affiliate links, review units, or
sponsorship disclosures for product reviews; business model, investors, and
paying clients for industry/analyst reports; employment, equity, or grant
funding for experts and papers; coordinated posting, account history, or
platform engagement incentives for community content. Separate **attributable
conflicts of interest** (a specific party profits) from **structural ecosystem
or regional bias** (an honest reviewer assumes a different market or stack).
**Guard against the genetic fallacy:** commercial origin lowers weight on
uncorroborated claims and requires verification, but never proves a factual or
reproducible measurement false by itself.

### 2. Provenance, independence & silent drift
Trace numbers and causal claims back to their primary origin. Flag broken
chains (`A -> B -> C` where `C` cannot be reached) and citation distortion
(defer to the primary source when secondary text exaggerates or alters scope).
**Deduplicate origins:** multiple articles, digests, or AI rewrites quoting one
source count as **one** observation, not independent corroboration. Check for
**silent object drift**—accurate past sources describing hardware revisions,
APIs, pricing tiers, policies, or standards that changed after publication.

### 3. Evidence strength & claim calibration
Separate `N=1` anecdotes, self-selected surveys, and no-control "before/after"
stories from causal evidence. Check sample size, sampling bias, baseline or
control group, rating-distribution skew, and methodology behind numeric scores.
Label unreviewed preprints and preliminary findings plainly. Distinguish
**unverified** ("do not rely on yet—needs check X") from **falsified**
("contradicted by primary evidence").

### 4. Premise transferability & collection bias
An accurate source can still fail to transfer. Surface hidden assumptions in
**geography/market, ecosystem/stack, regulation/compliance, availability or
pricing, and workload/scale**. Counter survivorship, confirmation, selective
reporting, and anchoring bias by seeking failure reports, negative reviews, and
dissenting threads—while discounting comment-section polarization toward
extremes.

## Proportional output

Respond in the user's language and describe evidence, flaws, and scope limits
concretely (e.g., "all three posts trace to one May 2024 launch review", "vendor
post corroborated within 6% by an independent repro"). Do not surface internal
labels such as `Tier 1–4`, `Rule 1–4`, `Mode A/B`, `MISSION`, or raw uppercase
status tags.

- **Single claim or quick check:** 1–2 tight paragraphs—usability verdict
  (usable, usable with caveats, do not rely on yet, or contradicted), the
  deciding strength or defect, and the next concrete check if one is needed.
- **Multi-source or high-stakes audit:** lead with the verdict; add a compact
  table (source/claim, primary origin & independent count, key flaw/drift/premise
  gap, calibrated weight); close with missing counter-evidence or targeted
  verification steps.

When a source is primary, transparent, reproducible, and premise-compatible,
say so directly and note only its real scope boundary—never manufacture nitpicks.

## Optional references

Most audits need no reference file. Read **at most one**, and only when the
specific situation applies:

- Checking classic credibility failure modes or calibrating against
  over-skepticism -> [Common source traps](references/source-traps.md)
- Auditing content from major CN or EN/global social, video, review, or
  e-commerce platforms -> [Platform-specific signals](references/platform-signals.md)
