"""Read-only local checks and offline candidate scaffold. Never fetch or install."""

from __future__ import annotations

import argparse
import json
import os
import stat
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path

from _provenance import (
    check_source,
    nonempty,
    parse_github_url,
    repository_url,
    skill_name,
    upstream_path,
)
from _scaffold import init_candidate
from _validators import (
    check_candidate_consistency,
    check_metadata,
    check_packaged_links,
    check_test_contract,
)

__all__ = [
    "check_source", "creator_path", "init_skill", "main", "nonempty",
    "parse_github_url", "preflight", "reject_links", "repository_url",
    "skill_name", "upstream_path", "validate",
]

_MACOS_SYSTEM_LINKS: dict[str, str] = {
    "/var": "private/var", "/tmp": "private/tmp", "/etc": "private/etc"
}
_REPARSE_FLAG = int(getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400))


def _is_macos_system_link(path: Path) -> bool:
    expected = _MACOS_SYSTEM_LINKS.get(str(path))
    if sys.platform != "darwin" or expected is None:
        return False
    try:
        return os.readlink(path) == expected
    except OSError:
        return False


def _is_link_or_reparse(path: Path) -> bool:
    if path.is_symlink():
        return True
    if sys.version_info >= (3, 12) and os.path.isjunction(path):
        return True
    try:
        st = path.lstat()
    except OSError:
        return False
    raw_attrs: object = getattr(st, "st_file_attributes", 0)
    return isinstance(raw_attrs, int) and bool(raw_attrs & _REPARSE_FLAG)


def reject_links(path: Path) -> None:
    """Reject symlinks, junctions, or Windows reparse points on path or its ancestors.

    Known macOS OS-level root links (``/var``, ``/tmp``, ``/etc``) are allowed only
    when their targets match the standard system layout.

    Args:
        path: Filesystem path to inspect.

    Raises:
        ValueError: If ``path`` or any non-system ancestor is a link or reparse point.
    """
    for part in (path, *path.parents):
        if _is_macos_system_link(part):
            continue
        if _is_link_or_reparse(part):
            raise ValueError(f"Symlink/junction/reparse point is not permitted: {part}")


def preflight(output: str | os.PathLike[str], name: str) -> str:
    """Check that creating ``output/name`` is safe without writing to disk.

    Args:
        output: Parent directory path where the candidate would be created.
        name: Candidate skill directory name.

    Returns:
        Absolute target path string.

    Raises:
        ValueError: If the name is invalid, parent is invalid/linked, or target exists.
    """
    skill_name(name)
    parent = Path(os.path.abspath(output))
    reject_links(parent)
    if parent.exists() and not parent.is_dir():
        raise ValueError("Output parent is not a directory")
    target = parent / name
    if os.path.lexists(target):
        raise ValueError(f"Target already exists; choose another location: {target}")
    return str(target)


def init_skill(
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
) -> dict[str, str | list[str]]:
    """Create a minimal candidate skill scaffold using local safety guards.

    Args:
        output: Authorized parent directory path.
        name: Candidate skill directory slug name.
        repo: GitHub repository root URL.
        sha: Resolved 40-character commit SHA.
        license_id: Reviewed non-blocked license identifier.
        captured_at: Optional ISO ``YYYY-MM-DD`` capture date.
        license_path: Repository-relative path to license file.
        requested_ref: Optional requested Git branch/tag ref.
        subpath: Optional repository-relative monorepo subpath.
        resources: Optional resource subdirectories (``references``, ``scripts``, ``assets``).

    Returns:
        Summary dictionary with ``target``, ``created``, and ``next`` keys.
    """
    return init_candidate(
        output, name, repo, sha, license_id,
        captured_at=captured_at, license_path=license_path,
        requested_ref=requested_ref, subpath=subpath, resources=resources,
        preflight_fn=preflight, reject_links_fn=reject_links,
    )


def creator_path(explicit: str | os.PathLike[str] | None = None) -> Path | None:
    """Resolve the explicit creator validator script path without auto-discovery.

    Args:
        explicit: Explicitly selected creator directory path, or ``None``.

    Returns:
        Expected ``scripts/quick_validate.py`` path, or ``None`` when unselected.
    """
    return Path(explicit).resolve() / "scripts" / "quick_validate.py" if explicit else None


def _check_creator(root: Path, creator: str | os.PathLike[str] | None) -> tuple[str, str]:
    validator = creator_path(creator)
    if validator is None:
        return ("NOT TESTED", "No compatible creator CLI explicitly selected")
    if not validator.is_file():
        return ("NOT TESTED", f"Selected creator validator not found: {validator}")
    if validator.resolve().is_relative_to(root.resolve()):
        return ("FAIL", "Refusing to execute a validator from inside the candidate")
    try:
        result = subprocess.run(
            [sys.executable, "-X", "utf8", str(validator), str(root)],
            cwd=validator.parent,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=30,
            check=False,
        )
    except OSError as exc:
        return ("NOT TESTED", f"Validator could not start: {exc}")
    except subprocess.TimeoutExpired:
        return ("FAIL", f"{validator}: timed out after 30 seconds")
    output = (result.stdout + result.stderr).strip()
    missing_module = result.returncode != 0 and "ModuleNotFoundError:" in result.stderr
    status = "NOT TESTED" if missing_module else ("PASS" if result.returncode == 0 else "FAIL")
    return (status, f"{validator}; exit={result.returncode}: {output}")


