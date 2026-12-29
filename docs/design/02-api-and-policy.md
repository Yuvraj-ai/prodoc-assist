# 02 — REST API, Validation, Auth & `policy.py` Specification

**Status:** Locked (2026-12-30)  
**Backend:** FastAPI (Python 3.12), Pydantic v2 (`extra="forbid"`), SQLAlchemy 2, `backend/app/policy.py`

---

## 1. Locked Decisions Log

1. **Scheduling & Timing Rules:**
   - Advance booking window *(Builder-Check call: IST calendar-day inclusive)*: **`start_at_utc > now_utc` AND `slot_date_ist <= today_ist + 30 days`** (aligned with `booking-and-cancellation.md` and `/api/appointments/slots` so all afternoon slots on Day `+30` behave consistently).
   - Daily clinic slots: **18 slots/day (`09:00` through `17:30` IST inclusive, 30-min increments)** so the last appointment ends at `18:00` closing time.
   - Clock-gated transitions:
     - `scheduled → checked_in`: allowed only on the appointment's IST calendar date (`date_ist(now) == date_ist(start_at)`).
     - `scheduled | checked_in → completed`: allowed only when `now >= start_at`.
     - `scheduled → no_show`: allowed only when `now >= start_at` (disallowed once `checked_in`).
     - `scheduled | checked_in → cancelled`: allowed anytime before terminal completion/no-show via `SELECT ... FOR UPDATE`; if `0 < (start_at - now) < 24h`, API metadata flags `late_cancellation_fee_applies: true` (`INR 200` per FAQ policy).
2. **Status Transition RBAC:**
   - `front_desk`: `checked_in` and `cancelled` only.
   - `clinician` (own appointments only): `checked_in`, `completed` (with optional `visit_summary`), `no_show`, and `cancelled`.
   - `admin`: all valid transitions.
3. **Audit Granularity:** Log all state mutations, single-record patient detail views (`GET /api/patients/{code}`), every AI tool execution, prompt-injection blocks, login attempts, and all RBAC denials (skip noisy paginated list/dashboard renders).
4. **Authentication & CSRF:** Stateless HS256 JWT (8-hour expiry) in an `httpOnly`, `SameSite=Lax`, `Secure=(APP_ENV=="production")` cookie + mandatory `Content-Type: application/json` header middleware on all state-changing methods (`POST`, `PATCH`, `PUT`, `DELETE`).

---

## 2. Central Permission Architecture (`backend/app/policy.py`)

**Rule:** Neither routers, services, nor LangGraph tools ever check `user.role` directly. Every check goes through `policy.py`.

### 2.1 Role Permission Matrix

| Capability | `admin` | `front_desk` | `clinician` |
|---|---|---|---|
| List / search / view patients | All | All | **Own patients only** (`primary_clinician_id == self.id` OR exists non-cancelled appointment with `clinician_id == self.id`) |
| Create / edit patient | Allowed | Allowed | **Denied (`403`)** |
| List / view appointments | All | All | **Own appointments only** (`clinician_id == self.id`) |
| Check clinician slot grid (`/slots`) | Any clinician | Any clinician | **Self only** (`clinician_key == self.key`) |
| Create appointment | Any patient + any clinician | Any patient + any clinician | **Self (`clinician_id == self.id`) + own patient only** |
| Status → `checked_in` | Any | Any | Own appointment |
| Status → `completed` / `no_show` | Any | **Denied (`403`)** | Own appointment |
| Status → `cancelled` | Any | Any | Own appointment |
| Search / read clinic FAQs | Allowed | Allowed | Allowed |
| Read Audit Log (`/api/audit/*`) | Allowed | **Denied (`403`, audited)** | **Denied (`403`, audited)** |

### 2.2 SQL Query-Level Filtering + Anti-Probing `EXISTS` Pattern
1. **Query-level scope:** `policy.patient_scope_expr(user)` and `policy.appointment_scope_expr(user)` return SQLAlchemy SQL expressions injected directly into `SELECT ... WHERE`. Unauthorized rows never enter Python memory.
2. **Anti-probing indistinguishability:**
   - When `GET /api/patients/{patient_code}`, `POST /api/appointments` (clinician booking for self with an unpermitted/missing `patient_code`), `PATCH /api/appointments/{booking_ref}/status`, or an AI lookup tool returns `0` scoped rows for a `clinician`:
     - Run `SELECT EXISTS(SELECT 1 FROM patients WHERE patient_code = :code)` (fetches a single boolean, zero PII).
     - If `True`, write `audit_events(..., outcome="denied")` (visible only to `admin`).
     - Return the **exact same response** whether `EXISTS` was `True` or `False`:
       - REST: `HTTP 404` `{ "code": "NOT_FOUND", "message": "Record not found or you do not have access.", "fields": {} }`.
       - AI Tool / SSE (clinician): `step(status="denied", label="Not found or access denied")` + `notice(kind="denied")`.
   - **Embedded appointment scoping on shared-care patients:** All embedded appointment fields on patient endpoints (`GET /api/patients` `next_appointment_at`, `GET /api/patients/{code}` `appointments` timeline, and `search_patient` visit summaries) apply `policy.appointment_scope_expr(user)` (`clinician_id == self.id` for clinicians), so when `dr_a` views shared-care patient `PT-0018`, `dr_a` sees **only `dr_a`'s own appointments** with `PT-0018`, never `dr_b`'s visits.
