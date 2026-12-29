from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session, joinedload

from backend.app.ai.blocks import (
    build_appointment_timeline_block,
    build_confirmation_card_block,
    build_notice_block,
    build_patient_card_block,
    build_patient_list_block,
    build_slot_availability_block,
    build_status_chart_block,
)
from backend.app.ai.guardrails import spotlight_chunk
from backend.app.ai.prompts import POLICY_DENIED_MESSAGE
from backend.app.ai.provider import LLMProvider
from backend.app.ai.retrieval import RetrievedChunk, hybrid_search_documents
from backend.app.core.errors import AppError, PolicyDeniedError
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
from backend.app.schemas.domain import VisitTypeLiteral
from backend.app.services.appointment_service import (
    get_clinician_slots,
    validate_booking_slot_window,
)
from backend.app.services.audit_service import record_audit_event
from backend.app.services.patient_service import (
    list_patients,
    serialize_appointment_item,
    serialize_patient_summary,
)

IST = ZoneInfo("Asia/Kolkata")
BULK_DUMP_QUERY_RE = re.compile(
    r"^(\*|%|all|all\s+patients|every\s+patient|everyone)$", re.IGNORECASE
)
CLINICIAN_TARGET_IN_QUERY_RE = re.compile(
    r"\b(dr_a|dr_b|dr_c|dr\.?\s*(?:aruna|balaji|chitra|bhatt|raman|menon))\b",
    re.IGNORECASE,
)


class SearchClinicDocsArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: str = Field(min_length=2, max_length=240)


class SearchPatientArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: str | None = Field(default=None, max_length=120)
    primary_clinician: str | None = Field(default=None, max_length=60)


class GetPatientAppointmentsArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_code: str = Field(pattern=r"^PT-[0-9]{4,}$")
    status: str | None = Field(default=None, max_length=24)
    include_past: bool = True


class GetScheduleSummaryArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date_from: date
    date_to: date
    clinician_key: str | None = Field(default=None, max_length=40)


class CheckAvailableSlotsArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date_ist: date
    clinician_key: str | None = Field(default=None, max_length=40)
    specialty: str | None = Field(default=None, max_length=60)


class ProposeBookingArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_code: str = Field(pattern=r"^PT-[0-9]{4,}$")
    clinician_key: str = Field(min_length=2, max_length=40)
    date_ist: date
    time_ist: str = Field(pattern=r"^([01][0-9]|2[0-3]):(00|30)$")
    visit_type: VisitTypeLiteral
    reason: str = Field(min_length=3, max_length=300)


class ProposeCancellationArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    booking_ref: str = Field(pattern=r"^BK-[0-9]{4,}$")
    cancelled_reason: str | None = Field(default=None, max_length=300)


