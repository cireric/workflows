from __future__ import annotations

import csv
from typing import Iterable, TextIO

from models import Order


def write_csv(orders: Iterable[Order], out: TextIO) -> int:
    """Write orders as CSV rows and return the number of rows written."""
    writer = csv.writer(out)
    writer.writerow(["id", "customer", "amount_cents", "created_date", "status"])
    count = 0
    for order in orders:
        writer.writerow([
            order.id,
            order.customer,
            order.amount_cents,
            order.created_date.isoformat(),
            order.status,
        ])
        count += 1
    return count


def export_orders(orders: Iterable[Order], out: TextIO) -> int:
    """Export orders to the output stream."""
    return write_csv(orders, out)
