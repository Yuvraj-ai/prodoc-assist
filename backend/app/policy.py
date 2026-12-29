from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Literal
from zoneinfo import ZoneInfo

from sqlalchemy import ColumnElement, exists, false, or_, select, true
from sqlalchemy.orm import Session

from backend.app.core.errors import PolicyDeniedError
from backend.app.db.models import Appointment, Patient, User
from backend.app.services.audit_service import record_audit_event

RoleLiteral = Literal["admin", "front_desk", "clinician"]
ViaLiteral = Literal["ui", "assistant"]
IST = ZoneInfo("Asia/Kolkata")


@dataclass(frozen=True, slots=True)
class AuthenticatedUser:
    id: int
    key: str
    email: str
    name: str
    role: RoleLiteral
    specialty: str | None
    room_number: str | None

    @classmethod
    def from_orm_user(cls, user: User) -> AuthenticatedUser:
        return cls(
            id=user.id,
            key=user.key,
            email=user.email,
            name=user.name,
            role=user.role,  # type: ignore[arg-type]
            specialty=user.specialty,
            room_number=user.room_number,
        )


def user_capabilities(user: AuthenticatedUser) -> dict[str, bool]:
    return {
        "can_create_patient": user.role in ("admin", "front_desk"),
        "can_edit_patient": user.role in ("admin", "front_desk"),
        "can_book_any_clinician": user.role in ("admin", "front_desk"),
        "can_complete_appointment": user.role in ("admin", "clinician"),
        "can_view_audit": user.role == "admin",
    }


def patient_scope_expr(user: AuthenticatedUser) -> ColumnElement[bool]:
    """Database-level WHERE predicate for Patient rows permitted to `user`."""
    if user.role in ("admin", "front_desk"):
        return true()
    if user.role == "clinician":
        has_active_or_past_visit = exists(
            select(1).where(
                Appointment.patient_id == Patient.id,
                Appointment.clinician_id == user.id,
                Appointment.status != "cancelled",
            )
        )
        return or_(Patient.primary_clinician_id == user.id, has_active_or_past_visit)
    return false()


def appointment_scope_expr(user: AuthenticatedUser) -> ColumnElement[bool]:
    """Database-level WHERE predicate for Appointment rows permitted to `user`."""
    if user.role in ("admin", "front_desk"):
        return true()
    if user.role == "clinician":
        return Appointment.clinician_id == user.id
    return false()


def check_clinician_filter_allowed(
    user: AuthenticatedUser,
    clinician_key: str | None,
    *,
    db: Session | None = None,
    via: ViaLiteral = "ui",
    action: str = "clinician.roster_filter",
) -> None:
    """Block clinicians from filtering patients, slots, or summaries by another clinician."""
    if not clinician_key or not clinician_key.strip():
        return
    normalized = clinician_key.strip().lower()
    if user.role in ("admin", "front_desk"):
        return

    # Match against user's own key or own name
    is_self = normalized == user.key.lower() or normalized in user.name.lower()
    if not is_self:
        record_audit_event(
            user_id=user.id,
            actor_role=user.role,
            action=action,
            entity_type="clinician_roster",
            entity_id=f"clinician:{clinician_key.strip()}",
            outcome="denied",
            via=via,
            details={"requested_clinician": clinician_key.strip()},
        )
        raise PolicyDeniedError("Clinicians may only access their own schedule and patient roster.")


def get_permitted_patient_or_raise(
    db: Session,
    user: AuthenticatedUser,
    patient_code: str,
    *,
    action: str = "patient.view",
    via: ViaLiteral = "ui",
) -> Patient:
    """Fetch permitted Patient via SQL scope; return anti-probing 404 on miss, auditing real denials."""
    norm_code = patient_code.strip().upper()
    pat = db.scalar(
        select(Patient).where(Patient.patient_code == norm_code, patient_scope_expr(user))
    )
    if pat is not None:
        return pat

    actually_exists = bool(
        db.scalar(select(exists().where(Patient.patient_code == norm_code)))
    )
    if actually_exists:
        record_audit_event(
            user_id=user.id,
            actor_role=user.role,
            action=action,
            entity_type="patient",
            entity_id=norm_code,
            outcome="denied",
            via=via,
            details={"reason": "outside_clinician_scope"},
        )
    raise PolicyDeniedError(anti_probe_not_found=True)


