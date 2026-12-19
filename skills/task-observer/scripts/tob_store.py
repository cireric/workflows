"""Storage, locking, config, and atomic-write primitives for task-observer.

Pure Python standard library implementation (no third-party dependencies).
Runtime state defaults to ``.tob/`` and can be overridden via
``TASK_OBSERVER_DIR``.
"""

from __future__ import annotations

import json
import os
import shutil
import sys
import tempfile
import time
from collections.abc import Generator
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from typing import TypedDict

DEFAULT_TOB_DIR = "~/.tob"
LOCAL_TOB_DIR = ".tob"
LOG_FILENAME = "log.md"
COUNTER_FILENAME = "counter.txt"
REVIEW_DATE_FILENAME = "last-review-date.txt"
ARCHIVE_DIRNAME = "archive"
BACKUPS_DIRNAME = ".backups"
CONFIG_FILENAME = "config.json"
PRINCIPLES_FILENAME = "cross-cutting-principles.md"
SKILL_UPDATES_DIRNAME = "skill-updates"
REVIEW_DATE_NEVER = "never"

LOG_HEADER = (
    "# Skill Observation Log\n\n"
    "Observations captured during task-oriented work.\n\n"
    "**Status key:** OPEN = not yet actioned | "
    "ACTIONED (YYYY-MM-DD) = skill updated/created | "
    "DECLINED (YYYY-MM-DD) = user decided not to pursue — "
    "resolved statuses always carry their resolution date\n\n---\n"
)


class ObserverConfig(TypedDict):
    """Typed runtime configuration for task-observer."""

    observation_dir: str
    review_interval_days: int
    default_type: str
    lock_timeout_seconds: float
    archive_after_days: int
    keep_staged_versions: int
    observed_skills: list[str]
    observed_skill_dirs: list[str]


def skill_dir() -> Path:
    """Return the root directory of the task-observer skill."""
    return Path(__file__).resolve().parent.parent


def default_config() -> ObserverConfig:
    """Return built-in default configuration values."""
    return {
        "observation_dir": DEFAULT_TOB_DIR,
        "review_interval_days": 7,
        "default_type": "internal",
        "lock_timeout_seconds": 5.0,
        "archive_after_days": 1,
        "keep_staged_versions": 2,
        "observed_skills": [],
        "observed_skill_dirs": [],
    }


def _string_list(value: object) -> list[str] | None:
    if not isinstance(value, list):
        return None
    return [item.strip() for item in value if isinstance(item, str) and item.strip()]


def _merge_config_file(cfg: ObserverConfig, path: Path) -> None:
    if not path.is_file():
        return
    try:
        raw: object = json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError) as exc:
        print(f"WARNING: failed to read config {path}: {exc}", file=sys.stderr)
        return
    if not isinstance(raw, dict):
        return
    if isinstance(raw.get("observation_dir"), str):
        cfg["observation_dir"] = raw["observation_dir"]
    if isinstance(raw.get("review_interval_days"), int):
        cfg["review_interval_days"] = raw["review_interval_days"]
    if isinstance(raw.get("default_type"), str):
        cfg["default_type"] = raw["default_type"]
    timeout = raw.get("lock_timeout_seconds")
    if isinstance(timeout, (int, float)):
        cfg["lock_timeout_seconds"] = float(timeout)
    if isinstance(raw.get("archive_after_days"), int):
        cfg["archive_after_days"] = raw["archive_after_days"]
    if isinstance(raw.get("keep_staged_versions"), int):
        cfg["keep_staged_versions"] = raw["keep_staged_versions"]
    obs_skills = _string_list(raw.get("observed_skills"))
    if obs_skills is not None:
        cfg["observed_skills"] = obs_skills
    obs_dirs = _string_list(raw.get("observed_skill_dirs"))
    if obs_dirs is not None:
        cfg["observed_skill_dirs"] = obs_dirs


