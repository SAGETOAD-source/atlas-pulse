"""Loopback Host/Origin validation (ASVS V3.5 / V4.4.2) and security headers (ASVS V3.4)."""

from __future__ import annotations

from urllib.parse import urlparse

from fastapi import HTTPException, Request, WebSocket, status
from starlette.middleware.base import BaseHTTPMiddleware

ALLOWED_LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1", "[::1]"})

CSP_HEADER = (
    "default-src 'self'; "
    "script-src 'self'; "
    "style-src 'self'; "
    "font-src 'self'; "
    "img-src 'self'; "
    "connect-src 'self' ws://127.0.0.1:* ws://localhost:*; "
    "object-src 'none'; "
    "base-uri 'none'; "
    "frame-ancestors 'none'"
)


def _split_host_header(raw_host: str | None) -> tuple[str, int | None]:
    if not raw_host:
        return "", None
    host = raw_host.strip().lower()
    if host.startswith("["):
        end = host.find("]")
        if end == -1:
            return "", None
        name = host[1:end]
        rest = host[end + 1 :]
        port = int(rest[1:]) if rest.startswith(":") and rest[1:].isdigit() else None
        return name, port
    if ":" in host:
        name, port_str = host.rsplit(":", 1)
        if not port_str.isdigit():
            return "", None
        return name, int(port_str)
    return host, None


def is_valid_loopback_host(host_header: str | None) -> bool:
    name, _ = _split_host_header(host_header)
    return name in ALLOWED_LOOPBACK_HOSTS or f"[{name}]" in ALLOWED_LOOPBACK_HOSTS


def is_valid_loopback_origin(origin_header: str | None, host_header: str | None) -> bool:
    if not origin_header:
        return False
    parsed = urlparse(origin_header.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        return False
    origin_host = parsed.hostname.lower()
    if origin_host not in {"127.0.0.1", "localhost", "::1"}:
        return False
    req_name, req_port = _split_host_header(host_header)
    if req_port is not None and parsed.port is not None and req_port != parsed.port:
        return False
    if req_name and req_name != origin_host and not (
        req_name in {"127.0.0.1", "localhost"} and origin_host in {"127.0.0.1", "localhost"}
    ):
        return False
    return True


def verify_post_host_and_origin(request: Request) -> None:
    """Enforce loopback Host and Origin on every state-changing POST endpoint."""
    host = request.headers.get("host")
    origin = request.headers.get("origin")
    if not is_valid_loopback_host(host):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden Host header: local loopback host required.",
        )
    if not is_valid_loopback_origin(origin, host):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden or missing Origin header: same-origin loopback required.",
        )


def verify_ws_host_and_origin(websocket: WebSocket) -> bool:
    """Validate Host and Origin during WebSocket handshake (ASVS 4.4.2)."""
    host = websocket.headers.get("host")
    origin = websocket.headers.get("origin")
    return is_valid_loopback_host(host) and is_valid_loopback_origin(origin, host)


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Apply baseline security headers and prevent caching of API responses."""

    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Content-Security-Policy"] = CSP_HEADER
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response
