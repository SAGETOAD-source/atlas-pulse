"""Safe loader for gitignored config.py and credential sanitization helpers."""

from __future__ import annotations

import re

_URI_RE = re.compile(r"mongodb(?:\+srv)?://[^\s\"']+", re.IGNORECASE)
_CRED_RE = re.compile(r"://[^:@/\s]+:[^@/\s]+@", re.IGNORECASE)


def load_mongo_uri() -> str:
    """Import MONGO_URI strictly on the server from gitignored config.py."""
    from config import MONGO_URI

    if not isinstance(MONGO_URI, str) or not MONGO_URI.strip():
        raise RuntimeError("MONGO_URI in config.py is empty.")
    return MONGO_URI


def sanitize_error(err: Exception | str) -> str:
    """Strip any MongoDB URI or embedded credentials before logging or returning to clients."""
    text = str(err)
    text = _URI_RE.sub("[REDACTED_MONGO_URI]", text)
    text = _CRED_RE.sub("://[REDACTED]@", text)
    return text[:300]
