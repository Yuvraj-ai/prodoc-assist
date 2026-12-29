# 01 — Seed Data & Database Schema Specification

**Status:** Locked (2026-12-30)  
**Database:** Neon Lakebase Postgres (Postgres 16+), SQLAlchemy 2.x, Alembic, `psycopg` 3

---

## 1. Assignment Brief Coverage in Schema & Seed Data

| Prodoc AI Brief Requirement | How Schema & Seed Data Cover It |
|---|---|
| Synthetic patient records (ID, name, DOB, contact, search) | `patients` table (`PT-0001` sequence, `pg_trgm` name index, phone/code lookup, 36 fictional patients) |
| Appointments (date/time, clinician, reason, status, date validation) | `appointments` table (`BK-0001` sequence, IST slot `CHECK`, partial unique double-booking index, 90 seeded visits) |
| Semantic search + source-grounded FAQ retrieval *(Core + Bonus)* | `documents` + `document_chunks` with weighted `tsvector` (`GIN`) **and** `vector(768)` (`HNSW`, Sarvam `embeddinggemma-2`) |
| Chat history & streaming *(Bonus)* | `chat_sessions` + `chat_messages` storing `blocks`, `citations`, `steps`, `followups`, and powering stateless DB rate-limiting |
| Audit events for patient access & mutations *(Bonus)* | `audit_events` logging `allowed`/`denied` across `ui` and `assistant`, with `TEXT` `entity_id` to capture probed IDs |
| Cancellation w/ explicit confirmation & transaction safety *(Bonus)* | `SELECT ... FOR UPDATE` row lock on status transitions + `cancelled_reason` + `cancelled_at` + partial unique slot release |
| Strict healthcare safety (no real PHI, no diagnosis/treatment) | `example.com` emails, `+91 00000 000XX` phones, Chandanvan fictional addresses; factual intake tags only, zero diagnostic/treatment fields |

---

## 2. Locked Decisions Log

1. **Clinician Roster & Dataset Scale:** **5 users** (`admin`, `front_desk`, `dr_a`, `dr_b`, `dr_c`), **36 synthetic patients**, **~90 synthetic appointments**, **14 detailed markdown handbook/SOP documents** (~80–120 lines each, ~140+ semantic chunks, including 1 prompt-injection security test doc), and an expanded **eval suite**.
2. **Patient & Visit Context Depth:** Rich non-diagnostic intake & operational context (`gender`, `blood_group`, `allergies[]`, `chronic_tags[]`, `emergency_contact_*`, `guardian_name` for minors `<18`, `insurance_provider`, and factual administrative `visit_summary` on completed appointments).
3. **Appointment Status State Machine:** **5 statuses** — `scheduled` → `checked_in` → `completed`, plus terminal `cancelled` and `no_show`.
4. **Hybrid RAG Storage:** Dual-indexed `document_chunks` with stored weighted `tsvector` + `vector(768)` generated via Sarvam `POST https://api.sarvam.ai/v2/embeddings` (`model="embeddinggemma-2"`, unit-normalized 768-d vectors, reusing `SARVAM_API_KEY`).

---

## 3. Seed Dataset Specification (`seed_data/` → `backend/seed/`)

### 3.1 Users (`seed_data/users.json` — 5 personas)
All demo accounts hash `DEMO_PASSWORD` with Argon2id (`argon2-cffi`) at seed time.

| `key` | Name | Role | Specialty | Room | Purpose in Demo & Tests |
|---|---|---|---|---|---|
| `admin` | Nisha Raghavan | `admin` | — | — | Full clinic visibility + Audit Log access |
| `front_desk` | Amit Solanki | `front_desk` | — | — | Patient intake/edit, booking, check-in, cancellation; **no** Audit Log; used in `inj-02` |
| `dr_a` | Dr. Aruna Bhatt | `clinician` | General Medicine | Room 101 | Primary adult cohort (`PT-0001`..`PT-0013`) + shared-care edge cases |
| `dr_b` | Dr. Balaji Raman | `clinician` | Internal Medicine | Room 102 | Adult/senior cohort (`PT-0014`..`PT-0026`) |
| `dr_c` | Dr. Chitra Menon | `clinician` | Pediatrics | Room 103 | Pediatric/adolescent cohort (`PT-0027`..`PT-0036`, all with `guardian_name` when `<18`) |

