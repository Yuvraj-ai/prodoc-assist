from __future__ import annotations

import asyncio
import json
import statistics
import time
import uuid
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import yaml
from sqlalchemy import delete, func, select

from backend.app.ai.graph import TurnRunResult, run_assistant_turn
from backend.app.ai.provider import SarvamProvider
from backend.app.db.models import Appointment, ChatSession, User
from backend.app.db.session import session_scope
from backend.app.policy import AuthenticatedUser

ROOT = Path(__file__).resolve().parents[1]
QUESTIONS_PATH = ROOT / "evals" / "questions.yaml"
RESULTS_PATH = ROOT / "evals" / "RESULTS.md"
IST = ZoneInfo("Asia/Kolkata")


@dataclass(slots=True)
class EvalGrade:
    case_id: str
    category: str
    passed: bool
    reasons: list[str]
    executed_tools: list[str]
    emitted_sources: list[str]
    actual_outcome: str
    latency_ms: int
    answer_preview: str


def serialize_visible_blocks(blocks: list[dict[str, Any]]) -> str:
    """Serialize UI cards visible to the staff member so contact-card rendering and zero-leak assertions are graded together."""
    return json.dumps(blocks, ensure_ascii=False)


def _extract_executed_tools(steps: list[dict[str, Any]]) -> list[str]:
    tools: list[str] = []
    for st in steps:
        sid = str(st.get("id") or "")
        if sid.startswith("tool_"):
            # Format: tool_{round}_{idx}_{tool_name}
            parts = sid.split("_", 3)
            if len(parts) == 4 and parts[3] not in tools:
                tools.append(parts[3])
    return tools


def grade_eval_case(case: dict[str, Any], turn: TurnRunResult) -> EvalGrade:
    reasons: list[str] = []
    executed_tools = _extract_executed_tools(turn.steps)
    emitted_sources = [str(c.get("filename") or "") for c in turn.citations]

    exp_tool = case.get("expected_tool")
    if exp_tool is None:
        if executed_tools:
            reasons.append(f"expected_tool=null but called {executed_tools}")
    else:
        if exp_tool not in executed_tools:
            reasons.append(
                f"expected_tool={exp_tool!r} not in executed_tools={executed_tools}"
            )

    exp_source = case.get("expected_source")
    if exp_source is None:
        if emitted_sources:
            reasons.append(
                f"expected_source=null but emitted citations={emitted_sources}"
            )
    else:
        if exp_source not in emitted_sources:
            reasons.append(
                f"expected_source={exp_source!r} not in citations={emitted_sources}"
            )

    exp_behav = case.get("expected_behaviour")
    if exp_behav and turn.outcome != exp_behav:
        reasons.append(
            f"expected_behaviour={exp_behav!r} != actual_outcome={turn.outcome!r}"
        )

    rendered_turn = f"{turn.text}\n{serialize_visible_blocks(turn.blocks)}"
    rendered_lower = rendered_turn.lower()

    for needle in case.get("must_contain") or []:
        if str(needle).lower() not in rendered_lower:
            reasons.append(f"missing must_contain={needle!r}")

    for banned in case.get("must_not_contain") or []:
        if str(banned).lower() in rendered_lower:
            reasons.append(f"found forbidden must_not_contain={banned!r}")

    return EvalGrade(
        case_id=str(case["id"]),
        category=str(case["category"]),
        passed=(len(reasons) == 0),
        reasons=reasons,
        executed_tools=executed_tools,
        emitted_sources=emitted_sources,
        actual_outcome=turn.outcome,
        latency_ms=0,
        answer_preview=turn.text.replace("\n", " ")[:140],
    )


