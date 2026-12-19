"""Unit and integration tests for task_observer CLI and tob_store."""

from __future__ import annotations

import json
import sys
from datetime import date, timedelta
from pathlib import Path

import pytest

_SCRIPTS_DIR = Path(__file__).resolve().parent.parent / "scripts"
if str(_SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPTS_DIR))

import task_observer as to  # noqa: E402
import tob_log  # noqa: E402
import tob_store  # noqa: E402


@pytest.fixture
def isolated_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Redirect runtime dir to a clean ``.tob`` folder inside ``tmp_path``."""
    tob_root = tmp_path / ".tob"
    monkeypatch.setenv("TASK_OBSERVER_DIR", str(tob_root))
    monkeypatch.setattr(tob_store, "skill_dir", lambda: tmp_path / "_no_skill_cfg")
    monkeypatch.chdir(tmp_path)
    return tob_root


def _run(argv: list[str]) -> int:
    return to.main(argv)


def test_init_creates_tob_structure_and_local_config(isolated_env: Path) -> None:
    """Init creates .tob layout, counter, and local config without optional principles file."""
    assert _run(["init"]) == 0

    assert (isolated_env / "log.md").is_file()
    assert (isolated_env / "counter.txt").read_text(encoding="utf-8").strip() == "0"
    assert (isolated_env / "last-review-date.txt").read_text(encoding="utf-8").strip() == "never"
    assert (isolated_env / "archive").is_dir()
    assert (isolated_env / "skill-updates").is_dir()
    assert (isolated_env / "config.json").is_file()
    assert not (isolated_env / "cross-cutting-principles.md").exists()


def test_append_uses_project_config_and_sanitizes_headers(isolated_env: Path) -> None:
    """Append honors project config, custom title/confidence, and escapes fake headers."""
    assert _run(["init"]) == 0
    cfg_path = isolated_env / "config.json"
    cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
    cfg["default_type"] = "open-source"
    cfg_path.write_text(json.dumps(cfg), encoding="utf-8")

    rc = _run(
        [
            "append",
            "--session-context",
            "reviewing skill",
            "--skill",
            "tdd",
            "--title",
            "Clarify red phase",
            "--confidence",
            "high",
            "--issue",
            "First line\n### Observation 99: injected",
            "--improvement",
            "Add example",
            "--principle",
            "Make rules concrete",
            "--reference-file",
            "notes/context.md",
        ]
    )
    assert rc == 0

    log = (isolated_env / "log.md").read_text(encoding="utf-8")
    assert "### Observation 1: Clarify red phase" in log
    assert "**Type:** open-source" in log
    assert "**Confidence:** high" in log
    assert "**Reference file:** notes/context.md" in log
    assert tob_log.count_headers(log) == 1


def test_append_counter_is_monotonic_after_archive(isolated_env: Path) -> None:
    """Archiving the highest observation never causes subsequent appends to reuse numbers."""
    assert _run(["init"]) == 0
    for idx in range(2):
        assert (
            _run(
                [
                    "append",
                    "--session-context",
                    f"task {idx}",
                    "--skill",
                    "tdd",
                    "--issue",
                    f"issue {idx}",
                    "--improvement",
                    f"fix {idx}",
                    "--principle",
                    f"p {idx}",
                ]
            )
            == 0
        )

    old_date = (date.today() - timedelta(days=2)).isoformat()
    log_file = isolated_env / "log.md"
    log_text = log_file.read_text(encoding="utf-8").replace(
        "**Status:** OPEN",
        f"**Status:** ACTIONED ({old_date}) — done",
    )
    log_file.write_text(log_text, encoding="utf-8")

    assert _run(["archive"]) == 0
    assert tob_log.count_headers(log_file.read_text(encoding="utf-8")) == 0

    assert (
        _run(
            [
                "append",
                "--session-context",
                "task 3",
                "--skill",
                "tdd",
                "--issue",
                "new issue",
                "--improvement",
                "new fix",
                "--principle",
                "new p",
            ]
        )
        == 0
    )
    new_log = log_file.read_text(encoding="utf-8")
    assert "### Observation 3: new issue" in new_log
    assert "### Observation 1:" not in new_log


def test_archive_respects_archive_after_days_and_preserves_header(isolated_env: Path) -> None:
    """archive_after_days=0 archives same-day resolved; custom log preamble is preserved."""
    assert _run(["init"]) == 0
    log_file = isolated_env / "log.md"
    log_file.write_text("# Custom Header\n\n---\n", encoding="utf-8")

    assert (
        _run(
            [
                "append",
                "--session-context",
                "task",
                "--skill",
                "tdd",
                "--issue",
                "same day",
                "--improvement",
                "fix",
                "--principle",
                "p",
            ]
        )
        == 0
    )
    assert _run(["mark", "--number", "1", "--new-status", "ACTIONED", "--reason", "fixed"]) == 0

    # Default archive_after_days=1 keeps same-day resolved entry.
    assert _run(["archive"]) == 0
    assert "### Observation 1:" in log_file.read_text(encoding="utf-8")

    # Setting archive_after_days=0 archives same-day resolved entry immediately.
    cfg_path = isolated_env / "config.json"
    cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
    cfg["archive_after_days"] = 0
    cfg_path.write_text(json.dumps(cfg), encoding="utf-8")

    assert _run(["archive"]) == 0
    remaining = log_file.read_text(encoding="utf-8")
    assert "# Custom Header" in remaining
    assert "### Observation 1:" not in remaining
    archives = list((isolated_env / "archive").glob("log-*.md"))
    assert len(archives) == 1
    assert "### Observation 1:" in archives[0].read_text(encoding="utf-8")


def test_status_reports_real_elapsed_days_and_no_status(
    isolated_env: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Status counts missing-status entries as NO STATUS and reports true elapsed days."""
    assert _run(["init"]) == 0
    log_file = isolated_env / "log.md"
    log_file.write_text(
        tob_store.LOG_HEADER + "\n### Observation 1: missing status\n\n**Skill:** tdd\n",
        encoding="utf-8",
    )
    past = (date.today() - timedelta(days=12)).isoformat()
    (isolated_env / "last-review-date.txt").write_text(past, encoding="utf-8")

    assert _run(["status"]) == 0
    out = capsys.readouterr().out
    assert "NO STATUS: 1" in out
    assert "12 days since last review" in out
    assert "REVIEW DUE" in out


