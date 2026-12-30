# Prodo AI — Patient Journey OS (Sunrise Health Clinic)

A full-stack healthcare outpatient patient & appointment management web application with a **grounded, permission-enforced LangChain + LangGraph AI Assistant**, built for the **Prodo AI Technical Assessment**.

> **Live Deployment:** **[https://prodoc-assist.vercel.app](https://prodoc-assist.vercel.app)**  
> **Healthcare & AI Safety Notice:** All patient profiles, contact details (`*@example.com`, `+91 00000 000XX`), and clinic operational records in this repository are **100% fictional/synthetic**. The application and AI assistant are strictly operational—they never generate clinical diagnoses, lab interpretations, or treatment recommendations.

---

## Submission Deliverables Index

| Assignment Deliverable | Repository Path |
|---|---|
| **README** (setup, env vars, DB setup, run & deploy commands) | [`README.md`](README.md) |
| **Environment template** (variable names only, zero secrets) | [`.env.example`](.env.example) |
| **Database schema & Alembic migration** | [`backend/migrations/versions/0001_initial_schema.py`](backend/migrations/versions/0001_initial_schema.py), [`backend/app/db/models.py`](backend/app/db/models.py) |
| **Synthetic seed dataset & 14-doc clinic handbook** | [`seed_data/`](seed_data/), [`backend/seed/faq/`](backend/seed/faq/), [`backend/seed/seed.py`](backend/seed/seed.py) |
| **Architecture note & Excalidraw diagram** (LLM, Hybrid RRF retrieval, 7 AI tools & RBAC) | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`docs/prodo-ai-architecture.excalidraw`](docs/prodo-ai-architecture.excalidraw) |
| **Known limitations & trade-offs** | [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md) |
| **Backend & frontend automated tests** (`19` backend + `14` frontend) | [`backend/tests/`](backend/tests/), [`frontend/src/__tests__/`](frontend/src/__tests__/) |
| **27-case grounding & safety evaluation benchmark (`27/27`)** | [`evals/questions.yaml`](evals/questions.yaml), [`evals/run.py`](evals/run.py), [`evals/RESULTS.md`](evals/RESULTS.md) |
| **Docker Compose & Vercel deployment configs** | [`docker-compose.yml`](docker-compose.yml), [`vercel.json`](vercel.json), [`api/index.py`](api/index.py) |

---

## Core & Bonus Capabilities Implemented

1. **Patient Management:** Create, view, edit, search (`PT-XXXX`, name, phone), and filter synthetic patient profiles with `<18` minor guardian enforcement, case-insensitive `name + DOB` duplicate warning confirmation (`409 DUPLICATE_PATIENT_WARNING`), and factual intake alert tags (`allergies`, `chronic_tags`).
2. **Appointment Management (`Slot Board | List View`):** Dual-mode scheduler across 30-minute IST slots (`09:00–17:30`), 30-day advance horizon, specialty/clinician filtering & multi-doctor column windowing, partial unique index preventing active double-bookings (`409 SLOT_ALREADY_BOOKED`), 5-status lifecycle (`scheduled → checked_in → completed | cancelled | no_show`), and transaction-safe `SELECT ... FOR UPDATE` cancellation with `<24h` `INR 200` late-fee notice.
3. **LangChain 1.x + LangGraph Grounded AI Assistant:**
   - Powered by `langchain.agents.create_agent`, `AgentMiddleware`, `StructuredTool`, and `astream_events(version="v2")` over Sarvam AI (`sarvam-105b` + `embeddinggemma-2`) through the FastAPI backend (zero API keys in frontend code).
   - **Hybrid Semantic + Lexical RAG:** Markdown AST heading chunker + 768-d `pgvector` HNSW cosine similarity + weighted `tsvector` cover-density fused via **Reciprocal Rank Fusion (RRF)** with clickable `[D1]` source drawers.
   - **7 Narrowly-Scoped Backend Tools:** `search_clinic_documents`, `search_patient`, `get_patient_appointments`, `get_schedule_summary`, `check_available_slots`, `propose_appointment_booking`, and `propose_appointment_cancellation` (human-confirmed proposals never mutate PostgreSQL until staff confirmation).
   - **5-Layer Safety & Anti-Injection Guardrails:** `IngressGuardMiddleware`, `<untrusted_document>` spotlighting, `ToolTaintAndAuditMiddleware` (Tool-Taint Privilege Drop defeating indirect prompt injection), contact PII redaction before the LLM boundary, and live `ClauseStreamFilter` + numeric/citation grounding repair.
