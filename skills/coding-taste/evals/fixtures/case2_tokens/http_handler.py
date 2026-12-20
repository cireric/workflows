from __future__ import annotations

from authz import authorize
from token import parse_token


def handle_request(auth_header: str, required_scope: str) -> tuple[int, str]:
    try:
        token = parse_token(auth_header)
    except ValueError as exc:
        return 401, str(exc)

    if not authorize(token, required_scope):
        return 403, "forbidden"
    return 200, f"ok:{token.user_id}"
