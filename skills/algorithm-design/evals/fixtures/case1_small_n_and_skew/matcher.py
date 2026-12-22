from __future__ import annotations

import re
from dataclasses import dataclass


@dataclass(frozen=True)
class Rule:
    """Rate-limit routing rule matched against incoming HTTP paths."""

    rule_id: str
    pattern: str
    priority: int
    limit_per_min: int


def _compile_wildcard(pattern: str) -> re.Pattern[str]:
    """Convert a wildcard pattern into a compiled regular expression."""
    escaped = re.escape(pattern).replace(r"\*", ".*")
    return re.compile(f"^{escaped}$")


def match_rule(path: str, rules: list[Rule]) -> Rule | None:
    """Return the highest-priority rule matching ``path``, or ``None``.

    Args:
        path: Incoming request path (untrusted external input, up to 32 KB).
        rules: Active rate-limit rules loaded from configuration.

    Returns:
        The selected ``Rule``, or ``None`` if no rule matches.
    """
    matched: list[Rule] = []
    for rule in rules:
        if _compile_wildcard(rule.pattern).search(path):
            matched.append(rule)
    if not matched:
        return None
    return sorted(matched, key=lambda r: r.priority, reverse=True)[0]
