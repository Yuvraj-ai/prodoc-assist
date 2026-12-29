import type { AppointmentStatus } from "../../types/api";
import { formatStatusLabel } from "../../lib/api";

const STATUS_STYLES: Record<AppointmentStatus, string> = {
  checked_in:
    "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25",
  scheduled:
    "bg-[#1D5AE6]/10 text-[#1D5AE6] dark:text-[#689BFF] border-[#1D5AE6]/25",
  completed:
    "bg-slate-500/12 text-slate-700 dark:text-slate-300 border-slate-500/25",
  cancelled:
    "bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25",
  no_show:
    "bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25",
};

export function StatusBadge({ status }: { status: AppointmentStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
        STATUS_STYLES[status] || STATUS_STYLES.scheduled
      }`}
    >
      {status === "checked_in" && (
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
      )}
      {formatStatusLabel(status)}
    </span>
  );
}