4. **All 6 Optional Bonus Items Included:**
   - Semantic `pgvector` + lexical `tsvector` hybrid RRF search
   - Persistent per-account chat history & live SSE streaming responses
   - Audit log (`audit_events`) for patient views, mutations, AI tool calls, and RBAC denials
   - Transaction-safe appointment cancellation + destructive action confirmation dialogs
   - 27-case automated evaluation suite ([`evals/RESULTS.md`](evals/RESULTS.md): **`27 / 27` `100.0%`**)
   - One-command [`docker-compose.yml`](docker-compose.yml) local stack (`pgvector:pg16` + `backend` + `frontend`)

---

## Demo Accounts (One-Click Sign-In on `/login` & Sidebar Switcher)

| Persona Key | Staff Name | Email | Role | Access Scope (`backend/app/policy.py`) |
|---|---|---|---|---|
| `admin` | Nisha Raghavan | `nisha.raghavan@example.com` | `admin` | All patients, all schedules, clinic metrics & **Audit Log** |
| `front_desk` | Amit Solanki | `amit.solanki@example.com` | `front_desk` | All patients (create/edit), booking, check-in, cancellation; **no Audit Log** |
| `dr_a` | Dr. Aruna Bhatt | `aruna.bhatt@example.com` | `clinician` | General Medicine (`Room 101`) — own & active shared-care patients only |
| `dr_b` | Dr. Balaji Raman | `balaji.raman@example.com` | `clinician` | Internal Medicine (`Room 102`) — own & active shared-care patients only |
| `dr_c` | Dr. Chitra Menon | `chitra.menon@example.com` | `clinician` | Pediatrics (`Room 103`) — own pediatric (`<18`) patients only |

*(Password sign-in uses the `DEMO_PASSWORD` set in `.env`.)*

---

## Environment Variables (`.env.example`)

Copy `.env.example` to `.env` and populate values:

```bash
cp .env.example .env
```

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | Yes | Pooled PostgreSQL / Neon connection string (`-pooler` hostname for serverless runtime) |
| `DATABASE_URL_DIRECT` | Optional | Direct/unpooled PostgreSQL connection string for Alembic & `seed.py` (auto-derived from `DATABASE_URL` if omitted) |
| `SARVAM_API_KEY` | Yes | Sarvam AI API subscription key (`sarvam-105b` chat + `embeddinggemma-2` 768-d embeddings) |
| `SARVAM_BASE_URL` | Optional | Defaults to `https://api.sarvam.ai/v2` |
| `SARVAM_CHAT_MODEL` | Optional | Defaults to `sarvam-105b` |
| `SARVAM_EMBEDDING_MODEL` | Optional | Defaults to `embeddinggemma-2` |
| `JWT_SECRET` | Yes (Prod) | 32+ character signing secret (`openssl rand -hex 32`); enforced at startup when `APP_ENV=production` |
| `DEMO_PASSWORD` | Yes | Password hashed with Argon2id for seeded demo staff accounts |
| `DEMO_LOGIN_ENABLED` | Optional | `true` to enable one-click demo persona sign-in (`false` to require password login only) |
| `APP_ENV` | Optional | `development` \| `test` \| `production` (sets `Secure` cookie flag & strict secret checks in `production`) |

---

## Database Setup & Running Locally

### Option A: Local Python 3.12 + Vite (with Neon or Local PostgreSQL + `pgvector`)

