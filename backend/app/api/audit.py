from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from backend.app.api.deps import get_current_user
from backend.app.db.session import get_db
from backend.app.policy import AuthenticatedUser, require_can_view_audit
from backend.app.schemas.audit import AuditEventListResponse
from backend.app.services.audit_service import list_audit_events

router = APIRouter(prefix="/api/audit", tags=["audit"])


@router.get("/events", response_model=AuditEventListResponse)
def get_audit_events(
    outcome: str | None = Query(default=None),
    via: str | None = Query(default=None),
    user_key: str | None = Query(default=None),
    entity_type: str | None = Query(default=None),
    action: str | None = Query(default=None),
    q: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AuditEventListResponse:
    require_can_view_audit(current_user, via="ui")
    return list_audit_events(
        db,
        outcome=outcome,
        via=via,
        user_key=user_key,
        entity_type=entity_type,
        action=action,
        q=q,
        page=page,
        page_size=page_size,
    )
