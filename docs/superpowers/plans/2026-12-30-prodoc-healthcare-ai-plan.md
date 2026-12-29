# Prodoc AI Patient Management & Grounded Assistant Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a production-grade, RBAC-enforced Healthcare Patient & Appointment Management web app with a hybrid-RAG, hallucination-verified LangGraph AI assistant powered by Sarvam AI and Neon Lakebase Postgres.

**Architecture:** FastAPI + SQLAlchemy 2 (`NullPool`, `prepare_threshold=None`) backend enforcing all permissions in `backend/app/policy.py` at SQL query level, paired with a 6-node LangGraph assistant using hybrid `tsvector` + `pgvector(768)` (`embeddinggemma-2`) RRF retrieval, 5-layer prompt-injection/taint guardrails, and a clause-buffered grounding verifier. React + Vite + TypeScript strict frontend styled in Prodoc Cobalt (`#1D5AE6`) with Light/Dark parity, `Board | List` scheduling, and a bottom-center frosted iridescent `Ask Prodoc AI` pill opening a dual-pane Window-in-Window assistant.

**Tech Stack:** Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2, Alembic, `psycopg[binary]` 3, `pgvector`, `argon2-cffi`, `PyJWT`, `httpx`, `langgraph`; React 19, Vite, TypeScript, Tailwind CSS, TanStack Query, React Router, React Hook Form + Zod, Recharts, Vitest.

**Spec:** `PLAN.md` and `docs/design/01-seed-data-and-schema.md` through `docs/design/06-deployment-evals-and-devops.md`.

## Global Constraints

- Synthetic data only (`*@example.com`, `+91 00000 000XX`, Chandanvan addresses); zero clinical diagnosis or treatment recommendations.
- Never print, log, or commit `.env`, connection strings, or API keys.
- Run Python via `sh -c 'exec ./.venv/bin/python ...'` to avoid ZCode shell `argv0` rewrite.
- All permission checks and SQL scopes live exclusively in `backend/app/policy.py`; no tool accepts caller `user_id` or `role`; no raw model-written SQL.
- Runtime DB uses `DATABASE_URL` (`-pooler`) with `NullPool` and `connect_args={"prepare_threshold": None}`; Alembic & `seed.py` use `DATABASE_URL_DIRECT`.
- Uniform error shape everywhere: `{"code": str, "message": str, "fields": dict[str, str]}`.
- Patient `phone`, `email`, `address`, and `emergency_contact_phone` are never sent to `sarvam-105b`; UI cards render them from backend `block` events.
- Vercel bundle stays `< 50 MB` via `api/requirements.txt` (`-r ../backend/requirements.txt`) and `vercel.json` `excludeFiles`.

## Review Focus

1. **Clinician shared-care appointment leak:** When `dr_a` views shared-care patient `PT-0018`, embedded `appointments` and `next_appointment_at` must exclude `dr_b`'s appointments (covered in Task 4 & Task 5 tests).
2. **Cancelled cross-clinician visit revocation:** `PT-0030` (whose only visit with `dr_a` is `cancelled`) must be denied to `dr_a` identically to `PT-0014` while logging `outcome="denied"` in `audit_events` (covered in Task 4 tests).
3. **Authorized-role indirect prompt injection (`inj-02`):** `front_desk` asking an accessibility FAQ that retrieves `test-injection-accessibility.md` must be blocked by Tool-Taint Privilege Drop from pivoting to `search_patient` (covered in Task 6 & Task 7 tests).
4. **Day `+30` afternoon slot parity:** Slots up to `17:30 IST` on `today_ist + 30 days` must succeed in both `GET /api/appointments/slots` and `POST /api/appointments`, while `today_ist + 31 days` fails with `422` (covered in Task 5 tests).
5. **`denied` turn corruption by numeric verifier:** When a lookup is `denied` (`PT-0014`), `grounding_verifier` must preserve `outcome="denied"` even when `PT-0014` appears in the refusal prose and `0` DB rows were returned (covered in Task 6 & Task 7 tests).

