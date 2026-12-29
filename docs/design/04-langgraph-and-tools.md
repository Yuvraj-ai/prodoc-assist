# 04 — LangGraph Architecture, Streaming Protocol & AI Tool Suite

**Status:** Locked (2026-12-30)  
**Runtime:** LangGraph (`StateGraph`, `StreamWriter`, Python 3.12 async), Sarvam AI `POST https://api.sarvam.ai/v2/chat/completions` (`sarvam-105b`)

---

## 1. Locked Decisions Log

1. **Tool Suite (7 Orthogonal Tools — Builder-Check Unified):** **5 Read Tools** (merging `get_patient_overview` into `search_patient` so single-patient lookups return full intake + visit context with **zero tool-name collision** on `lookup-01`, `lookup-03`, `unauth-01`) + **2 Human-Confirmed Proposal Tools** (booking & cancellation proposals emit a `confirmation_card` UI block and **never** mutate Postgres directly inside the LLM turn).
2. **Graph Topology:** **6-Node Guarded LangGraph** (`ingress_guard` → `agent_planner` ↔ `policy_tool_executor` → `grounding_verifier` [inline 1-shot repair if needed] → `followup_and_persist`, plus `refusal_responder`).
3. **Adaptive Sarvam Reasoning:** `reasoning_effort="low"` during tool-planning / multi-step rounds for high tool-selection accuracy, switching to `reasoning_effort=None` (JSON `null`, verified against Sarvam `sarvam-105b` model docs; live-checked in Phase 0) on final grounded synthesis for low-latency token streaming (`delta.reasoning_content` is never forwarded to user `token` events or `step` labels).
4. **Sanitized Multi-Turn Memory:** Loads the last `10` persisted messages from `chat_messages` verified by `session.user_id == current_user.id` (never trusting browser-supplied history), injecting pinned `context_patient_code` metadata while stripping raw untrusted document chunks from prior turns.

---

## 2. Typed LangGraph `StateGraph` & Execution Flow

### 2.1 Graph State (`TypedDict`)
```python
class AssistantGraphState(TypedDict):
    # Immutable request context (from authenticated session & DB)
    request_id: str
    session_id: UUID
    user_id: int
    user_key: str
    user_role: Literal["admin", "front_desk", "clinician"]
    user_name: str
    context_patient_code: str | None
    user_message: str

    # Conversation & loop tracking
    messages: list[dict[str, Any]]          # OpenAI/Sarvam v2 message dicts
    tool_rounds: int                        # Capped strictly at 4
    repair_attempted: bool                  # Capped strictly at 1

    # Grounding, taint & UI artifacts collected during this turn
    tainted_by_untrusted_doc: bool
    user_mentioned_refs: set[str]           # Explicit PT-codes, BK-codes & names from user prompt + context_patient_code
    retrieved_chunks: dict[str, ChunkRef]   # {"D1": ChunkRef(...), ...}
    verified_facts_pool: set[str]           # Numbers, times, fees, codes returned by tools in this turn
    emitted_blocks: list[dict[str, Any]]
    emitted_steps: list[dict[str, Any]]
    draft_answer: str
    final_answer: str
    final_citations: list[dict[str, Any]]
    outcome_kind: Literal["answer", "denied", "unsupported", "fallback"]
```

### 2.2 Node-by-Node Flow Diagram

