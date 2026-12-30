import { memo, useMemo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remend from "remend";
import type { AssistantCitation } from "../../types/api";

interface MarkdownMessageProps {
  content: string;
  citations: AssistantCitation[];
  streaming?: boolean;
  onSelectCitation?: (cit: AssistantCitation) => void;
}

const REMARK_PLUGINS = [remarkGfm];
const CITATION_PREFIX = "#prodoc-citation-";

/**
 * Ported from Mokinjay's `MarkdownRenderer.tsx`:
 * - Uses `remend` while streaming so partial `**bold` or lists never flash raw asterisks.
 * - Converts inline `[D1]`..`[D9]` markers into interactive citation buttons inside rendered GFM.
 * - Blocks remote images so prompt-injected Markdown cannot trigger external tracking beacons.
 */
export const MarkdownMessage = memo(function MarkdownMessage({
  content,
  citations,
  streaming = false,
  onSelectCitation,
}: MarkdownMessageProps) {
  const citByMarker = useMemo(
    () => new Map(citations.map((c) => [c.marker, c])),
    [citations]
  );

  const preparedMarkdown = useMemo(() => {
    const stabilized = streaming ? remend(content) : content;
    // Convert standalone [D1] tags (not already followed by '(') into anchor tokens
    return stabilized.replace(
      /\[(D\d+)\](?!\()/g,
      (_full, marker: string) => `[${marker}](${CITATION_PREFIX}${marker})`
    );
  }, [content, streaming]);

  const components = useMemo<Components>(
    () => ({
      a({ href, children }) {
        if (href && href.startsWith(CITATION_PREFIX)) {
          const marker = href.slice(CITATION_PREFIX.length);
          const cit = citByMarker.get(marker);
          if (cit && onSelectCitation) {
            return (
              <button
                type="button"
                onClick={() => onSelectCitation(cit)}
                title={`${cit.title} — ${cit.heading}`}
                className="mx-0.5 inline-flex items-center rounded-[5px] bg-status-info-soft text-primary border border-primary/30 px-1.5 py-0.5 text-[11px] font-mono-num font-semibold hover:bg-primary hover:text-primary-fg transition-colors cursor-pointer align-baseline"
              >
                {marker}
              </button>
            );
          }
          return (
            <span className="mx-0.5 inline-flex items-center rounded-[5px] bg-surface-muted text-ink-muted border border-line px-1.5 py-0.5 text-[11px] font-mono-num font-medium align-baseline">
              {marker}
            </span>
          );
        }
        if (!href) return <span>{children}</span>;
        return (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="text-primary underline underline-offset-2"
          >
            {children}
          </a>
        );
      },
      img({ alt }) {
        return (
          <span className="inline-block rounded-md border border-dashed border-line-strong px-2 py-0.5 text-xs text-ink-subtle">
            External image blocked{alt ? `: ${alt}` : ""}
          </span>
        );
      },
      table({ children }) {
        return (
          <div className="my-2 overflow-x-auto rounded-lg border border-line">
            <table className="!m-0 w-full">{children}</table>
          </div>
        );
      },
    }),
    [citByMarker, onSelectCitation]
  );

  return (
    <div className="md-body">
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={components}>
        {preparedMarkdown}
      </ReactMarkdown>
    </div>
  );
});
