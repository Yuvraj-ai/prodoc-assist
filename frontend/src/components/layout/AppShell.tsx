import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarClock,
  Check,
  ChevronsUpDown,
  LayoutGrid,
  LogOut,
  Menu,
  MessagesSquare,
  Moon,
  PanelLeft,
  ScrollText,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  UsersRound,
  X,
} from "lucide-react";
import { apiFetch } from "../../lib/api";
import type { ClinicianSummary } from "../../types/api";
import { useAuth } from "../../context/AuthContext";
import { useAssistant } from "../../context/AssistantContext";
import { useTheme } from "../../context/ThemeContext";
import { IosSharpSpinner } from "../ui/Spinner";
import { cn } from "../../lib/utils";

interface AppShellProps {
  children: React.ReactNode;
  floatingAssistant?: React.ReactNode;
}

const SIDEBAR_PIN_STORAGE_KEY = "prodoc-sidebar-pinned";

const STAFF_PERSONAS = [
  { key: "admin", label: "Admin", fullName: "Nisha Raghavan", sub: "Governance & Audit" },
  { key: "front_desk", label: "Front Desk", fullName: "Amit Solanki", sub: "Reception Desk 1" },
];

const DEFAULT_CLINICIAN_PERSONAS = [
  { key: "dr_a", label: "Dr. Aruna", fullName: "Dr. Aruna Bhatt", sub: "General Med · Rm 101" },
  { key: "dr_b", label: "Dr. Balaji", fullName: "Dr. Balaji Raman", sub: "Internal Med · Rm 102" },
  { key: "dr_c", label: "Dr. Chitra", fullName: "Dr. Chitra Menon", sub: "Pediatrics · Rm 103" },
];

function readInitialPinned(): boolean {
  try {
    if (
      typeof window !== "undefined" &&
      window.localStorage &&
      typeof window.localStorage.getItem === "function"
    ) {
      const saved = window.localStorage.getItem(SIDEBAR_PIN_STORAGE_KEY);
      if (saved === "false") return false;
      if (saved === "true") return true;
    }
  } catch {
    // ignore storage errors in restricted environments
  }
  return true;
}

/** Geometric radial-petal Cobalt emblem inspired by Reference Image 2 */
function ProdocWheelMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className={cn("h-7 w-7 shrink-0", className)}
    >
      {Array.from({ length: 8 }).map((_, i) => (
        <g key={i} transform={`rotate(${i * 45} 14 14)`}>
          <path
            d="M14 2.2L16.3 9.2L14 11.4L11.7 9.2L14 2.2Z"
            fill={i % 2 === 0 ? "#1D5AE6" : "#4E86FF"}
          />
        </g>
      ))}
      <circle cx="14" cy="14" r="2.4" className="fill-surface" />
    </svg>
  );
}