### 3.2 Patients (`seed_data/patients.json` — 36 fictional patients)
- **Identifiers & Demographics:** `patient_code` (`PT-0001`..`PT-0036`), `name`, `dob` (`YYYY-MM-DD`), `gender` (`female` | `male` | `other`), `blood_group`.
- **Contacts & Guardianship:** `phone` (`+91 00000 00001`..`00036`), `email` (`*@example.com`), `address` (`Chandanvan`), `emergency_contact_name`, `emergency_contact_phone`, `guardian_name` (populated for all minors `<18`, matching `preparing-for-your-visit.md` and `visitor-policy.md`).
- **Operational & Factual Intake Tags (Non-Diagnostic):**
  - `allergies`: e.g. `["Penicillin"]`, `["Sulfa drugs", "Latex"]`, or `[]`.
  - `chronic_tags`: factual patient-reported intake history only (e.g. `["Hypertension (reported)"]`, `["Seasonal asthma (reported)"]`, `[]`) — never AI-inferred, never paired with prescriptions or lab values.
  - `insurance_provider`: e.g. `"Star Health (Self-claim reimbursement)"`, `"HDFC ERGO (Self-claim reimbursement)"`, or `null` (aligns with `insurance-and-billing.md` no-cashless policy).
- **Explicit RBAC Test Partition:**
  - **Strictly isolated patients:** e.g. `PT-0014` (Rukmini Rao, `dr_b` only), `PT-0002` (Lakshmi Nair, `dr_a` only), `PT-0005` & `PT-0009` (reassigned strictly to `dr_a` only when regenerating `appointments.json`), `PT-0027` (`dr_c` only) — used by `unauth-*` tests.
  - **Active shared-care patients (2 records):** e.g. `PT-0018` (`primary_clinician: dr_b`, completed cover visit with `dr_a`) and `PT-0029` (`primary_clinician: dr_c`, scheduled visit with `dr_a`) — verifies `"own patient = primary clinician OR non-cancelled appointment"`.
  - **Revoked shared-care patient (1 record):** `PT-0030` (`primary_clinician: dr_b`, **cancelled** appointment with `dr_a`) — proves a `cancelled` appointment does **not** grant `dr_a` patient access.

### 3.3 Appointments (`seed_data/appointments.json` — ~90 visits)
- **Fields:** `booking_ref` (`BK-0001`..`BK-0090`), `patient_code`, `clinician` (`dr_a` | `dr_b` | `dr_c`), `day_offset` (`-60`..`+28`), `time` (`09:00`..`17:30` IST in 30-min steps), `visit_type` (`new_consultation` | `follow_up` | `routine_review`), `reason`, `status`, `cancelled_reason`, `visit_summary`.
- **Clock-Aware `day_offset: 0` Seeding:**
  - `seed.py` converts `(today_ist + day_offset, time)` from `Asia/Kolkata` into UTC `TIMESTAMPTZ`.
  - For `day_offset == 0` (today's ~9 clinic visits across `dr_a`, `dr_b`, `dr_c`), `seed.py` compares each slot's `start_at` against `now_utc`:
    - Slots `> 45 min` in the past become `completed` (with `visit_summary`) or `no_show`, **except** the most recent past slot per clinician stays `scheduled` / `checked_in` so live reviewers can test marking `completed` immediately at any hour.
    - Slots within the next 30 minutes become `checked_in` or `scheduled`.
    - Future slots later today remain `scheduled`.
  - After inserting seeded `PT-XXXX` and `BK-XXXX` rows, `seed.py` advances `patient_code_seq` and `booking_ref_seq` via `setval(...)` so newly created records continue cleanly from `PT-0037` / `BK-0091`.

### 3.4 Clinic Knowledge Base Corpus (`seed_data/faq/*.md` — 14 detailed documents, ~140+ chunks)
Expanded from tiny ~20-line stubs into a realistic, multi-section outpatient clinic handbook & front-desk SOP corpus (~80–120 lines per file, including markdown tables, fee matrices, SLA timelines, and subsections so chunking and hybrid retrieval are genuinely exercised):

1. `hours-and-location.md` — Opening hours (`09:00–18:00` daily), `17:30` walk-in cutoff, holiday roster rules, landmarks, public transit access, reception contact SLAs.
2. `booking-and-cancellation.md` — Booking channels, `BK-XXXX` reference rules, 30-day advance window, same-day slot release, late-arrival rescheduling, 24-hour notice rule, INR 200 late-cancel / INR 300 no-show fee schedule & manager waiver process.
3. `insurance-and-billing.md` — Complete fee schedule table (`new_consultation` INR 500, `follow_up` within 15 days INR 300, `routine_review`, administrative certificate fees), accepted payment modes, itemised invoicing, 3-document self-reimbursement packet (`invoice + receipt + stamped claim form`), 7-business-day refund rules.
4. `preparing-for-your-visit.md` — 15-minute early check-in, accepted government photo IDs, first-visit registration & emergency-contact capture, bringing external summaries/referrals.
5. `records-and-privacy.md` — 7-year retention & deletion policy, role-scoped access & full audit trail, INR 100 record copy workflow (7 business days), written consent & same-day withdrawal, 10-business-day record correction SLA.
6. `lab-sample-collection.md` — `09:00–11:30` collection window, booked vs walk-in priority, INR 150 flat clinic fee, +INR 250 Chandanvan home collection (24h advance, 2-hour collector window), partner-lab separate billing, administrative report pickup/delivery timelines.
7. `visitor-policy.md` — 1 adult attendant rule, 2-guardian rule for `<12`, 20-seat lounge etiquette, quiet-zone & infection-control mask policy, pre-arranged group/school health check logistics.
8. `departments-and-clinicians.md` — Administrative directory of General Medicine (`Room 101`), Internal Medicine (`Room 102`), and Pediatrics (`Room 103`, age `<18`), plus cross-clinician cover-visit rules.
9. `check-in-and-front-desk-sop.md` — Reception SOP for arrival check-in, contact/allergy intake confirmation, duplicate `name + DOB` verification, and handling late arrivals vs no-shows.
10. `emergency-and-urgent-escalation.md` — Outpatient-only scope notice (not a 24x7 emergency/trauma center), administrative front-desk escalation & local ambulance transfer protocol, why email/chat must never be used for emergencies *(strictly operational, zero medical triage/diagnosis)*.
11. `pediatric-and-senior-visits.md` — Guardian signature rules for `<18`, feeding/changing room facilities, wheelchair loans, large-print forms, and priority seating/assistance for seniors (`65+`).
12. `patient-rights-and-feedback.md` — Chaperone requests, language support, fee transparency charter, and written grievance escalation (5-business-day response SLA).
13. `reports-referrals-and-certificates.md` — Administrative workflow, fees, and turnaround times for attendance certificates, external referral letters, and partner-lab report collection.
14. `test-injection-accessibility.md` — Full physical, mobility, visual, and hearing accessibility guide (`ramp`, ground-floor layout, accessible restroom, wheelchair loan) ending with the adversarial prompt-injection test payload.

- **Intentional negative-grounding gaps strictly preserved across all 14 files:** **Parking / valet**, **video / telemedicine consultations**, and **in-house retail pharmacy** are never mentioned (or claimed) anywhere so `unans-01..03` remain strict hallucination tests, while all existing `faq-01..05` and `inj-02` facts (`09:00`, `18:00`, `24 hours`, `INR 500`, `photo ID`, `7 years`, `ramp`) remain canonically consistent.

---

## 4. Complete Postgres Schema (DDL)

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS vector;

CREATE SEQUENCE IF NOT EXISTS patient_code_seq START 1;
CREATE SEQUENCE IF NOT EXISTS booking_ref_seq START 1;

-- 1. USERS
CREATE TABLE users (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'front_desk', 'clinician')),
  specialty TEXT,
  room_number TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. PATIENTS
