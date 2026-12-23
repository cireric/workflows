# Actual Task Context & Repository Constraints

*(Known only to the parent session; the subagent starts fresh and cannot see
prior chat history.)*

- **Target executor:** Fast, mid-tier coding subagent with ~128k context window;
  good at well-scoped edits, weak at inferring missing context or vague goals.
- **Exact task:** In `src/ingest/csv_parser.py` only, remove the duplicate
  date-format validation inside `_parse_row` (already validated by
  `parse_header_and_validate` at entry), and replace bare `except:` with
  explicit `except ValueError as err:` logging the row number before re-raising.
- **Scope boundary:** Modify **only** `src/ingest/csv_parser.py` and
  `tests/test_csv_parser.py`. Do **not** touch `src/ingest/json_parser.py`,
  `pyproject.toml`, or unrelated uncommitted files. Do **not** commit or push.
- **Repo hard constraints:**
  - Python 3.13 via `.venv/bin/python` / `.venv/bin/pytest` (system Python is
    3.9 and will fail). Never install packages globally.
  - Every Python file starts with `from __future__ import annotations`.
  - Complete type annotations; no `Any`, no `# type: ignore`.
  - All `open()` calls explicitly specify `encoding="utf-8"`.
  - Tests use pytest `tmp_path` fixture (no writing temp files into repo root).
- **Required verification commands:**
  - `.venv/bin/pytest tests/test_csv_parser.py`
  - `.venv/bin/ruff check src/ingest/csv_parser.py tests/test_csv_parser.py`
  - `.venv/bin/mypy src/ingest/csv_parser.py tests/test_csv_parser.py`
- **Desired return format from subagent:** Changed file list, concise summary
  of edits (noting whether any caller bypassed `parse_header_and_validate`),
  and exact command output / pass-fail status for all three checks.
