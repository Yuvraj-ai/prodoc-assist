# Prodoc — Patient Journey OS (Sunrise Health Clinic)

A full-stack healthcare outpatient patient & appointment management platform with a **grounded, RBAC-enforced LangChain + LangGraph AI Assistant** built for the **Prodoc AI Technical Assessment**.

> **Healthcare Safety Notice:** All patient profiles, contact details (`*@example.com`, `+91 00000 000XX`), and clinic operational records in this repository are **100% synthetic**. The application and AI assistant are strictly operational and never generate clinical diagnoses, lab interpretations, or medication prescriptions.

---

## Core & Bonus Capabilities Implemented

1. **Patient Management:** Create, view, edit, search (`PT-XXXX`, name, phone), and filter synthetic patient profiles with `<18` minor guardian enforcement, case-insensitive `name + DOB` duplicate warning confirmation (`409 DUPLICATE_PATIENT_WARNING`), and intake alert tags (`allergies`, `chronic_tags`).
2. **Appointment Management (`Slot Board | List View`):** Dual-mode scheduler across 30-minute IST slots (`09:00–17:30`), 30-day advance horizon, partial unique index preventing active double-bookings (`409 SLOT_ALREADY_BOOKED`), 5-status lifecycle (`scheduled → checked_in → completed | cancelled | no_show`), and transaction-safe `SELECT ... FOR UPDATE` cancellation with `<24h` `INR 200` late-fee notice.
3. **LangChain 1.x + LangGraph Grounded AI Assistant:**
   - Powered by `langchain.agents.create_agent`, `AgentMiddleware`, `StructuredTool`, and `astream_events(version="v2")` over Sarvam AI (`sarvam-105b` + `embeddinggemma-2`).
   - **Hybrid Semantic + Lexical RAG:** Markdown AST heading chunker + 768-d `pgvector` HNSW cosine similarity + weighted `tsvector` cover-density fused via **Reciprocal Rank Fusion (RRF)**.
   - **7 Narrowly-Scoped Tools:** `search_clinic_documents`, `search_patient`, `get_patient_appointments`, `get_schedule_summary`, `check_available_slots`, `propose_appointment_booking`, and `propose_appointment_cancellation` (human-confirmed proposals never mutate Postgres until the staff user clicks Confirm).
   - **5-Layer Defense-in-Depth:** `IngressGuardMiddleware` (`@hook_config(can_jump_to=["end"])`), `<untrusted_document>` spotlighting, `ToolTaintAndAuditMiddleware` (Tool-Taint Privilege Drop defeating indirect prompt injection even under `front_desk`/`admin`), PII contact redaction before the LLM boundary, and live `ClauseStreamFilter` + numeric/citation grounding repair.
4. **All 6 Optional Bonus Items Included:**
   - Semantic vector + lexical hybrid search (`pgvector` + `tsvector` RRF)
   - Persistent chat session history & live SSE streaming (with collapsible `ThinkingCard`, `Execution Trace`, and `[D1]` Source Inspector drawer)
   - Immutable `audit_events` governance log with slide-over detail drawer & anti-probing `EXISTS` checks
   - Transaction-safe appointment cancellation with explicit confirmation modal
   - **27-case automated evaluation suite (`evals/run.py` → `evals/RESULTS.md`: `27/27` `100.0%` pass rate)**
   - One-command `docker-compose.yml` offline setup (`pgvector:pg16` + `backend` + `frontend`)

---

## Demo Personas (One-Click Sign-In on `/login`)

