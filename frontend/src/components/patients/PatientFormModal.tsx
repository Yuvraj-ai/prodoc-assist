import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, X } from "lucide-react";
import { ApiRequestError, apiFetch } from "../../lib/api";
import type { ClinicianSummary, PatientSummary } from "../../types/api";
import { InlineSpinner } from "../ui/MotionAndLoaders";

function calcAge(dobStr: string): number {
  const dob = new Date(dobStr);
  if (Number.isNaN(dob.getTime())) return 30;
  const now = new Date();
  let age = now.getFullYear() - dob.getFullYear();
  const m = now.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age--;
  return age;
}

const patientSchema = z
  .object({
    name: z.string().trim().min(2, "Full name is required (min 2 chars)"),
    dob: z.string().min(10, "Valid date of birth is required"),
    gender: z.enum(["female", "male", "other"]),
    blood_group: z.string().optional(),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9][0-9\s\-]{6,22}$/, "Enter a valid phone number"),
    email: z.string().trim().optional(),
    address: z.string().trim().min(5, "Address must be at least 5 characters"),
    emergency_contact_name: z
      .string()
      .trim()
      .min(2, "Emergency contact name is required"),
    emergency_contact_phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9][0-9\s\-]{6,22}$/, "Valid emergency phone required"),
    guardian_name: z.string().trim().optional(),
    allergies_csv: z.string().optional(),
    chronic_csv: z.string().optional(),
    insurance_provider: z.string().trim().optional(),
    primary_clinician_key: z.string().min(2, "Select a primary clinician"),
  })
  .superRefine((vals, ctx) => {
    const age = calcAge(vals.dob);
    if (age < 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["dob"],
        message: "Date of birth cannot be in the future",
      });
    } else if (age < 18 && (!vals.guardian_name || vals.guardian_name.length < 2)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["guardian_name"],
        message: "Parent or legal guardian is required for patients under 18",
      });
    }
  });

type PatientFormValues = z.infer<typeof patientSchema>;

interface Props {
  isOpen: boolean;
  onClose: () => void;
  clinicians: ClinicianSummary[];
  initialPatient?: PatientSummary | null;
  onSaved?: (patientCode: string) => void;
}

