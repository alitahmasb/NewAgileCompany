"""
Fail-closed internal service authentication helper (SEC-012-01).

Pure Python standard library module so both FastAPI (`src/ai/app.py`) and
automated security tests can verify the exact fail-closed policy without
requiring external web frameworks.
"""

from __future__ import annotations

import hmac
from dataclasses import dataclass


@dataclass(frozen=True)
class ServiceAuthResult:
    allowed: bool
    status_code: int
    detail: str


def verify_internal_service_token(
    provided_token: str | None,
    configured_token: str | None,
) -> ServiceAuthResult:
    """
    SEC-012-01 (Fail-Closed):
      - If configured_token is unset or blank -> 503 Service Unavailable.
      - If provided_token is absent or does not match (constant-time) -> 401 Unauthorized.
      - Otherwise -> 200 OK.
    """
    expected = (configured_token or "").strip()
    if not expected:
        return ServiceAuthResult(
            allowed=False,
            status_code=503,
            detail="Internal service authentication is not configured (fail-closed).",
        )
    candidate = (provided_token or "").strip()
    if not candidate or not hmac.compare_digest(candidate, expected):
        return ServiceAuthResult(
            allowed=False,
            status_code=401,
            detail="Invalid internal service token.",
        )
    return ServiceAuthResult(allowed=True, status_code=200, detail="OK")
