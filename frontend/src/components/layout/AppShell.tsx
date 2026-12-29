import React, { useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  CalendarClock,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldAlert,
  Sparkles,
  Sun,
  UsersRound,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { InlineSpinner, ProdocLogo } from "../ui/MotionAndLoaders";

interface AppShellProps {
  children: React.ReactNode;
  floatingAssistant?: React.ReactNode;
}

const PERSONA_SWITCH = [
  { key: "admin", label: "Admin" },
  { key: "front_desk", label: "Front Desk" },
  { key: "dr_a", label: "Dr. Aruna" },
  { key: "dr_b", label: "Dr. Balaji" },
  { key: "dr_c", label: "Dr. Chitra" },
];

export function AppShell({ children, floatingAssistant }: AppShellProps) {
  const { session, logout, loginWithDemo } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [switchingKey, setSwitchingKey] = useState<string | null>(null);

  if (!session) return <>{children}</>;

  const workspaceItems = [
    { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
    { to: "/patients", label: "Patients", icon: UsersRound, end: false },
    { to: "/appointments", label: "Appointments", icon: CalendarClock, end: false },
  ];

  const intelligenceItems = [
    { to: "/assistant", label: "Prodoc AI", icon: Sparkles, end: false },
    ...(session.capabilities.can_view_audit
      ? [{ to: "/audit", label: "Audit Log", icon: ShieldAlert, end: false }]
      : []),
  ];

  const handlePersonaSwitch = async (key: string) => {
    if (key === session.user.key) return;
    setSwitchingKey(key);
    try {
      await loginWithDemo(key);
    } finally {
      setSwitchingKey(null);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  const initials = session.user.name
    .replace("Dr. ", "")
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[var(--bg-tinted)] text-[var(--text-primary)]">
      {/* Sticky Healthcare Safety Banner */}
      <div className="sticky top-0 z-40 border-b border-white/10 bg-[#1546C2] dark:bg-[#0F2C7A] text-white px-4 py-1.5 text-xs flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 font-medium tracking-wide truncate">
          <span className="inline-block h-2 w-2 rounded-full bg-emerald-300 shrink-0" />
          <span className="truncate">
            SYNTHETIC DATA ONLY — Sunrise Health Clinic (Chandanvan) fictional records; no clinical diagnosis or treatment.
          </span>
        </div>
        <div className="hidden md:flex items-center gap-1.5 shrink-0">
          <span className="text-white/75 text-[11px] mr-1">Switch Role:</span>
          {PERSONA_SWITCH.map((p) => {
            const active = session.user.key === p.key;
            const busy = switchingKey === p.key;
            return (
              <button
                key={p.key}
                type="button"
                disabled={switchingKey !== null}
                onClick={() => void handlePersonaSwitch(p.key)}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                  active
                    ? "bg-white text-[#1546C2] shadow-xs"
                    : "bg-white/14 text-white hover:bg-white/24"
                }`}
              >
                {busy && <InlineSpinner className="h-3 w-3" />}
                <span>{p.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-1 min-h-0">
        {/* Desktop Collapsible Architectural Sidebar */}
        <aside
          className={`hidden lg:flex lg:flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] transition-[width] duration-300 ease-out shrink-0 ${
            collapsed ? "lg:w-[76px]" : "lg:w-[260px]"
          }`}
        >
          {/* Brand Header */}
          <div className="h-16 px-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
            <ProdocLogo compact={collapsed} />
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="h-8 w-8 rounded-lg border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tinted)] transition shrink-0 cursor-pointer"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" strokeWidth={1.75} />
              ) : (
                <PanelLeftClose className="h-4 w-4" strokeWidth={1.75} />
              )}
            </button>
          </div>

          {/* Grouped Navigation */}
          <div className="flex-1 px-3 py-5 space-y-6 overflow-y-auto">
            <div>
              {!collapsed && (
                <div className="px-3 mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
                  Clinical Workspace
                </div>
              )}
              <nav className="space-y-1">
                {workspaceItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      title={collapsed ? item.label : undefined}
                      className={({ isActive }) =>
                        `relative flex items-center ${
                          collapsed ? "justify-center px-0" : "gap-3 px-3.5"
                        } py-2.5 rounded-xl text-sm font-medium transition group ${
                          isActive
                            ? "bg-[var(--bg-accent-wash)] text-[var(--accent-primary)]"
                            : "text-[var(--text-secondary)] hover:bg-[var(--bg-tinted)] hover:text-[var(--text-primary)]"
                        }`
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {isActive && (
                            <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[var(--accent-primary)]" />
                          )}
                          <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.85} />
                          {!collapsed && <span>{item.label}</span>}
                        </>
                      )}
                    </NavLink>
                  );
                })}
              </nav>
            </div>

            <div>
              {!collapsed && (
                <div className="px-3 mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
                  Intelligence & Governance
                </div>
              )}
              <nav className="space-y-1">
                {intelligenceItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      title={collapsed ? item.label : undefined}
                      className={({ isActive }) =>
                        `relative flex items-center ${
                          collapsed ? "justify-center px-0" : "gap-3 px-3.5"
                        } py-2.5 rounded-xl text-sm font-medium transition group ${
                          isActive
                            ? "bg-[var(--bg-accent-wash)] text-[var(--accent-primary)]"
                            : "text-[var(--text-secondary)] hover:bg-[var(--bg-tinted)] hover:text-[var(--text-primary)]"
                        }`
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {isActive && (
                            <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[var(--accent-primary)]" />
                          )}
                          <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.85} />
                          {!collapsed && <span>{item.label}</span>}
                        </>
                      )}
                    </NavLink>
                  );
                })}
              </nav>
            </div>
          </div>

          {/* Bottom Controls & Active Staff Profile */}
          <div className="p-3 border-t border-[var(--border-subtle)] space-y-2.5">
            <div
              className={`flex items-center ${
                collapsed ? "flex-col gap-2" : "justify-between"
              } px-1`}
            >
              {!collapsed && (
                <span className="text-[11px] font-medium text-[var(--text-muted)]">
                  Appearance
                </span>
              )}
              <button
                type="button"
                onClick={toggleTheme}
                aria-label="Toggle color theme"
                className="h-8 w-8 rounded-lg border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-tinted)] hover:text-[var(--text-primary)] transition cursor-pointer"
              >
                {theme === "dark" ? (
                  <Sun className="h-4 w-4" strokeWidth={1.85} />
                ) : (
                  <Moon className="h-4 w-4" strokeWidth={1.85} />
                )}
              </button>
            </div>

            <div
              className={`rounded-xl bg-[var(--bg-tinted)] border border-[var(--border-subtle)] ${
                collapsed ? "p-2 flex flex-col items-center gap-2" : "p-3"
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-8 w-8 rounded-lg bg-[#1D5AE6] text-white font-mono-num text-xs font-semibold flex items-center justify-center shrink-0">
                  {initials}
                </div>
                {!collapsed && (
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold truncate">
                      {session.user.name}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      {session.user.room_number || session.user.role.replace("_", " ")}
                    </div>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => void handleLogout()}
                title="Sign out"
                className={`${
                  collapsed ? "h-8 w-8" : "mt-2.5 w-full px-3 py-1.5"
                } flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-secondary)] hover:text-rose-600 hover:border-rose-500/30 transition cursor-pointer`}
              >
                <LogOut className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />
                {!collapsed && <span>Sign out</span>}
              </button>
            </div>
          </div>
        </aside>

        {/* Mobile Header + Main Viewport */}
        <div className="flex-1 flex flex-col min-w-0">
          <header className="lg:hidden flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
                className="h-10 w-10 rounded-xl border border-[var(--border-subtle)] flex items-center justify-center"
              >
                <Menu className="h-5 w-5" strokeWidth={1.85} />
              </button>
              <ProdocLogo />
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="h-10 w-10 rounded-xl border border-[var(--border-subtle)] flex items-center justify-center"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4" strokeWidth={1.85} />
              ) : (
                <Moon className="h-4 w-4" strokeWidth={1.85} />
              )}
            </button>
          </header>

          {mobileOpen && (
            <div className="fixed inset-0 z-50 lg:hidden flex">
              <div
                className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
                onClick={() => setMobileOpen(false)}
              />
              <div className="relative z-10 w-72 max-w-[85vw] bg-[var(--bg-surface)] h-full p-4 flex flex-col border-r border-[var(--border-subtle)] animate-page-enter">
                <div className="flex items-center justify-between pb-4 border-b border-[var(--border-subtle)]">
                  <ProdocLogo subtitle="Clinic OS" />
                  <button
                    type="button"
                    onClick={() => setMobileOpen(false)}
                    className="h-9 w-9 rounded-lg flex items-center justify-center border border-[var(--border-subtle)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <nav className="flex-1 py-4 space-y-1">
                  {[...workspaceItems, ...intelligenceItems].map((item) => {
                    const Icon = item.icon;
                    return (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        end={item.end}
                        onClick={() => setMobileOpen(false)}
                        className={({ isActive }) =>
                          `flex items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-medium ${
                            isActive
                              ? "bg-[var(--bg-accent-wash)] text-[var(--accent-primary)]"
                              : "text-[var(--text-secondary)]"
                          }`
                        }
                      >
                        <Icon className="h-[18px] w-[18px]" strokeWidth={1.85} />
                        <span>{item.label}</span>
                      </NavLink>
                    );
                  })}
                </nav>
                <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    {PERSONA_SWITCH.map((p) => (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => {
                          void handlePersonaSwitch(p.key);
                          setMobileOpen(false);
                        }}
                        className={`rounded-lg px-2.5 py-2 text-xs font-medium border ${
                          session.user.key === p.key
                            ? "border-[#1D5AE6] bg-[var(--bg-accent-wash)] text-[var(--accent-primary)]"
                            : "border-[var(--border-subtle)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="w-full rounded-xl border border-[var(--border-subtle)] py-2.5 text-xs font-medium"
                  >
                    Sign out ({session.user.name})
                  </button>
                </div>
              </div>
            </div>
          )}

          <main
            key={location.pathname}
            className="flex-1 px-4 sm:px-6 lg:px-8 py-6 pb-28 max-w-[1440px] w-full mx-auto animate-page-enter"
          >
            {children}
          </main>
        </div>
      </div>

      {floatingAssistant}
    </div>
  );
}
