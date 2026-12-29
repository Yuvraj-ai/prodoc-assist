import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarPlus, IndianRupee, X } from "lucide-react";
import { ApiRequestError, apiFetch } from "../../lib/api";
import type {
  AppointmentItem,
  ClinicianSlotsResponse,
  ClinicianSummary,
  PaginatedResponse,
  PatientSummary,
  VisitType,
} from "../../types/api";
import { useAuth } from "../../context/AuthContext";
import { InlineSpinner } from "../ui/MotionAndLoaders";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  clinicians: ClinicianSummary[];
  prefillPatientCode?: string;
  prefillClinicianKey?: string;
  prefillDateIst?: string;
  prefillTimeIst?: string;
  onBooked?: (appt: AppointmentItem) => void;
}

function getTomorrowIst(): string {
  const d = new Date(Date.now() + 24 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

export function BookAppointmentModal({
  isOpen,
  onClose,
  clinicians,
  prefillPatientCode,
  prefillClinicianKey,
  prefillDateIst,
  prefillTimeIst,
  onBooked,
}: Props) {
  const { session } = useAuth();
  const qc = useQueryClient();

  const isClinician = session?.user.role === "clinician";
  const defaultClinKey = isClinician
    ? session!.user.key
    : prefillClinicianKey || clinicians[0]?.key || "dr_a";

  const [patientSearch, setPatientSearch] = useState("");
  const [patientCode, setPatientCode] = useState(prefillPatientCode || "");
  const [clinicianKey, setClinicianKey] = useState(defaultClinKey);
  const [dateIst, setDateIst] = useState(prefillDateIst || getTomorrowIst());
  const [timeIst, setTimeIst] = useState(prefillTimeIst || "");
  const [visitType, setVisitType] = useState<VisitType>("follow_up");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setPatientCode(prefillPatientCode || "");
      setClinicianKey(
        isClinician
          ? session!.user.key
          : prefillClinicianKey || clinicians[0]?.key || "dr_a"
      );
      setDateIst(prefillDateIst || getTomorrowIst());
      setTimeIst(prefillTimeIst || "");
      setReason("");
      setErrorMsg(null);
    }
  }, [
    isOpen,
    prefillPatientCode,
    prefillClinicianKey,
    prefillDateIst,
    prefillTimeIst,
    isClinician,
    session,
    clinicians,
  ]);

  const { data: patientOptions } = useQuery({
    queryKey: ["patients-picker", patientSearch],
    queryFn: () =>
      apiFetch<PaginatedResponse<PatientSummary>>(
        `/api/patients?q=${encodeURIComponent(patientSearch)}&page=1&page_size=20`
      ),
    enabled: isOpen && !prefillPatientCode,
  });

  const { data: slotsData, isLoading: loadingSlots } = useQuery({
    queryKey: ["slots", clinicianKey, dateIst],
    queryFn: () =>
      apiFetch<ClinicianSlotsResponse>(
        `/api/appointments/slots?clinician_key=${encodeURIComponent(
          clinicianKey
        )}&date=${encodeURIComponent(dateIst)}`
      ),
    enabled: isOpen && Boolean(clinicianKey) && Boolean(dateIst),
  });

  if (!isOpen) return null;

  const estimatedFee = visitType === "follow_up" ? 300 : 500;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patientCode) {
      setErrorMsg("Please select a patient.");
      return;
    }
    if (!timeIst) {
      setErrorMsg("Please select an available 30-minute IST time slot.");
      return;
    }
    if (reason.trim().length < 3) {
      setErrorMsg("Please enter a concise reason for the visit.");
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);
    try {
      const created = await apiFetch<AppointmentItem>("/api/appointments", {
        method: "POST",
        body: JSON.stringify({
          patient_code: patientCode,
          clinician_key: clinicianKey,
          date_ist: dateIst,
          time_ist: timeIst,
          visit_type: visitType,
          reason: reason.trim(),
        }),
      });
      await qc.invalidateQueries({ queryKey: ["appointments"] });
      await qc.invalidateQueries({ queryKey: ["slots"] });
      await qc.invalidateQueries({ queryKey: ["dashboard"] });
      await qc.invalidateQueries({ queryKey: ["patient", patientCode] });
      onBooked?.(created);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiRequestError ? err.message : "Could not book slot."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-xl max-h-[90dvh] overflow-y-auto rounded-2xl bg-[var(--bg-raised)] border border-[var(--border-subtle)] p-6 shadow-2xl animate-modal-pop">
        <div className="flex items-center justify-between pb-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-[var(--bg-accent-wash)] text-[var(--accent-primary)] flex items-center justify-center">
              <CalendarPlus className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold">
                Schedule Outpatient Appointment
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                30-minute IST slots (`09:00–17:30`) · Max 30 days ahead
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-lg border border-[var(--border-subtle)] flex items-center justify-center cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {errorMsg && (
          <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          {/* Patient Selection */}
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Patient *
            </label>
            {prefillPatientCode ? (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-tinted)] px-3.5 py-2 text-sm font-mono-num font-medium">
                {prefillPatientCode}
              </div>
            ) : (
              <div className="space-y-2">
                <input
                  type="text"
                  value={patientSearch}
                  onChange={(e) => setPatientSearch(e.target.value)}
                  placeholder="Filter by name or PT-XXXX..."
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                />
                <select
                  value={patientCode}
                  onChange={(e) => setPatientCode(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
                >
                  <option value="">Select permitted patient...</option>
                  {(patientOptions?.items || []).map((p) => (
                    <option key={p.patient_code} value={p.patient_code}>
                      {p.patient_code} — {p.name} ({p.age}y, {p.gender})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Clinician *
              </label>
              <select
                value={clinicianKey}
                disabled={isClinician}
                onChange={(e) => {
                  setClinicianKey(e.target.value);
                  setTimeIst("");
                }}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm disabled:opacity-70"
              >
                {clinicians.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.name} · {c.room_number}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Date (IST, up to +30 days) *
              </label>
              <input
                type="date"
                value={dateIst}
                onChange={(e) => {
                  setDateIst(e.target.value);
                  setTimeIst("");
                }}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm font-mono-num"
              />
            </div>
          </div>

          {/* 18-Slot Visual IST Grid */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-[var(--text-secondary)]">
                Available 30-Minute IST Slots *
              </label>
              {loadingSlots && (
                <InlineSpinner className="h-3.5 w-3.5 text-[#1D5AE6]" />
              )}
            </div>
            <div className="grid grid-cols-6 gap-1.5">
              {(slotsData?.slots || []).map((slot) => {
                const isAvail = slot.state === "available";
                const selected = timeIst === slot.time_ist;
                return (
                  <button
                    key={slot.time_ist}
                    type="button"
                    disabled={!isAvail}
                    onClick={() => setTimeIst(slot.time_ist)}
                    className={`rounded-lg py-1.5 text-xs font-mono-num font-medium border transition ${
                      selected
                        ? "bg-[#1D5AE6] text-white border-[#1D5AE6]"
                        : isAvail
                        ? "bg-[var(--bg-canvas)] border-[var(--border-subtle)] hover:border-[#1D5AE6] text-[var(--text-primary)] cursor-pointer"
                        : slot.state === "booked"
                        ? "bg-rose-500/8 border-rose-500/20 text-rose-500/70 line-through cursor-not-allowed"
                        : "bg-[var(--bg-tinted)] border-transparent text-[var(--text-muted)] opacity-50 cursor-not-allowed"
                    }`}
                  >
                    {slot.time_ist}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Visit Type + Published Tariff Hint */}
          <div className="grid sm:grid-cols-2 gap-3.5 items-end">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Visit Category *
              </label>
              <select
                value={visitType}
                onChange={(e) => setVisitType(e.target.value as VisitType)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              >
                <option value="new_consultation">New Consultation</option>
                <option value="follow_up">Follow-Up (within 15 days)</option>
                <option value="routine_review">Routine Review</option>
              </select>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-tinted)] px-3.5 py-2 flex items-center justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Published Tariff:</span>
              <span className="font-mono-num font-semibold text-[var(--accent-primary)] inline-flex items-center">
                <IndianRupee className="h-3 w-3" />
                {estimatedFee}
              </span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Visit Reason *
            </label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Follow-up blood pressure and lab report check"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
          </div>

          <div className="pt-4 border-t border-[var(--border-subtle)] flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-[#1D5AE6] hover:bg-[#1648C7] text-white px-4 py-2 text-xs font-semibold transition disabled:opacity-60 cursor-pointer"
            >
              {submitting && <InlineSpinner className="h-3.5 w-3.5" />}
              <span>Confirm Booking</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
