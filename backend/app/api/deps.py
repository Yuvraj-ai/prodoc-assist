from __future__ import annotations

from fastapi import Cookie, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.core.errors import AppError
from backend.app.core.security import COOKIE_NAME, decode_access_token
from backend.app.db.models import User
from backend.app.db.session import get_db
from backend.app.policy import AuthenticatedUser


def get_current_user(
    session_token: str | None = Cookie(default=None, alias=COOKIE_NAME),
    db: Session = Depends(get_db),
) -> AuthenticatedUser:
    if not session_token:
        raise AppError("UNAUTHORIZED", "Authentication required.", status_code=401)
    claims = decode_access_token(session_token)
    user_id = int(claims["sub"])
    user = db.scalar(select(User).where(User.id == user_id, User.is_active.is_(True)))
    if user is None:
        raise AppError("UNAUTHORIZED", "Account not found or inactive.", status_code=401)
    return AuthenticatedUser.from_orm_user(user)
