# 03 — Frontend Screens, Visual System & Data Contracts

**Status:** Locked (2026-12-30)  
**Stack:** React, Vite, TypeScript (strict), Tailwind CSS, shadcn/ui, TanStack Query, React Router, React Hook Form + Zod, Recharts

---

## 1. Locked Visual & UX Decisions

1. **Color DNA (Extracted from Prodoc `Patient Journey OS` Reference `[Image 1]` + Full Dark Mode Parity):**
   - **Light Theme:**
     - `Canvas`: `#FFFFFF` (primary page background & elevated floating windows)
     - `Tinted Surface`: `#F4F7FC` (soft cool-ice container & card backdrop from Prodoc feature cards)
     - `Subtle Accent Wash`: `#E5EDFD` (icon badges, active sidebar pills, selected slot chips)
     - `Primary Brand Accent (Prodoc Cobalt)`: `#1D5AE6` (hover `#1648C7`, focus ring `rgba(29, 90, 230, 0.28)`)
     - `Deep Banner / Hero Cobalt`: `#1E5AE8` with inset surface `#1546C2` (used sparingly on Login brand panel)
     - `Primary Ink`: `#0D1B2A` (track-tight headings & primary values)
     - `Secondary Slate`: `#4B586E` (body copy, descriptions)
     - `Muted Metadata`: `#7B8798` (captions, column headers)
     - `Hairline Border`: `#E4EAF3` (`1px` structural dividers + subtle architectural grid texture on Login/Empty states)
   - **Dark Theme (Derived per `backboard_frontend` & `dashboard-inspirations`):**
     - `Canvas`: `#0B0E14` (never `#000000`)
     - `Surface`: `#111620` (sidebar, cards, table container)
     - `Raised / Window-in-Window`: `#161D2A` (dialogs, floating assistant window, popovers)
     - `Primary Accent (Dark Cobalt)`: `#3B7BF6` (slightly lighter/desaturated to avoid vibration against `#0B0E14`)
     - `Primary Ink`: `#F1F5F9` | `Secondary Slate`: `#94A3B8` | `Muted`: `#64748B`
     - `Hairline Border`: `rgba(255, 255, 255, 0.08)` (`#1E2636`)
   - **Semantic Status Tokens (Soft tinted pill background + readable foreground in both themes):**
     - `Ready / Checked-In / Matched`: Emerald (`#10B981` / `#059669`)
     - `Scheduled`: Prodoc Cobalt (`#1D5AE6` / `#3B7BF6`)
     - `Completed`: Neutral Slate (`#64748B`)
     - `Late Fee / Caution`: Amber (`#D97706`)
     - `Allergy / Denied / No-Show`: Rose (`#E11D48`)

2. **Typography & Craft Rules (Ported from `mokinjay` inspirations + `taste-design`):**
   - **Sans:** `Geist` (headings `font-semibold tracking-tight`, body `14px/15px` relaxed).
   - **Mono:** `Geist Mono` (`tabular-nums` mandatory on all `PT-XXXX`, `BK-XXXX`, IST times, phone numbers, latencies `142ms`, and KPI counts).
   - **Table & Chart Discipline:** Horizontal `1px` row dividers only (no vertical cell borders); pill filter chips (`Activity Logs Filters` style); Recharts with dashed horizontal-only gridlines, zero chartjunk, and crisp themed tooltips.
   - **Sticky Safety Strip:** Slim top banner across every authenticated screen: `"SYNTHETIC DATA ONLY — Fictional records for evaluation; no clinical diagnosis or treatment."`

