from __future__ import annotations

import hashlib
from dataclasses import dataclass

ALLOWED_SCOPES = frozenset({"read", "write"})
SECRET_SALT = "prod-salt-v1"


def compute_sig(user_id: str, scope: str) -> str:
    """Compute a truncated SHA-256 signature for the given user and scope."""
    payload = f"{user_id}:{scope}:{SECRET_SALT}".encode("utf-8")
    return hashlib.sha256(payload).hexdigest()[:16]


@dataclass(frozen=True)
class SessionToken:
    raw: str
    user_id: str
    scope: str
    sig: str


def parse_token(raw: str) -> SessionToken:
    """Parse and verify an external session token string."""
    parts = raw.split(":")
    if len(parts) != 3:
        raise ValueError("malformed token")
    user_id, scope, sig = parts
    if not user_id:
        raise ValueError("empty user_id")
    if scope not in ALLOWED_SCOPES:
        raise ValueError(f"invalid scope: {scope}")
    if sig != compute_sig(user_id, scope):
        raise ValueError("invalid signature")
    return SessionToken(raw=raw, user_id=user_id, scope=scope, sig=sig)
