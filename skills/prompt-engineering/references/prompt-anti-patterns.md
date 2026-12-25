# Prompt Anti-Patterns (Before / After)

Consult this file only when diagnosing a noisy, contradictory, bloated, or
under-specified prompt. Each pattern pairs a common failure with its minimal fix.

## 1. Incident-patch bans & named-case prohibitions
- **Before:** *"After Ticket #4821 on June 3, NEVER mention CompetitorX or offer
  a coupon on billing tickets like John's."*
- **After:** *"Keep billing replies focused on factual invoice terms and
  approved resolution options; omit competitor comparisons and unapproved
  discounts because they create legal exposure and inconsistent pricing."*
- **Why:** Named patches only block yesterday's exact case and pile up into
  unreadable sediment. General principles plus *why* generalize to unseen cases.

## 2. Context-blind subagent or API delegation
- **Before:** *"Clean up the parser we discussed earlier. Follow repo
  conventions and be thorough."*
- **After:** *"Refactor only `src/parser.py` to remove duplicate validation.
  Run `.venv/bin/pytest tests/test_parser.py`. Constraints: Python 3.13, no
  `Any`, explicit `encoding='utf-8'`. Do not modify other files. Return the
  unified diff summary and exact test output."*
- **Why:** Isolated executors cannot see prior turns or implicit workspace
  rules. Every missing path, permission boundary, and check forces guesswork.

## 3. Bare negative prohibition spiral ("elephant effect")
- **Before:** *"NEVER use abbreviations. DO NOT write fluffy intros. NEVER
  return markdown fences. DO NOT invent missing fields."*
- **After:** *"Return a raw JSON object only, using full snake_case keys from
  the schema. Start directly with `{` and set absent optional values to `null`."*
- **Why:** Long lists of bare prohibitions activate the forbidden behavior.
  State the positive target; reserve prohibitions for hard guardrails paired
  with the positive action.

## 4. Contradictory rules & duplicated policy blocks
- **Before:** Section 1 says *"Auto-approve courtesy refunds under $50 to keep
  CSAT high."* Section 5 patch says *"Never approve any refund without Tier-2
  sign-off."* The refund limit also appears in three separate paragraphs.
- **After:** Keep one authoritative refund policy table with explicit
  precedence (e.g., *"Hard risk/policy limits override CSAT targets"*), and
  point to it instead of restating it.
- **Why:** Conflicting rules force arbitrary model guesses; duplicated rules
  drift out of sync on the next edit.

## 5. Vague completion criteria
- **Before:** *"Be thorough, check edge cases carefully, and make sure the
  output is accurate."*
- **After:** *"Verify every modified function against an empty input, a missing
  key, and a valid case. Report the command run and its exit status; mark any
  unrun check as unverified."*
- **Why:** Fuzzy bounds invite premature completion and rubber-stamping.
  Checkable criteria turn "done" into an observable state.

## 6. Confusing reusable rules with task context
- **Rule-layer leak:** A reusable system prompt says *"Always check `billing/stripe.py`
  for `LEGACY_FEE`."* (Breaks outside that repo—strip the project anchor.)
- **Over-abstracted task brief:** A subagent brief says *"Follow standard
  testing hygiene in the target area."* (Too vague—keep exact paths, schema,
  and commands concrete.)
- **Why:** Strip specifics from reusable rules; keep specifics sharp inside
  task-level briefs and API contracts.

## 7. Cargo-cult prompt bloat
- **Before:** Inflating a clean 30-line JSON extraction prompt to 150 lines with
  *"You are a world-class senior CPA with 25 years of experience"*, forced
  step-by-step essays, motivational slogans, and 10 generic `NEVER` rules.
- **After:** Keep the short prompt intact; fix only real ambiguities (e.g.,
  absent optional field = `null` vs. omit, non-matching input = `{"error": ...}`).
- **Why:** Boilerplate dilutes attention over the real schema and edge rules
  without adding measurable accuracy on modern instruction-following models.
