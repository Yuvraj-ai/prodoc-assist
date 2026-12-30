import { IosDefaultSpinner, IosSharpSpinner } from "./Spinner";
import { cn } from "../../lib/utils";

interface ProdocLogoProps {
  variant?: "light" | "dark" | "adaptive";
  compact?: boolean;
  subtitle?: string;
}

export function ProdocLogo({
  variant = "adaptive",
  compact = false,
  subtitle,
}: ProdocLogoProps) {
  const barColor =
    variant === "light"
      ? "bg-[#5B95FF]"
      : variant === "dark"
      ? "bg-[#1D5AE6]"
      : "bg-primary";
  const textColor =
    variant === "light"
      ? "text-white"
      : variant === "dark"
      ? "text-[#1D5AE6]"
      : "text-ink";

  if (compact) {
    return (
      <div className="w-7 h-7 rounded-lg bg-primary text-primary-fg flex items-center justify-center shrink-0 select-none">
        <div className="flex items-center gap-[2.5px]">
          <span className="h-3.5 w-[2.5px] rounded-full bg-white/95" />
          <span className="font-bold text-[13px] leading-none tracking-tight">
            P
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 select-none">
      <div className="flex items-center gap-1.5">
        <span className={cn("h-[18px] w-[3px] rounded-full", barColor)} />
        <span
          className={cn(
            "font-semibold text-[16px] leading-none tracking-[-0.025em]",
            textColor
          )}
        >
          Prodoc
        </span>
      </div>
      {subtitle && (
        <span
          className={cn(
            "text-[11px] font-medium pl-2 border-l",
            variant === "light"
              ? "border-white/20 text-white/70"
              : "border-line text-ink-subtle"
          )}
        >
          {subtitle}
        </span>
      )}
    </div>
  );
}

export function InlineSpinner({
  className = "w-3.5 h-3.5",
}: {
  className?: string;
}) {
  return <IosSharpSpinner className={className} />;
}

export function FullScreenLoader({
  label = "Loading Sunrise Health Clinic workspace…",
}: {
  label?: string;
}) {
  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-canvas text-ink px-6">
      <IosDefaultSpinner className="w-7 h-7 text-primary" />
      <div className="mt-4">
        <ProdocLogo subtitle="Patient Journey OS" />
      </div>
      <p className="mt-2 text-[12.5px] text-ink-muted">{label}</p>
    </div>
  );
}

export function SectionLoader({
  label = "Loading records…",
}: {
  label?: string;
}) {
  return (
    <div className="flex h-56 flex-col items-center justify-center rounded-xl border border-line bg-surface text-center animate-fade-in">
      <IosDefaultSpinner className="w-6 h-6 text-primary" />
      <p className="mt-3 text-[13px] font-medium text-ink">{label}</p>
      <p className="mt-0.5 text-[11.5px] text-ink-subtle">
        Enforcing role-scoped database permissions
      </p>
    </div>
  );
}
