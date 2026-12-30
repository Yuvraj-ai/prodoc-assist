import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { PatientFormModal } from "../components/patients/PatientFormModal";
import { CancelAppointmentModal } from "../components/appointments/CancelAppointmentModal";
import { AppointmentsPage } from "../pages/AppointmentsPage";
import { ThemeProvider } from "../context/ThemeContext";
import { AuthContext } from "../context/AuthContext";
import type { AppointmentItem, SessionPayload } from "../types/api";

const fdSession: SessionPayload = {
  user: {
    id: 2,
    key: "front_desk",
    email: "amit.solanki@example.com",
    name: "Amit Solanki",
    role: "front_desk",
    specialty: null,
    room_number: "Reception Desk 1",
  },
  capabilities: {
    can_create_patient: true,
    can_edit_patient: true,
    can_book_any_clinician: true,
    can_complete_appointment: false,
    can_view_audit: false,
  },
};

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <AuthContext.Provider
          value={{
            session: fdSession,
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

describe("Patients, Appointments Board|List & Modals", () => {
  it("requires guardian_name when DOB makes patient under 18 in PatientFormModal", async () => {
    const user = userEvent.setup();
    wrap(
      <PatientFormModal
        isOpen={true}
        onClose={vi.fn()}
        clinicians={[
          {
            id: 5,
            key: "dr_c",
            name: "Dr. Chitra Menon",
            specialty: "Pediatrics",
            room_number: "Room 103",
          },
        ]}
      />
    );

    await user.type(screen.getByLabelText(/Full Name/i), "Test Child");
    await user.clear(screen.getByLabelText(/Date of Birth/i));
    await user.type(screen.getByLabelText(/Date of Birth/i), "2018-05-10");
    await user.type(screen.getByLabelText(/Primary Phone/i), "+91 98765 12345");
    await user.type(screen.getByLabelText(/Residential Address/i), "10 Lotus Rd, Chandanvan");
    await user.type(screen.getByLabelText(/Emergency Contact Name/i), "Parent One");
    await user.type(screen.getByLabelText(/Emergency Contact Phone/i), "+91 98765 54321");

    await user.click(screen.getByRole("button", { name: /Register Patient/i }));
    expect(await screen.findByText(/guardian is required/i)).toBeInTheDocument();
  });

  it("displays INR 200 late cancellation fee warning when appointment is within 24 hours", () => {
    const mockAppt: AppointmentItem = {
      id: 10,
      booking_ref: "BK-0010",
      patient_id: 1,
      patient_code: "PT-0001",
      patient_name: "Arjun Mehta",
      patient_age: 41,
      patient_gender: "male",
      patient_allergies: [],
      clinician_id: 3,
      clinician_key: "dr_a",
      clinician_name: "Dr. Aruna Bhatt",
      clinician_specialty: "General Medicine",
      room_number: "Room 101",
      start_at: "2026-12-30T11:30:00Z",
      date_ist: "2026-12-30",
      time_ist: "17:00",
      start_at_ist_label: "30 Dec 2026, 17:00 IST",
      duration_minutes: 30,
      visit_type: "follow_up",
      reason: "Follow-up visit",
      status: "scheduled",
      cancelled_reason: null,
      visit_summary: null,
      late_cancellation_fee_applies: true,
      allowed_actions: ["checked_in", "cancelled"],
    };

    wrap(
      <CancelAppointmentModal
        appointment={mockAppt}
        onClose={vi.fn()}
        onCancelled={vi.fn()}
      />
    );
    expect(screen.getByText(/INR 200/i)).toBeInTheDocument();
  });

  it("renders segmented Board | List toggle on AppointmentsPage", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        if (String(url).includes("/api/clinicians")) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              {
                id: 3,
                key: "dr_a",
                name: "Dr. Aruna Bhatt",
                specialty: "General Medicine",
                room_number: "Room 101",
              },
            ],
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ items: [], total: 0, page: 1, page_size: 100 }),
        };
      })
    );

    wrap(<AppointmentsPage />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Slot Board/i })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /List View/i })).toBeInTheDocument();
    });
    vi.unstubAllGlobals();
  });

  it("supports sticky table headers and click-to-sort / click-to-filter column headings", async () => {
    const { TableFrame, Table, Th, Tr, Td } = await import(
      "../components/ui/Table"
    );
    const onSort = vi.fn();
    const onFilter = vi.fn();
    const user = userEvent.setup();

    render(
      <TableFrame>
        <Table>
          <thead>
            <tr>
              <Th sortable sortDir="asc" onSort={onSort}>
                Patient
              </Th>
              <Th
                filterOptions={[
                  { value: "scheduled", label: "Scheduled" },
                  { value: "completed", label: "Completed" },
                ]}
                filterValue=""
                onFilterChange={onFilter}
              >
                Status
              </Th>
            </tr>
          </thead>
          <tbody>
            <Tr>
              <Td>Arjun Mehta</Td>
              <Td>Scheduled</Td>
            </Tr>
          </tbody>
        </Table>
      </TableFrame>
    );

    const patHeader = screen.getByText("Patient").closest("th")!;
    expect(patHeader.className).toContain("sticky");
    await user.click(screen.getByRole("button", { name: /Patient/i }));
    expect(onSort).toHaveBeenCalledTimes(1);

    const statusSelect = screen.getByLabelText(/Filter Status/i);
    await user.selectOptions(statusSelect, "scheduled");
    expect(onFilter).toHaveBeenCalledWith("scheduled");
  });

  it("scales Slot Board cleanly beyond 3 clinicians via specialty filter and 3-column pager", async () => {
    const user = userEvent.setup();
    const sixClinicians = [
      { id: 3, key: "dr_1", name: "Dr. Aruna Bhatt", specialty: "General Medicine", room_number: "Room 101" },
      { id: 4, key: "dr_2", name: "Dr. Balaji Raman", specialty: "Internal Medicine", room_number: "Room 102" },
      { id: 5, key: "dr_3", name: "Dr. Chitra Menon", specialty: "Pediatrics", room_number: "Room 103" },
      { id: 6, key: "dr_4", name: "Dr. Devendra Kulkarni", specialty: "Cardiology", room_number: "Room 104" },
      { id: 7, key: "dr_5", name: "Dr. Esha Deshmukh", specialty: "Dermatology", room_number: "Room 105" },
      { id: 8, key: "dr_6", name: "Dr. Farhan Qureshi", specialty: "Cardiology", room_number: "Room 106" },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        if (String(url).includes("/api/clinicians")) {
          return { ok: true, status: 200, json: async () => sixClinicians };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ items: [], total: 0, page: 1, page_size: 100 }),
        };
      })
    );

    wrap(<AppointmentsPage />);

    // Default paged window shows clinicians 1-3 of 6, keeping columns wide & readable!
    expect(await screen.findByText(/1–3 of 6 clinicians/i)).toBeInTheDocument();
    expect(screen.getByText("Dr. Aruna Bhatt")).toBeInTheDocument();
    expect(screen.queryByText("Dr. Devendra Kulkarni")).not.toBeInTheDocument();

    // Advance to next 3 clinicians -> shows 4-6 of 6!
    await user.click(screen.getByRole("button", { name: /Next clinicians/i }));
    expect(await screen.findByText(/4–6 of 6 clinicians/i)).toBeInTheDocument();
    expect(screen.getByText("Dr. Devendra Kulkarni")).toBeInTheDocument();

    // Filter by Cardiology specialty -> narrows directly to the 2 Cardiology doctors!
    await user.selectOptions(
      screen.getByLabelText(/Filter by specialty/i),
      "Cardiology"
    );
    expect(screen.getByText("Dr. Devendra Kulkarni")).toBeInTheDocument();
    expect(screen.getByText("Dr. Farhan Qureshi")).toBeInTheDocument();
    expect(screen.queryByText("Dr. Esha Deshmukh")).not.toBeInTheDocument();

    vi.unstubAllGlobals();
  });
});
