import React from "react";
import { cn } from "../../lib/utils";

export interface SpinnerProps extends React.SVGAttributes<SVGSVGElement> {
  variant?: "default" | "sharp" | "auto";
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  className?: string;
}

const DEFAULT_12_SPOKES = Array.from({ length: 12 }, (_, i) => ({
  angle: i * 30,
  delay: `${-((((12 - i) % 12) / 12) * 1.0).toFixed(4)}s`,
}));

const SHARP_8_SPOKES = Array.from({ length: 8 }, (_, i) => ({
  angle: i * 45,
  delay: `${-((((8 - i) % 8) / 8) * 0.8).toFixed(4)}s`,
}));

const SIZE_CLASSES = {
  xs: "w-3 h-3",
  sm: "w-3.5 h-3.5",
  md: "w-5 h-5",
  lg: "w-6 h-6",
  xl: "w-8 h-8",
};

export const IosSharpSpinner = React.forwardRef<
  SVGSVGElement,
  React.SVGProps<SVGSVGElement>
>(({ className, ...props }, ref) => (
  <svg
    ref={ref}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className={cn("shrink-0 text-current", className)}
    {...props}
  >
    {SHARP_8_SPOKES.map(({ angle, delay }) => (
      <line
        key={angle}
        x1="12"
        y1="2"
        x2="12"
        y2="6.5"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="square"
        className="ios-spoke-sharp"
        style={{ animationDelay: delay }}
        transform={`rotate(${angle} 12 12)`}
      />
    ))}
  </svg>
));
IosSharpSpinner.displayName = "IosSharpSpinner";

export const IosDefaultSpinner = React.forwardRef<
  SVGSVGElement,
  React.SVGProps<SVGSVGElement>
>(({ className, ...props }, ref) => (
  <svg
    ref={ref}
    viewBox="0 0 24 24"
    fill="none"
    role="status"
    aria-label="Loading"
    className={cn("shrink-0 text-current", className)}
    {...props}
  >
    {DEFAULT_12_SPOKES.map(({ angle, delay }) => (
      <line
        key={angle}
        x1="12"
        y1="2.2"
        x2="12"
        y2="6.6"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        className="ios-spoke"
        style={{ animationDelay: delay }}
        transform={`rotate(${angle} 12 12)`}
      />
    ))}
  </svg>
));
IosDefaultSpinner.displayName = "IosDefaultSpinner";

export function Spinner({
  variant = "auto",
  size,
  className,
  ...props
}: SpinnerProps) {
  const isSmallClass =
    className && /(w-[1234]\b|h-[1234]\b|w-3\.5|h-3\.5)/.test(className);
  const isSmallSize = size === "xs" || size === "sm";
  const resolvedVariant =
    variant === "auto"
      ? isSmallClass || isSmallSize
        ? "sharp"
        : "default"
      : variant;

  const defaultSizeClass = size
    ? SIZE_CLASSES[size]
    : resolvedVariant === "sharp"
    ? "w-3.5 h-3.5"
    : "w-5 h-5";

  if (resolvedVariant === "sharp") {
    return <IosSharpSpinner className={cn(defaultSizeClass, className)} {...props} />;
  }
  return <IosDefaultSpinner className={cn(defaultSizeClass, className)} {...props} />;
}

export default Spinner;
