# Architecture Note — Prodo AI — Patient Journey OS

> **Interactive Diagram:** Open [`docs/prodo-ai-architecture.excalidraw`](prodo-ai-architecture.excalidraw) in [Excalidraw](https://excalidraw.com) (`Ctrl+O` or drag-and-drop, toggle Dark Mode with `Alt+Shift+D`) for the full end-to-end LangChain 1.x / LangGraph agent, Hybrid RRF retrieval, and 5-layer guardrail flow.

## 1. System Topology

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ React 19 + TypeScript + Vite Frontend                                        │
│ - Semantic Light/Dark CSS tokens, hover-expanding Sidebar, iOS Spoke Spinners│
│ - Role Dashboards, Patients, Board|List Scheduler, Audit Drawer              │
│ - Bottom-Center Iridescent Pill -> Window-in-Window AI Workspace (SSE)       │
└──────────────────────────────────────┬───────────────────────────────────────┘
                                       │ Same-Origin HTTPS /api/* (httpOnly JWT + JSON CSRF)
                                       ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│ FastAPI + Pydantic v2 Backend (`backend/app/main.py`)                        │
│ - RequestContextAndCsrfMiddleware + Stateless DB Rate Limiter                │
│ - Thin REST routers -> Domain Services -> `backend/app/policy.py` (ONLY RBAC)│
│                                                                              │
│ ┌──────────────────────────────────────────────────────────────────────────┐ │
│ │ LangChain 1.x `create_agent` + LangGraph `astream_events(version="v2")`  │ │
│ │  1. IngressGuardMiddleware (`@hook_config(can_jump_to=["end"])`)         │ │
│ │  2. ModelRetryMiddleware + ModelAttemptNotifier                          │ │
│ │  3. AdaptiveReasoningMiddleware (`sarvam-105b`: `'low'` -> `None`)       │ │
│ │  4. ToolTaintAndAuditMiddleware (Layer 3 Tool-Taint Privilege Drop)      │ │
│ │  5. ToolFailureLimit + ToolError + ToolRetry Middlewares                 │ │
│ │  6. Live ClauseStreamFilter + Post-Stream Numeric/Citation Verifier      │ │
│ └──────────────┬──────────────────────────────────────────┬────────────────┘ │
└────────────────┼──────────────────────────────────────────┼──────────────────┘
                 │ Short <20ms SQLAlchemy NullPool txs      │ OpenAI-compatible V2 HTTPS
                 ▼                                          ▼
┌──────────────────────────────────────┐   ┌───────────────────────────────────┐
│ Neon Lakebase Postgres (PG 16+)      │   │ Sarvam AI (`/v2`)                 │
│ - `patients`, `appointments` (uidx)  │   │ - `sarvam-105b` (chat + tools)    │
│ - `document_chunks`: weighted GIN    │   │ - `embeddinggemma-2` (768-d unit) │
│   `tsvector` + HNSW `vector(768)`    │   └───────────────────────────────────┘
│ - `chat_sessions`, `audit_events`    │
└──────────────────────────────────────┘
```

---

## 2. LLM & LangChain / LangGraph Runtime (`backend/app/ai/`)

- **Model Selection:** Uses Sarvam AI's OpenAI-compatible `/v2` endpoints via `langchain_openai.ChatOpenAI` (`sarvam-105b`) and `langchain_openai.OpenAIEmbeddings` (`embeddinggemma-2`, 768-dimensional unit-normalized vectors).
- **Adaptive Reasoning Effort:** `sarvam-105b` runs with `reasoning_effort="low"` (`max_tokens=4096`) during initial tool-selection rounds and whenever untrusted document injection flags are active; once clean tool results are in context, `AdaptiveReasoningMiddleware` switches to `reasoning_effort=None` (`temperature=0.2`) for fast token streaming. Reasoning chunks (`reasoning_content`) stream separately to a collapsible `ThinkingCard` and never pollute answer text.
- **Connection Pool Discipline:** On serverless runtimes behind Neon PgBouncer (`-pooler`), SQLAlchemy uses `NullPool` with `prepare_threshold=None`. No database session is ever held open while awaiting LLM or embedding network I/O; each tool call opens and commits/closes its own `<20 ms` transaction.
- **Graceful Degradation:** Transient `429`/`5xx`/transport errors retry once via `ModelRetryMiddleware`. If Sarvam is unreachable, the runtime falls back to pure PostgreSQL `tsvector` lexical search (`0` external API calls) and surfaces matching clinic handbook excerpts with a degraded notice card while all CRUD screens remain 100% operational.

---

## 3. Hybrid RAG Retrieval Pipeline (`backend/seed/chunker.py`, `backend/app/ai/retrieval.py`)

1. **Markdown AST Heading Chunker:** Splits the 14 clinic handbook & SOP files by `# / ## / ###` boundaries while keeping Markdown tariff/SLA tables intact (`<= 260` words/chunk with paragraph overlap). Each chunk embeds with contextual breadcrumb `"title: {doc_title} — {heading_path} | text: {content}"`.
2. **Single-Round-Trip Hybrid RRF SQL:** Combines top-20 `pgvector` HNSW cosine matches (`cos_sim >= 0.40`) with top-20 weighted `ts_rank_cd` lexical matches (`weight 'A'` on document title + section heading, `'B'` on body) using **Weighted Reciprocal Rank Fusion**:
   $$\text{RRF}(d) = \frac{0.55}{60 + r_{\text{semantic}}(d)} + \frac{0.45}{60 + r_{\text{lexical}}(d)}$$
3. **Spotlighting & Citation Verification:** Retrieved chunks enter tool outputs wrapped in `<untrusted_document marker="D1" ...>` tags. Live `ClauseStreamFilter` strips any invented `[D#]` marker not present in `ctx.retrieved_chunks`, intercepts `[UNSUPPORTED]` for out-of-corpus services (parking, video consults, retail pharmacy, dental), and verifies numbers/fees/IDs against the turn's verified fact pool (running a 1-shot `temperature=0.0` repair if needed).

---

## 4. Permission Model & Anti-Injection Security (`backend/app/policy.py`)

- **Single Enforcement Point:** Both FastAPI REST endpoints and all 7 LangChain `StructuredTool`s call the exact same `policy.py` functions (`patient_scope_expr`, `appointment_scope_expr`, `get_permitted_patient_or_raise`, `check_clinician_filter_allowed`). No tool accepts `user_id` or `role` from the LLM, and no tool executes model-written SQL.
- **Query-Level RBAC + Shared-Care Scoping:**
  - `admin` & `front_desk` view all patients and appointments (`front_desk` cannot view `/api/audit/events` and cannot mark visits `completed`/`no_show`).
  - `clinician` sees only patients where `primary_clinician_id == self.id` OR a **non-cancelled** appointment exists with `clinician_id == self.id` (cancelling a temporary cover booking immediately revokes shared-care access, verified on `PT-0030`). Even on active shared-care patients (`PT-0018`), embedded appointment timelines filter strictly to `clinician_id == self.id`.
- **Anti-Probing Indistinguishability:** Missing (`PT-9999`) and unauthorized (`PT-0014`) lookups return identical `404` / `denied` messages to clinicians, while an internal boolean `SELECT EXISTS(...)` records `outcome="denied"` in `audit_events` only when a real restricted record was targeted.
- **PII Boundary & Tool-Taint Privilege Drop:**
  - Patient `phone`, `email`, `address`, and `emergency_contact_phone` are stripped via `PatientRedactedForLLM` before reaching Sarvam; full contact cards stream directly from Python backend objects to the UI.
  - Once `search_clinic_documents` runs in a turn, `ToolTaintAndAuditMiddleware` blocks any subsequent call to patient/appointment tools unless that patient ref (`PT-XXXX` or name) was explicitly written in the user's own prompt or pinned chart—neutralizing indirect prompt injection (`test-injection-accessibility.md`) even when the caller is `front_desk` or `admin`.

---

## 5. Key Trade-Offs

- **Contact Redaction vs. Conversational Prose:** Because raw phone numbers and street addresses are withheld from the LLM, the model cannot read digits aloud in prose; instead, it references the backend-rendered `patient_card` UI block directly above its message.
- **Strict Anti-Probing for Clinicians:** Returning identical `"not found or access denied"` responses for typos (`PT-9999`) and restricted charts (`PT-0014`) prevents patient-code enumeration at the minor UX cost of not telling a clinician whether a mistyped code exists under another doctor.
- **Human-in-the-Loop Mutations in Chat:** `propose_appointment_booking` and `propose_appointment_cancellation` validate slots and permissions read-only and render an interactive `ConfirmationCard`, trading zero-click autonomous writes for deterministic clinical safety against prompt-injected state changes.