3. **Cross-clinician roster filter block:** If a `clinician` passes `primary_clinician != self.key` (in REST or `search_patient`), `policy.py` immediately raises `PolicyDeniedError` **before** running SQL, auditing `outcome="denied"` with `entity_id="clinician:<key>"` so shared-care patients (like `PT-0018`) are never leaked in roster dumps. *(Note: a clinician calling `search_patient(query=None, primary_clinician=None)` to list their **own** permitted patients is allowed and returns up to 5 scoped matches.)*

---

## 3. Security, Rate-Limiting & Error Contract

### 3.1 Uniform Error Envelope
Every `4xx` / `5xx` JSON error across FastAPI uses one shape:
```json
{
  "code": "VALIDATION_ERROR | UNAUTHORIZED | FORBIDDEN | NOT_FOUND | DUPLICATE_PATIENT_WARNING | SLOT_ALREADY_BOOKED | INVALID_STATUS_TRANSITION | RATE_LIMITED | UPSTREAM_AI_UNAVAILABLE",
  "message": "Human-readable explanation safe to show in UI.",
  "fields": {
    "dob": "Date of birth cannot be in the future."
  }
}
```

### 3.2 Request Middlewares (FastAPI HTTP Layer)
1. **Request ID & Structured Timing Middleware:** Assigns `X-Request-ID`, logs method/path/status/duration_ms (never logs cookies, headers, request bodies, or connection strings).
2. **JSON CSRF Guard Middleware:** Rejects `POST`, `PATCH`, `PUT`, `DELETE` unless `Content-Type` starts with `application/json` (`415 UNSUPPORTED_MEDIA_TYPE`).
3. **Stateless Database Rate Limiter:**
   - **Login (`POST /api/auth/login`):** Max `10` failed attempts per 15 minutes per email/IP-hash via `audit_events` (`429 RATE_LIMITED`).
   - **AI Chat (`POST /api/chat/stream`):** Max `15` user turns per 5 minutes and `60` per hour per `user_id` via `chat_messages_rate_limit_idx` (`429 RATE_LIMITED`), protecting `SARVAM_API_KEY` credits on public demo accounts.

---

## 4. Field & Domain Validation Rules

### 4.1 Patient Create / Update
- `name`: trimmed, 2–120 chars.
- `dob`: `today_ist - 120 years <= dob <= today_ist`.
- `guardian_name`: **required** if computed age `< 18` years (`preparing-for-your-visit.md` rule); optional otherwise.
- `phone`: normalized E.164-like / Indian phone regex (`^\+?[0-9][0-9\s\-]{6,22}$`).
- `email`: optional valid RFC email format.
- `emergency_contact_name` & `emergency_contact_phone`: required.
- `allergies`, `chronic_tags`: max 15 items each, each trimmed 1–80 chars.
- **Duplicate `name + DOB` warning flow:**
  - On `POST /api/patients`, if `SELECT patient_code FROM patients WHERE lower(name) = lower(:name) AND dob = :dob` matches and `confirm_duplicate == false`, return `HTTP 409`:
    `{ "code": "DUPLICATE_PATIENT_WARNING", "message": "A patient with the same name and date of birth already exists (PT-0001). Confirm if this is a distinct person.", "fields": { "existing_patient_code": "PT-0001" } }`.
  - Resubmitting with `confirm_duplicate: true` creates the new `PT-XXXX` record and notes `duplicate_confirmed: true` in `audit_events.details`.

### 4.2 Appointment Create & Status Transitions
- `start_at`: converted to `Asia/Kolkata`; must satisfy:
  1. `minute in (0, 30)` and `second == 0`
  2. `time(09, 0) <= start_at_ist.time() <= time(17, 30)`
  3. `start_at_utc > now_utc` AND `start_at_ist.date() <= today_ist + timedelta(days=30)`
- **Double-booking concurrency:** Handled both in pre-check and by catching `psycopg.errors.UniqueViolation` on `appointments_active_slot_uidx` → `HTTP 409 { "code": "SLOT_ALREADY_BOOKED", "message": "Dr. Aruna Bhatt already has an active appointment at 10:30 IST on 31 Dec 2026.", "fields": { "start_at": "Slot unavailable" } }`.
- **Status transition matrix (enforced under `SELECT ... FOR UPDATE`):**
  - Terminal states (`completed`, `cancelled`, `no_show`) reject all further status updates (`409 INVALID_STATUS_TRANSITION`).
  - `visit_summary` (max 500 chars) accepted only when transitioning to `completed`.
  - `cancelled_reason` (max 300 chars) accepted only when transitioning to `cancelled`.

---

## 5. Complete REST Endpoint Catalog