3. **AI Assistant Trigger & Window-in-Window Choreography:**
   - **Bottom-Center Frosted Iridescent Glowing Pill (Matched to Reference `[Image 1]`):**
     - **Placement & Scale:** Fixed at **bottom-center** (`fixed bottom-6 left-1/2 -translate-x-1/2 z-40`), prominently sized (`height: 54px`, `min-width: 210px`, `padding: 7px 22px 7px 8px`, `border-radius: 9999px`) so users notice it immediately on every page without obscuring table rows (pages add `pb-24` bottom safe clearance; `⌘K` keyboard shortcut also toggles it).
     - **Visual Craft:** Frosted translucent liquid-glass capsule (`backdrop-filter: blur(22px) saturate(165%)`, subtle smoky-pearl fill in light mode / translucent slate glass in dark mode) framed by a delicate **prismatic/iridescent 1px rim highlight** (`linear-gradient` specular edge in cobalt, ice-cyan, and warm amber-pearl) and soft ambient elevation shadow.
     - **Left Emblem Orb & Dynamic Label:** Houses a `38px × 38px` glossy dark circular orb with a metallic specular ring and 4-point star emblem (Prodoc Cobalt + warm coral-amber core), followed by crisp medium-weight label **`Ask Prodoc AI`** (or **`Ask AI · PT-0005`** when on a Patient Chart) and chevron indicator.
   - **Window-in-Window Workspace (Layout Ported from Chat Reference `[Image 1]` into Prodoc Cobalt):**
     - Clicking the bottom-center pill springs open a floating dual-pane rounded-2xl window (`width: min(1240px, 90vw)`, `height: min(820px, 85dvh)`, crisp `1px` border + backdrop dim; also accessible via `/assistant` route and expand/close controls in top-right):
     - **Left Sidebar (`256px`, vertical `1px` divider, collapsible on mobile):**
       - Top `Prodoc AI` emblem.
       - Full-width solid Prodoc Cobalt (`#1D5AE6`) **`+ New Chat`** button.
       - Quick nav items: **`Search Chats`** (instant client filter over session titles) and **`Clinic Handbook`** (opens quick list of the 14 FAQ policy docs).
       - **`Recent Chats`** list with history icon / `PT-XXXX` badge per thread.
       - **Bottom-Pinned Role & Privacy Scope Card** (replaces generic SaaS upsell card with a Prodoc Cobalt-tinted card showing active session scope, e.g., *"Dr. Aruna Bhatt · Clinician — Grounded in your permitted patients & clinic handbook"*).
     - **Right Main Canvas — Initial / New Chat State:**
       - Vertically centered hero stack:
         1. `Prodoc AI` emblem.
         2. Personalized 2-line heading: **`Welcome back, {FirstName}!`** / **`What can I help you ` `<span class="text-[#1D5AE6]">with today?</span>`**.
         3. **Spacious 2-Row Rounded-2xl Composer Card (`max-w-2xl`, `min-h-[112px]`):**
            - Top input row with sparkle icon + placeholder (`"Ask about a patient, schedule, open slots, or clinic policy..."`).
            - Bottom action row inside the box: **Left** has a **`+ Pin Patient`** pill button (replaces generic file-attach: opens a quick permitted-patient combobox or displays `[PT-0005 · Meera Krishnan ×]` when launched from a Patient Chart); **Right** has the solid rounded-xl Prodoc Cobalt **Send** button (switches to **Stop** while streaming).
         4. **Centered 2-Row Pill Grid of 4 Role-Aware Starter Prompts** underneath the composer box (generated per role so every suggestion is permitted).
     - **Right Main Canvas — Active Conversation State:**
       - On sending the first query, the hero greeting and starter pills exit cleanly while the 2-row composer **docks smoothly at the bottom** (`transform` spring), opening the scrollable thread above for the Execution Step Trace, typed UI Blocks, cited answer prose, `[D1]` Source Inspector drawer, and Follow-up Chips.

4. **Appointments Dual-Mode (`Board | List` Segmented Toggle):**
   - Shared filter bar works across **both** modes (`Date / Range`, `Clinician` for Admin/Front Desk, `Visit Type`, `Status`, `Patient Search`, `"Hide Completed"` checkbox).

5. **Role-Tailored Industry Dashboards:**
   - Separate operational hierarchy for **Clinic Flow (`admin` / `front_desk`)** vs **Provider Day Sheet (`clinician`)**.

---

## 2. Screen-by-Screen Data & Component Specification

### Screen 1: Login (`/login`)
- **API Calls:** `POST /api/auth/login`, `POST /api/auth/demo-login`
- **Layout (Override Locked from User References `[Image 1]` & `[Image 2]`):**
  - Full-viewport deep midnight-obsidian canvas (`#040711`) with subtle radial cobalt ambient depth.
  - Centered floating split container (`max-w-[1060px]`, `rounded-[28px]`) enclosed with **dark-blue structural borders** (`#1A3F96` / `#132C6B`):
    - **Left Half:** Framed dark-blue artwork panel displaying `/login-hero.webp` (three hands reaching toward the glowing cobalt core), enclosed with an inner dark-blue border ring, authentic **`|Prodoc`** logo wordmark at top-left, and `"Synthetic Data Only · Sunrise Health Clinic"` badge at bottom-left.
    - **Right Half:** Sleek dark login card (`#070B14`) with smooth entrance transitions, pill-rounded dark inputs (`Email`, `Password` w/ visibility toggle), high-contrast pill submit button with inline orbital spinner, and a compact 5-persona quick-evaluation selector (`Nisha Raghavan`, `Amit Solanki`, `Dr. Aruna Bhatt`, `Dr. Balaji Raman`, `Dr. Chitra Menon`) with active spinner feedback.

