import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  Clock,
  RefreshCw,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { apiFetch, formatStatusLabel, formatVisitType } from "../lib/api";
import type { AppointmentItem, DashboardSummary } from "../types/api";
import { useAuth } from "../context/AuthContext";
import { useAssistant } from "../context/AssistantContext";
import { Badge, StatusBadge } from "../components/ui/StatusBadge";
import { Button } from "../components/ui/Button";
import {
  HorizontalBreakdown,
  Legend,
  Sparkline,
  StackedBars,
  type ChartSeries,
} from "../components/ui/Charts";
import {
  Table,
  TableFrame,
  TableScrollArea,
  Td,
  Th,
  Tr,
  type SortDirection,
} from "../components/ui/Table";
import { SectionLoader } from "../components/ui/MotionAndLoaders";
import { cn } from "../lib/utils";

const STATUS_HEX: Record<string, string> = {
  scheduled: "#1D5AE6",
  checked_in: "#10B981",
  completed: "#64748B",
  cancelled: "#F59E0B",
  no_show: "#EF4444",
  new_consultation: "#1D5AE6",
  follow_up: "#10B981",
  routine_review: "#6366F1",
};

function Panel({
  title,
  subtitle,
  right,
  children,
  className,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn("rounded-xl border border-line bg-surface p-5", className)}
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[14px] font-semibold text-ink">{title}</h2>
          {subtitle && (
            <p className="text-[11.5px] text-ink-subtle mt-0.5">{subtitle}</p>
          )}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

function KpiTile({
  label,
  value,
  sub,
  sparkValues,
  sparkColor = "#1D5AE6",
  highlight = false,
}: {
  label: string;
  value: string | number;
  sub: string;
  sparkValues: number[];
  sparkColor?: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border bg-surface px-4 py-3.5 transition-colors",
        highlight ? "border-status-success/40" : "border-line"
      )}
    >
      <p className="text-[12.5px] text-ink-muted">{label}</p>
      <div className="mt-1.5 flex items-end justify-between gap-2">
        <p className="font-mono-num text-2xl font-semibold leading-tight text-ink">
          {value}
        </p>
        <Sparkline values={sparkValues} color={sparkColor} />
      </div>
      <p className="mt-1.5 text-[11.5px] text-ink-subtle">{sub}</p>
    </div>
  );
}