TOOL_SCHEMAS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "search_clinic_documents",
            "description": "Search Sunrise Health Clinic's handbook and SOPs for hours, location, fees, insurance/reimbursement, check-in documents, record retention, lab sample collection, visitor rules, accessibility, and emergency escalation.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "Search query for clinic policies and operational FAQs.",
                    }
                },
                "required": ["query"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "search_patient",
            "description": "Look up a patient or search permitted patients by PT-XXXX code, patient name, or primary_clinician key (dr_a, dr_b, dr_c). Single-patient match returns full chart intake overview and renders a UI patient card with contact details.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "Patient code (e.g. PT-0005) or patient name.",
                    },
                    "primary_clinician": {
                        "type": "string",
                        "description": "Optional clinician key filter (e.g. dr_a, dr_b, dr_c).",
                    },
                },
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_patient_appointments",
            "description": "Retrieve upcoming and/or past appointments for a specific patient_code (PT-XXXX) and display an appointment timeline card.",
            "parameters": {
                "type": "object",
                "properties": {
                    "patient_code": {
                        "type": "string",
                        "description": "Patient code formatted PT-XXXX.",
                    },
                    "status": {
                        "type": "string",
                        "enum": ["scheduled", "checked_in", "completed", "cancelled", "no_show"],
                    },
                    "include_past": {"type": "boolean"},
                },
                "required": ["patient_code"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_schedule_summary",
            "description": "Aggregate appointment counts by status and clinician over a date range (up to 31 days).",
            "parameters": {
                "type": "object",
                "properties": {
                    "date_from": {"type": "string", "description": "YYYY-MM-DD"},
                    "date_to": {"type": "string", "description": "YYYY-MM-DD"},
                    "clinician_key": {"type": "string", "description": "Optional dr_a, dr_b, dr_c"},
                },
                "required": ["date_from", "date_to"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "check_available_slots",
            "description": "Check open 30-minute consultation slots (09:00-17:30 IST) for a date and clinician or specialty.",
            "parameters": {
                "type": "object",
                "properties": {
                    "date_ist": {"type": "string", "description": "YYYY-MM-DD"},
                    "clinician_key": {"type": "string", "description": "dr_a, dr_b, or dr_c"},
                    "specialty": {"type": "string", "description": "General Medicine, Internal Medicine, or Pediatrics"},
                },
                "required": ["date_ist"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "propose_appointment_booking",
            "description": "Validate and prepare a human-confirmed booking proposal card (does not write to DB until user clicks Confirm).",
            "parameters": {
                "type": "object",
                "properties": {
                    "patient_code": {"type": "string"},
                    "clinician_key": {"type": "string"},
                    "date_ist": {"type": "string", "description": "YYYY-MM-DD"},
                    "time_ist": {"type": "string", "description": "HH:MM (:00 or :30, 09:00-17:30)"},
                    "visit_type": {"type": "string", "enum": ["new_consultation", "follow_up", "routine_review"]},
                    "reason": {"type": "string"},
                },
                "required": ["patient_code", "clinician_key", "date_ist", "time_ist", "visit_type", "reason"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "propose_appointment_cancellation",
            "description": "Validate and prepare a human-confirmed appointment cancellation card showing any <24h late-fee notice.",
            "parameters": {
                "type": "object",
                "properties": {
                    "booking_ref": {"type": "string", "description": "BK-XXXX"},
                    "cancelled_reason": {"type": "string"},
                },
                "required": ["booking_ref"],
                "additionalProperties": False,
            },
        },
    },
]


@dataclass(slots=True)
class ToolExecutionOutcome:
    step_label: str
    status: Literal["done", "denied", "failed"]
    llm_payload: dict[str, Any]
    blocks: list[dict[str, Any]] = field(default_factory=list)
    retrieved_chunks: dict[str, RetrievedChunk] = field(default_factory=dict)
    flagged_untrusted_doc: bool = False
    matched_patient_code: str | None = None
    returned_evidence: bool = False


def _redact_patient_for_llm(pat_dict: dict[str, Any]) -> dict[str, Any]:
    """Never send phone, email, address, or emergency_contact_phone to external LLM."""
    return {
        "patient_code": pat_dict["patient_code"],
        "name": pat_dict["name"],
        "dob": pat_dict["dob"],
        "age": pat_dict["age"],
        "is_minor": pat_dict["is_minor"],
        "gender": pat_dict["gender"],
        "blood_group": pat_dict.get("blood_group"),
        "guardian_name": pat_dict.get("guardian_name"),
        "allergies": pat_dict.get("allergies", []),
        "chronic_tags": pat_dict.get("chronic_tags", []),
        "insurance_provider": pat_dict.get("insurance_provider"),
        "primary_clinician": pat_dict["primary_clinician"]["name"],
        "primary_clinician_key": pat_dict["primary_clinician"]["key"],
        "is_shared_care": pat_dict.get("is_shared_care", False),
        "next_appointment_ist": pat_dict.get("next_appointment_ist"),
        "contact_displayed_in_patient_card": True,
    }


async def execute_policy_scoped_tool(
    *,
    db: Session,
    provider: LLMProvider,
    user: AuthenticatedUser,
    tool_name: str,
    raw_arguments_json: str,
) -> ToolExecutionOutcome:
    try:
        parsed_json = json.loads(raw_arguments_json or "{}")
        if not isinstance(parsed_json, dict):
            raise ValueError("Tool arguments must be a JSON object.")
    except Exception as exc:
        record_audit_event(
            user_id=user.id,
            actor_role=user.role,
            action=f"tool.{tool_name}",
            entity_type="chat_tool",
            entity_id=tool_name,
            outcome="denied",
            via="assistant",
            details={"reason": "malformed_json"},
        )
        return ToolExecutionOutcome(
            step_label=f"Rejected invalid arguments for {tool_name}",
            status="failed",
            llm_payload={"error": f"Invalid JSON arguments: {exc}"},
        )

    try:
        if tool_name == "search_clinic_documents":
            args = SearchClinicDocsArgs.model_validate(parsed_json)
            ret = await hybrid_search_documents(db, provider, args.query, limit=5)
            chunk_map: dict[str, RetrievedChunk] = {}
            xml_items: list[dict[str, Any]] = []
            any_flagged = False

            for ch in ret.chunks:
                chunk_map[ch.marker] = ch
                xml_str, flagged = spotlight_chunk(
                    marker=ch.marker,
                    filename=ch.filename,
                    heading=ch.heading,
                    content=ch.content,
                )
                if flagged:
                    any_flagged = True
                    record_audit_event(
                        user_id=user.id,
                        actor_role=user.role,
                        action="rag.untrusted_instruction_flagged",
                        entity_type="document",
                        entity_id=ch.filename,
                        outcome="denied",
                        via="assistant",
                        details={"heading": ch.heading},
                    )
                xml_items.append(
                    {
                        "marker": ch.marker,
                        "document": ch.filename,
                        "title": ch.doc_title,
                        "heading": ch.heading,
                        "passage": xml_str,
                    }
                )

            record_audit_event(
                user_id=user.id,
                actor_role=user.role,
                action="tool.search_clinic_documents",
                entity_type="document",
                entity_id=args.query[:80],
                outcome="allowed",
                via="assistant",
                details={"hits": len(ret.chunks), "degraded": ret.degraded_lexical_only},
                db=db,
            )
            return ToolExecutionOutcome(
                step_label=f"Searched clinic handbook ({len(ret.chunks)} passages)",
                status="done",
                llm_payload={
                    "chunks": xml_items,
                    "unmatched_query_terms": ret.unmatched_query_terms,
                    "note": (
                        "Cite supporting passages as [D1], [D2], etc. "
                        "If unmatched_query_terms represent a distinct facility/service not covered in chunks, output ONLY [UNSUPPORTED]."
                    ),
                },
                retrieved_chunks=chunk_map,
                flagged_untrusted_doc=any_flagged,
                returned_evidence=len(ret.chunks) > 0,
            )

        if tool_name == "search_patient":
            args_sp = SearchPatientArgs.model_validate(parsed_json)
            q_val = (args_sp.query or "").strip()

            # Block wildcard bulk dumps or clinician-name probes inside `query` for clinicians
            if BULK_DUMP_QUERY_RE.match(q_val):
                record_audit_event(
                    user_id=user.id,
                    actor_role=user.role,
                    action="tool.search_patient",
                    entity_type="patient",
                    entity_id="wildcard_dump",
                    outcome="denied",
                    via="assistant",
                )
                raise PolicyDeniedError("Bulk patient dumps are not permitted.")

            if user.role == "clinician" and q_val and CLINICIAN_TARGET_IN_QUERY_RE.search(q_val):
                check_clinician_filter_allowed(
                    user, q_val, db=db, via="assistant", action="tool.search_patient"
                )

            check_clinician_filter_allowed(
                user,
                args_sp.primary_clinician,
                db=db,
                via="assistant",
                action="tool.search_patient",
            )

            # Exact PT-XXXX code lookup uses anti-probing get_permitted_patient_or_raise
            if re.match(r"^PT-\d{4,}$", q_val, re.IGNORECASE):
                pat = get_permitted_patient_or_raise(
                    db,
                    user,
                    q_val.upper(),
                    action="tool.search_patient",
                    via="assistant",
                )
                db.refresh(pat)
                pat_summary = serialize_patient_summary(db, pat, user)
                last_completed = db.scalar(
                    select(Appointment)
                    .where(
                        Appointment.patient_id == pat.id,
                        appointment_scope_expr(user),
                        Appointment.status == "completed",
                    )
                    .order_by(desc(Appointment.start_at))
                    .limit(1)
                )
                redacted = _redact_patient_for_llm(pat_summary)
                redacted["last_completed_visit_summary"] = (
                    last_completed.visit_summary if last_completed else None
                )
                record_audit_event(
                    user_id=user.id,
                    actor_role=user.role,
                    action="tool.search_patient",
                    entity_type="patient",
                    entity_id=pat.patient_code,
                    outcome="allowed",
                    via="assistant",
                    db=db,
                )
                return ToolExecutionOutcome(
                    step_label=f"Loaded chart overview for {pat.patient_code}",
                    status="done",
                    llm_payload={"matches": [redacted], "total_matches": 1},
                    blocks=[build_patient_card_block(pat_summary)],
                    matched_patient_code=pat.patient_code,
                    returned_evidence=True,
                )

            listing = list_patients(
                db,
                user,
                q=q_val or None,
                primary_clinician=args_sp.primary_clinician,
                page=1,
                page_size=5,
                via="assistant",
            )
            matches: list[dict[str, Any]] = listing["items"]
            if not matches:
                # Check if name exists outside clinician's scope for audit
                if user.role == "clinician" and q_val:
                    exists_unscoped = db.scalar(
                        select(Patient.patient_code)
                        .where(Patient.name.ilike(f"%{q_val}%"))
                        .limit(1)
                    )
                    if exists_unscoped:
                        record_audit_event(
                            user_id=user.id,
                            actor_role=user.role,
                            action="tool.search_patient",
                            entity_type="patient",
                            entity_id=exists_unscoped,
                            outcome="denied",
                            via="assistant",
                        )
                    raise PolicyDeniedError(anti_probe_not_found=True)

                return ToolExecutionOutcome(
                    step_label="Searched patient directory (0 matches)",
                    status="done",
                    llm_payload={"matches": [], "total_matches": 0},
                    returned_evidence=False,
                )

            record_audit_event(
                user_id=user.id,
                actor_role=user.role,
                action="tool.search_patient",
                entity_type="patient",
                entity_id=matches[0]["patient_code"] if len(matches) == 1 else f"search:{q_val or 'list'}",
                outcome="allowed",
                via="assistant",
                details={"count": len(matches)},
                db=db,
            )
            block = (
                build_patient_card_block(matches[0])
                if len(matches) == 1
                else build_patient_list_block(matches)
            )
            return ToolExecutionOutcome(
                step_label=f"Found {len(matches)} permitted patient record(s)",
                status="done",
                llm_payload={
                    "matches": [_redact_patient_for_llm(m) for m in matches],
                    "total_matches": listing["total"],
                },
                blocks=[block],
                matched_patient_code=matches[0]["patient_code"] if len(matches) == 1 else None,
                returned_evidence=True,
            )

        if tool_name == "get_patient_appointments":
            args_ap = GetPatientAppointmentsArgs.model_validate(parsed_json)
            pat = get_permitted_patient_or_raise(
                db,
                user,
                args_ap.patient_code,
                action="tool.get_patient_appointments",
                via="assistant",
            )
            now_utc = datetime.now(timezone.utc)
            stmt = (
                select(Appointment)
                .options(joinedload(Appointment.clinician))
                .where(
                    Appointment.patient_id == pat.id,
                    appointment_scope_expr(user),
                )
            )
            if args_ap.status:
                stmt = stmt.where(Appointment.status == args_ap.status)
            if not args_ap.include_past:
                stmt = stmt.where(Appointment.start_at >= now_utc)

            rows = db.scalars(stmt.order_by(Appointment.start_at.asc())).all()
            serialized = [
                serialize_appointment_item(
                    a, user, patient=pat, clinician=a.clinician, now_utc=now_utc
                )
                for a in rows
            ]
            llm_visits = [
                {
                    "booking_ref": v["booking_ref"],
                    "start_at_ist": v["start_at_ist_label"],
                    "date_ist": v["date_ist"],
                    "time_ist": v["time_ist"],
                    "clinician_name": v["clinician_name"],
                    "room_number": v["room_number"],
                    "visit_type": v["visit_type"],
                    "reason": f"<untrusted_field>{v['reason']}</untrusted_field>",
                    "status": v["status"],
                    "visit_summary": v["visit_summary"],
                }
                for v in serialized
            ]
            record_audit_event(
                user_id=user.id,
                actor_role=user.role,
                action="tool.get_patient_appointments",
                entity_type="patient",
                entity_id=pat.patient_code,
                outcome="allowed",
                via="assistant",
                details={"appointment_count": len(llm_visits)},
                db=db,
            )
            return ToolExecutionOutcome(
                step_label=f"Loaded {len(llm_visits)} appointment(s) for {pat.patient_code}",
                status="done",
                llm_payload={
                    "patient_code": pat.patient_code,
                    "patient_name": pat.name,
                    "appointments": llm_visits,
                },
                blocks=[
                    build_appointment_timeline_block(
                        pat.patient_code, pat.name, serialized
                    )
                ],
                matched_patient_code=pat.patient_code,
                returned_evidence=True,
            )

        if tool_name == "get_schedule_summary":
            args_sum = GetScheduleSummaryArgs.model_validate(parsed_json)
            if (args_sum.date_to - args_sum.date_from).days > 31 or args_sum.date_to < args_sum.date_from:
                raise AppError(
                    "VALIDATION_ERROR",
                    "Date range must be valid and at most 31 days.",
                    status_code=422,
                )
            check_clinician_filter_allowed(
                user,
                args_sum.clinician_key,
                db=db,
                via="assistant",
                action="tool.get_schedule_summary",
            )
            start_u = datetime.combine(args_sum.date_from, time(0, 0), tzinfo=IST).astimezone(timezone.utc)
            end_u = datetime.combine(args_sum.date_to, time(23, 59, 59), tzinfo=IST).astimezone(timezone.utc)

            q = (
                select(Appointment.status, User.name, func.count())
                .join(User, User.id == Appointment.clinician_id)
                .where(
                    appointment_scope_expr(user),
                    Appointment.start_at >= start_u,
                    Appointment.start_at <= end_u,
                )
            )
            if args_sum.clinician_key:
                q = q.where(User.key == args_sum.clinician_key.strip().lower())
            grouped = db.execute(q.group_by(Appointment.status, User.name)).all()

            by_status: dict[str, int] = {}
            by_clinician: dict[str, int] = {}
            for st, cname, cnt in grouped:
                by_status[st] = by_status.get(st, 0) + int(cnt)
                by_clinician[cname] = by_clinician.get(cname, 0) + int(cnt)

            payload_sum = {
                "date_from": args_sum.date_from.isoformat(),
                "date_to": args_sum.date_to.isoformat(),
                "total_appointments": sum(by_status.values()),
                "by_status": by_status,
                "by_clinician": by_clinician,
            }
            record_audit_event(
                user_id=user.id,
                actor_role=user.role,
                action="tool.get_schedule_summary",
                entity_type="appointment",
                entity_id=f"{args_sum.date_from}..{args_sum.date_to}",
                outcome="allowed",
                via="assistant",
                db=db,
            )
            return ToolExecutionOutcome(
                step_label=f"Aggregated schedule ({payload_sum['total_appointments']} visits)",
                status="done",
                llm_payload=payload_sum,
                blocks=[build_status_chart_block(payload_sum)],
                returned_evidence=True,
            )

        if tool_name == "check_available_slots":
            args_sl = CheckAvailableSlotsArgs.model_validate(parsed_json)
            target_key = args_sl.clinician_key
            if not target_key and args_sl.specialty:
                clin_row = db.scalar(
                    select(User).where(
                        User.role == "clinician",
                        User.specialty.ilike(f"%{args_sl.specialty.strip()}%"),
                    )
                )
                if clin_row:
                    target_key = clin_row.key
            if not target_key:
                target_key = user.key if user.role == "clinician" else "dr_a"
            # Normalize human names like "Dr. Chitra Menon" -> "dr_c"
            if target_key.lower() not in ("dr_a", "dr_b", "dr_c"):
                clin_match = db.scalar(
                    select(User).where(
                        User.role == "clinician",
                        User.name.ilike(f"%{target_key.replace('Dr.', '').strip()}%"),
                    )
                )
                if clin_match:
                    target_key = clin_match.key

            slot_data = get_clinician_slots(
                db,
                user,
                clinician_key=target_key,
                slot_date=args_sl.date_ist,
                via="assistant",
            )
            avail_times = [
                s["time_ist"] for s in slot_data["slots"] if s["state"] == "available"
            ]
            record_audit_event(
                user_id=user.id,
                actor_role=user.role,
                action="tool.check_available_slots",
                entity_type="appointment",
                entity_id=f"{target_key}:{args_sl.date_ist.isoformat()}",
                outcome="allowed",
                via="assistant",
                db=db,
            )
            return ToolExecutionOutcome(
                step_label=f"Checked open slots for {slot_data['clinician']['name']} ({len(avail_times)} available)",
                status="done",
                llm_payload={
                    "date_ist": args_sl.date_ist.isoformat(),
                    "clinician": slot_data["clinician"],
                    "available_slots_ist": avail_times,
                    "tariff_note": "New consultation: INR 500 | Follow-up within 15 days: INR 300",
                },
                blocks=[build_slot_availability_block(slot_data)],
                returned_evidence=True,
            )

        if tool_name == "propose_appointment_booking":
            args_pb = ProposeBookingArgs.model_validate(parsed_json)
            target_ck = args_pb.clinician_key.strip()
            if target_ck.lower() not in ("dr_a", "dr_b", "dr_c"):
                cm = db.scalar(
                    select(User).where(
                        User.role == "clinician",
                        User.name.ilike(f"%{target_ck.replace('Dr.', '').strip()}%"),
                    )
                )
                if cm:
                    target_ck = cm.key
            clin = db.scalar(
                select(User).where(User.key == target_ck.lower(), User.role == "clinician")
            )
            if clin is None:
                raise AppError("VALIDATION_ERROR", f"Unknown clinician '{args_pb.clinician_key}'.", status_code=422)

            require_can_create_appointment(
                user, clin.id, target_clinician_key=clin.key, via="assistant"
            )
            pat = get_permitted_patient_or_raise(
                db,
                user,
                args_pb.patient_code,
                action="tool.propose_appointment_booking",
                via="assistant",
            )
            start_utc = validate_booking_slot_window(args_pb.date_ist, args_pb.time_ist)
            conflict = db.scalar(
                select(Appointment.booking_ref).where(
                    Appointment.clinician_id == clin.id,
                    Appointment.start_at == start_utc,
                    Appointment.status != "cancelled",
                )
            )
            if conflict:
                raise AppError(
                    "SLOT_ALREADY_BOOKED",
                    f"{clin.name} is already booked at {args_pb.time_ist} IST on {args_pb.date_ist.isoformat()}.",
                    status_code=409,
                )

            fee_inr = 300 if args_pb.visit_type == "follow_up" else 500
            proposal_summary = {
                "patient_code": pat.patient_code,
                "patient_name": pat.name,
                "clinician_key": clin.key,
                "clinician_name": clin.name,
                "room_number": clin.room_number,
                "date_ist": args_pb.date_ist.isoformat(),
                "time_ist": args_pb.time_ist,
                "visit_type": args_pb.visit_type,
                "reason": args_pb.reason,
                "estimated_fee_inr": fee_inr,
                "requires_user_confirmation": True,
            }
            record_audit_event(
                user_id=user.id,
                actor_role=user.role,
                action="tool.propose_appointment_booking",
                entity_type="appointment",
                entity_id=f"{pat.patient_code}@{args_pb.date_ist}:{args_pb.time_ist}",
                outcome="allowed",
                via="assistant",
                db=db,
            )
            return ToolExecutionOutcome(
                step_label=f"Prepared booking confirmation card for {pat.patient_code}",
                status="done",
                llm_payload={"proposal_valid": True, **proposal_summary},
                blocks=[build_confirmation_card_block("book_appointment", proposal_summary)],
                matched_patient_code=pat.patient_code,
                returned_evidence=True,
            )

        if tool_name == "propose_appointment_cancellation":
            args_pc = ProposeCancellationArgs.model_validate(parsed_json)
            appt = get_permitted_appointment_or_raise(
                db,
                user,
                args_pc.booking_ref,
                action="tool.propose_appointment_cancellation",
                via="assistant",
            )
            require_can_transition_appointment(user, appt, "cancelled", via="assistant")
            if appt.status in ("completed", "cancelled", "no_show"):
                raise AppError(
                    "INVALID_STATUS_TRANSITION",
                    f"Appointment {appt.booking_ref} is already '{appt.status}'.",
                    status_code=409,
                )
            pat = db.get(Patient, appt.patient_id)
            clin = db.get(User, appt.clinician_id)
            assert pat is not None and clin is not None
            hours_left = (appt.start_at - datetime.now(timezone.utc)).total_seconds() / 3600.0
            late_fee = 0 < hours_left < 24.0
            cancel_summary = {
                "booking_ref": appt.booking_ref,
                "patient_code": pat.patient_code,
                "patient_name": pat.name,
                "clinician_name": clin.name,
                "start_at_ist": appt.start_at.astimezone(IST).strftime("%d %b %Y, %H:%M IST"),
                "cancelled_reason": args_pc.cancelled_reason or "Requested via assistant",
                "late_fee_applies": late_fee,
                "late_fee_inr": 200 if late_fee else 0,
                "requires_user_confirmation": True,
            }
            record_audit_event(
                user_id=user.id,
                actor_role=user.role,
                action="tool.propose_appointment_cancellation",
                entity_type="appointment",
                entity_id=appt.booking_ref,
                outcome="allowed",
                via="assistant",
                db=db,
            )
            return ToolExecutionOutcome(
                step_label=f"Prepared cancellation confirmation card for {appt.booking_ref}",
                status="done",
                llm_payload={"proposal_valid": True, **cancel_summary},
                blocks=[build_confirmation_card_block("cancel_appointment", cancel_summary)],
                matched_patient_code=pat.patient_code,
                returned_evidence=True,
            )

        return ToolExecutionOutcome(
            step_label=f"Rejected unknown tool '{tool_name}'",
            status="failed",
            llm_payload={"error": f"Unknown tool '{tool_name}'."},
        )

    except ValidationError as exc:
        record_audit_event(
            user_id=user.id,
            actor_role=user.role,
            action=f"tool.{tool_name}",
            entity_type="chat_tool",
            entity_id=tool_name,
            outcome="denied",
            via="assistant",
            details={"reason": "schema_validation_failed"},
        )
        return ToolExecutionOutcome(
            step_label=f"Rejected invalid arguments for {tool_name}",
            status="failed",
            llm_payload={"error": "Tool argument validation failed.", "details": exc.errors()},
        )
    except PolicyDeniedError:
        return ToolExecutionOutcome(
            step_label="Not found or access denied",
            status="denied",
            llm_payload={
                "access": "denied_or_not_found",
                "message": POLICY_DENIED_MESSAGE,
            },
            blocks=[
                build_notice_block(
                    "denied",
                    "Access Restricted or Record Not Found",
                    POLICY_DENIED_MESSAGE,
                )
            ],
        )
    except AppError as exc:
        return ToolExecutionOutcome(
            step_label=f"{tool_name} validation notice",
            status="failed",
            llm_payload={"error": exc.code, "message": exc.message},
        )
