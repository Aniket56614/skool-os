"use client";

import { createContext, useContext, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Megaphone, X } from "lucide-react";
import type { SchoolPlan } from "@prisma/client";
import { bulkUpdateSchools, undoBulkUpdate, type BulkSchoolAction } from "@/actions/platform-schools";
import { PLAN_LABELS, SCHOOL_PLANS } from "@/lib/plans";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AnnouncementForm } from "@/components/platform/announcement-form";
import { cn } from "@/lib/utils";

type Selection = { selected: Set<string>; toggle: (id: string) => void; setAll: (on: boolean) => void; ids: string[] };

const SelectionContext = createContext<Selection | null>(null);

function useSelection() {
  const ctx = useContext(SelectionContext);
  if (!ctx) throw new Error("Bulk selection components must be inside <BulkSelection>.");
  return ctx;
}

/** Holds which schools on the list are ticked. `ids` are the schools shown, in order. */
export function BulkSelection({ ids, children }: { ids: string[]; children: React.ReactNode }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const value = useMemo<Selection>(
    () => ({
      ids,
      // Only ever keep schools that are still on the list (filters change it).
      selected: new Set([...selected].filter((id) => ids.includes(id))),
      toggle: (id) =>
        setSelected((s) => {
          const next = new Set(s);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        }),
      setAll: (on) => setSelected(on ? new Set(ids) : new Set()),
    }),
    [ids, selected]
  );
  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>;
}

export function BulkCheckbox({ id, label }: { id: string; label: string }) {
  const { selected, toggle } = useSelection();
  return (
    <input
      type="checkbox"
      className="size-4 shrink-0 cursor-pointer accent-primary"
      checked={selected.has(id)}
      onChange={() => toggle(id)}
      aria-label={`Select ${label}`}
    />
  );
}

export function SelectAllCheckbox() {
  const { selected, ids, setAll } = useSelection();
  const all = ids.length > 0 && selected.size === ids.length;
  return (
    <label className="flex cursor-pointer items-center gap-2 text-[0.8125rem] font-medium text-muted-foreground">
      <input
        type="checkbox"
        className="size-4 accent-primary"
        checked={all}
        ref={(el) => {
          if (el) el.indeterminate = selected.size > 0 && !all;
        }}
        onChange={() => setAll(!all)}
      />
      Select all
    </label>
  );
}

const SELECT_CLASS =
  "h-8 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

type ActionKind = "extend" | "endDate" | "plan" | "moduleOn" | "moduleOff" | "addTag" | "removeTag";

/**
 * The bar that appears while schools are ticked: pick an action, fill in its
 * one value, apply. Plan and module actions need the plans permission; the
 * announcement needs the announce permission.
 */