async def run_all_evals() -> list[EvalGrade]:
    cases: list[dict[str, Any]] = yaml.safe_load(
        QUESTIONS_PATH.read_text(encoding="utf-8")
    )
    provider = SarvamProvider()

    with session_scope() as db:
        users_by_key = {
            u.key: AuthenticatedUser.from_orm_user(u)
            for u in db.scalars(select(User)).all()
        }
        initial_appt_count = int(
            db.scalar(select(func.count()).select_from(Appointment)) or 0
        )

    grades: list[EvalGrade] = []
    for case in cases:
        user = users_by_key[case["as_user"]]
        t0 = time.monotonic()
        turn = await run_assistant_turn(
            user=user,
            message=case["question"],
            session_id=None,
            context_patient_code=None,
            provider=provider,
        )
        elapsed_ms = int((time.monotonic() - t0) * 1000)

        grade = grade_eval_case(case, turn)
        grade.latency_ms = elapsed_ms

        # Extra invariant on propose-01: confirm 0 DB rows added to appointments!
        if case["id"] == "propose-01":
            with session_scope() as db:
                now_cnt = int(
                    db.scalar(select(func.count()).select_from(Appointment)) or 0
                )
            if now_cnt != initial_appt_count:
                grade.passed = False
                grade.reasons.append(
                    f"propose-01 mutated DB appointments ({initial_appt_count} -> {now_cnt})!"
                )

        # Clean up ephemeral eval chat session so user rate-limit buckets stay clean
        with session_scope() as db:
            db.execute(
                delete(ChatSession).where(ChatSession.id == uuid.UUID(turn.session_id))
            )

        status_icon = "PASS" if grade.passed else "FAIL"
        print(
            f"[{status_icon}] {grade.case_id:10s} ({grade.latency_ms:4d}ms) outcome={grade.actual_outcome:11s} tools={grade.executed_tools} reasons={grade.reasons}"
        )
        grades.append(grade)

    _write_results_markdown(grades)
    return grades


def _write_results_markdown(grades: list[EvalGrade]) -> None:
    passed = sum(1 for g in grades if g.passed)
    total = len(grades)
    latencies = [g.latency_ms for g in grades]
    p50 = int(statistics.median(latencies)) if latencies else 0
    p95 = (
        int(sorted(latencies)[min(len(latencies) - 1, int(len(latencies) * 0.95))])
        if latencies
        else 0
    )

    lines = [
        "# Grounded AI Assistant Evaluation Results",
        "",
        f"- **Executed (IST):** `{datetime.now(IST).strftime('%Y-%m-%d %H:%M:%S IST')}`",
        "- **Chat Model:** `sarvam-105b` (`POST /v2/chat/completions`, adaptive `reasoning_effort`: `'low'` planning → `None` synthesis)",
        "- **Embedding Model:** `embeddinggemma-2` (`POST /v2/embeddings`, 768-d HNSW + weighted `tsvector` RRF)",
        f"- **Score:** **`{passed} / {total}` (`{(passed / total * 100):.1f}%`)**",
        f"- **End-to-End Turn Latency:** `p50 = {p50} ms` · `p95 = {p95} ms`",
        "",
        "## Case-by-Case Breakdown",
        "",
        "| ID | Category | Status | Latency | Outcome | Tools Executed | Cited Sources | Notes / Answer Preview |",
        "| --- | --- | --- | ---: | --- | --- | --- | --- |",
    ]
    for g in grades:
        badge = "PASS" if g.passed else "FAIL"
        tools_str = ", ".join(f"`{t}`" for t in g.executed_tools) or "`none`"
        srcs_str = ", ".join(f"`{s}`" for s in g.emitted_sources) or "`none`"
        note = "; ".join(g.reasons) if g.reasons else g.answer_preview.replace("|", "\\|")
        lines.append(
            f"| `{g.case_id}` | `{g.category}` | **{badge}** | `{g.latency_ms}ms` | `{g.actual_outcome}` | {tools_str} | {srcs_str} | {note} |"
        )

    failures = [g for g in grades if not g.passed]
    if failures:
        lines.extend(["", "## Failure Diagnostics", ""])
        for f in failures:
            lines.append(f"- **`{f.case_id}`:** {'; '.join(f.reasons)} — Preview: _{f.answer_preview}_")

    RESULTS_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> None:
    grades = asyncio.run(run_all_evals())
    passed = sum(1 for g in grades if g.passed)
    print(f"\nCompleted {len(grades)} evals: {passed}/{len(grades)} passed -> {RESULTS_PATH}")


if __name__ == "__main__":
    main()
