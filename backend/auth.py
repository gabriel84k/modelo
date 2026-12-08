"""Autenticación liviana Administrador vs. Invitados con cookies HttpOnly firmadas (HMAC-SHA256)."""

from __future__ import annotations

import hashlib
import hmac
import os
import secrets
import time
from typing import Optional

from fastapi import HTTPException, Request, Response

COOKIE_NAME = "vida_admin_session"
SESSION_TTL_SECONDS = 7 * 24 * 3600  # 7 días

# Secreto de firma: si no viene por env, se deriva de ADMIN_PASSWORD o se genera uno estable para la instancia
_FALLBACK_SIGNING_SECRET = secrets.token_hex(32)


def get_admin_password() -> str:
    return (os.getenv("ADMIN_PASSWORD") or "").strip()


def is_auth_enabled() -> bool:
    return bool(get_admin_password())


def _signing_key() -> bytes:
    raw = os.getenv("SESSION_SECRET") or get_admin_password() or _FALLBACK_SIGNING_SECRET
    return hashlib.sha256(f"vida-ia-2d::{raw}".encode("utf-8")).digest()


def create_session_token() -> str:
    exp = int(time.time()) + SESSION_TTL_SECONDS
    nonce = secrets.token_hex(8)
    payload = f"admin:{exp}:{nonce}"
    sig = hmac.new(_signing_key(), payload.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{payload}:{sig}"


def verify_session_token(token: Optional[str]) -> bool:
    if not token:
        return False
    parts = token.split(":")
    if len(parts) != 4 or parts[0] != "admin":
        return False
    role, exp_str, nonce, sig = parts
    try:
        exp = int(exp_str)
    except ValueError:
        return False
    if time.time() > exp:
        return False
    payload = f"{role}:{exp_str}:{nonce}"
    expected = hmac.new(_signing_key(), payload.encode("utf-8"), hashlib.sha256).hexdigest()
    return hmac.compare_digest(sig, expected)


def verify_password(candidate: str) -> bool:
    expected = get_admin_password()
    if not expected:
        return True
    return hmac.compare_digest((candidate or "").strip(), expected)


def is_admin_request(request: Request) -> bool:
    if not is_auth_enabled():
        return True
    cookie_tok = request.cookies.get(COOKIE_NAME)
    if verify_session_token(cookie_tok):
        return True
    auth_hdr = request.headers.get("Authorization", "")
    if auth_hdr.lower().startswith("bearer "):
        if verify_session_token(auth_hdr[7:].strip()):
            return True
    return False


def require_admin(request: Request) -> None:
    """Dependencia FastAPI que protege rutas de administración, IA y escritura."""
    if not is_admin_request(request):
        raise HTTPException(
            status_code=403,
            detail="Modo Invitado: iniciá sesión como Administrador para realizar esta acción.",
        )


def set_admin_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=COOKIE_NAME,
        value=token,
        max_age=SESSION_TTL_SECONDS,
        httponly=True,
        samesite="lax",
        path="/",
    )


def clear_admin_cookie(response: Response) -> None:
    response.delete_cookie(key=COOKIE_NAME, path="/")
