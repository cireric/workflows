"""Staging, recursive diffing, applying, and pruning for skill updates.

Supports safe staging-only edits under ``.tob/skill-updates/{date}/{skill}/``
without mutating live skill directories in place until explicitly applied.
"""

from __future__ import annotations

import difflib
import re
import shutil
from datetime import datetime
from pathlib import Path
from typing import TypedDict

from tob_stage_validate import IGNORED_NAMES, ValidationResult, stage_validate

_DATE_DIR_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

__all__ = [
    "ApplyResult",
    "IGNORED_NAMES",
    "ValidationResult",
    "resolve_staged_dir",
    "stage_apply",
    "stage_diff",
    "stage_init",
    "stage_prune",
    "stage_validate",
]


class ApplyResult(TypedDict):
    """Structured result of promoting a validated staged skill into live."""

    ok: bool
    applied: int
    removed: int
    backup_dir: str
    errors: list[str]
    warnings: list[str]


def _ignore_copy(_directory: str, names: list[str]) -> set[str]:
    return {n for n in names if n in IGNORED_NAMES or n.endswith(".pyc")}


def resolve_staged_dir(
    updates_root: Path,
    skill_name: str,
    date_str: str | None = None,
) -> Path | None:
    """Find the staged directory for ``skill_name`` on ``date_str`` or latest date."""
    if date_str is not None:
        candidate = updates_root / date_str / skill_name
        return candidate if candidate.is_dir() else None
    if not updates_root.is_dir():
        return None
    dated = sorted(
        (d for d in updates_root.iterdir() if d.is_dir() and _DATE_DIR_RE.fullmatch(d.name)),
        reverse=True,
    )
    for d in dated:
        candidate = d / skill_name
        if candidate.is_dir():
            return candidate
    return None


