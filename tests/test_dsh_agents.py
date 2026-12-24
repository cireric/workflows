"""Structural anti-rot guardrails for DSH always-loaded instructions."""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DSH_AGENTS_MD = ROOT / "dsh" / "AGENTS-dsh.md"
DSH_LSP_DOC = ROOT / "dsh" / "docs" / "lsp-setup.md"
DSH_EVALS_JSON = ROOT / "dsh" / "evals" / "agents-tool-selection.json"

MAX_AGENTS_LINES = 35
FORBIDDEN_PATTERNS = (
    "gh_grep",
    "Git Bash/MSYS",
    "list_mcp_resources('<server>')",
)


def test_dsh_agents_md_concise_and_clean() -> None:
    """Keep dsh/AGENTS-dsh.md under the line budget and free of retired patterns."""
    assert DSH_AGENTS_MD.is_file(), f"missing file: {DSH_AGENTS_MD}"
    text = DSH_AGENTS_MD.read_text(encoding="utf-8")
    lines = text.splitlines()
    assert len(lines) <= MAX_AGENTS_LINES, (
        f"dsh/AGENTS-dsh.md has {len(lines)} lines (budget: <= {MAX_AGENTS_LINES})"
    )
    for pattern in FORBIDDEN_PATTERNS:
        assert pattern not in text, f"retired pattern found in dsh/AGENTS-dsh.md: {pattern!r}"


def test_dsh_ops_doc_and_evals_exist() -> None:
    """Ensure zero-context ops docs and regression evals stay intact and valid."""
    assert DSH_LSP_DOC.is_file(), f"missing file: {DSH_LSP_DOC}"
    assert DSH_LSP_DOC.read_text(encoding="utf-8").strip(), "empty LSP setup doc"

    assert DSH_EVALS_JSON.is_file(), f"missing file: {DSH_EVALS_JSON}"
    raw: object = json.loads(DSH_EVALS_JSON.read_text(encoding="utf-8"))
    assert isinstance(raw, dict), "evals JSON root must be an object"
    evals = raw.get("evals")
    assert isinstance(evals, list), "evals JSON must contain an 'evals' list"
    assert len(evals) >= 4, f"expected at least 4 eval cases, got {len(evals)}"
    for item in evals:
        assert isinstance(item, dict), "each eval case must be an object"
        prompt = item.get("prompt")
        expectations = item.get("expectations")
        assert isinstance(prompt, str) and prompt.strip(), "eval case missing prompt"
        assert isinstance(expectations, list) and expectations, "eval case missing expectations"
        assert all(isinstance(exp, str) and exp.strip() for exp in expectations), (
            "eval expectations must be non-empty strings"
        )
