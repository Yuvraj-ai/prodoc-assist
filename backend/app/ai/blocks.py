from __future__ import annotations

from typing import Any, Literal

from backend.app.policy import AuthenticatedUser
from backend.app.schemas.chat import AssistantBlock


def build_notice_block(
    kind: Literal["denied", "unsupported", "degraded", "info"],
    title: str,
    message: str,
) -> AssistantBlock:
    return AssistantBlock(
        type="notice",
        data={"kind": kind, "title": title, "message": message},
    )


def build_patient_card_block(patient_data: dict[str, Any]) -> AssistantBlock:
    return AssistantBlock(type="patient_card", data=patient_data)


def build_patient_list_block(patients: list[dict[str, Any]]) -> AssistantBlock:
    return AssistantBlock(type="patient_list", data={"items": patients})


def build_appointment_timeline_block(
    patient_code: str, patient_name: str, appointments: list[dict[str, Any]]
) -> AssistantBlock:
    return AssistantBlock(
        type="appointment_timeline",
        data={
            "patient_code": patient_code,
            "patient_name": patient_name,
            "items": appointments,
        },
    )


def build_slot_availability_block(slot_payload: dict[str, Any]) -> AssistantBlock:
    return AssistantBlock(type="slot_availability", data=slot_payload)


def build_status_chart_block(summary_payload: dict[str, Any]) -> AssistantBlock:
    return AssistantBlock(type="status_chart", data=summary_payload)


def build_confirmation_card_block(
    kind: Literal["book_appointment", "cancel_appointment"],
    summary: dict[str, Any],
) -> AssistantBlock:
    return AssistantBlock(
        type="confirmation_card",
        data={"kind": kind, **summary},
    )


def generate_role_safe_followups(
    user: AuthenticatedUser,
    *,
    used_tools: list[str],
    outcome_kind: str,
    last_patient_code: str | None = None,
) -> list[str]:
    if outcome_kind == "denied":
        if user.role == "clinician":
            return [
                "Show my scheduled appointments for today",
                "List my open consultation slots tomorrow",
                "What are the clinic's record privacy rules?",
            ]
        return [
            "What are the clinic opening hours?",
            "How does the 24-hour cancellation policy work?",
        ]

    if "search_patient" in used_tools and last_patient_code:
        base = [f"Show upcoming appointments for {last_patient_code}"]
        if user.role in ("admin", "front_desk"):
            base.append("Check open appointment slots tomorrow")
        else:
            base.append("Check my open slots tomorrow")
        base.append("What documents should a patient bring for check-in?")
        return base[:3]

    if "get_patient_appointments" in used_tools and last_patient_code:
        return [
            f"Look up intake profile and allergies for {last_patient_code}",
            "What is the follow-up consultation fee within 15 days?",
            "What is the late cancellation policy?",
        ]

    if "search_clinic_documents" in used_tools:
        if user.role in ("admin", "front_desk"):
            return [
                "Summarize today's clinic schedule by status",
                "What does a new consultation vs follow-up cost?",
                "How do home lab sample collections work?",
            ]
        return [
            "Summarize my schedule for the next 7 days",
            "What are the lab sample collection hours?",
            "How long are patient visit records retained?",
        ]

    if user.role in ("admin", "front_desk"):
        return [
            "Summarize today's clinic schedule",
            "Check open slots for Dr. Chitra Menon tomorrow",
            "What is the clinic's cancellation and no-show fee policy?",
        ]
    return [
        "Summarize my appointments for today",
        "Check my available slots tomorrow",
        "What are the morning lab sample collection hours?",
    ]
