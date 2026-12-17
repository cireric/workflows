---
name: decision-analysis
description: >
  Recommend what to do under real constraints, including when asked to decide
  from existing research reports (根据调研报告做决策、选型、是否值得迁移、采购、上线取舍).
  Use for adopt or stay, build or buy, pilot or commit, even when phrased as
  “research whether we should”. Skip report summaries, neutral comparisons,
  fact-finding alone, and implementation of a decision already made.
---

# Decision analysis

Start with the evidence already available. Give the user a recommendation they can challenge: **what to do now, why, and what would change your mind**.

## 1. Frame the choice

State the decision in one sentence: who needs to choose what, by when, and against which baseline? Include staying put or deferring where feasible. Account for the cost of waiting as well as the cost of switching.

- Separate hard requirements (a failure rules an option out) from preferences (a trade-off). Use the user's priorities, not an invented score.
- Recover constraints from the conversation and available project material first. Ask only about a missing preference or private fact that would change the recommendation and cannot be reasonably branched. Otherwise state assumptions and proceed. Do not ask users to choose a research method.
- If there is no pending choice, answer the actual information request without manufacturing a decision.

## 2. Identify what could reverse the choice

Turn the decision into the fewest questions that distinguish the options. For each, name the observation that would change the action **before** searching. Start with the cheapest potential veto, then the largest uncertain trade-off.

Example: replace “How fast is B?” with “Can B meet our p99 target at peak load? If not, keep A regardless of savings. If unknown, test before switching.” If the user gave no threshold, derive a break-even point from known costs or show where different priorities lead to different choices.

## 3. Use existing reports first

Read the relevant sections of supplied reports, notes and project records. Group findings by decision question, not by report. Compare the baseline and contenders on the same criteria. Separate what each report observed from what its author recommended: would that advice still hold under the user's constraints today?

Check the strongest case against the leading option and for its best alternative. If reports disagree, compare dates, versions, populations and methods before treating them as contradictory. Trace shared citations to avoid counting one observation twice. Cite the report and section you actually read; identify any underlying source you could not verify.

If the evidence settles the choice, go straight to the brief. When restricted to supplied material, give a conditional answer or defer if necessary; name the missing evidence without seeking it elsewhere.

## 4. Fill only gaps that could change the action

Resolve small factual gaps directly. For substantial primary-source work, use the `research` skill only if available, background delegation is authorized, and saving a research note fits the request. Otherwise investigate directly within the permitted scope or mark the gap unresolved.

Give `research` the unanswered factual questions, applicable conditions, what is already established, and what would support or contradict each option. Ask for cited findings, exceptions and remaining uncertainties. Review the returned note against the decision criteria yourself; keep the trade-offs and recommendation here.

For costly or hard-to-reverse commitments, seek independent corroboration of the decisive premise. Stop when further evidence would not change the action. For each pivotal claim:

- Match the source to the claim. Use versioned specs or code for behavior, the applicable contract for entitlements, representative measurements for performance, and incident records for failure modes. A single incident shows possibility, not frequency. Follow reposts to their common origin; they count as one observation.
- Read the relevant passage, not just the search snippet. Cite the URL and section or file and lines next to the claim. Preserve units and test conditions.
- If a conflict remains unresolved, show how each account would change the choice.
- Separate observations from estimates and inference. Show the arithmetic for a decisive estimate. Do not infer causation from co-occurrence or support from a matching number. If the choice turns on a local measurement, propose the test rather than substituting a public benchmark.

## 5. Deliver the decision brief

Lead with the action in the user's language. Scale the brief to the stakes; a paragraph can suffice. Use the requested format. For a saved report, use one Markdown file at the requested path or the project's research-notes location, otherwise `reports/<decision-slug>.md`. Keep the brief separate from the source reports unless asked to edit them. Default to an inline answer when no file is requested or expected.

1. **Recommendation** — choose, stay, pilot or defer. State the binding constraint or trade-off and why the strongest alternative loses.
2. **Decision questions** — answer each once with its supporting evidence and consequence. Mark unresolved ones explicitly. Use a table only if it clarifies comparison.
3. **Case against** — give the strongest contrary evidence found, whether it applies, and the specific threshold or condition that would reverse the recommendation.
4. **Next action** — if uncertainty matters, specify the smallest safe check, observable pass/fail criteria and what to do in either case. Research does not authorize implementation, purchases or deployment.

Before returning, trace every decisive statement back to its source or labeled assumption. If a hard requirement is unverified, distinguish “do not commit yet” from “this option cannot work.” Cut background that changes neither the choice nor the next action.
