import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, X } from "lucide-react";
import { ApiRequestError, apiFetch } from "../../lib/api";
import type { AppointmentItem } from "../../types/api";
import { InlineSpinner } from "../ui/MotionAndLoaders";

interface Props {
  appointment: AppointmentItem | null;
  onClose: () => void;
}

export function CompleteAppointmentModal({ appointment, onClose }: Props) {
  const qc = useQueryClient();
  const [summary, setSummary] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!appointment) return null;

  const handleComplete = async () => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await apiFetch(`/api/appointments/${appointment.booking_ref}/status`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "completed",
          visit_summary: summary.trim() || null,
        }),
      });
      await qc.invalidateQueries({ queryKey: ["appointments"] });
      await qc.invalidateQueries({ queryKey: ["dashboard"] });
      await qc.invalidateQueries({
        queryKey: ["patient", appointment.patient_code],
      });
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiRequestError
          ? err.message
          : "Unable to complete visit."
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
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
            <h3 className="font-semibold text-base">
              Complete Visit · {appointment.booking_ref}
            </h3>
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
          <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        <div className="mt-4">
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
            Administrative Visit Summary (non-diagnostic, optional)
          </label>
          <textarea
            rows={3}
            maxLength={500}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="e.g. Completed scheduled review; reimbursement packet requested at reception."
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-sm"
          />
        </div>

        <div className="mt-5 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs font-medium cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleComplete()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#1D5AE6] hover:bg-[#1648C7] text-white px-4 py-2 text-xs font-semibold transition disabled:opacity-60 cursor-pointer"
          >
            {submitting && <InlineSpinner className="h-3.5 w-3.5" />}
            <span>Mark Completed</span>
          </button>
        </div>
      </div>
    </div>
  );
}
