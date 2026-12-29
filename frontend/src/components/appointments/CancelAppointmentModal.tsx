import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, X } from "lucide-react";
import { ApiRequestError, apiFetch } from "../../lib/api";
import type { AppointmentItem } from "../../types/api";
import { InlineSpinner } from "../ui/MotionAndLoaders";

interface Props {
  appointment: AppointmentItem | null;
  onClose: () => void;
  onCancelled?: () => void;
}

export function CancelAppointmentModal({
  appointment,
  onClose,
  onCancelled,
}: Props) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!appointment) return null;

  const handleConfirm = async () => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await apiFetch(`/api/appointments/${appointment.booking_ref}/status`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "cancelled",
          cancelled_reason: reason.trim() || "Cancelled by clinic staff",
          confirm_cancellation: true,
        }),
      });
      await qc.invalidateQueries({ queryKey: ["appointments"] });
      await qc.invalidateQueries({ queryKey: ["slots"] });
      await qc.invalidateQueries({ queryKey: ["dashboard"] });
      await qc.invalidateQueries({
        queryKey: ["patient", appointment.patient_code],
      });
      onCancelled?.();
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiRequestError
          ? err.message
          : "Could not cancel appointment."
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
      <div className="relative z-10 w-full max-w-md rounded-2xl bg-[var(--bg-raised)] border border-[var(--border-subtle)] p-6 shadow-2xl animate-modal-pop">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)]">
          <h3 className="font-semibold text-base">
            Confirm Appointment Cancellation
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-lg border border-[var(--border-subtle)] flex items-center justify-center cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 rounded-xl bg-[var(--bg-tinted)] border border-[var(--border-subtle)] p-3.5 text-xs space-y-1">
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">Booking Ref</span>
            <span className="font-mono-num font-semibold">
              {appointment.booking_ref}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">Patient</span>
            <span className="font-medium">
              {appointment.patient_name} ({appointment.patient_code})
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">Slot</span>
            <span className="font-mono-num">{appointment.start_at_ist_label}</span>
          </div>
        </div>

        {appointment.late_cancellation_fee_applies && (
          <div className="mt-3.5 rounded-xl border border-amber-500/40 bg-amber-500/12 p-3 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">
                Within 24-Hour Notice Window:
              </span>{" "}
              Per clinic policy, cancelling with less than 24 hours' notice attracts an{" "}
              <span className="font-mono-num font-semibold">INR 200</span> late cancellation fee on the next visit invoice (waivable for emergencies).
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        <div className="mt-4">
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
            Cancellation Reason (optional)
          </label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Patient requested reschedule via phone"
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
          />
        </div>

        <div className="mt-5 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs font-medium cursor-pointer"
          >
            Keep Slot
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleConfirm()}
            className="inline-flex items-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white px-4 py-2 text-xs font-semibold transition disabled:opacity-60 cursor-pointer"
          >
            {submitting && <InlineSpinner className="h-3.5 w-3.5" />}
            <span>Confirm Cancellation</span>
          </button>
        </div>
      </div>
    </div>
  );
}
