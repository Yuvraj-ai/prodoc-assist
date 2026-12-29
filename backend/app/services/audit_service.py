from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from zoneinfo import ZoneInfo

from sqlalchemy import Select, desc, func, select
from sqlalchemy.orm import Session

from backend.app.db.models import AuditEvent, User
from backend.app.db.session import session_scope

IST = ZoneInfo("Asia/Kolkata")
SCRUBBED_PII_KEYS = frozenset(
    {"phone", "email", "address", "emergency_contact_phone", "password", "token"}
)


def _sanitize_details(details: dict[str, Any] | None) -> dict[str, Any]:
    if not details:
        return {}
    return {
        str(k): v
        for k, v in details.items()
        if str(k).lower() not in SCRUBBED_PII_KEYS
    }


def record_audit_event(
    *,
    user_id: int | None,
    actor_role: str | None,
    action: str,
    entity_type: str,
    entity_id: str | None,
    outcome: Literal["allowed", "denied"],
    via: Literal["ui", "assistant"] = "ui",
    details: dict[str, Any] | None = None,
    db: Session | None = None,
) -> None:
    """Persist an audit event. Denied events commit in an independent transaction so rollbacks never erase them."""
    clean_details = _sanitize_details(details)
    if db is not None and outcome == "allowed":
        db.add(
            AuditEvent(
                user_id=user_id,
                actor_role=actor_role,
                action=action,
                entity_type=entity_type,
                entity_id=entity_id,
                outcome=outcome,
                via=via,
                details=clean_details,
            )
        )
        return

    with session_scope() as independent_db:
        independent_db.add(
            AuditEvent(
                user_id=user_id,
                actor_role=actor_role,
                action=action,
                entity_type=entity_type,
                entity_id=entity_id,
                outcome=outcome,
                via=via,
                details=clean_details,
            )
        )


def list_audit_events(
    db: Session,
    *,
    outcome: str | None = None,
    via: str | None = None,
    user_key: str | None = None,
    entity_type: str | None = None,
    action: str | None = None,
    q: str | None = None,
    page: int = 1,
    page_size: int = 25,
) -> dict[str, Any]:
    stmt: Select[tuple[AuditEvent, User | None]] = (
        select(AuditEvent, User)
        .outerjoin(User, User.id == AuditEvent.user_id)
    )
    if outcome:
        stmt = stmt.where(AuditEvent.outcome == outcome)
    if via:
        stmt = stmt.where(AuditEvent.via == via)
    if user_key:
        stmt = stmt.where(User.key == user_key)
    if entity_type:
        stmt = stmt.where(AuditEvent.entity_type == entity_type)
    if action:
        stmt = stmt.where(AuditEvent.action == action)
    if q and q.strip():
        needle = f"%{q.strip()}%"
        stmt = stmt.where(
            (AuditEvent.entity_id.ilike(needle)) | (AuditEvent.action.ilike(needle))
        )

    count_stmt = select(func.count()).select_from(stmt.subquery())
    total = int(db.scalar(count_stmt) or 0)

    rows = db.execute(
        stmt.order_by(desc(AuditEvent.created_at), desc(AuditEvent.id))
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    items: list[dict[str, Any]] = []
    for ev, usr in rows:
        items.append(
            {
                "id": ev.id,
                "user_id": ev.user_id,
                "user_key": usr.key if usr else None,
                "user_name": usr.name if usr else "Anonymous / Unauthenticated",
                "actor_role": ev.actor_role or (usr.role if usr else None),
                "action": ev.action,
                "entity_type": ev.entity_type,
                "entity_id": ev.entity_id,
                "outcome": ev.outcome,
                "via": ev.via,
                "details": ev.details or {},
                "created_at": ev.created_at.isoformat(),
                "created_at_ist": ev.created_at.astimezone(IST).strftime("%Y-%m-%d %H:%M:%S IST"),
            }
        )
    return {"items": items, "total": total, "page": page, "page_size": page_size}
