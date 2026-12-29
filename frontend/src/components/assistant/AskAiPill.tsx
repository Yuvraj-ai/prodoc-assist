import { ChevronDown, ChevronUp } from "lucide-react";
import { useLocation } from "react-router-dom";
import { useAssistant } from "../../context/AssistantContext";

/**
 * Bottom-Center Frosted Iridescent Liquid-Glass Pill matching reference [Image 1]:
 * Glossy dark metallic-rimmed circular orb + 4-point warm/cobalt star + "Ask Prodoc AI" + chevron.
 */
export function AskAiPill() {
  const { isOpen, openAssistant, closeAssistant, pageContextPatient } =
    useAssistant();
  const location = useLocation();

  if (location.pathname === "/assistant") {
    return null;
  }

  const handleToggle = () => {
    if (isOpen) {
      closeAssistant();
    } else {
      openAssistant(pageContextPatient ?? undefined);
    }
  };

  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 pointer-events-none">
      <button
        type="button"
        onClick={handleToggle}
        aria-label="Open Prodoc AI Assistant"
        className="pointer-events-auto ask-ai-iridescent-pill ask-ai-pill-motion h-[54px] min-w-[224px] pl-2 pr-5 rounded-full flex items-center justify-between gap-3.5 transition-transform duration-200 hover:scale-[1.03] active:scale-[0.98] cursor-pointer"
      >
        {/* Left Glossy Dark Metallic-Rimmed Orb + 4-Point Star Emblem */}
        <span className="relative h-[38px] w-[38px] rounded-full p-[1.5px] bg-gradient-to-br from-white via-slate-300 to-sky-400 shadow-[0_2px_8px_rgba(0,0,0,0.35)] shrink-0 flex items-center justify-center">
          <span className="h-full w-full rounded-full bg-[radial-gradient(circle_at_30%_25%,#3a4252_0%,#151922_62%,#0b0e14_100%)] flex items-center justify-center relative overflow-hidden">
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5 drop-shadow-[0_0_6px_rgba(59,123,246,0.65)]"
              aria-hidden="true"
            >
              <defs>
                <linearGradient
                  id="prodocStarGrad"
                  x1="2"
                  y1="4"
                  x2="22"
                  y2="20"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop offset="0%" stopColor="#FF7A45" />
                  <stop offset="48%" stopColor="#FFF7ED" />
                  <stop offset="100%" stopColor="#1D5AE6" />
                </linearGradient>
              </defs>
              <path
                d="M12 2.4C12.7 7.6 16.4 11.3 21.6 12C16.4 12.7 12.7 16.4 12 21.6C11.3 16.4 7.6 12.7 2.4 12C7.6 11.3 11.3 7.6 12 2.4Z"
                fill="url(#prodocStarGrad)"
              />
            </svg>
          </span>
        </span>

        {/* Label */}
        <span className="font-medium text-[15px] tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
          {pageContextPatient
            ? `Ask Prodoc AI · ${pageContextPatient.patient_code}`
            : "Ask Prodoc AI"}
        </span>

        {/* Right Chevron + Shortcut Hint */}
        <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
          {isOpen ? (
            <ChevronDown className="h-4 w-4" strokeWidth={2.2} />
          ) : (
            <ChevronUp className="h-4 w-4" strokeWidth={2.2} />
          )}
        </span>
      </button>
    </div>
  );
}
