"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Shows `table` (a wide grid: marks matrix, planner…) only while its natural
 * width fits the container, and `cards` (a narrow-screen layout of the same
 * data) otherwise — so nothing ever scrolls sideways, at any screen size.
 * Re-measured on resize and when the table's content changes. Before
 * hydration, CSS shows the cards below xl and the table from xl up. Print
 * always gets the table. Styles: `[data-fit-switch]` in globals.css.
 */
export function FitSwitch({ table, cards, className }: { table: React.ReactNode; cards: React.ReactNode; className?: string }) {
  const ref = React.useRef<HTMLDivElement>(null);

  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const tableBox = el.querySelector<HTMLElement>(":scope > [data-fit-table]");
    if (!tableBox) return;
    const measure = () => {
      // Lay the table out, read its natural width, decide — all before paint.
      el.dataset.fit = "true";
      const inner = tableBox.firstElementChild as HTMLElement | null;
      const fits = !inner || inner.scrollWidth <= tableBox.clientWidth + 1;
      el.dataset.fit = String(fits);
    };
    measure();
    // Web fonts change text widths; decide again once they've loaded.
    let live = true;
    document.fonts?.ready.then(() => live && measure());
    let lastWidth = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === lastWidth) return;
      lastWidth = el.clientWidth;
      measure();
    });
    ro.observe(el);
    const mo = new MutationObserver(measure);
    mo.observe(tableBox, { childList: true, subtree: true, characterData: true });
    return () => {
      live = false;
      ro.disconnect();
      mo.disconnect();
    };
  }, []);

  return (
    <div ref={ref} data-fit-switch="" className={cn("min-w-0", className)}>
      <div data-fit-table="">{table}</div>
      <div data-fit-cards="">{cards}</div>
    </div>
  );
}
