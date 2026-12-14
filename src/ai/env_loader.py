"""
Pure-stdlib environment loader and runtime flags for the private Python AI service
(ADR-011, ADR-012, PR #10).

- Loads `.env` from the repository root (or `ENV_FILE`) without overriding already-exported
  process environment variables.
- Fails closed by default for `REQUIRE_SQLITE_VEC`: unless explicitly set to `false`/`0`/`no`,
  the FastAPI service requires the native `sqlite-vec` extension instead of silently falling back
  to BLOB cosine scanning.
"""

from __future__ import annotations

import os
from collections.abc import Mapping, MutableMapping
from pathlib import Path

_FALSE_VALUES = {"false", "0", "no", "off"}


def load_dotenv_if_present(
    env_path: str | Path | None = None,
    environ: MutableMapping[str, str] | None = None,
) -> Path | None:
    """
    Parse simple KEY=VALUE lines from `.env` into `environ` without overwriting existing keys.
    Returns the loaded Path if found, otherwise None. Never prints or logs values.
    """
    target_env = os.environ if environ is None else environ
    if env_path is not None:
        candidate = Path(env_path)
    else:
        explicit = target_env.get("ENV_FILE", "").strip()
        if explicit:
            candidate = Path(explicit)
        else:
            # Default to repository root `.env` relative to `src/ai/env_loader.py`
            candidate = Path(__file__).resolve().parents[2] / ".env"

    if not candidate.is_file():
        return None

    for raw_line in candidate.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export ") :].strip()
        if "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if not key:
            continue
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        if key not in target_env:
            target_env[key] = value
    return candidate


def is_sqlite_vec_required(environ: Mapping[str, str] | None = None) -> bool:
    """
    Returns True by default (fail-closed) so starting Uvicorn without exporting
    REQUIRE_SQLITE_VEC cannot silently fall back to SQLite BLOB scanning.
    Set REQUIRE_SQLITE_VEC=false explicitly only for non-sqlite-vec unit/container tests.
    """
    source = os.environ if environ is None else environ
    raw = source.get("REQUIRE_SQLITE_VEC", "").strip().lower()
    if not raw:
        return True
    return raw not in _FALSE_VALUES
