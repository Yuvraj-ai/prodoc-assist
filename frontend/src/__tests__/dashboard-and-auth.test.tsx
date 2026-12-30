import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { LoginPage } from "../pages/LoginPage";
import { DashboardPage } from "../pages/DashboardPage";
import { AppShell } from "../components/layout/AppShell";
import { ThemeProvider } from "../context/ThemeContext";
import { AuthContext } from "../context/AuthContext";
import type { SessionPayload } from "../types/api";

function wrapWithProviders(ui: React.ReactNode, session: SessionPayload | null) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <AuthContext.Provider
          value={{
            session,
            isLoading: false,
            loginWithPassword: vi.fn(),
            loginWithDemo: vi.fn(),
            logout: vi.fn(),
            refreshSession: vi.fn(),
          }}
        >
          <MemoryRouter>{ui}</MemoryRouter>
        </AuthContext.Provider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

describe("Login & Role-Tailored Dashboards", () => {
  it("renders all 5 synthetic clinic persona cards and Synthetic Data notice on LoginPage", () => {
    wrapWithProviders(<LoginPage />, null);
    expect(screen.getByText(/Nisha Raghavan/i)).toBeInTheDocument();
    expect(screen.getByText(/Amit Solanki/i)).toBeInTheDocument();
    expect(screen.getByText(/Dr\. Aruna Bhatt/i)).toBeInTheDocument();
    expect(screen.getByText(/Dr\. Balaji Raman/i)).toBeInTheDocument();
    expect(screen.getByText(/Dr\. Chitra Menon/i)).toBeInTheDocument();
    expect(screen.getByText(/Synthetic Data Only/i)).toBeInTheDocument();
  });

  it("shows Audit Log navigation for Admin and hides it for Clinician in AppShell", () => {
    const adminSession: SessionPayload = {
      user: {
        id: 1,
        key: "admin",
        email: "nisha.raghavan@example.com",
        name: "Nisha Raghavan",
        role: "admin",
        specialty: null,
        room_number: null,
      },
      capabilities: {
        can_create_patient: true,
        can_edit_patient: true,
        can_book_any_clinician: true,
        can_complete_appointment: true,
        can_view_audit: true,
      },
    };
    const { unmount } = wrapWithProviders(
      <AppShell>
        <div>Admin Content</div>
      </AppShell>,
      adminSession
    );
    expect(screen.getByText(/Audit Log/i)).toBeInTheDocument();
    expect(screen.getByText(/SYNTHETIC DATA ONLY/i)).toBeInTheDocument();
    unmount();

    const drSession: SessionPayload = {
      user: {
        id: 3,
        key: "dr_a",
        email: "aruna.bhatt@example.com",
        name: "Dr. Aruna Bhatt",
        role: "clinician",
        specialty: "General Medicine",
        room_number: "Room 101",
      },
      capabilities: {
        can_create_patient: false,
        can_edit_patient: false,
        can_book_any_clinician: false,
        can_complete_appointment: true,
        can_view_audit: false,
      },
    };
    wrapWithProviders(
      <AppShell>
        <div>Doctor Content</div>
      </AppShell>,
      drSession
    );
    expect(screen.queryByText(/Audit Log/i)).not.toBeInTheDocument();
  });

  it("houses brand, synthetic safety card, demo switcher, theme toggle, and pinned/hover sidebar toggle inside AppShell aside", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    const adminSession: SessionPayload = {
      user: {
        id: 1,
        key: "admin",
        email: "nisha.raghavan@example.com",
        name: "Nisha Raghavan",
        role: "admin",
        specialty: null,
        room_number: null,
      },
      capabilities: {
        can_create_patient: true,
        can_edit_patient: true,
        can_book_any_clinician: true,
        can_complete_appointment: true,
        can_view_audit: true,
      },
    };
    const { container } = wrapWithProviders(
      <AppShell>
        <div>Workspace Main</div>
      </AppShell>,
      adminSession
    );

    const aside = container.querySelector("aside")!;
    expect(aside).not.toBeNull();
    // Pinned expanded by default -> w-[264px]
    expect(aside.className).toContain("w-[264px]");
    expect(aside.textContent).toMatch(/SYNTHETIC DATA ONLY/i);
    expect(aside.textContent).toMatch(/Nisha Raghavan/i);
    // Zero duplicate Ask Prodoc AI bar or duplicate Sidebar view row in aside
    expect(aside.textContent).not.toMatch(/Ask Prodoc AI/i);
    expect(aside.textContent).not.toMatch(/Sidebar view/i);

    const toggleBtn = screen.getByRole("button", {
      name: /Toggle sidebar mode/i,
    });
    await user.click(toggleBtn);
    // Switched to contracted hover rail -> w-[64px] when not hovered
    expect(aside.className).toContain("w-[64px]");
  });

  it("renders Provider Day Sheet KPIs when DashboardPage receives clinician summary", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          mode: "provider_day_sheet",
          date: "2026-12-30",
          window: "7d",
          kpis: {
            ready_checked_in_now: 2,
            remaining_scheduled_today: 3,
            completed_today: 4,
            open_slots_today: 9,
            allergy_alerts_today: 1,
            total_permitted_patients: 15,
          },
          today_schedule: [],
          status_distribution: [{ status: "scheduled", count: 3 }],
          visit_mix: [{ visit_type: "follow_up", count: 5 }],
          load_series: [
            {
              date: "2026-12-30",
              label: "Wed 30",
              scheduled: 3,
              completed: 4,
              cancelled_or_no_show: 0,
              open_slots: 11,
              capacity: 18,
            },
          ],
        }),
      })
    );

    const drSession: SessionPayload = {
      user: {
        id: 3,
        key: "dr_a",
        email: "aruna.bhatt@example.com",
        name: "Dr. Aruna Bhatt",
        role: "clinician",
        specialty: "General Medicine",
        room_number: "Room 101",
      },
      capabilities: {
        can_create_patient: false,
        can_edit_patient: false,
        can_book_any_clinician: false,
        can_complete_appointment: true,
        can_view_audit: false,
      },
    };
    wrapWithProviders(<DashboardPage />, drSession);
    expect(await screen.findByText(/Ready for Me Now/i)).toBeInTheDocument();
    expect(screen.getByText(/Provider Day Sheet/i)).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
