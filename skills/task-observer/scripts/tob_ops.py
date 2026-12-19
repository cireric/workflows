"""Write/mutation command handlers for task-observer CLI."""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date
from pathlib import Path

from tob_log import (
    count_headers,
    format_observation,
    is_resolved,
    next_observation_number,
    parse_entries,
    resolved_date,
    save_counter,
    split_header_and_entries,
)
from tob_store import (
    ARCHIVE_DIRNAME,
    CONFIG_FILENAME,
    COUNTER_FILENAME,
    DEFAULT_TOB_DIR,
    LOCAL_TOB_DIR,
    LOG_FILENAME,
    LOG_HEADER,
    REVIEW_DATE_FILENAME,
    REVIEW_DATE_NEVER,
    SKILL_UPDATES_DIRNAME,
    acquire_lock,
    atomic_write_text,
    create_backup,
    format_scope_summary,
    is_skill_in_scope,
    load_config,
    obs_dir,
    resolve_observed_skills,
)


def today_iso() -> str:
    """Return today's date in ISO ``YYYY-MM-DD`` format."""
    return date.today().isoformat()


def _resolve_init_dir(args: argparse.Namespace) -> Path:
    if getattr(args, "local", False):
        return Path(LOCAL_TOB_DIR)
    if getattr(args, "global_dir", False):
        return Path.home() / ".tob"
    return obs_dir()


def cmd_init(args: argparse.Namespace) -> int:
    """Initialize the ``.tob/`` runtime directory idempotently."""
    base = _resolve_init_dir(args)
    base.mkdir(parents=True, exist_ok=True)
    (base / ARCHIVE_DIRNAME).mkdir(parents=True, exist_ok=True)
    (base / SKILL_UPDATES_DIRNAME).mkdir(parents=True, exist_ok=True)

    log_file = base / LOG_FILENAME
    created_log = not log_file.exists()
    if created_log:
        atomic_write_text(log_file, LOG_HEADER)
    if not (base / COUNTER_FILENAME).exists():
        save_counter(base, 0)
    if not (base / REVIEW_DATE_FILENAME).exists():
        atomic_write_text(base / REVIEW_DATE_FILENAME, f"{REVIEW_DATE_NEVER}\n")
    cfg_file = base / CONFIG_FILENAME
    if not cfg_file.exists():
        cfg = load_config(base)
        if getattr(args, "local", False):
            cfg["observation_dir"] = LOCAL_TOB_DIR
        elif getattr(args, "global_dir", False):
            cfg["observation_dir"] = DEFAULT_TOB_DIR
        atomic_write_text(cfg_file, json.dumps(cfg, indent=2) + "\n")

    print(f"initialized {base}")
    legacy = Path(".omo/skill-observations/log.md")
    if created_log and legacy.is_file():
        print(f"note: legacy log detected at {legacy}; migrate manually if needed")
    return 0


