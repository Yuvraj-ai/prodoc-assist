import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Eye,
  EyeOff,
  ShieldCheck,
  Stethoscope,
  UserCog,
  Users,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { ApiRequestError } from "../lib/api";
import { IosSharpSpinner } from "../components/ui/Spinner";
import { ProdocLogo } from "../components/ui/MotionAndLoaders";

const DEMO_PERSONAS = [
  {
    key: "admin",
    name: "Nisha Raghavan",
    badge: "Admin",
    icon: ShieldCheck,
    accent: "text-[#1D5AE6]",
  },
  {
    key: "front_desk",
    name: "Amit Solanki",
    badge: "Front Desk",
    icon: Users,
    accent: "text-[#0EA5E9]",
  },
  {
    key: "dr_a",
    name: "Dr. Aruna Bhatt",
    badge: "Gen Med · Rm 101",
    icon: Stethoscope,
    accent: "text-[#1D5AE6]",
  },
  {
    key: "dr_b",
    name: "Dr. Balaji Raman",
    badge: "Int Med · Rm 102",
    icon: Stethoscope,
    accent: "text-[#2563EB]",
  },
  {
    key: "dr_c",
    name: "Dr. Chitra Menon",
    badge: "Pediatrics · Rm 103",
    icon: UserCog,
    accent: "text-[#0284C7]",
  },
];

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function annularSectorPath(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  startDeg: number,
  endDeg: number
): string {
  const p1 = polarToCartesian(cx, cy, rOuter, startDeg);
  const p2 = polarToCartesian(cx, cy, rOuter, endDeg);
  const p3 = polarToCartesian(cx, cy, rInner, endDeg);
  const p4 = polarToCartesian(cx, cy, rInner, startDeg);
  const largeArc = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    "Z",
  ].join(" ");
}

/**
 * Sweeping concentric polar-grid geometric mosaic inspired by MongoDB Atlas's
 * architectural artwork, calibrated strictly in Prodoc Cobalt, Sapphire, and Ice Sky.
 */
function ProdocPolarMosaic() {
  const cells = useMemo(() => {
    const cx = 1320;
    const cy = 840;
    const rings = [260, 405, 550, 695, 840, 985, 1130];
    const stepDeg = 13;
    const angles: number[] = [];
    for (let a = 175; a <= 266; a += stepDeg) {
      angles.push(a);
    }

    const fills: Record<string, string> = {
      "0-0": "#0A2254",
      "0-2": "#1D5AE6",
      "0-3": "#38BDF8",
      "0-5": "#1546C2",
      "1-1": "#38BDF8",
      "1-2": "#091F4E",
      "1-4": "#1D5AE6",
      "1-5": "#60A5FA",
      "2-0": "#1648C7",
      "2-1": "#0B2968",
      "2-3": "#38BDF8",
      "2-4": "#0D327D",
      "2-6": "#1D5AE6",
      "3-1": "#1D5AE6",
      "3-2": "#60A5FA",
      "3-4": "#0A2254",
      "3-5": "#38BDF8",
      "4-0": "#38BDF8",
      "4-2": "#0D327D",
      "4-3": "#1D5AE6",
      "4-5": "#1546C2",
      "5-2": "#1648C7",
      "5-4": "#0A2254",
    };

    const out: Array<{ key: string; d: string; fill: string }> = [];
    for (let ri = 0; ri < rings.length - 1; ri++) {
      const rIn = rings[ri];
      const rOut = rings[ri + 1];
      for (let ai = 0; ai < angles.length - 1; ai++) {
        const k = `${ri}-${ai}`;
        const fill = fills[k] || "transparent";
        if (ri >= 4 && fill === "transparent" && ai < 2) continue;
        out.push({
          key: k,
          d: annularSectorPath(
            cx,
            cy,
            rIn,
            rOut,
            angles[ai],
            angles[ai + 1]
          ),
          fill,
        });
      }
    }
    return out;
  }, []);

  return (
    <svg
      viewBox="0 0 1100 900"
      preserveAspectRatio="xMaxYMax slice"
      className="pointer-events-none absolute inset-0 h-full w-full select-none"
      aria-hidden="true"
    >
      <g>
        {cells.map((c) => (
          <path
            key={c.key}
            d={c.d}
            fill={c.fill}
            stroke="rgba(96, 165, 250, 0.19)"
            strokeWidth="1.1"
          />
        ))}
      </g>
    </svg>
  );
}

