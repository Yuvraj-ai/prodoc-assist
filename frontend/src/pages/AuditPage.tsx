import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  ScrollText,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import { apiFetch } from "../lib/api";
import type { AuditEventItem, PaginatedResponse } from "../types/api";
import { Badge, StatusBadge } from "../components/ui/StatusBadge";
import { Button } from "../components/ui/Button";
import {
  Table,
  TableFooter,
  TableFrame,
  TableScrollArea,
  Td,
  Th,
  Tr,
  type SortDirection,
} from "../components/ui/Table";
import { SectionLoader } from "../components/ui/MotionAndLoaders";
import { cn } from "../lib/utils";

export function AuditPage() {
  const [outcome, setOutcome] = useState<"" | "denied" | "allowed">("");
  const [via, setVia] = useState<"" | "ui" | "assistant">("");
  const [entityType, setEntityType] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [selectedEvent, setSelectedEvent] = useState<AuditEventItem | null>(
    null
  );
  const [sortCol, setSortCol] = useState<"time" | "actor" | "action" | "target">("time");
  const [sortDir, setSortDir] = useState<SortDirection>("desc");

  const toggleSort = (col: typeof sortCol) => {
    if (sortCol === col) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortCol(col);
      setSortDir("asc");
    }
  };

  const params = new URLSearchParams({
    page: String(page),
    page_size: "25",
  });
  if (outcome) params.set("outcome", outcome);
  if (via) params.set("via", via);
  if (entityType) params.set("entity_type", entityType);
  if (q.trim()) params.set("q", q.trim());

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ["audit", outcome, via, entityType, q, page],
    queryFn: () =>
      apiFetch<PaginatedResponse<AuditEventItem>>(
        `/api/audit/events?${params.toString()}`
      ),
  });

  const totalPages = data
    ? Math.max(1, Math.ceil(data.total / data.page_size))
    : 1;

  const sortedEvents = useMemo(() => {
    const rows = data?.items || [];
    const dir = sortDir === "desc" ? -1 : 1;
    return [...rows].sort((a, b) => {
      if (sortCol === "actor") return a.user_name.localeCompare(b.user_name) * dir;
      if (sortCol === "action") return a.action.localeCompare(b.action) * dir;
      if (sortCol === "target")
        return `${a.entity_type}:${a.entity_id || ""}`.localeCompare(
          `${b.entity_type}:${b.entity_id || ""}`
        ) * dir;
      return a.created_at.localeCompare(b.created_at) * dir;
    });
  }, [data?.items, sortCol, sortDir]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Badge variant="outline">Governance & Security Telemetry</Badge>
          <h1 className="text-2xl font-semibold tracking-tight text-ink mt-1.5">
            Activity & Access Audit Log
          </h1>
          <p className="text-[13px] text-ink-muted mt-0.5">
            Every patient access, mutation, AI tool execution, and RBAC/guardrail denial — newest first.
          </p>
        </div>

        <Button
          variant={outcome === "denied" ? "destructive" : "secondary"}
          onClick={() => {
            setOutcome((prev) => (prev === "denied" ? "" : "denied"));
            setPage(1);
          }}
        >
          <ShieldAlert className="w-4 h-4" />
          <span>
            {outcome === "denied"
              ? "Showing Denied / Blocked Only"
              : "Filter Refused Attempts"}
          </span>
        </Button>
      </div>

      {/* Filter Bar */}
      <div className="rounded-xl bg-surface border border-line px-3.5 py-2.5 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Filter target ID (PT-0014) or action (tool.search_patient)…"
            className="w-full rounded-lg border border-line bg-surface-muted/45 pl-9 pr-3 py-1.5 text-[13px] text-ink placeholder:text-ink-subtle focus:border-primary focus:outline-none"
          />
        </div>

        <select
          value={outcome}
          onChange={(e) => {
            setOutcome(e.target.value as "" | "denied" | "allowed");
            setPage(1);
          }}
          className="rounded-lg border border-line bg-surface px-3 py-1.5 text-[12.5px] text-ink"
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
          className="rounded-lg border border-line bg-surface px-3 py-1.5 text-[12.5px] text-ink"
        >
          <option value="">All Sources</option>
          <option value="assistant">Prodoc AI</option>
          <option value="ui">Web UI</option>
        </select>

        <select
          value={entityType}
          onChange={(e) => {
            setEntityType(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-line bg-surface px-3 py-1.5 text-[12.5px] text-ink"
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
        <SectionLoader label="Querying immutable audit trail…" />
      ) : !data || data.items.length === 0 ? (
        <div className="rounded-xl bg-surface border border-line py-14 px-6 text-center">
          <ScrollText className="w-8 h-8 text-ink-subtle mx-auto" />
          <p className="text-[14px] font-medium text-ink mt-2.5">
            No audit events found
          </p>
          <p className="text-[12.5px] text-ink-muted mt-0.5">
            Adjust filters or trigger an action in the workspace.
          </p>
        </div>
      ) : (
        <TableFrame className={cn(isFetching && "opacity-75 transition-opacity")}>
          <TableScrollArea>
            <Table>
              <thead>
                <tr>
                  <Th
                    sortable
                    sortDir={sortCol === "time" ? sortDir : null}
                    onSort={() => toggleSort("time")}
                  >
                    IST Timestamp
                  </Th>
                  <Th
                    sortable
                    sortDir={sortCol === "actor" ? sortDir : null}
                    onSort={() => toggleSort("actor")}
                  >
                    Actor
                  </Th>
                  <Th
                    filterLabel="Source"
                    filterOptions={[
                      { value: "assistant", label: "Prodoc AI" },
                      { value: "ui", label: "Web UI" },
                    ]}
                    filterValue={via}
                    onFilterChange={(v) => {
                      setVia(v as "" | "ui" | "assistant");
                      setPage(1);
                    }}
                  >
                    Source
                  </Th>
                  <Th
                    sortable
                    sortDir={sortCol === "action" ? sortDir : null}
                    onSort={() => toggleSort("action")}
                  >
                    Action
                  </Th>
                  <Th
                    sortable
                    sortDir={sortCol === "target" ? sortDir : null}
                    onSort={() => toggleSort("target")}
                    filterLabel="Entity"
                    filterOptions={[
                      { value: "patient", label: "Patient" },
                      { value: "appointment", label: "Appointment" },
                      { value: "chat", label: "Chat" },
                      { value: "chat_tool", label: "AI Tool" },
                      { value: "document", label: "Handbook" },
                      { value: "audit", label: "Audit" },
                      { value: "auth", label: "Auth" },
                    ]}
                    filterValue={entityType}
                    onFilterChange={(v) => {
                      setEntityType(v);
                      setPage(1);
                    }}
                  >
                    Target
                  </Th>
                  <Th
                    numeric
                    filterLabel="Outcome"
                    filterOptions={[
                      { value: "denied", label: "Denied" },
                      { value: "allowed", label: "Allowed" },
                    ]}
                    filterValue={outcome}
                    onFilterChange={(v) => {
                      setOutcome(v as "" | "denied" | "allowed");
                      setPage(1);
                    }}
                  >
                    Outcome
                  </Th>
                </tr>
              </thead>
              <tbody>
                {sortedEvents.map((ev) => (
                  <Tr key={ev.id} onClick={() => setSelectedEvent(ev)}>
                    <Td mono className="whitespace-nowrap text-ink-muted">
                      {ev.created_at_ist}
                    </Td>
                    <Td>
                      <div className="text-[13px] font-medium text-ink">
                        {ev.user_name}
                      </div>
                      <div className="text-[11px] text-ink-subtle font-mono-num">
                        {ev.actor_role || "unauthenticated"}
                      </div>
                    </Td>
                    <Td className="whitespace-nowrap">
                      <Badge tone={ev.via === "assistant" ? "info" : "neutral"}>
                        {ev.via === "assistant" ? "Prodoc AI" : "Web UI"}
                      </Badge>
                    </Td>
                    <Td mono className="text-ink font-medium">
                      {ev.action}
                    </Td>
                    <Td mono>
                      <span className="text-ink-subtle">{ev.entity_type}:</span>{" "}
                      <span className="font-medium text-ink">
                        {ev.entity_id || "—"}
                      </span>
                    </Td>
                    <Td numeric className="whitespace-nowrap">
                      <StatusBadge status={ev.outcome} />
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </TableScrollArea>

          <TableFooter>
            <span>
              {(page - 1) * data.page_size + 1}–
              {Math.min(page * data.page_size, data.total)} of{" "}
              <span className="font-mono-num text-ink font-medium">
                {data.total}
              </span>
            </span>
            <span className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
                className="rounded-md border border-line p-1 disabled:opacity-40 cursor-pointer hover:bg-surface-muted"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="font-mono-num">
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                aria-label="Next page"
                className="rounded-md border border-line p-1 disabled:opacity-40 cursor-pointer hover:bg-surface-muted"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </span>
          </TableFooter>
        </TableFrame>
      )}

      {/* Mokinjay ActivityLogsPage Slide-Over Detail Drawer */}
      {selectedEvent && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="absolute inset-0 bg-black/35"
            onClick={() => setSelectedEvent(null)}
            aria-hidden
          />
          <aside
            role="dialog"
            aria-label="Audit event details"
            className="relative flex h-full w-full max-w-md flex-col border-l border-line bg-surface shadow-drawer animate-fade-in"
          >
            <header className="flex items-center justify-between border-b border-line px-5 py-4">
              <div>
                <h2 className="text-[15px] font-semibold text-ink">
                  Audit Event #{selectedEvent.id}
                </h2>
                <p className="font-mono-num text-[11.5px] text-ink-subtle">
                  {selectedEvent.created_at_ist}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                aria-label="Close drawer"
                className="rounded-md p-1 text-ink-subtle hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-[13px]">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-ink-subtle">
                    Outcome
                  </p>
                  <div className="mt-1">
                    <StatusBadge status={selectedEvent.outcome} />
                  </div>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-ink-subtle">
                    Channel
                  </p>
                  <p className="mt-1 font-mono-num text-ink">
                    {selectedEvent.via}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-ink-subtle">
                    Actor
                  </p>
                  <p className="mt-1 font-medium text-ink">
                    {selectedEvent.user_name}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-ink-subtle">
                    Role
                  </p>
                  <p className="mt-1 font-mono-num text-ink">
                    {selectedEvent.actor_role || "unauthenticated"}
                  </p>
                </div>
                <div className="col-span-2">
                  <p className="text-[11px] uppercase tracking-wider text-ink-subtle">
                    Action
                  </p>
                  <p className="mt-1 font-mono-num text-ink">
                    {selectedEvent.action}
                  </p>
                </div>
                <div className="col-span-2">
                  <p className="text-[11px] uppercase tracking-wider text-ink-subtle">
                    Target Entity
                  </p>
                  <p className="mt-1 font-mono-num text-ink">
                    {selectedEvent.entity_type}:{" "}
                    {selectedEvent.entity_id || "—"}
                  </p>
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-[11.5px] font-medium text-ink-muted">
                  Sanitized Metadata (Zero Raw PII)
                </p>
                <pre className="rounded-lg border border-line bg-surface-muted p-3 font-mono-num text-[12px] text-ink whitespace-pre-wrap">
                  {JSON.stringify(selectedEvent.details || {}, null, 2)}
                </pre>
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
