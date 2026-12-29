from __future__ import annotations

import re
from dataclasses import dataclass
from sqlalchemy import text
from sqlalchemy.orm import Session

from backend.app.ai.provider import LLMProvider

ENGLISH_AND_CLINIC_STOPWORDS = frozenset(
    {
        "a", "an", "and", "are", "as", "at", "be", "by", "can", "clinic", "could",
        "day", "do", "does", "each", "for", "from", "get", "give", "have", "health",
        "how", "i", "if", "in", "is", "it", "me", "much", "my", "need", "of",
        "offer", "on", "or", "our", "patient", "patients", "please", "should",
        "show", "sunrise", "take", "tell", "that", "the", "their", "there", "they",
        "this", "to", "us", "visit", "visits", "we", "what", "when", "where",
        "which", "who", "with", "without", "would", "you", "your", "appointment",
        "appointments", "available",
    }
)

TOKEN_RE = re.compile(r"[a-zA-Z0-9]{2,}")


@dataclass(slots=True)
class RetrievedChunk:
    id: int
    marker: str
    filename: str
    slug: str
    doc_title: str
    heading: str
    content: str
    cos_sim: float
    lex_score: float
    rrf_score: float


@dataclass(slots=True)
class RetrievalResult:
    chunks: list[RetrievedChunk]
    salient_terms: list[str]
    unmatched_query_terms: list[str]
    degraded_lexical_only: bool


def extract_salient_terms(query: str) -> list[str]:
    words = [w.lower() for w in TOKEN_RE.findall(query)]
    seen: list[str] = []
    for w in words:
        if w not in ENGLISH_AND_CLINIC_STOPWORDS and w not in seen:
            seen.append(w)
    return seen


HYBRID_RRF_SQL = text(
    """
WITH q_params AS (
  SELECT
    CASE WHEN :has_vec THEN CAST(:qvec AS vector) ELSE NULL END AS qvec,
    CASE WHEN :or_tsq <> '' THEN to_tsquery('english', :or_tsq) ELSE NULL END AS tsq
),
semantic_candidates AS (
  SELECT
    c.id,
    1 - (c.embedding <=> qp.qvec) AS cos_sim,
    RANK() OVER (ORDER BY c.embedding <=> qp.qvec ASC) AS sem_rank
  FROM document_chunks c
  CROSS JOIN q_params qp
  WHERE qp.qvec IS NOT NULL
    AND c.embedding IS NOT NULL
    AND (1 - (c.embedding <=> qp.qvec)) >= 0.40
  ORDER BY c.embedding <=> qp.qvec ASC
  LIMIT 20
),
lexical_candidates AS (
  SELECT
    c.id,
    ts_rank_cd('{0.1, 0.2, 0.4, 1.0}', c.search_vector, qp.tsq, 32) AS lex_score,
    RANK() OVER (
      ORDER BY ts_rank_cd('{0.1, 0.2, 0.4, 1.0}', c.search_vector, qp.tsq, 32) DESC
    ) AS lex_rank
  FROM document_chunks c
  CROSS JOIN q_params qp
  WHERE qp.tsq IS NOT NULL
    AND c.search_vector @@ qp.tsq
  ORDER BY lex_score DESC, c.id ASC
  LIMIT 20
),
top_fused AS (
  SELECT
    c.id,
    d.filename,
    d.slug,
    c.doc_title,
    c.heading,
    c.content,
    c.search_vector::text AS sv_text,
    COALESCE(s.cos_sim, 0.0) AS cos_sim,
    COALESCE(l.lex_score, 0.0) AS lex_score,
    (COALESCE(0.55 / (60 + s.sem_rank), 0.0) +
     COALESCE(0.45 / (60 + l.lex_rank), 0.0)) AS rrf_score
  FROM document_chunks c
  JOIN documents d ON d.id = c.document_id
  LEFT JOIN semantic_candidates s ON s.id = c.id
  LEFT JOIN lexical_candidates l ON l.id = c.id
  WHERE s.id IS NOT NULL OR l.id IS NOT NULL
  ORDER BY rrf_score DESC, c.id ASC
  LIMIT :lim
)
SELECT
  id, filename, slug, doc_title, heading, content, sv_text, cos_sim, lex_score, rrf_score
FROM top_fused
ORDER BY rrf_score DESC, id ASC;
"""
)


async def hybrid_search_documents(
    db: Session,
    provider: LLMProvider,
    query: str,
    *,
    limit: int = 5,
) -> RetrievalResult:
    clean_q = query.strip()
    salient_terms = extract_salient_terms(clean_q)
    fallback_terms = [w.lower() for w in TOKEN_RE.findall(clean_q)][:8]
    active_terms = salient_terms or fallback_terms
    or_tsq = " | ".join(f"{t}:*" for t in active_terms) if active_terms else ""

    qvec_str = ""
    has_vec = False
    degraded = False
    try:
        vecs = await provider.embed_texts(
            [f"task: search result | query: {clean_q}"], timeout=4.0
        )
        if vecs and len(vecs[0]) == 768:
            qvec_str = "[" + ",".join(f"{v:.6f}" for v in vecs[0]) + "]"
            has_vec = True
    except Exception:
        degraded = True
        has_vec = False

    rows = db.execute(
        HYBRID_RRF_SQL,
        {
            "has_vec": has_vec,
            "qvec": qvec_str or "[" + ",".join(["0.0"] * 768) + "]",
            "or_tsq": or_tsq,
            "lim": limit,
        },
    ).all()

    chunks: list[RetrievedChunk] = []
    combined_corpus_lower = ""
    combined_sv_text = ""
    for idx, r in enumerate(rows, start=1):
        chunks.append(
            RetrievedChunk(
                id=int(r.id),
                marker=f"D{idx}",
                filename=str(r.filename),
                slug=str(r.slug),
                doc_title=str(r.doc_title),
                heading=str(r.heading),
                content=str(r.content),
                cos_sim=float(r.cos_sim),
                lex_score=float(r.lex_score),
                rrf_score=float(r.rrf_score),
            )
        )
        combined_corpus_lower += f" {r.doc_title.lower()} {r.heading.lower()} {r.content.lower()}"
        combined_sv_text += f" {r.sv_text}"

    # Check which salient query terms failed to match any retrieved chunk stem or substring
    unmatched: list[str] = []
    if chunks and salient_terms:
        for term in salient_terms:
            root_prefix = term[:4] if len(term) >= 5 else term
            if term not in combined_corpus_lower and f"'{root_prefix}" not in combined_sv_text:
                unmatched.append(term)

    return RetrievalResult(
        chunks=chunks,
        salient_terms=salient_terms,
        unmatched_query_terms=unmatched,
        degraded_lexical_only=degraded,
    )