### Screen 2: Dashboard (`/`)
- **API Call:** `GET /api/dashboard/summary?date=YYYY-MM-DD&window=7d`
- **Admin & Front Desk View ("Clinic Flow & Operations"):**
  - **KPI Strip (5 cards):** `Today's Total`, **`Checked-In & Waiting`** *(live emerald queue badge)*, `Yet to Arrive (Scheduled)`, `Completed Today`, `Cancelled / No-Show`.
  - **Live Clinic Queue Table:** Time (IST mono), `BK-XXXX`, Patient (`Name + PT-code + Allergy rose pill`), Clinician + Room, Visit Type, Status pill, `"Hide completed"` toggle, inline **`Check In`** and **`Cancel`** buttons.
  - **Charts Row (2-col asymmetric grid):**
    1. **Clinician Capacity & Utilization Stacked Bar (`Recharts`):** `Completed / Checked-In / Scheduled / Open Capacity` out of 18 daily slots per doctor (`Dr. Aruna`, `Dr. Balaji`, `Dr. Chitra`).
    2. **Appointment Outcome Donut (`7D` / `30D` toggle):** `Scheduled`, `Checked-In`, `Completed`, `Cancelled`, `No-Show` with right-aligned tabular counts.
- **Clinician View ("Provider Day Sheet" — strictly own permitted data):**
  - **KPI Strip (5 cards):** **`Ready for Me Now (Checked-In)`** *(emerald pulse dot)*, `Remaining Today`, `Completed Today`, `Open Slots Today (x/18)`, `Today's Allergy Alerts`.
  - **"Waiting Outside Room" Priority Strip + My Day Sheet:** Surfaces `checked_in` patients at the top with allergy/chronic intake badges, `Open Chart`, `Ask AI` (opens Window-in-Window pinned to patient), and inline **`Complete Visit`** / **`No-Show`** / **`Cancel`** actions.
  - **Charts Row:**
    1. **My 7-Day Schedule & Open Capacity Bar Chart** (own daily booked vs open slots).
    2. **My Visit Mix Donut** (`New Consultation` vs `Follow-up` vs `Routine Review` + personal attendance rate).

### Screen 3: Patients Directory (`/patients`)
- **API Calls:** `GET /api/patients?q=&primary_clinician=&has_allergies=&page=1`, `GET /api/clinicians`, `POST /api/patients`
- **Controls:** Instant debounced search (`PT-XXXX`, name, phone), pill filter chips (`Primary Clinician`, `Has Allergies`), `+ New Patient` button (`admin` / `front_desk` only).
- **Table Columns:** `Patient Code` (mono), `Patient` (Name, Age/Gender, `Minor` badge if `<18`), `Phone` (mono), `Intake Alerts` (`allergies[]` rose chips / `None`), `Care Assignment` (`Primary Clinician` + `Shared Care` badge if cross-clinician), `Next Appointment` (IST mono or `—`), row click → `/patients/:code`.
- **Create / Edit Modal:** React Hook Form + Zod; auto-requires `guardian_name` if `dob` makes age `< 18`; inline `409 DUPLICATE_PATIENT_WARNING` confirmation banner when matching `name + DOB` exists.

### Screen 4: Patient Chart Detail (`/patients/:patientCode`)
- **API Calls:** `GET /api/patients/:code`, `PATCH /api/patients/:code`, `PATCH /api/appointments/:ref/status`
- **Top Identity & Intake Header:** Name, `PT-XXXX`, DOB + computed age, gender, `blood_group` badge, prominent **`Allergies`** & `Chronic Intake Tags` strip, `Primary Clinician` + Room, action buttons: **`Ask AI about PT-XXXX`** *(opens Window-in-Window pinned to this patient)*, **`Book Visit`**, **`Edit Profile`** (`admin`/`front_desk`).
- **2-Column Body:**
  - **Left (`1fr` — Demographics & Administrative File):** Phone, email, address, Emergency Contact (`name + phone`), Guardian (if `<18`), Insurance reimbursement info.
  - **Right (`2fr` — Longitudinal Visit Timeline):** Upcoming visits highlighted at top + historical visits below (`BK-XXXX`, IST timestamp, clinician, `visit_type`, `reason`, `status`, factual `visit_summary` on completed visits, `cancelled_reason` on cancelled visits, and role/clock-gated status action buttons).

