"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { updateAlertSettings } from "@/actions/alerts";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { AlertSettingsInput } from "@/lib/validations/alert";

type Field = { key: keyof AlertSettingsInput; label: string; unit: string; hint: string };

const GROUPS: { title: string; fields: Field[] }[] = [
  {
    title: "Attendance",
    fields: [
      { key: "attendanceThresholdPct", label: "Low attendance below", unit: "%", hint: "30-day attendance; alerts the class teacher." },
      { key: "repeatedAbsenceDays", label: "Absent in a row", unit: "days", hint: "Consecutive absences; alerts the coordinator." },
    ],
  },
  {
    title: "Fees",
    fields: [
      { key: "feeReminderIntervalDays", label: "Remind parents every", unit: "days", hint: "Gap between reminders for overdue fees." },
      { key: "feeReminderMaxCount", label: "Stop after", unit: "reminders", hint: "Total per overdue student, including the first." },
    ],
  },
  {
    title: "Academics",
    fields: [
      { key: "examDropPoints", label: "Exam average drops by", unit: "points", hint: "Subject average fall between two exams." },
    ],
  },
];

function toStrings(v: AlertSettingsInput): Record<keyof AlertSettingsInput, string> {
  return {
    attendanceThresholdPct: String(v.attendanceThresholdPct),
    repeatedAbsenceDays: String(v.repeatedAbsenceDays),
    feeReminderIntervalDays: String(v.feeReminderIntervalDays),
    feeReminderMaxCount: String(v.feeReminderMaxCount),
    examDropPoints: String(v.examDropPoints),
  };
}

export function AlertSettingsForm({ initial, canEdit }: { initial: AlertSettingsInput; canEdit: boolean }) {
  const [saved, setSaved] = useState(() => toStrings(initial));
  const [values, setValues] = useState(saved);
  const [isPending, startTransition] = useTransition();
  const dirty = (Object.keys(values) as (keyof AlertSettingsInput)[]).some((k) => values[k] !== saved[k]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const payload = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Number(v)])) as AlertSettingsInput;
    startTransition(async () => {
      const result = await updateAlertSettings(payload);
      if (result.error) toast.error(result.error);
      else {
        setSaved(values);
        toast.success(result.success ?? "Saved.");
      }
    });
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="divide-y">
        {GROUPS.map((g) => (
          <section key={g.title} aria-labelledby={`thresholds-${g.title}`} className="space-y-4 px-4 py-4 sm:px-5">
            <h3 id={`thresholds-${g.title}`} className="text-label">
              {g.title}
            </h3>
            {g.fields.map((f) => (
              <div key={f.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="min-w-40 flex-1">
                  <label htmlFor={f.key} className="block text-[0.8125rem] font-medium text-foreground/90">
                    {f.label}
                  </label>
                  <p className="mt-0.5 text-xs text-pretty text-subtle-foreground">{f.hint}</p>
                </div>
                <label
                  htmlFor={f.key}
                  className={cn(
                    "flex h-9 min-w-28 shrink-0 cursor-text items-center justify-end gap-1.5 rounded-lg border bg-surface pr-2.5 transition-colors",
                    "focus-within:border-border-strong focus-within:ring-2 focus-within:ring-ring/40",
                    (!canEdit || isPending) && "cursor-default opacity-60"
                  )}
                >
                  <input
                    id={f.key}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    className="h-full w-14 min-w-0 bg-transparent pl-2.5 text-right text-sm font-medium tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                    value={values[f.key]}
                    disabled={!canEdit || isPending}
                    onChange={(e) => setValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
                  />
                  <span className="text-xs text-subtle-foreground">{f.unit}</span>
                </label>
              </div>
            ))}
          </section>
        ))}
      </div>
      {canEdit ? (
        <div className="flex items-center justify-end gap-2 border-t px-4 py-3 sm:px-5">
          {dirty ? (
            <Button type="button" variant="ghost" size="sm" disabled={isPending} onClick={() => setValues(saved)}>
              Reset
            </Button>
          ) : null}
          <Button type="submit" size="sm" disabled={!dirty || isPending}>
            {isPending ? "Saving…" : "Save thresholds"}
          </Button>
        </div>
      ) : (
        <p className="border-t px-4 py-3 text-xs text-subtle-foreground sm:px-5">Only alert managers can change thresholds.</p>
      )}
    </form>
  );
}
