import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { consumeSseStream } from "../lib/sse";
import { AskAiPill } from "../components/assistant/AskAiPill";
import { AssistantBlocks } from "../components/assistant/AssistantBlocks";
import { AssistantWorkspace } from "../components/assistant/AssistantWorkspace";
import { AssistantProvider } from "../context/AssistantContext";
import { ThemeProvider } from "../context/ThemeContext";
import { AuthContext } from "../context/AuthContext";
import type { SessionPayload } from "../types/api";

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

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <AuthContext.Provider
          value={{
            session: drSession,
            isLoading: false,
            loginWithPassword: vi.fn(),
            loginWithDemo: vi.fn(),
            logout: vi.fn(),
            refreshSession: vi.fn(),
          }}
        >
          <AssistantProvider>
            <MemoryRouter>{ui}</MemoryRouter>
          </AssistantProvider>
        </AuthContext.Provider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

describe("SSE Stream Parser, Iridescent Pill & Window-in-Window Assistant", () => {
  it("parses chunk-split SSE events and handles replace_answer cleanly", async () => {
    const encoder = new TextEncoder();
    const rawChunks = [
      'event: step\ndata: {"id":"s1","label":"Searching handbook","status":"done","duration_ms":42}\n\nev',
      'ent: token\ndata: {"text":"Wrong INR 999"}\n\nevent: replace_answer\ndata: {"text":"Verified INR 500 [D1]"}\n\n',
    ];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const c of rawChunks) controller.enqueue(encoder.encode(c));
        controller.close();
      },
    });

    const received: Array<{ event: string; data: unknown }> = [];
    await consumeSseStream(stream, (event, data) => {
      received.push({ event, data });
    });

    expect(received.map((r) => r.event)).toEqual([
      "step",
      "token",
      "replace_answer",
    ]);
    expect((received[2].data as { text: string }).text).toBe(
      "Verified INR 500 [D1]"
    );
  });

  it("renders bottom-center Ask Prodoc AI pill and typed patient_card + confirmation_card blocks", async () => {
    const user = userEvent.setup();
    wrap(
      <div>
        <AskAiPill />
        <AssistantBlocks
          blocks={[
            {
              type: "patient_card",
              data: {
                patient_code: "PT-0005",
                name: "Meera Krishnan",
                age: 54,
                gender: "female",
                phone: "+91 00000 00005",
                email: "meera.krishnan@example.com",
                address: "48 Sunrise Street, Chandanvan",
                allergies: ["Sulfa drugs"],
                primary_clinician: {
                  name: "Dr. Aruna Bhatt",
                  room_number: "Room 101",
                },
              },
            },
            {
              type: "confirmation_card",
              data: {
                kind: "book_appointment",
                patient_code: "PT-0005",
                patient_name: "Meera Krishnan",
                clinician_key: "dr_a",
                clinician_name: "Dr. Aruna Bhatt",
                room_number: "Room 101",
                date_ist: "2026-12-31",
                time_ist: "11:00",
                visit_type: "follow_up",
                reason: "Follow-up review",
                estimated_fee_inr: 300,
              },
            },
          ]}
        />
      </div>
    );

    expect(screen.getByText(/Ask Prodoc AI/i)).toBeInTheDocument();
    expect(screen.getByText(/\+91 00000 00005/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Confirm Booking/i })
    ).toBeInTheDocument();

    // Workspace hero shows Welcome back greeting before sending first message;
    // and premature empty stream EOF clears streaming and shows retryable error!
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        if (String(url).includes("/api/chat/stream")) {
          const emptyStream = new ReadableStream<Uint8Array>({
            start(c) {
              c.close();
            },
          });
          return { ok: true, status: 200, body: emptyStream };
        }
        return { ok: true, status: 200, json: async () => [] };
      })
    );
    wrap(<AssistantWorkspace embeddedPage={true} />);
    expect(await screen.findByText(/Welcome back/i)).toBeInTheDocument();
    const box = screen.getByPlaceholderText(/Ask about a patient/i);
    await user.type(box, "Check clinic hours{Enter}");
    expect(
      await screen.findByText(/Stream ended unexpectedly/i)
    ).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("renders bold/list Markdown without raw ** asterisks and wires [D1] citation buttons", async () => {
    const { MarkdownMessage } = await import(
      "../components/assistant/MarkdownMessage"
    );
    const onCit = vi.fn();
    const user = userEvent.setup();

    render(
      <MarkdownMessage
        content={
          "**Fee note:** New consultation is INR 500.\n\nMorning collection runs **09:00 to 11:30 IST** [D1]."
        }
        citations={[
          {
            marker: "D1",
            slug: "lab-sample-collection",
            filename: "lab-sample-collection.md",
            title: "Lab Sample Collection",
            heading: "Collection hours",
            excerpt: "Sample collection runs 09:00 to 11:30.",
          },
        ]}
        onSelectCitation={onCit}
      />
    );

    const strongEl = screen.getByText("09:00 to 11:30 IST");
    expect(strongEl.tagName.toLowerCase()).toBe("strong");
    expect(screen.queryByText(/\*\*09:00/)).not.toBeInTheDocument();

    const citBtn = screen.getByRole("button", { name: /D1/i });
    await user.click(citBtn);
    expect(onCit).toHaveBeenCalledTimes(1);
  });
});
