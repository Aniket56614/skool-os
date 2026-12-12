"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { PromotionOutcome } from "@prisma/client";
import { promoteStudents } from "@/actions/promotions";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type PromotionRow = {
  studentId: string;
  name: string;
  rollNumber: string | null;
  admissionNumber: string;
  suggested: PromotionOutcome;
  /** Why we suggest it, e.g. "62% · passed" or "results incomplete". */
  why: string;
};

const SELECT_CLASS =
  "h-9 w-full min-w-0 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

const LABELS: Record<PromotionOutcome, string> = { PROMOTED: "Promote", DETAINED: "Detain (repeat class)", GRADUATED: "Graduated (passed out)", LEFT: "Left the school" };

/**
 * Review a section before moving it: each student's suggested outcome comes
 * from final results; anything can be changed per student, and the target
 * section is set once for the section (or per student).
 */
export function PromotionTable({
  fromYearId,
  toYearId,
  rows,
  isLastClass,
  nextSections,
  ownSections,
  defaultNextSection,
  currentSectionId,
  nextClassName,
}: {
  fromYearId: string;
  toYearId: string;
  rows: PromotionRow[];
  isLastClass: boolean;
  nextSections: { id: string; name: string }[];
  ownSections: { id: string; name: string }[];
  defaultNextSection: string | null;
  currentSectionId: string;
  nextClassName: string | null;
}) {
  const router = useRouter();
  const [outcome, setOutcome] = useState<Record<string, PromotionOutcome>>(() => Object.fromEntries(rows.map((r) => [r.studentId, r.suggested])));
  const [target, setTarget] = useState<Record<string, string>>({});
  const [bulkTarget, setBulkTarget] = useState(defaultNextSection ?? "");
  const [isPending, startTransition] = useTransition();
  const options: PromotionOutcome[] = isLastClass ? ["GRADUATED", "DETAINED", "LEFT"] : ["PROMOTED", "DETAINED", "LEFT"];

  const sectionFor = (id: string) => {
    const o = outcome[id];
    if (o === "PROMOTED") return target[id] ?? bulkTarget;
    if (o === "DETAINED") return target[id] ?? currentSectionId;
    return undefined;
  };
  const counts = rows.reduce<Record<string, number>>((acc, r) => ({ ...acc, [outcome[r.studentId]]: (acc[outcome[r.studentId]] ?? 0) + 1 }), {});

  function apply() {
    const missing = rows.find((r) => (outcome[r.studentId] === "PROMOTED" || outcome[r.studentId] === "DETAINED") && !sectionFor(r.studentId));
    if (missing) {
      toast.error(`Pick a section for ${missing.name}.`);
      return;
    }
    const summary = Object.entries(counts)
      .map(([k, n]) => `${n} ${LABELS[k as PromotionOutcome].toLowerCase()}`)
      .join(", ");
    if (!window.confirm(`Move ${rows.length} students into the new year? (${summary}). You can undo a student afterwards.`)) return;
    startTransition(async () => {
      const r = await promoteStudents({ fromYearId, toYearId, rows: rows.map((row) => ({ studentId: row.studentId, outcome: outcome[row.studentId], toSectionId: sectionFor(row.studentId) })) });
      if (r.error) toast.error(r.error);
      else {
        toast.success(r.success ?? "Done.");
        router.push(`/promotions?from=${fromYearId}&to=${toYearId}`);
      }
    });
  }

  return (
    <div>
      {!isLastClass ? (
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3 sm:px-5">
          <label htmlFor="bulk-target" className="text-sm text-muted-foreground">
            Promote into {nextClassName}
          </label>
          <select id="bulk-target" value={bulkTarget} onChange={(e) => setBulkTarget(e.target.value)} className={`${SELECT_CLASS} w-auto`}>
            {nextSections.length === 0 ? <option value="">No sections. Add one in School Setup</option> : null}
            {nextSections.map((s) => (
              <option key={s.id} value={s.id}>
                Section {s.name}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <p className="border-b px-4 py-3 text-sm text-muted-foreground sm:px-5">This is the last class, so passing students graduate.</p>
      )}
      <ul className="divide-y">
        {rows.map((r) => {
          const o = outcome[r.studentId];
          const choices = o === "PROMOTED" ? nextSections : o === "DETAINED" ? ownSections : [];
          return (
            <li key={r.studentId} className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_12rem_10rem] sm:items-center sm:gap-3 sm:px-5">
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">{r.name}</p>
                <p className={cn("text-xs", r.suggested === "DETAINED" ? "text-amber" : "text-subtle-foreground")}>
                  {r.rollNumber ? `Roll ${r.rollNumber} · ` : ""}
                  {r.admissionNumber} · {r.why}
                </p>
              </div>
              <select aria-label={`Outcome for ${r.name}`} value={o} onChange={(e) => setOutcome((v) => ({ ...v, [r.studentId]: e.target.value as PromotionOutcome }))} className={SELECT_CLASS}>
                {options.map((opt) => (
                  <option key={opt} value={opt}>
                    {LABELS[opt]}
                  </option>
                ))}
              </select>
              {choices.length ? (
                <select aria-label={`Section for ${r.name}`} value={sectionFor(r.studentId) ?? ""} onChange={(e) => setTarget((v) => ({ ...v, [r.studentId]: e.target.value }))} className={SELECT_CLASS}>
                  {choices.map((s) => (
                    <option key={s.id} value={s.id}>
                      Section {s.name}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-xs text-muted-foreground sm:text-right">{o === "GRADUATED" ? "Marked as graduated" : o === "LEFT" ? "Marked as left" : ""}</span>
              )}
            </li>
          );
        })}
      </ul>
      <div className="sticky bottom-[calc(var(--mobile-nav-h,0px)+0.5rem)] flex flex-wrap items-center justify-between gap-3 border-t bg-card px-4 py-3 sm:px-5">
        <p className="text-sm text-muted-foreground">
          {Object.entries(counts)
            .map(([k, n]) => `${n} ${LABELS[k as PromotionOutcome].split(" (")[0].toLowerCase()}`)
            .join(" · ")}
        </p>
        <Button onClick={apply} disabled={isPending || rows.length === 0}>
          {isPending ? "Moving…" : `Move ${rows.length} student${rows.length === 1 ? "" : "s"}`}
        </Button>
      </div>
    </div>
  );
}
