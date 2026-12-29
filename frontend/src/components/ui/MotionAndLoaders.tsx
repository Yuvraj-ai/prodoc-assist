interface ProdocLogoProps {
  variant?: "light" | "dark" | "adaptive";
  compact?: boolean;
  subtitle?: string;
}

/**
 * Authentic `|Prodoc` geometric wordmark matching the Prodoc Patient Journey OS header,
 * with a clean icon-only rail mode when the sidebar collapses.
 */
export function ProdocLogo({
  variant = "adaptive",
  compact = false,
  subtitle,
}: ProdocLogoProps) {
  const barColor =
    variant === "light"
      ? "bg-[#4D8BFF]"
      : variant === "dark"
      ? "bg-[#1D5AE6]"
      : "bg-[#1D5AE6] dark:bg-[#4D8BFF]";
  const textColor =
    variant === "light"
      ? "text-white"
      : variant === "dark"
      ? "text-[#1D5AE6]"
      : "text-[#1D5AE6] dark:text-white";

  if (compact) {
    return (
      <div className="h-9 w-9 rounded-xl bg-[#1D5AE6]/12 dark:bg-[#3B7BF6]/18 border border-[#1D5AE6]/25 flex items-center justify-center shrink-0">
        <div className="flex items-center gap-[3px]">
          <span className="h-4 w-[3px] rounded-full bg-[#1D5AE6] dark:bg-[#5A95FF]" />
          <span className="font-bold text-base leading-none tracking-tight text-[#1D5AE6] dark:text-white">
            P
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 select-none">
      <div className="flex items-center gap-1.5">
        <span className={`h-5 w-[3.5px] rounded-full ${barColor}`} />
        <span
          className={`font-bold text-[21px] leading-none tracking-[-0.03em] ${textColor}`}
        >
          Prodoc
        </span>
      </div>
      {subtitle && (
        <span
          className={`text-[11px] font-medium pl-2 border-l ${
            variant === "light"
              ? "border-white/20 text-white/75"
              : "border-[var(--border-subtle)] text-[var(--text-muted)]"
          }`}
        >
          {subtitle}
        </span>
      )}
    </div>
  );
}

export function InlineSpinner({
  className = "h-4 w-4",
}: {
  className?: string;
}) {
  return (
    <svg
      className={`animate-spin ${className}`}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle
        cx="12"
        cy="12"
        r="9.5"
        stroke="currentColor"
        strokeOpacity="0.22"
        strokeWidth="2.5"
      />
      <path
        d="M21.5 12a9.5 9.5 0 0 0-9.5-9.5"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function FullScreenLoader({
  label = "Initializing Sunrise Health Clinic workspace...",
}: {
  label?: string;
}) {
  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-[var(--bg-tinted)] text-[var(--text-primary)] px-6">
      <div className="relative flex items-center justify-center h-16 w-16">
        <span className="absolute inset-0 rounded-full border-2 border-[#1D5AE6]/20 animate-ping" />
        <span className="absolute inset-1 rounded-full border-2 border-[#1D5AE6]/25" />
        <InlineSpinner className="h-9 w-9 text-[#1D5AE6]" />
      </div>
      <div className="mt-5">
        <ProdocLogo subtitle="Patient Journey OS" />
      </div>
      <p className="mt-2.5 text-xs font-medium text-[var(--text-secondary)]">
        {label}
      </p>
    </div>
  );
}

export function SectionLoader({
  label = "Loading clinical records...",
}: {
  label?: string;
}) {
  return (
    <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-10 flex flex-col items-center justify-center text-center animate-page-enter">
      <div className="h-11 w-11 rounded-2xl bg-[var(--bg-accent-wash)] text-[var(--accent-primary)] flex items-center justify-center">
        <InlineSpinner className="h-5 w-5" />
      </div>
      <div className="text-sm font-medium mt-3 text-[var(--text-primary)]">
        {label}
      </div>
      <div className="text-xs text-[var(--text-muted)] mt-1">
        Enforcing role-scoped database permissions
      </div>
    </div>
  );
}