export function BulkBar({
  canPlans,
  canAnnounce,
  modules,
  tags,
}: {
  canPlans: boolean;
  canAnnounce: boolean;
  modules: { key: string; label: string }[];
  tags: string[];
}) {
  const { selected, setAll } = useSelection();
  const [kind, setKind] = useState<ActionKind>(canPlans ? "extend" : "addTag");
  const [days, setDays] = useState("30");
  const [date, setDate] = useState("");
  const [plan, setPlan] = useState<SchoolPlan>("STANDARD");
  const [module, setModule] = useState(modules[0]?.key ?? "");
  const [tag, setTag] = useState("");
  const [announcing, setAnnouncing] = useState(false);
  const [isPending, startTransition] = useTransition();

  if (selected.size === 0) return null;
  const ids = [...selected];

  function action(): BulkSchoolAction | string {
    switch (kind) {
      case "extend":
        return Number(days) > 0 ? { kind: "extend", days: Number(days) } : "Enter how many days.";
      case "endDate":
        return date ? { kind: "endDate", date } : "Pick an end date.";
      case "plan":
        return { kind: "plan", plan };
      case "moduleOn":
      case "moduleOff":
        return { kind: "module", module, enabled: kind === "moduleOn" };
      case "addTag":
      case "removeTag":
        return tag.trim() ? { kind, tag: tag.trim().toLowerCase() } : "Enter a tag.";
    }
  }

  function apply() {
    const a = action();
    if (typeof a === "string") return void toast.error(a);
    startTransition(async () => {
      const result = await bulkUpdateSchools(ids, a);
      if (result.error) return void toast.error(result.error);
      const undo = result.undo;
      toast.success(result.success, {
        duration: 10_000,
        action: undo
          ? {
              label: "Undo",
              onClick: async () => {
                const r = await undoBulkUpdate(undo);
                if (r.error) toast.error(r.error);
                else toast.success(r.success);
              },
            }
          : undefined,
      });
      setAll(false);
    });
  }

  return (
    <div className="sticky bottom-3 z-30 mx-auto w-full max-w-4xl">
      <div className="surface flex flex-col gap-2.5 border-primary/30 p-3 shadow-lg sm:flex-row sm:flex-wrap sm:items-center">
        <div className="flex items-center justify-between gap-2 sm:justify-start">
          <span className="text-sm font-medium tabular-nums">{selected.size} selected</span>
          <button type="button" onClick={() => setAll(false)} className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Clear selection">
            <X className="size-4" />
          </button>
        </div>
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <select aria-label="Bulk action" className={SELECT_CLASS} value={kind} onChange={(e) => setKind(e.target.value as ActionKind)}>
            {canPlans ? (
              <>
                <option value="extend">Extend plan by…</option>
                <option value="endDate">Set plan end date…</option>
                <option value="plan">Change plan to…</option>
                <option value="moduleOn">Switch module on…</option>
                <option value="moduleOff">Switch module off…</option>
              </>
            ) : null}
            <option value="addTag">Add tag…</option>
            <option value="removeTag">Remove tag…</option>
          </select>
          {kind === "extend" ? (
            <span className="flex items-center gap-1.5 text-sm">
              <Input type="number" min={1} max={3660} className="h-8 w-20" value={days} onChange={(e) => setDays(e.target.value)} aria-label="Days" />
              days
            </span>
          ) : kind === "endDate" ? (
            <Input type="date" className="h-8 w-40" value={date} onChange={(e) => setDate(e.target.value)} aria-label="End date" />
          ) : kind === "plan" ? (
            <select aria-label="Plan" className={SELECT_CLASS} value={plan} onChange={(e) => setPlan(e.target.value as SchoolPlan)}>
              {SCHOOL_PLANS.map((p) => (
                <option key={p} value={p}>
                  {PLAN_LABELS[p]}
                </option>
              ))}
            </select>
          ) : kind === "moduleOn" || kind === "moduleOff" ? (
            <select aria-label="Module" className={SELECT_CLASS} value={module} onChange={(e) => setModule(e.target.value)}>
              {modules.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
            </select>
          ) : (
            <>
              <Input list="bulk-tags" className="h-8 w-36" value={tag} onChange={(e) => setTag(e.target.value)} placeholder="tag" aria-label="Tag" />
              <datalist id="bulk-tags">
                {tags.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </>
          )}
          <Button size="sm" loading={isPending} onClick={apply}>
            Apply
          </Button>
        </div>
        {canAnnounce ? (
          <Button size="sm" variant="outline" className={cn("sm:ml-auto")} onClick={() => setAnnouncing(true)}>
            <Megaphone /> Announce
          </Button>
        ) : null}
      </div>

      <Dialog open={announcing} onOpenChange={setAnnouncing}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Announce to {selected.size} school{selected.size === 1 ? "" : "s"}</DialogTitle>
            <DialogDescription>It arrives in their notifications, and is listed on the Announcements page.</DialogDescription>
          </DialogHeader>
          <AnnouncementForm schoolIds={ids} onSent={() => setAnnouncing(false)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
