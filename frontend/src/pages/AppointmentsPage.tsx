import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
  Plus,
} from "lucide-react";
import { apiFetch, formatVisitType } from "../lib/api";
import type {
  AppointmentItem,
  ClinicianSummary,
  PaginatedResponse,
} from "../types/api";
import { useAuth } from "../context/AuthContext";
import { StatusBadge } from "../components/ui/StatusBadge";
import { BookAppointmentModal } from "../components/appointments/BookAppointmentModal";
import { CancelAppointmentModal } from "../components/appointments/CancelAppointmentModal";
import { CompleteAppointmentModal } from "../components/appointments/CompleteAppointmentModal";
import { SectionLoader } from "../components/ui/MotionAndLoaders";

const DAILY_SLOTS = Array.from({ length: 18 }, (_, i) => {
  const h = 9 + Math.floor(i / 2);
  const m = i % 2 === 0 ? "00" : "30";
  return `${String(h).padStart(2, "0")}:${m}`;
});

function todayIso(): string {
  const now = new Date();
  const istMs = now.getTime() + 5.5 * 3600 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

function shiftDateIso(dateStr: string, deltaDays: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function AppointmentsPage() {
  const { session } = useAuth();
  const qc = useQueryClient();

  const [viewMode, setViewMode] = useState<"board" | "list">("board");
  const [boardDate, setBoardDate] = useState(todayIso());
  const [statusFilter, setStatusFilter] = useState("");
  const [clinicianFilter, setClinicianFilter] = useState("");
  const [patientFilter, setPatientFilter] = useState("");
  const [hideCompleted, setHideCompleted] = useState(false);
  const [page, setPage] = useState(1);

  const [bookPrefill, setBookPrefill] = useState<{
    open: boolean;
    clinicianKey?: string;
    dateIst?: string;
    timeIst?: string;
  }>({ open: false });
  const [cancelTarget, setCancelTarget] = useState<AppointmentItem | null>(null);
  const [completeTarget, setCompleteTarget] = useState<AppointmentItem | null>(
    null
  );

  const isClinician = session?.user.role === "clinician";

  const { data: clinicians = [] } = useQuery({
    queryKey: ["clinicians"],
    queryFn: () => apiFetch<ClinicianSummary[]>("/api/clinicians"),
  });

  const visibleClinicians = isClinician
    ? clinicians.filter((c) => c.key === session?.user.key)
    : clinicianFilter
    ? clinicians.filter((c) => c.key === clinicianFilter)
    : clinicians;

  const params = new URLSearchParams();
  if (viewMode === "board") {
    params.set("date_from", boardDate);
    params.set("date_to", boardDate);
    params.set("page", "1");
    params.set("page_size", "100");
  } else {
    params.set("page", String(page));
    params.set("page_size", "20");
  }
  if (statusFilter) params.set("status", statusFilter);
  if (!isClinician && clinicianFilter) {
    params.set("clinician_key", clinicianFilter);
  }
  if (patientFilter.trim()) {
    params.set("patient_code", patientFilter.trim());
  }
  if (hideCompleted) {
    params.set("hide_completed", "true");
  }

  const { data, isLoading } = useQuery({
    queryKey: [
      "appointments",
      session?.user.key,
      viewMode,
      boardDate,
      statusFilter,
      clinicianFilter,
      patientFilter,
      hideCompleted,
      page,
    ],
    queryFn: () =>
      apiFetch<PaginatedResponse<AppointmentItem>>(
        `/api/appointments?${params.toString()}`
      ),
  });

  const quickMut = useMutation({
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
      void qc.invalidateQueries({ queryKey: ["appointments"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });

  const items = data?.items || [];
  const activeByClinSlot = new Map<string, AppointmentItem>();
  for (const a of items) {
    if (a.status !== "cancelled") {
      activeByClinSlot.set(`${a.clinician_key}:${a.time_ist}`, a);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-primary">
            09:00–18:00 IST · 30-Minute Consultation Grid
          </div>
          <h1 className="text-2xl font-semibold tracking-tight mt-1">
            Appointments Scheduler
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Segmented Board | List Toggle */}
          <div className="inline-flex rounded-xl border border-line bg-surface p-1">
            <button
              type="button"
              onClick={() => setViewMode("board")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                viewMode === "board"
                  ? "bg-[#1D5AE6] text-white"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>Slot Board</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                viewMode === "list"
                  ? "bg-[#1D5AE6] text-white"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <List className="h-3.5 w-3.5" />
              <span>List View</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              setBookPrefill({
                open: true,
                dateIst: boardDate,
              })
            }
            className="inline-flex items-center gap-2 rounded-xl bg-[#1D5AE6] hover:bg-[#1648C7] text-white px-4 py-2 text-sm font-medium transition cursor-pointer"
          >
            <CalendarPlus className="h-4 w-4" />
            <span>Book Appointment</span>
          </button>
        </div>
      </div>

      {/* Shared Unified Filter Bar */}
      <div className="rounded-2xl bg-surface border border-line p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {viewMode === "board" && (
            <div className="inline-flex items-center gap-1 rounded-xl border border-line bg-canvas p-1">
              <button
                type="button"
                onClick={() => setBoardDate((d) => shiftDateIso(d, -1))}
                className="h-7 w-7 rounded-lg flex items-center justify-center hover:bg-surface-muted cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setBoardDate(todayIso())}
                className="px-2.5 py-1 text-xs font-medium hover:text-[#1D5AE6] cursor-pointer"
              >
                Today
              </button>
              <input
                type="date"
                value={boardDate}
                onChange={(e) => setBoardDate(e.target.value)}
                className="text-xs font-mono-num bg-transparent px-2 py-1 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setBoardDate((d) => shiftDateIso(d, 1))}
                className="h-7 w-7 rounded-lg flex items-center justify-center hover:bg-surface-muted cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {!isClinician && (
            <select
              value={clinicianFilter}
              onChange={(e) => {
                setClinicianFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-line bg-canvas px-3 py-2 text-xs font-medium"
            >
              <option value="">All Clinicians</option>
              {clinicians.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name} ({c.room_number})
                </option>
              ))}
            </select>
          )}

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-line bg-canvas px-3 py-2 text-xs font-medium"
          >
            <option value="">All Statuses</option>
            <option value="scheduled">Scheduled</option>
            <option value="checked_in">Checked In</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
            <option value="no_show">No-Show</option>
          </select>

          <input
            type="text"
            value={patientFilter}
            onChange={(e) => {
              setPatientFilter(e.target.value);
              setPage(1);
            }}
            placeholder="Filter PT-XXXX..."
            className="rounded-xl border border-line bg-canvas px-3 py-2 text-xs font-mono-num w-36"
          />
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-medium text-ink-muted cursor-pointer">
          <input
            type="checkbox"
            checked={hideCompleted}
            onChange={(e) => setHideCompleted(e.target.checked)}
            className="accent-[#1D5AE6]"
          />
          <span>Hide completed</span>
        </label>
      </div>

      {isLoading ? (
        <SectionLoader label="Loading clinic schedule grid..." />
      ) : viewMode === "board" ? (
        /* Mode A: Day Slot Board (Desktop multi-column + Mobile clinician tabs, zero horizontal overflow) */
        <div className="space-y-3">
          {!isClinician && clinicians.length > 1 && (
            <div className="flex sm:hidden gap-1.5 overflow-x-auto pb-1">
              {clinicians.map((c) => {
                const activeKey = clinicianFilter || clinicians[0]?.key;
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setClinicianFilter(c.key)}
                    className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                      activeKey === c.key
                        ? "bg-primary text-primary-fg border-primary"
                        : "bg-surface border-line text-ink-muted"
                    }`}
                  >
                    {c.name.replace("Dr. ", "Dr. ")} · {c.room_number}
                  </button>
                );
              })}
            </div>
          )}
          <div className="rounded-xl bg-surface border border-line overflow-x-auto">
          <table className="w-full text-sm border-collapse sm:min-w-[640px]">
            <thead>
              <tr className="border-b border-line bg-surface-muted/60">
                <th className="py-3 px-3 sm:px-4 text-left text-xs font-semibold uppercase tracking-wider text-ink-subtle w-20 sm:w-24">
                  IST Slot
                </th>
                {visibleClinicians.map((clin, idx) => (
                  <th
                    key={clin.key}
                    className={`py-3 px-3 sm:px-4 text-left ${
                      !clinicianFilter && idx > 0 ? "hidden sm:table-cell" : ""
                    }`}
                  >
                    <div className="font-semibold text-sm text-ink">{clin.name}</div>
                    <div className="text-xs font-normal text-ink-subtle">
                      {clin.specialty} · {clin.room_number}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {DAILY_SLOTS.map((slotTime) => (
                <tr key={slotTime} className="group">
                  <td className="py-2.5 px-3 sm:px-4 font-mono-num text-xs font-semibold text-ink-muted align-top">
                    {slotTime}
                  </td>
                  {visibleClinicians.map((clin, idx) => {
                    const mobileHide =
                      !clinicianFilter && idx > 0 ? "hidden sm:table-cell" : "";
                    const booked = activeByClinSlot.get(
                      `${clin.key}:${slotTime}`
                    );
                    if (!booked) {
                      return (
                        <td key={clin.key} className={`p-1.5 align-top ${mobileHide}`}>
                          <button
                            type="button"
                            onClick={() =>
                              setBookPrefill({
                                open: true,
                                clinicianKey: clin.key,
                                dateIst: boardDate,
                                timeIst: slotTime,
                              })
                            }
                            className="w-full min-h-[50px] rounded-lg border border-dashed border-line hover:border-primary hover:bg-status-info-soft/50 px-3 py-2 text-left text-xs text-ink-subtle hover:text-primary flex items-center justify-between transition cursor-pointer"
                          >
                            <span>Open Slot</span>
                            <span className="inline-flex items-center gap-0.5 font-medium">
                              <Plus className="h-3.5 w-3.5" />
                              Book
                            </span>
                          </button>
                        </td>
                      );
                    }

                    return (
                      <td key={clin.key} className={`p-1.5 align-top ${mobileHide}`}>
                        <div className="rounded-lg border border-line bg-surface-muted/75 p-3 border-l-4 border-l-primary">
                          <div className="flex items-center justify-between gap-2">
                            <Link
                              to={`/patients/${booked.patient_code}`}
                              className="font-semibold text-xs hover:text-[#1D5AE6]"
                            >
                              {booked.patient_name}{" "}
                              <span className="font-mono-num text-ink-subtle">
                                ({booked.patient_code})
                              </span>
                            </Link>
                            <StatusBadge status={booked.status} />
                          </div>
                          <div className="text-[11px] text-ink-muted mt-1 line-clamp-1">
                            {formatVisitType(booked.visit_type)} · {booked.reason}
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {booked.allowed_actions.includes("checked_in") && (
                              <button
                                type="button"
                                onClick={() =>
                                  quickMut.mutate({
                                    ref: booked.booking_ref,
                                    status: "checked_in",
                                  })
                                }
                                className="rounded-md bg-emerald-600 text-white px-2 py-0.5 text-[11px] font-medium cursor-pointer"
                              >
                                Check In
                              </button>
                            )}
                            {booked.allowed_actions.includes("completed") && (
                              <button
                                type="button"
                                onClick={() => setCompleteTarget(booked)}
                                className="inline-flex items-center gap-1 rounded-md bg-[#1D5AE6] text-white px-2 py-0.5 text-[11px] font-medium cursor-pointer"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Complete
                              </button>
                            )}
                            {booked.allowed_actions.includes("cancelled") && (
                              <button
                                type="button"
                                onClick={() => setCancelTarget(booked)}
                                className="rounded-md border border-line-strong px-2 py-0.5 text-[11px] font-medium hover:text-rose-600 cursor-pointer"
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      ) : (
        /* Mode B: Filterable Multi-Day List View */
        <div className="rounded-2xl bg-surface border border-line overflow-hidden">
          {items.length === 0 ? (
            <div className="p-12 text-center text-sm text-ink-subtle">
              No appointments match the current filter criteria.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle uppercase tracking-wider">
                    <th className="py-3 px-5">Booking & IST Slot</th>
                    <th className="py-3 px-4">Patient</th>
                    <th className="py-3 px-4">Clinician</th>
                    <th className="py-3 px-4">Category & Reason</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {items.map((a) => (
                    <tr
                      key={a.booking_ref}
                      className="hover:bg-surface-muted/60"
                    >
                      <td className="py-3.5 px-5 whitespace-nowrap">
                        <div className="font-mono-num font-semibold text-xs text-primary">
                          {a.booking_ref}
                        </div>
                        <div className="font-mono-num text-xs">
                          {a.start_at_ist_label}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <Link
                          to={`/patients/${a.patient_code}`}
                          className="font-medium hover:text-[#1D5AE6]"
                        >
                          {a.patient_name}
                        </Link>
                        <div className="font-mono-num text-xs text-ink-subtle">
                          {a.patient_code}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <div className="font-medium">{a.clinician_name}</div>
                        <div className="text-ink-subtle">
                          {a.room_number}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <div className="font-medium">
                          {formatVisitType(a.visit_type)}
                        </div>
                        <div className="text-ink-muted">
                          {a.reason}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <StatusBadge status={a.status} />
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {a.allowed_actions.includes("checked_in") && (
                            <button
                              type="button"
                              onClick={() =>
                                quickMut.mutate({
                                  ref: a.booking_ref,
                                  status: "checked_in",
                                })
                              }
                              className="rounded-lg bg-emerald-600 text-white px-2.5 py-1 text-xs font-medium cursor-pointer"
                            >
                              Check In
                            </button>
                          )}
                          {a.allowed_actions.includes("completed") && (
                            <button
                              type="button"
                              onClick={() => setCompleteTarget(a)}
                              className="rounded-lg bg-[#1D5AE6] text-white px-2.5 py-1 text-xs font-medium cursor-pointer"
                            >
                              Complete
                            </button>
                          )}
                          {a.allowed_actions.includes("cancelled") && (
                            <button
                              type="button"
                              onClick={() => setCancelTarget(a)}
                              className="rounded-lg border border-line px-2.5 py-1 text-xs font-medium hover:text-rose-600 cursor-pointer"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <BookAppointmentModal
        isOpen={bookPrefill.open}
        onClose={() => setBookPrefill({ open: false })}
        clinicians={clinicians}
        prefillClinicianKey={bookPrefill.clinicianKey}
        prefillDateIst={bookPrefill.dateIst}
        prefillTimeIst={bookPrefill.timeIst}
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
