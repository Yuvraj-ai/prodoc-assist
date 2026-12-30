from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Response

from backend.app.core.config import get_settings
from backend.app.core.errors import AppError

COOKIE_NAME = "session_token"
JWT_ALGORITHM = "HS256"
TOKEN_TTL_HOURS = 8

_ph = PasswordHasher()


def hash_password(plain: str) -> str:
    return _ph.hash(plain)


def verify_password(plain: str, password_hash: str) -> bool:
    try:
        return _ph.verify(password_hash, plain)
    except VerifyMismatchError:
        return False


def create_access_token(*, user_id: int, user_key: str, role: str) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "key": user_key,
        "role": role,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=TOKEN_TTL_HOURS)).timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=JWT_ALGORITHM)


def decode_access_token(token: str) -> dict[str, Any]:
    settings = get_settings()
    try:
        data = jwt.decode(token, settings.jwt_secret, algorithms=[JWT_ALGORITHM])
        if not isinstance(data, dict) or "sub" not in data:
            raise AppError("UNAUTHORIZED", "Invalid session token.", status_code=401)
        return data
    except jwt.PyJWTError as exc:
        raise AppError("UNAUTHORIZED", "Session expired or invalid. Please sign in.", status_code=401) from exc


def set_session_cookie(response: Response, token: str) -> None:
    settings = get_settings()
    response.set_cookie(
        key=COOKIE_NAME,
        value=token,
        httponly=True,
        secure=(settings.app_env == "production"),
        samesite="lax",
        max_age=TOKEN_TTL_HOURS * 3600,
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    settings = get_settings()
    response.delete_cookie(
        key=COOKIE_NAME,
        httponly=True,
        secure=(settings.app_env == "production"),
        samesite="lax",
        path="/",
    )
