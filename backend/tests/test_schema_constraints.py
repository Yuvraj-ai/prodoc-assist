from __future__ import annotations

from datetime import date, datetime, timezone

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from backend.app.db.session import session_scope


def test_models_sequences_slot_check_and_partial_unique_index() -> None:
    from backend.app.db.models import (
        Appointment,
        AuditEvent,
        ChatMessage,
        ChatSession,
        Document,
        DocumentChunk,
        Patient,
        User,
    )

    assert User.__tablename__ == "users"
    assert Patient.__tablename__ == "patients"
    assert Appointment.__tablename__ == "appointments"
    assert Document.__tablename__ == "documents"
    assert DocumentChunk.__tablename__ == "document_chunks"
    assert ChatSession.__tablename__ == "chat_sessions"
    assert ChatMessage.__tablename__ == "chat_messages"
    assert AuditEvent.__tablename__ == "audit_events"

    # Use a savepoint / rollback transaction against Neon so schema constraints are verified on real Postgres 18
    from backend.app.db.session import get_engine

    engine = get_engine(direct=True)
    with engine.connect() as conn:
        trans = conn.begin()
        try:
            doc_id = conn.execute(
                text(
                    "INSERT INTO users (key, email, password_hash, name, role, specialty, room_number) "
                    "VALUES ('_tmp_dr', '_tmp_dr@example.com', 'hash', 'Dr Tmp', 'clinician', 'Gen', 'R1') "
                    "RETURNING id"
                )
            ).scalar_one()

            pat_row = conn.execute(
                text(
                    "INSERT INTO patients (name, dob, gender, phone, address, emergency_contact_name, emergency_contact_phone, primary_clinician_id) "
                    "VALUES ('Tmp Patient', :dob, 'female', '+91 00000 99999', '10 Test Rd', 'Kin', '+91 00000 99998', :cid) "
                    "RETURNING id, patient_code"
                ),
                {"dob": date(1990, 5, 1), "cid": doc_id},
            ).one()
            assert pat_row.patient_code.startswith("PT-")

            # Valid 10:00 IST = 04:30 UTC
            valid_start = datetime(2027, 1, 10, 4, 30, 0, tzinfo=timezone.utc)
            appt1 = conn.execute(
                text(
                    "INSERT INTO appointments (patient_id, clinician_id, start_at, visit_type, reason, status) "
                    "VALUES (:pid, :cid, :start_at, 'new_consultation', 'Checkup', 'scheduled') "
                    "RETURNING id, booking_ref"
                ),
                {"pid": pat_row.id, "cid": doc_id, "start_at": valid_start},
            ).one()
            assert appt1.booking_ref.startswith("BK-")

            # Double-booking active slot must fail appointments_active_slot_uidx
            sp1 = conn.begin_nested()
            with pytest.raises(IntegrityError):
                conn.execute(
                    text(
                        "INSERT INTO appointments (patient_id, clinician_id, start_at, visit_type, reason, status) "
                        "VALUES (:pid, :cid, :start_at, 'follow_up', 'Dup', 'scheduled')"
                    ),
                    {"pid": pat_row.id, "cid": doc_id, "start_at": valid_start},
                )
            sp1.rollback()

            # Cancelling appt1 frees the slot for rebooking!
            conn.execute(
                text("UPDATE appointments SET status = 'cancelled' WHERE id = :aid"),
                {"aid": appt1.id},
            )
            conn.execute(
                text(
                    "INSERT INTO appointments (patient_id, clinician_id, start_at, visit_type, reason, status) "
                    "VALUES (:pid, :cid, :start_at, 'follow_up', 'Rebooked slot', 'scheduled')"
                ),
                {"pid": pat_row.id, "cid": doc_id, "start_at": valid_start},
            )

            # Invalid 18:00 IST (= 12:30 UTC) must fail appointments_ist_slot_chk
            invalid_after_hours = datetime(2027, 1, 10, 12, 30, 0, tzinfo=timezone.utc)
            sp2 = conn.begin_nested()
            with pytest.raises(IntegrityError):
                conn.execute(
                    text(
                        "INSERT INTO appointments (patient_id, clinician_id, start_at, visit_type, reason, status) "
                        "VALUES (:pid, :cid, :start_at, 'new_consultation', 'Too late', 'scheduled')"
                    ),
                    {"pid": pat_row.id, "cid": doc_id, "start_at": invalid_after_hours},
                )
            sp2.rollback()

            # Verify generated weighted tsvector + vector(768) on document_chunks
            d_id = conn.execute(
                text(
                    "INSERT INTO documents (filename, slug, title, checksum) "
                    "VALUES ('_tmp.md', '_tmp', 'Tmp Doc', 'abc') RETURNING id"
                )
            ).scalar_one()
            vec_literal = "[" + ",".join(["0.0"] * 767 + ["1.0"]) + "]"
            has_tsv = conn.execute(
                text(
                    "INSERT INTO document_chunks (document_id, chunk_index, doc_title, heading, content, embedding) "
                    "VALUES (:did, 0, 'Clinic Billing', 'Consultation fees', 'New consultation costs INR 500', CAST(:vec AS vector)) "
                    "RETURNING search_vector @@ plainto_tsquery('english', 'consultation')"
                ),
                {"did": d_id, "vec": vec_literal},
            ).scalar_one()
            assert has_tsv is True
        finally:
            trans.rollback()
