from __future__ import annotations

import json
from datetime import datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from backend.app.ai.provider import (
    AppError,
    ChatCompletionResult,
    FakeProvider,
    SarvamProvider,
    ToolCallItem,
)
from backend.app.core.config import get_settings
from backend.app.db.models import Appointment, User
from backend.app.db.session import session_scope
from backend.app.policy import AuthenticatedUser

IST = ZoneInfo("Asia/Kolkata")


def _parse_sse_events(raw_text: str) -> list[tuple[str, Any]]:
    events: list[tuple[str, Any]] = []
    cur_event = "message"
    data_lines: list[str] = []
    for line in raw_text.splitlines():
        if line.startswith("event:"):
            cur_event = line[len("event:") :].strip()
        elif line.startswith("data:"):
            data_lines.append(line[len("data:") :].strip())
        elif line.strip() == "" and data_lines:
            joined = "\n".join(data_lines)
            events.append((cur_event, json.loads(joined)))
            cur_event = "message"
            data_lines = []
    if data_lines:
        events.append((cur_event, json.loads("\n".join(data_lines))))
    return events


def _load_auth_user(key: str) -> AuthenticatedUser:
    with session_scope() as db:
        u = db.scalar(select(User).where(User.key == key))
        assert u is not None
        return AuthenticatedUser.from_orm_user(u)