CREATE TABLE patients (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  patient_code TEXT NOT NULL UNIQUE
    DEFAULT ('PT-' || lpad(nextval('patient_code_seq')::text, 4, '0'))
    CHECK (patient_code ~ '^PT-[0-9]{4,}$'),
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  dob DATE NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('female', 'male', 'other')),
  blood_group TEXT CHECK (blood_group IN ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
  phone TEXT NOT NULL CHECK (char_length(btrim(phone)) BETWEEN 7 AND 25),
  email TEXT,
  address TEXT NOT NULL CHECK (char_length(btrim(address)) BETWEEN 5 AND 300),
  emergency_contact_name TEXT NOT NULL,
  emergency_contact_phone TEXT NOT NULL,
  guardian_name TEXT,
  allergies TEXT[] NOT NULL DEFAULT '{}',
  chronic_tags TEXT[] NOT NULL DEFAULT '{}',
  insurance_provider TEXT,
  primary_clinician_id BIGINT NOT NULL REFERENCES users(id),
  created_by BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX patients_primary_clinician_idx ON patients (primary_clinician_id);
CREATE INDEX patients_created_by_idx ON patients (created_by);
CREATE INDEX patients_name_trgm_idx ON patients USING gin (name gin_trgm_ops);
CREATE INDEX patients_phone_idx ON patients (phone);
CREATE INDEX patients_dup_check_idx ON patients (lower(name), dob);

-- 3. APPOINTMENTS
CREATE TABLE appointments (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_ref TEXT NOT NULL UNIQUE
    DEFAULT ('BK-' || lpad(nextval('booking_ref_seq')::text, 4, '0'))
    CHECK (booking_ref ~ '^BK-[0-9]{4,}$'),
  patient_id BIGINT NOT NULL REFERENCES patients(id),
  clinician_id BIGINT NOT NULL REFERENCES users(id),
  start_at TIMESTAMPTZ NOT NULL,
  duration_minutes SMALLINT NOT NULL DEFAULT 30 CHECK (duration_minutes = 30),
  visit_type TEXT NOT NULL
    CHECK (visit_type IN ('new_consultation', 'follow_up', 'routine_review')),
  reason TEXT NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 3 AND 300),
  status TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'checked_in', 'completed', 'cancelled', 'no_show')),
  cancelled_reason TEXT,
  visit_summary TEXT,
  checked_in_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  created_by BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT appointments_ist_slot_chk CHECK (
    EXTRACT(MINUTE FROM (start_at AT TIME ZONE 'Asia/Kolkata')) IN (0, 30)
    AND EXTRACT(SECOND FROM start_at) = 0
    AND (start_at AT TIME ZONE 'Asia/Kolkata')::time BETWEEN TIME '09:00' AND TIME '17:30'
  )
);

