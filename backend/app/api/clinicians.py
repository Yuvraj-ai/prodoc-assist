from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.api.deps import get_current_user
from backend.app.db.models import User
from backend.app.db.session import get_db
from backend.app.policy import AuthenticatedUser
from backend.app.schemas.domain import ClinicianSummaryResponse
from backend.app.services.patient_service import serialize_clinician_summary

router = APIRouter(prefix="/api/clinicians", tags=["clinicians"])


@router.get("", response_model=list[ClinicianSummaryResponse])
def list_clinicians(
    _current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ClinicianSummaryResponse]:
    rows = db.scalars(
        select(User)
        .where(User.role == "clinician", User.is_active.is_(True))
        .order_by(User.key.asc())
    ).all()
    return [serialize_clinician_summary(c) for c in rows]
