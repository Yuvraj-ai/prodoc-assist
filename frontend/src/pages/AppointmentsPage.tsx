import { useMemo, useState } from "react";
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
import {
  Table,
  TableFrame,
  TableScrollArea,
  Td,
  Th,
  Tr,
  type SortDirection,
} from "../components/ui/Table";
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
  const [visitTypeFilter, setVisitTypeFilter] = useState("");
  const [specialtyFilter, setSpecialtyFilter] = useState("");
  const [clinicianFilter, setClinicianFilter] = useState("");
  const [clinicianSearch, setClinicianSearch] = useState("");
  const [boardColOffset, setBoardColOffset] = useState(0);
  const [boardShowAllCols, setBoardShowAllCols] = useState(false);
  const [patientFilter, setPatientFilter] = useState("");
  const [hideCompleted, setHideCompleted] = useState(false);
  const [page, setPage] = useState(1);
  const [sortCol, setSortCol] = useState<"slot" | "patient" | "clinician" | "category" | "status">("slot");
  const [sortDir, setSortDir] = useState<SortDirection>("asc");
  const COLS_PER_VIEW = 3;

  const toggleSort = (col: typeof sortCol) => {
    if (sortCol === col) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortCol(col);
      setSortDir("asc");
    }
  };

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

  const uniqueSpecialties = useMemo(() => {
    const set = new Set<string>();
    for (const c of clinicians) {
      if (c.specialty) set.add(c.specialty);
    }
    return Array.from(set).sort();
  }, [clinicians]);

  const filteredClinicians = useMemo(() => {
    if (isClinician) {
      return clinicians.filter((c) => c.key === session?.user.key);
    }
    const q = clinicianSearch.trim().toLowerCase();
    return clinicians.filter((c) => {
      if (clinicianFilter && c.key !== clinicianFilter) return false;
      if (specialtyFilter && c.specialty !== specialtyFilter) return false;
      if (
        q &&
        !c.name.toLowerCase().includes(q) &&
        !(c.room_number || "").toLowerCase().includes(q) &&
        !(c.specialty || "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [
    isClinician,
    clinicians,
    session?.user.key,
    clinicianFilter,
    specialtyFilter,
    clinicianSearch,
  ]);

  const safeOffset =
    boardColOffset >= filteredClinicians.length ? 0 : boardColOffset;
  const visibleClinicians =
    boardShowAllCols || filteredClinicians.length <= COLS_PER_VIEW
      ? filteredClinicians
      : filteredClinicians.slice(safeOffset, safeOffset + COLS_PER_VIEW);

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
  if (visitTypeFilter) params.set("visit_type", visitTypeFilter);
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
      visitTypeFilter,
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
  const sortedItems = useMemo(() => {
    const dir = sortDir === "desc" ? -1 : 1;
    return [...items].sort((a, b) => {
      if (sortCol === "patient") return a.patient_name.localeCompare(b.patient_name) * dir;
      if (sortCol === "clinician") return a.clinician_name.localeCompare(b.clinician_name) * dir;
      if (sortCol === "category") return a.visit_type.localeCompare(b.visit_type) * dir;
      if (sortCol === "status") return a.status.localeCompare(b.status) * dir;
      return a.start_at.localeCompare(b.start_at) * dir;
    });
  }, [items, sortCol, sortDir]);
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

          {!isClinician && uniqueSpecialties.length > 1 && (
            <select
              aria-label="Filter by specialty"
              value={specialtyFilter}
              onChange={(e) => {
                setSpecialtyFilter(e.target.value);
                setClinicianFilter("");
                setBoardColOffset(0);
                setPage(1);
              }}
              className="rounded-xl border border-line bg-canvas px-3 py-2 text-xs font-medium"
            >
              <option value="">All Specialties</option>
              {uniqueSpecialties.map((sp) => (
                <option key={sp} value={sp}>
                  {sp}
                </option>
              ))}
            </select>
          )}

          {!isClinician && (
            <select
              aria-label="Filter by clinician"
              value={clinicianFilter}
              onChange={(e) => {
                setClinicianFilter(e.target.value);
                setBoardColOffset(0);
                setPage(1);
              }}
              className="rounded-xl border border-line bg-canvas px-3 py-2 text-xs font-medium"
            >
              <option value="">All Clinicians ({clinicians.length})</option>
              {clinicians.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name} ({c.room_number})
                </option>
              ))}
            </select>
          )}

          {!isClinician && clinicians.length > 3 && viewMode === "board" && (
            <input
              type="text"
              value={clinicianSearch}
              onChange={(e) => {
                setClinicianSearch(e.target.value);
                setBoardColOffset(0);
              }}
              placeholder="Search doctor / room…"
              className="rounded-xl border border-line bg-canvas px-3 py-2 text-xs w-44"
            />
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
          {/* Column Window Bar when clinic scales beyond 3 doctors */}
          {!isClinician && filteredClinicians.length > COLS_PER_VIEW && (
            <div className="rounded-xl bg-surface border border-line px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-mono-num text-ink-muted">
                {boardShowAllCols
                  ? `Showing all ${filteredClinicians.length} clinicians (horizontal scroll)`
                  : `${safeOffset + 1}–${Math.min(
                      safeOffset + COLS_PER_VIEW,
                      filteredClinicians.length
                    )} of ${filteredClinicians.length} clinicians`}
              </span>
              <div className="inline-flex items-center gap-1.5">
                {!boardShowAllCols && (
                  <>
                    <button
                      type="button"
                      aria-label="Previous clinicians"
                      disabled={safeOffset === 0}
                      onClick={() =>
                        setBoardColOffset((o) => Math.max(0, o - COLS_PER_VIEW))
                      }
                      className="h-7 px-2 rounded-lg border border-line hover:bg-surface-muted disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      <span>Prev</span>
                    </button>
                    <button
                      type="button"
                      aria-label="Next clinicians"
                      disabled={
                        safeOffset + COLS_PER_VIEW >= filteredClinicians.length
                      }
                      onClick={() =>
                        setBoardColOffset((o) =>
                          o + COLS_PER_VIEW < filteredClinicians.length
                            ? o + COLS_PER_VIEW
                            : o
                        )
                      }
                      className="h-7 px-2 rounded-lg border border-line hover:bg-surface-muted disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Next</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setBoardShowAllCols((v) => !v)}
                  className="h-7 px-2.5 rounded-lg border border-line bg-surface-muted/70 hover:text-primary font-medium cursor-pointer"
                >
                  {boardShowAllCols
                    ? "3-column view"
                    : `Scroll all (${filteredClinicians.length})`}
                </button>
              </div>
            </div>
          )}

          <div className="rounded-xl bg-surface border border-line overflow-hidden">
          <div className="max-h-[calc(100dvh-230px)] overflow-auto relative">
          <table className="w-full text-sm border-collapse sm:min-w-[640px]">
            <thead>
              <tr className="bg-surface-muted">
                <th className="sticky top-0 left-0 z-20 bg-surface-muted py-3 px-3 sm:px-4 text-left text-xs font-semibold uppercase tracking-wider text-ink-subtle w-20 sm:w-24 shadow-[inset_0_-1px_0_0_var(--line),inset_-1px_0_0_0_var(--line)]">
                  IST Slot
                </th>
                {visibleClinicians.map((clin, idx) => (
                  <th
                    key={clin.key}
                    className={`sticky top-0 z-10 bg-surface-muted py-3 px-3 sm:px-4 text-left min-w-[260px] shadow-[inset_0_-1px_0_0_var(--line)] ${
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
                  <td className="sticky left-0 z-10 bg-surface py-2.5 px-3 sm:px-4 font-mono-num text-xs font-semibold text-ink-muted align-top shadow-[inset_-1px_0_0_0_var(--line)]">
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
        </div>
      ) : (
        /* Mode B: Filterable Multi-Day List View w/ Sticky & Click-Filterable Headings */
        <TableFrame>
          <TableScrollArea>
            <Table>
              <thead>
                <tr>
                  <Th
                    sortable
                    sortDir={sortCol === "slot" ? sortDir : null}
                    onSort={() => toggleSort("slot")}
                  >
                    Booking & IST Slot
                  </Th>
                  <Th
                    sortable
                    sortDir={sortCol === "patient" ? sortDir : null}
                    onSort={() => toggleSort("patient")}
                  >
                    Patient
                  </Th>
                  <Th
                    sortable
                    sortDir={sortCol === "clinician" ? sortDir : null}
                    onSort={() => toggleSort("clinician")}
                    filterLabel="Clinician"
                    filterOptions={
                      !isClinician
                        ? clinicians.map((c) => ({ value: c.key, label: c.name }))
                        : undefined
                    }
                    filterValue={clinicianFilter}
                    onFilterChange={
                      !isClinician
                        ? (v) => {
                            setClinicianFilter(v);
                            setPage(1);
                          }
                        : undefined
                    }
                  >
                    Clinician
                  </Th>
                  <Th
                    sortable
                    sortDir={sortCol === "category" ? sortDir : null}
                    onSort={() => toggleSort("category")}
                    filterLabel="Category"
                    filterOptions={[
                      { value: "new_consultation", label: "New Consult" },
                      { value: "follow_up", label: "Follow-Up" },
                      { value: "routine_review", label: "Routine" },
                    ]}
                    filterValue={visitTypeFilter}
                    onFilterChange={(v) => {
                      setVisitTypeFilter(v);
                      setPage(1);
                    }}
                  >
                    Category & Reason
                  </Th>
                  <Th
                    sortable
                    sortDir={sortCol === "status" ? sortDir : null}
                    onSort={() => toggleSort("status")}
                    filterLabel="Status"
                    filterOptions={[
                      { value: "scheduled", label: "Scheduled" },
                      { value: "checked_in", label: "Checked In" },
                      { value: "completed", label: "Completed" },
                      { value: "cancelled", label: "Cancelled" },
                      { value: "no_show", label: "No-Show" },
                    ]}
                    filterValue={statusFilter}
                    onFilterChange={(v) => {
                      setStatusFilter(v);
                      setPage(1);
                    }}
                  >
                    Status
                  </Th>
                  <Th numeric>Actions</Th>
                </tr>
              </thead>
              <tbody>
                {sortedItems.length === 0 ? (
                  <Tr>
                    <Td className="py-12 text-center text-ink-subtle" numeric={false}>
                      No appointments match the current filter criteria.
                    </Td>
                  </Tr>
                ) : (
                  sortedItems.map((a) => (
                    <Tr key={a.booking_ref}>
                      <Td mono className="whitespace-nowrap">
                        <div className="font-semibold text-xs text-primary">
                          {a.booking_ref}
                        </div>
                        <div className="text-xs">{a.start_at_ist_label}</div>
                      </Td>
                      <Td>
                        <Link
                          to={`/patients/${a.patient_code}`}
                          className="font-medium hover:text-primary"
                        >
                          {a.patient_name}
                        </Link>
                        <div className="font-mono-num text-xs text-ink-subtle">
                          {a.patient_code}
                        </div>
                      </Td>
                      <Td className="text-xs">
                        <div className="font-medium">{a.clinician_name}</div>
                        <div className="text-ink-subtle">{a.room_number}</div>
                      </Td>
                      <Td className="text-xs">
                        <div className="font-medium">
                          {formatVisitType(a.visit_type)}
                        </div>
                        <div className="text-ink-muted">{a.reason}</div>
                      </Td>
                      <Td className="whitespace-nowrap">
                        <StatusBadge status={a.status} />
                      </Td>
                      <Td numeric className="whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 font-sans">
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
                              className="rounded-lg bg-primary text-primary-fg px-2.5 py-1 text-xs font-medium cursor-pointer"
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
                      </Td>
                    </Tr>
                  ))
                )}
              </tbody>
            </Table>
          </TableScrollArea>
        </TableFrame>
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
