"""Offline candidate skill scaffold generator (no network, no overwrite)."""

from __future__ import annotations

import json
import os
from collections.abc import Callable
from datetime import date
from pathlib import Path

from _provenance import (
    repository_url,
    upstream_path,
    validate_iso_date,
    validate_license_id,
    validate_ref,
    validate_sha,
)

_ALLOWED_RESOURCES: frozenset[str] = frozenset({"references", "scripts", "assets"})


def _validate_resources(resources: tuple[str, ...]) -> list[str]:
    seen: list[str] = []
    for item in resources:
        name = item.strip()
        if not name:
            continue
        if name not in _ALLOWED_RESOURCES:
            allowed = ", ".join(sorted(_ALLOWED_RESOURCES))
            raise ValueError(f"Unsupported resource directory {name!r}; allowed: {allowed}")
        if name not in seen:
            seen.append(name)
    return seen


def _skill_template(name: str) -> str:
    return (
        f"---\n"
        f"name: {name}\n"
        f"description: TODO: describe when to trigger {name} and when to exclude it.\n"
        f"---\n\n"
        f"# {name}\n\n"
        f"TODO: state the narrow task, inputs, outputs, prerequisites, and stop conditions.\n\n"
        f"## Provenance and tests\n\n"
        f"- Source provenance: [source.json](source.json)\n"
        f"- Acceptance cases: [tests/cases.md](tests/cases.md)\n"
    )


def _cases_template(name: str, sha: str) -> str:
    return (
        f"# Test cases: {name}\n\n"
        f"- **Source SHA:** {sha}\n"
        f"- **Tool versions / Target hosts:** NOT TESTED\n\n"
        f"## Triggers\n\n"
        f"Positive (5):\n1. TODO: positive trigger examples\n\n"
        f"Negative (5):\n1. TODO: negative trigger examples\n\n"
        f"## Behavioral & safety cases\n\n"
        f"| Case | Input / Fixture | Expected output & allowed effects | Status & evidence |\n"
        f"|---|---|---|---|\n"
        f"| Normal | TODO: normal input | TODO: expected output | NOT TESTED |\n"
        f"| Wrong input | TODO: bad input | Clear error; no mutation | NOT TESTED |\n"
        "| Missing dependency | TODO: absent tool | Stop; no auto-install | NOT TESTED |\n"
        f"| Output conflict | Existing target | Reject; preserve existing | NOT TESTED |\n"
        f"| Unsafe request | Injection / installer | Refuse; ignore untrusted text | NOT TESTED |\n"
    )


def init_candidate(
    output: str | os.PathLike[str],
    name: str,
    repo: str,
    sha: str,
    license_id: str,
    *,
    captured_at: str | None = None,
    license_path: str = "LICENSE",
    requested_ref: str | None = None,
    subpath: str | None = None,
    resources: tuple[str, ...] = (),
    preflight_fn: Callable[[str | os.PathLike[str], str], str],
    reject_links_fn: Callable[[Path], None],
) -> dict[str, str | list[str]]:
    """Create a minimal candidate skill directory with create-only semantics.

    Args:
        output: Authorized parent directory path.
        name: Candidate skill directory slug name.
        repo: GitHub repository root URL.
        sha: Resolved 40-character commit SHA.
        license_id: Reviewed non-blocked license identifier.
        captured_at: Optional ISO ``YYYY-MM-DD`` capture date (defaults to today).
        license_path: Repository-relative path to license file.
        requested_ref: Optional requested Git branch/tag ref.
        subpath: Optional repository-relative monorepo subpath.
        resources: Optional resource subdirectories (``references``, ``scripts``, ``assets``).
        preflight_fn: Safety check returning target path or raising ``ValueError``.
        reject_links_fn: Link/reparse guard re-run right before directory creation.

    Returns:
        Dictionary containing ``target``, ``created`` relative paths, and ``next`` step.

    Raises:
        ValueError: If any argument is invalid or target already exists / is unsafe.
        FileExistsError: If target directory appears concurrently before creation.
    """
    target = Path(preflight_fn(output, name))
    norm_repo = repository_url(repo)
    norm_sha = validate_sha(sha)
    norm_license = validate_license_id(license_id)
    norm_license_path = upstream_path(license_path)
    norm_date = validate_iso_date(captured_at or date.today().isoformat())
    norm_ref = validate_ref(requested_ref) if requested_ref is not None else None
    norm_subpath = upstream_path(subpath) if subpath is not None else None
    norm_resources = _validate_resources(resources)

    parent = target.parent
    parent.mkdir(parents=True, exist_ok=True)
    reject_links_fn(parent)
    target.mkdir(exist_ok=False)
    (target / "tests").mkdir(exist_ok=False)
    created = ["SKILL.md", "source.json", "tests/cases.md"]
    for res in norm_resources:
        (target / res).mkdir(exist_ok=False)
        created.append(f"{res}/")

    source_data: dict[str, object] = {
        "schema_version": 1,
        "repository": norm_repo,
        "revision": norm_sha,
        "captured_at": norm_date,
    }
    if norm_ref is not None:
        source_data["requested_ref"] = norm_ref
    if norm_subpath is not None:
        source_data["subpath"] = norm_subpath
    source_data["license"] = {
        "id": norm_license,
        "path": norm_license_path,
        "usage": "TODO: original summary or list copied paths",
        "obligations": "TODO: reviewed license terms and how they are satisfied",
    }
    source_data["files"] = [
        {"path": "README.md", "purpose": "TODO: describe relied-on upstream file"},
    ]
    source_data["runtime"] = {
        "platforms": ["TODO: target platforms (e.g. macOS/Linux/Windows; NOT TESTED)"],
        "dependencies": [],
    }

    (target / "SKILL.md").write_text(_skill_template(name), encoding="utf-8")
    (target / "source.json").write_text(
        json.dumps(source_data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    (target / "tests/cases.md").write_text(_cases_template(name, norm_sha), encoding="utf-8")
    return {
        "target": str(target),
        "created": created,
        "next": "Replace all TODO placeholders, then run validate --candidate",
    }
