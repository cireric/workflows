from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol


class Database(Protocol):
    def begin(self) -> None:
        """Start a database transaction."""

    def insert_record(self, name: str, amount: int) -> None:
        """Insert a single record within the active transaction."""

    def commit(self) -> None:
        """Commit the active database transaction."""

    def rollback(self) -> None:
        """Roll back the active database transaction."""

    def log_audit(self, count: int, total: int) -> None:
        """Record an audit summary for an imported batch."""


@dataclass(frozen=True)
class ParsedRow:
    name: str
    amount: int


def normalize_name(raw: str) -> str:
    """Normalize whitespace and capitalize each word in a raw name."""
    parts = raw.strip().split(" ")
    cleaned = []
    for p in parts:
        if p:
            cleaned.append(p.capitalize())
    return " ".join(cleaned)


def import_records(raw_rows: list[dict[str, str]], db: Database) -> int:
    """Import a batch of rows atomically: either all rows commit or none do."""
    parsed: list[ParsedRow] = []
    total_amount = 0
    for idx, row in enumerate(raw_rows):
        name = normalize_name(row["name"])
        amount = int(row["amount"])
        if not name or amount <= 0:
            raise ValueError(f"invalid row at index {idx}")
        parsed.append(ParsedRow(name=name, amount=amount))
        total_amount += amount

    db.begin()
    try:
        for item in parsed:
            db.insert_record(item.name, item.amount)
        db.commit()
    except Exception:
        db.rollback()
        raise

    # Emit audit summary after commit
    db.log_audit(len(parsed), total_amount)
    return len(parsed)
