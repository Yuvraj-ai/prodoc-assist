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

  it("auto-restores saved demo account chat and resets activeSessionId when switching demo personas", async () => {
    const user = userEvent.setup();
    const streamBodies: Array<Record<string, unknown>> = [];
    const encoder = new TextEncoder();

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
        can_complete_appointment: false,
        can_view_audit: true,
      },
    };

    let activeAuth = drSession;

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        const u = String(url);
        if (u.endsWith("/api/chat/sessions")) {
          if (activeAuth.user.key === "dr_a") {
            return {
              ok: true,
              status: 200,
              json: async () => [
                {
                  id: "11111111-1111-1111-1111-111111111111",
                  title: "Saved Dr Aruna Thread",
                  context_patient_code: null,
                  created_at: "2026-12-30T10:00:00+05:30",
                  updated_at: "2026-12-30T10:01:00+05:30",
                },
              ],
            };
          }
          return { ok: true, status: 200, json: async () => [] };
        }
        if (u.includes("/api/chat/sessions/11111111-1111-1111-1111-111111111111")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              session: {
                id: "11111111-1111-1111-1111-111111111111",
                title: "Saved Dr Aruna Thread",
                context_patient_code: null,
                created_at: "2026-12-30T10:00:00+05:30",
                updated_at: "2026-12-30T10:01:00+05:30",
              },
              messages: [
                {
                  id: 1,
                  role: "user",
                  content: "Show my Tuesday review notes",
                  blocks: [],
                  citations: [],
                  steps: [],
                  followups: [],
                  latency_ms: null,
                  created_at: "2026-12-30T10:00:00+05:30",
                },
                {
                  id: 2,
                  role: "assistant",
                  content: "You have **3 scheduled visits** on Tuesday.",
                  blocks: [],
                  citations: [],
                  steps: [],
                  followups: [],
                  latency_ms: 420,
                  created_at: "2026-12-30T10:00:01+05:30",
                },
              ],
            }),
          };
        }
        if (u.includes("/api/chat/stream")) {
          streamBodies.push(JSON.parse(String(init?.body || "{}")));
          const sse = new ReadableStream<Uint8Array>({
            start(c) {
              c.enqueue(
                encoder.encode(
                  'event: session\ndata: {"session_id":"22222222-2222-2222-2222-222222222222","title":"Admin Hours"}\n\nevent: token\ndata: {"text":"Clinic opens at 09:00 IST."}\n\nevent: done\ndata: {"total_ms":120}\n\n'
                )
              );
              c.close();
            },
          });
          return { ok: true, status: 200, body: sse };
        }
        return { ok: true, status: 200, json: async () => [] };
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = (s: SessionPayload) => (
      <QueryClientProvider client={qc}>
        <ThemeProvider>
          <AuthContext.Provider
            value={{
              session: s,
              isLoading: false,
              loginWithPassword: vi.fn(),
              loginWithDemo: vi.fn(),
              logout: vi.fn(),
              refreshSession: vi.fn(),
            }}
          >
            <AssistantProvider>
              <MemoryRouter>
                <AssistantWorkspace embeddedPage={true} />
              </MemoryRouter>
            </AssistantProvider>
          </AuthContext.Provider>
        </ThemeProvider>
      </QueryClientProvider>
    );

    const { rerender } = render(tree(drSession));

    // 1. Even AFTER saved sessions finish loading into the sidebar, main canvas stays on a fresh New Chat window!
    const savedThreadBtn = await screen.findByText("Saved Dr Aruna Thread");
    expect(savedThreadBtn).toBeInTheDocument();
    expect(screen.getByText(/Welcome back, Aruna/i)).toBeInTheDocument();
    expect(
      screen.queryByText("Show my Tuesday review notes")
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Chats$/i })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^Handbook$/i })
    ).toBeInTheDocument();

    // Clicking the saved thread in the sidebar shows loading spinner immediately, then renders messages & Markdown!
    await user.click(savedThreadBtn);
    expect(
      await screen.findByText("Show my Tuesday review notes")
    ).toBeInTheDocument();
    expect(screen.getByText("3 scheduled visits").tagName.toLowerCase()).toBe(
      "strong"
    );

    // 2. Switch demo persona to Admin -> must clear Dr. Aruna's messages and reset session_id to null!
    activeAuth = adminSession;
    rerender(tree(adminSession));
    expect(
      await screen.findByText(/Welcome back, Nisha/i)
    ).toBeInTheDocument();

    const box = screen.getByPlaceholderText(/Ask about a patient/i);
    await user.type(box, "What are clinic hours?{Enter}");
    expect(
      await screen.findByText(/Clinic opens at 09:00 IST/i)
    ).toBeInTheDocument();
    expect(streamBodies).toHaveLength(1);
    expect(streamBodies[0].session_id).toBeNull();

    // 3. Switch back to Dr. Aruna and verify deleting a saved chat requires confirmation modal!
    activeAuth = drSession;
    rerender(tree(drSession));
    expect(
      await screen.findByText("Saved Dr Aruna Thread")
    ).toBeInTheDocument();

    let deleteCalls = 0;
    const origFetch = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        if (init?.method === "DELETE" && String(url).includes("/api/chat/sessions/")) {
          deleteCalls += 1;
          return { ok: true, status: 204, text: async () => "" };
        }
        return origFetch(url, init);
      })
    );

    await user.click(screen.getByRole("button", { name: /Delete session/i }));
    // Must NOT delete immediately before modal confirmation!
    expect(deleteCalls).toBe(0);
    expect(
      await screen.findByText(/Delete Saved Conversation/i)
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /Confirm Delete Conversation/i })
    );
    expect(deleteCalls).toBe(1);

    vi.unstubAllGlobals();
  });

  it("renders SourceInspectorDrawer wide and parses handbook Markdown tables, code, and bold", async () => {
    const { SourceInspectorDrawer } = await import(
      "../components/assistant/SourceInspectorDrawer"
    );

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          slug: "check-in-and-front-desk-sop",
          filename: "check-in-and-front-desk-sop.md",
          title: "Check-In and Front Desk SOP",
          chunks: [
            {
              id: 10,
              chunk_index: 0,
              heading:
                "Duplicate patient registration safeguards > Handling a duplicate warning (`409 DUPLICATE_PATIENT_WARNING`)",
              content:
                "Patients arrive **15 minutes** early with `BK-XXXX`.\n\n| Scenario | Front-Desk Action |\n| --- | --- |\n| Returning patient | Open existing record |",
            },
          ],
        }),
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={qc}>
        <SourceInspectorDrawer
          citation={null}
          docSlug="check-in-and-front-desk-sop"
          onClose={vi.fn()}
        />
      </QueryClientProvider>
    );

    const boldEl = await screen.findByText("15 minutes");
    expect(boldEl.tagName.toLowerCase()).toBe("strong");
    expect(screen.getByText("BK-XXXX").tagName.toLowerCase()).toBe("code");
    expect(screen.getByRole("columnheader", { name: "Scenario" })).toBeInTheDocument();
    expect(screen.queryByText(/\| --- \|/)).not.toBeInTheDocument();
    expect(container.querySelector(".max-w-lg")).toBeNull();

    vi.unstubAllGlobals();
  });

  it("opens Window-in-Window modal cleanly when clicking Ask Prodoc AI pill without hook-order crash", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => [],
      })
    );

    wrap(
      <div>
        <AskAiPill />
        <AssistantWorkspace embeddedPage={false} />
      </div>
    );

    const pillBtn = screen.getByRole("button", {
      name: /Open Prodoc AI Assistant/i,
    });
    await user.click(pillBtn);

    expect(
      await screen.findByText(/Welcome back, Aruna/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Pin Patient/i })
    ).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("keeps chat window visible side-by-side when opening Handbook and Escape closes only Handbook, not the chat modal", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        const u = String(url);
        if (u.endsWith("/api/documents")) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              {
                slug: "records-and-privacy",
                filename: "records-and-privacy.md",
                title: "Records and Privacy",
              },
            ],
          };
        }
        if (u.includes("/api/documents/records-and-privacy")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              slug: "records-and-privacy",
              filename: "records-and-privacy.md",
              title: "Records and Privacy",
              chunks: [
                {
                  id: 1,
                  chunk_index: 0,
                  heading: "Record retention",
                  content: "Records are retained for **7 years**.",
                },
              ],
            }),
          };
        }
        return { ok: true, status: 200, json: async () => [] };
      })
    );

    const { container } = wrap(
      <div>
        <AskAiPill />
        <AssistantWorkspace embeddedPage={false} />
      </div>
    );

    await user.click(
      screen.getByRole("button", { name: /Open Prodoc AI Assistant/i })
    );
    expect(await screen.findByText(/Welcome back, Aruna/i)).toBeInTheDocument();

    // Open Handbook tab -> click "Records and Privacy"
    await user.click(screen.getByRole("button", { name: /^Handbook$/i }));
    await user.click(await screen.findByText("Records and Privacy"));

    expect(await screen.findByText("7 years")).toBeInTheDocument();
    // Must NOT render a z-[60] full-screen backdrop covering the chat window!
    expect(container.querySelector(".z-\\[60\\]")).toBeNull();
    // Chat pane remains simultaneously visible beside the handbook pane
    expect(screen.getByText(/Welcome back, Aruna/i)).toBeInTheDocument();

    // Pressing Escape closes ONLY the handbook reader — the chat modal MUST stay open!
    await user.keyboard("{Escape}");
    expect(screen.queryByText("7 years")).not.toBeInTheDocument();
    expect(screen.getByText(/Welcome back, Aruna/i)).toBeInTheDocument();

    vi.unstubAllGlobals();
  });
});
