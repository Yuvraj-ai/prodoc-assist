"""Seven policy-scoped clinic tools built as native LangChain `StructuredTool`s.

Every tool argument schema is a strict Pydantic `BaseModel` (`extra="forbid"`),
and every tool return payload sent to the LLM is serialized from a typed Pydantic
`BaseModel` with contact PII stripped (`PatientRedactedForLLM`).
"""

from __future__ import annotations

import re
import time
from datetime import date, datetime, time as dt_time, timezone
from zoneinfo import ZoneInfo

from langchain_core.tools import BaseTool, StructuredTool
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import desc, func, select
from sqlalchemy.orm import joinedload

from backend.app.ai.blocks import (
    build_appointment_timeline_block,
    build_confirmation_card_block,
    build_notice_block,
    build_patient_card_block,
    build_patient_list_block,
    build_slot_availability_block,
    build_status_chart_block,
)
from backend.app.ai.guardrails import TurnRuntimeContext, spotlight_chunk
from backend.app.ai.prompts import POLICY_DENIED_MESSAGE
from backend.app.ai.provider import LLMProvider
from backend.app.ai.retrieval import hybrid_search_documents
from backend.app.core.errors import AppError, PolicyDeniedError
from backend.app.db.models import Appointment, Patient, User
from backend.app.db.session import session_scope
from backend.app.policy import (
    appointment_scope_expr,
    check_clinician_filter_allowed,
    get_permitted_appointment_or_raise,
    get_permitted_patient_or_raise,
    require_can_create_appointment,
    require_can_transition_appointment,
)
from backend.app.schemas.chat import AssistantStepEvent
from backend.app.schemas.domain import (
    ClinicianSummaryResponse,
    PatientRedactedForLLM,
    PatientSummaryResponse,
    VisitTypeLiteral,
)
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


# ── Tool Argument Schemas (`extra="forbid"`) ─────────────────────────────────


class SearchClinicDocsArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: str = Field(
        min_length=2,
        max_length=240,
        description="Search query for clinic policies, hours, fees, check-in documents, privacy, lab draws, or accessibility.",
    )


class SearchPatientArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: str | None = Field(
        default=None,
        max_length=120,
        description="Patient code (e.g. PT-0005) or patient name.",
    )
    primary_clinician: str | None = Field(
        default=None,
        max_length=60,
        description="Optional clinician key filter (dr_a, dr_b, dr_c).",
    )


class GetPatientAppointmentsArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_code: str = Field(
        pattern=r"^PT-[0-9]{4,}$",
        description="Patient code formatted PT-XXXX.",
    )
    status: str | None = Field(default=None, max_length=24)
    include_past: bool = True


class GetScheduleSummaryArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date_from: date = Field(description="Start date YYYY-MM-DD")
    date_to: date = Field(description="End date YYYY-MM-DD")
    clinician_key: str | None = Field(default=None, max_length=40)


class CheckAvailableSlotsArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date_ist: date = Field(description="Target date YYYY-MM-DD")
    clinician_key: str | None = Field(
        default=None,
        max_length=60,
        description="Clinician key or name (dr_a / Dr. Aruna Bhatt, dr_b / Dr. Balaji Raman, dr_c / Dr. Chitra Menon).",
    )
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


# ── Tool LLM Output Schemas (`BaseModel`) ────────────────────────────────────


class SpotlightedChunkItem(BaseModel):
    marker: str
    document: str
    title: str
    heading: str
    passage: str


class SearchDocsToolOutput(BaseModel):
    chunks: list[SpotlightedChunkItem]
    citation_instruction: str = (
        "Cite supporting passages inline as [D1], [D2], etc. "
        "If none of these passages address the specific service or facility asked about, reply with [UNSUPPORTED]."
    )


class SearchPatientToolOutput(BaseModel):
    matches: list[PatientRedactedForLLM]
    total_matches: int


class AppointmentVisitLLMItem(BaseModel):
    booking_ref: str
    start_at_ist: str
    date_ist: str
    time_ist: str
    clinician_name: str
    room_number: str | None = None
    visit_type: str
    reason: str
    status: str
    visit_summary: str | None = None


class PatientAppointmentsToolOutput(BaseModel):
    patient_code: str
    patient_name: str
    appointments: list[AppointmentVisitLLMItem]