def get_permitted_appointment_or_raise(
    db: Session,
    user: AuthenticatedUser,
    booking_ref: str,
    *,
    action: str = "appointment.view",
    via: ViaLiteral = "ui",
    for_update: bool = False,
) -> Appointment:
    norm_ref = booking_ref.strip().upper()
    stmt = select(Appointment).where(
        Appointment.booking_ref == norm_ref, appointment_scope_expr(user)
    )
    if for_update:
        stmt = stmt.with_for_update()

    appt = db.scalar(stmt)
    if appt is not None:
        return appt

    actually_exists = bool(
        db.scalar(select(exists().where(Appointment.booking_ref == norm_ref)))
    )
    if actually_exists:
        record_audit_event(
            user_id=user.id,
            actor_role=user.role,
            action=action,
            entity_type="appointment",
            entity_id=norm_ref,
            outcome="denied",
            via=via,
            details={"reason": "outside_clinician_scope"},
        )
    raise PolicyDeniedError(anti_probe_not_found=True)


def require_can_mutate_patient(
    user: AuthenticatedUser,
    *,
    action: str = "patient.mutate",
    entity_id: str | None = None,
    via: ViaLiteral = "ui",
) -> None:
    if user.role in ("admin", "front_desk"):
        return
    record_audit_event(
        user_id=user.id,
        actor_role=user.role,
        action=action,
        entity_type="patient",
        entity_id=entity_id,
        outcome="denied",
        via=via,
    )
    raise PolicyDeniedError("Only Admin and Front Desk staff can create or edit patient profiles.")


def require_can_create_appointment(
    user: AuthenticatedUser,
    target_clinician_id: int,
    *,
    target_clinician_key: str | None = None,
    via: ViaLiteral = "ui",
) -> None:
    if user.role in ("admin", "front_desk"):
        return
    if user.role == "clinician" and target_clinician_id == user.id:
        return
    record_audit_event(
        user_id=user.id,
        actor_role=user.role,
        action="appointment.create",
        entity_type="appointment",
        entity_id=f"clinician:{target_clinician_key or target_clinician_id}",
        outcome="denied",
        via=via,
    )
    raise PolicyDeniedError("Clinicians can only book appointments on their own schedule.")


def require_can_transition_appointment(
    user: AuthenticatedUser,
    appt: Appointment,
    new_status: str,
    *,
    via: ViaLiteral = "ui",
) -> None:
    allowed = False
    if user.role == "admin":
        allowed = True
    elif user.role == "front_desk":
        allowed = new_status in ("checked_in", "cancelled")
    elif user.role == "clinician":
        allowed = appt.clinician_id == user.id and new_status in (
            "checked_in",
            "completed",
            "no_show",
            "cancelled",
        )

    if not allowed:
        record_audit_event(
            user_id=user.id,
            actor_role=user.role,
            action=f"appointment.status.{new_status}",
            entity_type="appointment",
            entity_id=appt.booking_ref,
            outcome="denied",
            via=via,
        )
        raise PolicyDeniedError(
            f"Role '{user.role}' is not permitted to mark appointment as '{new_status}'."
        )


def allowed_appointment_actions(
    user: AuthenticatedUser, appt: Appointment, now_utc: datetime
) -> list[str]:
    """Compute valid next statuses allowed by BOTH role policy AND clock invariants."""
    if appt.status in ("completed", "cancelled", "no_show"):
        return []
    if user.role == "clinician" and appt.clinician_id != user.id:
        return []

    today_ist = now_utc.astimezone(IST).date()
    slot_date_ist = appt.start_at.astimezone(IST).date()
    started = now_utc >= appt.start_at

    candidates: list[str] = []
    if appt.status == "scheduled":
        if slot_date_ist == today_ist:
            candidates.append("checked_in")
        if started and user.role in ("admin", "clinician"):
            candidates.extend(["completed", "no_show"])
        candidates.append("cancelled")
    elif appt.status == "checked_in":
        if started and user.role in ("admin", "clinician"):
            candidates.append("completed")
        candidates.append("cancelled")

    return candidates


def require_can_view_audit(user: AuthenticatedUser, *, via: ViaLiteral = "ui") -> None:
    if user.role == "admin":
        return
    record_audit_event(
        user_id=user.id,
        actor_role=user.role,
        action="audit.view",
        entity_type="audit",
        entity_id="audit_events",
        outcome="denied",
        via=via,
    )
    raise PolicyDeniedError("Only Administrators can access the governance audit log.")