def stage_init(
    live_skill_dir: Path,
    updates_root: Path,
    date_str: str,
    force: bool = False,
) -> Path:
    """Copy ``live_skill_dir`` into ``updates_root/<date>/<skill>`` safely."""
    if not live_skill_dir.is_dir():
        raise FileNotFoundError(f"Live skill directory not found: {live_skill_dir}")
    dest = updates_root / date_str / live_skill_dir.name
    if dest.exists():
        if not force:
            raise FileExistsError(
                f"Staged copy already exists at {dest}. Edit it directly or pass --force."
            )
        shutil.rmtree(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(live_skill_dir, dest, ignore=_ignore_copy)
    return dest


def _collect_relative_files(root: Path) -> dict[str, Path]:
    files: dict[str, Path] = {}
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        rel_parts = path.relative_to(root).parts
        if any(part in IGNORED_NAMES for part in rel_parts) or path.suffix == ".pyc":
            continue
        files[path.relative_to(root).as_posix()] = path
    return files


def _read_lines_safe(path: Path) -> list[str] | None:
    try:
        return path.read_text(encoding="utf-8").splitlines(keepends=True)
    except UnicodeDecodeError:
        return None


def stage_diff(live_skill_dir: Path, staged_dir: Path) -> str:
    """Compute a recursive unified diff between ``live_skill_dir`` and ``staged_dir``."""
    live_files = _collect_relative_files(live_skill_dir)
    staged_files = _collect_relative_files(staged_dir)
    chunks: list[str] = []
    for rel in sorted(set(live_files) | set(staged_files)):
        live_p = live_files.get(rel)
        staged_p = staged_files.get(rel)
        if live_p is None and staged_p is not None:
            staged_lines = _read_lines_safe(staged_p)
            if staged_lines is None:
                chunks.append(f"Binary file added: staged/{rel}\n")
                continue
            chunks.extend(
                difflib.unified_diff([], staged_lines, fromfile="/dev/null", tofile=f"staged/{rel}")
            )
        elif staged_p is None and live_p is not None:
            live_lines = _read_lines_safe(live_p)
            if live_lines is None:
                chunks.append(f"Binary file removed: live/{rel}\n")
                continue
            chunks.extend(
                difflib.unified_diff(live_lines, [], fromfile=f"live/{rel}", tofile="/dev/null")
            )
        elif live_p is not None and staged_p is not None:
            live_lines = _read_lines_safe(live_p)
            staged_lines = _read_lines_safe(staged_p)
            if live_lines is None or staged_lines is None:
                if live_p.read_bytes() != staged_p.read_bytes():
                    chunks.append(f"Binary files differ: live/{rel} vs staged/{rel}\n")
                continue
            chunks.extend(
                difflib.unified_diff(
                    live_lines, staged_lines, fromfile=f"live/{rel}", tofile=f"staged/{rel}"
                )
            )
    return "".join(chunks)


def stage_prune(updates_root: Path, keep: int = 2) -> list[Path]:
    """Keep only the ``keep`` most recent date snapshots per skill and delete older ones."""
    if not updates_root.is_dir() or keep < 0:
        return []
    by_skill: dict[str, list[Path]] = {}
    dated_dirs = sorted(
        d for d in updates_root.iterdir() if d.is_dir() and _DATE_DIR_RE.fullmatch(d.name)
    )
    for date_dir in dated_dirs:
        for skill_snapshot in sorted(p for p in date_dir.iterdir() if p.is_dir()):
            by_skill.setdefault(skill_snapshot.name, []).append(skill_snapshot)

    removed: list[Path] = []
    for snapshots in by_skill.values():
        stale = snapshots[:-keep] if keep > 0 else snapshots
        for target in stale:
            shutil.rmtree(target)
            removed.append(target)

    for date_dir in dated_dirs:
        if date_dir.is_dir() and not any(date_dir.iterdir()):
            date_dir.rmdir()
    return removed


def _prune_live_backups(backups_root: Path, skill_name: str, keep: int) -> None:
    backups = sorted(backups_root.glob(f"live-{skill_name}-*"))
    stale = backups[:-keep] if keep > 0 else backups
    for target in stale:
        if target.is_dir():
            shutil.rmtree(target)


def stage_apply(
    live_skill_dir: Path,
    staged_dir: Path,
    backups_root: Path,
    keep_backups: int = 3,
) -> ApplyResult:
    """Validate ``staged_dir``, back up ``live_skill_dir``, and mirror updates into live."""
    if not live_skill_dir.is_dir():
        return {
            "ok": False,
            "applied": 0,
            "removed": 0,
            "backup_dir": "",
            "errors": [f"Live skill directory not found: {live_skill_dir}"],
            "warnings": [],
        }

    validation = stage_validate(staged_dir)
    if not validation["ok"]:
        return {
            "ok": False,
            "applied": 0,
            "removed": 0,
            "backup_dir": "",
            "errors": validation["errors"],
            "warnings": validation["warnings"],
        }

    backups_root.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    backup_dir = backups_root / f"live-{live_skill_dir.name}-{stamp}"
    shutil.copytree(live_skill_dir, backup_dir, ignore=_ignore_copy)
    _prune_live_backups(backups_root, live_skill_dir.name, keep_backups)

    staged_files = _collect_relative_files(staged_dir)
    live_files = _collect_relative_files(live_skill_dir)

    for rel, src_file in staged_files.items():
        dest_file = live_skill_dir / rel
        dest_file.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src_file, dest_file)

    removed_rels = sorted(set(live_files) - set(staged_files))
    for rel in removed_rels:
        live_files[rel].unlink()

    for path in sorted(live_skill_dir.rglob("*"), reverse=True):
        if not path.is_dir():
            continue
        if any(part in IGNORED_NAMES for part in path.relative_to(live_skill_dir).parts):
            continue
        if not any(path.iterdir()):
            path.rmdir()

    return {
        "ok": True,
        "applied": len(staged_files),
        "removed": len(removed_rels),
        "backup_dir": str(backup_dir),
        "errors": [],
        "warnings": validation["warnings"],
    }