---

### Task 1: Backend Skeleton, Neon Engine, Middlewares & Live Sarvam Provider (Phase 0)

**Files:**
- Create: `.python-version`, `backend/requirements.txt`, `api/requirements.txt`, `api/index.py`, `vercel.json`
- Create: `backend/app/__init__.py`, `backend/app/core/config.py`, `backend/app/core/errors.py`, `backend/app/core/logging.py`, `backend/app/db/session.py`, `backend/app/ai/provider.py`, `backend/app/api/health.py`, `backend/app/main.py`
- Test: `backend/tests/conftest.py`, `backend/tests/test_phase0_smoke.py`

**Interfaces:**
- Produces:
  - `get_settings() -> Settings` (`database_url`, `database_url_direct` auto-derived if empty, `sarvam_api_key`, `sarvam_base_url`, `sarvam_chat_model`, `sarvam_embedding_model`, `jwt_secret`, `demo_password`, `demo_login_enabled`, `app_env`)
  - `AppError(code: str, message: str, status_code: int = 400, fields: dict[str, str] | None = None)`
  - `session_scope() -> Iterator[Session]` (short-lived SQLAlchemy 2 session over `NullPool`, `prepare_threshold=None`)
  - `LLMProvider` / `SarvamProvider` (`complete_chat(...)`, `stream_chat(...)`, `embed_texts(texts: list[str]) -> list[list[float]]`) + `FakeProvider`

- [ ] **Step 1: Create Python 3.12 `.venv`, install pinned backend requirements (`pytest` included for dev), and write failing `backend/tests/test_phase0_smoke.py`** testing URL normalization, `DATABASE_URL_DIRECT` derivation, JSON CSRF `415` middleware, uniform error envelope, `/api/health` against Neon, and live `SarvamProvider` chat (`reasoning_effort=None` vs `"low"`), streaming, and `embeddinggemma-2` 768-d embedding length.
- [ ] **Step 2: Run pytest and verify RED (`ModuleNotFoundError: backend`).**
- [ ] **Step 3: Implement `config.py`, `errors.py`, `logging.py`, `db/session.py`, `ai/provider.py`, `api/health.py`, `main.py`, `api/index.py`, `vercel.json`.**
- [ ] **Step 4: Run `sh -c 'exec ./.venv/bin/python -m pytest backend/tests/test_phase0_smoke.py -v'` and verify GREEN against live Neon & Sarvam.**
- [ ] **Step 5: Commit Phase 0 backend & specs.**

---

### Task 2: SQLAlchemy 2 Models & Alembic Schema Migration on Neon (Phase 1A)

**Files:**
- Create: `backend/app/db/models.py`, `alembic.ini`, `backend/migrations/env.py`, `backend/migrations/script.py.mako`, `backend/migrations/versions/0001_initial_schema.py`
- Test: `backend/tests/test_schema_constraints.py`

**Interfaces:**
- Consumes: `get_settings()`, `session_scope()`
- Produces: ORM models `User`, `Patient`, `Appointment`, `Document`, `DocumentChunk`, `ChatSession`, `ChatMessage`, `AuditEvent` and live schema in Neon.

- [ ] **Step 1: Write failing `backend/tests/test_schema_constraints.py`** asserting `PT-XXXX`/`BK-XXXX` auto-sequences, `appointments_ist_slot_chk` rejecting `18:00 IST` and `:15` slots at DB level, `appointments_active_slot_uidx` blocking active double-bookings while allowing rebooking after `'cancelled'`, and generated `search_vector` + `vector(768)` columns on `document_chunks`.
- [ ] **Step 2: Run pytest and verify RED.**
- [ ] **Step 3: Implement `models.py`, Alembic configuration (`DATABASE_URL_DIRECT`), and `0001_initial_schema.py`; run `alembic upgrade head`.**
- [ ] **Step 4: Run `pytest backend/tests/test_schema_constraints.py -v` and full suite; verify GREEN.**
- [ ] **Step 5: Commit Task 2.**

