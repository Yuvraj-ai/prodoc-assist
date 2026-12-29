import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ChevronRight,
  Eye,
  EyeOff,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UserCog,
  Users,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { ApiRequestError } from "../lib/api";
import { InlineSpinner, ProdocLogo } from "../components/ui/MotionAndLoaders";

const DEMO_PERSONAS = [
  {
    key: "admin",
    name: "Nisha Raghavan",
    roleLabel: "Admin · Governance & Audit",
    badge: "Admin",
    icon: ShieldCheck,
  },
  {
    key: "front_desk",
    name: "Amit Solanki",
    roleLabel: "Front Desk · Reception 1",
    badge: "Desk 1",
    icon: Users,
  },
  {
    key: "dr_a",
    name: "Dr. Aruna Bhatt",
    roleLabel: "General Medicine",
    badge: "Rm 101",
    icon: Stethoscope,
  },
  {
    key: "dr_b",
    name: "Dr. Balaji Raman",
    roleLabel: "Internal Medicine",
    badge: "Rm 102",
    icon: Stethoscope,
  },
  {
    key: "dr_c",
    name: "Dr. Chitra Menon",
    roleLabel: "Pediatrics (<18)",
    badge: "Rm 103",
    icon: UserCog,
  },
];

export function LoginPage() {
  const { loginWithPassword, loginWithDemo } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("aruna.bhatt@example.com");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting("form");
    try {
      await loginWithPassword(email, password);
      navigate("/");
    } catch (err) {
      setErrorMsg(
        err instanceof ApiRequestError ? err.message : "Unable to sign in."
      );
    } finally {
      setSubmitting(null);
    }
  };

  const handleDemoClick = async (userKey: string) => {
    setErrorMsg(null);
    setSubmitting(userKey);
    try {
      await loginWithDemo(userKey);
      navigate("/");
    } catch (err) {
      setErrorMsg(
        err instanceof ApiRequestError ? err.message : "Demo login failed."
      );
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full bg-[#040710] text-slate-100 flex items-center justify-center p-4 sm:p-8 relative overflow-hidden">
      {/* Subtle deep-cobalt ambient radial backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 28% 50%, rgba(29, 90, 230, 0.20) 0%, rgba(10, 22, 54, 0.12) 42%, rgba(4, 7, 16, 0.98) 78%)",
        }}
      />

      {/* Centered Split Login Container enclosed with dark-blue borders (Image 2 structure + Image 1 artwork) */}
      <div className="relative z-10 w-full max-w-[1060px] rounded-[28px] border-2 border-[#173A8A]/80 bg-[#060A14]/95 shadow-[0_32px_90px_-16px_rgba(8,25,72,0.85),0_0_0_1px_rgba(59,123,246,0.16)] overflow-hidden grid lg:grid-cols-12 animate-modal-pop">
        {/* Left Half: Hands Artwork enclosed with inner dark-blue frame + |Prodoc logo */}
        <div className="lg:col-span-6 p-3 sm:p-4 bg-[#060D1F] border-b lg:border-b-0 lg:border-r border-[#16347A]/70 flex">
          <div className="relative w-full min-h-[300px] sm:min-h-[420px] lg:min-h-[580px] rounded-[20px] overflow-hidden border border-[#1E47A3]/65 shadow-[inset_0_0_48px_rgba(6,14,34,0.85)] flex flex-col justify-between p-6 sm:p-7">
            <img
              src="/login-hero.webp"
              alt="Connected care hands converging around glowing Prodoc core"
              className="absolute inset-0 h-full w-full object-cover object-center scale-[1.02] select-none"
            />
            {/* Deep blue edge vignette blending artwork into the dark-blue frame */}
            <div
              aria-hidden="true"
              className="absolute inset-0"
              style={{
                background:
                  "linear-gradient(180deg, rgba(6,13,31,0.72) 0%, rgba(6,13,31,0.10) 35%, rgba(6,13,31,0.18) 68%, rgba(6,13,31,0.86) 100%)",
              }}
            />

            {/* Top-left Prodoc Logo */}
            <div className="relative z-10 flex items-center justify-between gap-3">
              <ProdocLogo variant="light" subtitle="Patient Journey OS" />
              <span className="rounded-full bg-[#0C1D47]/85 border border-[#2B59C3]/50 px-2.5 py-1 text-[11px] font-medium text-blue-200 backdrop-blur-md">
                Synthetic Data Only
              </span>
            </div>

            {/* Bottom caption */}
            <div className="relative z-10 space-y-2">
              <p className="text-lg sm:text-xl font-medium tracking-tight text-white/95 leading-snug max-w-sm">
                Unified outpatient records & grounded clinical intelligence—without compromising access boundaries.
              </p>
              <div className="flex items-center justify-between text-[11px] text-blue-200/75 pt-2 border-t border-blue-400/20">
                <span>Sunrise Health Clinic · Chandanvan</span>
                <span className="font-mono-num">09:00–18:00 IST</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right Half: Sleek Dark Sign-In Card */}
        <div className="lg:col-span-6 px-6 py-8 sm:px-10 sm:py-10 bg-[#060912] flex flex-col justify-center">
          <div className="max-w-[380px] w-full mx-auto">
            <div className="text-center">
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400/90">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Role-Scoped Staff Portal</span>
              </div>
              <h1 className="mt-2 text-2xl sm:text-[28px] font-semibold tracking-tight text-white">
                Sign in to Prodoc OS
              </h1>
              <p className="mt-1.5 text-xs text-slate-400">
                Enter your clinic credentials or launch an evaluation persona below.
              </p>
            </div>

            {errorMsg && (
              <div className="mt-4 rounded-xl border border-rose-500/35 bg-rose-500/12 px-3.5 py-2.5 text-xs font-medium text-rose-200 text-center">
                {errorMsg}
              </div>
            )}

            {/* Credential Form */}
            <form
              onSubmit={(e) => void handlePasswordSubmit(e)}
              className="mt-6 space-y-3"
            >
              <div>
                <label htmlFor="login-email" className="sr-only">
                  Staff Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Staff email (e.g. aruna.bhatt@example.com)"
                  className="w-full rounded-xl border border-[#1B2A4A] bg-[#0C1222] px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#3B7BF6] focus:ring-2 focus:ring-[#3B7BF6]/25 transition"
                />
              </div>

              <div className="relative">
                <label htmlFor="login-password" className="sr-only">
                  Password
                </label>
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  className="w-full rounded-xl border border-[#1B2A4A] bg-[#0C1222] pl-4 pr-10 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#3B7BF6] focus:ring-2 focus:ring-[#3B7BF6]/25 transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 transition"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>

              <button
                type="submit"
                disabled={submitting !== null}
                className="w-full mt-1 inline-flex items-center justify-center gap-2 rounded-full bg-white hover:bg-blue-50 active:translate-y-[1px] text-[#071024] font-semibold text-sm px-5 py-2.5 shadow-[0_8px_24px_rgba(29,90,230,0.28)] transition disabled:opacity-60 cursor-pointer"
              >
                {submitting === "form" ? (
                  <>
                    <InlineSpinner className="h-4 w-4 text-[#1D5AE6]" />
                    <span>Authenticating...</span>
                  </>
                ) : (
                  <>
                    <span>Enter Clinic Workspace</span>
                    <ChevronRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>

            {/* Divider */}
            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-[#16233F]" />
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                Or One-Click Demo Login
              </span>
              <div className="h-px flex-1 bg-[#16233F]" />
            </div>

            {/* 5 Evaluation Personas */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {DEMO_PERSONAS.map((p) => {
                const Icon = p.icon;
                const isBusy = submitting === p.key;
                return (
                  <button
                    key={p.key}
                    type="button"
                    disabled={submitting !== null}
                    onClick={() => void handleDemoClick(p.key)}
                    className={`group text-left rounded-xl border border-[#18294B] bg-[#0B1222]/90 hover:border-[#3B7BF6] hover:bg-[#101C36] px-3 py-2.5 transition flex items-center justify-between gap-2 cursor-pointer disabled:opacity-60 ${
                      p.key === "admin" ? "sm:col-span-2" : ""
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="h-7 w-7 rounded-lg bg-[#14254B] border border-[#244382]/60 text-blue-300 flex items-center justify-center shrink-0 group-hover:bg-[#1D5AE6] group-hover:text-white transition">
                        {isBusy ? (
                          <InlineSpinner className="h-3.5 w-3.5" />
                        ) : (
                          <Icon className="h-3.5 w-3.5" strokeWidth={1.85} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100 truncate">
                          {p.name}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {p.roleLabel}
                        </div>
                      </div>
                    </div>
                    <span className="font-mono-num text-[10px] rounded-md bg-[#111E3B] border border-[#223B73] px-2 py-0.5 text-blue-300 shrink-0">
                      {isBusy ? "..." : p.badge}
                    </span>
                  </button>
                );
              })}
            </div>

            <p className="mt-5 text-center text-[11px] text-slate-500">
              All records use fictional `@example.com` contacts · Enforced by{" "}
              <span className="text-slate-300 font-mono-num">policy.py</span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
