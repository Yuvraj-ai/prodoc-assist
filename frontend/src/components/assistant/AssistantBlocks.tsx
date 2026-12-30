import { useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Info,
  Phone,
  ShieldAlert,
  UserRound,
} from "lucide-react";
import { ApiRequestError, apiFetch, formatVisitType } from "../../lib/api";
import type {
  AppointmentItem,
  AppointmentStatus,
  AssistantBlock,
  PatientSummary,
} from "../../types/api";
import { StatusBadge } from "../ui/StatusBadge";
import { InlineSpinner } from "../ui/MotionAndLoaders";
import { ConfirmDestructiveModal } from "../ui/ConfirmDestructiveModal";

function ConfirmationCard({ data }: { data: Record<string, unknown> }) {
  const qc = useQueryClient();
  const [state, setState] = useState<"idle" | "submitting" | "done" | "error">(
    "idle"
  );
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);

  const isBooking = data.kind === "book_appointment";

  const handleConfirm = async () => {
    setCancelModalOpen(false);
    setState("submitting");
    try {
      if (isBooking) {
        const created = await apiFetch<AppointmentItem>("/api/appointments", {
          method: "POST",
          body: JSON.stringify({
            patient_code: data.patient_code,
            clinician_key: data.clinician_key,
            date_ist: data.date_ist,
            time_ist: data.time_ist,
            visit_type: data.visit_type,
            reason: data.reason,
          }),
        });
        setResultMsg(
          `Confirmed booking ${created.booking_ref} for ${created.start_at_ist_label}`
        );
      } else {
        await apiFetch(
          `/api/appointments/${String(data.booking_ref)}/status`,
          {
            method: "PATCH",
            body: JSON.stringify({
              status: "cancelled",
              cancelled_reason: data.cancelled_reason || "Cancelled via AI proposal",
              confirm_cancellation: true,
            }),
          }
        );
        setResultMsg(`Cancelled booking ${String(data.booking_ref)}`);
      }
      setState("done");
      await qc.invalidateQueries({ queryKey: ["appointments"] });
      await qc.invalidateQueries({ queryKey: ["dashboard"] });
      await qc.invalidateQueries({ queryKey: ["slots"] });
    } catch (err) {
      setState("error");
      setResultMsg(
        err instanceof ApiRequestError
          ? err.message
          : "Action could not be completed."
      );
    }
  };

  return (
    <div className="rounded-2xl border border-[#1D5AE6]/35 bg-status-info-soft/55 p-4 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-sm text-primary">
          <CalendarCheck className="h-4 w-4" />
          <span>
            {isBooking
              ? "Confirm Appointment Booking"
              : "Confirm Appointment Cancellation"}
          </span>
        </span>
        <span className="rounded-full bg-surface border border-line px-2.5 py-0.5 text-[11px] font-medium">
          Human Confirmation Required
        </span>
      </div>

      <div className="grid sm:grid-cols-2 gap-2 rounded-xl bg-surface border border-line p-3">
        <div>
          <span className="text-ink-subtle">Patient:</span>{" "}
          <span className="font-semibold">
            {String(data.patient_name)} ({String(data.patient_code)})
          </span>
        </div>
        <div>
          <span className="text-ink-subtle">Clinician:</span>{" "}
          <span className="font-medium">{String(data.clinician_name)}</span>
        </div>
        {isBooking ? (
          <>
            <div>
              <span className="text-ink-subtle">Slot (IST):</span>{" "}
              <span className="font-mono-num font-semibold">
                {String(data.date_ist)} · {String(data.time_ist)}
              </span>
            </div>
            <div>
              <span className="text-ink-subtle">Tariff:</span>{" "}
              <span className="font-mono-num font-semibold">
                INR {String(data.estimated_fee_inr)}
              </span>{" "}
              ({formatVisitType(String(data.visit_type))})
            </div>
          </>
        ) : (
          <>
            <div>
              <span className="text-ink-subtle">Booking Ref:</span>{" "}
              <span className="font-mono-num font-semibold">
                {String(data.booking_ref)}
              </span>
            </div>
            <div>
              <span className="text-ink-subtle">Late Fee:</span>{" "}
              <span className="font-mono-num font-semibold">
                {data.late_fee_applies ? "INR 200 (<24h)" : "INR 0"}
              </span>
            </div>
          </>
        )}
      </div>

      {state === "done" ? (
        <div className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300 font-semibold">
          <CheckCircle2 className="h-4 w-4" />
          <span>{resultMsg}</span>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2">
          {state === "error" && (
            <span className="text-rose-600 dark:text-rose-300 font-medium">
              {resultMsg}
            </span>
          )}
          <button
            type="button"
            disabled={state === "submitting"}
            onClick={() => {
              if (isBooking) {
                void handleConfirm();
              } else {
                setCancelModalOpen(true);
              }
            }}
            className={`ml-auto inline-flex items-center gap-1.5 rounded-xl text-white px-3.5 py-2 text-xs font-semibold transition cursor-pointer disabled:opacity-60 ${
              isBooking
                ? "bg-[#1D5AE6] hover:bg-[#1648C7]"
                : "bg-rose-600 hover:bg-rose-700"
            }`}
          >
            {state === "submitting" && <InlineSpinner className="h-3.5 w-3.5" />}
            <span>{isBooking ? "Confirm Booking" : "Confirm Cancellation"}</span>
          </button>
        </div>
      )}

      <ConfirmDestructiveModal
        isOpen={cancelModalOpen}
        title="Confirm Appointment Cancellation?"
        description="This permanently cancels the scheduled slot and records the cancellation in the immutable clinic audit log."
        targetLabel={`${String(data.booking_ref || "")} · ${String(data.patient_name || "")} (${String(data.patient_code || "")})`}
        warningNote={
          data.late_fee_applies
            ? "Within 24 hours of slot start — INR 200 late cancellation fee applies per Sunrise Health policy."
            : null
        }
        confirmLabel="Yes, Cancel Appointment"
        cancelLabel="Keep Appointment"
        loading={state === "submitting"}
        onClose={() => setCancelModalOpen(false)}
        onConfirm={() => void handleConfirm()}
      />
    </div>
  );
}

