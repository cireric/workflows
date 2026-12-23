# Common Source Traps

Consult this file only when auditing complex multi-source material or calibrating
whether a flaw genuinely lowers credibility.

## 1. Affiliate-economics roundup omission
- **Signal:** "Best of 2026" lists filled with affiliate disclosures,
  shopping links, and products exclusively from brands running affiliate
  programs; harsh criticism absent.
- **Why it fails:** Revenue depends on click-through conversions, which skews
  inclusion toward affiliate-friendly brands and softens deal-breaking flaws.
- **Countermeasure:** Check which major competitors are omitted, compare with
  non-affiliate testers or consumer-protection labs, and weigh concrete failure
  tests over summary rankings.

## 2. Pseudo-precision scores without methodology
- **Signal:** Decimal ratings (`9.4/10`, `87.5/100`) ranking close rivals with
  no published test harness, weighting formula, or repeatable criteria.
- **Why it fails:** Decimal precision implies measurement rigor that does not
  exist and masks editorial impressions as comparable metrics.
- **Countermeasure:** Treat the score as subjective commentary unless repeatable
  measurement methods and raw observations are disclosed.

## 3. Vendor-funded and pay-to-play industry reports
- **Signal:** Free "State of X" reports, analyst quadrants, or whitepapers where
  the publisher sells into the market, accepts vendor sponsorships, or samples
  its own customers/mailing list.
- **Why it fails:** Survey framing, sample selection, and inclusion fees tilt
  headline metrics toward the sponsor's narrative.
- **Countermeasure:** Inspect funding, investor, and client disclosures (often
  in footnotes or "About" pages), verify sample frame and control group, and
  cross-check headline claims against independent primary data.

## 4. Citation laundering and AI rewrite rings
- **Signal:** Several sites publish matching numbers, phrasing, or rankings
  within days, often on SEO-heavy domains lacking original screenshots, data,
  or test logs.
- **Why it fails:** Repetition creates the illusion of consensus when every
  outlet is paraphrasing one origin (sometimes introducing distortions).
- **Countermeasure:** Trace to the earliest dated source with original test
  evidence; collapse derivative paraphrases to a single observation.

## 5. Silent hardware revision and tier/policy drift
- **Signal:** Glowing older reviews or docs describe a product whose model name
  or URL stayed unchanged while components, API behavior, pricing tiers, or
  terms quietly changed.
- **Why it fails:** The source was accurate when written, so citation checks
  pass, yet the evaluated artifact no longer matches what users receive.
- **Countermeasure:** Match review dates against teardown reports, changelogs,
  version matrices, and recent buyer/issue reports; record the exact revision
  or plan tier evaluated.

## 6. Preprints cited as settled consensus and superseded standards
- **Signal:** News posts or decks call an arXiv preprint or conference draft
  "proven science," or cite an older standard/spec without checking status.
- **Why it fails:** Preprints skip formal peer review and frequently shrink
  or reverse in revision; superseded specs misstate current compliance rules.
- **Countermeasure:** Check publication/DOI status and peer-review state; verify
  current standard status on the issuing body's official site.

## 7. Bimodal and incentivized rating distortion
- **Signal:** Acceptable mean star rating paired with a C/U-shaped distribution,
  bursts of five-star reviews in short windows, free-sample badges, or low-star
  reviews all describing the same defect.
- **Why it fails:** Incentives, early-adopter enthusiasm, or organized voting
  mask recurring failure modes behind an average score.
- **Countermeasure:** Read non-incentivized low/mid ratings for repeating defects
  and inspect rating time and distribution shape rather than the mean.

## 8. Over-skepticism and the genetic fallacy
- **Signal:** Dismissing a transparent, reproducible vendor benchmark or primary
  disclosure solely because it has a commercial author, or labeling an
  unverified claim "false."
- **Why it fails:** Origin alone does not invalidate verifiable data; theatrical
  nitpicking erodes signal and hides real strengths and boundaries.
- **Countermeasure:** Verify methodology, raw artifacts, negative/loss
  disclosures, and independent reproductions. If they hold, confirm credibility
  within the tested scope and report only genuine transfer boundaries.
