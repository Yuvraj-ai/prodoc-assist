import { ChevronUp } from "lucide-react";
import { useLocation } from "react-router-dom";
import { useAssistant } from "../../context/AssistantContext";

/**
 * High-contrast Bottom-Center Frosted Iridescent Pill:
 * Deep smoky-sapphire frosted capsule + iridescent sky/cobalt specular rim + crisp white label,
 * guaranteeing high visibility over both white tables and dark surfaces.
 * Automatically hides while the Window-in-Window modal or /assistant page is open.
 */
export function AskAiPill() {
  const { isOpen, openAssistant, pageContextPatient } = useAssistant();
  const location = useLocation();

  if (location.pathname === "/assistant" || isOpen) {
    return null;
  }

  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 pointer-events-none">
      <button
        type="button"
        onClick={() => openAssistant(pageContextPatient ?? undefined)}
        aria-label="Open Prodoc AI Assistant"
        className="pointer-events-auto ask-ai-iridescent-pill ask-ai-pill-motion h-[54px] min-w-[244px] pl-2 pr-4 rounded-full flex items-center justify-between gap-3.5 transition-transform duration-200 hover:scale-[1.03] active:scale-[0.98] cursor-pointer"
      >
        {/* Left Glossy Dark Metallic-Rimmed Orb + 4-Point Star Emblem */}
        <span className="relative h-[38px] w-[38px] rounded-full p-[1.5px] bg-gradient-to-br from-white via-sky-300 to-blue-500 shadow-[0_2px_10px_rgba(0,0,0,0.45)] shrink-0 flex items-center justify-center">
          <span className="h-full w-full rounded-full bg-[radial-gradient(circle_at_30%_25%,#3b4963_0%,#111827_64%,#060913_100%)] flex items-center justify-center relative overflow-hidden">
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5 drop-shadow-[0_0_8px_rgba(96,165,250,0.85)]"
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
                  <stop offset="0%" stopColor="#FF8A4C" />
                  <stop offset="48%" stopColor="#FFFFFF" />
                  <stop offset="100%" stopColor="#38BDF8" />
                </linearGradient>
              </defs>
              <path
                d="M12 2.4C12.7 7.6 16.4 11.3 21.6 12C16.4 12.7 12.7 16.4 12 21.6C11.3 16.4 7.6 12.7 2.4 12C7.6 11.3 11.3 7.6 12 2.4Z"
                fill="url(#prodocStarGrad)"
              />
            </svg>
          </span>
        </span>

        {/* Crisp High-Contrast White Label */}
        <span className="font-semibold text-[14.5px] tracking-tight text-white whitespace-nowrap">
          {pageContextPatient
            ? `Ask Prodoc AI · ${pageContextPatient.patient_code}`
            : "Ask Prodoc AI"}
        </span>

        {/* Shortcut + Chevron */}
        <span className="flex items-center gap-1.5 text-sky-200">
          <kbd className="hidden sm:inline-block rounded-md bg-white/14 border border-white/20 px-1.5 py-0.5 text-[10px] font-mono-num text-white/90">
            ⌘K
          </kbd>
          <ChevronUp className="h-4 w-4 text-white" strokeWidth={2.4} />
        </span>
      </button>
    </div>
  );
}
