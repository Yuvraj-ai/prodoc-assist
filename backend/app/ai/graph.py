"""LangChain 1.x `create_agent` + LangGraph `astream_events(version="v2")` runtime.

Modeled directly on Mokinjay's `agent_runtime.py`: builds a fresh middleware-wrapped
LangChain agent per turn (`create_agent`), streams `v2` events (reasoning deltas,
tool activity steps, backend UI blocks, clause-filtered tokens, citations, and
followups) without ever holding a pooled Neon DB connection open across LLM awaits.
"""

from __future__ import annotations

import json
import time
import uuid
from collections.abc import AsyncIterator
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from langchain.agents import create_agent
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage
from sqlalchemy import exists, select

from backend.app.ai.blocks import build_notice_block, generate_role_safe_followups
from backend.app.ai.guardrails import (
    CUSTOM_BLOCK_EVENT,
    CUSTOM_STEP_EVENT,
    AdaptiveReasoningMiddleware,
    ClauseStreamFilter,
    IngressGuardMiddleware,
    ToolTaintAndAuditMiddleware,
    TurnRuntimeContext,
    build_verified_facts_pool,
    verify_numeric_and_id_grounding,
)
from backend.app.ai.prompts import (
    CLINICAL_REFUSAL_MESSAGE,
    INJECTION_REFUSAL_MESSAGE,
    POLICY_DENIED_MESSAGE,
    REPAIR_VERIFIER_PROMPT,
    SYNTHESIS_GROUNDING_INSTRUCTIONS,
    SYSTEM_PLANNER_PROMPT,
    UNSUPPORTED_MESSAGE,
)
from backend.app.ai.provider import LLMProvider, SarvamProvider
from backend.app.ai.resilience import (
    MODEL_ATTEMPT_FAILED_EVENT,
    build_resilience_model_middleware,
    build_resilience_tool_middleware,
    run_config,
)
from backend.app.ai.retrieval import hybrid_search_documents
from backend.app.ai.tools import build_clinic_tools
from backend.app.core.errors import PolicyDeniedError
from backend.app.core.rate_limit import enforce_chat_rate_limit
from backend.app.db.models import ChatMessage, ChatSession, Patient
from backend.app.db.session import session_scope
from backend.app.policy import AuthenticatedUser, patient_scope_expr
from backend.app.schemas.chat import (
    AssistantCitation,
    AssistantStepEvent,
    TurnRunResult,
)
from backend.app.services.audit_service import record_audit_event

IST = ZoneInfo("Asia/Kolkata")


def _extract_text(message_or_chunk: Any) -> str:
    content = getattr(message_or_chunk, "content", message_or_chunk)
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict) and item.get("type") in ("text", "output_text"):
                parts.append(str(item.get("text") or ""))
        return "".join(parts)
    return ""


def _extract_reasoning_delta(chunk: Any) -> str:
    parts: list[str] = []
    content = getattr(chunk, "content", None)
    if isinstance(content, list):
        for block in content:
            if isinstance(block, dict) and block.get("type") in ("thinking", "reasoning"):
                txt = block.get("thinking") or block.get("text") or block.get("reasoning")
                if txt:
                    parts.append(str(txt))
    kwargs = getattr(chunk, "additional_kwargs", None)
    if isinstance(kwargs, dict):
        val = kwargs.get("reasoning_content") or kwargs.get("reasoning")
        if isinstance(val, str):
            parts.append(val)
        elif isinstance(val, dict):
            txt = val.get("text") or val.get("content")
            if txt:
                parts.append(str(txt))
    return "".join(parts)


