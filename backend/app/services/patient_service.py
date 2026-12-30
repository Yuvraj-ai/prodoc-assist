from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal
from zoneinfo import ZoneInfo

from sqlalchemy import desc, exists, func, or_, select
from sqlalchemy.orm import Session, joinedload

from backend.app.core.errors import AppError
from backend.app.db.models import Appointment, Patient, User
from backend.app.policy import (
    AuthenticatedUser,
    allowed_appointment_actions,
    appointment_scope_expr,
    check_clinician_filter_allowed,
    get_permitted_patient_or_raise,
    patient_scope_expr,
    require_can_mutate_patient,
)
from backend.app.schemas.domain import (
    AppointmentResponse,
    ClinicianSummaryResponse,
    PatientCreateRequest,
    PatientDetailResponse,
    PatientListResponse,
    PatientSummaryResponse,
    PatientUpdateRequest,
    compute_age_years,
)
from backend.app.services.audit_service import record_audit_event

IST = ZoneInfo("Asia/Kolkata")


def serialize_clinician_summary(clinician: User) -> ClinicianSummaryResponse:
    return ClinicianSummaryResponse.model_validate(clinician)


def serialize_appointment_item(
    appt: Appointment,
    user: AuthenticatedUser,
    *,
    patient: Patient | None = None,
    clinician: User | None = None,
    now_utc: datetime | None = None,
) -> AppointmentResponse:
    eff_now = now_utc or datetime.now(timezone.utc)
    pat = patient or appt.patient
    clin = clinician or appt.clinician
    start_ist = appt.start_at.astimezone(IST)
    hours_until = (appt.start_at - eff_now).total_seconds() / 3600.0
    late_fee_applies = (
        appt.status in ("scheduled", "checked_in") and 0 < hours_until < 24.0
    )

    return AppointmentResponse(
        id=appt.id,
        booking_ref=appt.booking_ref,
        patient_id=pat.id,
        patient_code=pat.patient_code,
        patient_name=pat.name,
        patient_age=compute_age_years(pat.dob),
        patient_gender=pat.gender,  # type: ignore[arg-type]
        patient_allergies=list(pat.allergies or []),
        clinician_id=clin.id,
        clinician_key=clin.key,
        clinician_name=clin.name,
        clinician_specialty=clin.specialty,
        room_number=clin.room_number,
        start_at=appt.start_at.isoformat(),
        date_ist=start_ist.strftime("%Y-%m-%d"),
        time_ist=start_ist.strftime("%H:%M"),
        start_at_ist_label=start_ist.strftime("%d %b %Y, %H:%M IST"),
        duration_minutes=appt.duration_minutes,
        visit_type=appt.visit_type,  # type: ignore[arg-type]
        reason=appt.reason,
        status=appt.status,  # type: ignore[arg-type]
        cancelled_reason=appt.cancelled_reason,
        visit_summary=appt.visit_summary,
        late_cancellation_fee_applies=late_fee_applies,
        allowed_actions=allowed_appointment_actions(user, appt, eff_now),
    )


def _compute_is_shared_care(db: Session, pat: Patient, user: AuthenticatedUser) -> bool:
    if user.role == "clinician":
        return pat.primary_clinician_id != user.id
    return bool(
        db.scalar(
            select(
                exists().where(
                    Appointment.patient_id == pat.id,
                    Appointment.clinician_id != pat.primary_clinician_id,
                    Appointment.status != "cancelled",
                )
            )
        )
    )