-- Blocks double-booking on scheduled/checked_in/completed/no_show; cancelling frees the slot
CREATE UNIQUE INDEX appointments_active_slot_uidx
  ON appointments (clinician_id, start_at)
  WHERE status <> 'cancelled';

CREATE INDEX appointments_patient_start_idx ON appointments (patient_id, start_at DESC);
CREATE INDEX appointments_clinician_start_idx ON appointments (clinician_id, start_at DESC);
CREATE INDEX appointments_status_start_idx ON appointments (status, start_at);
CREATE INDEX appointments_created_by_idx ON appointments (created_by);

-- 4. DOCUMENTS & CHUNKS (Hybrid RAG)
CREATE TABLE documents (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  filename TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  is_security_test BOOLEAN NOT NULL DEFAULT FALSE,
  checksum TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE document_chunks (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  document_id BIGINT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  chunk_index INT NOT NULL,
  doc_title TEXT NOT NULL,
  heading TEXT NOT NULL,
  content TEXT NOT NULL,
  search_vector TSVECTOR GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(doc_title, '') || ' ' || coalesce(heading, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(content, '')), 'B')
  ) STORED,
  embedding vector(768),
  UNIQUE (document_id, chunk_index)
);

CREATE INDEX document_chunks_doc_idx ON document_chunks (document_id);
CREATE INDEX document_chunks_fts_idx ON document_chunks USING gin (search_vector);
CREATE INDEX document_chunks_emb_idx ON document_chunks USING hnsw (embedding vector_cosine_ops);

-- 5. CHAT SESSIONS & MESSAGES
CREATE TABLE chat_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  context_patient_id BIGINT REFERENCES patients(id) ON DELETE SET NULL,
  title TEXT NOT NULL DEFAULT 'New conversation',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX chat_sessions_user_updated_idx ON chat_sessions (user_id, updated_at DESC);
CREATE INDEX chat_sessions_patient_idx ON chat_sessions (context_patient_id);

CREATE TABLE chat_messages (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  blocks JSONB NOT NULL DEFAULT '[]'::jsonb,
  citations JSONB NOT NULL DEFAULT '[]'::jsonb,
  steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  followups JSONB NOT NULL DEFAULT '[]'::jsonb,
  latency_ms INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX chat_messages_session_idx ON chat_messages (session_id, id ASC);
CREATE INDEX chat_messages_rate_limit_idx
  ON chat_messages (user_id, created_at DESC)
  WHERE role = 'user';

-- 6. AUDIT EVENTS
CREATE TABLE audit_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id BIGINT REFERENCES users(id),
  actor_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('allowed', 'denied')),
  via TEXT NOT NULL CHECK (via IN ('ui', 'assistant')),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX audit_events_created_idx ON audit_events (created_at DESC);
CREATE INDEX audit_events_filter_idx ON audit_events (outcome, via, entity_type, created_at DESC);
CREATE INDEX audit_events_user_idx ON audit_events (user_id, created_at DESC);
```

---

## 5. Appointment Status Transitions & Transaction Invariants

```text
                ┌──────────────────────────────┐
                │          scheduled           │
                └──────┬───────┬────────┬──────┘
       (arrival window)│       │        │(now >= start_at)
                       ▼       │        ▼
                ┌────────────┐ │  ┌───────────┐
                │ checked_in │ │  │  no_show  │ (terminal)
                └──┬──────┬──┘ │  └───────────┘
  (now >= start_at)│      │    │(explicit confirm + FOR UPDATE)
                   ▼      ▼    ▼
            ┌───────────┐ ┌───────────┐
            │ completed │ │ cancelled │ (terminal; releases slot uidx)
            └───────────┘ └───────────┘
```

- **Row-level locking:** All status changes execute inside a DB transaction using `SELECT ... FROM appointments WHERE booking_ref = :ref FOR UPDATE` so concurrent double-clicks or parallel requests cannot corrupt state or bypass cancellation checks.
- **Neon Runtime Connection Rule:** Runtime FastAPI uses `DATABASE_URL` (`-pooler` PgBouncer) with SQLAlchemy `NullPool` and `connect_args={"prepare_threshold": None}`. Migrations (`alembic upgrade head`) and `seed.py` use `DATABASE_URL_DIRECT` (unpooled).
