"use client";

import { useState } from "react";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

type Option = { id: string; label: string };
export type SubjectOption = Option;
export type StaffOption = Option & { subjectIds: string[] };

/** Teachers for a subject: those who have it in their subjects (set on the staff form). */
export function teachersFor(subjectId: string | undefined, staff: StaffOption[]) {
  if (!subjectId) return [];
  return staff.filter((s) => s.subjectIds.includes(subjectId));
}

/**
 * Teacher dropdown for a subject: that subject's teachers first, and a "Show other teachers"
 * switch that adds everyone else with their own subjects in brackets.
 */
export function TeacherPicker({
  id,
  subjectId,
  value,
  onChange,
  subjects,
  staff,
  placeholder = "Select teacher",
  compact = false,
}: {
  id?: string;
  subjectId: string | undefined;
  value: string;
  onChange: (staffId: string) => void;
  subjects: SubjectOption[];
  staff: StaffOption[];
  placeholder?: string;
  /** Hide the switch label text (for tight table rows). */
  compact?: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const subject = subjects.find((s) => s.id === subjectId);
  const matching = teachersFor(subjectId, staff);
  const others = staff.filter((s) => !matching.includes(s));
  // Nobody teaches this subject yet, or the chosen teacher is from outside it: show everyone.
  const listAll = showAll || (!!subject && matching.length === 0) || (!!value && !matching.some((s) => s.id === value));

  const subjectName = new Map(subjects.map((s) => [s.id, s.label]));
  /** "Priya Verma (English, Hindi)" so the other teachers' subjects are visible. */
  const withSubjects = (s: StaffOption) => {
    const names = s.subjectIds.map((sid) => subjectName.get(sid)).filter(Boolean);
    return `${s.label} (${names.length > 0 ? names.join(", ") : "no subjects yet"})`;
  };

  return (
    <div className="space-y-1.5">
      <Select value={value} onValueChange={(v) => v && onChange(v)} disabled={!subject}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder={subject ? placeholder : "Select a subject first"} />
        </SelectTrigger>
        <SelectContent>
          {matching.length > 0 ? (
            <SelectGroup>
              <SelectLabel>{subject?.label} teachers</SelectLabel>
              {matching.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectGroup>
          ) : null}
          {listAll && others.length > 0 ? (
            <>
              {matching.length > 0 ? <SelectSeparator /> : null}
              <SelectGroup>
                <SelectLabel>Other teachers</SelectLabel>
                {others.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {withSubjects(s)}
                  </SelectItem>
                ))}
              </SelectGroup>
            </>
          ) : null}
        </SelectContent>
      </Select>
      {subject && matching.length > 0 ? (
        <label className="flex w-fit items-center gap-2 text-xs text-muted-foreground">
          <Switch size="sm" checked={listAll} onCheckedChange={setShowAll} disabled={listAll && !showAll} />
          {compact ? "Others" : "Show other teachers"}
        </label>
      ) : subject ? (
        <p className="text-xs text-muted-foreground">No teacher has {subject.label} in their subjects yet, so everyone is shown.</p>
      ) : null}
    </div>
  );
}
