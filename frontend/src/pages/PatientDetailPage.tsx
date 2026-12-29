import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarPlus,
  CheckCircle2,
  Edit3,
  Phone,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { ApiRequestError, apiFetch, formatVisitType } from "../lib/api";
import type {
  AppointmentItem,
  ClinicianSummary,
  PatientDetail,
} from "../types/api";
import { useAuth } from "../context/AuthContext";
import { useAssistant } from "../context/AssistantContext";
import { StatusBadge } from "../components/ui/StatusBadge";
import { PatientFormModal } from "../components/patients/PatientFormModal";
import { BookAppointmentModal } from "../components/appointments/BookAppointmentModal";
import { CancelAppointmentModal } from "../components/appointments/CancelAppointmentModal";
import { CompleteAppointmentModal } from "../components/appointments/CompleteAppointmentModal";
import { SectionLoader } from "../components/ui/MotionAndLoaders";

export function PatientDetailPage() {
  const { patientCode = "" } = useParams();
  const { session } = useAuth();
  const { openAssistant, setPageContextPatient } = useAssistant();
  const qc = useQueryClient();

  const [editOpen, setEditOpen] = useState(false);
  const [bookOpen, setBookOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<AppointmentItem | null>(
    null
  );
  const [completeTarget, setCompleteTarget] = useState<AppointmentItem | null>(
    null
  );

  const { data: clinicians = [] } = useQuery({
    queryKey: ["clinicians"],
    queryFn: () => apiFetch<ClinicianSummary[]>("/api/clinicians"),
  });

  const {
    data: patient,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["patient", patientCode, session?.user.key],
    queryFn: () => apiFetch<PatientDetail>(`/api/patients/${patientCode}`),
  });

  useEffect(() => {
    if (patient) {
      setPageContextPatient({
        patient_code: patient.patient_code,
        name: patient.name,
      });
    }
    return () => setPageContextPatient(null);
  }, [patient, setPageContextPatient]);

  const statusMut = useMutation({
    mutationFn: async ({
      ref,
      status,
    }: {
      ref: string;
      status: "checked_in" | "no_show";
    }) =>
      apiFetch(`/api/appointments/${ref}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["patient", patientCode] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });

  if (isLoading) {
    return <SectionLoader label={`Opening chart ${patientCode}...`} />;
  }

  if (error || !patient) {
    const msg =
      error instanceof ApiRequestError
        ? error.message
        : "Patient record not found or outside your role scope.";
    return (
      <div className="space-y-4">
        <Link
          to="/patients"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--accent-primary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Patients Directory</span>
        </Link>
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-8 text-center">
          <ShieldAlert className="h-9 w-9 text-rose-500 mx-auto" />
          <h2 className="font-semibold text-base mt-3">{msg}</h2>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Missing and restricted patient IDs return identical responses to prevent ID probing. Unauthorized attempts are logged in Audit Events.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Link
        to="/patients"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--accent-primary)]"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>Back to Patients Directory</span>
      </Link>

      {/* Top Chart Identity & Intake Banner */}
      <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono-num text-sm font-semibold text-[var(--accent-primary)] bg-[var(--bg-accent-wash)] px-2.5 py-0.5 rounded-lg">
                {patient.patient_code}
              </span>
              <h1 className="text-2xl font-semibold tracking-tight">
                {patient.name}
              </h1>
              {patient.blood_group && (
                <span className="font-mono-num text-xs font-semibold rounded-lg border border-[var(--border-subtle)] px-2 py-0.5">
                  Blood {patient.blood_group}
                </span>
              )}
              {patient.is_minor && (
                <span className="rounded-lg bg-[#1D5AE6]/12 text-[#1D5AE6] dark:text-blue-300 px-2 py-0.5 text-xs font-semibold">
                  Minor (&lt;18)
                </span>
              )}
              {patient.is_shared_care && (
                <span className="rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 px-2 py-0.5 text-xs font-semibold">
                  Shared Care
                </span>
              )}
            </div>
            <div className="text-xs text-[var(--text-secondary)] mt-2 font-mono-num">
              DOB {patient.dob} ({patient.age} yrs) · {patient.gender} · Primary:{" "}
              <span className="font-sans font-medium text-[var(--text-primary)]">
                {patient.primary_clinician.name} ({patient.primary_clinician.room_number})
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                openAssistant({
                  patient_code: patient.patient_code,
                  name: patient.name,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D5AE6] hover:bg-[#1648C7] text-white px-4 py-2 text-xs font-semibold transition cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Ask AI about {patient.patient_code}</span>
            </button>
            <button
              type="button"
              onClick={() => setBookOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-tinted)] hover:border-[#1D5AE6] px-3.5 py-2 text-xs font-semibold transition cursor-pointer"
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              <span>Book Visit</span>
            </button>
            {session?.capabilities.can_edit_patient && (
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-3.5 py-2 text-xs font-medium hover:bg-[var(--bg-tinted)] transition cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>Edit Profile</span>
              </button>
            )}
          </div>
        </div>

        {/* Intake Alerts Strip */}
        {(patient.allergies.length > 0 || patient.chronic_tags.length > 0) && (
          <div className="mt-4 pt-4 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-2">
            {patient.allergies.map((alg) => (
              <span
                key={alg}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/25 px-2.5 py-1 text-xs font-semibold"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>Allergy: {alg}</span>
              </span>
            ))}
            {patient.chronic_tags.map((tag) => (
              <span
                key={tag}
                className="rounded-lg bg-[var(--bg-tinted)] border border-[var(--border-subtle)] text-[var(--text-secondary)] px-2.5 py-1 text-xs font-medium"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* 2-Column Body */}
      <div className="grid lg:grid-cols-12 gap-6">
        {/* Left: Demographics, Contacts & Guardianship */}
        <div className="lg:col-span-4 space-y-4">
          <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 space-y-3.5 text-sm">
            <h2 className="font-semibold text-sm uppercase tracking-wider text-[var(--text-muted)]">
              Contact & Administrative File
            </h2>
            <div>
              <div className="text-xs text-[var(--text-muted)]">Phone</div>
              <div className="font-mono-num font-medium flex items-center gap-1.5 mt-0.5">
                <Phone className="h-3.5 w-3.5 text-[#1D5AE6]" />
                <span>{patient.phone}</span>
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--text-muted)]">Email</div>
              <div className="font-medium mt-0.5">{patient.email || "—"}</div>
            </div>
            <div>
              <div className="text-xs text-[var(--text-muted)]">
                Residential Address
              </div>
              <div className="font-medium mt-0.5">{patient.address}</div>
            </div>
            {patient.guardian_name && (
              <div className="pt-3 border-t border-[var(--border-subtle)]">
                <div className="text-xs text-[var(--text-muted)]">
                  Parent / Legal Guardian
                </div>
                <div className="font-semibold mt-0.5">
                  {patient.guardian_name}
                </div>
              </div>
            )}
            <div className="pt-3 border-t border-[var(--border-subtle)]">
              <div className="text-xs text-[var(--text-muted)]">
                Emergency Contact
              </div>
              <div className="font-medium mt-0.5">
                {patient.emergency_contact_name}
              </div>
              <div className="font-mono-num text-xs text-[var(--text-secondary)]">
                {patient.emergency_contact_phone}
              </div>
            </div>
            <div className="pt-3 border-t border-[var(--border-subtle)]">
              <div className="text-xs text-[var(--text-muted)]">
                Insurance (Self-Reimbursement)
              </div>
              <div className="text-xs font-medium mt-0.5">
                {patient.insurance_provider || "Direct Pay (No insurer listed)"}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Longitudinal Appointment Timeline */}
        <div className="lg:col-span-8 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5">
          <div className="flex items-center justify-between pb-4 border-b border-[var(--border-subtle)]">
            <div>
              <h2 className="font-semibold text-base">
                Longitudinal Appointment Timeline
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {session?.user.role === "clinician"
                  ? "Filtered strictly to appointments with you"
                  : "All clinic visits ordered newest first"}
              </p>
            </div>
            <span className="font-mono-num text-xs text-[var(--text-muted)]">
              {patient.appointments.length} visit(s)
            </span>
          </div>

          {patient.appointments.length === 0 ? (
            <div className="py-12 text-center text-sm text-[var(--text-muted)]">
              No appointments recorded in your scope for this patient.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {patient.appointments.map((appt) => (
                <div
                  key={appt.booking_ref}
                  className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-num text-xs font-semibold text-[var(--accent-primary)]">
                        {appt.booking_ref}
                      </span>
                      <span className="font-mono-num text-xs font-medium">
                        {appt.start_at_ist_label}
                      </span>
                      <StatusBadge status={appt.status} />
                    </div>
                    <div className="text-sm font-medium">
                      {formatVisitType(appt.visit_type)} · {appt.clinician_name} (
                      {appt.room_number})
                    </div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      Reason: {appt.reason}
                    </div>
                    {appt.visit_summary && (
                      <div className="mt-1.5 rounded-xl bg-[var(--bg-tinted)] border border-[var(--border-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                        <span className="font-semibold text-[var(--text-primary)]">
                          Visit Summary:
                        </span>{" "}
                        {appt.visit_summary}
                      </div>
                    )}
                    {appt.cancelled_reason && (
                      <div className="text-xs text-amber-600 dark:text-amber-400">
                        Cancelled note: {appt.cancelled_reason}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {appt.allowed_actions.includes("checked_in") && (
                      <button
                        type="button"
                        onClick={() =>
                          statusMut.mutate({
                            ref: appt.booking_ref,
                            status: "checked_in",
                          })
                        }
                        className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-xs font-medium cursor-pointer"
                      >
                        Check In
                      </button>
                    )}
                    {appt.allowed_actions.includes("completed") && (
                      <button
                        type="button"
                        onClick={() => setCompleteTarget(appt)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#1D5AE6] hover:bg-[#1648C7] text-white px-2.5 py-1 text-xs font-medium cursor-pointer"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        <span>Complete</span>
                      </button>
                    )}
                    {appt.allowed_actions.includes("no_show") && (
                      <button
                        type="button"
                        onClick={() =>
                          statusMut.mutate({
                            ref: appt.booking_ref,
                            status: "no_show",
                          })
                        }
                        className="rounded-lg border border-rose-500/30 text-rose-600 dark:text-rose-300 px-2.5 py-1 text-xs font-medium cursor-pointer"
                      >
                        No-Show
                      </button>
                    )}
                    {appt.allowed_actions.includes("cancelled") && (
                      <button
                        type="button"
                        onClick={() => setCancelTarget(appt)}
                        className="rounded-lg border border-[var(--border-subtle)] hover:border-rose-500/40 hover:text-rose-600 px-2.5 py-1 text-xs font-medium cursor-pointer"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <PatientFormModal
        isOpen={editOpen}
        onClose={() => setEditOpen(false)}
        clinicians={clinicians}
        initialPatient={patient}
      />
      <BookAppointmentModal
        isOpen={bookOpen}
        onClose={() => setBookOpen(false)}
        clinicians={clinicians}
        prefillPatientCode={patient.patient_code}
        prefillClinicianKey={
          session?.user.role === "clinician"
            ? session.user.key
            : patient.primary_clinician.key
        }
      />
      <CancelAppointmentModal
        appointment={cancelTarget}
        onClose={() => setCancelTarget(null)}
      />
      <CompleteAppointmentModal
        appointment={completeTarget}
        onClose={() => setCompleteTarget(null)}
      />
    </div>
  );
}