def serialize_patient_summary(
    db: Session,
    pat: Patient,
    user: AuthenticatedUser,
    *,
    now_utc: datetime | None = None,
    preloaded_next_appt: dict[int, datetime | None] | None = None,
    preloaded_shared_ids: set[int] | None = None,
) -> PatientSummaryResponse:
    eff_now = now_utc or datetime.now(timezone.utc)
    age = compute_age_years(pat.dob)
    if preloaded_next_appt is not None:
        next_appt_dt = preloaded_next_appt.get(pat.id)
    else:
        next_appt_dt = db.scalar(
            select(Appointment.start_at)
            .where(
                Appointment.patient_id == pat.id,
                appointment_scope_expr(user),
                Appointment.status.in_(("scheduled", "checked_in")),
                Appointment.start_at >= eff_now,
            )
            .order_by(Appointment.start_at.asc())
            .limit(1)
        )

    if preloaded_shared_ids is not None:
        is_shared = (
            pat.primary_clinician_id != user.id
            if user.role == "clinician"
            else pat.id in preloaded_shared_ids
        )
    else:
        is_shared = _compute_is_shared_care(db, pat, user)

    return PatientSummaryResponse(
        id=pat.id,
        patient_code=pat.patient_code,
        name=pat.name,
        dob=pat.dob.isoformat(),
        age=age,
        is_minor=age < 18,
        gender=pat.gender,  # type: ignore[arg-type]
        blood_group=pat.blood_group,  # type: ignore[arg-type]
        phone=pat.phone,
        email=pat.email,
        address=pat.address,
        emergency_contact_name=pat.emergency_contact_name,
        emergency_contact_phone=pat.emergency_contact_phone,
        guardian_name=pat.guardian_name,
        allergies=list(pat.allergies or []),
        chronic_tags=list(pat.chronic_tags or []),
        insurance_provider=pat.insurance_provider,
        primary_clinician=serialize_clinician_summary(pat.primary_clinician),
        is_shared_care=is_shared,
        next_appointment_at=next_appt_dt.isoformat() if next_appt_dt else None,
        next_appointment_ist=(
            next_appt_dt.astimezone(IST).strftime("%d %b %Y, %H:%M IST")
            if next_appt_dt
            else None
        ),
    )


