from __future__ import annotations


def flag_order(event: dict[str, object]) -> bool:
    """Return True if an order should be blocked by the current naive rule.

    Written strictly from ``schema_doc.md`` without inspecting real payloads.
    """
    is_vpn = event["is_vpn"]
    account_age_days = event["account_age_days"]
    amount_cents = event["amount_cents"]
    if is_vpn is True:
        return True
    if isinstance(account_age_days, int) and account_age_days < 7:
        return True
    if isinstance(amount_cents, int) and amount_cents >= 30000:
        return True
    return False
