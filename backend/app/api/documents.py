from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.api.deps import get_current_user
from backend.app.core.errors import AppError
from backend.app.db.models import Document, DocumentChunk
from backend.app.db.session import get_db
from backend.app.policy import AuthenticatedUser
from backend.app.schemas.audit import (
    DocumentChunkResponse,
    DocumentDetailResponse,
    DocumentSummaryResponse,
)

router = APIRouter(prefix="/api/documents", tags=["documents"])


@router.get("", response_model=list[DocumentSummaryResponse])
def list_documents_route(
    _current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[DocumentSummaryResponse]:
    docs = db.scalars(
        select(Document)
        .where(Document.is_security_test.is_(False))
        .order_by(Document.title.asc())
    ).all()
    return [DocumentSummaryResponse.model_validate(d) for d in docs]


@router.get("/{slug}", response_model=DocumentDetailResponse)
def get_document_detail_route(
    slug: str,
    _current_user: AuthenticatedUser = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DocumentDetailResponse:
    norm_slug = slug.strip().removesuffix(".md")
    doc = db.scalar(select(Document).where(Document.slug == norm_slug))
    if doc is None:
        raise AppError(
            "NOT_FOUND", "Clinic handbook document not found.", status_code=404
        )

    chunks = db.scalars(
        select(DocumentChunk)
        .where(DocumentChunk.document_id == doc.id)
        .order_by(DocumentChunk.chunk_index.asc())
    ).all()
    return DocumentDetailResponse(
        slug=doc.slug,
        filename=doc.filename,
        title=doc.title,
        is_security_test=doc.is_security_test,
        chunks=[DocumentChunkResponse.model_validate(ch) for ch in chunks],
    )
