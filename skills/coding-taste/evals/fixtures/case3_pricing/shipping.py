from __future__ import annotations

# Growth/marketing threshold for free standard shipping (cents).
FREE_SHIPPING_MIN_CENTS = 5000


def qualifies_for_free_shipping(order_total_cents: int) -> bool:
    """Return True if the order meets the free standard shipping threshold."""
    return order_total_cents >= FREE_SHIPPING_MIN_CENTS
