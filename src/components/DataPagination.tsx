import { ChevronLeft, ChevronRight } from "lucide-react";
import { cx, formatNumber } from "../lib/format";

function buildPageItems(current: number, count: number): Array<number | "ellipsis"> {
  if (count <= 7) return Array.from({ length: count }, (_, index) => index + 1);
  const candidates = new Set<number>([1, count, current - 1, current, current + 1]);
  const sorted = [...candidates]
    .filter((page) => page >= 1 && page <= count)
    .sort((a, b) => a - b);
  const items: Array<number | "ellipsis"> = [];
  let previous = 0;
  for (const page of sorted) {
    if (page - previous > 1) items.push("ellipsis");
    items.push(page);
    previous = page;
  }
  return items;
}

export function DataPagination({
  page,
  total,
  pageSize,
  onPageChange,
  itemLabel = "élément(s)",
  footerNote,
  compact = false,
}: {
  page: number;
  total: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  itemLabel?: string;
  footerNote?: string;
  compact?: boolean;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), pages);
  const from = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const to = Math.min(safePage * pageSize, total);
  const items = buildPageItems(safePage, pages);

  return (
    <div
      className={cx(
        "flex flex-col gap-3 border-t border-ink-100 px-4 py-3 text-[10.5px] text-ink-400 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:items-center",
        compact && "py-2.5",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="whitespace-nowrap">
          Affichage de{" "}
          <strong className="font-semibold text-ink-700">{formatNumber(from)}</strong> à{" "}
          <strong className="font-semibold text-ink-700">{formatNumber(to)}</strong> sur{" "}
          <strong className="font-semibold text-ink-700">{formatNumber(total)}</strong>{" "}
          {itemLabel} · Page {safePage} sur {pages}
        </span>
      </div>

      <div className="flex items-center justify-center gap-1">
        <button
          type="button"
          onClick={() => onPageChange(safePage - 1)}
          disabled={safePage <= 1}
          aria-label="Page précédente"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-ink-200 bg-surface text-ink-500 transition hover:border-ink-300 hover:text-ink-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeft size={14} />
        </button>
        {items.map((item, index) =>
          item === "ellipsis" ? (
            <span key={`ellipsis-${index}`} className="px-1 text-ink-400">
              …
            </span>
          ) : (
            <button
              key={item}
              type="button"
              onClick={() => onPageChange(item)}
              aria-label={`Page ${item}`}
              aria-current={item === safePage ? "page" : undefined}
              className={cx(
                "flex h-7 min-w-[28px] items-center justify-center rounded-lg px-2 text-[10.5px] font-semibold transition",
                item === safePage
                  ? "border border-white/15 bg-white/10 text-white"
                  : "text-ink-500 hover:bg-white/5 hover:text-ink-200",
              )}
            >
              {item}
            </button>
          ),
        )}
        <button
          type="button"
          onClick={() => onPageChange(safePage + 1)}
          disabled={safePage >= pages}
          aria-label="Page suivante"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-ink-200 bg-surface text-ink-500 transition hover:border-ink-300 hover:text-ink-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronRight size={14} />
        </button>
      </div>

      <div className="flex items-center gap-1.5 whitespace-nowrap lg:justify-end">
        {footerNote ? (
          <>
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
            <span className="truncate">{footerNote}</span>
          </>
        ) : null}
      </div>
    </div>
  );
}