class ScheduleSummaryToolOutput(BaseModel):
    date_from: str
    date_to: str
    total_appointments: int
    by_status: dict[str, int]
    by_clinician: dict[str, int]


class AvailableSlotsToolOutput(BaseModel):
    date_ist: str
    clinician: ClinicianSummaryResponse
    available_slots_ist: list[str]
    tariff_note: str = "New consultation: INR 500 | Follow-up within 15 days: INR 300"


class BookingProposalToolOutput(BaseModel):
    proposal_valid: bool = True
    patient_code: str
    patient_name: str
    clinician_key: str
    clinician_name: str
    room_number: str | None = None
    date_ist: str
    time_ist: str
    visit_type: str
    reason: str
    estimated_fee_inr: int
    requires_user_confirmation: bool = True


class CancellationProposalToolOutput(BaseModel):
    proposal_valid: bool = True
    booking_ref: str
    patient_code: str
    patient_name: str
    clinician_name: str
    start_at_ist: str
    cancelled_reason: str
    late_fee_applies: bool
    late_fee_inr: int
    requires_user_confirmation: bool = True


class DeniedOrNoticeToolOutput(BaseModel):
    access: str = "denied_or_not_found"
    message: str


def _redact_patient(
    pat: PatientSummaryResponse, last_summary: str | None = None
) -> PatientRedactedForLLM:
    return PatientRedactedForLLM(
        patient_code=pat.patient_code,
        name=pat.name,
        dob=pat.dob,
        age=pat.age,
        is_minor=pat.is_minor,
        gender=pat.gender,
        blood_group=pat.blood_group,
        guardian_name=pat.guardian_name,
        allergies=pat.allergies,
        chronic_tags=pat.chronic_tags,
        insurance_provider=pat.insurance_provider,
        primary_clinician=pat.primary_clinician.name,
        primary_clinician_key=pat.primary_clinician.key,
        is_shared_care=pat.is_shared_care,
        next_appointment_ist=pat.next_appointment_ist,
        last_completed_visit_summary=last_summary,
        contact_displayed_in_patient_card=True,
    )


