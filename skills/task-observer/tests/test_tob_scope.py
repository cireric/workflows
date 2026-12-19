"""Tests for observation scope filtering (observed_skills & observed_skill_dirs)."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

_SCRIPTS_DIR = Path(__file__).resolve().parent.parent / "scripts"
if str(_SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPTS_DIR))

import task_observer as to  # noqa: E402
import tob_store  # noqa: E402


@pytest.fixture
def scoped_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> tuple[Path, Path]:
    """Create an isolated workspace with owned skills and a community skill."""
    tob_root = tmp_path / ".tob"
    monkeypatch.setenv("TASK_OBSERVER_DIR", str(tob_root))
    monkeypatch.setattr(tob_store, "skill_dir", lambda: tmp_path / "_no_skill_cfg")
    monkeypatch.chdir(tmp_path)
    assert to.main(["init"]) == 0

    owned_dir = tmp_path / "my-skills"
    for name in ("alpha-skill", "beta-skill"):
        d = owned_dir / name
        d.mkdir(parents=True)
        (d / "SKILL.md").write_text(
            f"---\nname: {name}\ndescription: Owned skill {name}\n---\n",
            encoding="utf-8",
        )
    # Non-skill folder without SKILL.md should be ignored during discovery.
    (owned_dir / "not-a-skill").mkdir()
    return tob_root, owned_dir


def _set_scope(
    tob_root: Path,
    observed_skills: list[str] | None = None,
    observed_skill_dirs: list[str] | None = None,
) -> None:
    cfg_path = tob_root / "config.json"
    cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
    cfg["observed_skills"] = observed_skills or []
    cfg["observed_skill_dirs"] = observed_skill_dirs or []
    cfg_path.write_text(json.dumps(cfg), encoding="utf-8")


def test_default_empty_scope_allows_all_skills(
    scoped_env: tuple[Path, Path],
    capsys: pytest.CaptureFixture[str],
) -> None:
    """When both scope lists are empty, all skills are observed."""
    assert to.main(["scope"]) == 0
    assert "all skills" in capsys.readouterr().out

    rc = to.main(
        [
            "append",
            "--session-context",
            "test",
            "--skill",
            "community-skill",
            "--issue",
            "something",
            "--improvement",
            "fix",
            "--principle",
            "p",
        ]
    )
    assert rc == 0


def test_allowlist_from_dirs_and_explicit_names_enforced(
    scoped_env: tuple[Path, Path],
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Scope resolves owned_dirs + explicit skills, blocks outside skills unless --force-scope."""
    tob_root, owned_dir = scoped_env
    _set_scope(
        tob_root,
        observed_skills=["extra-owned"],
        observed_skill_dirs=[str(owned_dir)],
    )

    assert to.main(["scope"]) == 0
    scope_out = capsys.readouterr().out
    assert "alpha-skill" in scope_out
    assert "beta-skill" in scope_out
    assert "extra-owned" in scope_out
    assert "not-a-skill" not in scope_out

    # Owned skill succeeds.
    assert (
        to.main(
            [
                "append",
                "--session-context",
                "work",
                "--skill",
                "alpha-skill",
                "--issue",
                "owned gap",
                "--improvement",
                "fix",
                "--principle",
                "p",
            ]
        )
        == 0
    )

    # Exempt targets ("All skills" and "New skill candidate: ...") succeed.
    assert (
        to.main(
            [
                "append",
                "--session-context",
                "work",
                "--skill",
                "All skills",
                "--issue",
                "shared gap",
                "--improvement",
                "add check",
                "--principle",
                "p",
            ]
        )
        == 0
    )
    assert (
        to.main(
            [
                "append",
                "--session-context",
                "work",
                "--skill",
                "New skill candidate: release-check",
                "--issue",
                "repeated workflow",
                "--improvement",
                "create skill",
                "--principle",
                "p",
            ]
        )
        == 0
    )

    # Community skill outside scope is rejected by default.
    capsys.readouterr()
    assert (
        to.main(
            [
                "append",
                "--session-context",
                "work",
                "--skill",
                "community-skill",
                "--issue",
                "upstream quirk",
                "--improvement",
                "fix",
                "--principle",
                "p",
            ]
        )
        == 1
    )
    err = capsys.readouterr().err
    assert "outside configured observation scope" in err

    # Explicit --force-scope overrides rejection.
    assert (
        to.main(
            [
                "append",
                "--session-context",
                "work",
                "--skill",
                "community-skill",
                "--issue",
                "upstream quirk",
                "--improvement",
                "fix",
                "--principle",
                "p",
                "--force-scope",
            ]
        )
        == 0
    )


def test_lookup_scan_and_status_reflect_scope(
    scoped_env: tuple[Path, Path],
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Lookup skips out-of-scope skills; scan and status display active scope summary."""
    tob_root, owned_dir = scoped_env
    _set_scope(tob_root, observed_skill_dirs=[str(owned_dir)])
    capsys.readouterr()

    assert to.main(["lookup", "--skill", "community-skill"]) == 0
    assert "outside observation scope" in capsys.readouterr().out

    assert to.main(["scan"]) == 0
    scan_out = capsys.readouterr().out
    assert "Scope:" in scan_out
    assert "alpha-skill" in scan_out

    assert to.main(["status"]) == 0
    status_out = capsys.readouterr().out
    assert "Scope:" in status_out