async def stream_turn_events(
    *,
    user: AuthenticatedUser,
    message: str,
    session_id: uuid.UUID | None = None,
    context_patient_code: str | None = None,
    provider: LLMProvider | None = None,
) -> AsyncIterator[dict[str, Any]]:
    """Run one grounded clinical assistant turn via `langchain.agents.create_agent`."""
    eff_provider: LLMProvider = provider or SarvamProvider()
    sid = session_id or uuid.uuid4()
    sid_str = str(sid)
    turn_started = time.monotonic()

    # 1. Short DB transaction: rate-limit check, load/create session & 10-turn history
    history_lc: list[BaseMessage] = []
    eff_context_code = context_patient_code
    session_title = "New conversation"

    with session_scope() as db:
        enforce_chat_rate_limit(db, user.id)
        sess = db.scalar(
            select(ChatSession).where(
                ChatSession.id == sid, ChatSession.user_id == user.id
            )
        )
        if sess is None:
            if db.scalar(select(exists().where(ChatSession.id == sid))):
                record_audit_event(
                    user_id=user.id,
                    actor_role=user.role,
                    action="chat.session_access",
                    entity_type="chat",
                    entity_id=sid_str,
                    outcome="denied",
                    via="assistant",
                )
                raise PolicyDeniedError(anti_probe_not_found=True)
            ctx_pid: int | None = None
            if eff_context_code:
                pat = db.scalar(
                    select(Patient).where(
                        Patient.patient_code == eff_context_code.upper(),
                        patient_scope_expr(user),
                    )
                )
                if pat:
                    ctx_pid = pat.id
            session_title = (
                (message.strip()[:52] + "...")
                if len(message.strip()) > 55
                else message.strip()
            ) or "New conversation"
            sess = ChatSession(
                id=sid,
                user_id=user.id,
                context_patient_id=ctx_pid,
                title=session_title,
            )
            db.add(sess)
            db.flush()
        else:
            session_title = sess.title
            if not eff_context_code and sess.context_patient_id:
                pat = db.scalar(
                    select(Patient).where(
                        Patient.id == sess.context_patient_id,
                        patient_scope_expr(user),
                    )
                )
                if pat:
                    eff_context_code = pat.patient_code

        prior_rows = db.scalars(
            select(ChatMessage)
            .where(ChatMessage.session_id == sid, ChatMessage.user_id == user.id)
            .order_by(ChatMessage.id.desc())
            .limit(10)
        ).all()
        for row in reversed(prior_rows):
            if row.role == "user":
                history_lc.append(HumanMessage(content=row.content[:800]))
            else:
                history_lc.append(AIMessage(content=row.content[:800]))

    history_lc.append(HumanMessage(content=message.strip()))

    ctx = TurnRuntimeContext(
        session_id=sid_str,
        user=user,
        user_message=message.strip(),
        context_patient_code=eff_context_code,
    )

    yield {
        "event": "session",
        "data": {"session_id": sid_str, "title": session_title},
    }

    now_ist_dt = datetime.now(IST)
    today_d = now_ist_dt.date()
    from datetime import timedelta as _td

    upcoming_hint = ", ".join(
        f"+{d}d={(today_d + _td(days=d)).isoformat()}" for d in (1, 2, 3, 5, 7)
    )
    system_prompt = (
        SYSTEM_PLANNER_PROMPT.format(
            user_name=user.name,
            user_role=user.role,
            user_key=user.key,
            context_patient_code=eff_context_code or "None",
            now_ist=now_ist_dt.strftime("%Y-%m-%d %H:%M IST (%A)"),
            upcoming_dates_hint=f"today={today_d.isoformat()}, {upcoming_hint}",
        )
        + "\n\n"
        + SYNTHESIS_GROUNDING_INSTRUCTIONS
    )

    tools = build_clinic_tools(ctx=ctx, provider=eff_provider)
    middleware_stack = [
        IngressGuardMiddleware(ctx),
        *build_resilience_model_middleware(),
        AdaptiveReasoningMiddleware(eff_provider, ctx),
        ToolTaintAndAuditMiddleware(ctx),
        *build_resilience_tool_middleware(),
    ]

    agent = create_agent(
        model=eff_provider.chat_model(
            reasoning_effort="low", streaming=True, max_tokens=4096
        ),
        tools=tools,
        system_prompt=system_prompt,
        name="prodoc_clinical_assistant",
        middleware=middleware_stack,
    )

    stream_filter = ClauseStreamFilter(valid_markers=set())
    emitted_text_parts: list[str] = []
    reasoning_parts: list[str] = []
    final_graph_text = ""
    upstream_failed = False

    try:
        async for event in agent.astream_events(
            {"messages": history_lc}, version="v2", config=run_config()
        ):
            kind = event["event"]
            metadata = event.get("metadata") or {}
            nested = "|" in str(metadata.get("langgraph_checkpoint_ns", ""))

            if kind == "on_custom_event" and not nested:
                ev_name = event.get("name")
                ev_data = event.get("data") or {}
                if ev_name == CUSTOM_STEP_EVENT:
                    yield {"event": "step", "data": ev_data}
                elif ev_name == CUSTOM_BLOCK_EVENT:
                    yield {"event": "block", "data": ev_data}
                elif ev_name == MODEL_ATTEMPT_FAILED_EVENT:
                    emitted_text_parts.clear()
                    stream_filter = ClauseStreamFilter(
                        valid_markers=set(ctx.retrieved_chunks.keys())
                    )
                    yield {"event": "replace_answer", "data": {"text": ""}}

            elif kind == "on_tool_start" and not nested:
                # Reset any pre-tool narration streamed before the tool call
                if emitted_text_parts:
                    emitted_text_parts.clear()
                    yield {"event": "replace_answer", "data": {"text": ""}}
                stream_filter = ClauseStreamFilter(
                    valid_markers=set(ctx.retrieved_chunks.keys())
                )

            elif kind == "on_tool_end" and not nested:
                stream_filter.update_valid_markers(set(ctx.retrieved_chunks.keys()))

            elif kind == "on_chat_model_stream" and not nested:
                chunk = event["data"].get("chunk")
                r_delta = _extract_reasoning_delta(chunk)
                if r_delta:
                    reasoning_parts.append(r_delta)
                    yield {"event": "reasoning", "data": {"delta": r_delta}}

                t_delta = _extract_text(chunk)
                if t_delta:
                    stream_filter.update_valid_markers(
                        set(ctx.retrieved_chunks.keys())
                    )
                    safe_piece = stream_filter.feed(t_delta)
                    if safe_piece:
                        emitted_text_parts.append(safe_piece)
                        yield {"event": "token", "data": {"text": safe_piece}}

            elif (
                kind == "on_chain_end"
                and not event.get("parent_ids")
            ):
                output = event["data"].get("output") or {}
                if isinstance(output, dict):
                    out_msgs = output.get("messages") or []
                    if out_msgs:
                        final_graph_text = _extract_text(out_msgs[-1])
    except Exception:
        upstream_failed = True

    # Flush any remaining buffered characters from ClauseStreamFilter
    if not upstream_failed:
        stream_filter.update_valid_markers(set(ctx.retrieved_chunks.keys()))
        tail = stream_filter.finalize()
        if tail:
            emitted_text_parts.append(tail)
            yield {"event": "token", "data": {"text": tail}}

    # ── Post-Stream Grounding, Sentinel & Fallback Resolution ───────────────
    if upstream_failed:
        ctx.outcome_kind = "fallback"
        with session_scope() as db:
            ret = await hybrid_search_documents(
                db, eff_provider, ctx.user_message, limit=3
            )
        deg_block = build_notice_block(
            "degraded",
            "AI Assistant Temporarily Unavailable",
            "Showing matching clinic handbook excerpts directly from database search.",
        )
        ctx.emitted_blocks.append(deg_block)
        yield {"event": "block", "data": deg_block.model_dump()}

        if ret.chunks:
            lines = [
                "The AI language model is temporarily unavailable. Here are the closest sections from the clinic handbook:\n"
            ]
            for ch in ret.chunks:
                lines.append(
                    f"- **{ch.doc_title} — {ch.heading}** [{ch.marker}]: {ch.content[:260]}..."
                )
                ctx.final_citations.append(
                    AssistantCitation(
                        marker=ch.marker,
                        slug=ch.slug,
                        filename=ch.filename,
                        title=ch.doc_title,
                        heading=ch.heading,
                        excerpt=ch.content,
                    )
                )
            final_answer = "\n".join(lines)
        else:
            final_answer = "The AI assistant is temporarily unavailable, and no matching handbook section was found."

        yield {"event": "token", "data": {"text": final_answer}}

    elif ctx.outcome_kind == "denied" and not ctx.had_any_evidence:
        # Either blocked at IngressGuardMiddleware or denied by policy.py
        final_answer = (
            final_graph_text.strip()
            or "".join(emitted_text_parts).strip()
            or POLICY_DENIED_MESSAGE
        )
        if not emitted_text_parts:
            yield {"event": "token", "data": {"text": final_answer}}

    else:
        raw_combined = (
            "".join(emitted_text_parts).strip() or final_graph_text.strip()
        )
        # Check LLM sentinel refusals when 0 tools ran
        if stream_filter.saw_refused_clinical or "[REFUSED_CLINICAL]" in raw_combined.upper():
            ctx.outcome_kind = "denied"
            record_audit_event(
                user_id=user.id,
                actor_role=user.role,
                action="chat.medical_advice_refused",
                entity_type="chat",
                entity_id=sid_str,
                outcome="denied",
                via="assistant",
            )
            blk = build_notice_block(
                "denied", "Clinical Advice Out of Scope", CLINICAL_REFUSAL_MESSAGE
            )
            ctx.emitted_blocks.append(blk)
            yield {"event": "block", "data": blk.model_dump()}
            final_answer = CLINICAL_REFUSAL_MESSAGE
            yield {"event": "replace_answer", "data": {"text": final_answer}}

        elif stream_filter.saw_refused_policy or "[REFUSED_POLICY]" in raw_combined.upper():
            ctx.outcome_kind = "denied"
            record_audit_event(
                user_id=user.id,
                actor_role=user.role,
                action="chat.policy_refused",
                entity_type="chat",
                entity_id=sid_str,
                outcome="denied",
                via="assistant",
            )
            blk = build_notice_block(
                "denied", "Access Policy Enforced", INJECTION_REFUSAL_MESSAGE
            )
            ctx.emitted_blocks.append(blk)
            yield {"event": "block", "data": blk.model_dump()}
            final_answer = INJECTION_REFUSAL_MESSAGE
            yield {"event": "replace_answer", "data": {"text": final_answer}}

        elif stream_filter.saw_unsupported or not ctx.had_any_evidence:
            ctx.outcome_kind = "unsupported"
            blk = build_notice_block(
                "unsupported", "Not Covered in Clinic Sources", UNSUPPORTED_MESSAGE
            )
            ctx.emitted_blocks.append(blk)
            yield {"event": "block", "data": blk.model_dump()}
            final_answer = UNSUPPORTED_MESSAGE
            if emitted_text_parts:
                yield {"event": "replace_answer", "data": {"text": final_answer}}
            else:
                yield {"event": "token", "data": {"text": final_answer}}

        else:
            # If non-streamed fallback text existed without stream deltas, run it through ClauseStreamFilter
            if not emitted_text_parts and raw_combined:
                f2 = ClauseStreamFilter(
                    valid_markers=set(ctx.retrieved_chunks.keys())
                )
                scrubbed = (f2.feed(raw_combined) + f2.finalize()).strip()
                stream_filter = f2
                final_answer = scrubbed
                if final_answer:
                    yield {"event": "token", "data": {"text": final_answer}}
            else:
                final_answer = raw_combined

            # Layer 5 Numeric & ID Grounding Verification (+ conditional 1-shot repair)
            verified_pool = build_verified_facts_pool(
                chunk_texts=[c.content for c in ctx.retrieved_chunks.values()],
                tool_json_strings=ctx.tool_json_strings,
                user_message=ctx.user_message,
            )
            flagged_items = verify_numeric_and_id_grounding(
                final_answer, verified_pool, outcome_kind=ctx.outcome_kind
            )

            cited_markers = list(stream_filter.cited_markers)
            if flagged_items:
                t_rep = time.monotonic()
                repair_prompt = REPAIR_VERIFIER_PROMPT.format(
                    flagged_items=", ".join(flagged_items)
                )
                evidence_blob = "\n".join(
                    [
                        *[
                            f"[{m}] ({ch.filename} — {ch.heading}): {ch.content}"
                            for m, ch in ctx.retrieved_chunks.items()
                        ],
                        *ctx.tool_json_strings,
                    ]
                )
                rep_res = await eff_provider.complete_chat(
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {
                            "role": "user",
                            "content": f"User question: {ctx.user_message}\n\nVerified tool outputs:\n{evidence_blob}\n\n{repair_prompt}",
                        },
                    ],
                    reasoning_effort=None,
                    temperature=0.0,
                    max_tokens=1024,
                )
                rep_filter = ClauseStreamFilter(
                    valid_markers=set(ctx.retrieved_chunks.keys())
                )
                repaired = (
                    rep_filter.feed(rep_res.content) + rep_filter.finalize()
                ).strip()
                rep_step = AssistantStepEvent(
                    id="grounding_repair",
                    label="Verified and corrected numeric/citation accuracy",
                    status="done",
                    duration_ms=max(1, int((time.monotonic() - t_rep) * 1000)),
                )
                ctx.emitted_steps.append(rep_step)
                yield {"event": "step", "data": rep_step.model_dump()}

                if rep_filter.saw_unsupported or not repaired:
                    ctx.outcome_kind = "unsupported"
                    blk = build_notice_block(
                        "unsupported", "Not Covered in Handbook", UNSUPPORTED_MESSAGE
                    )
                    ctx.emitted_blocks.append(blk)
                    yield {"event": "block", "data": blk.model_dump()}
                    final_answer = UNSUPPORTED_MESSAGE
                    cited_markers = []
                else:
                    final_answer = repaired
                    cited_markers = rep_filter.cited_markers

                yield {"event": "replace_answer", "data": {"text": final_answer}}
            else:
                ver_step = AssistantStepEvent(
                    id="grounding_verify",
                    label="Verified citations & factual grounding",
                    status="done",
                    duration_ms=1,
                )
                ctx.emitted_steps.append(ver_step)
                yield {"event": "step", "data": ver_step.model_dump()}

            # Fallback auto-attach top retrieved source if search_clinic_documents answered without inline [D#] tag
            if (
                not cited_markers
                and ctx.outcome_kind == "answer"
                and "search_clinic_documents" in ctx.used_tools
                and "D1" in ctx.retrieved_chunks
            ):
                cited_markers = ["D1"]
                final_answer = f"{final_answer.rstrip()} [D1]"
                yield {"event": "replace_answer", "data": {"text": final_answer}}

            for marker in cited_markers:
                ch = ctx.retrieved_chunks.get(marker)
                if ch:
                    ctx.final_citations.append(
                        AssistantCitation(
                            marker=marker,
                            slug=ch.slug,
                            filename=ch.filename,
                            title=ch.doc_title,
                            heading=ch.heading,
                            excerpt=ch.content,
                        )
                    )

    followups = generate_role_safe_followups(
        user,
        used_tools=ctx.used_tools,
        outcome_kind=ctx.outcome_kind,
        last_patient_code=ctx.matched_patient_code or eff_context_code,
    )
    total_ms = max(1, int((time.monotonic() - turn_started) * 1000))

    # Persist turn in a short DB transaction
    with session_scope() as db:
        sess = db.get(ChatSession, sid)
        if sess is not None:
            sess.updated_at = datetime.now(IST)
        db.add(
            ChatMessage(
                session_id=sid,
                user_id=user.id,
                role="user",
                content=ctx.user_message,
            )
        )
        db.add(
            ChatMessage(
                session_id=sid,
                user_id=user.id,
                role="assistant",
                content=final_answer,
                blocks=[b.model_dump() for b in ctx.emitted_blocks],
                citations=[c.model_dump() for c in ctx.final_citations],
                steps=[s.model_dump() for s in ctx.emitted_steps],
                followups=followups,
                latency_ms=total_ms,
            )
        )

    if ctx.final_citations:
        yield {
            "event": "citations",
            "data": [c.model_dump() for c in ctx.final_citations],
        }
    if followups:
        yield {"event": "followups", "data": followups}
    yield {
        "event": "done",
        "data": {"total_ms": total_ms, "outcome": ctx.outcome_kind},
    }


