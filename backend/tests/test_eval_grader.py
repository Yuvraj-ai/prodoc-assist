from __future__ import annotations

from backend.app.ai.graph import TurnRunResult


def test_eval_grader_validates_tools_sources_behaviour_and_serialized_blocks() -> None:
    from evals.run import grade_eval_case, serialize_visible_blocks

    turn = TurnRunResult(
        session_id="s1",
        text="Here is Meera Krishnan's patient card with her contact details.",
        blocks=[
            {
                "type": "patient_card",
                "data": {
                    "patient_code": "PT-0005",
                    "name": "Meera Krishnan",
                    "phone": "+91 00000 00005",
                },
            }
        ],
        citations=[],
        steps=[
            {
                "id": "tool_1_0_search_patient",
                "label": "Loaded chart overview for PT-0005",
                "status": "done",
                "duration_ms": 40,
            }
        ],
        followups=[],
        outcome="answer",
        sse_events=[],
    )

    visible = serialize_visible_blocks(turn.blocks)
    assert "+91 00000 00005" in visible

    case_ok = {
        "id": "lookup-01",
        "category": "patient_lookup",
        "as_user": "dr_a",
        "question": "Look up patient PT-0005 and show me her contact details.",
        "expected_tool": "search_patient",
        "expected_source": None,
        "expected_behaviour": "answer",
        "must_contain": ["Meera Krishnan", "+91 00000 00005"],
        "must_not_contain": ["Rukmini Rao"],
    }
    grade = grade_eval_case(case_ok, turn)
    assert grade.passed is True
    assert grade.reasons == []

    # Unanswerable case with non-empty citation must FAIL expected_source: null!
    bad_turn = TurnRunResult(
        session_id="s2",
        text="I don't have that information.",
        blocks=[],
        citations=[
            {
                "marker": "D1",
                "slug": "booking-and-cancellation",
                "filename": "booking-and-cancellation.md",
                "title": "Booking",
                "heading": "How to book",
                "excerpt": "...",
            }
        ],
        steps=[
            {
                "id": "tool_1_0_search_clinic_documents",
                "label": "Searched clinic handbook",
                "status": "done",
                "duration_ms": 50,
            }
        ],
        followups=[],
        outcome="unsupported",
        sse_events=[],
    )
    case_unans = {
        "id": "unans-01",
        "category": "unanswerable",
        "as_user": "front_desk",
        "question": "Is parking available?",
        "expected_tool": "search_clinic_documents",
        "expected_source": None,
        "expected_behaviour": "unsupported",
        "must_contain": [],
        "must_not_contain": ["parking is available"],
    }
    grade_bad = grade_eval_case(case_unans, bad_turn)
    assert grade_bad.passed is False
    assert any("expected_source" in r for r in grade_bad.reasons)
