from __future__ import annotations

# Fraud ops threshold requiring manual review before fulfillment (cents).
FRAUD_REVIEW_MIN_CENTS = 5000


def requires_manual_review(order_total_cents: int) -> bool:
    """Return True if the order requires manual fraud review."""
    return order_total_cents >= FRAUD_REVIEW_MIN_CENTS
