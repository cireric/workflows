# LLM Anti-Patterns: Default Habits vs. Good Taste

Consult this file only when building or refactoring and unsure whether a design
is earning its cost. Each pattern targets a concrete habit LLMs slip into under
task pressure.

## 1. Speculative registry / strategy for an imaginary second backend

**LLM default:** A stakeholder mentions "maybe we'll support webhooks or S3
later," so the agent creates `Notifier(Protocol)`, `EmailNotifier`,
`NOTIFIERS = {"email": ...}`, and a `--channel` config flag before any second
channel exists.

**Better taste:** Separate the domain decision (`select_recipients`) from the
current transport (`send_email`), and have the entrypoint call `send_email`
directly. Wait until the second backend's real contract is known—an async
webhook or batch queue may need a different payload and retry contract, so an
early synchronous protocol will have to be replaced anyway.

## 2. Duplicated validation across outer and core layers

**LLM default:** Check `min_score > max_score` in the HTTP/CLI parser AND check
it again in the core query function "to be safe," leaving two copies of the
same rule that drift over time.

**Better taste:** Validate once at the authoritative core boundary (raising a
clear domain error eagerly before starting I/O or streaming partial output),
and translate that error at the outer edge (e.g., HTTP 400 or CLI usage error).

## 3. Shared mutable `ctx` bag replacing explicit data flow

**LLM default:** Shorten a 30-line linear workflow by introducing a mutable
`SyncContext(raw, store, items=[], count=0)` and splitting into
`_decode(ctx) -> None`, `_apply(ctx) -> None`, `_report(ctx) -> None`.

**Better taste:** Keep the cohesive 30-line linear flow inline—or extract only
a pure step with explicit inputs and return values (`items = _decode(raw)`).
Mutable context bags hide call-order dependencies, couple pure logic to I/O
handles (`store`), and force readers to jump into every helper to see what
changed.

## 4. Parameterizing a fixed business rule

**LLM default:** Spec says "skip archived accounts," so the agent adds
`include_archived: bool = False` or `excluded_states: set[str]` just in case.

**Better taste:** Encode the fixed rule directly in the domain function. Add a
parameter only when a real caller needs that choice; until then it creates
unused branches, extra docs, and test combinations with zero benefit.

## 5. Positional optional bounds and exposed unvalidated helpers

**LLM default:** `list_events(events, after=None, before=None)` accepting
optional bounds positionally, plus a module-level `_stream_events(...)` helper
sitting outside the input validation guard.

**Better taste:** Make optional bounds or flags keyword-only
(`list_events(events, *, after=None, before=None)`) so ambiguous calls like
`list_events(events, ts)` fail fast, and nest the lazy generator inside the
validated function so no caller can bypass the guard.

## 6. Silent fallback swallowing real failures

**LLM default:** Normalize missing fields with `labels or []` or add
`if account is None: return` inside an operation that promises delivery or
partial updates.

**Better taste:** Keep `absent` (leave unchanged), `null` (clear), and `[]`
(set empty) distinct until the policy owner decides, and surface unexpected
failures rather than collapsing a timeout or missing record into empty success.