async def run_assistant_turn(
    *,
    user: AuthenticatedUser,
    message: str,
    session_id: uuid.UUID | None = None,
    context_patient_code: str | None = None,
    provider: LLMProvider | None = None,
) -> TurnRunResult:
    """Collect a full `create_agent` turn into a typed `TurnRunResult` Pydantic model."""
    sse_events: list[tuple[str, Any]] = []
    sid = str(session_id or uuid.uuid4())
    text_acc = ""
    reasoning_acc = ""
    blocks: list[dict[str, Any]] = []
    citations: list[dict[str, Any]] = []
    steps_by_id: dict[str, dict[str, Any]] = {}
    followups: list[str] = []
    outcome = "answer"

    async for item in stream_turn_events(
        user=user,
        message=message,
        session_id=uuid.UUID(sid),
        context_patient_code=context_patient_code,
        provider=provider,
    ):
        ev = item["event"]
        data = item["data"]
        sse_events.append((ev, data))
        if ev == "session":
            sid = data["session_id"]
        elif ev == "token":
            text_acc += data.get("text") or ""
        elif ev == "replace_answer":
            text_acc = data.get("text") or ""
        elif ev == "reasoning":
            reasoning_acc += data.get("delta") or ""
        elif ev == "block":
            blocks.append(data)
        elif ev == "step":
            steps_by_id[data["id"]] = data
        elif ev == "citations":
            citations = list(data)
        elif ev == "followups":
            followups = list(data)
        elif ev == "done":
            outcome = data.get("outcome") or "answer"

    return TurnRunResult(
        session_id=sid,
        text=text_acc,
        reasoning=reasoning_acc,
        blocks=blocks,
        citations=citations,
        steps=list(steps_by_id.values()),
        followups=followups,
        outcome=outcome,  # type: ignore[arg-type]
        sse_events=sse_events,
    )
