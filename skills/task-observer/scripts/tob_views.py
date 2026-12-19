"""Read-only inspection command handlers for task-observer CLI."""

from __future__ import annotations

import argparse
from datetime import date
from pathlib import Path

from tob_log import is_resolved, parse_active_principles, parse_entries
from tob_store import (
    LOG_FILENAME,
    PRINCIPLES_FILENAME,
    REVIEW_DATE_FILENAME,
    REVIEW_DATE_NEVER,
    format_scope_summary,
    is_skill_in_scope,
    load_config,
    obs_dir,
    resolve_observed_skills,
)


def _review_status(
    base_dir: Path,
    open_like_count: int,
    interval_days: int,
) -> tuple[str, bool, str]:
    rdp = base_dir / REVIEW_DATE_FILENAME
    review_date = rdp.read_text(encoding="utf-8").strip() if rdp.is_file() else REVIEW_DATE_NEVER
    if review_date == REVIEW_DATE_NEVER:
        due = open_like_count > 0
        detail = f"never reviewed ({open_like_count} open)" if due else "never reviewed"
        return review_date, due, detail
    try:
        elapsed = (date.today() - date.fromisoformat(review_date)).days
    except ValueError:
        due = open_like_count > 0
        return review_date, due, f"invalid review date ({open_like_count} open)"
    due = elapsed >= interval_days and open_like_count > 0
    detail = f"{elapsed} days since last review with {open_like_count} open observations"
    return review_date, due, detail


def cmd_status(_args: argparse.Namespace) -> int:
    """Print observation counts, active scope summary, and review-due state."""
    base = obs_dir()
    cfg = load_config(base)
    scope = resolve_observed_skills(cfg)
    log_file = base / LOG_FILENAME
    if not log_file.is_file():
        print("log.md not found. Run init first.")
        return 0

    entries = parse_entries(log_file.read_text(encoding="utf-8"))
    counts = {"OPEN": 0, "ACTIONED": 0, "DECLINED": 0, "NO STATUS": 0}
    for entry in entries:
        status = entry["status"]
        if not entry["has_status_line"] or not status:
            counts["NO STATUS"] += 1
        elif status == "OPEN":
            counts["OPEN"] += 1
        elif status.startswith("ACTIONED"):
            counts["ACTIONED"] += 1
        elif status.startswith("DECLINED"):
            counts["DECLINED"] += 1
        else:
            counts["NO STATUS"] += 1

    open_like = counts["OPEN"] + counts["NO STATUS"]
    review_date, due, detail = _review_status(base, open_like, cfg["review_interval_days"])
    print(f"Scope: {format_scope_summary(scope)}")
    print(f"Observations: {len(entries)} total")
    print(
        f"  OPEN: {counts['OPEN']}  ACTIONED: {counts['ACTIONED']}  "
        f"DECLINED: {counts['DECLINED']}  NO STATUS: {counts['NO STATUS']}"
    )
    print(f"Last review: {review_date}")
    print(f"REVIEW DUE — {detail}" if due else f"No review due ({detail})")
    return 0


def cmd_scan(args: argparse.Namespace) -> int:
    """Print a token-efficient session-start summary of scope, open items, and principles."""
    base = obs_dir()
    cfg = load_config(base)
    scope = resolve_observed_skills(cfg)
    log_file = base / LOG_FILENAME
    if not log_file.is_file():
        print("log.md not found. Run init first.")
        return 0

    entries = parse_entries(log_file.read_text(encoding="utf-8"))
    open_entries = [e for e in entries if not is_resolved(e["status"])]
    review_date, due, detail = _review_status(base, len(open_entries), cfg["review_interval_days"])
    print(f"Scope: {format_scope_summary(scope)}")
    print(f"Review: {'DUE' if due else 'OK'} ({detail}; last={review_date})")

    limit = int(args.limit)
    print(f"Open observations ({len(open_entries)}):")
    for entry in open_entries[:limit]:
        print(
            f"  #{entry['num']} [{entry['skill']}] "
            f"({entry['obs_type']}, {entry['confidence']}) — {entry['title']}"
        )
    if len(open_entries) > limit:
        print(f"  ... and {len(open_entries) - limit} more")

    principles = parse_active_principles(base / PRINCIPLES_FILENAME)
    print(f"Active principles ({len(principles)}):")
    for heading in principles:
        print(f"  - {heading}")
    return 0


def cmd_lookup(args: argparse.Namespace) -> int:
    """Print full OPEN observations relevant to a specific skill."""
    base = obs_dir()
    cfg = load_config(base)
    scope = resolve_observed_skills(cfg)
    raw_skill = str(args.skill).strip()
    if not is_skill_in_scope(raw_skill, scope):
        print(f"skill '{raw_skill}' is outside observation scope")
        return 0

    log_file = base / LOG_FILENAME
    if not log_file.is_file():
        print("log.md not found. Run init first.")
        return 0

    query = raw_skill.lower()
    exact = bool(args.exact)
    entries = parse_entries(log_file.read_text(encoding="utf-8"))
    matched = []
    for entry in entries:
        if is_resolved(entry["status"]):
            continue
        skill_lower = entry["skill"].lower()
        if exact:
            if skill_lower == query:
                matched.append(entry)
        elif query in skill_lower or skill_lower == "all skills":
            matched.append(entry)

    if not matched:
        print(f"no open observations matching '{raw_skill}'")
        return 0
    for entry in matched:
        print(entry["body"].strip())
        print()
    return 0


def cmd_scope(_args: argparse.Namespace) -> int:
    """Print the resolved observation skill scope from configuration."""
    base = obs_dir()
    cfg = load_config(base)
    scope = resolve_observed_skills(cfg)
    if scope is None:
        print("Scope: all skills (no observed_skills or observed_skill_dirs configured)")
        return 0
    names = sorted(scope)
    print(
        f"Scope: allowlist ({len(names)} skill(s); 'All skills' & 'New skill candidate:*' exempt)"
    )
    for name in names:
        print(f"  - {name}")
    return 0
