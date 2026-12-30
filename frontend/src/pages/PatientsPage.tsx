import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  Sparkles,
  UsersRound,
} from "lucide-react";
import { apiFetch } from "../lib/api";
import type {
  ClinicianSummary,
  PaginatedResponse,
  PatientSummary,
} from "../types/api";
import { useAuth } from "../context/AuthContext";
import { useAssistant } from "../context/AssistantContext";
import { PatientFormModal } from "../components/patients/PatientFormModal";
import { Badge } from "../components/ui/StatusBadge";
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

export function PatientsPage() {
  const { session } = useAuth();
  const { openAssistant } = useAssistant();
  const navigate = useNavigate();

  const [search, setSearch] = useState("");
  const [clinicianFilter, setClinicianFilter] = useState("");
  const [onlyAllergies, setOnlyAllergies] = useState(false);
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [sortCol, setSortCol] = useState<"code" | "name" | "age" | "clinician" | "next">("code");
  const [sortDir, setSortDir] = useState<SortDirection>("asc");

  const toggleSort = (col: typeof sortCol) => {
    if (sortCol === col) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortCol(col);
      setSortDir("asc");
    }
  };

  const isClinician = session?.user.role === "clinician";

  const { data: clinicians = [] } = useQuery({
    queryKey: ["clinicians"],
    queryFn: () => apiFetch<ClinicianSummary[]>("/api/clinicians"),
  });

  const queryParams = new URLSearchParams({
    page: String(page),
    page_size: "12",
  });
  if (search.trim()) queryParams.set("q", search.trim());
  if (!isClinician && clinicianFilter) {
    queryParams.set("primary_clinician", clinicianFilter);
  }
  if (onlyAllergies) queryParams.set("has_allergies", "true");

  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: [
      "patients",
      session?.user.key,
      search,
      clinicianFilter,
      onlyAllergies,
      page,
    ],
    queryFn: () =>
      apiFetch<PaginatedResponse<PatientSummary>>(
        `/api/patients?${queryParams.toString()}`
      ),
  });

  const totalPages = data
    ? Math.max(1, Math.ceil(data.total / data.page_size))
    : 1;

  const sortedPatients = useMemo(() => {
    const rows = data?.items || [];
    const dir = sortDir === "desc" ? -1 : 1;
    return [...rows].sort((a, b) => {
      if (sortCol === "name") return a.name.localeCompare(b.name) * dir;
      if (sortCol === "age") return (a.age - b.age) * dir;
      if (sortCol === "clinician")
        return a.primary_clinician.name.localeCompare(b.primary_clinician.name) * dir;
      if (sortCol === "next")
        return (a.next_appointment_at || "9999").localeCompare(b.next_appointment_at || "9999") * dir;
      return a.patient_code.localeCompare(b.patient_code) * dir;
    });
  }, [data?.items, sortCol, sortDir]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Badge variant="outline">
            {isClinician
              ? "My Permitted Patient Roster"
              : "Clinic-Wide Patient Registry"}
          </Badge>
          <h1 className="text-2xl font-semibold tracking-tight text-ink mt-1.5">
            Patients Directory
          </h1>
        </div>

        {session?.capabilities.can_create_patient && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" />
            <span>Register Patient</span>
          </Button>
        )}
      </div>

      {/* Filter Row (Mokinjay FilterBar style) */}
      <div className="rounded-xl bg-surface border border-line px-3.5 py-2.5 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by PT-XXXX code, patient name, or phone…"
            className="w-full rounded-lg border border-line bg-surface-muted/45 pl-9 pr-3 py-1.5 text-[13px] text-ink placeholder:text-ink-subtle focus:border-primary focus:outline-none"
          />
        </div>

        {!isClinician && (
          <select
            value={clinicianFilter}
            onChange={(e) => {
              setClinicianFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-line bg-surface px-3 py-1.5 text-[12.5px] text-ink"
          >
            <option value="">All Primary Clinicians</option>
            {clinicians.map((c) => (
              <option key={c.key} value={c.key}>
                {c.name} ({c.room_number})
              </option>
            ))}
          </select>
        )}

        <button
          type="button"
          onClick={() => {
            setOnlyAllergies((v) => !v);
            setPage(1);
          }}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer",
            onlyAllergies
              ? "border-status-error/35 bg-status-error-soft text-status-error"
              : "border-line text-ink-muted hover:text-ink hover:bg-surface-muted"
          )}
        >
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>Has Allergy Alerts</span>
        </button>
      </div>

      {isLoading ? (
        <SectionLoader label="Loading permitted patient profiles…" />
      ) : isError ? (
        <div className="rounded-xl border border-status-error/30 bg-status-error-soft p-5 flex items-center justify-between">
          <span className="text-[13px] font-medium text-status-error">
            Could not load patient directory.
          </span>
          <Button size="sm" onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      ) : !data || data.items.length === 0 ? (
        <div className="rounded-xl bg-surface border border-line py-14 px-6 text-center">
          <UsersRound className="w-8 h-8 text-ink-subtle mx-auto" />
          <h3 className="font-semibold text-[15px] text-ink mt-3">
            No permitted patients match your filters
          </h3>
          <p className="text-[12.5px] text-ink-muted mt-1">
            Adjust search terms or register a new synthetic patient record.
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
                    sortDir={sortCol === "code" ? sortDir : null}
                    onSort={() => toggleSort("code")}
                  >
                    Code
                  </Th>
                  <Th
                    sortable
                    sortDir={sortCol === "name" ? sortDir : null}
                    onSort={() => toggleSort("name")}
                  >
                    Patient
                  </Th>
                  <Th>Phone</Th>
                  <Th
                    filterLabel="Allergies"
                    filterOptions={[{ value: "yes", label: "Has Allergies" }]}
                    filterValue={onlyAllergies ? "yes" : ""}
                    onFilterChange={(v) => {
                      setOnlyAllergies(v === "yes");
                      setPage(1);
                    }}
                  >
                    Intake Alerts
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
                    Care Assignment
                  </Th>
                  <Th
                    sortable
                    sortDir={sortCol === "next" ? sortDir : null}
                    onSort={() => toggleSort("next")}
                  >
                    Next Visit
                  </Th>
                  <Th numeric>AI</Th>
                </tr>
              </thead>
              <tbody>
                {sortedPatients.map((p) => (
                  <Tr
                    key={p.patient_code}
                    onClick={() => navigate(`/patients/${p.patient_code}`)}
                  >
                    <Td mono className="font-semibold text-primary whitespace-nowrap">
                      {p.patient_code}
                    </Td>
                    <Td>
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-ink">{p.name}</span>
                        {p.is_minor && (
                          <Badge tone="info">Minor &lt;18</Badge>
                        )}
                      </div>
                      <div className="text-[11.5px] text-ink-subtle font-mono-num">
                        {p.age}y · {p.gender} · DOB {p.dob}
                      </div>
                    </Td>
                    <Td mono className="whitespace-nowrap text-ink-muted">
                      {p.phone}
                    </Td>
                    <Td>
                      {p.allergies.length === 0 ? (
                        <span className="text-[12px] text-ink-subtle">—</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {p.allergies.map((a) => (
                            <Badge key={a} tone="danger">
                              {a}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </Td>
                    <Td className="whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13px] text-ink">
                          {p.primary_clinician.name}
                        </span>
                        {p.is_shared_care && (
                          <Badge tone="success">Shared Care</Badge>
                        )}
                      </div>
                      <div className="text-[11px] text-ink-subtle">
                        {p.primary_clinician.room_number}
                      </div>
                    </Td>
                    <Td mono className="whitespace-nowrap text-ink-muted">
                      {p.next_appointment_ist || "—"}
                    </Td>
                    <Td numeric onClick={(e) => e.stopPropagation()}>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          openAssistant({
                            patient_code: p.patient_code,
                            name: p.name,
                          })
                        }
                      >
                        <Sparkles className="w-3.5 h-3.5 text-primary" />
                        <span>Ask</span>
                      </Button>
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

      <PatientFormModal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        clinicians={clinicians}
        onSaved={(code) => navigate(`/patients/${code}`)}
      />
    </div>
  );
}
