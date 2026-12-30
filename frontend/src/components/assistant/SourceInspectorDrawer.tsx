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

/**
 * Formats chunk breadcrumb headings like:
 * `Duplicate patient registration safeguards > Handling a duplicate warning (\`409 DUPLICATE_PATIENT_WARNING\`)`
 * into crisp breadcrumbs + styled inline `<code>` pills instead of raw backticks.
 */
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
    <div className="flex flex-wrap items-center gap-1.5 text-[14.5px] font-semibold text-ink leading-snug">
      {segments.map((seg, idx) => (
        <span key={idx} className="inline-flex flex-wrap items-center gap-1.5">
          {idx > 0 && (
            <ChevronRight className="h-3.5 w-3.5 text-ink-subtle shrink-0" />
          )}
          <span className={idx < segments.length - 1 ? "text-ink-muted font-medium" : "text-ink"}>
            {renderSegment(seg)}
          </span>
        </span>
      ))}
    </div>
  );
}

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
    if (citation && highlightedRef.current) {
      highlightedRef.current.scrollIntoView?.({
        behavior: "smooth",
        block: "center",
      });
    }
  }, [citation, docDetail]);

  if (!citation && !docSlug) return null;

  return (
    <div className="fixed inset-0 z-[60] flex justify-end">
      <div
        className="fixed inset-0 bg-slate-950/55 backdrop-blur-xs"
        onClick={onClose}
      />
      <div className="relative z-10 w-full sm:w-[min(860px,84vw)] lg:w-[min(1040px,66vw)] bg-surface border-l border-line h-full flex flex-col shadow-drawer animate-fade-in">
        {/* Sticky Document Reader Header */}
        <div className="px-6 sm:px-8 py-4 border-b border-line bg-surface flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-status-info-soft text-primary border border-primary/20 flex items-center justify-center shrink-0">
              <BookOpen className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-mono-num text-primary font-semibold">
                <FileText className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {citation
                    ? `[${citation.marker}] · ${citation.filename}`
                    : `${activeSlug}.md`}
                </span>
              </div>
              <h3 className="font-semibold text-base sm:text-lg text-ink truncate">
                {citation?.title || docDetail?.title || "Clinic Handbook Source"}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close handbook reader"
            className="h-9 w-9 rounded-xl border border-line hover:bg-surface-muted flex items-center justify-center text-ink-muted hover:text-ink transition-colors cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Wide Readable Markdown Body */}
        <div className="flex-1 overflow-y-auto px-6 sm:px-8 py-6 space-y-6 bg-canvas/50">
          {citation && (
            <div className="rounded-2xl border-2 border-primary/45 bg-status-info-soft/45 p-5 shadow-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-primary mb-2">
                Cited Evidence Passage · {citation.heading}
              </div>
              <MarkdownMessage content={citation.excerpt} citations={[]} />
            </div>
          )}

          {isLoading ? (
            <div className="py-16 flex items-center justify-center gap-2.5 text-sm text-ink-subtle">
              <InlineSpinner className="h-4.5 w-4.5 text-primary" />
              <span>Loading full clinic policy document…</span>
            </div>
          ) : (
            docDetail && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">
                    Full Handbook Document ({docDetail.chunks.length} sections)
                  </span>
                  <span className="text-xs font-mono-num text-ink-subtle">
                    {docDetail.filename}
                  </span>
                </div>

                {docDetail.chunks.map((ch, idx) => {
                  const isHighlighted =
                    Boolean(citation) && ch.heading === citation?.heading;
                  return (
                    <section
                      key={ch.id}
                      ref={isHighlighted ? highlightedRef : null}
                      className={`rounded-2xl border p-5 sm:p-6 transition-colors ${
                        isHighlighted
                          ? "border-primary bg-status-info-soft/20 ring-1 ring-primary/25"
                          : "border-line bg-surface shadow-[0_1px_2px_rgba(13,27,42,0.03)]"
                      }`}
                    >
                      <div className="flex items-start gap-3 pb-3 mb-3.5 border-b border-line/80">
                        <span className="inline-flex items-center justify-center h-6 min-w-6 px-1.5 rounded-md bg-surface-muted border border-line font-mono-num text-[11px] font-semibold text-ink-muted shrink-0 mt-0.5">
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
      </div>
    </div>
  );
}
