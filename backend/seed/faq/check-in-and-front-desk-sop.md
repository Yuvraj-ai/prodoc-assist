# Check-In and Front Desk SOP

This Standard Operating Procedure (SOP) governs how front-desk reception staff manage patient arrivals, identity verification, duplicate-profile warnings, status transitions, and daily queue coordination at Sunrise Health Clinic.

## Arrival and check-in workflow

Patients are advised to arrive **15 minutes** before their scheduled 30-minute slot. Reception staff execute a four-step verification before switching an appointment from `scheduled` to `checked_in`:

1. **Locate Booking:** Look up the `BK-XXXX` booking reference or search by `PT-XXXX` / patient name on the Day Slot Board.
2. **Verify Government Photo ID:** Sight an accepted photo ID (and for patients under 18, verify the accompanying parent or legal guardian's ID and confirm `guardian_name` is populated on file).
3. **Confirm Intake Alerts & Emergency Contact:** Read back the recorded phone number, emergency contact, and any recorded `allergies` badge; apply same-day updates immediately if contact details changed.
4. **Mark `checked_in`:** Click **Check In** on the Day Slot Board or Clinic Flow Queue. Same-day check-in is enabled only on the appointment's calendar date in IST.

Once marked `checked_in`, the slot lights up immediately on the clinician's **Provider Day Sheet** under *"Ready for Me Now"*, signaling that the patient is seated outside the consultation room.

## Duplicate patient registration safeguards

Before creating a new `PT-XXXX` record, the registration system automatically checks whether an existing patient shares the **exact same full name (case-insensitive) and date of birth**.

### Handling a duplicate warning (`409 DUPLICATE_PATIENT_WARNING`)

| Scenario | Front-Desk Action | System Outcome |
| --- | --- | --- |
| Returning patient who forgot their `PT-XXXX` code | Cancel creation modal; open the existing `PT-XXXX` record shown in the warning banner and update phone/address if needed | Preserves longitudinal visit history on one record |
| Genuinely distinct person sharing the same name and DOB | Verify distinct photo ID & phone/address, then click **Confirm Distinct Patient** (`confirm_duplicate = true`) | Issues a fresh sequential `PT-XXXX` code and logs confirmation in `audit_events` |

Reception must **never** create a duplicate record merely because a patient changed their mobile number; edit the existing `PT-XXXX` contact fields instead.

## Status transition responsibilities

Appointment statuses follow a strict, role-enforced lifecycle so clinic utilization and billing records stay accurate:

- **Front Desk (`front_desk`):** Authorized to register/edit patients, book slots across all clinicians, mark same-day arrivals as **`checked_in`**, and process explicit **`cancelled`** requests (recording `cancelled_reason` and informing the patient if the `< 24 hours` `INR 200` late-cancellation fee applies).
- **Clinicians (`clinician`):** Authorized on their own appointments to mark **`checked_in`**, mark **`completed`** (once `now >= start_at`, optionally recording a concise administrative `visit_summary`), mark **`no_show`** (once `now >= start_at` if the patient never checked in), or cancel.
- **Terminal Finality:** Once an appointment reaches **`completed`**, **`cancelled`**, or **`no_show`**, its status is locked permanently; any subsequent visit requires booking a fresh `BK-XXXX` slot.

## Walk-in triage vs scheduled slot priority

Front-desk staff balance pre-booked punctuality with fair access for walk-in Chandanvan residents between **09:00 and 17:30**:

### Slot allocation priority order

1. **Confirmed `BK-XXXX` bookings arriving on time** (15 minutes prior to start) always retain their reserved 30-minute slot.
2. **Same-day open slots** on the Day Slot Board are assigned to walk-ins in exact timestamp order of registration.
3. **Late arrivals (>10 minutes late)** are slotted into the earliest open `30-minute` cell later that day without displacing punctual bookings.

## End-of-day reconciliation checklist (`17:45 – 18:15 IST`)

Before closing Reception Desk 1 each evening, the duty front-desk coordinator completes four reconciliation checks:

### Daily closeout steps

- Confirm no morning or afternoon booking remains stuck in `scheduled` or `checked_in` status; coordinate with Rooms 101, 102, and 103 so attended visits are marked `completed` and unattended slots are closed out accurately.
- Verify that every invoice issued during the day matches settled UPI, card batch, and cash register totals.
- File signed paper consent, record-copy, and correction forms in the locked records cabinet and log pending due dates (`7 business days` for copies, `10 business days` for corrections).
- Confirm wheelchair loans are wiped down with disinfectant and docked beside Reception Desk 1 for the next morning's `09:00` opening.

## Handling system or AI assistant downtime

If the AI assistant service experiences upstream latency or timeout, front-desk staff continue normal operations uninterrupted using the **Patients**, **Appointments (`Board | List`)**, and **Clinic Handbook** tabs directly.
