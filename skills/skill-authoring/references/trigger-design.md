# Trigger design

## Choose who selects the skill

Use automatic discovery when ordinary requests should reach the skill without naming it. Prefer explicit invocation for opt-in modes or expensive workflows users want to control. Verify the host's actual discovery rules: a manual-only metadata field on one host may be ignored elsewhere. Selection never grants authority to perform side effects.

## Draw a boundary with near neighbors

Write the shortest description that distinguishes the task. Lead with the action and object, include a cue for each distinct branch, and add an exclusion only where confusion is likely. Use the user's vocabulary. Avoid broadening a description to compensate for one model's behavior without testing the cost.

For a skill that **collects evidence for a decision**, try:

- Positive: “Find primary sources for the new API limits and identify disagreements.”
- Near miss: “Here are the verified limits. Which plan fits our traffic?” The decision can use supplied evidence directly.
- Combined: “Check the limits and recommend a plan.” The evidence stage ends with facts and uncertainty. Another step can weigh trade-offs without repeating collection.

A shared topic is not enough to select a skill; the requested work matters. For manual modes, test explicit activation and the intended stopping point instead of optimizing automatic recall.

## Diagnose before rewriting

1. **Not visible:** check the loaded path, project scope, metadata parsing, name collisions and host filters. Wording cannot fix an undiscovered skill.
2. **Visible but selected incorrectly:** inspect what the selector actually sees, including neighboring descriptions. Change one discriminating cue and retry both sides of the boundary.
3. **Selected but ineffective:** inspect the instructions, actual inputs, tools and handoff. More aggressive routing will not repair execution.

When testing automatic selection, use fresh natural requests without naming the skill or preloading its body. Record the observable selection signal and its limitations. If selection is invisible, report it as unknown, not a miss. Reserve unseen paraphrases for checking whether a revision generalizes.
