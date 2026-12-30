import React, { useCallback, useEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  CalendarClock,
  ChevronDown,
  LayoutDashboard,
  LogOut,
  Menu,
  MessagesSquare,
  Moon,
  ScrollText,
  ShieldCheck,
  Sun,
  UsersRound,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { Badge } from "../ui/StatusBadge";
import { IosSharpSpinner } from "../ui/Spinner";
import { ProdocLogo } from "../ui/MotionAndLoaders";
import { cn } from "../../lib/utils";

interface AppShellProps {
  children: React.ReactNode;
  floatingAssistant?: React.ReactNode;
}

const PERSONA_SWITCH = [
  { key: "admin", label: "Admin", sub: "Governance & Audit" },
  { key: "front_desk", label: "Front Desk", sub: "Reception Desk 1" },
  { key: "dr_a", label: "Dr. Aruna", sub: "General Medicine · Rm 101" },
  { key: "dr_b", label: "Dr. Balaji", sub: "Internal Medicine · Rm 102" },
  { key: "dr_c", label: "Dr. Chitra", sub: "Pediatrics · Rm 103" },
];

export function AppShell({ children, floatingAssistant }: AppShellProps) {
  const { session, logout, loginWithDemo } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [hoverExpanded, setHoverExpanded] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [switchingKey, setSwitchingKey] = useState<string | null>(null);

  const collapseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDocMouseDown(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, []);

  const handleSidebarEnter = useCallback(() => {
    if (collapseTimer.current) {
      clearTimeout(collapseTimer.current);
      collapseTimer.current = null;
    }
    setHoverExpanded(true);
  }, []);

  const handleSidebarLeave = useCallback(() => {
    collapseTimer.current = setTimeout(() => {
      setHoverExpanded(false);
    }, 150);
  }, []);

  if (!session) return <>{children}</>;

  const navSections = [
    {
      label: "Monitor",
      items: [{ to: "/", label: "Overview", icon: LayoutDashboard, end: true }],
    },
    {
      label: "Clinical",
      items: [
        { to: "/patients", label: "Patients", icon: UsersRound, end: false },
        {
          to: "/appointments",
          label: "Appointments",
          icon: CalendarClock,
          end: false,
        },
      ],
    },
    {
      label: "Intelligence",
      items: [
        {
          to: "/assistant",
          label: "Prodoc AI",
          icon: MessagesSquare,
          end: false,
        },
        ...(session.capabilities.can_view_audit
          ? [{ to: "/audit", label: "Audit Log", icon: ScrollText, end: false }]
          : []),
      ],
    },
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

  const isExpanded = hoverExpanded || mobileOpen;

  return (
    <div className="h-[100dvh] flex flex-col bg-canvas text-ink overflow-hidden">
      {/* Top Navbar (Ported from Mokinjay Navbar.tsx + Synthetic Safety Pill) */}
      <header className="h-12 bg-surface border-b border-line flex items-center justify-between px-4 md:px-5 shrink-0 z-30">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileOpen((o) => !o)}
            aria-label="Toggle sidebar"
            className="md:hidden p-1.5 rounded-lg hover:bg-surface-muted text-ink-muted transition-colors cursor-pointer"
          >
            {mobileOpen ? (
              <X className="w-5 h-5" />
            ) : (
              <Menu className="w-5 h-5" />
            )}
          </button>

          <ProdocLogo subtitle="Sunrise Clinic" />

          <span className="inline-flex items-center gap-1.5 rounded-[7px] border border-status-info/20 bg-status-info-soft px-2 py-0.5 text-[11px] font-medium text-status-info truncate">
            <ShieldCheck className="w-3 h-3 shrink-0" />
            <span className="truncate">
              SYNTHETIC DATA ONLY — No clinical diagnosis
            </span>
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Quick Role Evaluation Pills */}
          <div className="hidden lg:flex items-center gap-1 mr-2 rounded-lg border border-line bg-surface-muted/60 p-0.5">
            {PERSONA_SWITCH.map((p) => {
              const active = session.user.key === p.key;
              const busy = switchingKey === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  disabled={switchingKey !== null}
                  onClick={() => void handlePersonaSwitch(p.key)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] transition-colors cursor-pointer",
                    active
                      ? "bg-surface text-ink font-medium shadow-2xs border border-line/70"
                      : "text-ink-muted hover:text-ink"
                  )}
                >
                  {busy && <IosSharpSpinner className="w-3 h-3 text-primary" />}
                  <span>{p.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle color theme"
            className="p-2 rounded-lg hover:bg-surface-muted text-ink-muted hover:text-ink transition-colors cursor-pointer"
          >
            {theme === "dark" ? (
              <Sun className="w-4 h-4" />
            ) : (
              <Moon className="w-4 h-4" />
            )}
          </button>

          {/* Staff User Dropdown */}
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setUserMenuOpen((o) => !o)}
              className="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-surface-muted transition-colors cursor-pointer"
            >
              <div className="w-7 h-7 bg-primary text-primary-fg rounded-full flex items-center justify-center text-[11px] font-mono-num font-semibold">
                {initials}
              </div>
              <span className="text-[13px] text-ink font-medium hidden sm:block max-w-[150px] truncate">
                {session.user.name}
              </span>
              <Badge variant="outline" className="hidden sm:inline-flex">
                {session.user.room_number || session.user.role.replace("_", " ")}
              </Badge>
              <ChevronDown className="w-3.5 h-3.5 text-ink-subtle" />
            </button>

            {userMenuOpen && (
              <div className="absolute right-0 mt-2 w-60 bg-surface-raised border border-line rounded-xl shadow-menu py-1.5 z-50 animate-scale-in">
                <div className="px-4 py-2.5 border-b border-line">
                  <p className="text-[13px] font-semibold text-ink truncate">
                    {session.user.name}
                  </p>
                  <p className="text-[11.5px] text-ink-subtle truncate">
                    {session.user.email}
                  </p>
                </div>

                {/* Mobile/Tablet Persona Switcher inside menu */}
                <div className="lg:hidden px-3 py-2 border-b border-line space-y-1">
                  <p className="text-[10px] font-mono-num uppercase tracking-wider text-ink-subtle px-1">
                    Switch Evaluation Persona
                  </p>
                  {PERSONA_SWITCH.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => {
                        void handlePersonaSwitch(p.key);
                        setUserMenuOpen(false);
                      }}
                      className={cn(
                        "w-full text-left rounded-md px-2 py-1.5 text-xs flex items-center justify-between",
                        session.user.key === p.key
                          ? "bg-status-info-soft text-status-info font-medium"
                          : "text-ink-muted hover:bg-surface-muted"
                      )}
                    >
                      <span>{p.label}</span>
                      <span className="text-[10.5px] text-ink-subtle">
                        {p.sub}
                      </span>
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="w-full px-4 py-2 text-left text-[13px] text-status-error hover:bg-status-error-soft flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign out</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Workspace Container: Hover-Expanding Sidebar + Scrollable Viewport */}
      <div className="flex flex-1 min-h-0 relative">
        {mobileOpen && (
          <div
            className="fixed inset-0 bg-black/35 z-20 md:hidden"
            style={{ top: "3rem" }}
            onClick={() => setMobileOpen(false)}
          />
        )}

        {/* Mokinjay Hover-Expanding Sidebar (`w-14` icon rail -> `w-56` on hover) */}
        <aside
          onMouseEnter={handleSidebarEnter}
          onMouseLeave={handleSidebarLeave}
          className={cn(
            mobileOpen ? "translate-x-0" : "-translate-x-full",
            "md:translate-x-0",
            "fixed md:static top-12 bottom-0 left-0 z-20",
            isExpanded ? "w-56" : "w-14",
            "bg-surface border-r border-line flex flex-col shrink-0",
            "transition-all duration-200 ease-out overflow-y-auto overflow-x-hidden"
          )}
        >
          <nav className="flex-1 px-2 py-4 space-y-4">
            {navSections.map((section) => (
              <div key={section.label}>
                {isExpanded ? (
                  <p className="text-[11px] font-medium text-ink-subtle px-3 pb-1.5 whitespace-nowrap">
                    {section.label}
                  </p>
                ) : (
                  <div className="h-[1px] bg-line mx-2 mb-2" />
                )}
                <div className="space-y-0.5">
                  {section.items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        end={item.end}
                        onClick={() => setMobileOpen(false)}
                        title={!isExpanded ? item.label : undefined}
                        className={({ isActive }) =>
                          cn(
                            "flex items-center rounded-lg text-[13.5px] transition-colors duration-150 whitespace-nowrap",
                            isExpanded
                              ? "gap-2.5 px-3 py-2"
                              : "justify-center px-2 py-2.5",
                            isActive
                              ? "bg-status-info-soft text-primary font-medium"
                              : "text-ink-muted hover:bg-surface-muted hover:text-ink"
                          )
                        }
                      >
                        <Icon className="w-4 h-4 shrink-0" strokeWidth={1.85} />
                        <span className={isExpanded ? "" : "sr-only"}>
                          {item.label}
                        </span>
                      </NavLink>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
        </aside>

        {/* Scrollable Content Surface (Full-Bleed Flush on /assistant, Padded Container Elsewhere) */}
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
            className="flex-1 overflow-y-auto bg-canvas px-4 sm:px-6 lg:px-8 py-6 pb-28 animate-fade-in"
          >
            <div className="mx-auto max-w-[82rem]">{children}</div>
          </main>
        )}
      </div>

      {floatingAssistant}
    </div>
  );
}
