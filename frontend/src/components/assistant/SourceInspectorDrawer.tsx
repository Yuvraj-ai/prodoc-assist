import { useQuery } from "@tanstack/react-query";
import { BookOpen, X } from "lucide-react";
import { apiFetch } from "../../lib/api";
import type { AssistantCitation, HandbookDocDetail } from "../../types/api";
import { InlineSpinner } from "../ui/MotionAndLoaders";

interface Props {
  citation: AssistantCitation | null;
  docSlug?: string | null;
  onClose: () => void;
}

export function SourceInspectorDrawer({ citation, docSlug, onClose }: Props) {
  const activeSlug = citation?.slug || docSlug || null;

  const { data: docDetail, isLoading } = useQuery({
    queryKey: ["handbook-doc", activeSlug],
    queryFn: () =>
      apiFetch<HandbookDocDetail>(`/api/documents/${activeSlug}`),
    enabled: Boolean(activeSlug),
  });

  if (!citation && !docSlug) return null;

  return (
    <div className="fixed inset-0 z-[60] flex justify-end">
      <div
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-lg bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] h-full flex flex-col shadow-2xl animate-page-enter">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-lg bg-[var(--bg-accent-wash)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
              <BookOpen className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-mono-num text-[var(--accent-primary)] font-semibold">
                {citation
                  ? `[${citation.marker}] · ${citation.filename}`
                  : `${activeSlug}.md`}
              </div>
              <h3 className="font-semibold text-sm truncate">
                {citation?.title || docDetail?.title || "Clinic Handbook Source"}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-lg border border-[var(--border-subtle)] flex items-center justify-center cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-sm">
          {citation && (
            <div className="rounded-2xl border-2 border-[#1D5AE6]/45 bg-[var(--bg-accent-wash)]/50 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
                Retrieved Passage · {citation.heading}
              </div>
              <p className="mt-2 text-xs leading-relaxed whitespace-pre-wrap text-[var(--text-primary)]">
                {citation.excerpt}
              </p>
            </div>
          )}

          {isLoading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
              <InlineSpinner className="h-4 w-4 text-[#1D5AE6]" />
              <span>Loading full clinic policy document...</span>
            </div>
          ) : (
            docDetail && (
              <div className="space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Full Handbook Document ({docDetail.chunks.length} sections)
                </div>
                {docDetail.chunks.map((ch) => {
                  const isHighlighted =
                    citation && ch.heading === citation.heading;
                  return (
                    <div
                      key={ch.id}
                      className={`rounded-xl border p-3.5 text-xs ${
                        isHighlighted
                          ? "border-[#1D5AE6] bg-[var(--bg-accent-wash)]/25"
                          : "border-[var(--border-subtle)] bg-[var(--bg-tinted)]/50"
                      }`}
                    >
                      <div className="font-semibold text-[var(--text-primary)]">
                        {ch.heading}
                      </div>
                      <div className="mt-1.5 whitespace-pre-wrap leading-relaxed text-[var(--text-secondary)]">
                        {ch.content}
                      </div>
                    </div>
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
