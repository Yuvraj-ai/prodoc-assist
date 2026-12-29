import { useState } from "react";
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
import { SectionLoader } from "../components/ui/MotionAndLoaders";

export function PatientsPage() {
  const { session } = useAuth();
  const { openAssistant } = useAssistant();
  const navigate = useNavigate();

  const [search, setSearch] = useState("");
  const [clinicianFilter, setClinicianFilter] = useState("");
  const [onlyAllergies, setOnlyAllergies] = useState(false);
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);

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

  const { data, isLoading, isError, refetch } = useQuery({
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

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
            {isClinician ? "My Permitted Patient Roster" : "Clinic-Wide Patient Registry"}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight mt-1">
            Patients Directory
          </h1>
        </div>

        {session?.capabilities.can_create_patient && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#1D5AE6] hover:bg-[#1648C7] text-white px-4 py-2.5 text-sm font-medium transition cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Register Patient</span>
          </button>
        )}
      </div>

      {/* Filter Bar */}
      <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by PT-XXXX code, patient name, or phone..."
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] pl-10 pr-3.5 py-2 text-sm focus:outline-none focus:border-[#1D5AE6]"
          />
        </div>

        {!isClinician && (
          <select
            value={clinicianFilter}
            onChange={(e) => {
              setClinicianFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium"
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
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition cursor-pointer ${
            onlyAllergies
              ? "border-rose-500/40 bg-rose-500/12 text-rose-700 dark:text-rose-300"
              : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-tinted)]"
          }`}
        >
          <AlertTriangle className="h-3.5 w-3.5" />
          <span>Has Allergy Alerts</span>
        </button>
      </div>

      {/* Table / States */}
      {isLoading ? (
        <SectionLoader label="Loading permitted patient profiles..." />
      ) : isError ? (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 flex items-center justify-between">
          <span className="text-sm font-medium text-rose-700 dark:text-rose-300">
            Could not load patient directory.
          </span>
          <button
            type="button"
            onClick={() => void refetch()}
            className="rounded-xl bg-[#1D5AE6] text-white px-3.5 py-1.5 text-xs font-medium"
          >
            Retry
          </button>
        </div>
      ) : !data || data.items.length === 0 ? (
        <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-12 text-center">
          <UsersRound className="h-9 w-9 text-[var(--text-muted)] mx-auto" />
          <h3 className="font-semibold text-base mt-3">
            No permitted patients match your filters
          </h3>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Adjust search terms or register a new synthetic patient record.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-left text-xs font-medium text-[var(--text-muted)] uppercase tracking-wider">
                  <th className="py-3 px-5">Code</th>
                  <th className="py-3 px-4">Patient</th>
                  <th className="py-3 px-4">Phone</th>
                  <th className="py-3 px-4">Intake Alerts</th>
                  <th className="py-3 px-4">Care Assignment</th>
                  <th className="py-3 px-4">Next Visit</th>
                  <th className="py-3 px-5 text-right">AI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {data.items.map((p) => (
                  <tr
                    key={p.patient_code}
                    onClick={() => navigate(`/patients/${p.patient_code}`)}
                    className="hover:bg-[var(--bg-tinted)]/70 transition cursor-pointer"
                  >
                    <td className="py-3.5 px-5 font-mono-num font-semibold text-[var(--accent-primary)] whitespace-nowrap">
                      {p.patient_code}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">{p.name}</span>
                        {p.is_minor && (
                          <span className="rounded-md bg-[#1D5AE6]/10 text-[#1D5AE6] dark:text-blue-300 px-1.5 py-0.5 text-[10px] font-semibold">
                            Minor &lt;18
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[var(--text-muted)] font-mono-num">
                        {p.age}y · {p.gender} · DOB {p.dob}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-mono-num text-xs whitespace-nowrap">
                      {p.phone}
                    </td>
                    <td className="py-3.5 px-4">
                      {p.allergies.length === 0 ? (
                        <span className="text-xs text-[var(--text-muted)]">
                          None recorded
                        </span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {p.allergies.map((a) => (
                            <span
                              key={a}
                              className="rounded-md bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/25 px-2 py-0.5 text-[11px] font-medium"
                            >
                              {a}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-medium">
                          {p.primary_clinician.name}
                        </span>
                        {p.is_shared_care && (
                          <span className="rounded-md bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 px-1.5 py-0.5 text-[10px] font-semibold">
                            Shared Care
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {p.primary_clinician.room_number}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-mono-num text-xs whitespace-nowrap text-[var(--text-secondary)]">
                      {p.next_appointment_ist || "—"}
                    </td>
                    <td
                      className="py-3.5 px-5 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          openAssistant({
                            patient_code: p.patient_code,
                            name: p.name,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] hover:border-[#1D5AE6] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition cursor-pointer"
                      >
                        <Sparkles className="h-3 w-3" />
                        <span>Ask</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="px-5 py-3 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>
              Showing{" "}
              <span className="font-mono-num font-semibold">
                {data.items.length}
              </span>{" "}
              of <span className="font-mono-num font-semibold">{data.total}</span>{" "}
              permitted patients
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

      <PatientFormModal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        clinicians={clinicians}
        onSaved={(code) => navigate(`/patients/${code}`)}
      />
    </div>
  );
}
