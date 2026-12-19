"""Markdown observation log parsing, formatting, and monotonic numbering."""

from __future__ import annotations

import re
from datetime import date
from pathlib import Path
from typing import TypedDict

from tob_store import ARCHIVE_DIRNAME, COUNTER_FILENAME, atomic_write_text

_OBS_HEADER_RE = re.compile(r"^### Observation (\d+):\s*(.*)$", re.MULTILINE)
_STATUS_LINE_RE = re.compile(r"^\*\*Status:\*\*\s*(.+)$", re.MULTILINE)
_SKILL_LINE_RE = re.compile(r"^\*\*Skill:\*\*\s*(.+)$", re.MULTILINE)
_TYPE_LINE_RE = re.compile(r"^\*\*Type:\*\*\s*(.+)$", re.MULTILINE)
_CONF_LINE_RE = re.compile(r"^\*\*Confidence:\*\*\s*(.+)$", re.MULTILINE)
_PRINCIPLE_HEADING_RE = re.compile(r"^###\s+(.+)$", re.MULTILINE)
_DATE_RE = re.compile(r"\d{4}-\d{2}-\d{2}")


class ObservationEntry(TypedDict):
    """Parsed representation of a single observation block."""

    num: int
    title: str
    start: int
    end: int
    body: str
    status: str
    has_status_line: bool
    skill: str
    obs_type: str
    confidence: str


def split_header_and_entries(text: str) -> tuple[str, list[ObservationEntry]]:
    """Split ``log.md`` into its leading header text and parsed observation entries."""
    headers = list(_OBS_HEADER_RE.finditer(text))
    if not headers:
        return text, []
    preamble = text[: headers[0].start()]
    return preamble, parse_entries(text)


def parse_entries(text: str) -> list[ObservationEntry]:
    """Parse all ``### Observation N:`` blocks from markdown text."""
    headers = list(_OBS_HEADER_RE.finditer(text))
    entries: list[ObservationEntry] = []
    for i, match in enumerate(headers):
        start = match.start()
        end = headers[i + 1].start() if i + 1 < len(headers) else len(text)
        body = text[start:end]
        status_match = _STATUS_LINE_RE.search(body)
        skill_match = _SKILL_LINE_RE.search(body)
        type_match = _TYPE_LINE_RE.search(body)
        conf_match = _CONF_LINE_RE.search(body)
        entries.append(
            {
                "num": int(match.group(1)),
                "title": match.group(2).strip(),
                "start": start,
                "end": end,
                "body": body,
                "status": status_match.group(1).strip() if status_match else "",
                "has_status_line": status_match is not None,
                "skill": skill_match.group(1).strip() if skill_match else "unspecified",
                "obs_type": type_match.group(1).strip() if type_match else "internal",
                "confidence": conf_match.group(1).strip() if conf_match else "medium",
            }
        )
    return entries


def count_headers(text: str) -> int:
    """Count literal ``### Observation N:`` header lines in markdown text."""
    return len(_OBS_HEADER_RE.findall(text))


def is_resolved(status: str) -> bool:
    """Return True if a status value represents ACTIONED or DECLINED."""
    return status.startswith("ACTIONED") or status.startswith("DECLINED")


def resolved_date(status: str) -> str | None:
    """Extract the ``YYYY-MM-DD`` resolution date from a status string."""
    match = _DATE_RE.search(status)
    return match.group(0) if match else None


def _max_number_in_text(text: str) -> int:
    nums = [int(m.group(1)) for m in _OBS_HEADER_RE.finditer(text)]
    return max(nums) if nums else 0


def next_observation_number(base_dir: Path, active_text: str) -> int:
    """Compute the next monotonic observation number across counter, log, and archives."""
    highest = _max_number_in_text(active_text)
    counter_path = base_dir / COUNTER_FILENAME
    if counter_path.is_file():
        raw = counter_path.read_text(encoding="utf-8").strip()
        if raw.isdigit():
            highest = max(highest, int(raw))
    arch = base_dir / ARCHIVE_DIRNAME
    if arch.is_dir():
        for arch_file in arch.glob("log-*.md"):
            highest = max(highest, _max_number_in_text(arch_file.read_text(encoding="utf-8")))
    return highest + 1


def save_counter(base_dir: Path, value: int) -> None:
    """Persist the latest observation counter value atomically."""
    atomic_write_text(base_dir / COUNTER_FILENAME, f"{value}\n")


def sanitize_field(value: str) -> str:
    """Escape embedded ``### Observation N:`` lines so field text cannot break parsing."""
    return _OBS_HEADER_RE.sub(lambda m: f"\\{m.group(0)}", value)


def format_observation(
    num: int,
    session_context: str,
    skill: str,
    obs_type: str,
    phase: str,
    issue: str,
    improvement: str,
    principle: str,
    confidence: str = "medium",
    title: str | None = None,
    reference_file: str | None = None,
) -> str:
    """Format a single observation entry in canonical markdown layout."""
    heading = (title.strip() if title else issue.splitlines()[0][:80]).strip()
    ref_line = f"\n**Reference file:** {sanitize_field(reference_file)}\n" if reference_file else ""
    return (
        f"\n### Observation {num}: {sanitize_field(heading)}\n\n"
        f"**Status:** OPEN\n"
        f"**Date:** {date.today().isoformat()}\n"
        f"**Session context:** {sanitize_field(session_context)}\n"
        f"**Skill:** {sanitize_field(skill)}\n"
        f"**Type:** {obs_type}\n"
        f"**Confidence:** {confidence}\n"
        f"**Phase/Area:** {sanitize_field(phase)}\n\n"
        f"**Issue:** {sanitize_field(issue)}\n\n"
        f"**Suggested improvement:** {sanitize_field(improvement)}\n\n"
        f"**Principle:** {sanitize_field(principle)}\n"
        f"{ref_line}"
    )


def parse_active_principles(principles_path: Path) -> list[str]:
    """Extract ``### ...`` principle headings from ``cross-cutting-principles.md``."""
    if not principles_path.is_file():
        return []
    text = principles_path.read_text(encoding="utf-8")
    return [m.group(1).strip() for m in _PRINCIPLE_HEADING_RE.finditer(text)]
