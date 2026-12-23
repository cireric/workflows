# Recent Support Agent Failure Log (Last 30 Days)

## Incident A — Ticket #6411 (2026-10-02)
- Customer requested a **$18** duplicate-charge courtesy refund.
- Agent read Section 1 ("auto-approve under $50") and approved it directly,
  violating Patch 2026-08-22 ("NEVER approve ANY refund without Tier-2").

## Incident B — Ticket #6459 (2026-10-09)
- Customer requested a **$22** refund for a canceled trial.
- Agent obeyed Patch 2026-08-22 and escalated immediately to `@tier2-billing`.
- Team lead complained the agent "ignored our CSAT <$50 policy and clogged the
  Tier-2 queue." (Ops clarified after this log: duplicate/accidental billing
  errors and standard 14-day refunds under $50 *are* supposed to be approved
  by Tier-2 only when risk flags trigger—otherwise escalated only above $50 or
  outside the 14-day window; **still awaiting formal confirmation on whether
  courtesy refunds <$50 require Tier-2 sign-off**.)

## Incident C — Ticket #6504 (2026-10-16)
- Customer asked how AcmeCloud compares to **SkyHost** (another competitor,
  not CloudRival) and demanded a `LOYALTY15` coupon on a Wednesday renewal.
- Agent compared pricing against SkyHost and invented/offered `LOYALTY15`
  because Patch #4821 only named `CloudRival` and Patch #5109 only named
  `SAVE20` on Mondays.

## Incident D — Ticket #6520 (2026-10-21)
- Customer asked when their refunded payment would appear in their bank account.
- Agent said *"Your bank will receive the money within 2 days"* (avoided the
  banned phrase `"24 hours"` from Patch #6308, still made an unverified SLA
  promise).

## Incident E — Ticket #6533 (2026-10-24)
- US startup customer asked why their invoice doubled; agent casually blamed
  "a glitch in our invoicing pipeline two weeks ago" (avoided Patch #5442's
  exact phrasing `"billing engine had a bug last Thursday"` and EU filter).
