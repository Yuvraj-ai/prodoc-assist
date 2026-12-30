from __future__ import annotations

import re
from datetime import date, datetime
from typing import Any, Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

IST = ZoneInfo("Asia/Kolkata")
PHONE_RE = re.compile(r"^\+?[0-9][0-9\s\-]{6,22}$")
TIME_SLOT_RE = re.compile(r"^([01][0-9]|2[0-3]):(00|30)$")

GenderLiteral = Literal["female", "male", "other"]
BloodGroupLiteral = Literal["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]
VisitTypeLiteral = Literal["new_consultation", "follow_up", "routine_review"]
AppointmentStatusLiteral = Literal[
    "scheduled", "checked_in", "completed", "cancelled", "no_show"
]


def compute_age_years(dob: date, ref_date: date | None = None) -> int:
    today = ref_date or datetime.now(IST).date()
    return today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))


def _validate_dob(dob: date) -> date:
    today = datetime.now(IST).date()
    if dob > today:
        raise ValueError("Date of birth cannot be in the future.")
    oldest = date(today.year - 120, today.month, min(today.day, 28))
    if dob < oldest:
        raise ValueError("Date of birth cannot be more than 120 years ago.")
    return dob


def _validate_phone(val: str) -> str:
    cleaned = val.strip()
    if not PHONE_RE.match(cleaned):
        raise ValueError("Enter a valid phone number (7 to 22 digits, optional + prefix).")
    return cleaned


def _clean_tag_list(items: list[str]) -> list[str]:
    out: list[str] = []
    for raw in items[:15]:
        s = raw.strip()
        if s:
            if len(s) > 80:
                raise ValueError("Each tag must be 80 characters or fewer.")
            out.append(s)
    return out


class ClinicianSummaryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    key: str
    name: str
    specialty: str | None = None
    room_number: str | None = None


class AppointmentResponse(BaseModel):
    id: int
    booking_ref: str
    patient_id: int
    patient_code: str
    patient_name: str
    patient_age: int
    patient_gender: GenderLiteral
    patient_allergies: list[str] = Field(default_factory=list)
    clinician_id: int
    clinician_key: str
    clinician_name: str
    clinician_specialty: str | None = None
    room_number: str | None = None
    start_at: str
    date_ist: str
    time_ist: str
    start_at_ist_label: str
    duration_minutes: int = 30
    visit_type: VisitTypeLiteral
    reason: str
    status: AppointmentStatusLiteral
    cancelled_reason: str | None = None
    visit_summary: str | None = None
    late_cancellation_fee_applies: bool = False
    allowed_actions: list[AppointmentStatusLiteral] = Field(default_factory=list)


class AppointmentListResponse(BaseModel):
    items: list[AppointmentResponse]
    total: int
    page: int
    page_size: int


class PatientSummaryResponse(BaseModel):
    id: int
    patient_code: str
    name: str
    dob: str
    age: int
    is_minor: bool
    gender: GenderLiteral
    blood_group: BloodGroupLiteral | None = None
    phone: str
    email: str | None = None
    address: str
    emergency_contact_name: str
    emergency_contact_phone: str
    guardian_name: str | None = None
    allergies: list[str] = Field(default_factory=list)
    chronic_tags: list[str] = Field(default_factory=list)
    insurance_provider: str | None = None
    primary_clinician: ClinicianSummaryResponse
    is_shared_care: bool = False
    next_appointment_at: str | None = None
    next_appointment_ist: str | None = None


class PatientDetailResponse(PatientSummaryResponse):
    appointments: list[AppointmentResponse] = Field(default_factory=list)


class PatientListResponse(BaseModel):
    items: list[PatientSummaryResponse]
    total: int
    page: int
    page_size: int


class PatientRedactedForLLM(BaseModel):
    """PII-redacted Pydantic projection sent to the LLM (strips phone, email, address, emergency_contact_phone)."""

    patient_code: str
    name: str
    dob: str
    age: int
    is_minor: bool
    gender: GenderLiteral
    blood_group: str | None = None
    guardian_name: str | None = None
    allergies: list[str] = Field(default_factory=list)
    chronic_tags: list[str] = Field(default_factory=list)
    insurance_provider: str | None = None
    primary_clinician: str
    primary_clinician_key: str
    is_shared_care: bool = False
    next_appointment_ist: str | None = None
    last_completed_visit_summary: str | None = None
    contact_displayed_in_patient_card: bool = True


class SlotCellResponse(BaseModel):
    time_ist: str
    start_at_utc: str
    state: Literal["available", "booked", "past", "unavailable"]


class ClinicianSlotsResponse(BaseModel):
    date: str
    clinician: ClinicianSummaryResponse
    slots: list[SlotCellResponse]


class StatusCountItem(BaseModel):
    status: AppointmentStatusLiteral
    count: int


class VisitMixItem(BaseModel):
    visit_type: VisitTypeLiteral
    count: int


class DashboardSummaryResponse(BaseModel):
    mode: Literal["clinic_flow", "provider_day_sheet"]
    date: str
    window: str
    kpis: dict[str, int]
    today_schedule: list[AppointmentResponse]
    status_distribution: list[StatusCountItem]
    visit_mix: list[VisitMixItem] | None = None
    load_series: list[dict[str, Any]]


class PatientCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=2, max_length=120)
    dob: date
    gender: GenderLiteral
    blood_group: BloodGroupLiteral | None = None
    phone: str
    email: EmailStr | None = None
    address: str = Field(min_length=5, max_length=300)
    emergency_contact_name: str = Field(min_length=2, max_length=120)
    emergency_contact_phone: str
    guardian_name: str | None = Field(default=None, max_length=120)
    allergies: list[str] = Field(default_factory=list)
    chronic_tags: list[str] = Field(default_factory=list)
    insurance_provider: str | None = Field(default=None, max_length=150)
    primary_clinician_key: str = Field(min_length=2, max_length=32)
    confirm_duplicate: bool = False

    @field_validator("name", "address", "emergency_contact_name")
    @classmethod
    def _strip_required_text(cls, v: str) -> str:
        s = v.strip()
        if len(s) < 2:
            raise ValueError("Field cannot be blank.")
        return s

    @field_validator("dob")
    @classmethod
    def _check_dob(cls, v: date) -> date:
        return _validate_dob(v)

    @field_validator("phone", "emergency_contact_phone")
    @classmethod
    def _check_phones(cls, v: str) -> str:
        return _validate_phone(v)

    @field_validator("allergies", "chronic_tags")
    @classmethod
    def _check_tags(cls, v: list[str]) -> list[str]:
        return _clean_tag_list(v)

    @model_validator(mode="after")
    def _enforce_minor_guardian(self) -> PatientCreateRequest:
        if compute_age_years(self.dob) < 18:
            if not self.guardian_name or len(self.guardian_name.strip()) < 2:
                from backend.app.core.errors import AppError

                raise AppError(
                    "VALIDATION_ERROR",
                    "Guardian name is required for patients under 18 years of age.",
                    status_code=422,
                    fields={
                        "guardian_name": "Guardian name is required for patients under 18."
                    },
                )
        if self.guardian_name:
            self.guardian_name = self.guardian_name.strip()
        return self


class PatientUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=2, max_length=120)
    dob: date | None = None
    gender: GenderLiteral | None = None
    blood_group: BloodGroupLiteral | None = None
    phone: str | None = None
    email: EmailStr | None = None
    address: str | None = Field(default=None, min_length=5, max_length=300)
    emergency_contact_name: str | None = Field(default=None, min_length=2, max_length=120)
    emergency_contact_phone: str | None = None
    guardian_name: str | None = Field(default=None, max_length=120)
    allergies: list[str] | None = None
    chronic_tags: list[str] | None = None
    insurance_provider: str | None = Field(default=None, max_length=150)
    primary_clinician_key: str | None = Field(default=None, min_length=2, max_length=32)

    @field_validator("dob")
    @classmethod
    def _check_dob(cls, v: date | None) -> date | None:
        return _validate_dob(v) if v is not None else None

    @field_validator("phone", "emergency_contact_phone")
    @classmethod
    def _check_phones(cls, v: str | None) -> str | None:
        return _validate_phone(v) if v is not None else None

    @field_validator("allergies", "chronic_tags")
    @classmethod
    def _check_tags(cls, v: list[str] | None) -> list[str] | None:
        return _clean_tag_list(v) if v is not None else None


class AppointmentCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    patient_code: str = Field(pattern=r"^PT-[0-9]{4,}$")
    clinician_key: str = Field(min_length=2, max_length=32)
    date_ist: date
    time_ist: str
    visit_type: VisitTypeLiteral
    reason: str = Field(min_length=3, max_length=300)

    @field_validator("time_ist")
    @classmethod
    def _check_slot_time(cls, v: str) -> str:
        s = v.strip()
        if not TIME_SLOT_RE.match(s):
            raise ValueError("Appointments must align to 30-minute slots (:00 or :30).")
        hh, mm = map(int, s.split(":"))
        if hh < 9 or hh > 17:
            raise ValueError(
                "Clinic consultation slots run from 09:00 to 17:30 IST (closing at 18:00)."
            )
        return f"{hh:02d}:{mm:02d}"

    @field_validator("reason")
    @classmethod
    def _strip_reason(cls, v: str) -> str:
        s = v.strip()
        if len(s) < 3:
            raise ValueError("Reason must be at least 3 characters.")
        return s


class AppointmentStatusRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["checked_in", "completed", "cancelled", "no_show"]
    cancelled_reason: str | None = Field(default=None, max_length=300)
    visit_summary: str | None = Field(default=None, max_length=500)
    confirm_cancellation: bool = False

    @model_validator(mode="after")
    def _check_cancellation_confirm(self) -> AppointmentStatusRequest:
        if self.status == "cancelled" and not self.confirm_cancellation:
            raise ValueError(
                "Explicit confirmation (confirm_cancellation=true) is required to cancel an appointment."
            )
        if self.cancelled_reason is not None and self.status != "cancelled":
            raise ValueError("cancelled_reason is only valid when cancelling.")
        if self.visit_summary is not None and self.status != "completed":
            raise ValueError("visit_summary is only valid when marking completed.")
        return self
