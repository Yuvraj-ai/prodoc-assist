from __future__ import annotations

import asyncio
import json
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from argon2 import PasswordHasher
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select, text

from backend.app.ai.provider import SarvamProvider
from backend.app.core.config import get_settings
from backend.app.db.models import (
    Appointment,
    ChatMessage,
    ChatSession,
    Document,
    DocumentChunk,
    Patient,
    User,
)
from backend.app.db.session import session_scope
from backend.seed.chunker import ParsedDocument, chunk_markdown_document

ROOT = Path(__file__).resolve().parents[2]
SEED_DATA_DIR = ROOT / "seed_data"
FAQ_DIR = ROOT / "backend" / "seed" / "faq"
IST = ZoneInfo("Asia/Kolkata")
EMBED_BATCH_SIZE = 24


class SeedStats(BaseModel):
    model_config = ConfigDict(frozen=True)

    users: int
    patients: int
    appointments: int
    documents: int
    chunks: int


def _resolve_today_status(
    raw_status: str,
    start_at_utc: datetime,
    now_utc: datetime,
    kept_actionable_for_clinician: set[str],
    clinician_key: str,
) -> tuple[str, str | None, datetime | None, datetime | None]:
    if raw_status == "cancelled":
        return (
            "cancelled",
            "Patient requested reschedule via reception",
            None,
            start_at_utc - timedelta(hours=26),
        )

    delta_mins = (start_at_utc - now_utc).total_seconds() / 60.0
    if delta_mins < -45:
        if clinician_key not in kept_actionable_for_clinician:
            kept_actionable_for_clinician.add(clinician_key)
            return ("checked_in", None, start_at_utc - timedelta(minutes=12), None)
        return (
            "completed",
            "Routine outpatient review completed; administrative follow-up window noted at reception.",
            start_at_utc - timedelta(minutes=14),
            start_at_utc + timedelta(minutes=24),
        )
    if -45 <= delta_mins <= 30:
        return ("checked_in", None, now_utc - timedelta(minutes=8), None)
    return ("scheduled", None, None, None)


STARTER_DEMO_CHATS: dict[str, dict[str, str]] = {
    "admin": {
        "title": "Clinic hours & medical record retention",
        "user": "What are Sunrise Health Clinic's operating hours and how long are visit records retained?",
        "assistant": (
            "**Operating Hours:** Sunrise Health Clinic is open Monday through Saturday from **09:00 to 18:00 IST** (closed Sundays and gazetted public holidays).\n\n"
            "**Record Retention:** Outpatient visit summaries, billing receipts, and audit trails are retained for **7 years** from the last recorded visit."
        ),
    },
    "front_desk": {
        "title": "Consultation tariff & 24h cancellation policy",
        "user": "Remind me of new consultation vs 15-day follow-up fees and the late cancellation rule.",
        "assistant": (
            "- **New Consultation:** **INR 500** (30-minute slot)\n"
            "- **Follow-Up (within 15 calendar days, same clinician):** **INR 300**\n"
            "- **Cancellation Window:** At least **24 hours** notice before slot start incurs **INR 0**; cancellations within 24 hours carry a **INR 200** late-cancellation fee."
        ),
    },
    "dr_a": {
        "title": "Morning lab sample collection window",
        "user": "What are the morning phlebotomy sample collection hours for fasting patients?",
        "assistant": (
            "Morning fasting sample collection runs **09:00 to 11:30 IST** Monday through Saturday. Patients scheduled for fasting lipid or glucose panels are advised an **8 to 12 hour** water-only fast prior to arrival."
        ),
    },
    "dr_b": {
        "title": "Shared-care patient access rules",
        "user": "How does shared-care chart visibility work when another clinician refers a patient to me?",
        "assistant": (
            "Clinicians can access patients where they are the **primary clinician** or hold at least one **non-cancelled appointment** (`scheduled`, `checked_in`, `completed`, or `no_show`). If the only shared appointment is cancelled, shared-care access is automatically revoked."
        ),
    },
    "dr_c": {
        "title": "Pediatric guardian check-in requirements",
        "user": "What check-in verification is required for minor patients under 18?",
        "assistant": (
            "For any patient **under 18 years of age**, reception verifies an accompanying parent or legal guardian's photo ID and ensures **`guardian_name`** is recorded on the chart before marking the visit **`checked_in`**."
        ),
    },
}


