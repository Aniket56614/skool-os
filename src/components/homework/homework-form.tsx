"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { homeworkSchema, type HomeworkFormInput, type HomeworkInput } from "@/lib/validations/homework";
import { createHomework, homeworkLoad, updateHomework } from "@/actions/homework";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Panel } from "@/components/shared/panel";
import { schoolTodayKey } from "@/lib/homework";
import { canTeach, sectionsFor, type TeachingAssignments } from "@/lib/teaching-assignments";
import { cn } from "@/lib/utils";
import { AlertCircle, AlertTriangle, CalendarDays, FileText, Lock } from "lucide-react";

type Option = { id: string; label: string };

const DUE_PICKS = [
  { label: "Tomorrow", days: 1 },
  { label: "In 3 days", days: 3 },
  { label: "Next week", days: 7 },
];

function addDaysKey(days: number): string {
  const d = new Date(Date.parse(schoolTodayKey()) + days * 86_400_000);
  return d.toISOString().slice(0, 10);
}

type LoadRow = { sectionLabel: string; titles: string[] };

export function HomeworkForm({
  sections,
  subjects,
  homework,
  teaching,
  sectionLocked = false,
}: {
  sections: Option[];
  subjects: Option[];
  /** Teachers only: what they teach, so sections narrow to the chosen subject. Absent for admins. */
  teaching?: TeachingAssignments;
  /** Editing: the saved homework, with `dueDate` as YYYY-MM-DD. */
  homework?: { id: string; sectionId: string; subjectId: string; title: string; instructions: string; dueDate: string };
  /** Editing: students have handed in, so the section can no longer change. */
  sectionLocked?: boolean;
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [load, setLoad] = useState<{ key: string; rows: LoadRow[] } | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    control,
    formState: { errors },
  } = useForm<HomeworkFormInput, unknown, HomeworkInput>({
    resolver: zodResolver(homeworkSchema),
    defaultValues: homework
      ? { sectionIds: [homework.sectionId], subjectId: homework.subjectId, title: homework.title, instructions: homework.instructions, dueDate: homework.dueDate }
      : { sectionIds: [], subjectId: "", title: "" },
  });

  const sectionIds = useWatch({ control, name: "sectionIds" }) ?? [];
  const subjectId = useWatch({ control, name: "subjectId" });
  const allowedSectionIds = teaching ? sectionsFor(teaching, subjectId || undefined) : null;
  const visibleSections = allowedSectionIds ? sections.filter((s) => allowedSectionIds.has(s.id) || (homework && s.id === homework.sectionId)) : sections;
  const dueDate = useWatch({ control, name: "dueDate" }) as string | undefined;
  const loadKey = sectionIds.length > 0 && dueDate ? `${[...sectionIds].sort().join(",")}@${dueDate}` : null;

  // Warn when the chosen sections already have homework due that day.
  useEffect(() => {
    if (!loadKey || !dueDate) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      homeworkLoad({ sectionIds, dueDate, excludeHomeworkId: homework?.id }).then((rows) => {
        if (!cancelled) setLoad({ key: loadKey, rows });
      });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // sectionIds/dueDate are captured through loadKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadKey]);
  const clashes = load && load.key === loadKey ? load.rows : [];

  function toggleSection(id: string, on: boolean) {
    const next = on ? [...sectionIds, id] : sectionIds.filter((s) => s !== id);
    setValue("sectionIds", next, { shouldValidate: next.length > 0 || !!errors.sectionIds });
  }

  function pickSubject(id: string) {
    setValue("subjectId", id, { shouldValidate: true });
    // Creating: drop ticked sections where the teacher doesn't teach the new subject.
    if (teaching && !homework) {
      const allowed = sectionsFor(teaching, id);
      const kept = sectionIds.filter((s) => allowed.has(s));
      if (kept.length !== sectionIds.length) setValue("sectionIds", kept);
    }
  }

  function onSubmit(data: HomeworkInput) {
    setServerError(null);
    startTransition(async () => {
      const result = homework ? await updateHomework(homework.id, data) : await createHomework(data);
      if (result.error) {
        setServerError(result.error);
        return;
      }
      toast.success(result.success ?? "Saved.");
      const id = homework?.id ?? ("homeworkId" in result ? result.homeworkId : undefined);
      router.push(id ? `/homework/${id}` : "/homework");
      router.refresh();
    });
  }

  function pickDue(days: number) {
    setValue("dueDate", addDaysKey(days), { shouldValidate: true });
  }

  const subjectLabel = subjects.find((s) => s.id === subjectId)?.label;

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="grid max-w-6xl grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <Panel icon={FileText} title="Details" description={homework ? "What students see on the homework page" : "Subject, sections and what to do"}>
        <div className="space-y-5">
          {serverError ? (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{serverError}</AlertDescription>
            </Alert>
          ) : null}

          <div className={cn("grid gap-5", homework && "sm:grid-cols-2 sm:gap-4")}>
            <div className="space-y-2">
              <Label>Subject</Label>
              <Select defaultValue={homework?.subjectId} onValueChange={(v) => v && pickSubject(v)}>
                <SelectTrigger className={cn("w-full", !homework && "sm:max-w-xs")}>
                  <SelectValue placeholder="Select subject" />
                </SelectTrigger>
                <SelectContent>
                  {subjects.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.subjectId ? <p className="text-sm text-destructive">{errors.subjectId.message}</p> : null}
            </div>

            {homework ? (
              <div className="space-y-2">
                <Label>Section</Label>
                <Select
                  defaultValue={homework.sectionId}
                  disabled={sectionLocked}
                  onValueChange={(v) => v && setValue("sectionIds", [v], { shouldValidate: true })}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select section" />
                  </SelectTrigger>
                  <SelectContent>
                    {visibleSections.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {sectionLocked ? (
                  <p className="flex items-center gap-1.5 text-xs text-subtle-foreground">
                    <Lock aria-hidden className="size-3" /> Locked — students have already handed in.
                  </p>
                ) : teaching && subjectId && sectionIds[0] && !canTeach(teaching, sectionIds[0], subjectId) ? (
                  <p className="text-sm text-amber">You don&apos;t teach this subject in that section, so it can&apos;t be saved like this.</p>
                ) : null}
              </div>
            ) : null}
          </div>

          {homework ? null : (
            <fieldset className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <legend className="text-sm font-medium">Sections</legend>
                <span className="text-xs text-subtle-foreground">
                  {sectionIds.length === 0 ? "Pick one or more" : `${sectionIds.length} selected`}
                </span>
              </div>
              {teaching && !subjectId ? (
                <p className="text-xs text-subtle-foreground">Showing every section you teach — pick a subject to narrow it down.</p>
              ) : null}
              <div className="grid max-h-56 grid-cols-2 gap-1.5 overflow-y-auto rounded-lg border bg-muted/20 p-1.5 sm:grid-cols-4">
                {visibleSections.map((s) => {
                  const checked = sectionIds.includes(s.id);
                  return (
                    <label
                      key={s.id}
                      className={cn(
                        "flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm transition-colors hover:bg-accent/50",
                        checked && "bg-primary/8 text-foreground"
                      )}
                    >
                      <Checkbox checked={checked} onCheckedChange={(on) => toggleSection(s.id, on)} />
                      <span className="truncate">{s.label}</span>
                    </label>
                  );
                })}
              </div>
              {teaching && subjectId && visibleSections.length === 0 ? (
                <p className="text-sm text-muted-foreground">You don&apos;t teach this subject in any section this year.</p>
              ) : null}
              {sectionIds.length > 1 ? (
                <p className="text-xs text-subtle-foreground">Each section gets its own copy, with its own submissions.</p>
              ) : null}
            </fieldset>
          )}
          {errors.sectionIds ? <p className="-mt-3 text-sm text-destructive">{errors.sectionIds.message}</p> : null}

          <div className="space-y-2">
            <Label htmlFor="hw-title">Title</Label>
            <Input id="hw-title" placeholder="e.g. Chapter 4 — exercises 1 to 10" {...register("title")} />
            {errors.title ? <p className="text-sm text-destructive">{errors.title.message}</p> : null}
          </div>

          <div className="space-y-2">
            <Label htmlFor="hw-instructions">
              Instructions <span className="font-normal text-subtle-foreground">(optional)</span>
            </Label>
            <Textarea
              id="hw-instructions"
              rows={8}
              className="min-h-40"
              placeholder="What should students do, and how should they hand it in?"
              {...register("instructions")}
            />
            <p className="text-xs text-subtle-foreground">
              {homework ? "Files are managed on the homework page." : "Files can be attached after the homework is created."}
            </p>
          </div>
        </div>
      </Panel>

      <div className="space-y-4 lg:sticky lg:top-20">
        <Panel icon={CalendarDays} title="Due date">
          <div className="space-y-3">
            <Input id="hw-due" type="date" aria-label="Due date" className="w-full" {...register("dueDate")} />
            <div className="grid grid-cols-3 gap-1.5">
              {DUE_PICKS.map((p) => {
                const active = dueDate === addDaysKey(p.days);
                return (
                  <Button
                    key={p.days}
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-pressed={active}
                    className={cn("px-2", active && "border-primary/50 bg-primary/10 text-foreground")}
                    onClick={() => pickDue(p.days)}
                  >
                    {p.label}
                  </Button>
                );
              })}
            </div>
            {errors.dueDate ? <p className="text-sm text-destructive">{errors.dueDate.message}</p> : null}
            {clashes.length > 0 ? (
              <div className="tone-amber flex gap-2.5 rounded-lg border border-tone/25 bg-tone/8 px-3 py-2.5 text-sm" role="status">
                <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-tone" />
                <div className="min-w-0 space-y-1">
                  <p className="font-medium text-foreground">Already due that day</p>
                  <ul className="space-y-0.5 text-xs text-muted-foreground">
                    {clashes.map((c) => (
                      <li key={c.sectionLabel}>
                        <span className="text-foreground">{c.sectionLabel}</span> — {c.titles.join("; ")}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : null}
          </div>
        </Panel>

        <Panel>
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              {homework
                ? "Changes show up for students and guardians straight away. No new notification is sent."
                : `${subjectLabel ? `${subjectLabel} · ` : ""}${
                    sectionIds.length === 0 ? "No sections picked yet" : `${sectionIds.length} section${sectionIds.length === 1 ? "" : "s"}`
                  }. Guardians are notified when it's assigned.`}
            </p>
            <div className="flex flex-col gap-2">
              <Button type="submit" loading={isPending} className="w-full">
                {homework ? "Save changes" : sectionIds.length > 1 ? `Assign to ${sectionIds.length} sections` : "Assign homework"}
              </Button>
              <Button type="button" variant="ghost" className="w-full" onClick={() => router.back()}>
                Cancel
              </Button>
            </div>
          </div>
        </Panel>
      </div>
    </form>
  );
}
