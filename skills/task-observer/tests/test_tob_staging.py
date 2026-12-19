"""Tests for skill staging: init, recursive diff, validation gate, and prune."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

_SCRIPTS_DIR = Path(__file__).resolve().parent.parent / "scripts"
if str(_SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPTS_DIR))

import task_observer as to  # noqa: E402
import tob_store  # noqa: E402


@pytest.fixture
def stage_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> tuple[Path, Path]:
    """Create an isolated .tob runtime dir and a sample live skill directory."""
    tob_root = tmp_path / ".tob"
    monkeypatch.setenv("TASK_OBSERVER_DIR", str(tob_root))
    monkeypatch.setattr(tob_store, "skill_dir", lambda: tmp_path / "_no_skill_cfg")
    monkeypatch.chdir(tmp_path)
    assert to.main(["init"]) == 0

    live_skill = tmp_path / "skills" / "demo-skill"
    (live_skill / "references").mkdir(parents=True)
    (live_skill / "__pycache__").mkdir()
    (live_skill / "__pycache__" / "junk.pyc").write_bytes(b"0")
    (live_skill / "SKILL.md").write_text(
        "---\nname: demo-skill\ndescription: Demo skill for tests.\n---\n\n"
        "# Demo\n\nSee `references/guide.md`.\n",
        encoding="utf-8",
    )
    (live_skill / "references" / "guide.md").write_text("# Guide\n", encoding="utf-8")
    return tob_root, live_skill


def test_stage_init_protects_existing_and_skips_pycache(stage_env: tuple[Path, Path]) -> None:
    """stage init copies skill without __pycache__ and refuses clobbering without --force."""
    tob_root, live_skill = stage_env
    assert to.main(["stage", "init", str(live_skill), "--date", "2026-12-19"]) == 0

    staged = tob_root / "skill-updates" / "2026-12-19" / "demo-skill"
    assert (staged / "SKILL.md").is_file()
    assert (staged / "references" / "guide.md").is_file()
    assert not (staged / "__pycache__").exists()

    (staged / "SKILL.md").write_text("EDITED", encoding="utf-8")
    assert to.main(["stage", "init", str(live_skill), "--date", "2026-12-19"]) == 1
    assert (staged / "SKILL.md").read_text(encoding="utf-8") == "EDITED"

    assert to.main(["stage", "init", str(live_skill), "--date", "2026-12-19", "--force"]) == 0
    assert "# Demo" in (staged / "SKILL.md").read_text(encoding="utf-8")


def test_stage_diff_detects_edits_across_directory(
    stage_env: tuple[Path, Path],
    capsys: pytest.CaptureFixture[str],
) -> None:
    """stage diff prints real unified diff for modified SKILL.md and reference files."""
    tob_root, live_skill = stage_env
    assert to.main(["stage", "init", str(live_skill), "--date", "2026-12-19"]) == 0
    staged = tob_root / "skill-updates" / "2026-12-19" / "demo-skill"
    (staged / "SKILL.md").write_text(
        (staged / "SKILL.md").read_text(encoding="utf-8") + "\nAdded rule.\n",
        encoding="utf-8",
    )
    (staged / "references" / "guide.md").write_text("# Guide\nUpdated\n", encoding="utf-8")
    capsys.readouterr()

    assert to.main(["stage", "diff", str(live_skill), "--date", "2026-12-19"]) == 0
    out = capsys.readouterr().out
    assert "+Added rule." in out
    assert "+Updated" in out


def test_stage_validate_checks_frontmatter_and_referenced_paths(
    stage_env: tuple[Path, Path],
    capsys: pytest.CaptureFixture[str],
) -> None:
    """stage validate passes for valid staged skill and fails on broken reference links."""
    tob_root, live_skill = stage_env
    assert to.main(["stage", "init", str(live_skill), "--date", "2026-12-19"]) == 0
    assert to.main(["stage", "validate", str(live_skill), "--date", "2026-12-19"]) == 0

    staged = tob_root / "skill-updates" / "2026-12-19" / "demo-skill"
    (staged / "SKILL.md").write_text(
        (staged / "SKILL.md").read_text(encoding="utf-8") + "\nAlso `references/missing.md`.\n",
        encoding="utf-8",
    )
    capsys.readouterr()
    assert to.main(["stage", "validate", str(live_skill), "--date", "2026-12-19"]) == 1
    err_out = capsys.readouterr().err + capsys.readouterr().out
    assert "references/missing.md" in err_out


def test_stage_prune_keeps_latest_n_snapshots(stage_env: tuple[Path, Path]) -> None:
    """stage prune keeps only the most recent N date snapshots per skill."""
    tob_root, live_skill = stage_env
    for dt in ("2026-12-01", "2026-12-08", "2026-12-15", "2026-12-19"):
        assert to.main(["stage", "init", str(live_skill), "--date", dt]) == 0

    assert to.main(["stage", "prune", "--keep", "2"]) == 0
    updates = tob_root / "skill-updates"
    assert not (updates / "2026-12-01" / "demo-skill").exists()
    assert not (updates / "2026-12-08" / "demo-skill").exists()
    assert (updates / "2026-12-15" / "demo-skill").is_dir()
    assert (updates / "2026-12-19" / "demo-skill").is_dir()


def test_stage_apply_mirrors_changes_preserves_ignored_and_validates(
    stage_env: tuple[Path, Path],
) -> None:
    """stage apply validates first, backs up live, mirrors add/edit/delete, keeps node_modules."""
    tob_root, live_skill = stage_env
    (live_skill / "references" / "obsolete.md").write_text("old\n", encoding="utf-8")
    (live_skill / "node_modules" / "pkg").mkdir(parents=True)
    (live_skill / "node_modules" / "pkg" / "index.js").write_text(
        "module.exports = 1;\n",
        encoding="utf-8",
    )

    assert to.main(["stage", "init", str(live_skill), "--date", "2026-12-19"]) == 0
    staged = tob_root / "skill-updates" / "2026-12-19" / "demo-skill"

    # Invalid staged skill is refused before touching live.
    (staged / "SKILL.md").write_text("BROKEN NO FRONTMATTER\n", encoding="utf-8")
    assert to.main(["stage", "apply", str(live_skill), "--date", "2026-12-19"]) == 1
    assert "# Demo" in (live_skill / "SKILL.md").read_text(encoding="utf-8")

    # Restore valid SKILL.md, edit guide, add new file, delete obsolete file.
    (staged / "SKILL.md").write_text(
        "---\nname: demo-skill\ndescription: Demo skill updated.\n---\n\n"
        "# Demo Updated\n\nSee `references/guide.md` and `references/extra.md`.\n",
        encoding="utf-8",
    )
    (staged / "references" / "guide.md").write_text("# Guide v2\n", encoding="utf-8")
    (staged / "references" / "extra.md").write_text("# Extra\n", encoding="utf-8")
    (staged / "references" / "obsolete.md").unlink()

    assert to.main(["stage", "apply", str(live_skill), "--date", "2026-12-19"]) == 0
    assert "# Demo Updated" in (live_skill / "SKILL.md").read_text(encoding="utf-8")
    assert "# Guide v2" in (live_skill / "references" / "guide.md").read_text(encoding="utf-8")
    assert (live_skill / "references" / "extra.md").is_file()
    assert not (live_skill / "references" / "obsolete.md").exists()
    assert (live_skill / "node_modules" / "pkg" / "index.js").is_file()
    backups = list((tob_root / ".backups").glob("live-demo-skill-*"))
    assert len(backups) == 1
