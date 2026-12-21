"""Pure provenance, URL, and scalar validators for github-to-skill."""

from __future__ import annotations

import re
from datetime import date
from pathlib import PurePosixPath

_PLACEHOLDER_SHAS: frozenset[str] = frozenset(
    {"0" * 40, "0123456789abcdef0123456789abcdef01234567"}
)
_BLOCKED_LICENSES: frozenset[str] = frozenset(
    {"UNKNOWN", "NOASSERTION", "NONE", "UNLICENSED", "ALL RIGHTS RESERVED", "PROPRIETARY", "TBD"}
    | {"N/A"}
)
_PLACEHOLDER_RE = re.compile(
    r"<(?:40-char-commit-sha|OWNER/REPO|candidate-name|YYYY-MM-DD)>|\bTODO:"
)
_ISO_DATE_RE = re.compile(r"\d{4}-\d{2}-\d{2}")


def has_placeholder(text: str) -> str | None:
    """Return the first unresolved template placeholder in ``text``, or ``None``.

    Args:
        text: Text content to inspect.

    Returns:
        Matched placeholder token, or ``None`` if clean.
    """
    match = _PLACEHOLDER_RE.search(text)
    return match.group(0) if match else None


def reject_placeholder(label: str, text: str) -> None:
    """Raise ``ValueError`` if ``text`` contains an unresolved template placeholder.

    Args:
        label: Field or file label for error reporting.
        text: Text content to inspect.

    Raises:
        ValueError: If a placeholder token is found.
    """
    token = has_placeholder(text)
    if token is not None:
        raise ValueError(f"Unresolved placeholder {token!r} in {label}")


def repository_url(value: str) -> str:
    """Validate and normalize an HTTPS GitHub repository root URL.

    Args:
        value: Candidate GitHub repository URL.

    Returns:
        Normalized ``https://github.com/OWNER/REPO`` URL without ``.git`` or trailing slash.

    Raises:
        ValueError: If the URL is not a valid GitHub repository root URL.
    """
    match = re.fullmatch(
        r"https://github\.com/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))/([A-Za-z0-9_.-]+)/?",
        value,
        re.IGNORECASE,
    )
    if not match:
        raise ValueError(
            "Expected HTTPS GitHub repository root without credentials, ref, query or fragment"
        )
    owner, repo = match.groups()
    if owner.endswith("-") or "--" in owner:
        raise ValueError("Invalid GitHub owner name")
    if repo.lower().endswith(".git"):
        repo = repo[:-4]
    if not repo or repo in {".", ".."} or len(repo) > 100:
        raise ValueError("Invalid repository name")
    return f"https://github.com/{owner}/{repo}"


def parse_github_url(value: str) -> dict[str, str | bool]:
    """Parse a GitHub root or ``tree/`` / ``blob/`` URL without guessing branch slashes.

    Args:
        value: HTTPS GitHub repository URL (root, ``tree``, or ``blob``).

    Returns:
        Structured dictionary describing repository root and optional raw ref/path.

    Raises:
        ValueError: If the URL is invalid or contains unsafe segments.
    """
    match = re.fullmatch(
        r"https://github\.com/([A-Za-z0-9-]{1,39})/([A-Za-z0-9_.-]+)(?:/(tree|blob)/(.+))?/?",
        value,
        re.IGNORECASE,
    )
    if not match:
        raise ValueError("Expected HTTPS GitHub repository root, tree/, or blob/ URL")
    owner, repo, kind, raw_path = match.groups()
    root_url = repository_url(f"https://github.com/{owner}/{repo}")
    if kind is None:
        return {"repository": root_url, "kind": "root", "access": "NOT TESTED"}
    cleaned = upstream_path(raw_path.removesuffix("/"))
    return {
        "repository": root_url,
        "kind": kind.lower(),
        "raw_path": cleaned,
        "needs_ref_resolution": True,
        "note": "Branch/tag names may contain '/'; resolve ref vs subpath remotely",
        "access": "NOT TESTED",
    }


def skill_name(value: str) -> str:
    """Validate a skill slug name.

    Args:
        value: Candidate skill name.

    Returns:
        The validated skill name.

    Raises:
        ValueError: If the name does not match the 1-64 char slug format.
    """
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", value) or len(value) > 64:
        raise ValueError("Skill name must be 1–64 lowercase alphanumeric/hyphen characters")
    return value


def upstream_path(value: object) -> str:
    """Validate a repository-relative POSIX path string.

    Args:
        value: Path value from source provenance or URL subpath.

    Returns:
        Validated relative path string.

    Raises:
        ValueError: If the value is unsafe, absolute, or contains traversal segments.
    """
    if not isinstance(value, str) or not value or re.search(r"[\\:#?\x00-\x1f]", value):
        raise ValueError("Invalid upstream relative path")
    if PurePosixPath(value).is_absolute() or any(p in {"", ".", ".."} for p in value.split("/")):
        raise ValueError("Upstream paths must stay repository-relative")
    return value


def validate_sha(value: str) -> str:
    """Validate a full, non-placeholder 40-character hexadecimal commit SHA.

    Args:
        value: Commit SHA string.

    Returns:
        Validated commit SHA.

    Raises:
        ValueError: If not 40 hex chars or matches a known placeholder.
    """
    if not re.fullmatch(r"[0-9a-fA-F]{40}", value):
        raise ValueError("Expected full 40-character commit SHA (authenticity needs remote review)")
    if value.lower() in _PLACEHOLDER_SHAS:
        raise ValueError("Placeholder commit SHA is not permitted")
    return value


