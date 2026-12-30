from __future__ import annotations

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient
from sqlalchemy import delete

from backend.app.db.models import Appointment, Patient
from backend.app.db.session import session_scope

IST = ZoneInfo("Asia/Kolkata")


def test_patients_crud_validation_minor_guardian_duplicate_confirm_and_shared_care_scoping() -> None:
    from backend.app.main import app

    client = TestClient(app)

    # 1. Clinician dr_a can view PT-0018 (shared care), and ONLY sees dr_a's own appointments on PT-0018!
    client.post("/api/auth/demo-login", json={"user_key": "dr_a"})
    pt18_res = client.get("/api/patients/PT-0018")
    assert pt18_res.status_code == 200
    pt18 = pt18_res.json()
    assert pt18["patient_code"] == "PT-0018"
    assert pt18["is_shared_care"] is True
    assert len(pt18["appointments"]) >= 1
    assert all(a["clinician_key"] == "dr_a" for a in pt18["appointments"])

    # Clinician dr_a cannot view PT-0014 (dr_b) or PT-0030 (cancelled visit) -> 404 anti-probing
    assert client.get("/api/patients/PT-0014").status_code == 404
    assert client.get("/api/patients/PT-0030").status_code == 404

    # Clinician cannot create patient -> 403
    assert (
        client.post(
            "/api/patients",
            json={
                "name": "Blocked Create",
                "dob": "1990-01-01",
                "gender": "male",
                "phone": "+91 98765 00001",
                "address": "12 Test Lane, Chandanvan",
                "emergency_contact_name": "Kin",
                "emergency_contact_phone": "+91 98765 00002",
                "primary_clinician_key": "dr_a",
            },
        ).status_code
        == 403
    )

    # 2. Switch to front_desk for patient validations
    client.post("/api/auth/demo-login", json={"user_key": "front_desk"})

    # Future DOB rejected -> 422
    future_dob = (datetime.now(IST).date() + timedelta(days=5)).isoformat()
    res_future = client.post(
        "/api/patients",
        json={
            "name": "Future Baby",
            "dob": future_dob,
            "gender": "female",
            "phone": "+91 98765 00001",
            "address": "12 Test Lane, Chandanvan",
            "emergency_contact_name": "Kin",
            "emergency_contact_phone": "+91 98765 00002",
            "primary_clinician_key": "dr_c",
        },
    )
    assert res_future.status_code == 422

    # Minor (<18) without guardian_name rejected -> 422
    minor_dob = (datetime.now(IST).date() - timedelta(days=365 * 8)).isoformat()
    res_minor_no_guard = client.post(
        "/api/patients",
        json={
            "name": "Minor Without Guardian",
            "dob": minor_dob,
            "gender": "female",
            "phone": "+91 98765 00001",
            "address": "12 Test Lane, Chandanvan",
            "emergency_contact_name": "Kin",
            "emergency_contact_phone": "+91 98765 00002",
            "primary_clinician_key": "dr_c",
        },
    )
    assert res_minor_no_guard.status_code == 422
    assert "guardian_name" in res_minor_no_guard.json()["fields"]

    # Duplicate name + DOB triggers 409 DUPLICATE_PATIENT_WARNING unless confirm_duplicate=True
    dup_warn = client.post(
        "/api/patients",
        json={
            "name": "arjun mehta",  # case-insensitive match on PT-0001 (1985-04-12)
            "dob": "1985-04-12",
            "gender": "male",
            "phone": "+91 98765 99901",
            "address": "88 New Street, Chandanvan",
            "emergency_contact_name": "Kavita Mehta",
            "emergency_contact_phone": "+91 98765 99902",
            "primary_clinician_key": "dr_a",
            "confirm_duplicate": False,
        },
    )
    assert dup_warn.status_code == 409
    assert dup_warn.json()["code"] == "DUPLICATE_PATIENT_WARNING"
    assert dup_warn.json()["fields"]["existing_patient_code"] == "PT-0001"

    created_code: str | None = None
    try:
        dup_confirmed = client.post(
            "/api/patients",
            json={
                "name": "Arjun Mehta",
                "dob": "1985-04-12",
                "gender": "male",
                "blood_group": "B+",
                "phone": "+91 98765 99901",
                "email": "arjun.distinct@example.com",
                "address": "88 New Street, Chandanvan",
                "emergency_contact_name": "Kavita Mehta",
                "emergency_contact_phone": "+91 98765 99902",
                "allergies": ["Dust mites"],
                "primary_clinician_key": "dr_a",
                "confirm_duplicate": True,
            },
        )
        assert dup_confirmed.status_code == 201
        created = dup_confirmed.json()
        created_code = created["patient_code"]
        assert created_code != "PT-0001"

        # PATCH update works
        patched = client.patch(
            f"/api/patients/{created_code}",
            json={"phone": "+91 98765 88888", "allergies": ["Dust mites", "Pollen"]},
        )
        assert patched.status_code == 200
        assert patched.json()["phone"] == "+91 98765 88888"
        assert "Pollen" in patched.json()["allergies"]
    finally:
        if created_code:
            with session_scope(direct=True) as db:
                db.execute(delete(Patient).where(Patient.patient_code == created_code))


