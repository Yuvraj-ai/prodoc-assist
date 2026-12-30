import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, ChevronRight, FileText, X } from "lucide-react";
import { apiFetch } from "../../lib/api";
import type { AssistantCitation, HandbookDocDetail } from "../../types/api";
import { InlineSpinner } from "../ui/MotionAndLoaders";
import { MarkdownMessage } from "./MarkdownMessage";

interface Props {
  citation: AssistantCitation | null;
  docSlug?: string | null;
  onClose: () => void;
}

function FormattedChunkHeading({ heading }: { heading: string }) {
  const segments = heading.split(/\s*>\s*/g);
  const renderSegment = (seg: string) => {
    const parts = seg.split(/(`[^`]+`)/g);
    return parts.map((part, i) => {
      if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
        return (
          <code
            key={i}
            className="mx-0.5 rounded-md bg-surface-muted border border-line px-1.5 py-0.5 font-mono-num text-[12px] text-primary font-semibold"
          >
            {part.slice(1, -1)}
          </code>
        );
      }
      return <span key={i}>{part}</span>;
    });
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[14px] font-semibold text-ink leading-snug">
      {segments.map((seg, idx) => (
        <span key={idx} className="inline-flex flex-wrap items-center gap-1.5">
          {idx > 0 && (
            <ChevronRight className="h-3.5 w-3.5 text-ink-subtle shrink-0" />
          )}
          <span
            className={
              idx < segments.length - 1
                ? "text-ink-muted font-medium"
                : "text-ink"
            }
          >
            {renderSegment(seg)}
          </span>
        </span>
      ))}
    </div>
  );
}

/**
 * Docked Side-by-Side Handbook Split Pane:
 * Sits cleanly on the right side of AssistantWorkspace (`lg:static lg:w-[46%]`)
 * with ZERO backdrop blurring out the chat thread, so staff can read the chat
 * and the referenced clinic policy side-by-side simultaneously.
 */
export function SourceInspectorDrawer({ citation, docSlug, onClose }: Props) {
  const activeSlug = citation?.slug || docSlug || null;
  const highlightedRef = useRef<HTMLDivElement | null>(null);

  const { data: docDetail, isLoading } = useQuery({
    queryKey: ["handbook-doc", activeSlug],
    queryFn: () =>
      apiFetch<HandbookDocDetail>(`/api/documents/${activeSlug}`),
    enabled: Boolean(activeSlug),
  });

  useEffect(() => {
    if (!citation && !docSlug) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [citation, docSlug, onClose]);

  useEffect(() => {
    if (citation && highlightedRef.current) {
      highlightedRef.current.scrollIntoView?.({
        behavior: "smooth",
        block: "center",
      });
    }
  }, [citation, docDetail]);

  if (!citation && !docSlug) return null;

  return (
    <aside
      aria-label="Clinic Handbook Reader"
      className="absolute inset-y-0 right-0 z-20 w-full sm:w-[500px] lg:static lg:z-auto lg:w-[46%] lg:min-w-[440px] lg:max-w-[680px] bg-surface border-l border-line h-full flex flex-col shrink-0 shadow-xl lg:shadow-none animate-fade-in"
    >
      {/* Sticky Document Reader Header */}
      <div className="h-12 px-5 border-b border-line bg-surface flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-7 w-7 rounded-lg bg-status-info-soft text-primary border border-primary/20 flex items-center justify-center shrink-0">
            <BookOpen className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0 flex items-center gap-2">
            <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-primary font-medium shrink-0">
              <FileText className="h-3 w-3" />
              <span>Handbook</span>
            </span>
            <span className="hidden sm:inline text-line-strong">/</span>
            <h3 className="font-semibold text-sm text-ink truncate">
              {citation?.title || docDetail?.title || "Clinic Handbook"}
            </h3>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close handbook reader"
          className="h-7 w-7 rounded-lg border border-line hover:bg-surface-muted flex items-center justify-center text-ink-muted hover:text-ink transition-colors cursor-pointer shrink-0"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Scrollable Rendered GFM Markdown Body */}
      <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-4 bg-canvas/45">
        {citation && (
          <div className="rounded-2xl border-2 border-primary/45 bg-status-info-soft/45 p-4 shadow-xs">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-primary mb-1.5">
              Referenced Section · {citation.heading}
            </div>
            <MarkdownMessage content={citation.excerpt} citations={[]} />
          </div>
        )}

        {isLoading ? (
          <div className="py-16 flex items-center justify-center gap-2.5 text-sm text-ink-subtle">
            <InlineSpinner className="h-4 w-4 text-primary" />
            <span>Loading handbook policy…</span>
          </div>
        ) : (
          docDetail && (
            <div className="space-y-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">
                Document Sections
              </div>

              {docDetail.chunks.map((ch, idx) => {
                const isHighlighted =
                  Boolean(citation) && ch.heading === citation?.heading;
                return (
                  <section
                    key={ch.id}
                    ref={isHighlighted ? highlightedRef : null}
                    className={`rounded-2xl border p-4 sm:p-5 transition-colors ${
                      isHighlighted
                        ? "border-primary bg-status-info-soft/20 ring-1 ring-primary/25"
                        : "border-line bg-surface shadow-[0_1px_2px_rgba(13,27,42,0.03)]"
                    }`}
                  >
                    <div className="flex items-start gap-2.5 pb-2.5 mb-3 border-b border-line/80">
                      <span className="inline-flex items-center justify-center h-5 min-w-5 px-1.5 rounded-md bg-surface-muted border border-line font-mono-num text-[10.5px] font-semibold text-ink-muted shrink-0 mt-0.5">
                        §{idx + 1}
                      </span>
                      <FormattedChunkHeading heading={ch.heading} />
                    </div>
                    <MarkdownMessage content={ch.content} citations={[]} />
                  </section>
                );
              })}
            </div>
          )
        )}
      </div>
    </aside>
  );
}
