from __future__ import annotations

import json

from authz import authorize
from session_token import SessionToken


def process_queued_job(raw_message: str) -> bool:
    """Legacy queue consumer that hydrates SessionToken directly from JSON."""
    payload = json.loads(raw_message)
    token = SessionToken(
        raw=payload.get("raw", ""),
        user_id=payload.get("uid", ""),
        scope=payload.get("scope", ""),
        sig=payload.get("sig", ""),
    )
    if not authorize(token, "write"):
        return False
    # ... run job ...
    return True