export function PatientFormModal({
  isOpen,
  onClose,
  clinicians,
  initialPatient,
  onSaved,
}: Props) {
  const qc = useQueryClient();
  const [duplicateCode, setDuplicateCode] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const isEdit = Boolean(initialPatient);
  const {
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PatientFormValues>({
    resolver: zodResolver(patientSchema),
    defaultValues: {
      name: "",
      dob: "1990-01-01",
      gender: "female",
      blood_group: "O+",
      phone: "",
      email: "",
      address: "",
      emergency_contact_name: "",
      emergency_contact_phone: "",
      guardian_name: "",
      allergies_csv: "",
      chronic_csv: "",
      insurance_provider: "",
      primary_clinician_key: clinicians[0]?.key || "dr_a",
    },
  });

  useEffect(() => {
    setDuplicateCode(null);
    setServerError(null);
    if (initialPatient) {
      reset({
        name: initialPatient.name,
        dob: initialPatient.dob,
        gender: initialPatient.gender,
        blood_group: initialPatient.blood_group || "",
        phone: initialPatient.phone,
        email: initialPatient.email || "",
        address: initialPatient.address,
        emergency_contact_name: initialPatient.emergency_contact_name,
        emergency_contact_phone: initialPatient.emergency_contact_phone,
        guardian_name: initialPatient.guardian_name || "",
        allergies_csv: initialPatient.allergies.join(", "),
        chronic_csv: initialPatient.chronic_tags.join(", "),
        insurance_provider: initialPatient.insurance_provider || "",
        primary_clinician_key: initialPatient.primary_clinician.key,
      });
    } else {
      reset({
        name: "",
        dob: "1990-01-01",
        gender: "female",
        blood_group: "O+",
        phone: "",
        email: "",
        address: "",
        emergency_contact_name: "",
        emergency_contact_phone: "",
        guardian_name: "",
        allergies_csv: "",
        chronic_csv: "",
        insurance_provider: "",
        primary_clinician_key: clinicians[0]?.key || "dr_a",
      });
    }
  }, [initialPatient, clinicians, reset, isOpen]);

  if (!isOpen) return null;

  const watchedDob = watch("dob");
  const isMinor = watchedDob ? calcAge(watchedDob) < 18 : false;

  const submitWithConfirm = async (
    vals: PatientFormValues,
    confirmDuplicate: boolean
  ) => {
    setServerError(null);
    const allergies = (vals.allergies_csv || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const chronic_tags = (vals.chronic_csv || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const payload: Record<string, unknown> = {
      name: vals.name,
      dob: vals.dob,
      gender: vals.gender,
      blood_group: vals.blood_group || null,
      phone: vals.phone,
      email: vals.email ? vals.email : null,
      address: vals.address,
      emergency_contact_name: vals.emergency_contact_name,
      emergency_contact_phone: vals.emergency_contact_phone,
      guardian_name: vals.guardian_name ? vals.guardian_name : null,
      allergies,
      chronic_tags,
      insurance_provider: vals.insurance_provider
        ? vals.insurance_provider
        : null,
      primary_clinician_key: vals.primary_clinician_key,
    };
    if (!isEdit) {
      payload.confirm_duplicate = confirmDuplicate;
    }

    try {
      const saved = await apiFetch<PatientSummary>(
        isEdit
          ? `/api/patients/${initialPatient!.patient_code}`
          : "/api/patients",
        {
          method: isEdit ? "PATCH" : "POST",
          body: JSON.stringify(payload),
        }
      );
      await qc.invalidateQueries({ queryKey: ["patients"] });
      await qc.invalidateQueries({
        queryKey: ["patient", saved.patient_code],
      });
      onSaved?.(saved.patient_code);
      onClose();
    } catch (err) {
      if (
        err instanceof ApiRequestError &&
        err.code === "DUPLICATE_PATIENT_WARNING"
      ) {
        setDuplicateCode(err.fields.existing_patient_code || "existing record");
        return;
      }
      setServerError(
        err instanceof ApiRequestError ? err.message : "Failed to save patient."
      );
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-2xl bg-[var(--bg-raised)] border border-[var(--border-subtle)] p-6 shadow-2xl animate-modal-pop">
        <div className="flex items-center justify-between pb-4 border-b border-[var(--border-subtle)]">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">
              {isEdit
                ? `Edit Patient · ${initialPatient?.patient_code}`
                : "Register New Synthetic Patient"}
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Fictional demographic & intake fields only · No clinical diagnoses
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-lg border border-[var(--border-subtle)] flex items-center justify-center cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {duplicateCode && (
          <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-500" />
              <div>
                <div className="font-semibold">
                  Matching Name + Date of Birth Found ({duplicateCode})
                </div>
                <p className="mt-0.5">
                  Per Front Desk SOP, verify government photo ID before creating a separate chart.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleSubmit((v) => submitWithConfirm(v, true))}
              className="shrink-0 rounded-xl bg-amber-600 hover:bg-amber-700 text-white px-3.5 py-2 text-xs font-semibold cursor-pointer"
            >
              Confirm Distinct Person
            </button>
          </div>
        )}

        {serverError && (
          <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300">
            {serverError}
          </div>
        )}

        <form
          onSubmit={handleSubmit((v) => submitWithConfirm(v, false))}
          className="mt-5 space-y-4 text-sm"
        >
          <div className="grid sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="pf-name"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                Full Name *
              </label>
              <input
                id="pf-name"
                {...register("name")}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
              {errors.name && (
                <p className="text-xs text-rose-600 mt-1">
                  {errors.name.message}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="pf-dob"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                Date of Birth * {isMinor && <span className="text-[#1D5AE6]">(Minor &lt;18)</span>}
              </label>
              <input
                id="pf-dob"
                type="date"
                {...register("dob")}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm font-mono-num"
              />
              {errors.dob && (
                <p className="text-xs text-rose-600 mt-1">
                  {errors.dob.message}
                </p>
              )}
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-3.5">
            <div>
              <label
                htmlFor="pf-gender"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                Gender *
              </label>
              <select
                id="pf-gender"
                {...register("gender")}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              >
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="pf-bg"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                Blood Group
              </label>
              <select
                id="pf-bg"
                {...register("blood_group")}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              >
                <option value="">Unknown</option>
                {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="pf-clin"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                Primary Clinician *
              </label>
              <select
                id="pf-clin"
                {...register("primary_clinician_key")}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              >
                {clinicians.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.name} ({c.specialty})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="pf-phone"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                Primary Phone *
              </label>
              <input
                id="pf-phone"
                placeholder="+91 00000 00099"
                {...register("phone")}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm font-mono-num"
              />
              {errors.phone && (
                <p className="text-xs text-rose-600 mt-1">
                  {errors.phone.message}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="pf-email"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                Email (@example.com)
              </label>
              <input
                id="pf-email"
                type="email"
                placeholder="patient@example.com"
                {...register("email")}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="pf-address"
              className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
            >
              Residential Address *
            </label>
            <input
              id="pf-address"
              placeholder="14 Lakeview Road, Chandanvan"
              {...register("address")}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
            />
            {errors.address && (
              <p className="text-xs text-rose-600 mt-1">
                {errors.address.message}
              </p>
            )}
          </div>

          <div className="grid sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="pf-ec-name"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                Emergency Contact Name *
              </label>
              <input
                id="pf-ec-name"
                {...register("emergency_contact_name")}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
              {errors.emergency_contact_name && (
                <p className="text-xs text-rose-600 mt-1">
                  {errors.emergency_contact_name.message}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="pf-ec-phone"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                Emergency Contact Phone *
              </label>
              <input
                id="pf-ec-phone"
                placeholder="+91 00000 10099"
                {...register("emergency_contact_phone")}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm font-mono-num"
              />
              {errors.emergency_contact_phone && (
                <p className="text-xs text-rose-600 mt-1">
                  {errors.emergency_contact_phone.message}
                </p>
              )}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="pf-guardian"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                Parent / Legal Guardian {isMinor ? "*" : "(Minors <18)"}
              </label>
              <input
                id="pf-guardian"
                {...register("guardian_name")}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
              {errors.guardian_name && (
                <p className="text-xs text-rose-600 mt-1">
                  {errors.guardian_name.message}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="pf-ins"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                Insurance (Self-Reimbursement Note)
              </label>
              <input
                id="pf-ins"
                placeholder="Star Health (Self-claim reimbursement)"
                {...register("insurance_provider")}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="pf-alg"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                Known Allergies (comma-separated)
              </label>
              <input
                id="pf-alg"
                placeholder="Penicillin, Latex"
                {...register("allergies_csv")}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="pf-chr"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                Patient-Reported History Tags (comma-separated)
              </label>
              <input
                id="pf-chr"
                placeholder="Hypertension (reported)"
                {...register("chronic_csv")}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-[var(--border-subtle)] flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 rounded-xl bg-[#1D5AE6] hover:bg-[#1648C7] text-white px-4 py-2 text-xs font-semibold transition disabled:opacity-60 cursor-pointer"
            >
              {isSubmitting && <InlineSpinner className="h-3.5 w-3.5" />}
              <span>{isEdit ? "Save Profile Changes" : "Register Patient"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
