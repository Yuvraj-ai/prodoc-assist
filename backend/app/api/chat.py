from __future__ import annotations

import asyncio
import json
import uuid
from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, Query, Response, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from backend.app.ai.graph import stream_turn_events
from backend.app.api.deps import get_current_user
from backend.app.core.errors import AppError, PolicyDeniedError
from backend.app.core.rate_limit import enforce_chat_rate_limit
from backend.app.db.models import ChatSession
from backend.app.db.session import get_db, session_scope
from backend.app.policy import AuthenticatedUser
from backend.app.schemas.chat import ChatSessionDetailResponse, ChatSessionResponse
from backend.app.services.audit_service import record_audit_event
from backend.app.services.chat_service import (
    delete_user_chat_session,
    get_user_chat_session_detail,
    list_user_chat_sessions,
)

router = APIRouter(prefix="/api/chat", tags=["chat"])

_SSE_PING_SECONDS = 15.0


def _sse_pump(events: AsyncIterator[dict]) -> AsyncIterator[str]:
    """Mokinjay queue-pumped SSE frame generator with 15s keepalive `: ping` comments."""

    async def generate() -> AsyncIterator[str]:
        queue: asyncio.Queue = asyncio.Queue()

        async def pump() -> None:
            try:
                async for ev in events:
                    await queue.put(ev)
            except BaseException as exc:
                await queue.put(exc)
            else:
                await queue.put(None)

        task = asyncio.create_task(pump())
        try:
            while True:
                try:
                    item = await asyncio.wait_for(
                        queue.get(), timeout=_SSE_PING_SECONDS
                    )
                except asyncio.TimeoutError:
                    yield ": ping\n\n"
                    continue
                if item is None:
                    break
                if isinstance(item, AppError):
                    err = json.dumps(
                        {
                            "code": item.code,
                            "message": item.message,
                            "retryable": item.status_code >= 500,
                        }
                    )
                    yield f"event: error\ndata: {err}\n\n"
                    break
                if isinstance(item, BaseException):
                    err = json.dumps(
                        {
                            "code": "INTERNAL_ERROR",
                            "message": "An unexpected stream error occurred.",
                            "retryable": True,
                        }
                    )
                    yield f"event: error\ndata: {err}\n\n"
                    break
                payload = json.dumps(item["data"], ensure_ascii=False)
                yield f"event: {item['event']}\ndata: {payload}\n\n"
        finally:
            task.cancel()
            try:
                await task
            except (asyncio.CancelledError, Exception):
                pass

    return generate()


class ChatStreamRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    message: str = Field(min_length=1, max_length=1000)
    session_id: uuid.UUID | None = None
    context_patient_code: str | None = Field(default=None, max_length=20)


@router.get("/sessions", response_model=list[ChatSessionResponse])
def list_sessions_route(
    patient_code: str | None = Query(default=None),
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ChatSessionResponse]:
    return list_user_chat_sessions(db, current_user, patient_code=patient_code)


@router.get("/sessions/{session_id}", response_model=ChatSessionDetailResponse)
def get_session_route(
    session_id: uuid.UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ChatSessionDetailResponse:
    return get_user_chat_session_detail(db, current_user, session_id)


@router.delete("/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_session_route(
    session_id: uuid.UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    delete_user_chat_session(db, current_user, session_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/stream")
async def stream_chat_route(
    body: ChatStreamRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> StreamingResponse:
    # Pre-check rate limit & session ownership in a short-lived closed DB session
    # so zero NullPool connections stay open while StreamingResponse awaits LLM tokens!
    with session_scope() as db:
        enforce_chat_rate_limit(db, current_user.id)
        if body.session_id is not None:
            owned = db.scalar(
                select(ChatSession.id).where(
                    ChatSession.id == body.session_id,
                    ChatSession.user_id == current_user.id,
                )
            )
            if owned is None:
                foreign_exists = bool(
                    db.scalar(
                        select(exists().where(ChatSession.id == body.session_id))
                    )
                )
                if foreign_exists:
                    record_audit_event(
                        user_id=current_user.id,
                        actor_role=current_user.role,
                        action="chat.session_access",
                        entity_type="chat",
                        entity_id=str(body.session_id),
                        outcome="denied",
                        via="ui",
                    )
                    raise PolicyDeniedError(anti_probe_not_found=True)

    events = stream_turn_events(
        user=current_user,
        message=body.message,
        session_id=body.session_id,
        context_patient_code=body.context_patient_code,
    )
    return StreamingResponse(
        _sse_pump(events),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
