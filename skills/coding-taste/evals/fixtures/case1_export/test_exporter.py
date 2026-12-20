from __future__ import annotations

import io
from datetime import date

from exporter import export_orders
from models import Order


def test_export_orders_writes_csv() -> None:
    """Verify export_orders writes a CSV header and all order rows."""
    orders = [
        Order("o-1", "Acme", 1200, date(2026, 1, 10), "paid"),
        Order("o-2", "Beta", 2500, date(2026, 1, 20), "pending"),
    ]
    buf = io.StringIO()
    count = export_orders(orders, buf)
    assert count == 2
    lines = buf.getvalue().strip().splitlines()
    assert lines[0] == "id,customer,amount_cents,created_date,status"
    assert len(lines) == 3