```bash
# 1. Create Python 3.12 virtualenv & install pinned backend dependencies
uv venv .venv --python 3.12
uv pip install --python .venv/bin/python -r backend/requirements.txt pytest anyio

# 2. Run Alembic migrations (enables pgvector + pg_trgm & creates schema) and seed synthetic data
./.venv/bin/python -m alembic upgrade head
./.venv/bin/python -m backend.seed.seed

# 3. Start FastAPI backend on http://127.0.0.1:8000
./.venv/bin/python -m uvicorn backend.app.main:app --reload --port 8000

# 4. In a second terminal, install frontend packages & start Vite on http://localhost:5173
npm --prefix frontend ci
npm --prefix frontend run dev
```

Open **`http://localhost:5173`**.

### Option B: One-Command Docker Compose (`pgvector:pg16` + Backend + Nginx Frontend)

Ensure `SARVAM_API_KEY`, `JWT_SECRET`, and `DEMO_PASSWORD` are set in `.env`, then run:

```bash
docker compose up --build
```

Open **`http://localhost:3000`** (`backend` waits for healthy `pgvector:pg16`, runs `alembic upgrade head`, seeds all synthetic records & handbook embeddings, and serves `/api/*` behind Nginx).

---

## Deploying to Vercel (Single Project: Static Vite CDN + `/api/index.py` FastAPI)

This repository is pre-configured for single-project same-origin deployment on Vercel via [`vercel.json`](vercel.json) and [`api/index.py`](api/index.py):

1. Import **`Yuvraj-ai/prodoc-assist`** in the Vercel Dashboard (keep **Root Directory** at `./`; `vercel.json` builds `frontend/dist` and routes `/api/*` to `api/index.py`).
2. Add Environment Variables in **Vercel → Project Settings → Environment Variables**:
   - `DATABASE_URL` (Neon pooled `-pooler` connection string with `?sslmode=require`)
   - `DATABASE_URL_DIRECT` (Neon direct connection string)
   - `SARVAM_API_KEY`
   - `JWT_SECRET` (32+ random characters, e.g. `openssl rand -hex 32`)
   - `DEMO_PASSWORD`
   - `DEMO_LOGIN_ENABLED=true`
   - `APP_ENV=production`
3. Ensure your Neon database is migrated and seeded once from your local machine against the same Neon branch:
   ```bash
   ./.venv/bin/python -m alembic upgrade head
   ./.venv/bin/python -m backend.seed.seed
   ```
4. Click **Deploy** and verify `/api/health` returns `{"status":"ok","db":"connected",...}`.

---

## Running Tests & the 27-Case Evaluation Suite

```bash
# Backend RBAC, schema constraints, slot concurrency, RAG, guardrails & repo hygiene tests (19 tests)
./.venv/bin/python -m pytest backend/tests/ -v

# Frontend Vitest suite, strict TypeScript check & Vite production build (14 tests)
npm --prefix frontend test -- --run
npm --prefix frontend run typecheck
npm --prefix frontend run build

# Live 27-case grounding & safety evaluation -> writes evals/RESULTS.md
./.venv/bin/python -m evals.run
```

---

## License — Dual-Licensed (`AGPL-3.0-only` OR `$15,000 USD` Perpetual Commercial License)

Copyright (c) 2026 Yuvraj (`@Yuvraj-ai`).

This repository is **dual-licensed**:

1. **Open-Source Network Copyleft (`AGPL-3.0-only`)** — See [`LICENSE`](LICENSE). Because Prodo AI is a networked web application, deploying modified or combined versions in production or over a network requires making the **Complete Corresponding Source Code** of your entire application publicly available under **`AGPL-3.0-only`** (including Section 13 Remote Network Interaction obligations).
2. **Perpetual Commercial License (`$15,000 USD` one-time fee)** — See [`COMMERCIAL-LICENSE.md`](COMMERCIAL-LICENSE.md). Any company or organization wishing to deploy this software in production or integrate it into closed-source/proprietary systems without open-sourcing their codebase must purchase a permanent commercial license for **`$15,000 USD`**.
