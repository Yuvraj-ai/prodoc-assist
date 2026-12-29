from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.core.config import get_settings
from backend.app.core.errors import AppError
from backend.app.core.rate_limit import enforce_login_rate_limit
from backend.app.core.security import create_access_token, verify_password
from backend.app.db.models import User
from backend.app.policy import AuthenticatedUser, user_capabilities
from backend.app.services.audit_service import record_audit_event


def serialize_session_user(auth_user: AuthenticatedUser) -> dict[str, Any]:
    return {
        "user": {
            "id": auth_user.id,
            "key": auth_user.key,
            "email": auth_user.email,
            "name": auth_user.name,
            "role": auth_user.role,
            "specialty": auth_user.specialty,
            "room_number": auth_user.room_number,
        },
        "capabilities": user_capabilities(auth_user),
    }


def authenticate_with_password(
    db: Session, email: str, password: str
) -> tuple[AuthenticatedUser, str]:
    norm_email = email.strip().lower()
    enforce_login_rate_limit(db, norm_email)

    user = db.scalar(select(User).where(User.email == norm_email, User.is_active.is_(True)))
    if user is None or not verify_password(password, user.password_hash):
        record_audit_event(
            user_id=user.id if user else None,
            actor_role=user.role if user else None,
            action="auth.login",
            entity_type="auth",
            entity_id=norm_email,
            outcome="denied",
            via="ui",
            details={"reason": "invalid_credentials"},
        )
        raise AppError("UNAUTHORIZED", "Invalid email or password.", status_code=401)

    auth_user = AuthenticatedUser.from_orm_user(user)
    token = create_access_token(
        user_id=auth_user.id, user_key=auth_user.key, role=auth_user.role
    )
    record_audit_event(
        user_id=auth_user.id,
        actor_role=auth_user.role,
        action="auth.login",
        entity_type="auth",
        entity_id=auth_user.key,
        outcome="allowed",
        via="ui",
        db=db,
    )
    return auth_user, token


def authenticate_demo_persona(
    db: Session, user_key: str
) -> tuple[AuthenticatedUser, str]:
    settings = get_settings()
    if not settings.demo_login_enabled:
        raise AppError("FORBIDDEN", "Demo quick-login is disabled.", status_code=403)

    norm_key = user_key.strip().lower()
    user = db.scalar(select(User).where(User.key == norm_key, User.is_active.is_(True)))
    if user is None:
        raise AppError("NOT_FOUND", f"Unknown demo persona '{norm_key}'.", status_code=404)

    auth_user = AuthenticatedUser.from_orm_user(user)
    token = create_access_token(
        user_id=auth_user.id, user_key=auth_user.key, role=auth_user.role
    )
    record_audit_event(
        user_id=auth_user.id,
        actor_role=auth_user.role,
        action="auth.demo_login",
        entity_type="auth",
        entity_id=auth_user.key,
        outcome="allowed",
        via="ui",
        db=db,
    )
    return auth_user, token