### Screen 5: Appointments Scheduler (`/appointments`)
- **API Calls:** `GET /api/appointments`, `GET /api/appointments/slots`, `POST /api/appointments`, `PATCH /api/appointments/:ref/status`
- **Unified Toolbar:** Segmented **`Board | List`** switcher + Date navigator (`◀ Prev | Today | Next ▶` + calendar picker) + Filter pills (`Clinician` [Admin/FD], `Visit Type`, `Status`, `Patient Search`, `"Hide Completed"`), `+ Book Appointment` CTA.
- **Mode A — `Board` (Day Slot Grid):** `09:00–17:30` IST rows × clinician columns (`admin`/`front_desk` see all 3 doctors; `clinician` sees own Day Sheet column). Booked cells show left status accent bar, patient name, `PT-XXXX`, allergy dot, and quick actions; empty future cells render `+ Open` on hover and open the **Book Modal** prefilled with `(clinician, date, time_ist)`.
- **Mode B — `List` (Multi-Day Filterable Table):** Paginated rows across custom date ranges (`Today`, `Upcoming 30d`, `Past 30d`, `All`) with status transitions.
- **Book Appointment Modal:** Searchable permitted patient combobox → clinician → date (`today..+30d`) → visual 18-slot pill grid (`/slots` showing `Available | Booked | Past`) → `visit_type` (displays policy fee hint: `INR 500` new / `INR 300` follow-up within 15d) → `reason`.
- **Cancel Confirmation Modal (`AlertDialog`):** Displays appointment summary, optional `cancelled_reason` input, yellow **Late Cancellation Fee (`INR 200`)** notice if `< 24h` before `start_at`, and explicit `Confirm Cancellation` button (`confirm_cancellation: true`).

### Screen 6: AI Assistant (Window-in-Window Overlay + `/assistant` Route)
- **API Calls:** `GET /api/chat/sessions`, `GET /api/chat/sessions/:id`, `DELETE /api/chat/sessions/:id`, `POST /api/chat/stream` (SSE via `fetch` + `AbortController`), `GET /api/documents/:slug`
- **Rendered Elements per Turn:**
  1. **Collapsible Execution Trace:** Live `step` pills with status icon (`running`, `done`, `denied`, `failed`) and tabular `duration_ms`.
  2. **Typed Backend UI Blocks:** `patient_card` (with contact details directly from backend), `patient_list`, `appointment_timeline`, `slot_availability`, `status_chart`, `confirmation_card` (if action proposal enabled), `notice` (`denied` / `unsupported`).
  3. **Grounded Answer + `[D1]` Source Chips:** Clicking `[D1]` opens a clean Source Inspector drawer highlighting the exact retrieved FAQ heading & excerpt alongside the parent document.
  4. **Role-Safe Follow-up Chips + Stop / Retry controls.**

### Screen 7: Governance & Audit Log (`/audit` — `admin` only)
- **API Call:** `GET /api/audit/events`
- **Controls (`Activity Logs Filters` style):** Pill filters for `Outcome (All | Denied | Allowed)`, `Channel (UI | AI Assistant)`, `Actor`, `Entity Type`, search by `entity_id` (`PT-0014`, `BK-0009`), instant `Denied Only` quick-toggle for Demo Step 6.
- **Table Columns:** `Timestamp (IST mono)`, `Actor + Role`, `Channel` (`UI` vs `Assistant` badge), `Action` (mono), `Target Entity` (`PT-XXXX` / `clinician:dr_b`), `Outcome` (`ALLOWED` emerald / `DENIED` rose pill), expandable row drawer showing sanitized JSON `details`.

---

## 3. Universal States & Responsiveness
- **Skeletons, Empty & Error States:** Dedicated skeleton layouts matching table/card geometry (never spinning wheels); composed empty states with contextual action button; inline retry banner on API errors.
- **Mobile (`< 768px`):** Sidebar collapses into a slide-out sheet; Window-in-Window Assistant expands to full mobile sheet (`100dvw × 92dvh`) with a drawer toggle for session history; Day Slot Board switches to single-clinician tab switcher so horizontal scroll never breaks.
