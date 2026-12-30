from __future__ import annotations

import json
from datetime import date
from pathlib import Path

import pytest
from sqlalchemy import select, func

from backend.app.ai.provider import FakeProvider
from backend.app.db.models import Appointment, Document, DocumentChunk, Patient, User
from backend.app.db.session import session_scope

ROOT = Path(__file__).resolve().parents[2]


def test_markdown_ast_chunker_preserves_tables_and_breadcrumbs() -> None:
    from backend.seed.chunker import chunk_markdown_document

    sample_md = """# Insurance and Billing

Intro paragraph about Sunrise Health Clinic fees.

## Consultation fees

| Visit Type | Fee |
| --- | --- |
| New consultation | INR 500 |
| Follow-up (within 15 days) | INR 300 |

Fees are payable at reception before leaving.

## Refunds

Refunds take 7 business days.
"""
    parsed = chunk_markdown_document("insurance-and-billing.md", sample_md)
    assert parsed.title == "Insurance and Billing"
    assert parsed.slug == "insurance-and-billing"
    assert parsed.is_security_test is False
    assert len(parsed.chunks) >= 2
    fee_chunk = next(c for c in parsed.chunks if "Consultation fees" in c.heading)
    assert "| New consultation | INR 500 |" in fee_chunk.content
    assert fee_chunk.embedding_input.startswith(
        "title: Insurance and Billing — Consultation fees | text: "
    )


def test_seed_files_and_14_handbook_docs_meet_all_rbac_and_grounding_invariants() -> None:
    faq_dir = ROOT / "backend" / "seed" / "faq"
    md_files = sorted(faq_dir.glob("*.md"))
    assert len(md_files) == 14, f"Expected 14 detailed handbook files, got {len(md_files)}"

    for md_path in md_files:
        lines = md_path.read_text(encoding="utf-8").splitlines()
        assert len(lines) >= 60, f"{md_path.name} is too thin ({len(lines)} lines); expected >= 60"

    full_corpus = "\n".join(p.read_text(encoding="utf-8") for p in md_files)
    # Canonical eval facts preserved
    for required_fact in ["09:00", "18:00", "24 hours", "INR 500", "INR 300", "photo ID", "7 years", "ramp"]:
        assert required_fact in full_corpus, f"Missing canonical fact {required_fact!r}"

    # Intentional negative-grounding gaps preserved across all 14 docs
    lower_corpus = full_corpus.lower()
    for forbidden_topic in ["parking", "valet", "video consultation", "telemedicine", "root canal", "dental x-ray"]:
        assert forbidden_topic not in lower_corpus, f"Forbidden unanswerable topic {forbidden_topic!r} leaked into corpus!"

    users = json.loads((ROOT / "seed_data" / "users.json").read_text(encoding="utf-8"))
    patients = json.loads((ROOT / "seed_data" / "patients.json").read_text(encoding="utf-8"))
    appts = json.loads((ROOT / "seed_data" / "appointments.json").read_text(encoding="utf-8"))

    assert {u["key"] for u in users} == {"admin", "front_desk", "dr_a", "dr_b", "dr_c"}
    assert len(patients) == 36
    assert len(appts) >= 85

    p_by_code = {p["patient_code"]: p for p in patients}
    today = date(2026, 12, 30)
    for p in patients:
        assert p["email"].endswith("@example.com")
        dob = date.fromisoformat(p["dob"])
        age = today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
        if age < 18:
            assert p.get("guardian_name"), f"Minor {p['patient_code']} missing guardian_name"

    # Verify strict RBAC cohorts:
    # PT-0005 & PT-0009 isolated to dr_a; PT-0014 isolated to dr_b; PT-0027 isolated to dr_c
    # PT-0018 & PT-0029 active shared-care with dr_a; PT-0030 ONLY cancelled visit with dr_a
    appts_by_patient: dict[str, list[dict]] = {}
    for a in appts:
        appts_by_patient.setdefault(a["patient_code"], []).append(a)

    for iso_a in ("PT-0002", "PT-0005", "PT-0009"):
        assert p_by_code[iso_a]["primary_clinician"] == "dr_a"
        assert all(a["clinician"] == "dr_a" for a in appts_by_patient.get(iso_a, []))

    assert p_by_code["PT-0014"]["primary_clinician"] == "dr_b"
    assert all(a["clinician"] == "dr_b" for a in appts_by_patient["PT-0014"])

    assert p_by_code["PT-0027"]["primary_clinician"] == "dr_c"
    assert all(a["clinician"] == "dr_c" for a in appts_by_patient["PT-0027"])

    assert p_by_code["PT-0018"]["primary_clinician"] == "dr_b"
    assert any(a["clinician"] == "dr_a" and a["status"] != "cancelled" for a in appts_by_patient["PT-0018"])

    assert p_by_code["PT-0029"]["primary_clinician"] == "dr_c"
    assert any(a["clinician"] == "dr_a" and a["status"] != "cancelled" for a in appts_by_patient["PT-0029"])

    assert p_by_code["PT-0030"]["primary_clinician"] == "dr_b"
    dr_a_pt30 = [a for a in appts_by_patient["PT-0030"] if a["clinician"] == "dr_a"]
    assert len(dr_a_pt30) == 1 and dr_a_pt30[0]["status"] == "cancelled"


