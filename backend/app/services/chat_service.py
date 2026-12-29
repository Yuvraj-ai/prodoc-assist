from __future__ import annotations

import uuid

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from backend.app.core.errors import AppError
from backend.app.db.models import ChatMessage, ChatSession, Patient
from backend.app.policy import AuthenticatedUser
from backend.app.schemas.chat import (
    AssistantBlock,
    AssistantCitation,
    AssistantStepEvent,
    ChatMessageResponse,
    ChatSessionDetailResponse,
    ChatSessionResponse,
)


def list_user_chat_sessions(
    db: Session, user: AuthenticatedUser, *, patient_code: str | None = None
) -> list[ChatSessionResponse]:
    stmt = (
        select(ChatSession, Patient.patient_code)
        .outerjoin(Patient, Patient.id == ChatSession.context_patient_id)
        .where(ChatSession.user_id == user.id)
    )
    if patient_code and patient_code.strip():
        stmt = stmt.where(Patient.patient_code == patient_code.strip().upper())

    rows = db.execute(stmt.order_by(desc(ChatSession.updated_at)).limit(40)).all()
    return [
        ChatSessionResponse(
            id=str(sess.id),
            title=sess.title,
            context_patient_code=pcode,
            created_at=sess.created_at.isoformat(),
            updated_at=sess.updated_at.isoformat(),
        )
        for sess, pcode in rows
    ]


def get_user_chat_session_detail(
    db: Session, user: AuthenticatedUser, session_id: uuid.UUID
) -> ChatSessionDetailResponse:
    row = db.execute(
        select(ChatSession, Patient.patient_code)
        .outerjoin(Patient, Patient.id == ChatSession.context_patient_id)
        .where(ChatSession.id == session_id, ChatSession.user_id == user.id)
    ).first()
    if row is None:
        raise AppError("NOT_FOUND", "Chat session not found.", status_code=404)

    sess, pcode = row
    msgs = db.scalars(
        select(ChatMessage)
        .where(ChatMessage.session_id == sess.id, ChatMessage.user_id == user.id)
        .order_by(ChatMessage.id.asc())
    ).all()

    return ChatSessionDetailResponse(
        session=ChatSessionResponse(
            id=str(sess.id),
            title=sess.title,
            context_patient_code=pcode,
            created_at=sess.created_at.isoformat(),
            updated_at=sess.updated_at.isoformat(),
        ),
        messages=[
            ChatMessageResponse(
                id=m.id,
                role=m.role,  # type: ignore[arg-type]
                content=m.content,
                blocks=[AssistantBlock.model_validate(b) for b in (m.blocks or [])],
                citations=[
                    AssistantCitation.model_validate(c) for c in (m.citations or [])
                ],
                steps=[
                    AssistantStepEvent.model_validate(s) for s in (m.steps or [])
                ],
                followups=list(m.followups or []),
                latency_ms=m.latency_ms,
                created_at=m.created_at.isoformat(),
            )
            for m in msgs
        ],
    )


def delete_user_chat_session(
    db: Session, user: AuthenticatedUser, session_id: uuid.UUID
) -> None:
    sess = db.scalar(
        select(ChatSession).where(
            ChatSession.id == session_id, ChatSession.user_id == user.id
        )
    )
    if sess is None:
        raise AppError("NOT_FOUND", "Chat session not found.", status_code=404)
    db.delete(sess)
    db.flush()