def validate_iso_date(value: str) -> str:
    """Validate a strict ``YYYY-MM-DD`` calendar date string.

    Args:
        value: Date string to validate.

    Returns:
        Validated date string.

    Raises:
        ValueError: If format is not ``YYYY-MM-DD`` or date is invalid.
    """
    if not _ISO_DATE_RE.fullmatch(value):
        raise ValueError("captured_at must use YYYY-MM-DD format")
    date.fromisoformat(value)
    return value


def validate_license_id(value: str) -> str:
    """Validate that a license identifier is resolved and non-blocked.

    Args:
        value: License identifier string (e.g. ``MIT``).

    Returns:
        Trimmed license identifier.

    Raises:
        ValueError: If empty, unresolved, or explicitly restrictive.
    """
    cleaned = value.strip()
    if not cleaned or cleaned.upper() in _BLOCKED_LICENSES:
        raise ValueError("Unresolved or restrictive license blocks construction")
    return cleaned


def validate_ref(value: object) -> str:
    """Validate a requested Git ref name (branch, tag, or commit prefix).

    Args:
        value: Ref string from ``source.json`` or CLI options.

    Returns:
        Validated ref string.

    Raises:
        ValueError: If blank, contains whitespace/control chars, ``..``, or leading/trailing ``/.``.
    """
    if not isinstance(value, str) or not value or re.search(r"[\s\x00-\x1f]", value):
        raise ValueError("Invalid requested_ref")
    if ".." in value or value[0] in "/." or value[-1] in "/.":
        raise ValueError("Invalid requested_ref")
    return value


def nonempty(obj: object, keys: tuple[str, ...]) -> dict[str, str]:
    """Ensure ``obj`` is a mapping containing non-empty string values for ``keys``.

    Args:
        obj: Parsed object to check.
        keys: Required mapping keys.

    Returns:
        Dictionary mapping each required key to its validated string value.

    Raises:
        ValueError: If ``obj`` is not a dict or any required key is missing/blank.
    """
    if not isinstance(obj, dict):
        raise ValueError(f"Required nonempty text fields: {', '.join(keys)}")
    values: dict[str, str] = {}
    for key in keys:
        val: object = obj.get(key)
        if not isinstance(val, str) or not val.strip():
            raise ValueError(f"Required nonempty text fields: {', '.join(keys)}")
        values[key] = val
    return values


def _check_extra_license_paths(license_raw: object, primary_path: str) -> None:
    if not isinstance(license_raw, dict):
        return
    extra: object = license_raw.get("extra_paths")
    if extra is None:
        return
    if not isinstance(extra, list):
        raise ValueError("license.extra_paths must be a list of repository-relative paths")
    seen: set[str] = {primary_path}
    for item in extra:
        rel = upstream_path(item)
        if rel in seen:
            raise ValueError(f"Duplicate license path: {rel}")
        seen.add(rel)


def check_source(data: object) -> str:
    """Validate candidate ``source.json`` provenance shape and gate constraints.

    Args:
        data: Parsed JSON content of ``source.json``.

    Returns:
        Human-readable summary of the validated provenance.

    Raises:
        ValueError: If provenance fields, SHA, date, license, files, or runtime are invalid.
    """
    if (
        not isinstance(data, dict)
        or type(data.get("schema_version")) is not int
        or data["schema_version"] != 1
    ):
        raise ValueError("Expected source schema_version 1")
    top = nonempty(data, ("repository", "revision", "captured_at"))
    repository_url(top["repository"])
    validate_sha(top["revision"])
    validate_iso_date(top["captured_at"])
    if data.get("requested_ref") is not None:
        validate_ref(data["requested_ref"])
    subpath_note = ""
    if data.get("subpath") is not None:
        subpath_note = f"; subpath={upstream_path(data['subpath'])}"
    license_raw: object = data.get("license")
    license_info = nonempty(license_raw, ("id", "path", "usage", "obligations"))
    license_id = validate_license_id(license_info["id"])
    primary_license_path = upstream_path(license_info["path"])
    _check_extra_license_paths(license_raw, primary_license_path)
    for key in ("usage", "obligations"):
        reject_placeholder(f"license.{key}", license_info[key])
    files: object = data.get("files")
    if not isinstance(files, list) or not files:
        raise ValueError("At least one source file is required")
    paths: set[str] = set()
    for item in files:
        entry = nonempty(item, ("path", "purpose"))
        rel = upstream_path(entry["path"])
        if rel in paths:
            raise ValueError(f"Duplicate source file path: {rel}")
        reject_placeholder(f"files[{rel}].purpose", entry["purpose"])
        paths.add(rel)
    runtime: object = data.get("runtime")
    if not isinstance(runtime, dict):
        raise ValueError("runtime must describe platforms and dependencies")
    platforms: object = runtime.get("platforms")
    if not isinstance(platforms, list) or not platforms:
        raise ValueError("runtime.platforms must be a nonempty text list")
    for p in platforms:
        if not isinstance(p, str) or not p.strip():
            raise ValueError("runtime.platforms must be a nonempty text list")
        reject_placeholder("runtime.platforms", p)
    dependencies: object = runtime.get("dependencies")
    if not isinstance(dependencies, list):
        raise ValueError("runtime.dependencies must be a list")
    for dep in dependencies:
        dep_info = nonempty(dep, ("name", "version", "check", "evidence"))
        if dep_info["evidence"] not in paths:
            raise ValueError("Dependency evidence must reference a listed source file")
    return (
        f"schema v1; {license_id}; {len(paths)} files; "
        f"{len(dependencies)} dependencies{subpath_note}"
    )
