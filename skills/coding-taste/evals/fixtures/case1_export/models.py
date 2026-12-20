from __future__ import annotations

from dataclasses import dataclass
from datetime import date


@dataclass(frozen=True)
class Order:
    id: str
    customer: str
    amount_cents: int
    created_date: date
    status: str  # "paid" | "pending" | "cancelled"