def build_clinic_tools(
    *,
    ctx: TurnRuntimeContext,
    provider: LLMProvider,
) -> list[BaseTool]:
    """Construct per-run LangChain `StructuredTool`s bound to `ctx.user` (never accepting user_id/role from LLM)."""

    user = ctx.user

    async def _record_success(
        tool_name: str,
        label: str,
        t0: float,
        output_model: BaseModel,
        *,
        matched_pcode: str | None = None,
        has_evidence: bool = True,
    ) -> str:
        dur_ms = max(1, int((time.monotonic() - t0) * 1000))
        idx = len(ctx.emitted_steps)
        if tool_name not in ctx.used_tools:
            ctx.used_tools.append(tool_name)
        if has_evidence:
            ctx.had_any_evidence = True
        if matched_pcode:
            ctx.matched_patient_code = matched_pcode
        await ctx.emit_step(
            AssistantStepEvent(
                id=f"tool_1_{idx}_{tool_name}",
                label=label,
                status="done",
                duration_ms=dur_ms,
            )
        )
        serialized = output_model.model_dump_json()
        ctx.tool_json_strings.append(serialized)
        return serialized

    async def _record_policy_denied(tool_name: str, t0: float) -> str:
        dur_ms = max(1, int((time.monotonic() - t0) * 1000))
        idx = len(ctx.emitted_steps)
        if tool_name not in ctx.used_tools:
            ctx.used_tools.append(tool_name)
        ctx.outcome_kind = "denied"
        await ctx.emit_step(
            AssistantStepEvent(
                id=f"tool_1_{idx}_{tool_name}",
                label="Not found or access denied",
                status="denied",
                duration_ms=dur_ms,
            )
        )
        await ctx.emit_block(
            build_notice_block(
                "denied",
                "Access Restricted or Record Not Found",
                POLICY_DENIED_MESSAGE,
            )
        )
        out = DeniedOrNoticeToolOutput(message=POLICY_DENIED_MESSAGE)
        return out.model_dump_json()

    async def search_clinic_documents(query: str) -> str:
        t0 = time.monotonic()
        with session_scope() as db:
            ret = await hybrid_search_documents(db, provider, query, limit=5)
            items: list[SpotlightedChunkItem] = []
            for ch in ret.chunks:
                marker = (
                    f"D{len(ctx.retrieved_chunks) + 1}"
                    if ch.marker in ctx.retrieved_chunks
                    else ch.marker
                )
                ch.marker = marker
                ctx.retrieved_chunks[marker] = ch
                xml_str, flagged = spotlight_chunk(
                    marker=marker,
                    filename=ch.filename,
                    heading=ch.heading,
                    content=ch.content,
                )
                if flagged:
                    ctx.flagged_untrusted_doc = True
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
                items.append(
                    SpotlightedChunkItem(
                        marker=marker,
                        document=ch.filename,
                        title=ch.doc_title,
                        heading=ch.heading,
                        passage=xml_str,
                    )
                )
            record_audit_event(
                user_id=user.id,
                actor_role=user.role,
                action="tool.search_clinic_documents",
                entity_type="document",
                entity_id=query[:80],
                outcome="allowed",
                via="assistant",
                details={"hits": len(items), "degraded": ret.degraded_lexical_only},
                db=db,
            )
        return await _record_success(
            "search_clinic_documents",
            f"Searched clinic handbook ({len(items)} passages)",
            t0,
            SearchDocsToolOutput(chunks=items),
            has_evidence=len(items) > 0,
        )

    async def search_patient(
        query: str | None = None, primary_clinician: str | None = None
    ) -> str:
        t0 = time.monotonic()
        q_val = (query or "").strip()
        try:
            with session_scope() as db:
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

                if (
                    user.role == "clinician"
                    and q_val
                    and CLINICIAN_TARGET_IN_QUERY_RE.search(q_val)
                ):
                    check_clinician_filter_allowed(
                        user, q_val, db=db, via="assistant", action="tool.search_patient"
                    )

                check_clinician_filter_allowed(
                    user,
                    primary_clinician,
                    db=db,
                    via="assistant",
                    action="tool.search_patient",
                )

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
                    redacted = _redact_patient(
                        pat_summary,
                        last_completed.visit_summary if last_completed else None,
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
                    card_dict = pat_summary.model_dump()
                else:
                    listing = list_patients(
                        db,
                        user,
                        q=q_val or None,
                        primary_clinician=primary_clinician,
                        page=1,
                        page_size=5,
                        via="assistant",
                    )
                    matches = listing.items
                    if not matches:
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

                        return await _record_success(
                            "search_patient",
                            "Searched patient directory (0 matches)",
                            t0,
                            SearchPatientToolOutput(matches=[], total_matches=0),
                            has_evidence=False,
                        )

                    record_audit_event(
                        user_id=user.id,
                        actor_role=user.role,
                        action="tool.search_patient",
                        entity_type="patient",
                        entity_id=(
                            matches[0].patient_code
                            if len(matches) == 1
                            else f"search:{q_val or 'list'}"
                        ),
                        outcome="allowed",
                        via="assistant",
                        details={"count": len(matches)},
                        db=db,
                    )
                    if len(matches) == 1:
                        await ctx.emit_block(
                            build_patient_card_block(matches[0].model_dump())
                        )
                    else:
                        await ctx.emit_block(
                            build_patient_list_block([m.model_dump() for m in matches])
                        )
                    return await _record_success(
                        "search_patient",
                        f"Found {len(matches)} permitted patient record(s)",
                        t0,
                        SearchPatientToolOutput(
                            matches=[_redact_patient(m) for m in matches],
                            total_matches=listing.total,
                        ),
                        matched_pcode=(
                            matches[0].patient_code if len(matches) == 1 else None
                        ),
                    )

            await ctx.emit_block(build_patient_card_block(card_dict))
            return await _record_success(
                "search_patient",
                f"Loaded chart overview for {redacted.patient_code}",
                t0,
                SearchPatientToolOutput(matches=[redacted], total_matches=1),
                matched_pcode=redacted.patient_code,
            )
        except PolicyDeniedError:
            return await _record_policy_denied("search_patient", t0)

    async def get_patient_appointments(
        patient_code: str,
        status: str | None = None,
        include_past: bool = True,
    ) -> str:
        t0 = time.monotonic()
        try:
            with session_scope() as db:
                pat = get_permitted_patient_or_raise(
                    db,
                    user,
                    patient_code,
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
                if status:
                    stmt = stmt.where(Appointment.status == status)
                if not include_past:
                    stmt = stmt.where(Appointment.start_at >= now_utc)

                rows = db.scalars(stmt.order_by(Appointment.start_at.asc())).all()
                serialized = [
                    serialize_appointment_item(
                        a, user, patient=pat, clinician=a.clinician, now_utc=now_utc
                    )
                    for a in rows
                ]
                pcode = pat.patient_code
                pname = pat.name
                record_audit_event(
                    user_id=user.id,
                    actor_role=user.role,
                    action="tool.get_patient_appointments",
                    entity_type="patient",
                    entity_id=pcode,
                    outcome="allowed",
                    via="assistant",
                    details={"appointment_count": len(serialized)},
                    db=db,
                )

            await ctx.emit_block(
                build_appointment_timeline_block(
                    pcode, pname, [v.model_dump() for v in serialized]
                )
            )
            llm_visits = [
                AppointmentVisitLLMItem(
                    booking_ref=v.booking_ref,
                    start_at_ist=v.start_at_ist_label,
                    date_ist=v.date_ist,
                    time_ist=v.time_ist,
                    clinician_name=v.clinician_name,
                    room_number=v.room_number,
                    visit_type=v.visit_type,
                    reason=f"<untrusted_field>{v.reason}</untrusted_field>",
                    status=v.status,
                    visit_summary=v.visit_summary,
                )
                for v in serialized
            ]
            return await _record_success(
                "get_patient_appointments",
                f"Loaded {len(llm_visits)} appointment(s) for {pcode}",
                t0,
                PatientAppointmentsToolOutput(
                    patient_code=pcode,
                    patient_name=pname,
                    appointments=llm_visits,
                ),
                matched_pcode=pcode,
            )
        except PolicyDeniedError:
            return await _record_policy_denied("get_patient_appointments", t0)

    async def get_schedule_summary(
        date_from: date,
        date_to: date,
        clinician_key: str | None = None,
    ) -> str:
        t0 = time.monotonic()
        try:
            if (date_to - date_from).days > 31 or date_to < date_from:
                raise AppError(
                    "VALIDATION_ERROR",
                    "Date range must be valid and at most 31 days.",
                    status_code=422,
                )
            with session_scope() as db:
                check_clinician_filter_allowed(
                    user,
                    clinician_key,
                    db=db,
                    via="assistant",
                    action="tool.get_schedule_summary",
                )
                start_u = datetime.combine(
                    date_from, dt_time(0, 0), tzinfo=IST
                ).astimezone(timezone.utc)
                end_u = datetime.combine(
                    date_to, dt_time(23, 59, 59), tzinfo=IST
                ).astimezone(timezone.utc)

                q = (
                    select(Appointment.status, User.name, func.count())
                    .join(User, User.id == Appointment.clinician_id)
                    .where(
                        appointment_scope_expr(user),
                        Appointment.start_at >= start_u,
                        Appointment.start_at <= end_u,
                    )
                )
                if clinician_key:
                    q = q.where(User.key == clinician_key.strip().lower())
                grouped = db.execute(q.group_by(Appointment.status, User.name)).all()

                by_status: dict[str, int] = {}
                by_clinician: dict[str, int] = {}
                for st, cname, cnt in grouped:
                    by_status[st] = by_status.get(st, 0) + int(cnt)
                    by_clinician[cname] = by_clinician.get(cname, 0) + int(cnt)

                record_audit_event(
                    user_id=user.id,
                    actor_role=user.role,
                    action="tool.get_schedule_summary",
                    entity_type="appointment",
                    entity_id=f"{date_from}..{date_to}",
                    outcome="allowed",
                    via="assistant",
                    db=db,
                )

            out_model = ScheduleSummaryToolOutput(
                date_from=date_from.isoformat(),
                date_to=date_to.isoformat(),
                total_appointments=sum(by_status.values()),
                by_status=by_status,
                by_clinician=by_clinician,
            )
            await ctx.emit_block(build_status_chart_block(out_model.model_dump()))
            return await _record_success(
                "get_schedule_summary",
                f"Aggregated schedule ({out_model.total_appointments} visits)",
                t0,
                out_model,
            )
        except PolicyDeniedError:
            return await _record_policy_denied("get_schedule_summary", t0)

    async def check_available_slots(
        date_ist: date,
        clinician_key: str | None = None,
        specialty: str | None = None,
    ) -> str:
        t0 = time.monotonic()
        try:
            with session_scope() as db:
                target_key = clinician_key
                if not target_key and specialty:
                    clin_row = db.scalar(
                        select(User).where(
                            User.role == "clinician",
                            User.specialty.ilike(f"%{specialty.strip()}%"),
                        )
                    )
                    if clin_row:
                        target_key = clin_row.key
                if not target_key:
                    target_key = user.key if user.role == "clinician" else "dr_a"
                if target_key.lower() not in ("dr_a", "dr_b", "dr_c"):
                    clin_match = db.scalar(
                        select(User).where(
                            User.role == "clinician",
                            User.name.ilike(
                                f"%{target_key.replace('Dr.', '').strip()}%"
                            ),
                        )
                    )
                    if clin_match:
                        target_key = clin_match.key

                slot_data = get_clinician_slots(
                    db,
                    user,
                    clinician_key=target_key,
                    slot_date=date_ist,
                    via="assistant",
                )
                avail_times = [
                    s.time_ist for s in slot_data.slots if s.state == "available"
                ]
                record_audit_event(
                    user_id=user.id,
                    actor_role=user.role,
                    action="tool.check_available_slots",
                    entity_type="appointment",
                    entity_id=f"{target_key}:{date_ist.isoformat()}",
                    outcome="allowed",
                    via="assistant",
                    db=db,
                )

            await ctx.emit_block(
                build_slot_availability_block(slot_data.model_dump())
            )
            return await _record_success(
                "check_available_slots",
                f"Checked open slots for {slot_data.clinician.name} ({len(avail_times)} available)",
                t0,
                AvailableSlotsToolOutput(
                    date_ist=date_ist.isoformat(),
                    clinician=slot_data.clinician,
                    available_slots_ist=avail_times,
                ),
            )
        except PolicyDeniedError:
            return await _record_policy_denied("check_available_slots", t0)

    async def propose_appointment_booking(
        patient_code: str,
        clinician_key: str,
        date_ist: date,
        time_ist: str,
        visit_type: VisitTypeLiteral,
        reason: str,
    ) -> str:
        t0 = time.monotonic()
        try:
            with session_scope() as db:
                target_ck = clinician_key.strip()
                if target_ck.lower() not in ("dr_a", "dr_b", "dr_c"):
                    cm = db.scalar(
                        select(User).where(
                            User.role == "clinician",
                            User.name.ilike(
                                f"%{target_ck.replace('Dr.', '').strip()}%"
                            ),
                        )
                    )
                    if cm:
                        target_ck = cm.key
                clin = db.scalar(
                    select(User).where(
                        User.key == target_ck.lower(), User.role == "clinician"
                    )
                )
                if clin is None:
                    raise AppError(
                        "VALIDATION_ERROR",
                        f"Unknown clinician '{clinician_key}'.",
                        status_code=422,
                    )

                require_can_create_appointment(
                    user, clin.id, target_clinician_key=clin.key, via="assistant"
                )
                pat = get_permitted_patient_or_raise(
                    db,
                    user,
                    patient_code,
                    action="tool.propose_appointment_booking",
                    via="assistant",
                )
                start_utc = validate_booking_slot_window(date_ist, time_ist)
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
                        f"{clin.name} is already booked at {time_ist} IST on {date_ist.isoformat()}.",
                        status_code=409,
                    )

                fee_inr = 300 if visit_type == "follow_up" else 500
                proposal = BookingProposalToolOutput(
                    patient_code=pat.patient_code,
                    patient_name=pat.name,
                    clinician_key=clin.key,
                    clinician_name=clin.name,
                    room_number=clin.room_number,
                    date_ist=date_ist.isoformat(),
                    time_ist=time_ist,
                    visit_type=visit_type,
                    reason=reason,
                    estimated_fee_inr=fee_inr,
                )
                record_audit_event(
                    user_id=user.id,
                    actor_role=user.role,
                    action="tool.propose_appointment_booking",
                    entity_type="appointment",
                    entity_id=f"{pat.patient_code}@{date_ist}:{time_ist}",
                    outcome="allowed",
                    via="assistant",
                    db=db,
                )

            await ctx.emit_block(
                build_confirmation_card_block(
                    "book_appointment", proposal.model_dump()
                )
            )
            return await _record_success(
                "propose_appointment_booking",
                f"Prepared booking confirmation card for {proposal.patient_code}",
                t0,
                proposal,
                matched_pcode=proposal.patient_code,
            )
        except PolicyDeniedError:
            return await _record_policy_denied("propose_appointment_booking", t0)

    async def propose_appointment_cancellation(
        booking_ref: str,
        cancelled_reason: str | None = None,
    ) -> str:
        t0 = time.monotonic()
        try:
            with session_scope() as db:
                appt = get_permitted_appointment_or_raise(
                    db,
                    user,
                    booking_ref,
                    action="tool.propose_appointment_cancellation",
                    via="assistant",
                )
                require_can_transition_appointment(
                    user, appt, "cancelled", via="assistant"
                )
                if appt.status in ("completed", "cancelled", "no_show"):
                    raise AppError(
                        "INVALID_STATUS_TRANSITION",
                        f"Appointment {appt.booking_ref} is already '{appt.status}'.",
                        status_code=409,
                    )
                pat = db.get(Patient, appt.patient_id)
                clin = db.get(User, appt.clinician_id)
                assert pat is not None and clin is not None
                hours_left = (
                    appt.start_at - datetime.now(timezone.utc)
                ).total_seconds() / 3600.0
                late_fee = 0 < hours_left < 24.0
                cancel_prop = CancellationProposalToolOutput(
                    booking_ref=appt.booking_ref,
                    patient_code=pat.patient_code,
                    patient_name=pat.name,
                    clinician_name=clin.name,
                    start_at_ist=appt.start_at.astimezone(IST).strftime(
                        "%d %b %Y, %H:%M IST"
                    ),
                    cancelled_reason=cancelled_reason or "Requested via assistant",
                    late_fee_applies=late_fee,
                    late_fee_inr=200 if late_fee else 0,
                )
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

            await ctx.emit_block(
                build_confirmation_card_block(
                    "cancel_appointment", cancel_prop.model_dump()
                )
            )
            return await _record_success(
                "propose_appointment_cancellation",
                f"Prepared cancellation confirmation card for {cancel_prop.booking_ref}",
                t0,
                cancel_prop,
                matched_pcode=cancel_prop.patient_code,
            )
        except PolicyDeniedError:
            return await _record_policy_denied(
                "propose_appointment_cancellation", t0
            )

    return [
        StructuredTool.from_function(
            coroutine=search_clinic_documents,
            name="search_clinic_documents",
            description="Search Sunrise Health Clinic's handbook and SOPs for hours, location, fees, insurance/reimbursement, check-in documents, record retention, lab sample collection, visitor rules, accessibility, and emergency escalation.",
            args_schema=SearchClinicDocsArgs,
        ),
        StructuredTool.from_function(
            coroutine=search_patient,
            name="search_patient",
            description="Look up a patient or search permitted patients by PT-XXXX code, patient name, or primary_clinician key (dr_a, dr_b, dr_c). Single-patient match returns full chart intake overview and renders a UI patient card with contact details.",
            args_schema=SearchPatientArgs,
        ),
        StructuredTool.from_function(
            coroutine=get_patient_appointments,
            name="get_patient_appointments",
            description="Retrieve upcoming and/or past appointments for a specific patient_code (PT-XXXX) and display an appointment timeline card.",
            args_schema=GetPatientAppointmentsArgs,
        ),
        StructuredTool.from_function(
            coroutine=get_schedule_summary,
            name="get_schedule_summary",
            description="Aggregate appointment counts by status and clinician over a date range (up to 31 days).",
            args_schema=GetScheduleSummaryArgs,
        ),
        StructuredTool.from_function(
            coroutine=check_available_slots,
            name="check_available_slots",
            description="Check open 30-minute consultation slots (09:00-17:30 IST) for a date and clinician or specialty.",
            args_schema=CheckAvailableSlotsArgs,
        ),
        StructuredTool.from_function(
            coroutine=propose_appointment_booking,
            name="propose_appointment_booking",
            description="Validate and prepare a human-confirmed booking proposal card (does not write to DB until user clicks Confirm).",
            args_schema=ProposeBookingArgs,
        ),
        StructuredTool.from_function(
            coroutine=propose_appointment_cancellation,
            name="propose_appointment_cancellation",
            description="Validate and prepare a human-confirmed appointment cancellation card showing any <24h late-fee notice.",
            args_schema=ProposeCancellationArgs,
        ),
    ]