export function DashboardPage() {
  const { session } = useAuth();
  const { openAssistant } = useAssistant();
  const qc = useQueryClient();
  const [windowSpan, setWindowSpan] = useState<"7d" | "30d">("7d");
  const [hideCompleted, setHideCompleted] = useState(false);
  const [sortCol, setSortCol] = useState<"time" | "patient" | "clinician" | "category" | "status">("time");
  const [sortDir, setSortDir] = useState<SortDirection>("asc");
  const [statusColFilter, setStatusColFilter] = useState("");
  const [clinColFilter, setClinColFilter] = useState("");
  const [catColFilter, setCatColFilter] = useState("");

  const toggleSort = (col: typeof sortCol) => {
    if (sortCol === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortCol(col);
      setSortDir("asc");
    }
  };

  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ["dashboard", session?.user.key, windowSpan],
    queryFn: () =>
      apiFetch<DashboardSummary>(`/api/dashboard/summary?window=${windowSpan}`),
  });

  const quickStatusMutation = useMutation({
    mutationFn: async ({
      bookingRef,
      status,
    }: {
      bookingRef: string;
      status: "checked_in" | "completed" | "no_show";
    }) =>
      apiFetch(`/api/appointments/${bookingRef}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
      void qc.invalidateQueries({ queryKey: ["appointments"] });
    },
  });

  const uniqueClinicians = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of data?.today_schedule || []) {
      map.set(r.clinician_key, r.clinician_name);
    }
    return Array.from(map.entries()).map(([value, label]) => ({ value, label }));
  }, [data?.today_schedule]);

  const scheduleRows = useMemo(() => {
    const base = data?.today_schedule || [];
    const filtered = base.filter((r) => {
      if (hideCompleted && r.status === "completed") return false;
      if (statusColFilter && r.status !== statusColFilter) return false;
      if (clinColFilter && r.clinician_key !== clinColFilter) return false;
      if (catColFilter && r.visit_type !== catColFilter) return false;
      return true;
    });
    const dir = sortDir === "desc" ? -1 : 1;
    return [...filtered].sort((a, b) => {
      if (sortCol === "patient") return a.patient_name.localeCompare(b.patient_name) * dir;
      if (sortCol === "clinician") return a.clinician_name.localeCompare(b.clinician_name) * dir;
      if (sortCol === "category") return a.visit_type.localeCompare(b.visit_type) * dir;
      if (sortCol === "status") return a.status.localeCompare(b.status) * dir;
      return a.time_ist.localeCompare(b.time_ist) * dir;
    });
  }, [
    data?.today_schedule,
    hideCompleted,
    statusColFilter,
    clinColFilter,
    catColFilter,
    sortCol,
    sortDir,
  ]);

  if (isLoading) {
    return <SectionLoader label="Synchronizing live clinic schedule & room capacity…" />;
  }

  if (isError || !data) {
    return (
      <div className="rounded-xl border border-status-error/30 bg-status-error-soft p-5 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-status-error">
            Could not load operational dashboard
          </h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Verify database connection and try again.
          </p>
        </div>
        <Button size="sm" onClick={() => void refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  const isProviderMode = data.mode === "provider_day_sheet";
  const readyPatients = data.today_schedule.filter(
    (r) => r.status === "checked_in"
  );

  const buckets = data.load_series.map((r) => String(r.label ?? ""));
  const barSeries: ChartSeries[] = isProviderMode
    ? [
        {
          key: "completed",
          label: "Completed",
          color: "#64748B",
          values: data.load_series.map((r) => Number(r.completed ?? 0)),
        },
        {
          key: "scheduled",
          label: "Scheduled / Checked-In",
          color: "#1D5AE6",
          values: data.load_series.map((r) => Number(r.scheduled ?? 0)),
        },
        {
          key: "open_slots",
          label: "Open Capacity",
          color: "rgba(148, 163, 184, 0.28)",
          values: data.load_series.map((r) => Number(r.open_slots ?? 0)),
        },
      ]
    : [
        {
          key: "completed",
          label: "Completed",
          color: "#64748B",
          values: data.load_series.map((r) => Number(r.completed ?? 0)),
        },
        {
          key: "checked_in",
          label: "Checked In",
          color: "#10B981",
          values: data.load_series.map((r) => Number(r.checked_in ?? 0)),
        },
        {
          key: "scheduled",
          label: "Scheduled",
          color: "#1D5AE6",
          values: data.load_series.map((r) => Number(r.scheduled ?? 0)),
        },
        {
          key: "open_slots",
          label: "Open Slots",
          color: "rgba(148, 163, 184, 0.28)",
          values: data.load_series.map((r) => Number(r.open_slots ?? 0)),
        },
      ];

  const sparkBase = data.load_series.map(
    (r) => Number(r.scheduled ?? 0) + Number(r.completed ?? 0)
  );

  const kpiCards = isProviderMode
    ? [
        {
          label: "Ready for Me Now",
          value: data.kpis.ready_checked_in_now ?? 0,
          sub: "Checked in outside room",
          color: "#10B981",
          highlight: (data.kpis.ready_checked_in_now ?? 0) > 0,
        },
        {
          label: "Remaining Today",
          value: data.kpis.remaining_scheduled_today ?? 0,
          sub: "Scheduled slots ahead",
          color: "#1D5AE6",
          highlight: false,
        },
        {
          label: "Completed Today",
          value: data.kpis.completed_today ?? 0,
          sub: "Consultations closed",
          color: "#64748B",
          highlight: false,
        },
        {
          label: "Open Slots Today",
          value: `${data.kpis.open_slots_today ?? 0}/18`,
          sub: "09:00–17:30 IST capacity",
          color: "#1D5AE6",
          highlight: false,
        },
        {
          label: "Allergy Alerts",
          value: data.kpis.allergy_alerts_today ?? 0,
          sub: "Patients w/ recorded allergies",
          color: "#EF4444",
          highlight: false,
        },
      ]
    : [
        {
          label: "Today's Clinic Visits",
          value: data.kpis.today_total ?? 0,
          sub: "Across Rooms 101–103",
          color: "#1D5AE6",
          highlight: false,
        },
        {
          label: "Checked-In & Waiting",
          value: data.kpis.waiting_or_checked_in ?? 0,
          sub: "Live lounge queue",
          color: "#10B981",
          highlight: (data.kpis.waiting_or_checked_in ?? 0) > 0,
        },
        {
          label: "Yet to Arrive",
          value: data.kpis.scheduled_upcoming_today ?? 0,
          sub: "Scheduled later today",
          color: "#1D5AE6",
          highlight: false,
        },
        {
          label: "Completed Today",
          value: data.kpis.completed_today ?? 0,
          sub: "Checked out",
          color: "#64748B",
          highlight: false,
        },
        {
          label: "Cancelled / No-Show",
          value: data.kpis.cancelled_or_no_show_today ?? 0,
          sub: "Released or missed",
          color: "#EF4444",
          highlight: false,
        },
      ];

  const breakdownItems =
    isProviderMode && data.visit_mix
      ? data.visit_mix.map((v) => ({
          key: v.visit_type,
          label: formatVisitType(v.visit_type),
          count: v.count,
          color: STATUS_HEX[v.visit_type] || "#1D5AE6",
        }))
      : data.status_distribution.map((s) => ({
          key: s.status,
          label: formatStatusLabel(s.status),
          count: s.count,
          color: STATUS_HEX[s.status] || "#1D5AE6",
        }));

  return (
    <div
      className={cn(
        "space-y-5",
        isFetching && "opacity-85 transition-opacity duration-150"
      )}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Badge variant="outline">
              {isProviderMode
                ? `Provider Day Sheet · ${session?.user.room_number || ""}`
                : "Clinic Flow & Operations"}
            </Badge>
            <span className="font-mono-num text-xs text-ink-subtle">
              {data.date}
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink mt-1.5">
            {isProviderMode
              ? `Welcome, ${session?.user.name}`
              : "Sunrise Health Clinic Operations"}
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void refetch()}
            aria-label="Refresh dashboard"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-ink-muted hover:text-ink transition-colors cursor-pointer"
          >
            <RefreshCw
              className={cn("h-4 w-4", isFetching && "animate-spin")}
            />
          </button>

          {/* Segmented Window Control */}
          <div
            role="group"
            aria-label="Analytics window"
            className="inline-flex rounded-lg border border-line bg-surface p-0.5"
          >
            {(["7d", "30d"] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setWindowSpan(w)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-[12px] transition-colors cursor-pointer",
                  windowSpan === w
                    ? "bg-surface-muted font-medium text-ink"
                    : "text-ink-muted hover:text-ink"
                )}
              >
                {w.toUpperCase()}
              </button>
            ))}
          </div>

          <Link to="/appointments">
            <Button size="md">
              <CalendarPlus className="w-4 h-4" />
              <span>Schedule</span>
            </Button>
          </Link>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {kpiCards.map((c) => (
          <KpiTile
            key={c.label}
            label={c.label}
            value={c.value}
            sub={c.sub}
            sparkValues={sparkBase.length >= 2 ? sparkBase : [2, 4, 3, 5]}
            sparkColor={c.color}
            highlight={c.highlight}
          />
        ))}
      </div>

      {/* Clinician Priority Strip: Checked-In Patients Waiting Outside Room */}
      {isProviderMode && readyPatients.length > 0 && (
        <div className="rounded-xl border border-status-success/35 bg-status-success-soft px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-in">
          <div className="flex items-center gap-3">
            <UserCheck className="w-5 h-5 text-status-success shrink-0" />
            <div>
              <p className="text-[11.5px] font-semibold uppercase tracking-wider text-status-success">
                Checked-In & Waiting Outside {session?.user.room_number}
              </p>
              <p className="text-[13px] font-medium text-ink mt-0.5">
                {readyPatients
                  .map(
                    (p) =>
                      `${p.patient_name} (${p.patient_code} · ${p.time_ist})`
                  )
                  .join("  ·  ")}
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={() =>
              openAssistant(
                {
                  patient_code: readyPatients[0].patient_code,
                  name: readyPatients[0].patient_name,
                },
                `Prep me for ${readyPatients[0].patient_code}'s chart and intake alerts.`
              )
            }
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Prep Next Chart with AI</span>
          </Button>
        </div>
      )}

      {/* Analytics Panels Row (Mokinjay StackedBars + HorizontalBreakdown) */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Panel
          className="lg:col-span-7"
          title={
            isProviderMode
              ? "My 7-Day Consultation Workload & Open Capacity"
              : "Today's Room Capacity & Utilization (18 Slots / Clinician)"
          }
          subtitle={
            isProviderMode
              ? "Strictly scoped to your own Room schedule"
              : "Completed, checked-in, scheduled, and open 30-minute slots"
          }
        >
          <StackedBars buckets={buckets} series={barSeries} height={184} />
          <Legend
            items={barSeries.map((s) => ({ label: s.label, color: s.color }))}
          />
        </Panel>

        <Panel
          className="lg:col-span-5"
          title={
            isProviderMode && data.visit_mix
              ? `My Visit Category Mix (${windowSpan.toUpperCase()})`
              : `Appointment Outcomes (${windowSpan.toUpperCase()})`
          }
          subtitle={
            isProviderMode
              ? "New consultations vs 15-day follow-ups vs routine reviews"
              : "Clinic-wide schedule distribution across selected window"
          }
        >
          <HorizontalBreakdown items={breakdownItems} />
        </Panel>
      </div>

      {/* Today's Live Queue / Day Sheet Table */}
      <TableFrame>
        <div className="px-4 py-3 border-b border-line flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[14px] font-semibold text-ink">
              {isProviderMode ? "My Today's Day Sheet" : "Today's Clinic Queue"}
            </h2>
            <p className="text-[11.5px] text-ink-subtle">
              Status transitions enforced by role policy and IST consultation clock
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-[12.5px] text-ink-muted cursor-pointer select-none">
            <input
              type="checkbox"
              checked={hideCompleted}
              onChange={(e) => setHideCompleted(e.target.checked)}
              className="accent-primary rounded"
            />
            <span>Hide completed visits</span>
          </label>
        </div>

        {scheduleRows.length === 0 ? (
          <div className="py-12 text-center">
            <Clock className="w-7 h-7 text-ink-subtle mx-auto" />
            <p className="text-[13.5px] font-medium text-ink mt-2">
              No appointments match the current view
            </p>
            <p className="text-[12px] text-ink-subtle mt-0.5">
              Uncheck &ldquo;Hide completed&rdquo; or open the Appointments scheduler.
            </p>
          </div>
        ) : (
          <TableScrollArea maxHeightClass="max-h-[420px]">
            <Table>
              <thead>
                <tr>
                  <Th
                    sortable
                    sortDir={sortCol === "time" ? sortDir : null}
                    onSort={() => toggleSort("time")}
                  >
                    Time (IST)
                  </Th>
                  <Th
                    sortable
                    sortDir={sortCol === "patient" ? sortDir : null}
                    onSort={() => toggleSort("patient")}
                  >
                    Patient & Intake Alerts
                  </Th>
                  {!isProviderMode && (
                    <Th
                      sortable
                      sortDir={sortCol === "clinician" ? sortDir : null}
                      onSort={() => toggleSort("clinician")}
                      filterLabel="Clinician"
                      filterOptions={uniqueClinicians}
                      filterValue={clinColFilter}
                      onFilterChange={setClinColFilter}
                    >
                      Clinician
                    </Th>
                  )}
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
                    filterValue={catColFilter}
                    onFilterChange={setCatColFilter}
                  >
                    Category & Reason
                  </Th>
                  <Th
                    sortable
                    sortDir={sortCol === "status" ? sortDir : null}
                    onSort={() => toggleSort("status")}
                    filterLabel="Status"
                    filterOptions={[
                      { value: "checked_in", label: "Checked In" },
                      { value: "scheduled", label: "Scheduled" },
                      { value: "completed", label: "Completed" },
                      { value: "cancelled", label: "Cancelled" },
                      { value: "no_show", label: "No-Show" },
                    ]}
                    filterValue={statusColFilter}
                    onFilterChange={setStatusColFilter}
                  >
                    Status
                  </Th>
                  <Th numeric>Actions</Th>
                </tr>
              </thead>
              <tbody>
                {scheduleRows.map((item: AppointmentItem) => {
                  const rowBusy =
                    quickStatusMutation.isPending &&
                    quickStatusMutation.variables?.bookingRef ===
                      item.booking_ref;
                  return (
                    <Tr key={item.booking_ref}>
                      <Td mono className="whitespace-nowrap">
                        <div className="font-semibold text-ink">
                          {item.time_ist}
                        </div>
                        <div className="text-[11px] text-ink-subtle">
                          {item.booking_ref}
                        </div>
                      </Td>
                      <Td>
                        <div className="flex items-center gap-2 flex-wrap">
                          <Link
                            to={`/patients/${item.patient_code}`}
                            className="font-medium text-ink hover:text-primary transition-colors"
                          >
                            {item.patient_name}
                          </Link>
                          <span className="font-mono-num text-[11.5px] text-ink-subtle">
                            {item.patient_code}
                          </span>
                          {item.patient_allergies.map((alg) => (
                            <Badge key={alg} tone="danger">
                              <AlertTriangle className="w-3 h-3" />
                              <span>{alg}</span>
                            </Badge>
                          ))}
                        </div>
                      </Td>
                      {!isProviderMode && (
                        <Td className="whitespace-nowrap">
                          <div className="text-[13px] font-medium text-ink">
                            {item.clinician_name}
                          </div>
                          <div className="text-[11px] text-ink-subtle">
                            {item.room_number}
                          </div>
                        </Td>
                      )}
                      <Td>
                        <div className="text-[12.5px] font-medium text-ink">
                          {formatVisitType(item.visit_type)}
                        </div>
                        <div className="text-[12px] text-ink-muted line-clamp-1 max-w-xs">
                          {item.reason}
                        </div>
                      </Td>
                      <Td className="whitespace-nowrap">
                        <StatusBadge status={item.status} />
                      </Td>
                      <Td numeric className="whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5 font-sans">
                          {item.allowed_actions.includes("checked_in") && (
                            <Button
                              size="sm"
                              variant="secondary"
                              loading={rowBusy}
                              onClick={() =>
                                quickStatusMutation.mutate({
                                  bookingRef: item.booking_ref,
                                  status: "checked_in",
                                })
                              }
                            >
                              Check In
                            </Button>
                          )}
                          {item.allowed_actions.includes("completed") && (
                            <Button
                              size="sm"
                              variant="primary"
                              loading={rowBusy}
                              onClick={() =>
                                quickStatusMutation.mutate({
                                  bookingRef: item.booking_ref,
                                  status: "completed",
                                })
                              }
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Complete</span>
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              openAssistant({
                                patient_code: item.patient_code,
                                name: item.patient_name,
                              })
                            }
                          >
                            Ask AI
                          </Button>
                        </div>
                      </Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          </TableScrollArea>
        )}
      </TableFrame>
    </div>
  );
}
