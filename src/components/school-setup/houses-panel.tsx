"use client";

import { useState } from "react";
import { Check, Flag, Pencil, Plus, Trash2 } from "lucide-react";
import { createHouse, deleteHouse, updateHouse } from "@/actions/academic-structure";
import { Panel } from "@/components/shared/panel";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmDelete, EditDialog, Field, Meta, RowMenu, plural } from "./setup-ui";
import { cn } from "@/lib/utils";

type House = { id: string; name: string; color: string; studentCount: number };
type Draft = { id?: string; name: string; color: string };

// House colours are the school's own data (Red/Blue/Green/Yellow houses are
// common), not UI accents — so the picker offers the usual set plus custom.
const PRESET_COLORS = ["#ef4444", "#3b82f6", "#22c55e", "#eab308", "#a855f7", "#f97316", "#14b8a6", "#ec4899"];

export function HousesPanel({ houses, canManage }: { houses: House[]; canManage: boolean }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<House | null>(null);

  const unused = PRESET_COLORS.find((c) => !houses.some((h) => h.color.toLowerCase() === c)) ?? PRESET_COLORS[0];
  const addButton = canManage ? (
    <Button size="sm" onClick={() => setDraft({ name: "", color: unused })}>
      <Plus /> Add house
    </Button>
  ) : null;

  return (
    <Panel
      title="Houses"
      description="Optional groupings for sports days and inter-house events."
      action={houses.length ? addButton : null}
    >
      {houses.length === 0 ? (
        <EmptyState icon={Flag} title="No houses yet" description="Skip this if your school doesn't use houses." action={addButton} bordered={false} />
      ) : (
        <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          {houses.map((h) => (
            <li key={h.id} className="flex items-center gap-3 overflow-hidden rounded-lg border bg-surface/60 py-2.5 pr-1.5 pl-3">
              <span aria-hidden className="h-8 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: h.color }} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{h.name}</p>
                <Meta items={[plural(h.studentCount, "student")]} />
              </div>
              {canManage ? (
                <RowMenu
                  label={h.name}
                  actions={[
                    { label: "Edit", icon: Pencil, onSelect: () => setDraft({ id: h.id, name: h.name, color: h.color }) },
                    "separator",
                    { label: "Delete", icon: Trash2, destructive: true, onSelect: () => setDeleting(h) },
                  ]}
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <EditDialog
        open={!!draft}
        onOpenChange={(o) => !o && setDraft(null)}
        title={draft?.id ? "Edit house" : "Add house"}
        submitLabel={draft?.id ? "Save" : "Add house"}
        onSubmit={() => {
          if (!draft?.name.trim()) return null;
          const input = { name: draft.name.trim(), color: draft.color };
          return draft.id ? updateHouse(draft.id, input) : createHouse(input);
        }}
      >
        {draft ? (
          <div className="space-y-4">
            <Field label="Name" htmlFor="house-name">
              <Input id="house-name" placeholder="e.g. Tagore House" value={draft.name} autoFocus onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </Field>
            <div className="space-y-2">
              <p className="text-sm font-medium">Colour</p>
              <div role="radiogroup" aria-label="House colour" className="flex flex-wrap items-center gap-2">
                {PRESET_COLORS.map((c) => {
                  const on = draft.color.toLowerCase() === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      aria-label={c}
                      onClick={() => setDraft({ ...draft, color: c })}
                      className={cn(
                        "flex size-8 items-center justify-center rounded-full ring-offset-2 ring-offset-popover outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-ring",
                        on && "ring-2 ring-foreground"
                      )}
                      style={{ backgroundColor: c }}
                    >
                      {on ? <Check className="size-4 text-white drop-shadow" strokeWidth={3} /> : null}
                    </button>
                  );
                })}
                <label className="relative flex size-8 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-dashed border-border-strong text-muted-foreground hover:text-foreground" title="Custom colour">
                  <Plus className="size-3.5" />
                  <input
                    type="color"
                    aria-label="Custom colour"
                    value={draft.color}
                    onChange={(e) => setDraft({ ...draft, color: e.target.value })}
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                </label>
              </div>
            </div>
          </div>
        ) : null}
      </EditDialog>

      <ConfirmDelete
        target={deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.name ?? "house"}?`}
        description={deleting?.studentCount ? `${plural(deleting.studentCount, "student")} will stay, just without a house.` : "No students are in this house."}
        action={() => deleteHouse(deleting!.id)}
      />
    </Panel>
  );
}