async def run_seed(
    *, provider: Any | None = None, preserve_chats: bool = True
) -> SeedStats:
    settings = get_settings()
    eff_provider = provider or SarvamProvider(settings)

    users_raw = json.loads((SEED_DATA_DIR / "users.json").read_text(encoding="utf-8"))
    patients_raw = json.loads(
        (SEED_DATA_DIR / "patients.json").read_text(encoding="utf-8")
    )
    appts_raw = json.loads(
        (SEED_DATA_DIR / "appointments.json").read_text(encoding="utf-8")
    )

    faq_files = sorted(FAQ_DIR.glob("*.md"))
    if not faq_files:
        raise RuntimeError(f"No FAQ markdown files found in {FAQ_DIR}")

    parsed_docs: list[ParsedDocument] = [
        chunk_markdown_document(p.name, p.read_text(encoding="utf-8"))
        for p in faq_files
    ]
    all_embed_inputs = [
        ch.embedding_input for doc in parsed_docs for ch in doc.chunks
    ]

    all_vectors: list[list[float]] = []
    for start in range(0, len(all_embed_inputs), EMBED_BATCH_SIZE):
        batch = all_embed_inputs[start : start + EMBED_BATCH_SIZE]
        vecs = await eff_provider.embed_texts(batch, timeout=20.0)
        all_vectors.extend(vecs)

    ph = PasswordHasher()
    pw_hash = ph.hash(settings.demo_password)

    now_utc = datetime.now(timezone.utc)
    today_ist = now_utc.astimezone(IST).date()

    with session_scope(direct=True) as db:
        preserved_sessions: list[dict[str, Any]] = []
        if preserve_chats:
            existing_users = {
                u.id: u.key for u in db.scalars(select(User)).all()
            }
            existing_patients = {
                p.id: p.patient_code for p in db.scalars(select(Patient)).all()
            }
            for cs in db.scalars(
                select(ChatSession).order_by(ChatSession.created_at.asc())
            ).all():
                u_key = existing_users.get(cs.user_id)
                if not u_key:
                    continue
                msgs = db.scalars(
                    select(ChatMessage)
                    .where(ChatMessage.session_id == cs.id)
                    .order_by(ChatMessage.id.asc())
                ).all()
                preserved_sessions.append(
                    {
                        "id": cs.id,
                        "user_key": u_key,
                        "patient_code": (
                            existing_patients.get(cs.context_patient_id)
                            if cs.context_patient_id
                            else None
                        ),
                        "title": cs.title,
                        "created_at": cs.created_at,
                        "updated_at": cs.updated_at,
                        "messages": [
                            {
                                "role": m.role,
                                "content": m.content,
                                "blocks": list(m.blocks or []),
                                "citations": list(m.citations or []),
                                "steps": list(m.steps or []),
                                "followups": list(m.followups or []),
                                "latency_ms": m.latency_ms,
                                "created_at": m.created_at,
                            }
                            for m in msgs
                        ],
                    }
                )

        db.execute(
            text(
                "TRUNCATE TABLE audit_events, chat_messages, chat_sessions, "
                "document_chunks, documents, appointments, patients, users "
                "RESTART IDENTITY CASCADE"
            )
        )
        db.expunge_all()

        user_by_key: dict[str, User] = {}
        for u in users_raw:
            user_obj = User(
                key=u["key"],
                email=u["email"],
                password_hash=pw_hash,
                name=u["name"],
                role=u["role"],
                specialty=u.get("specialty"),
                room_number=u.get("room_number"),
                is_active=True,
            )
            db.add(user_obj)
            db.flush()
            user_by_key[u["key"]] = user_obj

        admin_id = user_by_key["admin"].id
        fd_id = user_by_key["front_desk"].id

        patient_by_code: dict[str, Patient] = {}
        max_p_num = 0
        for p in patients_raw:
            pcode = p["patient_code"]
            max_p_num = max(max_p_num, int(pcode.split("-")[1]))
            pat = Patient(
                patient_code=pcode,
                name=p["name"],
                dob=date.fromisoformat(p["dob"]),
                gender=p["gender"],
                blood_group=p.get("blood_group"),
                phone=p["phone"],
                email=p.get("email"),
                address=p["address"],
                emergency_contact_name=p["emergency_contact_name"],
                emergency_contact_phone=p["emergency_contact_phone"],
                guardian_name=p.get("guardian_name"),
                allergies=list(p.get("allergies") or []),
                chronic_tags=list(p.get("chronic_tags") or []),
                insurance_provider=p.get("insurance_provider"),
                primary_clinician_id=user_by_key[p["primary_clinician"]].id,
                created_by=fd_id,
            )
            db.add(pat)
            db.flush()
            patient_by_code[pcode] = pat

        kept_actionable: set[str] = set()
        max_b_num = 0
        for idx, a in enumerate(appts_raw, start=1):
            bref = a.get("booking_ref") or f"BK-{idx:04d}"
            max_b_num = max(max_b_num, int(bref.split("-")[1]))
            slot_date = today_ist + timedelta(days=int(a["day_offset"]))
            hh, mm = map(int, a["time"].split(":"))
            start_ist = datetime.combine(slot_date, time(hh, mm), tzinfo=IST)
            start_utc = start_ist.astimezone(timezone.utc)

            status = a["status"]
            visit_summary = a.get("visit_summary")
            cancelled_reason = a.get("cancelled_reason")
            checked_in_at: datetime | None = None
            completed_at: datetime | None = None
            cancelled_at: datetime | None = None

            if int(a["day_offset"]) == 0:
                status, auto_summary, checked_in_at, completed_at = (
                    _resolve_today_status(
                        status, start_utc, now_utc, kept_actionable, a["clinician"]
                    )
                )
                if status == "completed" and not visit_summary:
                    visit_summary = auto_summary
                elif status == "cancelled" and not cancelled_reason:
                    cancelled_reason = auto_summary
                    cancelled_at = completed_at
                    completed_at = None
            else:
                if status == "completed":
                    checked_in_at = start_utc - timedelta(minutes=12)
                    completed_at = start_utc + timedelta(minutes=25)
                elif status == "cancelled":
                    cancelled_at = start_utc - timedelta(days=2)

            appt = Appointment(
                booking_ref=bref,
                patient_id=patient_by_code[a["patient_code"]].id,
                clinician_id=user_by_key[a["clinician"]].id,
                start_at=start_utc,
                duration_minutes=30,
                visit_type=a["visit_type"],
                reason=a["reason"],
                status=status,
                cancelled_reason=cancelled_reason,
                visit_summary=visit_summary,
                checked_in_at=checked_in_at,
                completed_at=completed_at,
                cancelled_at=cancelled_at,
                created_by=fd_id if idx % 3 != 0 else admin_id,
            )
            db.add(appt)

        vec_cursor = 0
        for pdoc in parsed_docs:
            doc_row = Document(
                filename=pdoc.filename,
                slug=pdoc.slug,
                title=pdoc.title,
                is_security_test=pdoc.is_security_test,
                checksum=pdoc.checksum,
            )
            db.add(doc_row)
            db.flush()

            for ch in pdoc.chunks:
                db.add(
                    DocumentChunk(
                        document_id=doc_row.id,
                        chunk_index=ch.chunk_index,
                        doc_title=ch.doc_title,
                        heading=ch.heading,
                        content=ch.content,
                        embedding=all_vectors[vec_cursor],
                    )
                )
                vec_cursor += 1

        db.execute(
            text("SELECT setval('patient_code_seq', :pval, true)"), {"pval": max_p_num}
        )
        db.execute(
            text("SELECT setval('booking_ref_seq', :bval, true)"), {"bval": max_b_num}
        )

        users_with_sessions: set[str] = set()
        for snap in preserved_sessions:
            u_obj = user_by_key.get(snap["user_key"])
            if not u_obj:
                continue
            users_with_sessions.add(snap["user_key"])
            p_obj = (
                patient_by_code.get(snap["patient_code"])
                if snap["patient_code"]
                else None
            )
            restored_cs = ChatSession(
                id=snap["id"],
                user_id=u_obj.id,
                context_patient_id=p_obj.id if p_obj else None,
                title=snap["title"],
                created_at=snap["created_at"],
                updated_at=snap["updated_at"],
            )
            db.add(restored_cs)
            db.flush()
            for m_snap in snap["messages"]:
                db.add(
                    ChatMessage(
                        session_id=restored_cs.id,
                        user_id=u_obj.id,
                        role=m_snap["role"],
                        content=m_snap["content"],
                        blocks=m_snap["blocks"],
                        citations=m_snap["citations"],
                        steps=m_snap["steps"],
                        followups=m_snap["followups"],
                        latency_ms=m_snap["latency_ms"],
                        created_at=m_snap["created_at"],
                    )
                )

        # Ensure every demo account starts with at least 1 saved conversation
        starter_ts = now_utc - timedelta(hours=3)
        for u_key, starter in STARTER_DEMO_CHATS.items():
            if u_key in users_with_sessions or u_key not in user_by_key:
                continue
            u_obj = user_by_key[u_key]
            starter_cs = ChatSession(
                user_id=u_obj.id,
                title=starter["title"],
                created_at=starter_ts,
                updated_at=starter_ts + timedelta(seconds=2),
            )
            db.add(starter_cs)
            db.flush()
            db.add(
                ChatMessage(
                    session_id=starter_cs.id,
                    user_id=u_obj.id,
                    role="user",
                    content=starter["user"],
                    created_at=starter_ts,
                )
            )
            db.add(
                ChatMessage(
                    session_id=starter_cs.id,
                    user_id=u_obj.id,
                    role="assistant",
                    content=starter["assistant"],
                    latency_ms=640,
                    created_at=starter_ts + timedelta(seconds=2),
                )
            )

    return SeedStats(
        users=len(users_raw),
        patients=len(patients_raw),
        appointments=len(appts_raw),
        documents=len(parsed_docs),
        chunks=len(all_embed_inputs),
    )


def main() -> None:
    stats = asyncio.run(run_seed())
    print(
        f"Seed complete: users={stats.users} patients={stats.patients} "
        f"appointments={stats.appointments} documents={stats.documents} chunks={stats.chunks}"
    )


if __name__ == "__main__":
    main()
