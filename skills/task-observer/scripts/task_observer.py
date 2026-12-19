#!/usr/bin/env python3
"""CLI entrypoint for task-observer skill improvement logs and staged updates.

Adapted from rebelytics/one-skill-to-rule-them-all (CC BY 4.0).
Runtime state defaults to ``.tob/`` (override with ``TASK_OBSERVER_DIR``).
Pure Python standard library — no third-party dependencies required.
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Callable, Sequence
from pathlib import Path

from tob_ops import (
    cmd_append,
    cmd_archive,
    cmd_init,
    cmd_mark,
    cmd_next_review,
    today_iso,
)
from tob_staging import (
    resolve_staged_dir,
    stage_apply,
    stage_diff,
    stage_init,
    stage_prune,
    stage_validate,
)
from tob_store import BACKUPS_DIRNAME, SKILL_UPDATES_DIRNAME, load_config, obs_dir
from tob_views import cmd_lookup, cmd_scan, cmd_scope, cmd_status


def cmd_stage(args: argparse.Namespace) -> int:
    """Dispatch staging sub-actions: init, diff, validate, prune."""
    base = obs_dir()
    cfg = load_config(base)
    updates_root = base / SKILL_UPDATES_DIRNAME
    action = str(args.stage_action)

    if action == "prune":
        keep = int(args.keep) if args.keep is not None else cfg["keep_staged_versions"]
        removed = stage_prune(updates_root, keep=keep)
        print(f"pruned {len(removed)} stale staged snapshot(s)")
        return 0

    live_dir = Path(str(args.skill_path))
    date_str = str(args.date) if args.date else today_iso()
    if action == "init":
        try:
            dest = stage_init(live_dir, updates_root, date_str=date_str, force=bool(args.force))
        except (FileNotFoundError, FileExistsError, OSError) as exc:
            print(f"ERROR: {exc}", file=sys.stderr)
            return 1
        print(f"staged to {dest}")
        return 0

    staged = resolve_staged_dir(updates_root, live_dir.name, args.date)
    if staged is None:
        print(f"ERROR: no staged snapshot found for {live_dir.name}", file=sys.stderr)
        return 1
    if action == "diff":
        if not live_dir.is_dir():
            print(f"ERROR: live skill directory not found: {live_dir}", file=sys.stderr)
            return 1
        diff_text = stage_diff(live_dir, staged)
        print(diff_text if diff_text else "(no differences between live and staged)")
        return 0

    if action == "apply":
        result = stage_apply(live_dir, staged, base / BACKUPS_DIRNAME)
        for warn in result["warnings"]:
            print(f"WARNING: {warn}", file=sys.stderr)
        for err in result["errors"]:
            print(f"ERROR: {err}", file=sys.stderr)
        if not result["ok"]:
            return 1
        print(
            f"applied {result['applied']} file(s), removed {result['removed']} file(s) "
            f"to {live_dir} (backup: {result['backup_dir']})"
        )
        return 0

    val = stage_validate(staged)
    for warn in val["warnings"]:
        print(f"WARNING: {warn}", file=sys.stderr)
    for err in val["errors"]:
        print(f"ERROR: {err}", file=sys.stderr)
    if val["ok"]:
        print(f"validation passed: {val['staged_dir']}")
        return 0
    return 1


def build_parser() -> argparse.ArgumentParser:
    """Build the CLI argument parser for task-observer."""
    parser = argparse.ArgumentParser(description="task-observer skill improvement manager")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_init = sub.add_parser("init", help="initialize .tob runtime directory")
    init_group = p_init.add_mutually_exclusive_group()
    init_group.add_argument(
        "--global",
        dest="global_dir",
        action="store_true",
        help="initialize global ~/.tob",
    )
    init_group.add_argument(
        "--local",
        action="store_true",
        help="initialize project-local ./.tob",
    )
    sub.add_parser("status", help="show observation counts, scope, and review-due check")
    sub.add_parser("scope", help="show resolved observation skill allowlist")
    sub.add_parser("archive", help="archive resolved observations")
    sub.add_parser("next-review", help="record today as last review date")

    p_scan = sub.add_parser("scan", help="print compact session-start overview")
    p_scan.add_argument("--limit", type=int, default=20)

    p_lookup = sub.add_parser("lookup", help="show OPEN observations for a skill")
    p_lookup.add_argument("--skill", required=True)
    p_lookup.add_argument("--exact", action="store_true")

    p_app = sub.add_parser("append", help="append a new observation")
    p_app.add_argument("--session-context", required=True)
    p_app.add_argument("--skill", required=True)
    p_app.add_argument("--type", choices=["internal", "open-source"], default=None)
    p_app.add_argument("--phase", default="unspecified")
    p_app.add_argument("--title", default=None)
    p_app.add_argument("--confidence", choices=["low", "medium", "high"], default="medium")
    p_app.add_argument("--issue", required=True)
    p_app.add_argument("--improvement", required=True)
    p_app.add_argument("--principle", required=True)
    p_app.add_argument("--reference-file", default=None)
    p_app.add_argument("--force-scope", action="store_true", help="override scope allowlist")

    p_mark = sub.add_parser("mark", help="update status of an observation")
    p_mark.add_argument("--number", type=int, required=True)
    p_mark.add_argument("--new-status", required=True, choices=["ACTIONED", "DECLINED"])
    p_mark.add_argument("--reason", required=True)

    p_stage = sub.add_parser("stage", help="manage staged skill updates")
    stage_sub = p_stage.add_subparsers(dest="stage_action", required=True)
    ps_init = stage_sub.add_parser("init", help="copy live skill into staging")
    ps_init.add_argument("skill_path")
    ps_init.add_argument("--date", default=None)
    ps_init.add_argument("--force", action="store_true")

    ps_diff = stage_sub.add_parser("diff", help="diff live skill against staged copy")
    ps_diff.add_argument("skill_path")
    ps_diff.add_argument("--date", default=None)

    ps_val = stage_sub.add_parser("validate", help="run pre-delivery gate on staged copy")
    ps_val.add_argument("skill_path")
    ps_val.add_argument("--date", default=None)

    ps_apply = stage_sub.add_parser("apply", help="validate and apply staged updates to live")
    ps_apply.add_argument("skill_path")
    ps_apply.add_argument("--date", default=None)

    ps_prune = stage_sub.add_parser("prune", help="prune old staged snapshots")
    ps_prune.add_argument("--keep", type=int, default=None)
    return parser


_HANDLERS: dict[str, Callable[[argparse.Namespace], int]] = {
    "init": cmd_init,
    "status": cmd_status,
    "scope": cmd_scope,
    "scan": cmd_scan,
    "lookup": cmd_lookup,
    "append": cmd_append,
    "mark": cmd_mark,
    "archive": cmd_archive,
    "next-review": cmd_next_review,
    "stage": cmd_stage,
}


def main(argv: Sequence[str] | None = None) -> int:
    """Run the task-observer CLI and return a process exit code."""
    args = build_parser().parse_args(argv)
    return _HANDLERS[str(args.cmd)](args)


if __name__ == "__main__":
    sys.exit(main())
