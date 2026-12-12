"use client";

import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

type AudienceType = "SCHOOL" | "TEACHERS" | "STAFF" | "PARENTS" | "STUDENTS";
type ClassOption = { id: string; name: string };

export const AUDIENCE_OPTIONS: { value: AudienceType; label: string }[] = [
  { value: "SCHOOL", label: "Entire school" },
  { value: "TEACHERS", label: "Teachers" },
  { value: "STAFF", label: "All staff" },
  { value: "PARENTS", label: "Parents" },
  { value: "STUDENTS", label: "Students" },
];

/** A pressable chip with a check — wraps onto new lines, never scrolls sideways. */
function ToggleChip({ selected, onToggle, children }: { selected: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onToggle}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring/40 pointer-coarse:h-10",
        selected
          ? "border-primary/50 bg-primary/12 text-foreground"
          : "border-border bg-muted/30 text-muted-foreground hover:border-border-strong hover:text-foreground"
      )}
    >
      <span
        aria-hidden
        className={cn(
          "flex size-4 items-center justify-center rounded-[5px] border transition-colors",
          selected ? "border-primary bg-primary text-primary-foreground" : "border-border-strong"
        )}
      >
        {selected ? <Check className="size-3" strokeWidth={3} /> : null}
      </span>
      {children}
    </button>
  );
}

export function AudiencePicker({
  audienceTypes,
  onAudienceTypesChange,
  classes,
  classIds,
  onClassIdsChange,
}: {
  audienceTypes: AudienceType[];
  onAudienceTypesChange: (value: AudienceType[]) => void;
  classes: ClassOption[];
  classIds: string[];
  onClassIdsChange: (value: string[]) => void;
}) {
  function toggleAudience(value: AudienceType) {
    onAudienceTypesChange(audienceTypes.includes(value) ? audienceTypes.filter((v) => v !== value) : [...audienceTypes, value]);
  }

  function toggleClass(id: string) {
    onClassIdsChange(classIds.includes(id) ? classIds.filter((v) => v !== id) : [...classIds, id]);
  }

  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="text-label mb-2.5">Groups</legend>
        <div className="flex flex-wrap gap-2">
          {AUDIENCE_OPTIONS.map((opt) => (
            <ToggleChip key={opt.value} selected={audienceTypes.includes(opt.value)} onToggle={() => toggleAudience(opt.value)}>
              {opt.label}
            </ToggleChip>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <div className="mb-2.5 flex items-center justify-between gap-3">
          <legend className="text-label">Specific classes</legend>
          {classes.length > 0 ? (
            <button
              type="button"
              onClick={() => onClassIdsChange(classIds.length === classes.length ? [] : classes.map((c) => c.id))}
              className="text-xs font-medium text-primary hover:underline"
            >
              {classIds.length === classes.length ? "Clear all" : "Select all"}
            </button>
          ) : null}
        </div>
        {classes.length === 0 ? (
          <p className="text-sm text-muted-foreground">No classes set up yet.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {classes.map((c) => (
              <ToggleChip key={c.id} selected={classIds.includes(c.id)} onToggle={() => toggleClass(c.id)}>
                {c.name}
              </ToggleChip>
            ))}
          </div>
        )}
      </fieldset>
    </div>
  );
}
