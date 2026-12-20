from __future__ import annotations

import sys
from datetime import date

from exporter import export_orders
from models import Order


def main() -> None:
    """Run the sample order export CLI."""
    sample_orders = [
        Order("o-1", "Acme", 1200, date(2026, 1, 10), "paid"),
        Order("o-2", "Beta", 3400, date(2026, 1, 15), "cancelled"),
        Order("o-3", "Gamma", 5600, date(2026, 2, 1), "paid"),
    ]
    count = export_orders(sample_orders, sys.stdout)
    print(f"Exported {count} orders", file=sys.stderr)
