"use client"

import * as React from "react"
import { cn } from "cn"

/**
 * Drives the "stacked" layout (the `table-stack` utility in globals.css):
 *
 * - Copies each column's header text onto its body/footer cells as
 *   `data-label`, so a stacked row can show "LABEL  value" pairs. Honours
 *   colSpan, and never overwrites a label the caller set explicitly. Marks
 *   rows ending in icon-only actions with `data-stack-icon-actions`.
 * - Sets `data-stacked` on the container: "true" whenever the table's natural
 *   width doesn't fit, so it never scrolls sideways at any screen size.
 *   Until this runs (server render), CSS stacks any table narrower than 40rem.
 *
 * Re-runs when the container is resized or rows change.
 */
function useStackedTable(ref: React.RefObject<HTMLDivElement | null>, enabled: boolean) {
  React.useLayoutEffect(() => {
    const container = ref.current
    if (!enabled || !container) return

    const label = (table: HTMLTableElement) => {
      const headRow = table.tHead?.rows[table.tHead.rows.length - 1]
      const labels: string[] = []
      if (headRow) {
        for (const th of Array.from(headRow.cells)) {
          const text = (th.getAttribute("aria-label") ?? th.textContent ?? "").trim()
          for (let i = 0; i < th.colSpan; i++) labels.push(text)
        }
      }
      const rows = [...Array.from(table.tBodies).flatMap((b) => Array.from(b.rows)), ...Array.from(table.tFoot?.rows ?? [])]
      for (const row of rows) {
        let col = 0
        for (const cell of Array.from(row.cells)) {
          const auto = !cell.hasAttribute("data-label") || cell.hasAttribute("data-label-auto")
          // A cell spanning the whole row (empty states, section breaks) has no single column.
          const text = cell.colSpan > 1 && cell.colSpan >= labels.length ? "" : labels[col] ?? ""
          if (auto) {
            cell.setAttribute("data-label", text)
            cell.setAttribute("data-label-auto", "")
          }
          col += cell.colSpan
        }
        // Icon-only row actions (edit, delete) can sit beside the stacked card's title.
        const last = row.cells[row.cells.length - 1]
        const iconActions =
          row.cells.length > 1 &&
          last.getAttribute("data-label") === "" &&
          !last.querySelector('button:not([data-size^="icon"]), a:not([data-size^="icon"])')
        row.toggleAttribute("data-stack-icon-actions", iconActions)
      }
    }

    // Lay the table out as a grid, read its natural width, then decide — all
    // before the browser paints, so the grid never flashes on screen.
    const measure = () => {
      const table = container.querySelector<HTMLTableElement>(":scope > table")
      if (!table) return
      container.dataset.stacked = "false"
      // scrollWidth also catches content spilling out of a fixed-width cell.
      const overflows = Math.max(table.offsetWidth, container.scrollWidth) > container.clientWidth + 1
      container.dataset.stacked = String(overflows)
    }

    const update = () => {
      const table = container.querySelector<HTMLTableElement>(":scope > table")
      if (!table) return
      label(table)
      measure()
    }
    update()
    // Web fonts change text widths; decide again once they've loaded.
    let live = true
    document.fonts?.ready.then(() => live && measure())

    const mo = new MutationObserver(update)
    mo.observe(container, { childList: true, subtree: true, characterData: true })
    // Only width matters; stacking changes the height, which must not re-trigger.
    let lastWidth = container.clientWidth
    const ro = new ResizeObserver(() => {
      if (container.clientWidth === lastWidth) return
      lastWidth = container.clientWidth
      measure()
    })
    ro.observe(container)
    return () => {
      live = false
      mo.disconnect()
      ro.disconnect()
    }
  }, [ref, enabled])
}

function Table({
  className,
  mobile = "stack",
  ...props
}: React.ComponentProps<"table"> & {
  /**
   * When the columns don't fit their container: "stack" (default) turns
   * every row into a card of label/value pairs so nothing scrolls sideways;
   * "scroll" keeps the grid and lets it scroll inside its container (use
   * only when the caller renders a dedicated narrow-screen view instead).
   */
  mobile?: "stack" | "scroll"
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  useStackedTable(ref, mobile === "stack")
  return (
    <div
      ref={ref}
      data-slot="table-container"
      className={cn(
        "relative w-full overflow-x-auto",
        mobile === "stack" && "@container data-[stacked=true]:table-stack not-data-stacked:@max-[40rem]:table-stack"
      )}
    >
      <table
        data-slot="table"
        className={cn("w-full caption-bottom text-sm", className)}
        {...props}
      />
    </div>
  )
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn("bg-muted/30 [&_tr]:border-b [&_tr]:hover:bg-transparent [&_tr>:first-child]:shadow-none!", className)}
      {...props}
    />
  )
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  )
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        "border-t bg-surface font-medium [&>tr]:last:border-b-0",
        className
      )}
      {...props}
    />
  )
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "row-fx border-b border-border hover:bg-accent/35 has-aria-expanded:bg-accent/35 data-[state=selected]:bg-primary/6",
        className
      )}
      {...props}
    />
  )
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "h-10 px-4 text-left align-middle text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-5 last:pr-5 [&:has([role=checkbox])]:pr-0",
        className
      )}
      {...props}
    />
  )
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "px-4 py-2.5 align-middle whitespace-nowrap first:pl-5 last:pr-5 [&:has([role=checkbox])]:pr-0",
        className
      )}
      {...props}
    />
  )
}

function TableCaption({
  className,
  ...props
}: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
