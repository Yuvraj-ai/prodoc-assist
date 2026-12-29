export type Role = "admin" | "front_desk" | "clinician";

export interface UserInfo {
  id: number;
  key: string;
  email: string;
  name: string;
  role: Role;
  specialty: string | null;
  room_number: string | null;
}

export interface UserCapabilities {
  can_create_patient: boolean;
  can_edit_patient: boolean;
  can_book_any_clinician: boolean;
  can_complete_appointment: boolean;
  can_view_audit: boolean;
}

export interface SessionPayload {
  user: UserInfo;
  capabilities: UserCapabilities;
}

export interface ClinicianSummary {
  id: number;
  key: string;
  name: string;
  specialty: string | null;
  room_number: string | null;
}

export type AppointmentStatus =
  | "scheduled"
  | "checked_in"
  | "completed"
  | "cancelled"
  | "no_show";

export type VisitType = "new_consultation" | "follow_up" | "routine_review";

export interface AppointmentItem {
  id: number;
  booking_ref: string;
  patient_id: number;
  patient_code: string;
  patient_name: string;
  patient_age: number;
  patient_gender: "female" | "male" | "other";
  patient_allergies: string[];
  clinician_id: number;
  clinician_key: string;
  clinician_name: string;
  clinician_specialty: string | null;
  room_number: string | null;
  start_at: string;
  date_ist: string;
  time_ist: string;
  start_at_ist_label: string;
  duration_minutes: number;
  visit_type: VisitType;
  reason: string;
  status: AppointmentStatus;
  cancelled_reason: string | null;
  visit_summary: string | null;
  late_cancellation_fee_applies: boolean;
  allowed_actions: AppointmentStatus[];
}

export interface PatientSummary {
  id: number;
  patient_code: string;
  name: string;
  dob: string;
  age: number;
  is_minor: boolean;
  gender: "female" | "male" | "other";
  blood_group: string | null;
  phone: string;
  email: string | null;
  address: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
  guardian_name: string | null;
  allergies: string[];
  chronic_tags: string[];
  insurance_provider: string | null;
  primary_clinician: ClinicianSummary;
  is_shared_care: boolean;
  next_appointment_at: string | null;
  next_appointment_ist: string | null;
}

export interface PatientDetail extends PatientSummary {
  appointments: AppointmentItem[];
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface SlotCell {
  time_ist: string;
  start_at_utc: string;
  state: "available" | "booked" | "past" | "unavailable";
}

export interface ClinicianSlotsResponse {
  date: string;
  clinician: ClinicianSummary;
  slots: SlotCell[];
}

export interface DashboardSummary {
  mode: "clinic_flow" | "provider_day_sheet";
  date: string;
  window: string;
  kpis: Record<string, number>;
  today_schedule: AppointmentItem[];
  status_distribution: { status: AppointmentStatus; count: number }[];
  visit_mix?: { visit_type: VisitType; count: number }[];
  load_series: Record<string, string | number | null>[];
}

export interface AuditEventItem {
  id: number;
  user_id: number | null;
  user_key: string | null;
  user_name: string;
  actor_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  outcome: "allowed" | "denied";
  via: "ui" | "assistant";
  details: Record<string, unknown>;
  created_at: string;
  created_at_ist: string;
}

export interface HandbookDocSummary {
  slug: string;
  filename: string;
  title: string;
}

export interface HandbookDocDetail extends HandbookDocSummary {
  is_security_test: boolean;
  chunks: { id: number; chunk_index: number; heading: string; content: string }[];
}

export interface AssistantStep {
  id: string;
  label: string;
  status: "running" | "done" | "denied" | "failed";
  duration_ms: number;
}

export interface AssistantCitation {
  marker: string;
  slug: string;
  filename: string;
  title: string;
  heading: string;
  excerpt: string;
}

export interface AssistantBlock {
  type:
    | "patient_card"
    | "patient_list"
    | "appointment_timeline"
    | "slot_availability"
    | "status_chart"
    | "confirmation_card"
    | "notice";
  data: Record<string, unknown>;
}

export interface ChatSessionSummary {
  id: string;
  title: string;
  context_patient_code: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChatMessageRecord {
  id: number;
  role: "user" | "assistant";
  content: string;
  blocks: AssistantBlock[];
  citations: AssistantCitation[];
  steps: AssistantStep[];
  followups: string[];
  latency_ms: number | null;
  created_at: string;
}