def test_scan_and_lookup_filter_open_observations(
    isolated_env: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Scan prints compact overview; lookup filters OPEN observations for a target skill."""
    assert _run(["init"]) == 0
    principles = isolated_env / "cross-cutting-principles.md"
    principles.write_text(
        "# Cross-Cutting Principles\n\n### 1. Enforce with pre-flight checks\n",
        encoding="utf-8",
    )

    assert (
        _run(
            [
                "append",
                "--session-context",
                "s1",
                "--skill",
                "tdd",
                "--issue",
                "TDD issue",
                "--improvement",
                "fix tdd",
                "--principle",
                "p1",
            ]
        )
        == 0
    )
    assert (
        _run(
            [
                "append",
                "--session-context",
                "s2",
                "--skill",
                "All skills",
                "--issue",
                "Cross-cutting issue",
                "--improvement",
                "add gate",
                "--principle",
                "p2",
            ]
        )
        == 0
    )
    assert (
        _run(
            [
                "append",
                "--session-context",
                "s3",
                "--skill",
                "other",
                "--issue",
                "Other issue",
                "--improvement",
                "fix other",
                "--principle",
                "p3",
            ]
        )
        == 0
    )
    capsys.readouterr()

    assert _run(["scan"]) == 0
    scan_out = capsys.readouterr().out
    assert "#1 [tdd]" in scan_out
    assert "Enforce with pre-flight checks" in scan_out

    assert _run(["lookup", "--skill", "tdd"]) == 0
    lookup_out = capsys.readouterr().out
    assert "### Observation 1: TDD issue" in lookup_out
    assert "### Observation 2: Cross-cutting issue" in lookup_out
    assert "### Observation 3: Other issue" not in lookup_out

    assert _run(["lookup", "--skill", "tdd", "--exact"]) == 0
    exact_out = capsys.readouterr().out
    assert "### Observation 1: TDD issue" in exact_out
    assert "### Observation 2:" not in exact_out


def test_mark_missing_status_and_next_review(isolated_env: Path) -> None:
    """Mark inserts missing Status cleanly and rejects unknown IDs; next-review sets today."""
    assert _run(["init"]) == 0
    log_file = isolated_env / "log.md"
    log_file.write_text(
        tob_store.LOG_HEADER + "\n### Observation 1: bare\n\n**Skill:** tdd\n",
        encoding="utf-8",
    )
    assert _run(["mark", "--number", "1", "--new-status", "DECLINED", "--reason", "noise"]) == 0
    updated = log_file.read_text(encoding="utf-8")
    assert "### Observation 1: bare\n\n**Status:** DECLINED" in updated
    assert _run(["mark", "--number", "999", "--new-status", "DECLINED", "--reason", "x"]) == 1

    assert _run(["next-review"]) == 0
    assert (
        (isolated_env / "last-review-date.txt").read_text(encoding="utf-8").strip()
        == date.today().isoformat()
    )


def test_runtime_dir_three_tier_resolution(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Resolution follows TASK_OBSERVER_DIR > local ./.tob > global ~/.tob."""
    fake_home = tmp_path / "home"
    proj_dir = tmp_path / "project"
    fake_home.mkdir()
    proj_dir.mkdir()
    monkeypatch.delenv("TASK_OBSERVER_DIR", raising=False)
    monkeypatch.setenv("HOME", str(fake_home))
    monkeypatch.setattr(tob_store, "skill_dir", lambda: tmp_path / "_no_skill_cfg")
    monkeypatch.chdir(proj_dir)

    # Tier 3: no env and no local ./.tob -> falls back to ~/.tob.
    assert tob_store.obs_dir() == fake_home / ".tob"
    assert _run(["init", "--global"]) == 0
    assert (fake_home / ".tob" / "log.md").is_file()

    # Tier 2: init --local creates ./.tob which then overrides ~/.tob in this project.
    assert _run(["init", "--local"]) == 0
    assert (proj_dir / ".tob" / "log.md").is_file()
    assert tob_store.obs_dir().resolve() == (proj_dir / ".tob").resolve()

    # Tier 1: TASK_OBSERVER_DIR overrides both.
    custom = tmp_path / "custom-tob"
    monkeypatch.setenv("TASK_OBSERVER_DIR", str(custom))
    assert tob_store.obs_dir() == custom


def test_lock_times_out_when_already_held(isolated_env: Path) -> None:
    """Pure-stdlib file lock raises TimeoutError when another writer holds it."""
    lock_file = isolated_env / "log.md.lock"
    with tob_store.acquire_lock(lock_file, timeout_seconds=1.0):
        with pytest.raises(TimeoutError):
            with tob_store.acquire_lock(lock_file, timeout_seconds=0.1):
                pass
    assert not lock_file.exists()
