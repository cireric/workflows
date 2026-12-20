from __future__ import annotations

from session_token import ALLOWED_SCOPES, SessionToken, compute_sig


def authorize(token: SessionToken, required_scope: str) -> bool:
    """Check whether token is valid and grants required_scope."""
    if not token.user_id:
        return False
    if token.scope not in ALLOWED_SCOPES:
        return False
    if token.sig != compute_sig(token.user_id, token.scope):
        return False

    if required_scope == "read":
        return token.scope in ("read", "write")
    return token.scope == required_scope
