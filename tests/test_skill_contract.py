"""Skill directory contract tests.

These tests are the repository's structural guardrail: every skill directory
must carry a valid ``SKILL.md`` whose name matches its directory, and skill
names must be unique across the global, pi and dsh scopes.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[1]
SKILL_ROOTS = (
    ROOT / "skills",
    ROOT / "pi" / "skills",
    ROOT / "dsh" / "skills",
)
NAME_PATTERN = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


def _skill_dirs() -> list[Path]:
    """Return every skill directory below the repository skill roots."""
    dirs: list[Path] = []
    for root in SKILL_ROOTS:
        dirs.extend(path for path in sorted(root.iterdir()) if path.is_dir())
    return dirs


def _front_matter(path: Path) -> dict[str, object]:
    """Return the YAML front matter of a ``SKILL.md`` file."""
    text = path.read_text(encoding="utf-8")
    parts = text.split("---", 2)
    assert len(parts) == 3, f"missing front matter: {path}"
    assert not parts[0].strip(), f"content before front matter: {path}"
    data: object = yaml.safe_load(parts[1])
    assert isinstance(data, dict), f"front matter is not a mapping: {path}"
    return {str(key): value for key, value in data.items()}


@pytest.mark.parametrize(
    "root",
    SKILL_ROOTS,
    ids=lambda path: str(path.relative_to(ROOT)),
)
def test_every_skill_directory_has_skill_md(root: Path) -> None:
    """Every direct child of a skill root is a skill directory with SKILL.md."""
    assert root.is_dir(), f"missing skill root: {root}"
    children = [path for path in root.iterdir() if path.is_dir()]
    assert children, f"no skill directories found in {root}"
    missing = [
        str(path.relative_to(ROOT)) for path in children if not (path / "SKILL.md").is_file()
    ]
    assert missing == [], f"skill directories without SKILL.md: {missing}"


def test_skill_names_match_directories_and_are_unique() -> None:
    """Front matter names are valid slugs, match the directory, and are unique."""
    seen: dict[str, Path] = {}
    for directory in _skill_dirs():
        front_matter = _front_matter(directory / "SKILL.md")
        name = front_matter.get("name")
        assert isinstance(name, str), f"missing name: {directory}"
        assert NAME_PATTERN.fullmatch(name), f"invalid skill name: {name!r}"
        assert name == directory.name, f"{name!r} != {directory.name!r}"
        assert name not in seen, f"duplicate skill name {name!r}: {seen[name]} and {directory}"
        seen[name] = directory


def test_skill_descriptions_are_non_empty() -> None:
    """Every SKILL.md front matter carries a non-empty description."""
    for directory in _skill_dirs():
        front_matter = _front_matter(directory / "SKILL.md")
        description = front_matter.get("description")
        assert isinstance(description, str), f"missing description: {directory}"
        assert description.strip(), f"empty description: {directory}"
