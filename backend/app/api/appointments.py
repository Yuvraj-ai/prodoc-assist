from __future__ import annotations

from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from backend.app.api.deps import get_current_user
from backend.app.db.session import get_db
from backend.app.policy import AuthenticatedUser
from backend.app.schemas.domain import (
    AppointmentCreateRequest,
    AppointmentStatusRequest,
)
from backend.app.services.appointment_service import (
    create_appointment,
    get_clinician_slots,
    list_appointments,
    transition_appointment_status,
)

router = APIRouter(prefix="/api/appointments", tags=["appointments"])


@router.get("")
def get_appointments_route(
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    clinician_key: str | None = Query(default=None),
    patient_code: str | None = Query(default=None),
    visit_type: str | None = Query(default=None),
    hide_completed: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return list_appointments(
        db,
        current_user,
        date_from=date_from,
        date_to=date_to,
        status=status_filter,
        clinician_key=clinician_key,
        patient_code=patient_code,
        visit_type=visit_type,
        hide_completed=hide_completed,
        page=page,
        page_size=page_size,
        via="ui",
    )


@router.get("/slots")
def get_slots_route(
    clinician_key: str = Query(..., min_length=2),
    slot_date: date = Query(..., alias="date"),
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return get_clinician_slots(
        db, current_user, clinician_key=clinician_key, slot_date=slot_date, via="ui"
    )


@router.post("", status_code=status.HTTP_201_CREATED)
def create_appointment_route(
    body: AppointmentCreateRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return create_appointment(db, current_user, body, via="ui")


@router.patch("/{booking_ref}/status")
def patch_appointment_status_route(
    booking_ref: str,
    body: AppointmentStatusRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return transition_appointment_status(db, current_user, booking_ref, body, via="ui")
