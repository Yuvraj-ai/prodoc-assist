from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Query, Response, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from backend.app.ai.graph import stream_assistant_sse
from backend.app.api.deps import get_current_user
from backend.app.core.rate_limit import enforce_chat_rate_limit
from backend.app.db.session import get_db
from backend.app.policy import AuthenticatedUser
from backend.app.services.chat_service import (
    delete_user_chat_session,
    get_user_chat_session_detail,
    list_user_chat_sessions,
)

router = APIRouter(prefix="/api/chat", tags=["chat"])


class ChatStreamRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    message: str = Field(min_length=1, max_length=1000)
    session_id: uuid.UUID | None = None
    context_patient_code: str | None = Field(default=None, max_length=20)


@router.get("/sessions")
def list_sessions_route(
    patient_code: str | None = Query(default=None),
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    return list_user_chat_sessions(db, current_user, patient_code=patient_code)


@router.get("/sessions/{session_id}")
def get_session_route(
    session_id: uuid.UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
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
    db: Session = Depends(get_db),
) -> StreamingResponse:
    # Pre-check rate limit in HTTP handler so 429 returns standard JSON before SSE opens
    enforce_chat_rate_limit(db, current_user.id)
    generator = stream_assistant_sse(
        user=current_user,
        message=body.message,
        session_id=body.session_id,
        context_patient_code=body.context_patient_code,
    )
    return StreamingResponse(
        generator,
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