def validate(
    root: str | os.PathLike[str],
    candidate: bool = False,
    creator: str | os.PathLike[str] | None = None,
) -> list[dict[str, str]]:
    """Run read-only structural and provenance checks on a skill directory.

    Args:
        root: Path to the skill directory.
        candidate: Whether to enforce candidate ``source.json`` and ``tests/cases.md`` checks.
        creator: Optional explicit creator directory containing ``scripts/quick_validate.py``.

    Returns:
        List of check result dicts with ``check``, ``status``, and ``evidence`` keys.
    """
    skill_root = Path(root).absolute()
    checks: list[dict[str, str]] = []

    def record(name: str, status: str, evidence: str) -> None:
        checks.append({"check": name, "status": status, "evidence": evidence})

    def run(name: str, operation: Callable[[], str]) -> None:
        try:
            record(name, "PASS", operation() or "Local check completed")
        except (ValueError, OSError, TypeError, KeyError) as exc:
            record(name, "FAIL", str(exc))

    try:
        reject_links(skill_root)
        if not skill_root.is_dir():
            raise ValueError("Skill directory does not exist")
        for child in skill_root.rglob("*"):
            if _is_link_or_reparse(child):
                raise ValueError(f"Symlink/junction/reparse point is not permitted: {child}")
    except (OSError, ValueError) as exc:
        record("local-tree", "FAIL", str(exc))
        return checks

    if not (skill_root / "SKILL.md").is_file():
        record("manifest-file", "FAIL", "Required SKILL.md file is missing")
        return checks

    run("packaged-links", lambda: check_packaged_links(skill_root))
    creator_status, creator_evidence = _check_creator(skill_root, creator)
    record("creator-structure", creator_status, creator_evidence)
    meta_status, meta_evidence = check_metadata(skill_root)
    record("metadata", meta_status, meta_evidence)

    if candidate:
        source_raw: object = None

        def check_source_file() -> str:
            nonlocal source_raw
            source_raw = json.loads((skill_root / "source.json").read_text(encoding="utf-8-sig"))
            return check_source(source_raw)

        run("source-shape", check_source_file)
        run("test-contract", lambda: check_test_contract(skill_root))
        run("candidate-consistency", lambda: check_candidate_consistency(skill_root, source_raw))
        record(
            "provenance-license-review",
            "NOT TESTED",
            "Verify remote SHA, file evidence and actual reuse rights",
        )
    record("commands-and-task-behavior", "NOT TESTED", "Review and exercise commands separately")
    record(
        "host-discovery-and-triggers",
        "NOT TESTED",
        "Requires discovery and invocation trials on each target host",
    )
    return checks


def main(argv: list[str] | None = None) -> int:
    """CLI entry point for ``url``, ``preflight``, ``init``, and ``validate`` subcommands.

    Args:
        argv: Optional argument list; defaults to ``sys.argv[1:]``.

    Returns:
        Exit code ``0`` when no check failed, or ``1`` on failure.
    """
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    url_p = sub.add_parser("url")
    url_p.add_argument("repository")
    url_p.add_argument("--allow-subpath", action="store_true")
    pre = sub.add_parser("preflight")
    pre.add_argument("--output", required=True)
    pre.add_argument("--name", required=True)
    ini = sub.add_parser("init")
    ini.add_argument("--output", required=True)
    ini.add_argument("--name", required=True)
    ini.add_argument("--repo", required=True)
    ini.add_argument("--sha", required=True)
    ini.add_argument("--license", dest="license_id", required=True)
    ini.add_argument("--captured-at")
    ini.add_argument("--license-path", default="LICENSE")
    ini.add_argument("--ref", dest="requested_ref")
    ini.add_argument("--subpath")
    ini.add_argument("--resources", default="")
    val = sub.add_parser("validate")
    val.add_argument("skill")
    val.add_argument("--candidate", action="store_true")
    val.add_argument(
        "--creator",
        help="Explicit reviewed creator directory with scripts/quick_validate.py CLI; no discovery",
    )
    args = parser.parse_args(argv)
    try:
        result: (
            dict[str, str]
            | dict[str, str | bool]
            | dict[str, str | list[str]]
            | list[dict[str, str]]
        )
        if args.action == "url":
            result = (
                parse_github_url(args.repository)
                if args.allow_subpath
                else {"repository": repository_url(args.repository), "access": "NOT TESTED"}
            )
        elif args.action == "preflight":
            result = {"target": preflight(args.output, args.name), "write_access": "NOT TESTED"}
        elif args.action == "init":
            resources = tuple(args.resources.split(",")) if args.resources else ()
            result = init_skill(
                args.output,
                args.name,
                args.repo,
                args.sha,
                args.license_id,
                captured_at=args.captured_at,
                license_path=args.license_path,
                requested_ref=args.requested_ref,
                subpath=args.subpath,
                resources=resources,
            )
        else:
            result = validate(args.skill, args.candidate, args.creator)
        print(json.dumps(result, indent=2, ensure_ascii=False))
        return int(isinstance(result, list) and any(c["status"] == "FAIL" for c in result))
    except (ValueError, OSError) as exc:
        print(json.dumps({"status": "FAIL", "error": str(exc)}, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    sys.exit(main())
