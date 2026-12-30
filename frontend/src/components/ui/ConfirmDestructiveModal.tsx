import { useEffect } from "react";
import { AlertTriangle, X } from "lucide-react";
import { InlineSpinner } from "./MotionAndLoaders";

interface ConfirmDestructiveModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  targetLabel?: string | null;
  warningNote?: string | null;
  confirmLabel: string;
  confirmAriaLabel?: string;
  cancelLabel?: string;
  loading?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

export function ConfirmDestructiveModal({
  isOpen,
  title,
  description,
  targetLabel,
  warningNote,
  confirmLabel,
  confirmAriaLabel,
  cancelLabel = "Keep as is",
  loading = false,
  error = null,
  onClose,
  onConfirm,
}: ConfirmDestructiveModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !loading) {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isOpen, loading, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
        onClick={() => {
          if (!loading) onClose();
        }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="destructive-modal-title"
        className="relative z-10 w-full max-w-md rounded-2xl bg-surface border border-line shadow-drawer overflow-hidden animate-scale-in"
      >
        <div className="px-6 py-4 border-b border-line flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-xl bg-status-error-soft text-status-error flex items-center justify-center shrink-0">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <h2
              id="destructive-modal-title"
              className="font-semibold text-base text-ink"
            >
              {title}
            </h2>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            aria-label="Close confirmation dialog"
            className="h-8 w-8 rounded-lg border border-line hover:bg-surface-muted flex items-center justify-center text-ink-muted cursor-pointer disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-sm">
          <p className="text-ink-muted leading-relaxed">{description}</p>

          {targetLabel && (
            <div className="rounded-xl bg-surface-muted border border-line px-3.5 py-2.5 text-xs font-medium text-ink truncate">
              {targetLabel}
            </div>
          )}

          {warningNote && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
              <span>{warningNote}</span>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-status-error/35 bg-status-error-soft p-3 text-xs text-status-error">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-line">
            <button
              type="button"
              disabled={loading}
              onClick={onClose}
              className="rounded-xl border border-line px-4 py-2 text-xs font-medium text-ink hover:bg-surface-muted transition-colors cursor-pointer disabled:opacity-50"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              disabled={loading}
              aria-label={confirmAriaLabel || confirmLabel}
              onClick={onConfirm}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white px-4 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {loading && <InlineSpinner className="h-3.5 w-3.5 text-white" />}
              <span>{confirmLabel}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
