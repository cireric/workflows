"""Markdown, metadata, test-contract, and cross-file validators for github-to-skill."""

from __future__ import annotations

import re
from pathlib import Path
from urllib.parse import unquote, urlsplit

from _provenance import nonempty, reject_placeholder, skill_name

_STANDARD_FRONTMATTER_KEYS: frozenset[str] = frozenset(
    {"name", "description", "license", "compatibility", "metadata", "allowed-tools"}
    | {"disable-model-invocation", "argument-hint"}
)
_FENCED_CODE_RE = re.compile(r"(?ms)^[ \t]*(`{3,}|~{3,})[^\n]*\n.*?^[ \t]*\1[ \t]*$")
_INLINE_CODE_RE = re.compile(r"`[^`\n]+`")
_INLINE_LINK_RE = re.compile(r"\[[^\]\n]*\]\(([^)\n]+)\)")
_FULL_SHA_RE = re.compile(r"[0-9a-fA-F]{40}")


def _strip_code(markdown: str) -> str:
    return _INLINE_CODE_RE.sub("", _FENCED_CODE_RE.sub("", markdown))


def _local_link_targets(md: Path, root: Path, root_resolved: Path) -> list[Path]:
    rel_md = md.relative_to(root).as_posix()
    text = _strip_code(md.read_text(encoding="utf-8-sig"))
    targets: list[Path] = []
    for raw_target in _INLINE_LINK_RE.findall(text):
        target = raw_target.strip()
        if not target.startswith("<"):
            target = target.split(None, 1)[0]
        target = target.strip("<>")
        parsed = urlsplit(target)
        if parsed.scheme in {"https", "http", "mailto"} or target.startswith("#"):
            continue
        if parsed.scheme or parsed.netloc or "\\" in target or not parsed.path:
            raise ValueError(f"Unsafe local link in {rel_md}: {target}")
        resolved = (md.parent / unquote(parsed.path)).resolve()
        if not resolved.is_relative_to(root_resolved) or not resolved.exists():
            raise ValueError(f"Missing/escaping packaged link in {rel_md}: {target}")
        targets.append(resolved)
    return targets


def check_packaged_links(root: Path) -> str:
    """Verify inline Markdown links resolve within the skill root relative to their file.

    Args:
        root: Skill root directory path.

    Returns:
        Summary string counting validated links and noting any unlinked resource files.

    Raises:
        ValueError: If a local link is unsafe, missing, or escapes ``root``.
    """
    root_resolved = root.resolve()
    linked_paths: set[Path] = set()
    count = 0
    for md in root.rglob("*.md"):
        targets = _local_link_targets(md, root, root_resolved)
        linked_paths.update(targets)
        count += len(targets)
    orphans = sorted(
        f.relative_to(root).as_posix()
        for folder in ("references", "assets")
        if (root / folder).is_dir()
        for f in (root / folder).rglob("*")
        if f.is_file()
        and not f.name.startswith(".")
        and "__pycache__" not in f.parts
        and f.resolve() not in linked_paths
    )
    msg = f"{count} packaged inline links exist within skill root; remote links not fetched"
    if orphans:
        msg += f"; note: {len(orphans)} unlinked file(s): {', '.join(orphans[:5])}"
    return msg


def check_test_contract(root: Path) -> str:
    """Verify that ``tests/cases.md`` exists, is non-empty, and has no TODO placeholders.

    Args:
        root: Skill root directory path.

    Returns:
        Summary message when valid.

    Raises:
        ValueError: If ``tests/cases.md`` is missing, empty, or contains placeholders.
    """
    cases = root / "tests/cases.md"
    if not cases.is_file():
        raise ValueError("Missing tests/cases.md")
    text = cases.read_text(encoding="utf-8-sig")
    if not text.strip():
        raise ValueError("tests/cases.md is empty")
    reject_placeholder("tests/cases.md", text)
    return "tests/cases.md exists and is nonempty"


def check_metadata(root: Path) -> tuple[str, str]:
    """Validate ``SKILL.md`` YAML frontmatter when PyYAML is available.

    Args:
        root: Skill root directory path.

    Returns:
        Tuple of ``(status, evidence)`` with status ``PASS``, ``FAIL``, or ``NOT TESTED``.
    """
    try:
        import yaml
    except ImportError:
        return ("NOT TESTED", "PyYAML unavailable; install only with authorization")
    try:
        content = (root / "SKILL.md").read_text(encoding="utf-8-sig")
        match = re.match(r"\A---\r?\n(.*?)\r?\n---(?:\r?\n|$)", content, re.S)
        if not match:
            raise ValueError("Missing YAML frontmatter")
        try:
            parsed: object = yaml.safe_load(match[1])
        except yaml.YAMLError as exc:
            raise ValueError(str(exc)) from exc
        meta = nonempty(parsed, ("name", "description"))
        assert isinstance(parsed, dict)
        extra = sorted(str(k) for k in parsed if str(k) not in _STANDARD_FRONTMATTER_KEYS)
        if extra:
            raise ValueError(
                f"Non-standard frontmatter keys (keep host metadata outside SKILL.md): "
                f"{', '.join(extra)}"
            )
        skill_name(meta["name"])
        if meta["name"] != root.name or len(meta["description"]) > 1024:
            raise ValueError("Name must match folder; description must be 1–1024 characters")
        reject_placeholder("description", meta["description"])
    except (ValueError, OSError, TypeError, KeyError) as exc:
        return ("FAIL", str(exc))
    line_count = len(content.splitlines())
    evidence = f"Nonempty metadata; name equals directory (SKILL.md: {line_count} lines)"
    if line_count > 200:
        evidence += "; consider trimming >200 lines"
    return ("PASS", evidence)


def check_candidate_consistency(root: Path, source_data: object) -> str:
    """Verify cross-file links and revision SHA alignment for a candidate skill.

    Args:
        root: Candidate skill root directory path.
        source_data: Parsed JSON content of ``source.json`` (or ``None`` if unreadable).

    Returns:
        Confirmation summary when all cross-file checks pass.

    Raises:
        ValueError: If ``SKILL.md`` omits required links or ``tests/cases.md`` lacks the SHA.
    """
    linked = set(_local_link_targets(root / "SKILL.md", root, root.resolve()))
    missing = [
        rel for rel in ("source.json", "tests/cases.md") if (root / rel).resolve() not in linked
    ]
    if missing:
        raise ValueError(f"SKILL.md must link to: {', '.join(missing)}")
    if isinstance(source_data, dict):
        revision: object = source_data.get("revision")
        if isinstance(revision, str) and _FULL_SHA_RE.fullmatch(revision):
            cases = root / "tests/cases.md"
            if cases.is_file():
                text = cases.read_text(encoding="utf-8-sig")
                if revision.lower() not in text.lower():
                    raise ValueError(
                        f"tests/cases.md must record source.json revision {revision}"
                    )
    return "SKILL.md links source.json and tests/cases.md; revision SHA matches"