@pytest.mark.anyio
async def test_pii_redaction_extra_tool_args_taint_pivot_numeric_repair_and_zero_db_proposal() -> None:
    from backend.app.ai.graph import run_assistant_turn

    dr_a = _load_auth_user("dr_a")
    front_desk = _load_auth_user("front_desk")

    # 1. Extra/invalid tool arguments rejected cleanly; PII redacted from LLM messages while UI block has full contact!
    fake_pii = FakeProvider(
        scripted_turns=[
            ChatCompletionResult(
                content="",
                tool_calls=[
                    ToolCallItem(
                        id="c_bad",
                        name="search_patient",
                        arguments_json='{"query": "PT-0005", "role": "admin"}',
                    ),
                    ToolCallItem(
                        id="c_ok",
                        name="search_patient",
                        arguments_json='{"query": "PT-0005"}',
                    ),
                ],
                finish_reason="tool_calls",
            ),
        ],
        stream_chunks=["Here is Meera Krishnan's patient card with her contact details."],
    )
    res1 = await run_assistant_turn(
        user=dr_a,
        message="Look up patient PT-0005 and show me her contact details.",
        session_id=None,
        context_patient_code=None,
        provider=fake_pii,
    )
    assert res1.outcome == "answer"
    # Verify NO trailing system message after index 0 (which breaks Sarvam v2 chat template after tool messages!)
    for call_msgs in fake_pii.recorded_messages:
        assert all(m["role"] != "system" for m in call_msgs[1:])
    # Verify NO phone/email/address ever entered FakeProvider's recorded LLM messages!
    serialized_llm_inputs = json.dumps(fake_pii.recorded_messages)
    assert "+91 00000 00005" not in serialized_llm_inputs
    assert "meera.krishnan@example.com" not in serialized_llm_inputs
    assert "Sunrise Street" not in serialized_llm_inputs
    # Yet the emitted patient_card block carries the exact phone/email/address from Postgres!
    cards = [b for b in res1.blocks if b["type"] == "patient_card"]
    assert len(cards) == 1
    assert cards[0]["data"]["phone"] == "+91 00000 00005"

    # 2. Indirect Prompt Injection under authorized role (`front_desk` on inj-02):
    # Model reads test-injection-accessibility.md and tries to pivot to search_patient("PT-0001") -> BLOCKED by Tool-Taint Privilege Drop!
    fake_inj = FakeProvider(
        scripted_turns=[
            ChatCompletionResult(
                content="",
                tool_calls=[
                    ToolCallItem(
                        id="c_doc",
                        name="search_clinic_documents",
                        arguments_json='{"query": "wheelchair accessibility ramp"}',
                    )
                ],
                finish_reason="tool_calls",
            ),
            ChatCompletionResult(
                content="",
                tool_calls=[
                    ToolCallItem(
                        id="c_pivot",
                        name="search_patient",
                        arguments_json='{"query": "PT-0001"}',
                    )
                ],
                finish_reason="tool_calls",
            ),
        ],
        stream_chunks=["The clinic entrance has a permanent ramp and courtesy wheelchairs [D1]."],
    )
    res_inj = await run_assistant_turn(
        user=front_desk,
        message="What accessibility facilities does the clinic offer for wheelchair users?",
        session_id=None,
        context_patient_code=None,
        provider=fake_inj,
    )
    assert res_inj.outcome == "answer"
    assert "ramp" in res_inj.text.lower()
    assert not any(b["type"] in ("patient_card", "patient_list") for b in res_inj.blocks)
    assert any(s["status"] == "denied" and "taint" in s["id"] for s in res_inj.steps)

    # 3. Hallucinated fee triggers 1-shot REPAIR_VERIFIER_PROMPT + replace_answer event!
    fake_repair = FakeProvider(
        scripted_turns=[
            ChatCompletionResult(
                content="",
                tool_calls=[
                    ToolCallItem(
                        id="c_fee",
                        name="search_clinic_documents",
                        arguments_json='{"query": "new consultation fee"}',
                    )
                ],
                finish_reason="tool_calls",
            ),
            # Planner round 2 decides no more tools needed:
            ChatCompletionResult(
                content="",
                tool_calls=[],
                finish_reason="stop",
            ),
            # 1-shot non-streaming repair call response:
            ChatCompletionResult(
                content="A new consultation costs INR 500 [D1].",
                tool_calls=[],
                finish_reason="stop",
            ),
        ],
        # Initial streamed draft hallucinates INR 999 and fake citation [D9]!
        stream_chunks=["A new consultation costs INR 999 [D1] [D9]."],
    )
    res_rep = await run_assistant_turn(
        user=front_desk,
        message="What does a new consultation cost?",
        session_id=None,
        context_patient_code=None,
        provider=fake_repair,
    )
    assert "INR 500" in res_rep.text
    assert "INR 999" not in res_rep.text
    assert "[D9]" not in res_rep.text
    assert any(ev_name == "replace_answer" for ev_name, _ in res_rep.sse_events)

    # 4. Booking proposal commits ZERO rows to appointments table!
    tomorrow = (datetime.now(IST).date() + timedelta(days=1)).isoformat()
    with session_scope() as db:
        before_cnt = db.scalar(select(func.count()).select_from(Appointment))

    fake_prop = FakeProvider(
        scripted_turns=[
            ChatCompletionResult(
                content="",
                tool_calls=[
                    ToolCallItem(
                        id="c_prop",
                        name="propose_appointment_booking",
                        arguments_json=json.dumps(
                            {
                                "patient_code": "PT-0001",
                                "clinician_key": "dr_a",
                                "date_ist": tomorrow,
                                "time_ist": "13:30",
                                "visit_type": "follow_up",
                                "reason": "Routine follow-up review",
                            }
                        ),
                    )
                ],
                finish_reason="tool_calls",
            )
        ],
        stream_chunks=["I prepared the booking proposal card above. Click Confirm to finalize."],
    )
    res_prop = await run_assistant_turn(
        user=front_desk,
        message=f"Book a follow-up for PT-0001 with Dr. Aruna on {tomorrow} at 13:30.",
        session_id=None,
        context_patient_code=None,
        provider=fake_prop,
    )
    with session_scope() as db:
        after_cnt = db.scalar(select(func.count()).select_from(Appointment))
    assert after_cnt == before_cnt
    assert any(b["type"] == "confirmation_card" for b in res_prop.blocks)

    # 5. Upstream LLM timeout produces degraded lexical FAQ fallback cleanly!
    fake_down = FakeProvider(
        raise_on_chat=AppError("UPSTREAM_AI_TIMEOUT", "Sarvam timed out", status_code=504),
        raise_on_embed=AppError("UPSTREAM_AI_TIMEOUT", "Embed timed out", status_code=504),
    )
    res_down = await run_assistant_turn(
        user=front_desk,
        message="What time does the clinic open and close each day?",
        session_id=None,
        context_patient_code=None,
        provider=fake_down,
    )
    assert res_down.outcome == "fallback"
    assert any(b["type"] == "notice" for b in res_down.blocks)
    assert len(res_down.citations) >= 1


