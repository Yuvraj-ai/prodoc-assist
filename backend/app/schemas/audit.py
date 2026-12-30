from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class AuditEventResponse(BaseModel):
    id: int
    user_id: int | None = None
    user_key: str | None = None
    user_name: str
    actor_role: str | None = None
    action: str
    entity_type: str
    entity_id: str | None = None
    outcome: Literal["allowed", "denied"]
    via: Literal["ui", "assistant"]
    details: dict[str, Any] = Field(default_factory=dict)
    created_at: str
    created_at_ist: str


class AuditEventListResponse(BaseModel):
    items: list[AuditEventResponse]
    total: int
    page: int
    page_size: int


class DocumentSummaryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    slug: str
    filename: str
    title: str


class DocumentChunkResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    chunk_index: int
    heading: str
    content: str


class DocumentDetailResponse(BaseModel):
    slug: str
    filename: str
    title: str
    is_security_test: bool
    chunks: list[DocumentChunkResponse]