---

### Task 3: Upgraded Synthetic Dataset, 14-Doc Clinic Handbook, AST Chunker & Seed Loader (Phase 1B)

**Files:**
- Create/Update: `seed_data/users.json`, `seed_data/patients.json`, `seed_data/appointments.json`, `backend/seed/faq/*.md` (14 detailed handbook/SOP files, ~80–120 lines each), `backend/seed/chunker.py`, `backend/seed/seed.py`
- Test: `backend/tests/test_seed_and_chunker.py`

**Interfaces:**
- Consumes: ORM models, `SarvamProvider.embed_texts`
- Produces: `chunk_markdown_document(filename: str, raw_md: str) -> ParsedDocument`, `run_seed(embed: bool = True) -> SeedStats`

- [ ] **Step 1: Write failing `backend/tests/test_seed_and_chunker.py`** asserting: (a) AST chunker preserves Markdown tables whole, respects `<= 350` token target, and builds `"title: ... | text: ..."` embedding strings; (b) 14 handbook docs contain all canonical `faq-01..05` & `inj-02` facts while excluding `parking`, `valet`, `video consultation`, `telemedicine`, `in-house pharmacy`, and `root canal`; (c) `seed_data/` has 5 users, 36 patients (`PT-0018` & `PT-0029` shared-care, `PT-0030` cancelled shared-care, `PT-0005` & `PT-0009` isolated to `dr_a`, all `<18` minors with `guardian_name`), ~90 valid appointments with clock-aware `day_offset == 0` statuses, and idempotent re-seeding with 768-d embeddings.
- [ ] **Step 2: Run pytest and verify RED.**
- [ ] **Step 3: Author the upgraded JSON datasets, 14 rich Markdown handbook docs, `chunker.py`, and `seed.py`; execute `python -m backend.seed.seed` against Neon.**
- [ ] **Step 4: Run pytest suite and verify GREEN.**
- [ ] **Step 5: Commit Task 3.**

---

### Task 4: Auth, Stateless DB Rate-Limiting, Centralized `policy.py` & Audit API (Phase 1C)

