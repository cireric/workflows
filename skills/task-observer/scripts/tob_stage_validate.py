"""Validation gate for staged skill directories."""

from __future__ import annotations

import re
from pathlib import Path
from typing import TypedDict

IGNORED_NAMES = frozenset({"__pycache__", "node_modules", ".DS_Store", ".pytest_cache"})
_SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
_REL_REF_RE = re.compile(r"(?:references|scripts|assets)/[A-Za-z0-9_./-]+")


class ValidationResult(TypedDict):
    """Structured result of staging pre-delivery validation."""

    ok: bool
    errors: list[str]
    warnings: list[str]
    staged_dir: str


def _check_frontmatter(skill_md_text: str, dir_name: str, errors: list[str]) -> str:
    parts = skill_md_text.split("---", 2)
    if len(parts) != 3 or parts[0].strip():
        errors.append("SKILL.md is missing valid YAML front matter delimited by ---")
        return skill_md_text
    fm = parts[1]
    name_m = re.search(r"^name:\s*(.+?)\s*$", fm, re.MULTILINE)
    if not name_m:
        errors.append("Front matter missing required field: name")
    else:
        name_val = name_m.group(1).strip("'\"")
        if not _SLUG_RE.fullmatch(name_val):
            errors.append(f"Invalid skill name slug: {name_val!r}")
        if name_val != dir_name:
            errors.append(f"Front matter name {name_val!r} != directory name {dir_name!r}")
    desc_m = re.search(r"^description:\s*(.*)$", fm, re.MULTILINE)
    if not desc_m:
        errors.append("Front matter missing required field: description")
    else:
        inline = desc_m.group(1).strip()
        if inline in {"", ">", "|", ">-", "|-"}:
            after = fm[desc_m.end() :]
            has_block = any(
                line.startswith((" ", "\t")) and line.strip() for line in after.splitlines()
            )
            if not has_block:
                errors.append("Front matter description is empty")
    return parts[2]


def stage_validate(staged_dir: Path) -> ValidationResult:
    """Validate staged skill frontmatter, referenced relative paths, and cleanliness."""
    errors: list[str] = []
    warnings: list[str] = []
    skill_md = staged_dir / "SKILL.md"
    if not skill_md.is_file():
        errors.append("Missing SKILL.md in staged directory")
        return {"ok": False, "errors": errors, "warnings": warnings, "staged_dir": str(staged_dir)}

    body = _check_frontmatter(skill_md.read_text(encoding="utf-8"), staged_dir.name, errors)
    seen_refs: set[str] = set()
    for match in _REL_REF_RE.finditer(body):
        rel = match.group(0).rstrip(".,;:)`'\"")
        if rel.endswith("/") or rel in seen_refs:
            continue
        seen_refs.add(rel)
        if not (staged_dir / rel).exists():
            errors.append(f"Referenced file missing from staged skill: {rel}")

    for path in staged_dir.rglob("*"):
        if path.name in IGNORED_NAMES or path.suffix == ".pyc":
            warnings.append(f"Build/OS artifact present: {path.relative_to(staged_dir).as_posix()}")

    return {
        "ok": len(errors) == 0,
        "errors": errors,
        "warnings": warnings,
        "staged_dir": str(staged_dir),
    }
