from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.app.core.errors import AppError
from backend.app.db.models import AuditEvent, ChatMessage

LOGIN_FAIL_LIMIT_15M = 10
CHAT_LIMIT_5M = 15
CHAT_LIMIT_1H = 60


def enforce_login_rate_limit(db: Session, email: str) -> None:
    cutoff = datetime.now(timezone.utc) - timedelta(minutes=15)
    recent_failures = int(
        db.scalar(
            select(func.count())
            .select_from(AuditEvent)
            .where(
                AuditEvent.action == "auth.login",
                AuditEvent.outcome == "denied",
                AuditEvent.entity_id == email.lower().strip(),
                AuditEvent.created_at >= cutoff,
            )
        )
        or 0
    )
    if recent_failures >= LOGIN_FAIL_LIMIT_15M:
        raise AppError(
            "RATE_LIMITED",
            "Too many failed sign-in attempts. Please wait 15 minutes and try again.",
            status_code=429,
        )


def enforce_chat_rate_limit(db: Session, user_id: int) -> None:
    now = datetime.now(timezone.utc)
    count_5m = int(
        db.scalar(
            select(func.count())
            .select_from(ChatMessage)
            .where(
                ChatMessage.user_id == user_id,
                ChatMessage.role == "user",
                ChatMessage.created_at >= now - timedelta(minutes=5),
            )
        )
        or 0
    )
    if count_5m >= CHAT_LIMIT_5M:
        raise AppError(
            "RATE_LIMITED",
            "Assistant rate limit reached (15 messages per 5 minutes). Please pause briefly.",
            status_code=429,
        )

    count_1h = int(
        db.scalar(
            select(func.count())
            .select_from(ChatMessage)
            .where(
                ChatMessage.user_id == user_id,
                ChatMessage.role == "user",
                ChatMessage.created_at >= now - timedelta(hours=1),
            )
        )
        or 0
    )
    if count_1h >= CHAT_LIMIT_1H:
        raise AppError(
            "RATE_LIMITED",
            "Hourly assistant message limit reached (60 per hour).",
            status_code=429,
        )
