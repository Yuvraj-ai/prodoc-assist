import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Sparkles,
  UserCheck,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiFetch, formatStatusLabel, formatVisitType } from "../lib/api";
import type { AppointmentItem, DashboardSummary } from "../types/api";
import { useAuth } from "../context/AuthContext";
import { useAssistant } from "../context/AssistantContext";
import { StatusBadge } from "../components/ui/StatusBadge";
import { InlineSpinner, SectionLoader } from "../components/ui/MotionAndLoaders";

const DONUT_COLORS: Record<string, string> = {
  scheduled: "#1D5AE6",
  checked_in: "#10B981",
  completed: "#64748B",
  cancelled: "#D97706",
  no_show: "#E11D48",
  new_consultation: "#1D5AE6",
  follow_up: "#10B981",
  routine_review: "#6366F1",
};

export function DashboardPage() {
  const { session } = useAuth();
  const { openAssistant } = useAssistant();
  const qc = useQueryClient();
  const [windowSpan, setWindowSpan] = useState<"7d" | "30d">("7d");
  const [hideCompleted, setHideCompleted] = useState(false);

  const { data, isLoading, isError, refetch } = useQuery({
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

  if (isLoading) {
    return (
      <div className="space-y-5 animate-page-enter">
        <div className="h-8 w-64 rounded-xl skeleton-shimmer" />
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 rounded-2xl border border-[var(--border-subtle)] skeleton-shimmer"
            />
          ))}
        </div>
        <SectionLoader label="Synchronizing live clinic queue & room utilization..." />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 flex items-center justify-between">
        <div>
          <h2 className="font-semibold text-rose-700 dark:text-rose-300">
            Unable to load operational dashboard
          </h2>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Verify database connectivity and retry.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refetch()}
          className="rounded-xl bg-[#1D5AE6] text-white px-4 py-2 text-sm font-medium"
        >
          Retry
        </button>
      </div>
    );
  }

  const isProviderMode = data.mode === "provider_day_sheet";
  const scheduleRows = hideCompleted
    ? data.today_schedule.filter((r) => r.status !== "completed")
    : data.today_schedule;
  const readyPatients = data.today_schedule.filter(
    (r) => r.status === "checked_in"
  );

  const kpiCards = isProviderMode
    ? [
        {
          label: "Ready for Me Now",
          value: data.kpis.ready_checked_in_now ?? 0,
          tone: "emerald",
          sub: "Checked in outside room",
        },
        {
          label: "Remaining Today",
          value: data.kpis.remaining_scheduled_today ?? 0,
          tone: "cobalt",
          sub: "Upcoming scheduled slots",
        },
        {
          label: "Completed Today",
          value: data.kpis.completed_today ?? 0,
          tone: "slate",
          sub: "Consultations closed",
        },
        {
          label: "Open Slots Today",
          value: `${data.kpis.open_slots_today ?? 0}/18`,
          tone: "neutral",
          sub: "09:00–17:30 IST capacity",
        },
        {
          label: "Allergy Alerts Today",
          value: data.kpis.allergy_alerts_today ?? 0,
          tone: "rose",
          sub: "Patients w/ intake alerts",
        },
      ]
    : [
        {
          label: "Today's Clinic Visits",
          value: data.kpis.today_total ?? 0,
          tone: "cobalt",
          sub: "Across Rooms 101–103",
        },
        {
          label: "Checked-In & Waiting",
          value: data.kpis.waiting_or_checked_in ?? 0,
          tone: "emerald",
          sub: "Live lounge queue",
        },
        {
          label: "Yet to Arrive",
          value: data.kpis.scheduled_upcoming_today ?? 0,
          tone: "neutral",
          sub: "Scheduled today",
        },
        {
          label: "Completed Today",
          value: data.kpis.completed_today ?? 0,
          tone: "slate",
          sub: "Checked out",
        },
        {
          label: "Cancelled / No-Show",
          value: data.kpis.cancelled_or_no_show_today ?? 0,
          tone: "rose",
          sub: "Released or missed",
        },
      ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
            <span>
              {isProviderMode
                ? `Provider Day Sheet · ${session?.user.room_number || ""}`
                : "Clinic Flow & Operations"}
            </span>
            <span>·</span>
            <span className="font-mono-num">{data.date}</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight mt-1">
            {isProviderMode
              ? `Welcome, ${session?.user.name}`
              : "Sunrise Health Clinic Operations"}
          </h1>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
            {(["7d", "30d"] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setWindowSpan(w)}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                  windowSpan === w
                    ? "bg-[#1D5AE6] text-white"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {w.toUpperCase()} Window
              </button>
            ))}
          </div>
          <Link
            to="/appointments"
            className="inline-flex items-center gap-2 rounded-xl bg-[#1D5AE6] hover:bg-[#1648C7] text-white px-4 py-2 text-sm font-medium transition"
          >
            <CalendarPlus className="h-4 w-4" />
            <span>Schedule</span>
          </Link>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        {kpiCards.map((card) => (
          <div
            key={card.label}
            className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                {card.label}
              </span>
              {card.tone === "emerald" && (
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              )}
              {card.tone === "rose" && Number(card.value) > 0 && (
                <AlertTriangle className="h-3.5 w-3.5 text-rose-500" />
              )}
            </div>
            <div className="font-mono-num text-2xl sm:text-3xl font-semibold mt-2 tracking-tight">
              {card.value}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-1">
              {card.sub}
            </div>
          </div>
        ))}
      </div>

      {/* Clinician Priority Banner: Waiting Outside Room */}
      {isProviderMode && readyPatients.length > 0 && (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/8 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                Waiting Outside {session?.user.room_number}
              </div>
              <div className="text-sm font-medium mt-0.5">
                {readyPatients
                  .map((p) => `${p.patient_name} (${p.patient_code} · ${p.time_ist})`)
                  .join(" · ")}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                openAssistant(
                  {
                    patient_code: readyPatients[0].patient_code,
                    name: readyPatients[0].patient_name,
                  },
                  `Prep me for ${readyPatients[0].patient_code}'s chart and allergies.`
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D5AE6] text-white px-3.5 py-2 text-xs font-medium"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Prep Next Patient with AI</span>
            </button>
          </div>
        </div>
      )}

      {/* Today's Live Queue / Day Sheet Table */}
      <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold text-base">
              {isProviderMode ? "My Today's Day Sheet" : "Today's Clinic Queue"}
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Real-time status actions enforced by role & IST consultation clock
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={hideCompleted}
              onChange={(e) => setHideCompleted(e.target.checked)}
              className="rounded border-[var(--border-strong)] accent-[#1D5AE6]"
            />
            <span>Hide completed visits</span>
          </label>
        </div>

        {scheduleRows.length === 0 ? (
          <div className="p-10 text-center">
            <Clock className="h-8 w-8 text-[var(--text-muted)] mx-auto" />
            <div className="font-medium text-sm mt-2">
              No appointments match the current today view
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Toggle completed visits or open the Appointments board to schedule a slot.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-left text-xs font-medium text-[var(--text-muted)] uppercase tracking-wider">
                  <th className="py-3 px-5">Time (IST)</th>
                  <th className="py-3 px-4">Patient & Alerts</th>
                  {!isProviderMode && <th className="py-3 px-4">Clinician</th>}
                  <th className="py-3 px-4">Visit Type & Reason</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-5 text-right">Quick Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {scheduleRows.map((item: AppointmentItem) => (
                  <tr
                    key={item.booking_ref}
                    className="hover:bg-[var(--bg-tinted)]/60 transition"
                  >
                    <td className="py-3.5 px-5 whitespace-nowrap">
                      <div className="font-mono-num font-semibold">
                        {item.time_ist}
                      </div>
                      <div className="font-mono-num text-[11px] text-[var(--text-muted)]">
                        {item.booking_ref}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Link
                          to={`/patients/${item.patient_code}`}
                          className="font-medium hover:text-[#1D5AE6] transition"
                        >
                          {item.patient_name}
                        </Link>
                        <span className="font-mono-num text-xs text-[var(--text-muted)]">
                          {item.patient_code}
                        </span>
                        {item.patient_allergies.map((alg) => (
                          <span
                            key={alg}
                            className="rounded-md bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/25 px-1.5 py-0.5 text-[11px] font-medium"
                          >
                            Allergy: {alg}
                          </span>
                        ))}
                      </div>
                    </td>
                    {!isProviderMode && (
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-medium text-xs">
                          {item.clinician_name}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {item.room_number}
                        </div>
                      </td>
                    )}
                    <td className="py-3.5 px-4">
                      <div className="text-xs font-medium">
                        {formatVisitType(item.visit_type)}
                      </div>
                      <div className="text-xs text-[var(--text-secondary)] line-clamp-1 max-w-xs">
                        {item.reason}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <StatusBadge status={item.status} />
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {item.allowed_actions.includes("checked_in") && (
                          <button
                            type="button"
                            disabled={quickStatusMutation.isPending}
                            onClick={() =>
                              quickStatusMutation.mutate({
                                bookingRef: item.booking_ref,
                                status: "checked_in",
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-xs font-medium transition disabled:opacity-60 cursor-pointer"
                          >
                            {quickStatusMutation.isPending &&
                            quickStatusMutation.variables?.bookingRef ===
                              item.booking_ref ? (
                              <InlineSpinner className="h-3 w-3" />
                            ) : null}
                            <span>Check In</span>
                          </button>
                        )}
                        {item.allowed_actions.includes("completed") && (
                          <button
                            type="button"
                            disabled={quickStatusMutation.isPending}
                            onClick={() =>
                              quickStatusMutation.mutate({
                                bookingRef: item.booking_ref,
                                status: "completed",
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-[#1D5AE6] hover:bg-[#1648C7] text-white px-2.5 py-1 text-xs font-medium transition disabled:opacity-60 cursor-pointer"
                          >
                            {quickStatusMutation.isPending &&
                            quickStatusMutation.variables?.bookingRef ===
                              item.booking_ref ? (
                              <InlineSpinner className="h-3 w-3" />
                            ) : (
                              <CheckCircle2 className="h-3 w-3" />
                            )}
                            <span>Complete</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            openAssistant({
                              patient_code: item.patient_code,
                              name: item.patient_name,
                            })
                          }
                          className="rounded-lg border border-[var(--border-subtle)] hover:border-[#1D5AE6] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition"
                        >
                          Ask AI
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Asymmetric Analytics Row */}
      <div className="grid lg:grid-cols-12 gap-5">
        {/* Bar Chart: Capacity & Utilization (Admin/FD) OR Own 7-Day Load (Clinician) */}
        <div className="lg:col-span-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-semibold text-sm">
                {isProviderMode
                  ? "My 7-Day Consultation Workload & Open Capacity"
                  : "Today's Clinician Capacity & Slot Utilization (18 Slots / Room)"}
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                {isProviderMode
                  ? "Strictly scoped to your own Room schedule"
                  : "Live booked vs open 30-minute slots per consulting room"}
              </p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.load_series} barSize={28}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="var(--border-subtle)"
                />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 12, fill: "var(--text-secondary)" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 12, fill: "var(--text-muted)" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "var(--bg-raised)",
                    borderColor: "var(--border-subtle)",
                    borderRadius: "12px",
                    fontSize: "12px",
                  }}
                />
                <Bar
                  dataKey="completed"
                  name="Completed"
                  stackId="a"
                  fill="#64748B"
                  radius={[0, 0, 0, 0]}
                />
                {!isProviderMode && (
                  <Bar
                    dataKey="checked_in"
                    name="Checked In"
                    stackId="a"
                    fill="#10B981"
                  />
                )}
                <Bar
                  dataKey="scheduled"
                  name="Scheduled"
                  stackId="a"
                  fill="#1D5AE6"
                />
                <Bar
                  dataKey="open_slots"
                  name="Open Capacity"
                  stackId="a"
                  fill="#CBD5E1"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Donut Chart: Status Distribution OR Visit Mix */}
        <div className="lg:col-span-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 flex flex-col justify-between">
          <div>
            <h3 className="font-semibold text-sm">
              {isProviderMode && data.visit_mix
                ? `My Visit Type Mix (${windowSpan.toUpperCase()})`
                : `Appointment Status Distribution (${windowSpan.toUpperCase()})`}
            </h3>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              {isProviderMode
                ? "New Consultations vs 15-Day Follow-Ups vs Routine Reviews"
                : "Outcome breakdown across clinic schedule window"}
            </p>
          </div>

          <div className="grid sm:grid-cols-2 items-center gap-4 my-2">
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={
                      isProviderMode && data.visit_mix
                        ? data.visit_mix.map((v) => ({
                            name: formatVisitType(v.visit_type),
                            key: v.visit_type,
                            value: v.count,
                          }))
                        : data.status_distribution.map((s) => ({
                            name: formatStatusLabel(s.status),
                            key: s.status,
                            value: s.count,
                          }))
                    }
                    dataKey="value"
                    nameKey="name"
                    innerRadius={48}
                    outerRadius={72}
                    paddingAngle={2}
                  >
                    {(isProviderMode && data.visit_mix
                      ? data.visit_mix.map((v) => v.visit_type)
                      : data.status_distribution.map((s) => s.status)
                    ).map((k) => (
                      <Cell key={k} fill={DONUT_COLORS[k] || "#1D5AE6"} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="space-y-2">
              {(isProviderMode && data.visit_mix
                ? data.visit_mix.map((v) => ({
                    key: v.visit_type,
                    label: formatVisitType(v.visit_type),
                    count: v.count,
                  }))
                : data.status_distribution.map((s) => ({
                    key: s.status,
                    label: formatStatusLabel(s.status),
                    count: s.count,
                  }))
              ).map((entry) => (
                <div
                  key={entry.key}
                  className="flex items-center justify-between text-xs"
                >
                  <span className="flex items-center gap-2 text-[var(--text-secondary)]">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{
                        backgroundColor: DONUT_COLORS[entry.key] || "#1D5AE6",
                      }}
                    />
                    {entry.label}
                  </span>
                  <span className="font-mono-num font-semibold">
                    {entry.count}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