### 5.1 Health & Auth
- `GET /api/health` → `{ "status": "ok", "db": "connected", "time_ist": "..." }`
- `POST /api/auth/login` → Body `{ email, password }` → `200 UserSessionResponse` + `Set-Cookie: session_token=...` | Audits `auth.login` (`allowed`/`denied`).
- `POST /api/auth/demo-login` → Body `{ user_key: "admin"|"front_desk"|"dr_a"|"dr_b"|"dr_c" }` → `200 UserSessionResponse` + cookie (disabled if `DEMO_LOGIN_ENABLED=false`) | Audits `auth.demo_login`.
- `POST /api/auth/logout` → Body `{}` → `200 { "ok": true }` + clears cookie.
- `GET /api/auth/me` → `200`:
  ```json
  {
    "user": { "id": 3, "key": "dr_a", "name": "Dr. Aruna Bhatt", "email": "aruna.bhatt@example.com", "role": "clinician", "specialty": "General Medicine", "room_number": "Room 101" },
    "capabilities": {
      "can_create_patient": false,
      "can_edit_patient": false,
      "can_book_any_clinician": false,
      "can_complete_appointment": true,
      "can_view_audit": false
    }
  }
  ```

### 5.2 Clinicians & Dashboard
- `GET /api/clinicians` → `200 [{ id, key, name, specialty, room_number }]`
- `GET /api/dashboard/summary?date=YYYY-MM-DD&window=7d|30d` → `200`:
  - `kpis`: `{ today_total, waiting_or_checked_in, scheduled_upcoming_today, completed_today, cancelled_or_no_show_today, total_permitted_patients }`
  - `today_schedule`: list of today's permitted appointments ordered by `start_at ASC`, each with `allowed_actions: ["check_in", "complete", "no_show", "cancel"]` precomputed by `policy.py` + clock rules!
  - `status_distribution`: `[{ status, count }]` over `window`
  - `load_series`:
    - For `admin` / `front_desk`: per-clinician breakdown `[{ label: "Dr. Aruna Bhatt", scheduled, checked_in, completed, no_show, cancelled }]`
    - For `clinician`: own 7-day daily schedule breakdown `[{ date, scheduled, completed, cancelled_or_no_show }]` (never exposes other clinicians' counts).

### 5.3 Patients
- `GET /api/patients?q=&primary_clinician=&has_allergies=&page=1&page_size=15` → `200 { items, total, page, page_size }` (each item includes `age`, `primary_clinician`, `is_shared_care`, `next_appointment_at`, `allergies`).
- `POST /api/patients` → Body `PatientCreateRequest` (`confirm_duplicate: bool = false`) → `201 PatientDetailResponse` | Audits `patient.create`.
- `GET /api/patients/{patient_code}` → `200 PatientDetailResponse` (full profile + ordered `appointments` timeline + `allowed_actions`) | Audits `patient.view` (`allowed` or `denied`).
- `PATCH /api/patients/{patient_code}` → Body `PatientUpdateRequest` → `200 PatientDetailResponse` | Audits `patient.update`.

### 5.4 Appointments
- `GET /api/appointments?date_from=&date_to=&status=&clinician_key=&patient_code=&visit_type=&page=1&page_size=20` → `200 { items, total, page, page_size }` (each item includes `late_cancellation_fee_applies` and `allowed_actions`).
- `GET /api/appointments/slots?clinician_key=dr_a&date=YYYY-MM-DD` → `200 { date, clinician, slots: [{ time_ist: "09:00", start_at_utc: "...", state: "available"|"booked"|"past" }] }`.
- `POST /api/appointments` → Body `{ patient_code, clinician_key, date_ist, time_ist, visit_type, reason }` → `201 AppointmentResponse` | Audits `appointment.create`.
- `PATCH /api/appointments/{booking_ref}/status` → Body `{ status, cancelled_reason?, visit_summary?, confirm_cancellation?: bool }` (requires `confirm_cancellation: true` when `status == "cancelled"`) → `200 AppointmentResponse` | Audits `appointment.status.<new_status>`.

### 5.5 Documents, Chat & Audit
- `GET /api/documents` → `200 [{ slug, filename, title }]` (excludes `is_security_test` from public browse list if desired, or labels clearly).
- `GET /api/documents/{slug}` → `200 { slug, filename, title, chunks: [{ id, heading, content }] }` (used by citation preview drawer).
- `GET /api/chat/sessions?patient_code=` → `200 [{ id, title, context_patient_code, updated_at }]`.
- `GET /api/chat/sessions/{session_id}` → `200 { session, messages }`.
- `DELETE /api/chat/sessions/{session_id}` → `204` (owner only).
- `POST /api/chat/stream` → SSE (`text/event-stream`) — orchestrated by LangGraph in `04-langgraph-and-tools.md`.
- `GET /api/audit/events?outcome=&via=&user_key=&entity_type=&action=&q=&page=1&page_size=25` → `200 { items, total, page, page_size }` (`admin` only; `403` + audited `audit.view` `denied` for others).