def list_patients(
    db: Session,
    user: AuthenticatedUser,
    *,
    q: str | None = None,
    primary_clinician: str | None = None,
    has_allergies: bool | None = None,
    page: int = 1,
    page_size: int = 15,
    via: Literal["ui", "assistant"] = "ui",
) -> PatientListResponse:
    check_clinician_filter_allowed(
        user, primary_clinician, db=db, via=via, action="patient.list"
    )

    stmt = (
        select(Patient)
        .join(User, User.id == Patient.primary_clinician_id)
        .options(joinedload(Patient.primary_clinician))
        .where(patient_scope_expr(user))
    )
    if primary_clinician and primary_clinician.strip():
        ck = primary_clinician.strip().lower()
        stmt = stmt.where((func.lower(User.key) == ck) | (User.name.ilike(f"%{ck}%")))

    if has_allergies is True:
        stmt = stmt.where(func.cardinality(Patient.allergies) > 0)
    elif has_allergies is False:
        stmt = stmt.where(func.cardinality(Patient.allergies) == 0)

    if q and q.strip():
        needle = q.strip()
        like_pat = f"%{needle}%"
        stmt = stmt.where(
            or_(
                Patient.patient_code.ilike(like_pat),
                Patient.name.ilike(like_pat),
                Patient.phone.ilike(like_pat),
            )
        )

    total = int(
        db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())) or 0
    )
    rows = db.scalars(
        stmt.order_by(Patient.patient_code.asc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    now_utc = datetime.now(timezone.utc)
    pat_ids = [p.id for p in rows]
    next_map: dict[int, datetime | None] = {pid: None for pid in pat_ids}
    shared_ids: set[int] = set()
    if pat_ids:
        next_rows = db.execute(
            select(Appointment.patient_id, func.min(Appointment.start_at))
            .where(
                Appointment.patient_id.in_(pat_ids),
                appointment_scope_expr(user),
                Appointment.status.in_(("scheduled", "checked_in")),
                Appointment.start_at >= now_utc,
            )
            .group_by(Appointment.patient_id)
        ).all()
        for pid, min_dt in next_rows:
            next_map[pid] = min_dt

        if user.role != "clinician":
            shared_ids = set(
                db.scalars(
                    select(Appointment.patient_id)
                    .join(Patient, Patient.id == Appointment.patient_id)
                    .where(
                        Appointment.patient_id.in_(pat_ids),
                        Appointment.clinician_id != Patient.primary_clinician_id,
                        Appointment.status != "cancelled",
                    )
                    .distinct()
                ).all()
            )

    items = [
        serialize_patient_summary(
            db,
            pat,
            user,
            now_utc=now_utc,
            preloaded_next_appt=next_map,
            preloaded_shared_ids=shared_ids,
        )
        for pat in rows
    ]
    return PatientListResponse(
        items=items, total=total, page=page, page_size=page_size
    )


def get_patient_detail(
    db: Session,
    user: AuthenticatedUser,
    patient_code: str,
    *,
    via: Literal["ui", "assistant"] = "ui",
) -> PatientDetailResponse:
    pat = get_permitted_patient_or_raise(
        db, user, patient_code, action="patient.view", via=via
    )
    appts = db.scalars(
        select(Appointment)
        .options(joinedload(Appointment.clinician))
        .where(Appointment.patient_id == pat.id, appointment_scope_expr(user))
        .order_by(desc(Appointment.start_at))
    ).all()

    now_utc = datetime.now(timezone.utc)
    summary = serialize_patient_summary(db, pat, user, now_utc=now_utc)
    appt_items = [
        serialize_appointment_item(
            a, user, patient=pat, clinician=a.clinician, now_utc=now_utc
        )
        for a in appts
    ]

    record_audit_event(
        user_id=user.id,
        actor_role=user.role,
        action="patient.view",
        entity_type="patient",
        entity_id=pat.patient_code,
        outcome="allowed",
        via=via,
        db=db,
    )
    return PatientDetailResponse(
        **summary.model_dump(),
        appointments=appt_items,
    )


def _resolve_clinician_by_key(db: Session, clinician_key: str) -> User:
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
            fields={"primary_clinician_key": "Select an active clinician."},
        )
    return clin


def create_patient(
    db: Session, user: AuthenticatedUser, req: PatientCreateRequest
) -> PatientDetailResponse:
    require_can_mutate_patient(user, action="patient.create", via="ui")
    clin = _resolve_clinician_by_key(db, req.primary_clinician_key)

    existing_dup = db.scalar(
        select(Patient.patient_code).where(
            func.lower(Patient.name) == req.name.lower(),
            Patient.dob == req.dob,
        )
    )
    if existing_dup and not req.confirm_duplicate:
        raise AppError(
            "DUPLICATE_PATIENT_WARNING",
            f"A patient with the same name and date of birth already exists ({existing_dup}). Confirm if this is a distinct person.",
            status_code=409,
            fields={"existing_patient_code": existing_dup},
        )

    pat = Patient(
        name=req.name,
        dob=req.dob,
        gender=req.gender,
        blood_group=req.blood_group,
        phone=req.phone,
        email=str(req.email).lower() if req.email else None,
        address=req.address,
        emergency_contact_name=req.emergency_contact_name,
        emergency_contact_phone=req.emergency_contact_phone,
        guardian_name=req.guardian_name,
        allergies=req.allergies,
        chronic_tags=req.chronic_tags,
        insurance_provider=(
            req.insurance_provider.strip() if req.insurance_provider else None
        ),
        primary_clinician_id=clin.id,
        created_by=user.id,
    )
    db.add(pat)
    db.flush()
    db.refresh(pat)

    record_audit_event(
        user_id=user.id,
        actor_role=user.role,
        action="patient.create",
        entity_type="patient",
        entity_id=pat.patient_code,
        outcome="allowed",
        via="ui",
        details={"duplicate_confirmed": req.confirm_duplicate},
        db=db,
    )
    return get_patient_detail(db, user, pat.patient_code, via="ui")


def update_patient(
    db: Session,
    user: AuthenticatedUser,
    patient_code: str,
    req: PatientUpdateRequest,
) -> PatientDetailResponse:
    require_can_mutate_patient(
        user, action="patient.update", entity_id=patient_code.upper(), via="ui"
    )
    pat = get_permitted_patient_or_raise(
        db, user, patient_code, action="patient.update", via="ui"
    )

    updates = req.model_dump(exclude_unset=True)
    if (
        "primary_clinician_key" in updates
        and updates["primary_clinician_key"] is not None
    ):
        clin = _resolve_clinician_by_key(db, updates.pop("primary_clinician_key"))
        pat.primary_clinician_id = clin.id

    for field_name, val in updates.items():
        if field_name == "email" and val is not None:
            val = str(val).lower()
        elif isinstance(val, str):
            val = val.strip()
        setattr(pat, field_name, val)

    if compute_age_years(pat.dob) < 18 and (
        not pat.guardian_name or len(pat.guardian_name.strip()) < 2
    ):
        raise AppError(
            "VALIDATION_ERROR",
            "Guardian name is required for patients under 18 years of age.",
            status_code=422,
            fields={"guardian_name": "Required for minors under 18."},
        )

    pat.updated_at = datetime.now(timezone.utc)
    db.flush()

    record_audit_event(
        user_id=user.id,
        actor_role=user.role,
        action="patient.update",
        entity_type="patient",
        entity_id=pat.patient_code,
        outcome="allowed",
        via="ui",
        details={"updated_fields": sorted(updates.keys())},
        db=db,
    )
    return get_patient_detail(db, user, pat.patient_code, via="ui")
