from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP


@dataclass(frozen=True)
class LineItem:
    sku: str
    unit_cents: int
    quantity: int


def calculate_checkout_total(
    items: list[LineItem],
    coupon_percent: int,
    region: str,
) -> int:
    """Compute final checkout total in cents including discount and regional tax."""
    if not items:
        return 0

    subtotal = 0
    for item in items:
        if item.quantity <= 0 or item.unit_cents < 0:
            raise ValueError(f"invalid line item: {item.sku}")
        subtotal += item.unit_cents * item.quantity

    discount = (subtotal * coupon_percent) // 100
    discounted = max(0, subtotal - discount)

    if region == "US":
        return discounted

    if region == "EU":
        # Stripe EU invoice API requires per-line half-up VAT rounding before summing;
        # rounding on the order subtotal fails reconciliation on multi-item invoices.
        tax_total = 0
        for item in items:
            line_gross = item.unit_cents * item.quantity
            line_after_discount = line_gross - (line_gross * coupon_percent) // 100
            vat = (Decimal(line_after_discount) * Decimal("0.20")).quantize(
                Decimal("1"), rounding=ROUND_HALF_UP
            )
            tax_total += int(vat)
        return discounted + tax_total

    raise ValueError(f"unsupported region: {region}")