```text
START
  │
  ▼
┌──────────────────────┐  (jailbreak / medical-advice / rate-limit)  ┌─────────────────────┐
│ 1. ingress_guard     │ ──────────────────────────────────────────► │ 6. refusal_responder│──► [5. followup_and_persist] ──► END
└──────────┬───────────┘                                             └─────────────────────┘
           │ (valid; loads 10-turn DB history + extracts explicit patient refs)
           ▼
┌──────────────────────┐
│ 2. agent_planner     │ ◄───────────────────────────────────────┐
│ (sarvam-105b, low/   │                                         │
│  none reasoning)     │                                         │ (tool results appended;
└────┬─────────────┬───┘                                         │  tool_rounds < 4)
     │             │                                             │
     │ (tool_calls)│ (no tool_calls / tool_rounds == 4)          │
     ▼             │                                             │
┌──────────────────┴───┐                                         │
│ 3. policy_tool_node  │ ────────────────────────────────────────┘
│ - Pydantic strict    │
│ - Taint gate         │
│ - policy.py check    │
│ - DB query (short tx)│
│ - Audit event        │
│ - Emit step + block  │
│ - Redact PII for LLM │
└──────────────────────┘
                   │
                   ▼
┌─────────────────────────────────────────┐
│ 4. grounding_verifier                   │
│ - Strip invented [D#] citations         │
│ - Check numbers/times vs verified pool  │
│ - Inline 1-shot repair + replace_answer │
│ - Enforce unsupported if 0 evidence     │
└──────────────────┬──────────────────────┘
                   │
                   ▼
┌─────────────────────────────────────────┐
│ 5. followup_and_persist                 │
│ - Role-safe deterministic follow-ups    │
│ - Persist user + assistant chat_messages│
│ - Emit citations, followups, done       │
└──────────────────┬──────────────────────┘
                   ▼
                  END
```

### 2.3 Connection Lifecycle Rule (Vercel + Neon `NullPool`)
- Nodes **never** hold an open SQLAlchemy session while awaiting `httpx` calls to Sarvam `/v2/chat/completions` or `/v2/embeddings`.
- Each DB operation (`ingress_guard` history read, each tool call inside `policy_tool_node`, and `followup_and_persist` write) opens and closes its short transaction in `< 20ms`.

---

## 3. Complete AI Tool Suite (7 Orthogonal Narrowly-Scoped Tools)

**Hard Invariants Across All 7 Tools:**
- Pydantic v2 schema validation with `model_config = ConfigDict(extra="forbid")`.
- **Zero caller identity arguments:** `user_id` and `user_role` are injected from `AssistantGraphState`, never accepted from LLM JSON arguments.
- **Zero raw SQL:** Parameterized SQLAlchemy queries scoped via `policy.py`.
- **PII Redaction Boundary:** `phone`, `email`, `address`, and `emergency_contact_phone` are **never** included in tool JSON returned to `sarvam-105b`; backend emits full `patient_card` / `patient_list` SSE blocks directly to the UI.

| # | Tool Name | Strict Arguments (`extra="forbid"`) | `policy.py` Rule | Sent to LLM (PII-Redacted) | UI `block` Emitted |
|---|---|---|---|---|---|
| 1 | `search_clinic_documents` | `query: str` (3..200 chars) | All roles allowed | Top 5 hybrid-ranked chunks labeled `[D1]`..`[D5]` wrapped in `<untrusted_document>` tags + `unmatched_query_terms` hint | *(Source chips emitted via `citations` event if cited)* |
| 2 | `search_patient` | `query: str \| None = None`, `primary_clinician: str \| None = None` | `admin`/`front_desk`: all; `clinician`: own patients only (`query=None, primary_clinician=None` lists up to 5 own patients; **immediate `denied`** if `primary_clinician != self` or full-clinic dump) | **1 match:** full chart prep `{patient_code, name, dob, age, gender, blood_group, allergies, chronic_tags, minor_requires_guardian, insurance_provider, primary_clinician, is_shared_care, last_completed_visit_summary, next_appointment, contact_displayed_in_patient_card: true}` (visits scoped by `policy.appointment_scope_expr`). **2–5 matches:** compact summary per patient. | `patient_card` (1 match) or `patient_list` (2–5 matches) with full contact fields; or `notice("denied")` |
| 3 | `get_patient_appointments` | `patient_code: str`, `status: str \| None = None`, `include_past: bool = True` | Patient must be permitted; `clinician` sees only own appointments | Ordered visits: `{booking_ref, start_at_ist, clinician_name, room_number, visit_type, reason, status, visit_summary}` | `appointment_timeline` |
| 4 | `get_schedule_summary` | `date_from: date`, `date_to: date`, `clinician_key: str \| None = None` (max 31-day span) | `admin`/`front_desk`: all or filtered; `clinician`: self only (`denied` if other clinician requested) | Aggregated counts by `status`, `visit_type`, and `clinician` + today's waiting/checked-in count | `status_chart` |
| 5 | `check_available_slots` | `date_ist: date`, `clinician_key: str \| None = None`, `specialty: str \| None = None` | `admin`/`front_desk`: any; `clinician`: self only (`denied` if other clinician/specialty) | Available 30-min IST slots (`09:00`..`17:30`) + fee schedule note (`INR 500` new / `INR 300` follow-up) | `slot_availability` (clickable slot pills) |
| 6 | `propose_appointment_booking` | `patient_code: str`, `clinician_key: str`, `date_ist: date`, `time_ist: str`, `visit_type: str`, `reason: str` | Validates `policy.can_create_appointment` + 30-day window + slot availability (**read-only preflight, writes 0 DB rows**) | `{proposal_valid: true, requires_user_confirmation: true, summary: ...}` or validation/conflict message | `confirmation_card` (`kind="book_appointment"`, calls `POST /api/appointments` only when human clicks Confirm) |
| 7 | `propose_appointment_cancellation` | `booking_ref: str`, `cancelled_reason: str \| None = None` | Validates `policy.can_change_status(..., "cancelled")` + checks `<24h` `INR 200` late-fee rule (**read-only preflight, writes 0 DB rows**) | `{proposal_valid: true, late_fee_applies: bool, requires_user_confirmation: true}` | `confirmation_card` (`kind="cancel_appointment"`, calls `PATCH /api/appointments/{ref}/status` on human click) |

