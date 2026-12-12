"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * How captured elements are laid out on paper:
 * - "card": one CR80 (85.6 × 54 mm) page per element, for a print shop or a single card.
 * - "cards": ten cards to an A4 sheet (2 × 5), matching the browser print layout.
 * - "page": one A4 page per element, scaled to fit inside the margins.
 */
export type PdfLayout = "card" | "cards" | "page";

const CARD = { w: 85.6, h: 54 };
const A4 = { w: 210, h: 297 };
const SHEET_GAP = 3;
const PAGE_MARGIN = 6;

/**
 * Snapshots the matched elements exactly as they render on screen and saves
 * them as a PDF. Everything runs in the browser, so what downloads is what the
 * preview shows.
 */
export async function downloadPdf(selector: string, fileName: string, layout: PdfLayout) {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(selector));
  if (nodes.length === 0) throw new Error("Nothing to download");

  const [{ toPng, getFontEmbedCSS }, { jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);
  await document.fonts.ready;
  // Fonts are embedded once and reused, instead of being re-fetched per element.
  const fontEmbedCSS = await getFontEmbedCSS(nodes[0]);
  const capture = (node: HTMLElement) => toPng(node, { pixelRatio: layout === "page" ? 2 : 3, cacheBust: true, fontEmbedCSS });

  const pdf =
    layout === "card"
      ? new jsPDF({ unit: "mm", format: [CARD.w, CARD.h], orientation: "landscape", compress: true })
      : new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });

  if (layout === "cards") {
    const cols = 2;
    const rows = 5;
    const left = (A4.w - (cols * CARD.w + (cols - 1) * SHEET_GAP)) / 2;
    const top = (A4.h - (rows * CARD.h + (rows - 1) * SHEET_GAP)) / 2;
    for (let i = 0; i < nodes.length; i++) {
      const slot = i % (cols * rows);
      if (i > 0 && slot === 0) pdf.addPage();
      const x = left + (slot % cols) * (CARD.w + SHEET_GAP);
      const y = top + Math.floor(slot / cols) * (CARD.h + SHEET_GAP);
      pdf.addImage(await capture(nodes[i]), "PNG", x, y, CARD.w, CARD.h, undefined, "FAST");
    }
  } else {
    for (let i = 0; i < nodes.length; i++) {
      if (i > 0) pdf.addPage();
      const img = await capture(nodes[i]);
      if (layout === "card") {
        pdf.addImage(img, "PNG", 0, 0, CARD.w, CARD.h, undefined, "FAST");
      } else {
        const ratio = nodes[i].offsetHeight / nodes[i].offsetWidth;
        const maxW = A4.w - 2 * PAGE_MARGIN;
        const maxH = A4.h - 2 * PAGE_MARGIN;
        const w = Math.min(maxW, maxH / ratio);
        const h = w * ratio;
        pdf.addImage(img, "PNG", (A4.w - w) / 2, (A4.h - h) / 2, w, h, undefined, "FAST");
      }
    }
  }

  pdf.save(fileName.endsWith(".pdf") ? fileName : `${fileName}.pdf`);
}

export function DownloadPdfButton({
  selector,
  fileName,
  layout,
  label = "Download PDF",
  iconOnly = false,
  autoStart = false,
  variant = "outline",
  className,
}: {
  selector: string;
  fileName: string;
  layout: PdfLayout;
  label?: string;
  /** Show only the icon (the label stays as the accessible name and tooltip). */
  iconOnly?: boolean;
  /** Start the download once on mount, e.g. when arriving from a "Download" link. */
  autoStart?: boolean;
  variant?: "outline" | "secondary" | "ghost" | "default";
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  async function run() {
    if (busy) return;
    setBusy(true);
    const count = document.querySelectorAll(selector).length;
    const id = toast.loading(count > 1 ? `Preparing ${count} pages…` : "Preparing PDF…");
    try {
      await downloadPdf(selector, fileName, layout);
      toast.success("PDF downloaded", { id });
    } catch (err) {
      console.error(err);
      toast.error("Couldn't create the PDF. Try Print → Save as PDF instead.", { id });
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!autoStart || started.current) return;
    started.current = true;
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on mount
  }, [autoStart]);

  const Icon = busy ? Loader2 : Download;
  return (
    <Button
      type="button"
      variant={variant}
      size={iconOnly ? "icon" : "sm"}
      onClick={run}
      disabled={busy}
      aria-label={label}
      title={label}
      className={cn("print:hidden", className)}
    >
      <Icon className={cn("h-4 w-4", busy && "animate-spin")} />
      {iconOnly ? null : label}
    </Button>
  );
}