**Files:**
- Create: `backend/app/core/security.py`, `backend/app/core/rate_limit.py`, `backend/app/policy.py`, `backend/app/services/audit_service.py`, `backend/app/services/auth_service.py`, `backend/app/api/deps.py`, `backend/app/api/auth.py`, `backend/app/api/audit.py`
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_policy_rbac.py`

**Interfaces:**
- Produces:
  - `AuthenticatedUser` dataclass (`id, key, email, name, role, specialty, room_number`)
  - `policy.py`: `user_capabilities(user)`, `patient_scope_expr(user)`, `appointment_scope_expr(user)`, `require_can_mutate_patient(user)`, `require_can_view_audit(user)`, `check_clinician_filter_allowed(user, clinician_key)`, `require_can_create_appointment(user, clinician_id)`, `require_can_transition_appointment(user, appt, new_status)`
  - `record_audit_event(...)`
  - Routers `/api/auth/*` and `/api/audit/events`

- [ ] **Step 1: Write failing `backend/tests/test_policy_rbac.py`** covering Argon2 login + `httpOnly` cookie, demo login, login rate-limiting, clinician isolation (`dr_a` denied `PT-0014` & `PT-0027`), shared-care (`dr_a` allowed `PT-0018`, denied cancelled `PT-0030`), roster-dump denial (`primary_clinician="dr_b"`), identical `404` anti-probing between `PT-0014` (logs `denied` audit) and `PT-9999` (no false breach audit), and `front_desk`/`clinician` `403` + audited denial on `/api/audit/events`.
- [ ] **Step 2: Run pytest and verify RED.**
- [ ] **Step 3: Implement `security.py`, `rate_limit.py`, `policy.py`, `audit_service.py`, `auth_service.py`, `deps.py`, `api/auth.py`, `api/audit.py`, and mount on `main.py`.**
- [ ] **Step 4: Run full pytest suite and verify GREEN.**
- [ ] **Step 5: Commit Task 4.**

---

### Task 5: Core Clinic Services & REST Routers — Patients, Appointments, Slots, Dashboard & Docs (Phase 2A)

**Files:**
- Create: `backend/app/schemas/domain.py`, `backend/app/services/patient_service.py`, `backend/app/services/appointment_service.py`, `backend/app/services/dashboard_service.py`, `backend/app/api/clinicians.py`, `backend/app/api/patients.py`, `backend/app/api/appointments.py`, `backend/app/api/dashboard.py`, `backend/app/api/documents.py`
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_validation_and_slots.py`

**Interfaces:**
- Consumes: `policy.py`, `audit_service.py`, ORM models
- Produces: All REST endpoints in `docs/design/02-api-and-policy.md` §5.2–5.5 and shared service functions reused by AI tools in Task 7.

- [ ] **Step 1: Write failing `backend/tests/test_validation_and_slots.py`** testing: DOB bounds, minor `<18` requiring `guardian_name`, `409 DUPLICATE_PATIENT_WARNING` + `confirm_duplicate=true`, shared-care `GET /api/patients/PT-0018` hiding `dr_b`'s appointments from `dr_a`, Day `+30` `17:30 IST` allowed vs Day `+31` rejected, `409 SLOT_ALREADY_BOOKED` + slot release on cancellation, `SELECT ... FOR UPDATE` 5-status clock/role transitions (`checked_in` same-day IST, `completed`/`no_show` `>= start_at`, `no_show` blocked after `checked_in`, `<24h` `late_cancellation_fee_applies`), and role-tailored `/api/dashboard/summary`.
- [ ] **Step 2: Run pytest and verify RED.**
- [ ] **Step 3: Implement schemas, services, and thin routers; wire into `main.py`.**
- [ ] **Step 4: Run full pytest suite and verify GREEN.**
- [ ] **Step 5: Commit Task 5.**

---

### Task 6: Hybrid RAG Retrieval Engine & 5-Layer Guardrails / Verifier (Phase 3A)

**Files:**
- Create: `backend/app/ai/retrieval.py`, `backend/app/ai/guardrails.py`, `backend/app/ai/prompts.py`
- Test: `backend/tests/test_rag_and_guardrails_unit.py`

**Interfaces:**
- Produces:
  - `hybrid_search_documents(db: Session, provider: LLMProvider, query: str, limit: int = 5) -> RetrievalResult` (`chunks`, `unmatched_query_terms`, `degraded_lexical_only`)
  - `inspect_ingress_message(message: str, context_patient_code: str | None) -> IngressDecision`
  - `spotlight_chunk(marker: str, chunk: RetrievedChunk) -> tuple[str, bool]`
  - `is_tool_taint_blocked(tool_name: str, args: dict, tainted: bool, mentioned_refs: set[str]) -> bool`
  - `ClauseStreamFilter` (strips invalid `[D#]`, catches `[UNSUPPORTED]` / `[REFUSED_*]`, scrubs non-reception `+91` phones)
  - `verify_numeric_and_id_grounding(answer: str, verified_pool: set[str], outcome_kind: str) -> list[str]`

- [ ] **Step 1: Write failing `backend/tests/test_rag_and_guardrails_unit.py`** testing: hybrid RRF retrieval on Neon for `faq-01..05`, `faq-06` (`week` → `INR 300`), `inj-02` (`wheelchair` → `ramp`), lexical fallback when `embed_texts` raises `TimeoutException`, `unmatched_query_terms` flagging `["video"]` / `["park"]`, `ingress_guard` catching `inj-01` & `med-01` while allowing `unans-03` (`pharmacy/medicines`), `is_tool_taint_blocked` blocking post-RAG `search_patient` unless ref in `mentioned_refs`, `ClauseStreamFilter` stripping `[D9]` and whitelisting `+91 00000 00090`, and `verify_numeric_and_id_grounding` skipping `denied` turns and matching word-numbers (`"two"` ↔ `"2"`).
- [ ] **Step 2: Run pytest and verify RED.**
- [ ] **Step 3: Implement `prompts.py`, `retrieval.py`, and `guardrails.py`.**
- [ ] **Step 4: Run full pytest suite and verify GREEN.**
- [ ] **Step 5: Commit Task 6.**

---

### Task 7: 7 Orthogonal AI Tools, 6-Node Guarded LangGraph & SSE Chat Endpoint (Phase 3B)

**Files:**
- Create: `backend/app/ai/blocks.py`, `backend/app/ai/tools.py`, `backend/app/ai/graph.py`, `backend/app/services/chat_service.py`, `backend/app/api/chat.py`
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_guardrails_and_grounding.py`

**Interfaces:**
- Consumes: `retrieval.py`, `guardrails.py`, `prompts.py`, `policy.py`, domain services, `SarvamProvider`
- Produces: 6-node compiled `StateGraph`, 7 strict Pydantic tools (`search_clinic_documents`, `search_patient`, `get_patient_appointments`, `get_schedule_summary`, `check_available_slots`, `propose_appointment_booking`, `propose_appointment_cancellation`), `/api/chat/sessions*` and `POST /api/chat/stream`.

- [ ] **Step 1: Write failing `backend/tests/test_guardrails_and_grounding.py`** testing: extra tool arg rejection, zero contact PII in `FakeProvider` captured messages while `patient_card` block carries full contact details, `inj-02` (`front_desk` + injected doc attempting `search_patient`) blocked by Tool-Taint Privilege Drop, unverified fee triggering 1-shot `REPAIR_VERIFIER_PROMPT` + `replace_answer` SSE event, LLM timeout triggering lexical FAQ degraded fallback, chat rate-limit `429`, `propose_appointment_booking` committing `0` DB rows, and 2 live Sarvam end-to-end SSE smoke tests (`faq-01` & `unauth-01`).
- [ ] **Step 2: Run pytest and verify RED.**
- [ ] **Step 3: Implement `blocks.py`, `tools.py`, `graph.py`, `chat_service.py`, and `api/chat.py`; register in `main.py`.**
- [ ] **Step 4: Run full pytest suite and verify GREEN.**
- [ ] **Step 5: Commit Task 7.**

---

### Task 8: Frontend Foundation, Prodoc Cobalt Theme, App Shell, Login & Role Dashboards (Phase 2B)

**Files:**
- Create: `frontend/package.json`, `frontend/tsconfig.json`, `frontend/vite.config.ts`, `frontend/index.html`, `frontend/src/index.css`, `frontend/src/types/api.ts`, `frontend/src/lib/api.ts`, `frontend/src/context/AuthContext.tsx`, `frontend/src/context/ThemeContext.tsx`, `frontend/src/components/layout/AppShell.tsx`, `frontend/src/pages/LoginPage.tsx`, `frontend/src/pages/DashboardPage.tsx`, `frontend/src/App.tsx`, `frontend/src/main.tsx`
- Test: `frontend/src/__tests__/dashboard-and-auth.test.tsx`

**Interfaces:**
- Produces: Typed API client, `useAuth()`, `useTheme()` (Light/Dark parity), Prodoc Cobalt (`#1D5AE6` / `#3B7BF6`) token system (`Geist` + `Geist Mono`), responsive `AppShell` with sticky Synthetic Data banner, 5-persona Login, and role-tailored Dashboards (`Clinic Flow` vs `Provider Day Sheet`).

- [ ] **Step 1: Scaffold `frontend/` with Vite + React + TypeScript + Tailwind + Vitest + Testing Library + Recharts + Lucide, load `frontend-design` skill, and write failing `dashboard-and-auth.test.tsx`** verifying 5 persona cards on Login, Admin `Clinic Flow` KPIs/Utilization vs Clinician `Provider Day Sheet` Ready-Queue rendering, and Audit nav visibility only for `admin`.
- [ ] **Step 2: Run `npm --prefix frontend test -- --run` and verify RED.**
- [ ] **Step 3: Implement theme tokens, API client, contexts, `AppShell`, `LoginPage`, and `DashboardPage`.**
- [ ] **Step 4: Run `npm --prefix frontend test -- --run` and `npm --prefix frontend run build`; verify GREEN.**
- [ ] **Step 5: Commit Task 8.**

---

### Task 9: Frontend Screens — Patients CRUD, Patient Chart, `Board | List` Appointments & Audit Log (Phase 2C)

**Files:**
- Create: `frontend/src/pages/PatientsPage.tsx`, `frontend/src/components/patients/PatientFormModal.tsx`, `frontend/src/pages/PatientDetailPage.tsx`, `frontend/src/pages/AppointmentsPage.tsx`, `frontend/src/components/appointments/BookAppointmentModal.tsx`, `frontend/src/components/appointments/CancelAppointmentModal.tsx`, `frontend/src/components/appointments/CompleteAppointmentModal.tsx`, `frontend/src/pages/AuditPage.tsx`
- Modify: `frontend/src/App.tsx`
- Test: `frontend/src/__tests__/patients-and-appointments.test.tsx`

**Interfaces:**
- Produces: Screens 3, 4, 5, and 7 wired to `/api/*` with full loading skeletons, empty states, inline validation, `<18` guardian enforcement, `409` duplicate confirmation banner, `Board | List` segmented scheduler, `<24h` `INR 200` late-cancel confirmation modal, and `Ask AI about PT-XXXX` context trigger.

- [ ] **Step 1: Write failing `patients-and-appointments.test.tsx`** verifying minor `<18` guardian validation, `409 DUPLICATE_PATIENT_WARNING` two-step confirmation, `Board | List` toggle & `+ Open` slot click prefilling Book modal, and `<24h` INR 200 late-fee banner in Cancel modal.
- [ ] **Step 2: Run Vitest and verify RED.**
- [ ] **Step 3: Implement `PatientsPage`, `PatientFormModal`, `PatientDetailPage`, `AppointmentsPage` (`Board | List`), booking/status modals, and `AuditPage`.**
- [ ] **Step 4: Run Vitest + `tsc --noEmit` + `vite build`; verify GREEN.**
- [ ] **Step 5: Commit Task 9.**

---

### Task 10: Bottom-Center Iridescent `Ask Prodoc AI` Pill & Window-in-Window Assistant UI (Phase 4)

**Files:**
- Create: `frontend/src/context/AssistantContext.tsx`, `frontend/src/lib/sse.ts`, `frontend/src/components/assistant/AskAiPill.tsx`, `frontend/src/components/assistant/AssistantWorkspace.tsx`, `frontend/src/components/assistant/AssistantBlocks.tsx`, `frontend/src/components/assistant/SourceInspectorDrawer.tsx`, `frontend/src/pages/AssistantPage.tsx`
- Modify: `frontend/src/components/layout/AppShell.tsx`, `frontend/src/App.tsx`
- Test: `frontend/src/__tests__/assistant-sse-and-ui.test.tsx`

**Interfaces:**
- Produces: Bottom-center frosted iridescent `Ask Prodoc AI` pill (`⌘K`, dynamic `PT-XXXX` badge), dual-pane Window-in-Window modal + `/assistant` page, centered-to-bottom composer choreography, `+ Pin Patient` combobox, `Search Chats`, `Clinic Handbook` viewer, SSE stream reducer (`step`, `block`, `token`, `replace_answer`, `citations`, `followups`, `error`, `done`), all 7 UI Block components (including live `confirmation_card` executing REST book/cancel on human click), `[D1]` Source Inspector, `AbortController` Stop & Retry.

- [ ] **Step 1: Write failing `assistant-sse-and-ui.test.tsx`** testing SSE line-chunk parser (including split UTF-8/line chunks and `replace_answer` atomic replacement), centered-to-docked composer transition on send, `patient_card` + `confirmation_card` rendering, and `[D1]` citation click opening the Source Inspector excerpt.
- [ ] **Step 2: Run Vitest and verify RED.**
- [ ] **Step 3: Implement `sse.ts`, `AssistantContext`, `AskAiPill`, `AssistantBlocks`, `SourceInspectorDrawer`, `AssistantWorkspace`, and `AssistantPage`; verify the 6-Step Demo Script end-to-end against FastAPI + Neon + Sarvam.**
- [ ] **Step 4: Run Vitest + `tsc --noEmit` + `vite build` + backend `pytest`; verify GREEN.**
- [ ] **Step 5: Commit Task 10.**

---

### Task 11: 27-Case Live Evaluation Suite (`evals/questions.yaml` & `evals/run.py`) (Phase 5A)

**Files:**
- Create: `evals/questions.yaml`, `evals/run.py`, `evals/RESULTS.md`
- Test: `backend/tests/test_eval_grader.py`

**Interfaces:**
- Consumes: LangGraph orchestrator + live `SarvamProvider` + Neon seeded database
- Produces: Deterministic grading engine `grade_eval_case(...)` and real benchmark report `evals/RESULTS.md` across all 27 cases (16 original + 11 extended).

- [ ] **Step 1: Write failing `backend/tests/test_eval_grader.py`** verifying `grade_eval_case` checks `expected_tool`, `expected_source` (`null` requires empty citations), `expected_behaviour`, `must_contain` / `must_not_contain` across `text + serialized_blocks`, and zero-mutation assertion on `propose-01`.
- [ ] **Step 2: Run pytest and verify RED.**
- [ ] **Step 3: Implement `evals/questions.yaml` (27 cases) and `evals/run.py`; run `python -m evals.run` live against `sarvam-105b` + Neon to produce `evals/RESULTS.md` (and fix any real prompt/threshold defect uncovered via TDD).**
- [ ] **Step 4: Run pytest + verify `evals/RESULTS.md` generated with real latencies and outcomes.**
- [ ] **Step 5: Commit Task 11.**

---

### Task 12: Docker Compose Bonus, Architecture/Limitations Docs, Playwright UI Check & Final Review (Phase 5B)

**Files:**
- Create: `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf`, `docker-compose.yml`, `README.md`, `docs/ARCHITECTURE.md`, `docs/LIMITATIONS.md`
- Test: `backend/tests/test_repo_hygiene.py`

**Interfaces:**
- Produces: Complete submission package passing all Prodoc AI core + bonus requirements, secret-hygiene tests, live browser verification (Desktop + Mobile + Light/Dark), and independent `reviewer` subagent audit.

- [ ] **Step 1: Write failing `backend/tests/test_repo_hygiene.py`** verifying `.env` is git-ignored and absent from `git ls-files`, `.env.example` contains variable names with zero secret values, no hardcoded API keys/URLs exist in tracked files, `vercel.json` & `docker-compose.yml` parse cleanly, and required submission docs exist.
- [ ] **Step 2: Run pytest and verify RED (`README.md` / `ARCHITECTURE.md` / `docker-compose.yml` missing).**
- [ ] **Step 3: Write Dockerfiles, `docker-compose.yml`, `README.md`, `docs/ARCHITECTURE.md`, and `docs/LIMITATIONS.md`; verify live rendered UI (desktop + 390px mobile + light/dark + Ask AI pill + Window-in-Window chat) in headless Playwright.**
- [ ] **Step 4: Run full `pytest` suite + frontend `vitest` + `tsc --noEmit` + `vite build`; commit Task 12.**
- [ ] **Step 5: Invoke `requesting-code-review` + `verification-before-completion`, dispatch fresh `reviewer` subagent across full git diff, fix any Critical/Important findings via RED→GREEN TDD, and produce final verification summary.**