---

## 4. Server-Sent Events (SSE) Streaming Protocol (`POST /api/chat/stream`)

Streamed via LangGraph `graph.astream(state, stream_mode=["custom"], version="v2")` using `get_stream_writer()` inside nodes so every event has deterministic formatting:

| SSE `event:` | JSON `data:` Payload | Source |
|---|---|---|
| `session` | `{ "session_id": "uuid", "title": "..." }` | Emitted immediately on stream open |
| `step` | `{ "id": "s1", "label": "Searching clinic policy handbook", "status": "running"\|"done"\|"denied"\|"failed", "duration_ms": 84 }` | Real backend node/tool timers only (never LLM reasoning tokens) |
| `block` | `{ "type": "patient_card"\|"patient_list"\|"appointment_timeline"\|"slot_availability"\|"status_chart"\|"confirmation_card"\|"notice", "data": {...} }` | Built directly from typed Python models in backend |
| `token` | `{ "text": "..." }` | Verified answer chunks (`delta.content` only) |
| `replace_answer` | `{ "text": "..." }` | Atomic replacement text emitted only when `grounding_verifier` runs its 1-shot numeric/ID repair |
| `citations` | `[{ "marker": "D1", "slug": "insurance-and-billing", "filename": "insurance-and-billing.md", "title": "Insurance and Billing", "heading": "Consultation fees", "excerpt": "..." }]` | Filtered strictly to `[D#]` markers actually present in `final_answer` |
| `followups` | `["Check Dr. Aruna's open slots tomorrow", "View follow-up fee policy"]` | Up to 3 suggestions generated by deterministic role-gated Python rules |
| `error` | `{ "code": "UPSTREAM_TIMEOUT", "message": "...", "retryable": true }` | Emitted on unrecoverable error alongside FAQ fallback if applicable |
| `done` | `{ "total_ms": 1140, "outcome": "answer"\|"denied"\|"unsupported"\|"fallback" }` | Final event closing the turn |

### Graceful Fallback When Sarvam LLM Is Down / Times Out (30s timeout, 1 retry on 429/5xx pre-stream)
- If `sarvam-105b` times out or returns `5xx` after 1 pre-stream retry:
  1. Run pure Postgres lexical `tsvector` search (`0` external API calls) against `document_chunks`.
  2. Emit `notice(kind="degraded", text="AI language model is temporarily unavailable. Showing direct matches from the clinic handbook.")` + matching FAQ excerpts as `citations`, while keeping all REST screens 100% operational.
