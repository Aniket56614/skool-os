"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { examSchema, type ExamFormInput, type ExamInput } from "@/lib/validations/exam";
import { createExam, updateExam } from "@/actions/exams";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Panel } from "@/components/shared/panel";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { cn } from "@/lib/utils";
import { AlertCircle, BookOpen, FileText, Layers, Sparkles } from "lucide-react";

type Option = { id: string; name: string };

const PRESETS = [
  { name: "Unit Test 1", type: "Unit Test" },
  { name: "Unit Test 2", type: "Unit Test" },
  { name: "Half Yearly Examination", type: "Term" },
  { name: "Pre-Board Examination", type: "Pre-Board" },
  { name: "Annual Examination", type: "Term" },
];

type SubjectMode = "timetable" | "same";

function daysBetween(a?: string, b?: string) {
  if (!a || !b) return null;
  const d = Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1;
  return d > 0 ? d : null;
}

export function ExamForm({
  academicYears,
  exam,
  classes = [],
  subjects = [],
  taught = {},
}: {
  academicYears: Option[];
  /** Editing: the saved exam, dates as YYYY-MM-DD. Classes and papers are then managed on the exam page. */
  exam?: { id: string; name: string; examType: string; academicYearId: string; startDate: string; endDate: string };
  classes?: Option[];
  subjects?: Option[];
  /** classId → subject ids that class studies (timetable / subject plans), to pre-tick papers. */
  taught?: Record<string, string[]>;
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const hasTaught = Object.values(taught).some((s) => s.length > 0);
  const [classIds, setClassIds] = useState<string[]>([]);
  const [mode, setMode] = useState<SubjectMode>(hasTaught ? "timetable" : "same");
  const [shared, setShared] = useState<string[]>([]);
  const [perClass, setPerClass] = useState<Record<string, string[]>>({});
  const [maxMarks, setMaxMarks] = useState("100");
  const [passingMarks, setPassingMarks] = useState("33");

  const {
    register,
    handleSubmit,
    setValue,
    control,
    formState: { errors },
  } = useForm<ExamFormInput, unknown, ExamInput>({
    resolver: zodResolver(examSchema),
    defaultValues: exam
      ? { name: exam.name, examType: exam.examType, academicYearId: exam.academicYearId, startDate: exam.startDate, endDate: exam.endDate }
      : { academicYearId: academicYears[0]?.id ?? "" },
  });
  const name = useWatch({ control, name: "name" }) as string | undefined;
  const startDate = useWatch({ control, name: "startDate" }) as string | undefined;
  const endDate = useWatch({ control, name: "endDate" }) as string | undefined;
  const days = daysBetween(startDate, endDate);

  const subjectsFor = (classId: string) => perClass[classId] ?? taught[classId] ?? [];
  const pairs = useMemo(
    () =>
      classIds.flatMap((c) => (mode === "same" ? shared : (perClass[c] ?? taught[c] ?? [])).map((subjectId) => ({ classId: c, subjectId }))),
    [classIds, mode, shared, perClass, taught]
  );
  const className = (id: string) => classes.find((c) => c.id === id)?.name ?? "";

  function toggleClass(id: string, on: boolean) {
    setClassIds((prev) => (on ? classes.filter((c) => prev.includes(c.id) || c.id === id).map((c) => c.id) : prev.filter((c) => c !== id)));
  }

  function toggleClassSubject(classId: string, subjectId: string) {
    const current = subjectsFor(classId);
    setPerClass((prev) => ({ ...prev, [classId]: current.includes(subjectId) ? current.filter((s) => s !== subjectId) : [...current, subjectId] }));
  }

  function pickPreset(p: (typeof PRESETS)[number]) {
    setValue("name", p.name, { shouldValidate: true });
    setValue("examType", p.type);
  }

  function onSubmit(data: ExamInput) {
    setServerError(null);
    startTransition(async () => {
      const result = exam
        ? await updateExam(exam.id, data)
        : await createExam(data, pairs.length ? { pairs, maxMarks: Number(maxMarks), passingMarks: Number(passingMarks) } : undefined);
      if (result.error) {
        setServerError(result.error);
        return;
      }
      toast.success(result.success ?? "Saved.");
      const id = exam?.id ?? ("examId" in result ? result.examId : undefined);
      router.push(id ? `/exams/${id}` : "/exams");
      router.refresh();
    });
  }

  const details = (
    <Panel icon={FileText} title="Details" description="What the exam is called and when it runs">
      <div className="space-y-5">
        {serverError ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        ) : null}

        <div className="space-y-2">
          <Label htmlFor="exam-name">Exam name</Label>
          <Input id="exam-name" placeholder="e.g. Half Yearly Examination" {...register("name")} />
          {errors.name ? <p className="text-sm text-destructive">{errors.name.message}</p> : null}
          {exam ? null : (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <Sparkles aria-hidden className="size-3.5 text-subtle-foreground" />
              {PRESETS.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => pickPreset(p)}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-xs transition-colors hover:border-border-strong hover:text-foreground",
                    name === p.name ? "border-primary/50 bg-primary/10 text-foreground" : "text-muted-foreground"
                  )}
                >
                  {p.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="exam-type">
              Type <span className="font-normal text-subtle-foreground">(optional)</span>
            </Label>
            <Input id="exam-type" placeholder="e.g. Term, Unit Test" {...register("examType")} />
          </div>
          <div className="space-y-2">
            <Label>Academic year</Label>
            <Select defaultValue={exam?.academicYearId ?? academicYears[0]?.id ?? ""} onValueChange={(v) => v && setValue("academicYearId", v)}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select academic year">{(v: string) => academicYears.find((y) => y.id === v)?.name ?? "Select academic year"}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {academicYears.map((y) => (
                  <SelectItem key={y.id} value={y.id}>
                    {y.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.academicYearId ? <p className="text-sm text-destructive">{errors.academicYearId.message}</p> : null}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="exam-start">Starts</Label>
            <Input id="exam-start" type="date" {...register("startDate")} />
            {errors.startDate ? <p className="text-sm text-destructive">{errors.startDate.message}</p> : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="exam-end">Ends</Label>
            <Input id="exam-end" type="date" min={startDate || undefined} {...register("endDate")} />
            {errors.endDate ? <p className="text-sm text-destructive">{errors.endDate.message}</p> : null}
          </div>
        </div>
        {days ? <p className="-mt-2 text-xs text-subtle-foreground">{days === 1 ? "A one-day exam." : `${days} days, including weekends.`}</p> : null}
      </div>
    </Panel>
  );

  const summary = (
    <div className="space-y-4 lg:sticky lg:top-20">
      <Panel title={exam ? "Save changes" : "Summary"}>
        <div className="space-y-4">
          {exam ? (
            <p className="text-sm text-muted-foreground">Classes, papers and dates for each paper are managed on the exam page.</p>
          ) : (
            <dl className="grid grid-cols-2 gap-3">
              <div>
                <dt className="text-xs text-muted-foreground">Classes</dt>
                <dd className="text-metric mt-0.5 text-2xl">{classIds.length}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Papers</dt>
                <dd className="text-metric mt-0.5 text-2xl">{pairs.length}</dd>
              </div>
            </dl>
          )}
          {!exam ? (
            <p className="text-xs text-subtle-foreground">
              It starts as a draft — nobody outside the exam team sees it, and families aren&apos;t notified until you publish the date sheet. You can add classes and set each
              paper&apos;s date later.
            </p>
          ) : null}
          <div className="flex flex-col gap-2">
            <Button type="submit" loading={isPending} className="w-full">
              {exam ? "Save changes" : pairs.length ? `Create exam · ${pairs.length} paper${pairs.length === 1 ? "" : "s"}` : "Create exam"}
            </Button>
            <Button type="button" variant="ghost" className="w-full" onClick={() => router.back()}>
              Cancel
            </Button>
          </div>
        </div>
      </Panel>
    </div>
  );

  if (exam) {
    return (
      <form onSubmit={handleSubmit(onSubmit)} className="grid max-w-5xl grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        {details}
        {summary}
      </form>
    );
  }

  const allClasses = classes.length > 0 && classIds.length === classes.length;

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="grid max-w-6xl grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]">
      <div className="min-w-0 space-y-4">
        {details}

        <Panel
          icon={Layers}
          title="Classes"
          description="Which classes sit this exam"
          action={
            classes.length > 0 ? (
              <Button type="button" size="sm" variant="ghost" onClick={() => setClassIds(allClasses ? [] : classes.map((c) => c.id))}>
                {allClasses ? "Clear" : "Select all"}
              </Button>
            ) : undefined
          }
        >
          {classes.length === 0 ? (
            <p className="text-sm text-muted-foreground">No classes yet — add them in School setup first.</p>
          ) : (
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 xl:grid-cols-5">
              {classes.map((c) => {
                const checked = classIds.includes(c.id);
                return (
                  <label
                    key={c.id}
                    className={cn(
                      "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors hover:border-border-strong",
                      checked ? "border-primary/40 bg-primary/8 text-foreground" : "text-muted-foreground"
                    )}
                  >
                    <Checkbox checked={checked} onCheckedChange={(on) => toggleClass(c.id, on === true)} />
                    <span className="truncate">{c.name}</span>
                  </label>
                );
              })}
            </div>
          )}
        </Panel>

        <Panel
          icon={BookOpen}
          title="Subjects & marks"
          description={classIds.length ? "One paper per subject, per class" : "Pick classes first"}
          action={
            hasTaught && classIds.length > 0 ? (
              <SegmentedControl
                label="Subjects"
                value={mode}
                onChange={setMode}
                options={[
                  { value: "timetable", label: "Per class" },
                  { value: "same", label: "Same for all" },
                ]}
              />
            ) : undefined
          }
        >
          <div className="space-y-5">
            {classIds.length === 0 ? (
              <p className="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
                Tick the classes above to choose their subjects — or skip this and build the date sheet later.
              </p>
            ) : mode === "same" ? (
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 xl:grid-cols-4">
                {subjects.map((s) => {
                  const checked = shared.includes(s.id);
                  return (
                    <label
                      key={s.id}
                      className={cn(
                        "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors hover:border-border-strong",
                        checked ? "border-primary/40 bg-primary/8 text-foreground" : "text-muted-foreground"
                      )}
                    >
                      <Checkbox checked={checked} onCheckedChange={(on) => setShared((prev) => (on ? [...prev, s.id] : prev.filter((x) => x !== s.id)))} />
                      <span className="truncate">{s.name}</span>
                    </label>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-subtle-foreground">Pre-ticked from each class&apos;s timetable. Tap a subject to add or drop it.</p>
                <ul className="divide-y rounded-lg border">
                  {classIds.map((classId) => {
                    const picked = subjectsFor(classId);
                    return (
                      <li key={classId} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-start">
                        <span className="w-24 shrink-0 pt-1 text-sm font-medium">
                          {className(classId)}
                          <span className="block text-xs font-normal text-subtle-foreground">
                            {picked.length} paper{picked.length === 1 ? "" : "s"}
                          </span>
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {subjects.map((s) => {
                            const on = picked.includes(s.id);
                            return (
                              <button
                                key={s.id}
                                type="button"
                                aria-pressed={on}
                                onClick={() => toggleClassSubject(classId, s.id)}
                                className={cn(
                                  "rounded-full border px-2.5 py-1 text-xs transition-colors",
                                  on ? "border-primary/50 bg-primary/12 text-foreground" : "border-dashed text-subtle-foreground hover:text-foreground"
                                )}
                              >
                                {s.name}
                              </button>
                            );
                          })}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4 sm:max-w-sm">
              <div className="space-y-2">
                <Label htmlFor="exam-max">Max marks</Label>
                <Input id="exam-max" type="number" min={1} step="0.5" value={maxMarks} onChange={(e) => setMaxMarks(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="exam-pass">Passing marks</Label>
                <Input id="exam-pass" type="number" min={0} step="0.5" value={passingMarks} onChange={(e) => setPassingMarks(e.target.value)} />
              </div>
            </div>
            <p className="-mt-2 text-xs text-subtle-foreground">Applies to every paper. Change any single paper on the exam page.</p>
          </div>
        </Panel>
      </div>

      {summary}
    </form>
  );
}