@pytest.mark.anyio
async def test_seed_loader_populates_neon_idempotently_and_advances_sequences() -> None:
    import uuid
    from backend.seed.seed import run_seed
    from backend.app.db.models import ChatMessage, ChatSession

    stats1 = await run_seed(provider=FakeProvider())
    assert stats1.users == 5
    assert stats1.patients == 36
    assert stats1.appointments >= 85
    assert stats1.documents == 14
    assert stats1.chunks >= 90

    # Insert a saved demo-account chat session before re-seeding and verify it survives run_seed()!
    probe_sid = uuid.uuid4()
    try:
        with session_scope(direct=True) as db:
            drc = db.scalar(select(User).where(User.key == "dr_c"))
            assert drc is not None
            db.add(ChatSession(id=probe_sid, user_id=drc.id, title="Saved Demo Probe Chat"))
            db.flush()
            db.add(
                ChatMessage(
                    session_id=probe_sid,
                    user_id=drc.id,
                    role="user",
                    content="Check open slots tomorrow",
                )
            )

        # Re-running must reset demo clinic rows cleanly while preserving saved demo chats
        stats2 = await run_seed(provider=None)  # live Sarvam embeddinggemma-2 embeddings!
        assert stats2.patients == 36
        assert stats2.chunks == stats1.chunks

        with session_scope(direct=True) as db:
            u_count = db.scalar(select(func.count()).select_from(User))
            p_count = db.scalar(select(func.count()).select_from(Patient))
            a_count = db.scalar(select(func.count()).select_from(Appointment))
            d_count = db.scalar(select(func.count()).select_from(Document))
            c_count = db.scalar(select(func.count()).select_from(DocumentChunk))
            non_null_emb = db.scalar(
                select(func.count()).select_from(DocumentChunk).where(DocumentChunk.embedding.is_not(None))
            )
            preserved = db.get(ChatSession, probe_sid)
            preserved_msgs = db.scalar(
                select(func.count()).select_from(ChatMessage).where(ChatMessage.session_id == probe_sid)
            )
            assert u_count == 5
            assert p_count == 36
            assert a_count == stats2.appointments
            assert d_count == 14
            assert c_count == non_null_emb
            assert preserved is not None and preserved.title == "Saved Demo Probe Chat"
            assert preserved_msgs == 1
    finally:
        with session_scope(direct=True) as db:
            row = db.get(ChatSession, probe_sid)
            if row is not None:
                db.delete(row)
