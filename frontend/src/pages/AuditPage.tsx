import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { apiFetch } from "../lib/api";
import type { AuditEventItem, PaginatedResponse } from "../types/api";
import { SectionLoader } from "../components/ui/MotionAndLoaders";

export function AuditPage() {
  const [outcome, setOutcome] = useState<"" | "denied" | "allowed">("");
  const [via, setVia] = useState<"" | "ui" | "assistant">("");
  const [entityType, setEntityType] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const params = new URLSearchParams({
    page: String(page),
    page_size: "20",
  });
  if (outcome) params.set("outcome", outcome);
  if (via) params.set("via", via);
  if (entityType) params.set("entity_type", entityType);
  if (q.trim()) params.set("q", q.trim());

  const { data, isLoading } = useQuery({
    queryKey: ["audit", outcome, via, entityType, q, page],
    queryFn: () =>
      apiFetch<PaginatedResponse<AuditEventItem>>(
        `/api/audit/events?${params.toString()}`
      ),
  });

  const totalPages = data
    ? Math.max(1, Math.ceil(data.total / data.page_size))
    : 1;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
            Administrator Governance & Security Telemetry
          </div>
          <h1 className="text-2xl font-semibold tracking-tight mt-1">
            Immutable Access & AI Tool Audit Log
          </h1>
        </div>

        {/* One-Click Demo Step 6 Toggle */}
        <button
          type="button"
          onClick={() => {
            setOutcome((prev) => (prev === "denied" ? "" : "denied"));
            setPage(1);
          }}
          className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition cursor-pointer ${
            outcome === "denied"
              ? "bg-rose-600 text-white border-rose-600"
              : "bg-[var(--bg-surface)] border-[var(--border-subtle)] text-rose-600 dark:text-rose-300 hover:border-rose-500/40"
          }`}
        >
          <ShieldAlert className="h-4 w-4" />
          <span>
            {outcome === "denied"
              ? "Showing Denied Attempts Only"
              : "Filter Refused / Blocked Attempts"}
          </span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-4 w-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Search target ID (PT-0014) or action (tool.search_patient)..."
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] pl-10 pr-3.5 py-2 text-sm"
          />
        </div>

        <select
          value={outcome}
          onChange={(e) => {
            setOutcome(e.target.value as "" | "denied" | "allowed");
            setPage(1);
          }}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium"
        >
          <option value="">All Outcomes</option>
          <option value="denied">Denied / Blocked</option>
          <option value="allowed">Allowed</option>
        </select>

        <select
          value={via}
          onChange={(e) => {
            setVia(e.target.value as "" | "ui" | "assistant");
            setPage(1);
          }}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium"
        >
          <option value="">All Channels</option>
          <option value="assistant">AI Assistant</option>
          <option value="ui">REST UI</option>
        </select>

        <select
          value={entityType}
          onChange={(e) => {
            setEntityType(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium"
        >
          <option value="">All Entities</option>
          <option value="patient">Patient</option>
          <option value="appointment">Appointment</option>
          <option value="chat">Chat / Guardrail</option>
          <option value="chat_tool">AI Tool</option>
          <option value="document">Document RAG</option>
          <option value="audit">Audit</option>
          <option value="auth">Auth</option>
        </select>
      </div>

      {isLoading ? (
        <SectionLoader label="Querying immutable audit trail..." />
      ) : !data || data.items.length === 0 ? (
        <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-12 text-center text-sm text-[var(--text-muted)]">
          No audit events match the selected filters.
        </div>
      ) : (
        <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-left text-xs font-medium text-[var(--text-muted)] uppercase tracking-wider">
                  <th className="py-3 px-5">IST Timestamp</th>
                  <th className="py-3 px-4">Actor & Role</th>
                  <th className="py-3 px-4">Channel</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Target Entity</th>
                  <th className="py-3 px-5 text-right">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {data.items.map((ev) => {
                  const isOpen = expandedId === ev.id;
                  const hasDetails = Object.keys(ev.details || {}).length > 0;
                  return (
                    <>
                      <tr
                        key={ev.id}
                        onClick={() =>
                          hasDetails &&
                          setExpandedId(isOpen ? null : ev.id)
                        }
                        className={`hover:bg-[var(--bg-tinted)]/60 ${
                          hasDetails ? "cursor-pointer" : ""
                        }`}
                      >
                        <td className="py-3 px-5 font-mono-num text-xs whitespace-nowrap text-[var(--text-secondary)]">
                          {ev.created_at_ist}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-xs">
                            {ev.user_name}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            {ev.actor_role || "unauthenticated"}
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`rounded-md px-2 py-0.5 text-[11px] font-medium border ${
                              ev.via === "assistant"
                                ? "bg-[#1D5AE6]/10 text-[#1D5AE6] dark:text-blue-300 border-[#1D5AE6]/25"
                                : "bg-[var(--bg-tinted)] text-[var(--text-secondary)] border-[var(--border-subtle)]"
                            }`}
                          >
                            {ev.via === "assistant" ? "Prodoc AI" : "Web UI"}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono-num text-xs font-medium">
                          <div className="flex items-center gap-1.5">
                            <span>{ev.action}</span>
                            {hasDetails && (
                              <ChevronDown
                                className={`h-3.5 w-3.5 text-[var(--text-muted)] transition ${
                                  isOpen ? "rotate-180" : ""
                                }`}
                              />
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono-num text-xs">
                          <span className="text-[var(--text-muted)]">
                            {ev.entity_type}:
                          </span>{" "}
                          <span className="font-semibold">
                            {ev.entity_id || "—"}
                          </span>
                        </td>
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          {ev.outcome === "denied" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/25 px-2.5 py-0.5 text-xs font-semibold">
                              <ShieldAlert className="h-3 w-3" />
                              DENIED
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 px-2.5 py-0.5 text-xs font-semibold">
                              <ShieldCheck className="h-3 w-3" />
                              ALLOWED
                            </span>
                          )}
                        </td>
                      </tr>
                      {isOpen && (
                        <tr key={`${ev.id}-details`}>
                          <td
                            colSpan={6}
                            className="bg-[var(--bg-tinted)] px-6 py-3 text-xs font-mono-num text-[var(--text-secondary)]"
                          >
                            Sanitized Metadata:{" "}
                            {JSON.stringify(ev.details)}
                          </td>
                        </tr>
                      )}
                    </>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="px-5 py-3 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>
              Total logged events:{" "}
              <span className="font-mono-num font-semibold">{data.total}</span>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 w-8 rounded-lg border border-[var(--border-subtle)] flex items-center justify-center disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="font-mono-num">
                Page {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="h-8 w-8 rounded-lg border border-[var(--border-subtle)] flex items-center justify-center disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
