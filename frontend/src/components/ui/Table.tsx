import { ArrowDown, ArrowUp, ArrowUpDown, Filter } from "lucide-react";
import { cn } from "../../lib/utils";

export type SortDirection = "asc" | "desc" | null;

export interface HeaderFilterOption {
  value: string;
  label: string;
}

export function TableFrame({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "bg-surface border border-line rounded-xl overflow-hidden flex flex-col",
        className
      )}
    >
      {children}
    </div>
  );
}

/**
 * Scrollable viewport wrapper so sticky `<thead>` headings remain fixed at the top
 * while scrolling long clinical schedules, patient rosters, or audit logs.
 */
export function TableScrollArea({
  maxHeightClass = "max-h-[calc(100dvh-290px)]",
  className,
  children,
}: {
  maxHeightClass?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("overflow-auto relative", maxHeightClass, className)}>
      {children}
    </div>
  );
}

export function Table({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <table className={cn("w-full text-[13.5px] border-collapse", className)}>
      {children}
    </table>
  );
}

export interface ThProps {
  numeric?: boolean;
  sortable?: boolean;
  sortDir?: SortDirection;
  onSort?: () => void;
  filterOptions?: HeaderFilterOption[];
  filterValue?: string;
  onFilterChange?: (value: string) => void;
  filterLabel?: string;
  className?: string;
  children?: React.ReactNode;
}

export function Th({
  numeric = false,
  sortable = false,
  sortDir = null,
  onSort,
  filterOptions,
  filterValue = "",
  onFilterChange,
  filterLabel,
  className,
  children,
}: ThProps) {
  const plainTitle =
    filterLabel || (typeof children === "string" ? children : "Column");

  return (
    <th
      scope="col"
      className={cn(
        "sticky top-0 z-10 bg-surface-muted px-4 py-2.5 text-[12px] font-medium text-ink-muted whitespace-nowrap shadow-[inset_0_-1px_0_0_var(--line)] select-none",
        numeric ? "text-right" : "text-left",
        className
      )}
    >
      <div
        className={cn(
          "inline-flex items-center gap-1.5",
          numeric && "justify-end w-full"
        )}
      >
        {sortable && onSort ? (
          <button
            type="button"
            onClick={onSort}
            className="inline-flex items-center gap-1 hover:text-ink transition-colors cursor-pointer font-medium"
          >
            <span>{children}</span>
            {sortDir === "asc" ? (
              <ArrowUp className="w-3.5 h-3.5 text-primary shrink-0" />
            ) : sortDir === "desc" ? (
              <ArrowDown className="w-3.5 h-3.5 text-primary shrink-0" />
            ) : (
              <ArrowUpDown className="w-3 h-3 text-ink-subtle opacity-70 shrink-0" />
            )}
          </button>
        ) : (
          <span>{children}</span>
        )}

        {filterOptions && onFilterChange && (
          <label
            className={cn(
              "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] transition-colors cursor-pointer",
              filterValue
                ? "border-primary/40 bg-status-info-soft text-primary font-semibold"
                : "border-line bg-surface/80 text-ink-subtle hover:text-ink"
            )}
          >
            <Filter className="w-2.5 h-2.5 shrink-0" />
            <select
              aria-label={`Filter ${plainTitle}`}
              value={filterValue}
              onChange={(e) => onFilterChange(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              className="bg-transparent focus:outline-none cursor-pointer max-w-[92px] truncate"
            >
              <option value="">All</option>
              {filterOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </th>
  );
}

export function Td({
  numeric = false,
  mono = false,
  className,
  children,
  onClick,
}: {
  numeric?: boolean;
  mono?: boolean;
  className?: string;
  children?: React.ReactNode;
  onClick?: (e: React.MouseEvent<HTMLTableCellElement>) => void;
}) {
  return (
    <td
      onClick={onClick}
      className={cn(
        "px-4 py-3 border-t border-line text-ink",
        numeric && "text-right font-mono-num",
        mono && "font-mono-num text-[12.5px]",
        className
      )}
    >
      {children}
    </td>
  );
}

export function Tr({
  className,
  onClick,
  children,
}: {
  className?: string;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <tr
      onClick={onClick}
      className={cn(
        "transition-colors duration-150",
        onClick && "cursor-pointer hover:bg-surface-muted/70",
        className
      )}
    >
      {children}
    </tr>
  );
}

export function TableFooter({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 px-4 py-2.5 border-t border-line bg-surface text-[12.5px] text-ink-muted shrink-0",
        className
      )}
    >
      {children}
    </div>
  );
}