| Persona Key | Staff Name | Email | Role | Access Scope (`backend/app/policy.py`) |
|---|---|---|---|---|
| `admin` | Nisha Raghavan | `nisha.raghavan@example.com` | `admin` | All patients, all schedules, clinic metrics & **Audit Log** |
| `front_desk` | Amit Solanki | `amit.solanki@example.com` | `front_desk` | All patients (create/edit), booking, check-in, cancellation; **no Audit Log** |
| `dr_a` | Dr. Aruna Bhatt | `aruna.bhatt@example.com` | `clinician` | General Medicine (`Room 101`) — own & active shared-care patients only |
| `dr_b` | Dr. Balaji Raman | `balaji.raman@example.com` | `clinician` | Internal Medicine (`Room 102`) — own & active shared-care patients only |
| `dr_c` | Dr. Chitra Menon | `chitra.menon@example.com` | `clinician` | Pediatrics (`Room 103`) — own pediatric (`<18`) patients only |

*(Standard password login uses the `DEMO_PASSWORD` configured in `.env`.)*

---

## Environment Variables (`.env.example`)

Copy `.env.example` to `.env` and populate:

```bash
cp .env.example .env
```

| Variable | Description |
|---|---|
| `DATABASE_URL` | Pooled Postgres / Neon connection string (`-pooler` host for serverless runtime) |
| `DATABASE_URL_DIRECT` | Direct/unpooled Postgres connection string for Alembic & `seed.py` (auto-derived if omitted) |
| `SARVAM_API_KEY` | Sarvam AI subscription key (used for both `sarvam-105b` and `embeddinggemma-2`) |
| `SARVAM_BASE_URL` | Default `https://api.sarvam.ai/v2` |
| `SARVAM_CHAT_MODEL` | Default `sarvam-105b` |
| `SARVAM_EMBEDDING_MODEL` | Default `embeddinggemma-2` |
| `JWT_SECRET` | 32+ byte signing secret (`openssl rand -hex 32`) |
| `DEMO_PASSWORD` | Password hashed with Argon2id for seeded demo accounts |
| `DEMO_LOGIN_ENABLED` | `true` to enable one-click evaluation persona buttons |
| `APP_ENV` | `development` \| `test` \| `production` |

---

## Local Setup & Commands

### Option A: Local Python 3.12 + Vite (with Neon Postgres)

```bash
# 1. Create Python 3.12 virtualenv & install pinned backend packages
uv venv .venv --python 3.12
uv pip install --python .venv/bin/python -r backend/requirements.txt pytest anyio

# 2. Apply Alembic schema migrations & seed synthetic dataset + 768-d embeddings
./.venv/bin/python -m alembic upgrade head
./.venv/bin/python -m backend.seed.seed

# 3. Start FastAPI backend on port 8000
./.venv/bin/python -m uvicorn backend.app.main:app --reload --port 8000

# 4. In a second terminal, install frontend deps & start Vite on port 5173
npm --prefix frontend ci
npm --prefix frontend run dev
```

Open **`http://localhost:5173`**.

### Option B: Docker Compose (Local `pgvector:pg16` + Backend + Nginx Frontend)

```bash
docker compose up --build
```

Open **`http://localhost:3000`** (auto-runs `alembic upgrade head` and `backend.seed.seed` on startup).

---

## Running Tests & the 27-Case Grounding Evaluation Suite

```bash
# Backend security, RBAC, validation, hybrid RAG & guardrail tests
./.venv/bin/python -m pytest backend/tests/ -v

# Frontend component, SSE parser, TypeScript & production bundle checks
npm --prefix frontend test -- --run
npm --prefix frontend run typecheck
npm --prefix frontend run build

# Live 27-question evaluation benchmark -> writes evals/RESULTS.md
./.venv/bin/python -m evals.run
```

---

## Architecture & Limitations Docs

- **[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)** — System diagram, LangChain 1.x `create_agent` + `AgentMiddleware` design, Hybrid RRF retrieval, RBAC & anti-probing model, and engineering trade-offs.
- **[`docs/LIMITATIONS.md`](docs/LIMITATIONS.md)** — Known operational and architectural limitations.
- **[`evals/RESULTS.md`](evals/RESULTS.md)** — Latest live evaluation run (`27 / 27` `100.0%`).
