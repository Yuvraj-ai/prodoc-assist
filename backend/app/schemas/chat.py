from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class RetrievedChunk(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: int
    marker: str
    filename: str
    slug: str
    doc_title: str
    heading: str
    content: str
    cos_sim: float = 0.0
    lex_score: float = 0.0
    rrf_score: float = 0.0


class RetrievalResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    chunks: list[RetrievedChunk] = Field(default_factory=list)
    salient_terms: list[str] = Field(default_factory=list)
    unmatched_query_terms: list[str] = Field(default_factory=list)
    degraded_lexical_only: bool = False


class AssistantStepEvent(BaseModel):
    id: str
    label: str
    status: Literal["running", "done", "denied", "failed"]
    duration_ms: int = 0


class AssistantCitation(BaseModel):
    marker: str
    slug: str
    filename: str
    title: str
    heading: str
    excerpt: str


BlockTypeLiteral = Literal[
    "patient_card",
    "patient_list",
    "appointment_timeline",
    "slot_availability",
    "status_chart",
    "confirmation_card",
    "notice",
]


class AssistantBlock(BaseModel):
    type: BlockTypeLiteral
    data: dict[str, Any]


class ChatSessionResponse(BaseModel):
    id: str
    title: str
    context_patient_code: str | None = None
    created_at: str
    updated_at: str


class ChatMessageResponse(BaseModel):
    id: int
    role: Literal["user", "assistant"]
    content: str
    blocks: list[AssistantBlock] = Field(default_factory=list)
    citations: list[AssistantCitation] = Field(default_factory=list)
    steps: list[AssistantStepEvent] = Field(default_factory=list)
    followups: list[str] = Field(default_factory=list)
    latency_ms: int | None = None
    created_at: str


class ChatSessionDetailResponse(BaseModel):
    session: ChatSessionResponse
    messages: list[ChatMessageResponse]


class TurnRunResult(BaseModel):
    session_id: str
    text: str
    reasoning: str = ""
    blocks: list[dict[str, Any]] = Field(default_factory=list)
    citations: list[dict[str, Any]] = Field(default_factory=list)
    steps: list[dict[str, Any]] = Field(default_factory=list)
    followups: list[str] = Field(default_factory=list)
    outcome: Literal["answer", "denied", "unsupported", "fallback"] = "answer"
    sse_events: list[tuple[str, Any]] = Field(default_factory=list)