export function AssistantBlocks({ blocks }: { blocks: AssistantBlock[] }) {
  if (!blocks || blocks.length === 0) return null;

  return (
    <div className="space-y-2.5 my-2">
      {blocks.map((block, idx) => {
        if (block.type === "patient_card") {
          const p = block.data as unknown as PatientSummary;
          return (
            <div
              key={idx}
              className="rounded-2xl border border-line bg-surface p-4 space-y-2.5 shadow-xs"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-xl bg-status-info-soft text-primary flex items-center justify-center shrink-0">
                    <UserRound className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <Link
                        to={`/patients/${p.patient_code}`}
                        className="font-semibold text-sm hover:text-[#1D5AE6]"
                      >
                        {p.name}
                      </Link>
                      <span className="font-mono-num text-xs font-semibold text-primary">
                        {p.patient_code}
                      </span>
                      {p.blood_group && (
                        <span className="font-mono-num text-[11px] border border-line rounded-md px-1.5 py-0.5">
                          {p.blood_group}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-ink-subtle font-mono-num">
                      {p.age}y · {p.gender} · Primary:{" "}
                      {p.primary_clinician?.name}
                    </div>
                  </div>
                </div>
                <span className="text-[10px] font-medium rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 px-2 py-0.5">
                  Backend-Rendered PII Card
                </span>
              </div>

              <div className="grid sm:grid-cols-2 gap-2 text-xs pt-2 border-t border-line">
                <div className="flex items-center gap-1.5 font-mono-num">
                  <Phone className="h-3.5 w-3.5 text-[#1D5AE6]" />
                  <span>{p.phone}</span>
                </div>
                <div className="truncate text-ink-muted">
                  {p.email || "—"}
                </div>
                <div className="sm:col-span-2 text-ink-muted">
                  Address: {p.address}
                </div>
              </div>

              {p.allergies && p.allergies.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {p.allergies.map((a) => (
                    <span
                      key={a}
                      className="inline-flex items-center gap-1 rounded-md bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/25 px-2 py-0.5 text-[11px] font-semibold"
                    >
                      <AlertTriangle className="h-3 w-3" />
                      Allergy: {a}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        }

        if (block.type === "patient_list") {
          const items =
            ((block.data as { items?: PatientSummary[] }).items) || [];
          return (
            <div
              key={idx}
              className="rounded-2xl border border-line bg-surface divide-y divide-line overflow-hidden text-xs"
            >
              {items.map((p) => (
                <div
                  key={p.patient_code}
                  className="px-4 py-2.5 flex items-center justify-between gap-3"
                >
                  <div>
                    <Link
                      to={`/patients/${p.patient_code}`}
                      className="font-semibold hover:text-[#1D5AE6]"
                    >
                      {p.name}
                    </Link>{" "}
                    <span className="font-mono-num text-ink-subtle">
                      ({p.patient_code})
                    </span>
                  </div>
                  <span className="font-mono-num">{p.phone}</span>
                </div>
              ))}
            </div>
          );
        }

        if (block.type === "appointment_timeline") {
          const d = block.data as {
            patient_code?: string;
            patient_name?: string;
            items?: AppointmentItem[];
          };
          const visits = d.items || [];
          return (
            <div
              key={idx}
              className="rounded-2xl border border-line bg-surface p-4 space-y-2 text-xs"
            >
              <div className="font-semibold text-xs text-ink-muted">
                Appointments · {d.patient_name} ({d.patient_code})
              </div>
              {visits.length === 0 ? (
                <div className="text-ink-subtle">
                  No appointments in your scope.
                </div>
              ) : (
                <div className="space-y-2">
                  {visits.slice(0, 5).map((v) => (
                    <div
                      key={v.booking_ref}
                      className="rounded-xl bg-surface-muted border border-line px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-mono-num font-semibold">
                          {v.start_at_ist_label} · {v.booking_ref}
                        </div>
                        <div className="text-ink-muted">
                          {formatVisitType(v.visit_type)} · {v.reason}
                        </div>
                      </div>
                      <StatusBadge status={v.status} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        }

        if (block.type === "slot_availability") {
          const d = block.data as {
            date?: string;
            clinician?: { name?: string; room_number?: string };
            slots?: { time_ist: string; state: string }[];
          };
          const openSlots = (d.slots || []).filter(
            (s) => s.state === "available"
          );
          return (
            <div
              key={idx}
              className="rounded-2xl border border-line bg-surface p-4 space-y-2.5 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  <Clock className="h-3.5 w-3.5 inline mr-1.5 text-[#1D5AE6]" />
                  Open Slots · {d.clinician?.name} ({d.date})
                </span>
                <span className="font-mono-num text-ink-subtle">
                  {openSlots.length} available
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {openSlots.slice(0, 12).map((s) => (
                  <span
                    key={s.time_ist}
                    className="font-mono-num rounded-lg border border-[#1D5AE6]/30 bg-status-info-soft text-primary px-2.5 py-1 font-medium"
                  >
                    {s.time_ist}
                  </span>
                ))}
              </div>
            </div>
          );
        }

        if (block.type === "status_chart") {
          const d = block.data as {
            date_from?: string;
            date_to?: string;
            total_appointments?: number;
            by_status?: Record<string, number>;
          };
          const entries = Object.entries(d.by_status || {});
          return (
            <div
              key={idx}
              className="rounded-2xl border border-line bg-surface p-4 space-y-2.5 text-xs"
            >
              <div className="flex items-center justify-between font-semibold">
                <span>
                  Schedule Summary ({d.date_from} → {d.date_to})
                </span>
                <span className="font-mono-num">
                  Total: {d.total_appointments ?? 0}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {entries.map(([st, cnt]) => (
                  <div
                    key={st}
                    className="inline-flex items-center gap-2 rounded-xl bg-surface-muted border border-line px-3 py-1.5"
                  >
                    <StatusBadge status={st as AppointmentStatus} />
                    <span className="font-mono-num font-bold">{cnt}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        }

        if (block.type === "confirmation_card") {
          return <ConfirmationCard key={idx} data={block.data} />;
        }

        if (block.type === "notice") {
          const d = block.data as {
            kind?: string;
            title?: string;
            message?: string;
          };
          const isDenied = d.kind === "denied";
          return (
            <div
              key={idx}
              className={`rounded-2xl border p-3.5 flex items-start gap-2.5 text-xs ${
                isDenied
                  ? "border-rose-500/35 bg-rose-500/10 text-rose-800 dark:text-rose-200"
                  : "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-200"
              }`}
            >
              {isDenied ? (
                <ShieldAlert className="h-4 w-4 text-rose-500 shrink-0 mt-0.5" />
              ) : (
                <Info className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
              )}
              <div>
                <div className="font-semibold">{d.title || "Notice"}</div>
                <div className="mt-0.5 opacity-90">{d.message}</div>
              </div>
            </div>
          );
        }

        return null;
      })}
    </div>
  );
}
