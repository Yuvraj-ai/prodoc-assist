from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from typing import Literal
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from backend.app.core.errors import AppError
from backend.app.db.models import Appointment, Patient, User
from backend.app.policy import (
    AuthenticatedUser,
    appointment_scope_expr,
    check_clinician_filter_allowed,
    get_permitted_appointment_or_raise,
    get_permitted_patient_or_raise,
    require_can_create_appointment,
    require_can_transition_appointment,
)
from backend.app.schemas.domain import (
    AppointmentCreateRequest,
    AppointmentListResponse,
    AppointmentResponse,
    AppointmentStatusRequest,
    ClinicianSlotsResponse,
    SlotCellResponse,
)
from backend.app.services.audit_service import record_audit_event
from backend.app.services.patient_service import (
    serialize_appointment_item,
    serialize_clinician_summary,
)

IST = ZoneInfo("Asia/Kolkata")
DAILY_SLOTS_IST: tuple[str, ...] = tuple(
    f"{h:02d}:{m:02d}" for h in range(9, 18) for m in (0, 30)
)


def _resolve_active_clinician(db: Session, clinician_key: str) -> User:
    clin = db.scalar(
        select(User).where(
            User.key == clinician_key.strip().lower(),
            User.role == "clinician",
            User.is_active.is_(True),
        )
    )
    if clin is None:
        raise AppError(
            "VALIDATION_ERROR",
            f"Unknown active clinician '{clinician_key}'.",
            status_code=422,
            fields={"clinician_key": "Select an active clinician."},
        )
    return clin


def get_clinician_slots(
    db: Session,
    user: AuthenticatedUser,
    *,
    clinician_key: str,
    slot_date: date,
    via: Literal["ui", "assistant"] = "ui",
) -> ClinicianSlotsResponse:
    check_clinician_filter_allowed(
        user, clinician_key, db=db, via=via, action="appointment.slots"
    )
    clin = _resolve_active_clinician(db, clinician_key)

    now_utc = datetime.now(timezone.utc)
    today_ist = now_utc.astimezone(IST).date()
    max_date_ist = today_ist + timedelta(days=30)

    day_start_utc = datetime.combine(slot_date, time(0, 0), tzinfo=IST).astimezone(
        timezone.utc
    )
    day_end_utc = datetime.combine(slot_date, time(23, 59, 59), tzinfo=IST).astimezone(
        timezone.utc
    )

    booked_starts = set(
        db.scalars(
            select(Appointment.start_at).where(
                Appointment.clinician_id == clin.id,
                Appointment.status != "cancelled",
                Appointment.start_at >= day_start_utc,
                Appointment.start_at <= day_end_utc,
            )
        ).all()
    )

    slots_out: list[SlotCellResponse] = []
    for label in DAILY_SLOTS_IST:
        hh, mm = map(int, label.split(":"))
        slot_ist = datetime.combine(slot_date, time(hh, mm), tzinfo=IST)
        slot_utc = slot_ist.astimezone(timezone.utc)
        if slot_utc <= now_utc or slot_date > max_date_ist:
            state: Literal["available", "booked", "past", "unavailable"] = (
                "past" if slot_utc <= now_utc else "unavailable"
            )
        elif slot_utc in booked_starts:
            state = "booked"
        else:
            state = "available"
        slots_out.append(
            SlotCellResponse(
                time_ist=label,
                start_at_utc=slot_utc.isoformat(),
                state=state,
            )
        )

    return ClinicianSlotsResponse(
        date=slot_date.isoformat(),
        clinician=serialize_clinician_summary(clin),
        slots=slots_out,
    )