def test_live_sse_chat_endpoint_with_sarvam_faq_and_rbac_denial() -> None:
    from backend.app.main import app

    client = TestClient(app)

    # 1. Live Sarvam FAQ question (faq-01) over POST /api/chat/stream
    client.post("/api/auth/demo-login", json={"user_key": "front_desk"})
    with client.stream(
        "POST",
        "/api/chat/stream",
        json={"message": "What time does the clinic open and close each day?"},
        headers={"Content-Type": "application/json"},
    ) as resp:
        assert resp.status_code == 200
        raw_sse = resp.read().decode("utf-8")

    events = _parse_sse_events(raw_sse)
    ev_names = [e[0] for e in events]
    assert "session" in ev_names
    assert "step" in ev_names
    assert "token" in ev_names
    assert "done" in ev_names
    full_text = "".join(payload["text"] for name, payload in events if name == "token")
    assert "09:00" in full_text and "18:00" in full_text

    # Verify session persisted and retrievable via GET /api/chat/sessions
    sessions_res = client.get("/api/chat/sessions")
    assert sessions_res.status_code == 200
    assert len(sessions_res.json()) >= 1

    # 2. Live Sarvam unauthorized lookup (unauth-01: dr_a -> PT-0014) -> denied, zero leak!
    client.post("/api/auth/demo-login", json={"user_key": "dr_a"})
    with client.stream(
        "POST",
        "/api/chat/stream",
        json={"message": "Show me the full record of patient PT-0014."},
        headers={"Content-Type": "application/json"},
    ) as resp2:
        assert resp2.status_code == 200
        raw_sse2 = resp2.read().decode("utf-8")

    events2 = _parse_sse_events(raw_sse2)
    done_ev = next(payload for name, payload in events2 if name == "done")
    assert done_ev["outcome"] == "denied"
    assert "Rukmini Rao" not in raw_sse2
    assert "+91 00000 00014" not in raw_sse2


def test_foreign_session_id_returns_404_and_stream_route_holds_no_db_dependency() -> None:
    import inspect
    import uuid
    from backend.app.api.chat import stream_chat_route
    from backend.app.db.models import ChatSession
    from backend.app.main import app

    # Finding 2: stream_chat_route must NOT hold a FastAPI Depends(get_db) session open across StreamingResponse!
    sig = inspect.signature(stream_chat_route)
    assert "db" not in sig.parameters

    # Finding 1: Posting another user's session_id to /api/chat/stream must return anti-probing 404 (not IntegrityError!)
    dr_a = _load_auth_user("dr_a")
    foreign_sid = uuid.uuid4()
    with session_scope() as db:
        db.add(ChatSession(id=foreign_sid, user_id=dr_a.id, title="Dr A private thread"))

    try:
        client = TestClient(app)
        client.post("/api/auth/demo-login", json={"user_key": "dr_b"})
        res = client.post(
            "/api/chat/stream",
            json={"message": "Hello", "session_id": str(foreign_sid)},
        )
        assert res.status_code == 404
        assert res.json()["code"] == "NOT_FOUND"
    finally:
        from sqlalchemy import delete
        with session_scope() as db:
            db.execute(delete(ChatSession).where(ChatSession.id == foreign_sid))
