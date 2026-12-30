import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookOpen,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Maximize2,
  MessageSquarePlus,
  Paperclip,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { apiFetch } from "../../lib/api";
import { consumeSseStream } from "../../lib/sse";
import type {
  AssistantBlock,
  AssistantCitation,
  AssistantStep,
  ChatMessageRecord,
  ChatSessionSummary,
  HandbookDocSummary,
  PaginatedResponse,
  PatientSummary,
} from "../../types/api";
import { useAuth } from "../../context/AuthContext";
import { useAssistant } from "../../context/AssistantContext";
import { AssistantBlocks } from "./AssistantBlocks";
import { MarkdownMessage } from "./MarkdownMessage";
import { SourceInspectorDrawer } from "./SourceInspectorDrawer";
import { ConfirmDestructiveModal } from "../ui/ConfirmDestructiveModal";
import { InlineSpinner, ProdocLogo, SectionLoader } from "../ui/MotionAndLoaders";

interface LiveTurnMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  reasoning?: string;
  blocks: AssistantBlock[];
  citations: AssistantCitation[];
  steps: AssistantStep[];
  followups: string[];
  latency_ms: number | null;
  streaming?: boolean;
  error?: string | null;
}

interface Props {
  embeddedPage?: boolean;
}

export function AssistantWorkspace({ embeddedPage = false }: Props) {
  const { session } = useAuth();
  const {
    isOpen,
    closeAssistant,
    pinnedPatient,
    setPinnedPatient,
    pendingPrompt,
    consumePendingPrompt,
    activeSessionByUser,
    setActiveSessionForUser,
  } = useAssistant();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const userKey = session?.user.key || "";
  const storedSessionChoice = userKey ? activeSessionByUser[userKey] : undefined;
  const activeSessionId = storedSessionChoice ?? null;

  const [messages, setMessages] = useState<LiveTurnMessage[]>([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [sessionFilter, setSessionFilter] = useState("");
  const [sidebarTab, setSidebarTab] = useState<"chats" | "handbook">("chats");
  const [pinDropdownOpen, setPinDropdownOpen] = useState(false);
  const [pinSearch, setPinSearch] = useState("");
  const [selectedCitation, setSelectedCitation] =
    useState<AssistantCitation | null>(null);
  const [selectedHandbookSlug, setSelectedHandbookSlug] = useState<
    string | null
  >(null);
  const [expandedStepsMsgId, setExpandedStepsMsgId] = useState<string | null>(
    null
  );
  const [expandedThinkingMsgId, setExpandedThinkingMsgId] = useState<string | null>(
    null
  );
  const [deleteTargetSession, setDeleteTargetSession] =
    useState<ChatSessionSummary | null>(null);
  const [isDeletingSession, setIsDeletingSession] = useState(false);
  const [loadingSessionId, setLoadingSessionId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const prevUserKeyRef = useRef<string>(userKey);
  const loadedKeyRef = useRef<string | null>(null);

  const shouldRender = embeddedPage || isOpen;

  const { data: sessions = [] } = useQuery({
    queryKey: ["chat-sessions", userKey],
    queryFn: () => apiFetch<ChatSessionSummary[]>("/api/chat/sessions"),
    enabled: shouldRender && Boolean(userKey),
  });

  const { data: handbookDocs = [] } = useQuery({
    queryKey: ["handbook-docs"],
    queryFn: () => apiFetch<HandbookDocSummary[]>("/api/documents"),
    enabled: shouldRender && sidebarTab === "handbook",
  });

  const { data: pinPatients } = useQuery({
    queryKey: ["pin-patients", session?.user.key],
    queryFn: () =>
      apiFetch<PaginatedResponse<PatientSummary>>(
        "/api/patients?page=1&page_size=25"
      ),
    enabled: shouldRender && pinDropdownOpen,
  });

  const starterPrompts = useMemo(() => {
    if (pinnedPatient) {
      return [
        `Look up ${pinnedPatient.patient_code} and summarize intake alerts & contact card.`,
        `Does ${pinnedPatient.patient_code} have any upcoming appointments?`,
        "What documents should a patient bring for check-in?",
        "What is the follow-up consultation fee within 15 days?",
      ];
    }
    if (session?.user.role === "clinician") {
      return [
        "Summarize my scheduled appointments for the next 7 days.",
        "Check my open 30-minute consultation slots tomorrow.",
        "What are the morning lab sample collection hours and charges?",
        "How long does Sunrise Health Clinic retain patient visit records?",
      ];
    }
    return [
      "What time does the clinic open and close each day?",
      "Check open appointment slots for Dr. Chitra Menon tomorrow.",
      "What does a new consultation vs 15-day follow-up cost?",
      "How much notice is required to cancel without a late fee?",
    ];
  }, [pinnedPatient, session?.user.role]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView?.({ behavior: "smooth" });
  }, [messages, isStreaming]);

  const prefetchSessionDetail = (sessionId: string) => {
    if (!userKey) return;
    void qc.prefetchQuery({
      queryKey: ["chat-session-detail", userKey, sessionId],
      queryFn: () =>
        apiFetch<{
          session: ChatSessionSummary;
          messages: ChatMessageRecord[];
        }>(`/api/chat/sessions/${sessionId}`),
      staleTime: 60_000,
    });
  };

  const loadExistingSession = async (
    sessionId: string,
    forUserKey: string = userKey
  ) => {
    abortRef.current?.abort();
    setIsStreaming(false);
    loadedKeyRef.current = `${forUserKey}:${sessionId}`;
    if (forUserKey) {
      setActiveSessionForUser(forUserKey, sessionId);
    }
    const cached = qc.getQueryData<{
      session: ChatSessionSummary;
      messages: ChatMessageRecord[];
    }>(["chat-session-detail", forUserKey, sessionId]);
    if (!cached) {
      setLoadingSessionId(sessionId);
    }
    try {
      const detail = await qc.fetchQuery({
        queryKey: ["chat-session-detail", forUserKey, sessionId],
        queryFn: () =>
          apiFetch<{
            session: ChatSessionSummary;
            messages: ChatMessageRecord[];
          }>(`/api/chat/sessions/${sessionId}`),
        staleTime: 60_000,
      });
      if (loadedKeyRef.current !== `${forUserKey}:${sessionId}`) return;
      if (detail.session.context_patient_code) {
        setPinnedPatient({ patient_code: detail.session.context_patient_code });
      } else {
        setPinnedPatient(null);
      }
      setMessages(
        detail.messages.map((m) => ({
          id: String(m.id),
          role: m.role,
          content: m.content,
          blocks: m.blocks || [],
          citations: m.citations || [],
          steps: m.steps || [],
          followups: m.followups || [],
          latency_ms: m.latency_ms,
        }))
      );
    } catch {
      loadedKeyRef.current = null;
      if (forUserKey) {
        setActiveSessionForUser(forUserKey, null);
      }
      setMessages([]);
    } finally {
      setLoadingSessionId((curr) => (curr === sessionId ? null : curr));
    }
  };

  // Reset local thread buffers cleanly whenever demo persona switches
  useEffect(() => {
    if (prevUserKeyRef.current !== userKey) {
      abortRef.current?.abort();
      setIsStreaming(false);
      setLoadingSessionId(null);
      prevUserKeyRef.current = userKey;
      loadedKeyRef.current = null;
      setMessages([]);
      setInput("");
      setPinnedPatient(null);
      setSidebarTab("chats");
      setDeleteTargetSession(null);
    }
  }, [userKey, setPinnedPatient]);

  // Sync an explicitly opened conversation between floating modal and /assistant page
  // (while keeping fresh openings on a clean New Chat window!)
  useEffect(() => {
    if (!shouldRender || !userKey || isStreaming || pendingPrompt) return;

    if (
      storedSessionChoice &&
      loadedKeyRef.current !== `${userKey}:${storedSessionChoice}`
    ) {
      void loadExistingSession(storedSessionChoice, userKey);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    shouldRender,
    userKey,
    storedSessionChoice,
    isStreaming,
    pendingPrompt,
  ]);

  const handleNewChat = () => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setLoadingSessionId(null);
    loadedKeyRef.current = null;
    if (userKey) {
      setActiveSessionForUser(userKey, null);
    }
    setMessages([]);
    setInput("");
  };

  const sendMessage = async (textOverride?: string) => {
    const promptText = (textOverride ?? input).trim();
    if (!promptText || isStreaming) return;

    setInput("");
    const userMsgId = `u-${Date.now()}`;
    const asstMsgId = `a-${Date.now() + 1}`;
    setExpandedStepsMsgId(asstMsgId);

    setMessages((prev) => [
      ...prev,
      {
        id: userMsgId,
        role: "user",
        content: promptText,
        blocks: [],
        citations: [],
        steps: [],
        followups: [],
        latency_ms: null,
      },
      {
        id: asstMsgId,
        role: "assistant",
        content: "",
        blocks: [],
        citations: [],
        steps: [],
        followups: [],
        latency_ms: null,
        streaming: true,
      },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;
    setIsStreaming(true);

    try {
      const res = await fetch("/api/chat/stream", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: promptText,
          session_id: activeSessionId,
          context_patient_code: pinnedPatient?.patient_code || null,
        }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        let errText = `Assistant request failed (${res.status})`;
        try {
          const j = (await res.json()) as { message?: string };
          if (j.message) errText = j.message;
        } catch {
          // ignore
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.id === asstMsgId
              ? { ...m, streaming: false, error: errText }
              : m
          )
        );
        return;
      }

      let sawTerminalEvent = false;
      await consumeSseStream(
        res.body,
        (event, payload) => {
          if (event === "session") {
            const s = payload as { session_id: string };
            if (userKey) {
              loadedKeyRef.current = `${userKey}:${s.session_id}`;
              setActiveSessionForUser(userKey, s.session_id);
            }
            void qc.invalidateQueries({ queryKey: ["chat-sessions", userKey] });
          } else if (event === "step") {
            const st = payload as AssistantStep;
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== asstMsgId) return m;
                const existingIdx = m.steps.findIndex((x) => x.id === st.id);
                const nextSteps = [...m.steps];
                if (existingIdx >= 0) nextSteps[existingIdx] = st;
                else nextSteps.push(st);
                return { ...m, steps: nextSteps };
              })
            );
          } else if (event === "block") {
            const blk = payload as AssistantBlock;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === asstMsgId ? { ...m, blocks: [...m.blocks, blk] } : m
              )
            );
          } else if (event === "reasoning") {
            const rDelta = (payload as { delta?: string }).delta || "";
            setMessages((prev) =>
              prev.map((m) =>
                m.id === asstMsgId
                  ? { ...m, reasoning: (m.reasoning || "") + rDelta }
                  : m
              )
            );
          } else if (event === "token") {
            const tok = (payload as { text: string }).text || "";
            setMessages((prev) =>
              prev.map((m) =>
                m.id === asstMsgId ? { ...m, content: m.content + tok } : m
              )
            );
          } else if (event === "replace_answer") {
            const rep = (payload as { text: string }).text || "";
            setMessages((prev) =>
              prev.map((m) =>
                m.id === asstMsgId ? { ...m, content: rep } : m
              )
            );
          } else if (event === "citations") {
            const cits = payload as AssistantCitation[];
            setMessages((prev) =>
              prev.map((m) =>
                m.id === asstMsgId ? { ...m, citations: cits } : m
              )
            );
          } else if (event === "followups") {
            const fups = payload as string[];
            setMessages((prev) =>
              prev.map((m) =>
                m.id === asstMsgId ? { ...m, followups: fups } : m
              )
            );
          } else if (event === "error") {
            sawTerminalEvent = true;
            const err = payload as { message?: string };
            setMessages((prev) =>
              prev.map((m) =>
                m.id === asstMsgId
                  ? {
                      ...m,
                      streaming: false,
                      error: err.message || "Assistant error",
                    }
                  : m
              )
            );
          } else if (event === "done") {
            sawTerminalEvent = true;
            const dn = payload as { total_ms?: number };
            setMessages((prev) =>
              prev.map((m) =>
                m.id === asstMsgId
                  ? {
                      ...m,
                      streaming: false,
                      latency_ms: dn.total_ms ?? null,
                    }
                  : m
              )
            );
          }
        },
        controller.signal
      );

      if (!sawTerminalEvent && !controller.signal.aborted) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === asstMsgId
              ? {
                  ...m,
                  streaming: false,
                  error: "Stream ended unexpectedly. Click Retry to try again.",
                }
              : m
          )
        );
      }

      void qc.invalidateQueries({ queryKey: ["chat-sessions"] });
      void qc.invalidateQueries({ queryKey: ["chat-session-detail"] });
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === asstMsgId
              ? {
                  ...m,
                  streaming: false,
                  error: "Connection interrupted. Click Retry to try again.",
                }
              : m
          )
        );
      } else {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === asstMsgId ? { ...m, streaming: false } : m
          )
        );
      }
    } finally {
      setIsStreaming(false);
    }
  };

  useEffect(() => {
    if (shouldRender && pendingPrompt && !isStreaming) {
      const p = pendingPrompt;
      consumePendingPrompt();
      void sendMessage(p);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldRender, pendingPrompt]);

  if (!shouldRender || !session) return null;

  const firstName = session.user.name.replace(/^Dr\.\s+/i, "").split(" ")[0];
  const isEmptyState = messages.length === 0;
  const filteredSessions = sessions.filter((s) =>
    s.title.toLowerCase().includes(sessionFilter.toLowerCase())
  );

  const pinQuery = pinSearch.trim().toLowerCase();
  const filteredPinPatients = (pinPatients?.items || []).filter(
    (p) =>
      !pinQuery ||
      p.name.toLowerCase().includes(pinQuery) ||
      p.patient_code.toLowerCase().includes(pinQuery)
  );

  const composerCard = (
    <div className="relative w-full max-w-3xl mx-auto">
      {/* Pin Patient List Popover — anchored cleanly above the top of the message box */}
      {pinDropdownOpen && (
        <div className="absolute bottom-[calc(100%+8px)] left-0 z-30 w-80 rounded-2xl border border-line bg-surface-raised shadow-drawer overflow-hidden animate-scale-in text-xs">
          <div className="px-3 py-2 border-b border-line flex items-center gap-2 bg-surface">
            <Search className="h-3.5 w-3.5 text-ink-subtle shrink-0" />
            <input
              type="text"
              autoFocus
              value={pinSearch}
              onChange={(e) => setPinSearch(e.target.value)}
              placeholder="Search patient name or PT-XXXX…"
              className="w-full bg-transparent text-xs text-ink placeholder:text-ink-subtle focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setPinDropdownOpen(false)}
              aria-label="Close patient list"
              className="text-ink-subtle hover:text-ink cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="max-h-52 overflow-y-auto p-1.5 space-y-0.5">
            {filteredPinPatients.length === 0 ? (
              <div className="px-2.5 py-3 text-center text-ink-subtle">
                No matching patients
              </div>
            ) : (
              filteredPinPatients.map((p) => {
                const isSelected =
                  pinnedPatient?.patient_code === p.patient_code;
                return (
                  <button
                    key={p.patient_code}
                    type="button"
                    onClick={() => {
                      setPinnedPatient({
                        patient_code: p.patient_code,
                        name: p.name,
                      });
                      setPinDropdownOpen(false);
                      setPinSearch("");
                    }}
                    className={`w-full text-left rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-status-info-soft text-primary font-semibold"
                        : "hover:bg-surface-muted text-ink"
                    }`}
                  >
                    <span className="truncate font-medium">{p.name}</span>
                    <span className="font-mono-num text-[11px] text-primary shrink-0">
                      {p.patient_code}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Single-Line Compact Composer Bar */}
      <div className="flex items-center gap-2 rounded-2xl border border-line bg-canvas px-2.5 py-1.5 shadow-xs focus-within:border-[#1D5AE6] focus-within:ring-2 focus-within:ring-[#1D5AE6]/20 transition">
        {/* Left: Inline Pin Patient Trigger / Active Pinned Pill */}
        {pinnedPatient ? (
          <div className="inline-flex items-center gap-1 rounded-xl bg-status-info-soft text-primary border border-primary/25 pl-2.5 pr-1.5 h-8 text-xs font-medium shrink-0">
            <button
              type="button"
              onClick={() => setPinDropdownOpen((o) => !o)}
              title="Change pinned patient"
              className="inline-flex items-center gap-1 cursor-pointer"
            >
              <span className="font-mono-num font-semibold">
                {pinnedPatient.patient_code}
              </span>
              {pinnedPatient.name && (
                <span className="hidden sm:inline max-w-[110px] truncate text-primary/85">
                  · {pinnedPatient.name}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setPinnedPatient(null)}
              aria-label="Unpin patient"
              className="h-5 w-5 rounded-md hover:bg-primary/15 hover:text-rose-500 flex items-center justify-center cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setPinDropdownOpen((o) => !o)}
            className={`inline-flex items-center gap-1.5 rounded-xl border h-8 px-2.5 text-xs font-medium shrink-0 transition cursor-pointer ${
              pinDropdownOpen
                ? "border-primary bg-status-info-soft text-primary"
                : "border-line bg-surface hover:border-[#1D5AE6] text-ink-muted hover:text-ink"
            }`}
          >
            <Paperclip className="h-3.5 w-3.5 shrink-0" />
            <span>Pin Patient</span>
          </button>
        )}

        {/* Center: Single-Line Auto-Growing Input */}
        <textarea
          rows={1}
          maxLength={1000}
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            e.target.style.height = "auto";
            e.target.style.height = `${Math.min(e.target.scrollHeight, 128)}px`;
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void sendMessage();
            }
          }}
          placeholder="Ask about a patient, schedule, open slots, or clinic policy…"
          className="flex-1 min-w-0 max-h-32 resize-none bg-transparent py-1.5 px-1 text-[13.5px] leading-snug text-ink placeholder:text-ink-subtle focus:outline-none"
        />

        {/* Right: Near-limit indicator (only >=850 chars) + Send / Stop Button */}
        {input.length >= 850 && (
          <span className="text-[10.5px] font-mono-num text-ink-subtle shrink-0 hidden sm:inline">
            {input.length}/1000
          </span>
        )}
        {isStreaming ? (
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            aria-label="Stop generation"
            className="h-8 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Square className="h-3 w-3 fill-current" />
            <span>Stop</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={!input.trim()}
            onClick={() => void sendMessage()}
            aria-label="Send message"
            className="h-8 w-8 rounded-xl bg-[#1D5AE6] hover:bg-[#1648C7] text-white flex items-center justify-center shrink-0 transition disabled:opacity-40 cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );

  const isReaderOpen = Boolean(selectedCitation || selectedHandbookSlug);

  const windowBody = (
    <div
      className={`relative flex bg-surface overflow-hidden ${
        embeddedPage
          ? "w-full h-full flex-1 border-0 rounded-none"
          : "w-[min(1620px,95vw)] h-[91dvh] border border-line rounded-[24px] shadow-drawer animate-scale-in"
      }`}
    >
      {/* Left Sidebar (Chats | Handbook Segmented Rail) */}
      <div
        className={`hidden md:flex ${
          isReaderOpen ? "md:w-[236px]" : "md:w-[268px]"
        } flex-col border-r border-line bg-surface p-4 justify-between shrink-0 transition-[width] duration-200`}
      >
        <div className="space-y-3.5 min-h-0 flex flex-col flex-1">
          <div className="px-1 pt-0.5">
            <ProdocLogo subtitle="AI" />
          </div>

          <button
            type="button"
            onClick={handleNewChat}
            className="w-full flex items-center gap-2.5 rounded-xl bg-[#1D5AE6] hover:bg-[#1648C7] text-white px-3.5 py-2.5 text-xs font-semibold shadow-xs transition cursor-pointer"
          >
            <MessageSquarePlus className="h-4 w-4" />
            <span>New Chat</span>
          </button>

          {/* Clean 2-Tab Segmented Switcher — single-line labels, zero bracketed counts */}
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-muted p-1 border border-line">
            <button
              type="button"
              onClick={() => setSidebarTab("chats")}
              className={`rounded-lg py-1.5 px-2.5 text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap transition cursor-pointer ${
                sidebarTab === "chats"
                  ? "bg-surface text-ink shadow-xs font-semibold"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <Clock className="h-3.5 w-3.5 shrink-0" />
              <span>Chats</span>
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab("handbook")}
              className={`rounded-lg py-1.5 px-2.5 text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap transition cursor-pointer ${
                sidebarTab === "handbook"
                  ? "bg-surface text-ink shadow-xs font-semibold"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              <span>Handbook</span>
            </button>
          </div>

          {sidebarTab === "chats" && (
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={sessionFilter}
                onChange={(e) => setSessionFilter(e.target.value)}
                placeholder="Search saved chats…"
                className="w-full rounded-xl border border-line/70 focus:border-[#1D5AE6] bg-surface-muted/60 pl-8 pr-3 py-1.5 text-xs focus:outline-none"
              />
            </div>
          )}

          {/* List Area */}
          <div className="flex-1 overflow-y-auto min-h-0 space-y-1 pr-1">
            {sidebarTab === "handbook" ? (
              <>
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-subtle">
                  Handbook Policies
                </div>
                {handbookDocs.map((doc) => (
                  <button
                    key={doc.slug}
                    type="button"
                    onClick={() => setSelectedHandbookSlug(doc.slug)}
                    className={`w-full text-left rounded-lg px-2.5 py-2 text-xs transition truncate cursor-pointer ${
                      selectedHandbookSlug === doc.slug
                        ? "bg-status-info-soft text-primary font-semibold"
                        : "text-ink-muted hover:bg-surface-muted hover:text-ink"
                    }`}
                  >
                    {doc.title}
                  </button>
                ))}
              </>
            ) : (
              <>
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-subtle">
                  Saved Conversations
                </div>
                {filteredSessions.length === 0 ? (
                  <div className="px-2.5 py-4 text-xs text-ink-subtle">
                    No saved conversations yet.
                  </div>
                ) : (
                  filteredSessions.map((s) => (
                    <div
                      key={s.id}
                      className={`group flex items-center justify-between gap-1 rounded-xl px-2.5 py-2 text-xs transition ${
                        activeSessionId === s.id
                          ? "bg-status-info-soft text-primary font-medium"
                          : "text-ink-muted hover:bg-surface-muted"
                      }`}
                    >
                      <button
                        type="button"
                        onMouseEnter={() => prefetchSessionDetail(s.id)}
                        onClick={() => void loadExistingSession(s.id)}
                        className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        {loadingSessionId === s.id ? (
                          <InlineSpinner className="h-3.5 w-3.5 shrink-0 text-primary" />
                        ) : (
                          <Clock className="h-3.5 w-3.5 shrink-0 opacity-70" />
                        )}
                        <span className="truncate">{s.title}</span>
                      </button>
                      <button
                        type="button"
                        aria-label="Delete session"
                        onClick={() => setDeleteTargetSession(s)}
                        className="opacity-70 group-hover:opacity-100 hover:text-rose-500 p-0.5 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Right Main Chat Canvas */}
      <div className="flex-1 flex flex-col min-w-0 bg-surface-muted/45 relative">
        {/* Top Window Bar (shown on floating modal; embedded /assistant needs no extra tech banner) */}
        {!embeddedPage && (
          <div className="h-12 px-5 border-b border-line bg-surface flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-medium text-ink-muted">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <span>Prodoc Assistant</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  closeAssistant();
                  navigate("/assistant");
                }}
                title="Open full page"
                className="h-8 w-8 rounded-lg border border-line flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={closeAssistant}
                aria-label="Close assistant window"
                className="h-8 w-8 rounded-lg border border-line flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {loadingSessionId ? (
          <div className="flex-1 flex items-center justify-center p-8">
            <SectionLoader label="Opening conversation…" />
          </div>
        ) : isEmptyState ? (
          /* Centered Initial Hero + Centered Composer + Starter Pills (Reference Image 1) */
          <div className="flex-1 overflow-y-auto px-6 py-10 flex flex-col items-center justify-center">
            <div className="h-12 w-12 rounded-2xl bg-status-info-soft border border-[#1D5AE6]/20 flex items-center justify-center mb-4">
              <Sparkles className="h-6 w-6 text-[#1D5AE6]" />
            </div>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-center">
              Welcome back, {firstName}!
            </h2>
            <p className="text-xl sm:text-2xl font-semibold tracking-tight text-center mt-1">
              What can I help you{" "}
              <span className="text-[#1D5AE6] dark:text-[#5890FF]">
                with today?
              </span>
            </p>

            <div className="w-full mt-7">{composerCard}</div>

            <div className="mt-6 max-w-2xl w-full flex flex-wrap items-center justify-center gap-2">
              {starterPrompts.map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => void sendMessage(sp)}
                  className="rounded-full border border-line bg-surface hover:border-[#1D5AE6] hover:text-primary px-3.5 py-1.5 text-xs text-ink-muted transition cursor-pointer"
                >
                  {sp}
                </button>
              ))}
            </div>
          </div>
        ) : (
          /* Active Conversation Thread + Bottom-Docked Composer */
          <>
            <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 space-y-6">
              {messages.map((m, idx) => {
                if (m.role === "user") {
                  return (
                    <div key={m.id} className="flex justify-end">
                      <div className="max-w-xl rounded-2xl rounded-tr-sm bg-[#1D5AE6] text-white px-4 py-3 text-sm shadow-xs">
                        {m.content}
                      </div>
                    </div>
                  );
                }

                const showSteps = expandedStepsMsgId === m.id;
                const prevUserPrompt =
                  idx > 0 && messages[idx - 1]?.role === "user"
                    ? messages[idx - 1].content
                    : null;

                return (
                  <div key={m.id} className="max-w-3xl space-y-2.5">
                    {/* Mokinjay Collapsible ThinkingCard */}
                    {m.reasoning && (
                      <div className="rounded-lg border border-line bg-surface-muted overflow-hidden text-[11.5px]">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedThinkingMsgId(
                              expandedThinkingMsgId === m.id ? null : m.id
                            )
                          }
                          className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-ink-muted hover:text-ink cursor-pointer"
                        >
                          {expandedThinkingMsgId === m.id ? (
                            <ChevronDown className="h-3 w-3 shrink-0" />
                          ) : (
                            <ChevronRight className="h-3 w-3 shrink-0" />
                          )}
                          <Brain className="h-3 w-3 shrink-0 text-primary" />
                          <span>
                            {m.streaming && !m.content
                              ? "Thinking…"
                              : "Thought process"}
                          </span>
                        </button>
                        {expandedThinkingMsgId === m.id && (
                          <p className="whitespace-pre-wrap border-t border-line px-3 py-2 text-[12px] italic text-ink-muted max-h-48 overflow-y-auto">
                            {m.reasoning}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Collapsible Execution Step Trace */}
                    {m.steps.length > 0 && (
                      <div className="rounded-xl border border-line bg-surface overflow-hidden text-xs">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedStepsMsgId(showSteps ? null : m.id)
                          }
                          className="w-full px-3.5 py-2 flex items-center justify-between text-ink-muted hover:bg-surface-muted/50 cursor-pointer"
                        >
                          <span className="flex items-center gap-2 font-medium">
                            {m.streaming ? (
                              <InlineSpinner className="h-3.5 w-3.5 text-[#1D5AE6]" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                            )}
                            <span>
                              {m.streaming ? "Checking records…" : "Sources checked"}
                            </span>
                          </span>
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition ${
                              showSteps ? "rotate-180" : ""
                            }`}
                          />
                        </button>
                        {showSteps && (
                          <div className="px-3.5 py-2.5 border-t border-line bg-surface-muted/40 space-y-1.5">
                            {m.steps.map((st) => (
                              <div
                                key={st.id}
                                className="flex items-center justify-between gap-2 text-[11px]"
                              >
                                <span className="flex items-center gap-2">
                                  {st.status === "running" ? (
                                    <InlineSpinner className="h-3 w-3 text-[#1D5AE6]" />
                                  ) : st.status === "denied" ? (
                                    <ShieldAlert className="h-3 w-3 text-rose-500" />
                                  ) : (
                                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                  )}
                                  <span
                                    className={
                                      st.status === "denied"
                                        ? "text-rose-600 dark:text-rose-300 font-medium"
                                        : "text-ink-muted"
                                    }
                                  >
                                    {st.label}
                                  </span>
                                </span>
                                <span className="text-ink-subtle">
                                  {st.status === "running" ? "…" : ""}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Backend UI Blocks */}
                    <AssistantBlocks blocks={m.blocks} />

                    {/* Grounded Streamed Markdown Answer */}
                    {(m.content || m.streaming) && (
                      <div className="rounded-2xl border border-line bg-surface px-4 py-3.5 text-sm leading-relaxed">
                        {m.content ? (
                          <MarkdownMessage
                            content={m.content}
                            citations={m.citations}
                            streaming={Boolean(m.streaming)}
                            onSelectCitation={(cit) => setSelectedCitation(cit)}
                          />
                        ) : (
                          <span className="inline-flex items-center gap-2 text-xs text-ink-subtle">
                            <InlineSpinner className="h-3.5 w-3.5 text-[#1D5AE6]" />
                            <span>Preparing answer…</span>
                          </span>
                        )}
                      </div>
                    )}

                    {/* Source Citation Chips */}
                    {m.citations.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {m.citations.map((cit) => (
                          <button
                            key={cit.marker}
                            type="button"
                            onClick={() => setSelectedCitation(cit)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface hover:border-[#1D5AE6] px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:text-primary transition cursor-pointer"
                          >
                            <span className="font-mono-num font-bold text-[#1D5AE6]">
                              [{cit.marker}]
                            </span>
                            <span className="truncate max-w-[200px]">
                              {cit.title} · {cit.heading}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Error + Retry */}
                    {m.error && (
                      <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
                        <span>{m.error}</span>
                        {prevUserPrompt && (
                          <button
                            type="button"
                            onClick={() => void sendMessage(prevUserPrompt)}
                            className="inline-flex items-center gap-1 rounded-lg bg-rose-600 text-white px-2.5 py-1 font-medium cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Retry</span>
                          </button>
                        )}
                      </div>
                    )}

                    {/* Role-Safe Follow-Up Chips */}
                    {!m.streaming && m.followups.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {m.followups.map((f) => (
                          <button
                            key={f}
                            type="button"
                            onClick={() => void sendMessage(f)}
                            className="rounded-full border border-line bg-surface hover:border-[#1D5AE6] hover:text-primary px-3 py-1 text-xs text-ink-muted transition cursor-pointer"
                          >
                            {f}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              <div ref={scrollEndRef} />
            </div>

            {/* Docked Bottom Composer */}
            <div className="px-4 sm:px-8 py-2.5 border-t border-line bg-surface/95 backdrop-blur-md">
              {composerCard}
            </div>
          </>
        )}
      </div>

      <SourceInspectorDrawer
        citation={selectedCitation}
        docSlug={selectedHandbookSlug}
        onClose={() => {
          setSelectedCitation(null);
          setSelectedHandbookSlug(null);
        }}
      />

      <ConfirmDestructiveModal
        isOpen={Boolean(deleteTargetSession)}
        title="Delete Saved Conversation?"
        description="This permanently deletes this conversation and its messages from your account."
        targetLabel={deleteTargetSession?.title || null}
        confirmLabel="Delete Conversation"
        confirmAriaLabel="Confirm Delete Conversation"
        cancelLabel="Keep Chat"
        loading={isDeletingSession}
        onClose={() => {
          if (!isDeletingSession) setDeleteTargetSession(null);
        }}
        onConfirm={async () => {
          if (!deleteTargetSession) return;
          const targetId = deleteTargetSession.id;
          setIsDeletingSession(true);
          try {
            await apiFetch(`/api/chat/sessions/${targetId}`, {
              method: "DELETE",
              body: JSON.stringify({}),
            });
            if (activeSessionId === targetId) {
              handleNewChat();
            }
            setDeleteTargetSession(null);
            await qc.invalidateQueries({ queryKey: ["chat-sessions"] });
          } finally {
            setIsDeletingSession(false);
          }
        }}
      />
    </div>
  );

  if (embeddedPage) {
    return windowBody;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4">
      <div
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
        onClick={closeAssistant}
      />
      <div className="relative z-10">{windowBody}</div>
    </div>
  );
}