def list_appointments(
    db: Session,
    user: AuthenticatedUser,
    *,
    date_from: date | None = None,
    date_to: date | None = None,
    status: str | None = None,
    clinician_key: str | None = None,
    patient_code: str | None = None,
    visit_type: str | None = None,
    hide_completed: bool = False,
    page: int = 1,
    page_size: int = 20,
    via: Literal["ui", "assistant"] = "ui",
) -> AppointmentListResponse:
    check_clinician_filter_allowed(
        user, clinician_key, db=db, via=via, action="appointment.list"
    )

    stmt = (
        select(Appointment)
        .join(Patient, Patient.id == Appointment.patient_id)
        .join(User, User.id == Appointment.clinician_id)
        .options(joinedload(Appointment.patient), joinedload(Appointment.clinician))
        .where(appointment_scope_expr(user))
    )

    if date_from is not None:
        start_utc = datetime.combine(date_from, time(0, 0), tzinfo=IST).astimezone(
            timezone.utc
        )
        stmt = stmt.where(Appointment.start_at >= start_utc)
    if date_to is not None:
        end_utc = datetime.combine(date_to, time(23, 59, 59), tzinfo=IST).astimezone(
            timezone.utc
        )
        stmt = stmt.where(Appointment.start_at <= end_utc)
    if status and status.strip():
        stmt = stmt.where(Appointment.status == status.strip())
    if hide_completed:
        stmt = stmt.where(Appointment.status != "completed")
    if clinician_key and clinician_key.strip():
        stmt = stmt.where(User.key == clinician_key.strip().lower())
    if patient_code and patient_code.strip():
        stmt = stmt.where(Patient.patient_code.ilike(f"%{patient_code.strip()}%"))
    if visit_type and visit_type.strip():
        stmt = stmt.where(Appointment.visit_type == visit_type.strip())

    total = int(
        db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())) or 0
    )
    rows = db.scalars(
        stmt.order_by(Appointment.start_at.asc(), Appointment.id.asc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    now_utc = datetime.now(timezone.utc)
    items = [
        serialize_appointment_item(
            a, user, patient=a.patient, clinician=a.clinician, now_utc=now_utc
        )
        for a in rows
    ]
    return AppointmentListResponse(
        items=items, total=total, page=page, page_size=page_size
    )


def validate_booking_slot_window(
    date_ist: date, time_ist: str, now_utc: datetime | None = None
) -> datetime:
    eff_now = now_utc or datetime.now(timezone.utc)
    today_ist = eff_now.astimezone(IST).date()
    max_date_ist = today_ist + timedelta(days=30)

    hh, mm = map(int, time_ist.split(":"))
    start_ist = datetime.combine(date_ist, time(hh, mm), tzinfo=IST)
    start_utc = start_ist.astimezone(timezone.utc)

    if start_utc <= eff_now:
        raise AppError(
            "VALIDATION_ERROR",
            "Appointment slot cannot be in the past.",
            status_code=422,
            fields={"start_at": "Choose a future appointment slot."},
        )
    if date_ist > max_date_ist:
        raise AppError(
            "VALIDATION_ERROR",
            f"Appointments can be booked at most 30 days in advance (up to {max_date_ist.isoformat()}).",
            status_code=422,
            fields={"date_ist": "Must be within 30 days from today."},
        )
    return start_utc


def create_appointment(
    db: Session,
    user: AuthenticatedUser,
    req: AppointmentCreateRequest,
    *,
    via: Literal["ui", "assistant"] = "ui",
) -> AppointmentResponse:
    clin = _resolve_active_clinician(db, req.clinician_key)
    require_can_create_appointment(
        user, clin.id, target_clinician_key=clin.key, via=via
    )
    pat = get_permitted_patient_or_raise(
        db, user, req.patient_code, action="appointment.create", via=via
    )
    start_utc = validate_booking_slot_window(req.date_ist, req.time_ist)

    appt = Appointment(
        patient_id=pat.id,
        clinician_id=clin.id,
        start_at=start_utc,
        duration_minutes=30,
        visit_type=req.visit_type,
        reason=req.reason,
        status="scheduled",
        created_by=user.id,
    )
    db.add(appt)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise AppError(
            "SLOT_ALREADY_BOOKED",
            f"{clin.name} already has an active appointment at {req.time_ist} IST on {req.date_ist.isoformat()}.",
            status_code=409,
            fields={"time_ist": "Slot already booked."},
        ) from exc

    db.refresh(appt)
    record_audit_event(
        user_id=user.id,
        actor_role=user.role,
        action="appointment.create",
        entity_type="appointment",
        entity_id=appt.booking_ref,
        outcome="allowed",
        via=via,
        details={"patient_code": pat.patient_code, "clinician": clin.key},
        db=db,
    )
    return serialize_appointment_item(appt, user, patient=pat, clinician=clin)


def transition_appointment_status(
    db: Session,
    user: AuthenticatedUser,
    booking_ref: str,
    req: AppointmentStatusRequest,
    *,
    via: Literal["ui", "assistant"] = "ui",
) -> AppointmentResponse:
    appt = get_permitted_appointment_or_raise(
        db,
        user,
        booking_ref,
        action=f"appointment.status.{req.status}",
        via=via,
        for_update=True,
    )
    require_can_transition_appointment(user, appt, req.status, via=via)

    if appt.status in ("completed", "cancelled", "no_show"):
        raise AppError(
            "INVALID_STATUS_TRANSITION",
            f"Appointment {appt.booking_ref} is already '{appt.status}' and cannot be changed.",
            status_code=409,
        )

    now_utc = datetime.now(timezone.utc)
    today_ist = now_utc.astimezone(IST).date()
    slot_date_ist = appt.start_at.astimezone(IST).date()

    if req.status == "checked_in":
        if appt.status != "scheduled":
            raise AppError(
                "INVALID_STATUS_TRANSITION",
                "Only scheduled appointments can be checked in.",
                status_code=409,
            )
        if slot_date_ist != today_ist:
            raise AppError(
                "INVALID_STATUS_TRANSITION",
                "Check-in is allowed only on the appointment's scheduled IST date.",
                status_code=409,
            )
        appt.checked_in_at = now_utc

    elif req.status == "completed":
        if now_utc < appt.start_at:
            raise AppError(
                "INVALID_STATUS_TRANSITION",
                "An appointment cannot be marked completed before its scheduled start time.",
                status_code=409,
            )
        appt.completed_at = now_utc
        if req.visit_summary and req.visit_summary.strip():
            appt.visit_summary = req.visit_summary.strip()

    elif req.status == "no_show":
        if appt.status == "checked_in":
            raise AppError(
                "INVALID_STATUS_TRANSITION",
                "A patient who has already checked in cannot be marked as a no-show.",
                status_code=409,
            )
        if now_utc < appt.start_at:
            raise AppError(
                "INVALID_STATUS_TRANSITION",
                "An appointment cannot be marked no-show before its scheduled start time.",
                status_code=409,
            )

    elif req.status == "cancelled":
        appt.cancelled_at = now_utc
        if req.cancelled_reason and req.cancelled_reason.strip():
            appt.cancelled_reason = req.cancelled_reason.strip()

    prev_status = appt.status
    appt.status = req.status
    appt.updated_at = now_utc
    db.flush()

    pat = db.get(Patient, appt.patient_id)
    clin = db.get(User, appt.clinician_id)
    assert pat is not None and clin is not None

    record_audit_event(
        user_id=user.id,
        actor_role=user.role,
        action=f"appointment.status.{req.status}",
        entity_type="appointment",
        entity_id=appt.booking_ref,
        outcome="allowed",
        via=via,
        details={
            "from": prev_status,
            "to": req.status,
            "patient_code": pat.patient_code,
        },
        db=db,
    )
    return serialize_appointment_item(
        appt, user, patient=pat, clinician=clin, now_utc=now_utc
    )