def cmd_append(args: argparse.Namespace) -> int:
    """Append a structured observation entry under an exclusive lock."""
    base = obs_dir()
    cfg = load_config(base)
    log_file = base / LOG_FILENAME
    if not log_file.is_file():
        print("ERROR: log.md not found. Run init first.", file=sys.stderr)
        return 1

    scope = resolve_observed_skills(cfg)
    force_scope = bool(getattr(args, "force_scope", False))
    skill_name = str(args.skill)
    if not force_scope and not is_skill_in_scope(skill_name, scope):
        print(
            f"ERROR: skill '{skill_name}' is outside configured observation scope "
            f"({format_scope_summary(scope)}). Pass --force-scope to override.",
            file=sys.stderr,
        )
        return 1

    obs_type = str(args.type) if args.type else cfg["default_type"]
    try:
        with acquire_lock(base / f"{LOG_FILENAME}.lock", cfg["lock_timeout_seconds"]):
            text = log_file.read_text(encoding="utf-8")
            pre_count = count_headers(text)
            proposed = next_observation_number(base, text)
            entry = format_observation(
                num=proposed,
                session_context=str(args.session_context),
                skill=str(args.skill),
                obs_type=obs_type,
                phase=str(args.phase),
                issue=str(args.issue),
                improvement=str(args.improvement),
                principle=str(args.principle),
                confidence=str(args.confidence),
                title=str(args.title) if args.title else None,
                reference_file=str(args.reference_file) if args.reference_file else None,
            )
            new_text = text + entry
            if count_headers(new_text) != pre_count + 1:
                print("ERROR: header count check failed before write.", file=sys.stderr)
                return 1
            atomic_write_text(log_file, new_text)
            save_counter(base, proposed)
            print(f"appended observation {proposed}")
    except (OSError, TimeoutError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    return 0


def cmd_mark(args: argparse.Namespace) -> int:
    """Update only the ``**Status:**`` line of a single observation entry."""
    base = obs_dir()
    cfg = load_config(base)
    log_file = base / LOG_FILENAME
    if not log_file.is_file():
        print("ERROR: log.md not found.", file=sys.stderr)
        return 1

    target_num = int(args.number)
    status_value = f"{args.new_status} ({today_iso()}) — {args.reason}"
    try:
        with acquire_lock(base / f"{LOG_FILENAME}.lock", cfg["lock_timeout_seconds"]):
            text = log_file.read_text(encoding="utf-8")
            pre_count = count_headers(text)
            entries = parse_entries(text)
            target = next((e for e in entries if e["num"] == target_num), None)
            if target is None:
                print(f"ERROR: observation {target_num} not found.", file=sys.stderr)
                return 1

            body = target["body"]
            if target["has_status_line"]:
                new_body = re.sub(
                    r"^(\*\*Status:\*\*)\s+.+$",
                    lambda m: f"{m.group(1)} {status_value}",
                    body,
                    count=1,
                    flags=re.MULTILINE,
                )
            else:
                lines = body.splitlines(keepends=True)
                insert_at = 2 if len(lines) > 1 and not lines[1].strip() else 1
                prefix = "" if insert_at == 2 else "\n"
                lines.insert(insert_at, f"{prefix}**Status:** {status_value}\n")
                new_body = "".join(lines)

            new_text = text[: target["start"]] + new_body + text[target["end"] :]
            if count_headers(new_text) != pre_count:
                print("ERROR: header count changed during mark; aborted.", file=sys.stderr)
                return 1
            create_backup(base, log_file)
            atomic_write_text(log_file, new_text)
            print(f"marked observation {target_num} as {status_value}")
    except (OSError, TimeoutError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    return 0


def cmd_archive(_args: argparse.Namespace) -> int:
    """Archive resolved observations older than ``archive_after_days``."""
    base = obs_dir()
    cfg = load_config(base)
    log_file = base / LOG_FILENAME
    if not log_file.is_file():
        print("ERROR: log.md not found.", file=sys.stderr)
        return 1

    today_date = date.today()
    today_str = today_date.isoformat()
    min_age = cfg["archive_after_days"]
    try:
        with acquire_lock(base / f"{LOG_FILENAME}.lock", cfg["lock_timeout_seconds"]):
            text = log_file.read_text(encoding="utf-8")
            pre_count = count_headers(text)
            preamble, entries = split_header_and_entries(text)
            to_archive = []
            to_keep = []
            for entry in entries:
                rd = resolved_date(entry["status"]) if is_resolved(entry["status"]) else None
                if rd is not None:
                    try:
                        age_days = (today_date - date.fromisoformat(rd)).days
                    except ValueError:
                        age_days = -1
                    if age_days >= min_age:
                        to_archive.append(entry)
                        continue
                to_keep.append(entry)

            if not to_archive:
                print("no entries to archive")
                return 0

            highest = next_observation_number(base, text) - 1
            save_counter(base, highest)
            new_active = (preamble or LOG_HEADER) + "".join(e["body"] for e in to_keep)
            if count_headers(new_active) != pre_count - len(to_archive):
                print(
                    "ERROR: header count mismatch before archive write; aborted.",
                    file=sys.stderr,
                )
                return 1

            create_backup(base, log_file)
            arch_dir = base / ARCHIVE_DIRNAME
            arch_dir.mkdir(parents=True, exist_ok=True)
            arch_file = arch_dir / f"log-{today_str}.md"
            archived_body = "".join(e["body"] for e in to_archive)
            if arch_file.is_file():
                existing = arch_file.read_text(encoding="utf-8")
                atomic_write_text(arch_file, existing.rstrip("\n") + "\n" + archived_body)
            else:
                atomic_write_text(arch_file, LOG_HEADER + archived_body)
            atomic_write_text(log_file, new_active)
            print(f"archived {len(to_archive)} entries to {arch_file}")
    except (OSError, TimeoutError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    return 0


def cmd_next_review(_args: argparse.Namespace) -> int:
    """Record today's date as the last review timestamp."""
    base = obs_dir()
    base.mkdir(parents=True, exist_ok=True)
    today = today_iso()
    atomic_write_text(base / REVIEW_DATE_FILENAME, f"{today}\n")
    print(f"set last-review-date to {today}")
    return 0
