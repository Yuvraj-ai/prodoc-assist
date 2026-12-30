import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

interface PinnedPatient {
  patient_code: string;
  name?: string;
}

interface AssistantContextValue {
  isOpen: boolean;
  pinnedPatient: PinnedPatient | null;
  pageContextPatient: PinnedPatient | null;
  setPageContextPatient: (pat: PinnedPatient | null) => void;
  openAssistant: (pat?: PinnedPatient | null, initialPrompt?: string) => void;
  closeAssistant: () => void;
  setPinnedPatient: (pat: PinnedPatient | null) => void;
  pendingPrompt: string | null;
  consumePendingPrompt: () => void;
  /** undefined = auto-load latest saved session; null = explicit New Chat; string = active session UUID */
  activeSessionByUser: Record<string, string | null | undefined>;
  setActiveSessionForUser: (userKey: string, sessionId: string | null) => void;
}

const AssistantContext = createContext<AssistantContextValue>({
  isOpen: false,
  pinnedPatient: null,
  pageContextPatient: null,
  setPageContextPatient: () => {},
  openAssistant: () => {},
  closeAssistant: () => {},
  setPinnedPatient: () => {},
  pendingPrompt: null,
  consumePendingPrompt: () => {},
  activeSessionByUser: {},
  setActiveSessionForUser: () => {},
});

export function AssistantProvider({ children }: { children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [pinnedPatient, setPinnedPatient] = useState<PinnedPatient | null>(null);
  const [pageContextPatient, setPageContextPatient] = useState<PinnedPatient | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  const [activeSessionByUser, setActiveSessionByUser] = useState<
    Record<string, string | null | undefined>
  >({});

  const setActiveSessionForUser = useCallback(
    (userKey: string, sessionId: string | null) => {
      setActiveSessionByUser((prev) => ({ ...prev, [userKey]: sessionId }));
    },
    []
  );

  const openAssistant = useCallback(
    (pat?: PinnedPatient | null, initialPrompt?: string) => {
      if (pat !== undefined) {
        setPinnedPatient(pat);
      } else if (pageContextPatient) {
        setPinnedPatient(pageContextPatient);
      }
      if (initialPrompt) {
        setPendingPrompt(initialPrompt);
      }
      setIsOpen(true);
    },
    [pageContextPatient]
  );

  const closeAssistant = useCallback(() => setIsOpen(false), []);
  const consumePendingPrompt = useCallback(() => setPendingPrompt(null), []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsOpen((prev) => {
          if (!prev && pageContextPatient && !pinnedPatient) {
            setPinnedPatient(pageContextPatient);
          }
          return !prev;
        });
      } else if (e.key === "Escape" && isOpen) {
        setIsOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, pageContextPatient, pinnedPatient]);

  return (
    <AssistantContext.Provider
      value={{
        isOpen,
        pinnedPatient,
        pageContextPatient,
        setPageContextPatient,
        openAssistant,
        closeAssistant,
        setPinnedPatient,
        pendingPrompt,
        consumePendingPrompt,
        activeSessionByUser,
        setActiveSessionForUser,
      }}
    >
      {children}
    </AssistantContext.Provider>
  );
}

export function useAssistant() {
  return useContext(AssistantContext);
}
