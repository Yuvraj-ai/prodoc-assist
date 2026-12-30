import { useState } from "react";
import { cn } from "../../lib/utils";

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
  values: number[];
}

function niceMax(value: number): number {
  if (value <= 0) return 4;
  const exponent = Math.pow(10, Math.floor(Math.log10(value)));
  const fraction = value / exponent;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  return nice * exponent;
}

export function Legend({
  items,
}: {
  items: { label: string; color: string; count?: number }[];
}) {
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-line pt-3">
      {items.map((item) => (
        <li
          key={item.label}
          className="flex items-center gap-1.5 text-[11.5px] text-ink-muted"
        >
          <span
            className="h-2 w-2 rounded-full shrink-0"
            style={{ background: item.color }}
            aria-hidden
          />
          <span>{item.label}</span>
          {item.count !== undefined && (
            <span className="font-mono-num font-medium text-ink">
              {item.count}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * Mokinjay-ported StackedBars: pure theme-reactive HTML/CSS column chart with
 * integer Y-axis gridlines and crisp hover tooltips (zero Recharts resize lag or console warnings).
 */
export function StackedBars({
  buckets,
  series,
  height = 184,
  empty = "No schedule activity in this window",
}: {
  buckets: string[];
  series: ChartSeries[];
  height?: number;
  empty?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const totals = buckets.map((_, idx) =>
    series.reduce((sum, s) => sum + (s.values[idx] ?? 0), 0)
  );
  const peak = Math.max(...totals, 0);
  const axisMax = peak <= 20 ? Math.max(4, Math.ceil(peak / 4) * 4) : niceMax(peak);
  const ticks = [1, 0.75, 0.5, 0.25, 0].map((f) => Math.round(axisMax * f));

  return (
    <div>
      <div className="flex" style={{ height }}>
        <div className="flex w-9 shrink-0 flex-col justify-between pr-2 text-right font-mono-num text-[10.5px] text-ink-subtle">
          {ticks.map((t, i) => (
            <span key={i}>{t}</span>
          ))}
        </div>
        <div className="relative flex-1">
          <div
            className="pointer-events-none absolute inset-0 flex flex-col justify-between"
            aria-hidden
          >
            {ticks.map((_, i) => (
              <div key={i} className="border-t border-dashed border-line" />
            ))}
          </div>
          {peak === 0 && (
            <p className="absolute inset-0 flex items-center justify-center text-[12.5px] text-ink-subtle">
              {empty}
            </p>
          )}
          <div className="absolute inset-0 flex items-end gap-2 px-2">
            {buckets.map((bucket, idx) => (
              <div
                key={bucket}
                className="relative flex h-full flex-1 flex-col-reverse items-center"
                onMouseEnter={() => setHover(idx)}
                onMouseLeave={() => setHover(null)}
              >
                <div className="w-full max-w-[44px] h-full flex flex-col-reverse">
                  {series.map((s) => {
                    const val = s.values[idx] ?? 0;
                    return val > 0 ? (
                      <div
                        key={s.key}
                        style={{
                          height: `${(val / axisMax) * 100}%`,
                          background: s.color,
                        }}
                        className="min-h-[2px] w-full transition-all duration-300 last:rounded-t-[4px]"
                      />
                    ) : null;
                  })}
                </div>
                {hover === idx && peak > 0 && (
                  <div
                    role="tooltip"
                    className={cn(
                      "pointer-events-none absolute bottom-full z-20 mb-1.5 w-max min-w-36 rounded-lg border border-line bg-surface-raised px-3 py-2 text-[11.5px] shadow-menu animate-scale-in",
                      idx > buckets.length / 2 ? "right-0" : "left-0"
                    )}
                  >
                    <p className="mb-1 font-semibold text-ink">{bucket}</p>
                    {series.map((s) => (
                      <p
                        key={s.key}
                        className="flex items-center justify-between gap-4 text-ink-muted"
                      >
                        <span className="flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ background: s.color }}
                          />
                          {s.label}
                        </span>
                        <span className="font-mono-num font-medium text-ink">
                          {s.values[idx] ?? 0}
                        </span>
                      </p>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="ml-9 mt-2 flex gap-2 px-2">
        {buckets.map((b) => (
          <span
            key={b}
            className="flex-1 text-center truncate text-[11px] font-medium text-ink-muted"
          >
            {b}
          </span>
        ))}
      </div>
    </div>
  );
}

export function Sparkline({
  values,
  color = "#1D5AE6",
}: {
  values: number[];
  color?: string;
}) {
  if (values.length < 2 || Math.max(...values) === 0) {
    return <div className="h-7 w-20 border-b border-line" aria-hidden />;
  }
  const max = Math.max(...values);
  const points = values
    .map(
      (val, i) =>
        `${(i / (values.length - 1)) * 100},${26 - (val / max) * 22}`
    )
    .join(" ");
  return (
    <svg
      viewBox="0 0 100 28"
      className="h-7 w-20 shrink-0"
      preserveAspectRatio="none"
      aria-hidden
    >
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function HorizontalBreakdown({
  items,
}: {
  items: { key: string; label: string; count: number; color: string }[];
}) {
  const total = Math.max(
    1,
    items.reduce((acc, item) => acc + item.count, 0)
  );
  return (
    <div className="space-y-3">
      {/* Stacked horizontal summary bar */}
      <div className="h-3 w-full rounded-full bg-surface-muted overflow-hidden flex">
        {items.map((item) =>
          item.count > 0 ? (
            <div
              key={item.key}
              style={{
                width: `${(item.count / total) * 100}%`,
                background: item.color,
              }}
              className="h-full transition-all duration-300"
              title={`${item.label}: ${item.count}`}
            />
          ) : null
        )}
      </div>
      {/* Clean tabular rows */}
      <div className="divide-y divide-line">
        {items.map((item) => {
          const pct = Math.round((item.count / total) * 100);
          return (
            <div
              key={item.key}
              className="py-2 flex items-center justify-between text-[12.5px]"
            >
              <span className="flex items-center gap-2 text-ink-muted">
                <span
                  className="h-2.5 w-2.5 rounded-[3px] shrink-0"
                  style={{ background: item.color }}
                />
                <span className="text-ink font-medium">{item.label}</span>
              </span>
              <span className="font-mono-num text-ink">
                <span className="font-semibold">{item.count}</span>{" "}
                <span className="text-ink-subtle text-[11px]">({pct}%)</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