export function AppShell({ children, floatingAssistant }: AppShellProps) {
  const { session, logout, loginWithDemo } = useAuth();
  const { openAssistant, pageContextPatient } = useAssistant();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();

  const [sidebarPinned, setSidebarPinned] = useState<boolean>(readInitialPinned);
  const [hoverExpanded, setHoverExpanded] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [switchingKey, setSwitchingKey] = useState<string | null>(null);
  const [personaSearch, setPersonaSearch] = useState("");

  const { data: liveClinicians } = useQuery({
    queryKey: ["clinicians"],
    queryFn: () => apiFetch<ClinicianSummary[]>("/api/clinicians"),
    enabled: Boolean(session),
  });

  const personaList = useMemo(() => {
    const clinRows =
      liveClinicians && liveClinicians.length > 0
        ? liveClinicians.map((c) => {
            const first = c.name.replace(/^Dr\.\s+/i, "").split(" ")[0];
            return {
              key: c.key,
              label: `Dr. ${first}`,
              fullName: c.name,
              sub: `${c.specialty || "Clinician"} · ${c.room_number || ""}`.replace(
                /\s·\s$/,
                ""
              ),
            };
          })
        : DEFAULT_CLINICIAN_PERSONAS;
    return [...STAFF_PERSONAS, ...clinRows];
  }, [liveClinicians]);

  const filteredPersonas = useMemo(() => {
    const q = personaSearch.trim().toLowerCase();
    if (!q) return personaList;
    return personaList.filter(
      (p) =>
        p.fullName.toLowerCase().includes(q) ||
        p.label.toLowerCase().includes(q) ||
        p.sub.toLowerCase().includes(q)
    );
  }, [personaList, personaSearch]);

  const collapseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);

  const toggleSidebarPinned = useCallback(() => {
    setSidebarPinned((prev) => {
      const next = !prev;
      try {
        if (
          typeof window !== "undefined" &&
          window.localStorage &&
          typeof window.localStorage.setItem === "function"
        ) {
          window.localStorage.setItem(SIDEBAR_PIN_STORAGE_KEY, String(next));
        }
      } catch {
        // ignore
      }
      if (!next) {
        setHoverExpanded(false);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    function onDocMouseDown(e: MouseEvent) {
      if (
        userMenuRef.current &&
        !userMenuRef.current.contains(e.target as Node)
      ) {
        setUserMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, []);

  const handleSidebarEnter = useCallback(() => {
    if (sidebarPinned) return;
    if (collapseTimer.current) {
      clearTimeout(collapseTimer.current);
      collapseTimer.current = null;
    }
    setHoverExpanded(true);
  }, [sidebarPinned]);

  const handleSidebarLeave = useCallback(() => {
    if (sidebarPinned) return;
    collapseTimer.current = setTimeout(() => {
      setHoverExpanded(false);
    }, 140);
  }, [sidebarPinned]);

  if (!session) return <>{children}</>;

  const isExpanded = sidebarPinned || hoverExpanded || mobileOpen;

  const navItems = [
    { to: "/", label: "Overview", icon: LayoutGrid, end: true },
    { to: "/patients", label: "Patients", icon: UsersRound, end: false },
    {
      to: "/appointments",
      label: "Appointments",
      icon: CalendarClock,
      end: false,
    },
    {
      to: "/assistant",
      label: "Prodoc AI",
      icon: MessagesSquare,
      end: false,
    },
    ...(session.capabilities.can_view_audit
      ? [{ to: "/audit", label: "Audit Log", icon: ScrollText, end: false }]
      : []),
  ];

  const handlePersonaSwitch = async (key: string) => {
    if (key === session.user.key) return;
    setSwitchingKey(key);
    try {
      await loginWithDemo(key);
      setUserMenuOpen(false);
    } finally {
      setSwitchingKey(null);
    }
  };

  const handleLogout = async () => {
    setUserMenuOpen(false);
    await logout();
    navigate("/login");
  };

  const initials = session.user.name
    .replace(/^Dr\.\s+/i, "")
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  const roleSubtitle = session.user.room_number
    ? `${session.user.specialty || "Clinician"} · ${session.user.room_number}`
    : session.user.role === "admin"
      ? "Governance & Audit"
      : "Reception Desk 1";

  return (
    <div className="h-[100dvh] flex flex-col md:flex-row bg-canvas text-ink overflow-hidden">
      {/* Compact Mobile-Only Strip (< md) */}
      <div className="md:hidden h-12 bg-surface border-b border-line px-4 flex items-center justify-between shrink-0 z-30">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileOpen((o) => !o)}
            aria-label="Toggle navigation"
            className="h-8 w-8 rounded-lg border border-line flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <ProdocWheelMark className="h-6 w-6" />
          <span className="font-semibold text-[15px] tracking-tight text-ink">
            Prodoc
          </span>
        </div>
        <span className="rounded-md bg-status-info-soft px-2 py-0.5 text-[10px] font-semibold text-primary">
          {session.user.name}
        </span>
      </div>

      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 top-12 z-20 bg-slate-950/45 backdrop-blur-[1px] md:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Left Structured Sidebar (Reference Image 2: Pinned 264px OR Contracted 64px Hover Rail) */}
      <aside
        onMouseEnter={handleSidebarEnter}
        onMouseLeave={handleSidebarLeave}
        className={cn(
          "-translate-x-full md:translate-x-0 fixed md:static top-12 md:top-0 bottom-0 left-0 z-30 bg-surface border-r border-line flex flex-col shrink-0 transition-[width,transform] duration-200 ease-out",
          mobileOpen && "translate-x-0",
          isExpanded ? "w-[264px]" : "w-[64px]"
        )}
      >
        {/* 1. Brand + Pin/Contract Mode Toggle Row */}
        <div
          className={cn(
            "h-14 border-b border-line flex items-center shrink-0",
            isExpanded ? "justify-between px-4" : "justify-center px-2"
          )}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <ProdocWheelMark />
            {isExpanded && (
              <div className="min-w-0 leading-tight">
                <div className="font-semibold text-[15.5px] tracking-[-0.02em] text-ink truncate">
                  Prodoc
                </div>
                <div className="text-[11px] text-ink-subtle truncate">
                  Sunrise Clinic
                </div>
              </div>
            )}
          </div>

          {isExpanded && (
            <button
              type="button"
              onClick={toggleSidebarPinned}
              aria-label="Toggle sidebar mode"
              title={
                sidebarPinned
                  ? "Switch to contracted hover sidebar"
                  : "Pin sidebar open"
              }
              className={cn(
                "h-7 w-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer shrink-0",
                sidebarPinned
                  ? "text-ink-muted hover:text-ink hover:bg-surface-muted"
                  : "bg-status-info-soft text-primary border border-primary/25"
              )}
            >
              <PanelLeft className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* 2. Quick AI Search Trigger Row */}
        <div className="border-b border-line px-2.5 py-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              openAssistant(pageContextPatient ?? undefined);
            }}
            title="Ask Prodoc AI (⌘K)"
            className={cn(
              "w-full h-9 rounded-xl flex items-center text-[13px] text-ink-muted hover:text-ink hover:bg-surface-muted/70 transition-colors cursor-pointer",
              isExpanded ? "justify-between px-2.5" : "justify-center"
            )}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Search className="h-4 w-4 text-ink-subtle shrink-0" />
              {isExpanded && <span className="truncate">Ask Prodoc AI</span>}
            </span>
            {isExpanded && (
              <kbd className="rounded border border-line bg-surface-muted px-1.5 py-0.5 font-mono-num text-[10px] text-ink-subtle">
                ⌘K
              </kbd>
            )}
          </button>
        </div>

        {/* 3. Main Menu + Safety & Demo Persona Card */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden px-2.5 py-3 flex flex-col justify-between gap-4 min-h-0">
          <nav aria-label="Main navigation" className="space-y-1">
            {isExpanded && (
              <div className="px-2.5 pb-1.5 text-[11.5px] font-medium text-ink-subtle">
                Menu
              </div>
            )}
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  title={!isExpanded ? item.label : undefined}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center rounded-xl text-[13.5px] transition-all",
                      isExpanded
                        ? "gap-2.5 px-3 py-2"
                        : "h-10 w-10 mx-auto justify-center",
                      isActive
                        ? "bg-surface border border-line-strong/80 shadow-[0_1px_2px_rgba(13,27,42,0.06)] text-ink font-medium"
                        : "border border-transparent text-ink-muted hover:text-ink hover:bg-surface-muted/70"
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon
                        className={cn(
                          "h-[17px] w-[17px] shrink-0",
                          isActive ? "text-primary" : "text-ink-muted"
                        )}
                      />
                      {isExpanded && <span className="truncate">{item.label}</span>}
                    </>
                  )}
                </NavLink>
              );
            })}
          </nav>

          {/* 4. Safety Scope & Demo Persona Card (Reference Image 2 Callout Card / Collapsed Orb) */}
          {isExpanded ? (
            <div className="rounded-2xl border border-primary/15 bg-gradient-to-br from-primary/[0.08] via-status-info-soft/75 to-surface p-3.5 space-y-2.5">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-full bg-surface border border-primary/20 shadow-xs flex items-center justify-center text-primary shrink-0">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div className="min-w-0 leading-tight">
                  <div className="text-[10.5px] text-ink-muted">
                    Safety guardrail:
                  </div>
                  <div className="text-[11.5px] font-semibold text-ink tracking-tight">
                    SYNTHETIC DATA ONLY
                  </div>
                </div>
              </div>

              <p className="text-[11.5px] text-ink-muted leading-snug">
                No clinical diagnosis or treatment advice. Switch demo clinic role:
              </p>

              {/* Scalable Demo Persona Switcher inside Sidebar Card (handles 3 or 30+ doctors) */}
              {personaList.length <= 5 ? (
                <div className="grid grid-cols-2 gap-1 pt-0.5">
                  {personaList.map((p) => {
                    const active = session.user.key === p.key;
                    const busy = switchingKey === p.key;
                    return (
                      <button
                        key={p.key}
                        type="button"
                        disabled={Boolean(switchingKey)}
                        onClick={() => void handlePersonaSwitch(p.key)}
                        className={cn(
                          "rounded-lg px-2 py-1.5 text-[11px] font-medium flex items-center justify-center gap-1 transition-all cursor-pointer",
                          p.key === "admin" && "col-span-2",
                          active
                            ? "bg-surface border border-primary/35 text-primary font-semibold shadow-xs"
                            : "bg-surface/75 border border-line/80 text-ink-muted hover:text-ink hover:bg-surface"
                        )}
                      >
                        {busy && <IosSharpSpinner className="h-2.5 w-2.5" />}
                        <span className="truncate">{p.label}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <select
                  aria-label="Switch demo clinic role"
                  value={session.user.key}
                  disabled={Boolean(switchingKey)}
                  onChange={(e) => void handlePersonaSwitch(e.target.value)}
                  className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink cursor-pointer"
                >
                  {personaList.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.fullName} ({p.sub})
                    </option>
                  ))}
                </select>
              )}
            </div>
          ) : (
            <div className="flex justify-center pb-1">
              <div
                title="SYNTHETIC DATA ONLY — No clinical diagnosis"
                className="h-9 w-9 rounded-full border border-primary/25 bg-status-info-soft/75 text-primary flex items-center justify-center"
              >
                <ShieldCheck className="h-4 w-4" />
              </div>
            </div>
          )}
        </div>

        {/* 5. Preferences / Theme Utility Section (Reference Image 2 Bottom Rows) */}
        <div className="border-t border-line px-2.5 py-2 space-y-0.5 shrink-0">
          <button
            type="button"
            onClick={toggleSidebarPinned}
            title={
              sidebarPinned
                ? "Sidebar mode: Pinned expanded (click for hover view)"
                : "Sidebar mode: Contracted hover (click to pin)"
            }
            className={cn(
              "w-full h-9 rounded-xl flex items-center text-[13px] text-ink-muted hover:text-ink hover:bg-surface-muted/70 transition-colors cursor-pointer",
              isExpanded ? "justify-between px-2.5" : "justify-center"
            )}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <SlidersHorizontal className="h-4 w-4 shrink-0" />
              {isExpanded && <span className="truncate">Sidebar view</span>}
            </span>
            {isExpanded && (
              <span className="rounded-md bg-surface-muted border border-line px-1.5 py-0.5 text-[10.5px] font-medium text-ink">
                {sidebarPinned ? "Expanded" : "Hover"}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
            title={theme === "dark" ? "Switch to Light mode" : "Switch to Dark mode"}
            className={cn(
              "w-full h-9 rounded-xl flex items-center text-[13px] text-ink-muted hover:text-ink hover:bg-surface-muted/70 transition-colors cursor-pointer",
              isExpanded ? "justify-between px-2.5" : "justify-center"
            )}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              {theme === "dark" ? (
                <Sun className="h-4 w-4 shrink-0" />
              ) : (
                <Moon className="h-4 w-4 shrink-0" />
              )}
              {isExpanded && (
                <span className="truncate">
                  {theme === "dark" ? "Light mode" : "Dark mode"}
                </span>
              )}
            </span>
          </button>
        </div>

        {/* 6. Active User Footer + Upward Persona/Sign-Out Menu (Reference Image 2 Footer) */}
        <div
          ref={userMenuRef}
          className="border-t border-line p-2.5 relative shrink-0"
        >
          <button
            type="button"
            onClick={() => setUserMenuOpen((o) => !o)}
            className={cn(
              "w-full rounded-xl p-1.5 flex items-center hover:bg-surface-muted/70 transition-colors cursor-pointer",
              isExpanded ? "justify-between gap-2.5" : "justify-center"
            )}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-8 w-8 rounded-full bg-primary text-primary-fg flex items-center justify-center text-xs font-semibold shrink-0">
                {initials}
              </div>
              {isExpanded && (
                <div className="min-w-0 text-left leading-tight">
                  <div className="text-[13px] font-semibold text-ink truncate">
                    {session.user.name}
                  </div>
                  <div className="text-[11px] text-ink-subtle truncate">
                    {roleSubtitle}
                  </div>
                </div>
              )}
            </div>
            {isExpanded && (
              <ChevronsUpDown className="h-4 w-4 text-ink-subtle shrink-0" />
            )}
          </button>

          {userMenuOpen && (
            <div className="absolute bottom-[calc(100%+6px)] left-2.5 right-2.5 min-w-[232px] rounded-xl bg-surface-raised border border-line shadow-drawer py-1.5 z-50 animate-scale-in">
              <div className="px-3 py-2 border-b border-line">
                <p className="text-xs font-semibold text-ink truncate">
                  {session.user.name}
                </p>
                <p className="text-[11px] text-ink-muted truncate font-mono-num">
                  {session.user.email}
                </p>
              </div>

              <div className="py-1 border-b border-line">
                <p className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-subtle">
                  Switch Demo Account ({personaList.length})
                </p>
                {personaList.length > 5 && (
                  <div className="px-2.5 pb-1.5">
                    <input
                      type="text"
                      value={personaSearch}
                      onChange={(e) => setPersonaSearch(e.target.value)}
                      placeholder="Filter doctor or role…"
                      className="w-full rounded-lg border border-line bg-canvas px-2 py-1 text-xs focus:outline-none"
                    />
                  </div>
                )}
                <div className="max-h-52 overflow-y-auto">
                  {filteredPersonas.map((p) => {
                    const active = session.user.key === p.key;
                    return (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => void handlePersonaSwitch(p.key)}
                        className={cn(
                          "w-full text-left px-3 py-1.5 text-xs flex items-center justify-between gap-2 cursor-pointer",
                          active
                            ? "bg-status-info-soft text-primary font-semibold"
                            : "text-ink-muted hover:bg-surface-muted hover:text-ink"
                        )}
                      >
                        <span className="truncate">
                          {p.fullName}{" "}
                          <span className="text-[10.5px] opacity-75">· {p.sub}</span>
                        </span>
                        {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="flex items-center gap-2 w-full px-3 py-2 text-xs text-status-error hover:bg-status-error-soft transition-colors cursor-pointer font-medium"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Surface (Full 100dvh Height — Flush on /assistant, Padded Container Elsewhere) */}
      {location.pathname === "/assistant" ? (
        <main
          key={location.pathname}
          className="flex-1 min-w-0 min-h-0 overflow-hidden bg-surface flex flex-col animate-fade-in"
        >
          {children}
        </main>
      ) : (
        <main
          key={location.pathname}
          className="flex-1 min-w-0 overflow-y-auto bg-canvas px-4 sm:px-6 lg:px-8 py-6 pb-28 animate-fade-in"
        >
          <div className="mx-auto max-w-[84rem]">{children}</div>
        </main>
      )}

      {floatingAssistant}
    </div>
  );
}