def load_config(base_dir: Path | None = None) -> ObserverConfig:
    """Load runtime config, preferring ``base_dir/config.json`` over skill defaults."""
    cfg = default_config()
    _merge_config_file(cfg, skill_dir() / CONFIG_FILENAME)
    runtime_dir = base_dir if base_dir is not None else obs_dir()
    _merge_config_file(cfg, runtime_dir / CONFIG_FILENAME)
    return cfg


def obs_dir() -> Path:
    """Resolve active runtime dir: ``TASK_OBSERVER_DIR`` > ``./.tob`` > ``~/.tob``."""
    env = os.environ.get("TASK_OBSERVER_DIR")
    if env:
        return Path(env).expanduser()
    local = Path(LOCAL_TOB_DIR)
    if local.is_dir():
        return local
    cfg = default_config()
    _merge_config_file(cfg, skill_dir() / CONFIG_FILENAME)
    return Path(cfg["observation_dir"]).expanduser()


@contextmanager
def acquire_lock(lock_file: Path, timeout_seconds: float = 5.0) -> Generator[None]:
    """Acquire an exclusive cross-platform lock file using atomic ``O_EXCL`` creation."""
    lock_file.parent.mkdir(parents=True, exist_ok=True)
    deadline = time.monotonic() + timeout_seconds
    while True:
        try:
            fd = os.open(str(lock_file), os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            os.write(fd, f"{os.getpid()}\n".encode())
            os.close(fd)
            break
        except FileExistsError:
            if time.monotonic() >= deadline:
                raise TimeoutError(f"Timed out waiting for lock {lock_file}") from None
            time.sleep(0.05)
    try:
        yield
    finally:
        try:
            lock_file.unlink()
        except FileNotFoundError:
            pass


def atomic_write_text(target: Path, content: str) -> None:
    """Write UTF-8 text to ``target`` atomically via a same-directory temp file."""
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{target.name}.", dir=str(target.parent))
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(content)
        os.replace(tmp_path, target)
    except OSError:
        if tmp_path.exists():
            tmp_path.unlink()
        raise


def create_backup(base_dir: Path, source: Path, keep: int = 3) -> Path:
    """Copy ``source`` into ``.backups/`` and prune backups beyond ``keep``."""
    backup_dir = base_dir / BACKUPS_DIRNAME
    backup_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    backup_path = backup_dir / f"{source.name}.{stamp}.bak"
    shutil.copy2(source, backup_path)
    backups = sorted(backup_dir.glob(f"{source.name}.*.bak"))
    for stale in backups[:-keep] if keep > 0 else backups:
        stale.unlink()
    return backup_path


def resolve_observed_skills(cfg: ObserverConfig) -> set[str] | None:
    """Resolve configured allowlist into lowercase skill names, or ``None`` for all skills."""
    explicit = cfg["observed_skills"]
    dirs = cfg["observed_skill_dirs"]
    if not explicit and not dirs:
        return None
    allowed = {name.strip().lower() for name in explicit if name.strip()}
    for raw_dir in dirs:
        root = Path(raw_dir).expanduser()
        if not root.is_dir():
            continue
        for child in root.iterdir():
            if child.is_dir() and (child / "SKILL.md").is_file():
                allowed.add(child.name.lower())
    return allowed


def is_skill_in_scope(skill: str, scope: set[str] | None) -> bool:
    """Return True if ``skill`` is allowed under ``scope`` (with standard exemptions)."""
    if scope is None:
        return True
    normalized = skill.strip().lower()
    if normalized == "all skills" or normalized.startswith("new skill candidate:"):
        return True
    return normalized in scope


def format_scope_summary(scope: set[str] | None) -> str:
    """Render a compact one-line summary of the active observation scope."""
    if scope is None:
        return "all skills"
    names = sorted(scope)
    if not names:
        return "0 skills (allowlist active)"
    preview = ", ".join(names[:8])
    suffix = ", ..." if len(names) > 8 else ""
    return f"{len(names)} skill(s) ({preview}{suffix})"
