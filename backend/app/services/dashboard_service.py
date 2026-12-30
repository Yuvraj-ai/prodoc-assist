from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from backend.app.db.models import Appointment, Patient, User
from backend.app.policy import (
    AuthenticatedUser,
    appointment_scope_expr,
    patient_scope_expr,
)
from backend.app.schemas.domain import (
    AppointmentStatusLiteral,
    DashboardSummaryResponse,
    StatusCountItem,
    VisitMixItem,
    VisitTypeLiteral,
)
from backend.app.services.patient_service import serialize_appointment_item

IST = ZoneInfo("Asia/Kolkata")
SLOTS_PER_CLINICIAN_DAY = 18
ALL_STATUSES: tuple[AppointmentStatusLiteral, ...] = (
    "scheduled",
    "checked_in",
    "completed",
    "cancelled",
    "no_show",
)
ALL_VISIT_TYPES: tuple[VisitTypeLiteral, ...] = (
    "new_consultation",
    "follow_up",
    "routine_review",
)


def get_dashboard_summary(
    db: Session,
    user: AuthenticatedUser,
    *,
    target_date: date | None = None,
    window: str = "7d",
) -> DashboardSummaryResponse:
    now_utc = datetime.now(timezone.utc)
    today_ist = target_date or now_utc.astimezone(IST).date()

    day_start_utc = datetime.combine(today_ist, time(0, 0), tzinfo=IST).astimezone(
        timezone.utc
    )
    day_end_utc = datetime.combine(today_ist, time(23, 59, 59), tzinfo=IST).astimezone(
        timezone.utc
    )

    today_rows = db.scalars(
        select(Appointment)
        .options(joinedload(Appointment.patient), joinedload(Appointment.clinician))
        .where(
            appointment_scope_expr(user),
            Appointment.start_at >= day_start_utc,
            Appointment.start_at <= day_end_utc,
        )
        .order_by(Appointment.start_at.asc())
    ).all()

    today_schedule = [
        serialize_appointment_item(
            a, user, patient=a.patient, clinician=a.clinician, now_utc=now_utc
        )
        for a in today_rows
    ]

    total_permitted_patients = int(
        db.scalar(
            select(func.count()).select_from(Patient).where(patient_scope_expr(user))
        )
        or 0
    )

    today_total = len(today_rows)
    checked_in_count = sum(1 for a in today_rows if a.status == "checked_in")
    scheduled_count = sum(1 for a in today_rows if a.status == "scheduled")
    completed_count = sum(1 for a in today_rows if a.status == "completed")
    cancelled_or_no_show = sum(
        1 for a in today_rows if a.status in ("cancelled", "no_show")
    )
    active_booked_today = sum(1 for a in today_rows if a.status != "cancelled")
    allergy_alerts_today = sum(
        1
        for a in today_rows
        if a.status != "cancelled" and len(a.patient.allergies or []) > 0
    )

    span_days = 30 if window == "30d" else 7
    win_start = datetime.combine(
        today_ist - timedelta(days=span_days - 1), time(0, 0), tzinfo=IST
    ).astimezone(timezone.utc)
    win_end = datetime.combine(
        today_ist + timedelta(days=span_days), time(23, 59, 59), tzinfo=IST
    ).astimezone(timezone.utc)

    status_counts_raw = dict(
        db.execute(
            select(Appointment.status, func.count())
            .where(
                appointment_scope_expr(user),
                Appointment.start_at >= win_start,
                Appointment.start_at <= win_end,
            )
            .group_by(Appointment.status)
        ).all()
    )
    status_distribution = [
        StatusCountItem(status=st, count=int(status_counts_raw.get(st, 0)))
        for st in ALL_STATUSES
    ]

    if user.role in ("admin", "front_desk"):
        clinicians = db.scalars(
            select(User)
            .where(User.role == "clinician", User.is_active.is_(True))
            .order_by(User.key.asc())
        ).all()
        load_series: list[dict[str, Any]] = []
        for clin in clinicians:
            c_rows = [a for a in today_rows if a.clinician_id == clin.id]
            c_active = sum(1 for a in c_rows if a.status != "cancelled")
            load_series.append(
                {
                    "key": clin.key,
                    "label": clin.name,
                    "room_number": clin.room_number,
                    "specialty": clin.specialty,
                    "scheduled": sum(1 for a in c_rows if a.status == "scheduled"),
                    "checked_in": sum(1 for a in c_rows if a.status == "checked_in"),
                    "completed": sum(1 for a in c_rows if a.status == "completed"),
                    "no_show": sum(1 for a in c_rows if a.status == "no_show"),
                    "cancelled": sum(1 for a in c_rows if a.status == "cancelled"),
                    "open_slots": max(0, SLOTS_PER_CLINICIAN_DAY - c_active),
                    "capacity": SLOTS_PER_CLINICIAN_DAY,
                }
            )
        return DashboardSummaryResponse(
            mode="clinic_flow",
            date=today_ist.isoformat(),
            window=window,
            kpis={
                "today_total": today_total,
                "waiting_or_checked_in": checked_in_count,
                "scheduled_upcoming_today": scheduled_count,
                "completed_today": completed_count,
                "cancelled_or_no_show_today": cancelled_or_no_show,
                "total_permitted_patients": total_permitted_patients,
            },
            today_schedule=today_schedule,
            status_distribution=status_distribution,
            load_series=load_series,
        )

    week_start_date = today_ist - timedelta(days=1)
    week_end_date = today_ist + timedelta(days=5)
    w_start_utc = datetime.combine(
        week_start_date, time(0, 0), tzinfo=IST
    ).astimezone(timezone.utc)
    w_end_utc = datetime.combine(
        week_end_date, time(23, 59, 59), tzinfo=IST
    ).astimezone(timezone.utc)

    own_week_rows = db.scalars(
        select(Appointment).where(
            Appointment.clinician_id == user.id,
            Appointment.start_at >= w_start_utc,
            Appointment.start_at <= w_end_utc,
        )
    ).all()

    by_day: dict[date, list[Appointment]] = {
        week_start_date + timedelta(days=i): [] for i in range(7)
    }
    for a in own_week_rows:
        d = a.start_at.astimezone(IST).date()
        if d in by_day:
            by_day[d].append(a)

    daily_series: list[dict[str, Any]] = []
    for d, items in sorted(by_day.items()):
        active = sum(1 for a in items if a.status != "cancelled")
        daily_series.append(
            {
                "date": d.isoformat(),
                "label": d.strftime("%a %d"),
                "scheduled": sum(
                    1 for a in items if a.status in ("scheduled", "checked_in")
                ),
                "completed": sum(1 for a in items if a.status == "completed"),
                "cancelled_or_no_show": sum(
                    1 for a in items if a.status in ("cancelled", "no_show")
                ),
                "open_slots": max(0, SLOTS_PER_CLINICIAN_DAY - active),
                "capacity": SLOTS_PER_CLINICIAN_DAY,
            }
        )

    visit_mix_raw = dict(
        db.execute(
            select(Appointment.visit_type, func.count())
            .where(
                Appointment.clinician_id == user.id,
                Appointment.start_at >= win_start,
                Appointment.start_at <= win_end,
                Appointment.status != "cancelled",
            )
            .group_by(Appointment.visit_type)
        ).all()
    )
    visit_mix = [
        VisitMixItem(visit_type=vt, count=int(visit_mix_raw.get(vt, 0)))
        for vt in ALL_VISIT_TYPES
    ]

    return DashboardSummaryResponse(
        mode="provider_day_sheet",
        date=today_ist.isoformat(),
        window=window,
        kpis={
            "ready_checked_in_now": checked_in_count,
            "remaining_scheduled_today": scheduled_count,
            "completed_today": completed_count,
            "open_slots_today": max(0, SLOTS_PER_CLINICIAN_DAY - active_booked_today),
            "allergy_alerts_today": allergy_alerts_today,
            "total_permitted_patients": total_permitted_patients,
        },
        today_schedule=today_schedule,
        status_distribution=status_distribution,
        visit_mix=visit_mix,
        load_series=daily_series,
    )
