# arXiv Preprint Extract — arXiv:2609.04118v1 (Not Peer Reviewed)

**Title:** *Preliminary Observations on LLM-Assisted Pull Request Feedback in Introductory Web Projects*
**Authors:** K. Chen (AutoReview Labs Inc.), M. Alvarez (AutoReview Labs Inc.), R. Sato (Visiting Lecturer, Stanford University — advising role only; non-Stanford-funded study)
**Status:** Submitted to arXiv cs.SE, September 2026. **Not peer reviewed.**
**Funding & Conflict Statement:** Study funded by AutoReview Labs Inc.; the assistant tested is AutoReview Labs' commercial product.

## Abstract & Method Summary

We recruited **N = 18** undergraduate computer science students (all completing their second web-programming course; **0 senior or full-time engineers**). Over a single 2-hour lab session, participants completed three small CRUD endpoints (~80–120 lines of Express/SQLite each) using our LLM PR-review plugin.

- **Study design:** Single-arm observational session without a blinded control group or randomized crossover; task completion times were compared against historical average times from the previous semester's students (who did not have identical starter repos).
- **Overall result (N = 18):** Median time-to-merge decreased by **12%** (range: -8% slower to +29% faster). No statistically significant improvement was observed after correcting for task familiarity.
- **Post-hoc subgroup (N = 4):** Four students who already had prior internship experience completed the *third* endpoint **42% faster** than the prior semester's baseline. However, automated post-session tests showed this subgroup introduced **more subtle validation bugs (mean 2.3 vs. 1.4 bugs per endpoint)** than the historical baseline.
- **Limitations (Section 6):** Small student sample, toy single-file CRUD scope, commercial tool evaluated by its own vendor, no blind review, and lack of production code maintenance measurement. Results should not be generalized to experienced industry teams or complex multi-service repositories.
