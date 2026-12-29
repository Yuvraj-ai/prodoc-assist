# Records and Privacy

Sunrise Health Clinic treats patient confidentiality and data governance as foundational obligations. This document explains how administrative and visit records are stored, role-based access rules, retention timelines, how to obtain copies, and how to correct your file.

## How we store records

All patient profiles, appointment histories, and administrative visit summaries are stored electronically in Sunrise Health Clinic's centralized patient management system.

### Role-based access and audit trails

- **Strict Need-to-Know Access:** Front-desk staff access demographic, contact, intake-alert, and scheduling records to coordinate arrivals and bookings. Clinicians can view **only patients under their care** (patients assigned to them as primary clinician, or patients with an active/completed appointment with them) and see **only their own appointments**.
- **Comprehensive Audit Logging:** Every single-patient record lookup, creation, profile edit, appointment status change, AI assistant tool query, and unauthorized access refusal is recorded in an immutable **audit log** (`audit_events`) reviewed by clinic administration.
- **Cancelled Bookings Revoke Shared Access:** If a cover appointment with a secondary clinician is cancelled and no other active/completed visit links that clinician to the patient, shared chart visibility ends immediately.

## How long we keep records

We retain outpatient patient and visit records for **7 years** from the date of the patient's **last recorded visit** at Sunrise Health Clinic.

### Secure disposal after retention window

- For pediatric patients (seen before age 18), records are retained for **7 years** from the last visit or until the patient reaches age 21, whichever is longer.
- Once the **7 years** retention period expires with no subsequent clinic activity, electronic records and associated encrypted backups are permanently purged during our quarterly data-lifecycle sweep.

## Requesting copies

You have the right to obtain an official copy of your own clinic records. To protect against impersonation, record copy requests cannot be fulfilled purely over an unverified phone call.

### Step-by-step copy request process

1. Submit a signed **Record Copy Request Form** in person at the front desk along with your **government-issued photo ID** (for minors under 18, the registered parent or legal guardian submits and signs).
2. Copies are compiled, verified, and ready for collection within **7 business days**.
3. A flat copying and certification charge of **INR 100** applies per request, payable at the front desk when you collect the sealed packet.
4. If you authorize a representative to collect the packet on your behalf, they must carry your signed authorization letter plus both your photo ID copy and their own original government photo ID.

## Privacy and consent

Your personal and visit information is **never** sold, shared for marketing, or disclosed to external employers, relatives, or third-party insurers without your **explicit written consent**, except where Indian statutory law or a valid court/public-health order mandates disclosure.

### Withdrawing consent

- Any third-party disclosure consent you previously signed may be **withdrawn at any time in writing** at the front desk.
- Reception records the withdrawal on your `PT-XXXX` profile **the same day** it is received, blocking any future releases from that moment onward.

## Corrections

If you notice an error in your demographic details, contact information, guardian listing, or administrative visit history, submit a **Record Correction Request** at the front desk.

| Request Type | Processing Timeline | Verification Required |
| --- | --- | --- |
| Phone, email, address, or emergency contact update | **Same day** at reception | Photo ID check at front desk |
| Name spelling, date of birth, or guardian correction | Within **10 business days** | Supporting government ID or birth/guardianship document |
| Administrative visit history / summary dispute | Within **10 business days** | Reviewed with the attending clinician and clinic manager |

All formal correction requests are reviewed and, where verified, applied within **10 business days**. Regardless of whether a disputed entry is amended or retained with an explanatory addendum, you will be notified of the outcome **in writing**.

## Digital security and AI assistant privacy safeguards

Sunrise Health Clinic uses software-enforced safeguards so staff convenience never compromises patient privacy:

### Technical privacy controls in daily operations

- **Database-Level Access Filtering:** Clinician queries filter records inside PostgreSQL via centralized policy rules before data reaches the screen—clinicians never browse other doctors' patient rosters.
- **Contact Redaction Toward External AI Models:** When authorized staff use the clinic's operational AI assistant to summarize schedules or check chart readiness, patient `phone`, `email`, and street `address` fields are stripped before leaving our server and rendered solely from our internal database onto the staff member's screen.
- **Zero Diagnostic Automation:** The clinic's software assistant is restricted strictly to administrative scheduling, handbook lookups, and factual intake display; all clinical judgment rests exclusively with human clinicians.

## Minor-to-adult record transition at age 18

When a pediatric patient registered at Sunrise Health Clinic reaches their **18th birthday**:

### Updating consent and primary contact

1. At the first visit on or after turning 18, the young adult presents their own **government-issued photo ID** at reception.
2. Control over third-party disclosure consent transfers from the parent/guardian to the adult patient.
3. Historical childhood visit records remain intact under the same `PT-XXXX` code for **7 years** continuity, while `primary_clinician` may be updated from Room 103 (Pediatrics) to Room 101 or Room 102.

## Deceased or incapacitated patient record requests

Where a legal heir or court-appointed representative requests certified record copies (`INR 100`, **7 business days**):

- Reception requires the requester's government photo ID plus documentary proof of legal authority or next-of-kin status, reviewed by the Clinic Manager prior to release.
