import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** Page numbers with ellipses: 1 … 4 5 6 … 12 */
function pageWindow(page: number, totalPages: number): (number | "gap")[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const pages = new Set([1, totalPages, page - 1, page, page + 1]);
  const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  const out: (number | "gap")[] = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) out.push("gap");
    out.push(sorted[i]);
  }
  return out;
}

const itemBase =
  "inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-lg px-2 text-[0.8125rem] font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/30 outline-none";

export function PaginationBar({
  page,
  totalPages,
  totalItems,
  pageSize,
  buildHref,
  className,
}: {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  buildHref: (page: number) => string;
  className?: string;
}) {
  const start = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, totalItems);

  return (
    <nav
      aria-label="Pagination"
      className={cn("mt-4 flex flex-col items-center justify-between gap-3 sm:flex-row print:hidden", className)}
    >
      <p className="text-[0.8125rem] text-muted-foreground">
        {totalPages <= 1 ? (
          <>
            <span className="font-medium text-foreground tabular-nums">{totalItems}</span> result{totalItems === 1 ? "" : "s"}
          </>
        ) : (
          <>
            Showing{" "}
            <span className="font-medium text-foreground tabular-nums">
              {start}–{end}
            </span>{" "}
            of <span className="font-medium text-foreground tabular-nums">{totalItems}</span>
          </>
        )}
      </p>
      {totalPages > 1 ? (
        <div className="flex max-w-full flex-wrap items-center justify-center gap-1">
          <Link
            href={buildHref(Math.max(1, page - 1))}
            aria-disabled={page <= 1}
            aria-label="Previous page"
            className={cn(itemBase, "pr-2.5 text-muted-foreground hover:bg-accent hover:text-foreground", page <= 1 && "pointer-events-none opacity-40")}
          >
            <ChevronLeft className="size-4" /> <span className="hidden sm:inline">Prev</span>
          </Link>
          {pageWindow(page, totalPages).map((p, i) =>
            p === "gap" ? (
              <span key={`gap-${i}`} className="px-1 text-subtle-foreground" aria-hidden>
                …
              </span>
            ) : (
              <Link
                key={p}
                href={buildHref(p)}
                aria-current={p === page ? "page" : undefined}
                className={cn(
                  itemBase,
                  "tabular-nums",
                  p === page
                    ? "border bg-card text-foreground shadow-card"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground"
                )}
              >
                {p}
              </Link>
            )
          )}
          <Link
            href={buildHref(Math.min(totalPages, page + 1))}
            aria-disabled={page >= totalPages}
            aria-label="Next page"
            className={cn(itemBase, "pl-2.5 text-muted-foreground hover:bg-accent hover:text-foreground", page >= totalPages && "pointer-events-none opacity-40")}
          >
            <span className="hidden sm:inline">Next</span> <ChevronRight className="size-4" />
          </Link>
        </div>
      ) : null}
    </nav>
  );
}
