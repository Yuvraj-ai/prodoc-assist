import React from "react";
import type { LucideIcon } from "lucide-react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MinusCircle,
  ShieldAlert,
  UserCheck,
  XCircle,
} from "lucide-react";
import { IosSharpSpinner } from "./Spinner";
import { cn } from "../../lib/utils";

export type BadgeTone = "neutral" | "success" | "warning" | "danger" | "info";

interface StatusConfig {
  tone: BadgeTone;
  icon: LucideIcon | React.ComponentType<{ className?: string }>;
  label: string;
}

const STATUS_MAP: Record<string, StatusConfig> = {
  checked_in: { tone: "success", icon: UserCheck, label: "Checked In" },
  scheduled: { tone: "info", icon: Clock, label: "Scheduled" },
  completed: { tone: "neutral", icon: CheckCircle2, label: "Completed" },
  cancelled: { tone: "warning", icon: MinusCircle, label: "Cancelled" },
  no_show: { tone: "danger", icon: XCircle, label: "No-Show" },
  allowed: { tone: "success", icon: CheckCircle2, label: "Allowed" },
  denied: { tone: "danger", icon: ShieldAlert, label: "Denied" },
  running: { tone: "info", icon: IosSharpSpinner, label: "Running" },
  done: { tone: "success", icon: CheckCircle2, label: "Done" },
  failed: { tone: "danger", icon: AlertTriangle, label: "Failed" },
};

const TONE_STYLES: Record<BadgeTone, string> = {
  neutral: "bg-surface-muted text-ink-muted border-line",
  success: "bg-status-success-soft text-status-success border-current/15",
  warning: "bg-status-warning-soft text-status-warning border-current/15",
  danger: "bg-status-error-soft text-status-error border-current/15",
  info: "bg-status-info-soft text-status-info border-current/15",
};

export function StatusBadge({
  status,
  size = "sm",
  className,
}: {
  status: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const cfg = STATUS_MAP[status] || {
    tone: "neutral" as BadgeTone,
    icon: Clock,
    label: status,
  };
  const Icon = cfg.icon;
  const isSpinner = Icon === IosSharpSpinner;

  return (
    <span
      className={cn(
        "inline-flex items-center select-none font-medium transition-colors duration-150",
        size === "sm"
          ? "gap-1 rounded-[7px] border px-2 py-0.5 text-[11px] leading-tight"
          : "gap-1.5 rounded-[9px] border px-2.5 py-1 text-xs leading-none",
        TONE_STYLES[cfg.tone],
        className
      )}
    >
      <Icon
        className={cn(
          "shrink-0",
          !isSpinner && "stroke-[2.1]",
          size === "sm" ? "h-3 w-3" : "h-3.5 w-3.5"
        )}
        aria-hidden
      />
      <span>{cfg.label}</span>
    </span>
  );
}

export function Badge({
  tone = "neutral",
  variant = "soft",
  className,
  children,
}: {
  tone?: BadgeTone;
  variant?: "soft" | "outline";
  className?: string;
  children: React.ReactNode;
}) {
  if (variant === "outline") {
    return (
      <span
        className={cn(
          "inline-flex items-center rounded-[7px] border border-line px-2 py-0.5 text-[10px] font-mono-num uppercase tracking-wide text-ink-muted select-none",
          className
        )}
      >
        {children}
      </span>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-[7px] border px-2 py-0.5 text-[11px] font-medium leading-tight select-none",
        TONE_STYLES[tone],
        className
      )}
    >
      {children}
    </span>
  );
}