export function LoginPage() {
  const { loginWithPassword, loginWithDemo } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canSubmitForm =
    email.trim().length > 3 && password.trim().length > 0 && submitting === null;

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password.trim()) return;
    setErrorMsg(null);
    setSubmitting("form");
    try {
      await loginWithPassword(email.trim(), password);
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
    <div className="min-h-[100dvh] w-full flex flex-col lg:flex-row bg-white text-[#0D1B2A]">
      {/* Left Crisp White Sign-In Rail (MongoDB Atlas proportions & hierarchy) */}
      <section className="w-full lg:w-[390px] xl:w-[416px] shrink-0 bg-white px-7 sm:px-10 py-9 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-[#E2E8F0] z-10">
        <div>
          {/* Top-Left Brand Mark */}
          <ProdocLogo variant="dark" />

          {/* Editorial Serif Heading */}
          <h1
            className="mt-8 text-[32px] leading-[1.12] font-normal text-[#0F388A] tracking-[-0.015em]"
            style={{ fontFamily: "'Instrument Serif', Georgia, serif" }}
          >
            Log in to your workspace
          </h1>

          {/* Subtitle w/ Synthetic Data Link Accent */}
          <p className="mt-2.5 text-[13px] font-semibold text-[#1C2D38]">
            Evaluation environment ·{" "}
            <span className="text-[#1D5AE6]">Synthetic Data Only</span>
          </p>

          {errorMsg && (
            <div
              role="alert"
              className="mt-4 rounded-[6px] border border-rose-500/40 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
            >
              {errorMsg}
            </div>
          )}

          {/* Full-Width Outlined Role Persona Buttons */}
          <div className="mt-6 space-y-2">
            {DEMO_PERSONAS.map((p) => {
              const Icon = p.icon;
              const isBusy = submitting === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  disabled={submitting !== null}
                  onClick={() => void handleDemoClick(p.key)}
                  className="w-full h-10 rounded-[6px] border border-[#889397]/75 hover:border-[#0D1B2A] hover:bg-[#F5F7FB] bg-white px-3.5 flex items-center justify-between text-[13px] font-medium text-[#1C2D38] transition-colors cursor-pointer disabled:opacity-55"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {isBusy ? (
                      <IosSharpSpinner className="w-4 h-4 text-[#1D5AE6]" />
                    ) : (
                      <Icon className={`w-4 h-4 shrink-0 ${p.accent}`} strokeWidth={1.9} />
                    )}
                    <span className="truncate">{p.name}</span>
                  </span>
                  <span className="font-mono-num text-[11px] text-[#5C6C75] shrink-0">
                    {p.badge}
                  </span>
                </button>
              );
            })}
          </div>

          <p className="mt-2.5 text-[11px] leading-[1.45] text-[#5C6C75]">
            <strong className="font-semibold text-[#3D4F58]">Note:</strong> All
            seeded personas use fictional{" "}
            <span className="font-mono-num">@example.com</span> records scoped
            by <span className="font-mono-num">policy.py</span>.
          </p>

          {/* Horizontal Divider */}
          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-[#E2E8F0]" />
            <span className="text-[11.5px] text-[#5C6C75]">
              Or with email and password
            </span>
            <div className="h-px flex-1 bg-[#E2E8F0]" />
          </div>

          {/* Standard Email + Password Form */}
          <form
            onSubmit={(e) => void handlePasswordSubmit(e)}
            className="space-y-3.5"
          >
            <div>
              <label
                htmlFor="prodoc-email"
                className="block text-[12px] font-semibold text-[#1C2D38] mb-1.5"
              >
                Email Address
              </label>
              <input
                id="prodoc-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="aruna.bhatt@example.com"
                className="w-full h-9 rounded-[6px] border border-[#889397]/80 bg-white px-3 text-[13.5px] text-[#0D1B2A] placeholder:text-[#9FA9B0] focus:border-[#1D5AE6] focus:ring-2 focus:ring-[#1D5AE6]/20 focus:outline-none transition"
              />
            </div>

            <div>
              <label
                htmlFor="prodoc-password"
                className="block text-[12px] font-semibold text-[#1C2D38] mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="prodoc-password"
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter clinic password"
                  className="w-full h-9 rounded-[6px] border border-[#889397]/80 bg-white pl-3 pr-9 text-[13.5px] text-[#0D1B2A] placeholder:text-[#9FA9B0] focus:border-[#1D5AE6] focus:ring-2 focus:ring-[#1D5AE6]/20 focus:outline-none transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5C6C75] hover:text-[#0D1B2A] cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="pt-1">
              <button
                type="submit"
                disabled={!canSubmitForm}
                className={`h-9 px-4 rounded-[6px] text-[13px] font-semibold inline-flex items-center gap-2 transition ${
                  canSubmitForm
                    ? "bg-[#1D5AE6] hover:bg-[#1648C7] text-white cursor-pointer"
                    : "bg-[#E8EDEB] text-[#889397] border border-[#C1C7C6] cursor-not-allowed"
                }`}
              >
                {submitting === "form" && (
                  <IosSharpSpinner className="w-3.5 h-3.5" />
                )}
                <span>Log in</span>
              </button>
            </div>
          </form>
        </div>

        <div className="pt-6 text-[11px] text-[#5C6C75] flex items-center justify-between">
          <span>Sunrise Health Clinic · Chandanvan</span>
          <span className="font-mono-num">09:00–18:00 IST</span>
        </div>
      </section>

      {/* Right Deep Midnight-Navy Architectural Canvas w/ Sweeping Polar Mosaic */}
      <section className="hidden lg:flex flex-1 bg-[#021024] text-white relative overflow-hidden p-14 xl:p-20">
        <ProdocPolarMosaic />

        <div className="relative z-10 max-w-[390px] pt-2">
          <h2 className="text-[30px] xl:text-[34px] font-bold tracking-[-0.02em] leading-[1.18] text-white">
            Your HIS holds half the story. Patient Journey OS holds the rest.
          </h2>
          <p className="mt-4 text-[15px] leading-[1.6] text-slate-300">
            Experience query-level RBAC, hybrid semantic-lexical handbook retrieval, and an assistant that verifies every source.
          </p>

          <button
            type="button"
            onClick={() => void handleDemoClick("dr_a")}
            className="mt-7 inline-flex items-center gap-2 text-[14px] font-semibold text-white pb-1 border-b-2 border-[#38BDF8] hover:text-[#7DD3FC] transition cursor-pointer"
          >
            <span>Explore Clinician Workspace</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>
    </div>
  );
}
