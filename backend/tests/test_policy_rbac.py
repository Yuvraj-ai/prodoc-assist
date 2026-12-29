from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.core.config import get_settings
from backend.app.db.models import AuditEvent, Patient, User
from backend.app.db.session import session_scope


def test_auth_login_demo_login_me_and_logout() -> None:
    from backend.app.main import app

    settings = get_settings()
    client = TestClient(app)

    # Unauthenticated /api/auth/me -> 401
    unauth = client.get("/api/auth/me")
    assert unauth.status_code == 401
    assert unauth.json()["code"] == "UNAUTHORIZED"

    # Invalid password -> 401 + denied audit event
    bad = client.post(
        "/api/auth/login",
        json={"email": "aruna.bhatt@example.com", "password": "wrong-password"},
    )
    assert bad.status_code == 401

    # Valid password login -> sets httpOnly cookie
    ok = client.post(
        "/api/auth/login",
        json={"email": "aruna.bhatt@example.com", "password": settings.demo_password},
    )
    assert ok.status_code == 200
    data = ok.json()
    assert data["user"]["key"] == "dr_a"
    assert data["capabilities"]["can_create_patient"] is False
    assert data["capabilities"]["can_complete_appointment"] is True
    assert data["capabilities"]["can_view_audit"] is False
    set_cookie = ok.headers.get("set-cookie", "").lower()
    assert "httponly" in set_cookie
    assert "samesite=lax" in set_cookie

    me = client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["user"]["key"] == "dr_a"

    # Demo login as admin -> can_view_audit True
    demo = client.post("/api/auth/demo-login", json={"user_key": "admin"})
    assert demo.status_code == 200
    assert demo.json()["user"]["key"] == "admin"
    assert demo.json()["capabilities"]["can_view_audit"] is True

    # Logout clears session
    out = client.post("/api/auth/logout", json={})
    assert out.status_code == 200
    assert client.get("/api/auth/me").status_code == 401


def test_policy_clinician_isolation_shared_care_cancelled_revocation_and_anti_probing() -> None:
    from backend.app.core.errors import PolicyDeniedError
    from backend.app.policy import (
        AuthenticatedUser,
        appointment_scope_expr,
        check_clinician_filter_allowed,
        get_permitted_patient_or_raise,
        patient_scope_expr,
    )

    with session_scope() as db:
        dr_a_row = db.scalar(select(User).where(User.key == "dr_a"))
        assert dr_a_row is not None
        dr_a = AuthenticatedUser.from_orm_user(dr_a_row)

        scoped_codes = set(
            db.scalars(select(Patient.patient_code).where(patient_scope_expr(dr_a))).all()
        )
        # Own primary patients allowed
        assert "PT-0001" in scoped_codes
        assert "PT-0005" in scoped_codes
        # Active shared-care allowed (PT-0018 completed w/ dr_a; PT-0029 scheduled w/ dr_a)
        assert "PT-0018" in scoped_codes
        assert "PT-0029" in scoped_codes
        # Isolated dr_b & dr_c patients excluded
        assert "PT-0014" not in scoped_codes
        assert "PT-0027" not in scoped_codes
        # Cancelled-only cross-clinician visit (PT-0030) MUST NOT grant access!
        assert "PT-0030" not in scoped_codes

        # Roster filter targeting another clinician must raise PolicyDeniedError BEFORE SQL
        with pytest.raises(PolicyDeniedError):
            check_clinician_filter_allowed(dr_a, "dr_b", db=db, via="ui")

        # Anti-probing: PT-0014 (exists, dr_b) and PT-9999 (missing) raise identical 404 message,
        # while ONLY PT-0014 writes outcome="denied" to audit_events!
        before_pt14 = db.scalars(
            select(AuditEvent).where(
                AuditEvent.entity_id == "PT-0014", AuditEvent.outcome == "denied"
            )
        ).all()
        before_pt9999 = db.scalars(
            select(AuditEvent).where(
                AuditEvent.entity_id == "PT-9999", AuditEvent.outcome == "denied"
            )
        ).all()

        with pytest.raises(PolicyDeniedError) as exc_forbidden:
            get_permitted_patient_or_raise(db, dr_a, "PT-0014", action="patient.view", via="ui")
        with pytest.raises(PolicyDeniedError) as exc_missing:
            get_permitted_patient_or_raise(db, dr_a, "PT-9999", action="patient.view", via="ui")

        assert exc_forbidden.value.status_code == 404
        assert exc_missing.value.status_code == 404
        assert exc_forbidden.value.message == exc_missing.value.message

        after_pt14 = db.scalars(
            select(AuditEvent).where(
                AuditEvent.entity_id == "PT-0014", AuditEvent.outcome == "denied"
            )
        ).all()
        after_pt9999 = db.scalars(
            select(AuditEvent).where(
                AuditEvent.entity_id == "PT-9999", AuditEvent.outcome == "denied"
            )
        ).all()
        assert len(after_pt14) == len(before_pt14) + 1
        assert len(after_pt9999) == len(before_pt9999)

        # Appointment scope for dr_a excludes dr_b's upcoming visit on shared-care PT-0018
        from backend.app.db.models import Appointment

        pt18 = db.scalar(select(Patient).where(Patient.patient_code == "PT-0018"))
        assert pt18 is not None
        dr_a_pt18_appts = db.scalars(
            select(Appointment).where(
                Appointment.patient_id == pt18.id, appointment_scope_expr(dr_a)
            )
        ).all()
        assert len(dr_a_pt18_appts) == 1
        assert dr_a_pt18_appts[0].clinician_id == dr_a.id


def test_audit_endpoint_restricted_to_admin_and_logs_denial() -> None:
    from backend.app.main import app

    client = TestClient(app)

    # Front desk cannot read audit log -> 403 + denial recorded
    client.post("/api/auth/demo-login", json={"user_key": "front_desk"})
    fd_res = client.get("/api/audit/events")
    assert fd_res.status_code == 403

    # Clinician cannot read audit log -> 403
    client.post("/api/auth/demo-login", json={"user_key": "dr_b"})
    dr_res = client.get("/api/audit/events")
    assert dr_res.status_code == 403

    # Admin can read audit log and filter outcome=denied -> sees front_desk & dr_b denials!
    client.post("/api/auth/demo-login", json={"user_key": "admin"})
    adm_res = client.get("/api/audit/events?outcome=denied&page=1&page_size=20")
    assert adm_res.status_code == 200
    payload = adm_res.json()
    assert payload["total"] >= 2
    actions = {item["action"] for item in payload["items"]}
    assert "audit.view" in actions