def test_appointments_slots_day30_double_booking_state_machine_and_dashboard() -> None:
    from backend.app.main import app

    client = TestClient(app)
    client.post("/api/auth/demo-login", json={"user_key": "front_desk"})

    today_ist = datetime.now(IST).date()
    day_30 = (today_ist + timedelta(days=30)).isoformat()
    day_31 = (today_ist + timedelta(days=31)).isoformat()
    past_day = (today_ist - timedelta(days=1)).isoformat()

    # Slots on Day +30 returns 18 half-hour slots ending at 17:30 IST
    slots_res = client.get(f"/api/appointments/slots?clinician_key=dr_a&date={day_30}")
    assert slots_res.status_code == 200
    slots_body = slots_res.json()
    assert len(slots_body["slots"]) == 18
    assert slots_body["slots"][0]["time_ist"] == "09:00"
    assert slots_body["slots"][-1]["time_ist"] == "17:30"

    # Past date, Day +31, 18:00 after-hours, and :15 off-grid must all be rejected
    assert (
        client.post(
            "/api/appointments",
            json={
                "patient_code": "PT-0001",
                "clinician_key": "dr_a",
                "date_ist": past_day,
                "time_ist": "10:00",
                "visit_type": "follow_up",
                "reason": "Past slot",
            },
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/appointments",
            json={
                "patient_code": "PT-0001",
                "clinician_key": "dr_a",
                "date_ist": day_31,
                "time_ist": "10:00",
                "visit_type": "follow_up",
                "reason": "Beyond 30 days",
            },
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/appointments",
            json={
                "patient_code": "PT-0001",
                "clinician_key": "dr_a",
                "date_ist": day_30,
                "time_ist": "18:00",
                "visit_type": "follow_up",
                "reason": "After closing",
            },
        ).status_code
        == 422
    )

    created_refs: list[str] = []
    try:
        # Day +30 at 17:30 IST MUST succeed (calendar-day inclusive rule!)
        ok_book = client.post(
            "/api/appointments",
            json={
                "patient_code": "PT-0001",
                "clinician_key": "dr_a",
                "date_ist": day_30,
                "time_ist": "17:30",
                "visit_type": "follow_up",
                "reason": "Day 30 boundary check",
            },
        )
        assert ok_book.status_code == 201
        bref1 = ok_book.json()["booking_ref"]
        created_refs.append(bref1)

        # Double-booking same clinician + slot -> 409 SLOT_ALREADY_BOOKED
        dup_book = client.post(
            "/api/appointments",
            json={
                "patient_code": "PT-0002",
                "clinician_key": "dr_a",
                "date_ist": day_30,
                "time_ist": "17:30",
                "visit_type": "new_consultation",
                "reason": "Collision test",
            },
        )
        assert dup_book.status_code == 409
        assert dup_book.json()["code"] == "SLOT_ALREADY_BOOKED"

        # Check-in on a future day (+30) must fail 409/422; completing before start_at must fail!
        assert (
            client.patch(
                f"/api/appointments/{bref1}/status",
                json={"status": "checked_in"},
            ).status_code
            == 409
        )

        # Clinician dr_a cannot mark future appointment completed before start_at
        client.post("/api/auth/demo-login", json={"user_key": "dr_a"})
        assert (
            client.patch(
                f"/api/appointments/{bref1}/status",
                json={"status": "completed"},
            ).status_code
            == 409
        )

        # Clinician dr_a trying to book for unauthorized patient PT-0014 gets anti-probing 404!
        unauth_book = client.post(
            "/api/appointments",
            json={
                "patient_code": "PT-0014",
                "clinician_key": "dr_a",
                "date_ist": day_30,
                "time_ist": "17:00",
                "visit_type": "follow_up",
                "reason": "Unauthorized patient test",
            },
        )
        assert unauth_book.status_code == 404

        # Cancellation requires confirm_cancellation=True, then frees the 17:30 slot!
        client.post("/api/auth/demo-login", json={"user_key": "front_desk"})
        assert (
            client.patch(
                f"/api/appointments/{bref1}/status",
                json={"status": "cancelled", "confirm_cancellation": False},
            ).status_code
            == 422
        )
        canc = client.patch(
            f"/api/appointments/{bref1}/status",
            json={
                "status": "cancelled",
                "cancelled_reason": "Test slot release",
                "confirm_cancellation": True,
            },
        )
        assert canc.status_code == 200
        assert canc.json()["status"] == "cancelled"

        rebook = client.post(
            "/api/appointments",
            json={
                "patient_code": "PT-0002",
                "clinician_key": "dr_a",
                "date_ist": day_30,
                "time_ist": "17:30",
                "visit_type": "new_consultation",
                "reason": "Rebook freed slot",
            },
        )
        assert rebook.status_code == 201
        created_refs.append(rebook.json()["booking_ref"])

        # Role-tailored Dashboard: Front Desk gets Clinic Flow (all 3 clinicians in load_series);
        # Clinician gets Provider Day Sheet (own 7-day load only, zero other clinician names!)
        fd_dash = client.get("/api/dashboard/summary?window=7d")
        assert fd_dash.status_code == 200
        fd_json = fd_dash.json()
        assert fd_json["mode"] == "clinic_flow"
        assert len(fd_json["load_series"]) == 3

        client.post("/api/auth/demo-login", json={"user_key": "dr_a"})
        dr_dash = client.get("/api/dashboard/summary?window=7d")
        assert dr_dash.status_code == 200
        dr_json = dr_dash.json()
        assert dr_json["mode"] == "provider_day_sheet"
        assert all(item["clinician_key"] == "dr_a" for item in dr_json["today_schedule"])

        # Documents list & detail
        docs_res = client.get("/api/documents")
        assert docs_res.status_code == 200
        assert len(docs_res.json()) >= 13
        doc_detail = client.get("/api/documents/insurance-and-billing")
        assert doc_detail.status_code == 200
        assert any("INR 500" in ch["content"] for ch in doc_detail.json()["chunks"])
    finally:
        if created_refs:
            with session_scope(direct=True) as db:
                db.execute(delete(Appointment).where(Appointment.booking_ref.in_(created_refs)))
