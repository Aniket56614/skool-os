"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { noticeSchema, type NoticeFormInput, type NoticeInput } from "@/lib/validations/notice";
import { createNotice, updateNotice } from "@/actions/notices";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AudiencePicker, AUDIENCE_OPTIONS } from "@/components/notices/audience-picker";
import { FormActions, FormSection } from "@/components/forms/form-layout";
import { StatusBadge, statusTone } from "@/components/shared/status-badge";
import { toneClass } from "@/lib/tones";
import { cn } from "@/lib/utils";
import { AlertCircle, CalendarDays, Eye, FileText, Flag, Users } from "lucide-react";

type ClassOption = { id: string; name: string };
type Priority = NoticeInput["priority"];

const PRIORITIES: { value: Priority; label: string; hint: string }[] = [
  { value: "LOW", label: "Low", hint: "FYI" },
  { value: "NORMAL", label: "Normal", hint: "Default" },
  { value: "HIGH", label: "High", hint: "Highlighted" },
  { value: "URGENT", label: "Urgent", hint: "Top of the board" },
];

const TITLE_MAX = 150;
const DESCRIPTION_MAX = 3000;

function toDateInput(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return typeof value === "string" ? value : "";
}

function formatDate(value: string) {
  if (!value) return "";
  return new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function NoticeForm({
  classes,
  notice,
}: {
  classes: ClassOption[];
  notice?: NoticeInput & { id: string };
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<NoticeFormInput, unknown, NoticeInput>({
    resolver: zodResolver(noticeSchema),
    // Date inputs need yyyy-mm-dd strings, not Date objects.
    defaultValues: notice
      ? { ...notice, publishDate: toDateInput(notice.publishDate), expiryDate: toDateInput(notice.expiryDate) || undefined }
      : { priority: "NORMAL", publishDate: new Date().toISOString().slice(0, 10), audienceTypes: [], classIds: [] },
  });

  const title = watch("title") ?? "";
  const description = watch("description") ?? "";
  const priority = (watch("priority") ?? "NORMAL") as Priority;
  const publishDate = toDateInput(watch("publishDate"));
  const expiryDate = toDateInput(watch("expiryDate"));
  const audienceTypes = watch("audienceTypes") ?? [];
  const classIds = watch("classIds") ?? [];

  const audienceLabels = [
    ...AUDIENCE_OPTIONS.filter((o) => audienceTypes.includes(o.value)).map((o) => o.label),
    ...classes.filter((c) => classIds.includes(c.id)).map((c) => c.name),
  ];

  function onSubmit(data: NoticeInput) {
    setServerError(null);
    startTransition(async () => {
      const result = notice ? await updateNotice(notice.id, data) : await createNotice(data);
      if (result.error) {
        setServerError(result.error);
        return;
      }
      toast.success(result.success ?? "Saved.");
      const id = notice?.id ?? ("noticeId" in result ? result.noticeId : undefined);
      router.push(id ? `/notices/${id}` : "/notices");
      router.refresh();
    });
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="min-w-0 space-y-4">
        {serverError ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        ) : null}

        <FormSection id="message" title="Message" description="What do you want to tell people?" icon={FileText}>
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-baseline justify-between">
                <Label htmlFor="notice-title">Title</Label>
                <span className="text-xs tabular-nums text-subtle-foreground">
                  {title.length}/{TITLE_MAX}
                </span>
              </div>
              <Input id="notice-title" placeholder="e.g. School closed on Friday" maxLength={TITLE_MAX} {...register("title")} />
              {errors.title ? <p className="text-sm text-destructive">{errors.title.message}</p> : null}
            </div>
            <div className="space-y-2">
              <div className="flex items-baseline justify-between">
                <Label htmlFor="notice-description">Notice</Label>
                <span className="text-xs tabular-nums text-subtle-foreground">
                  {description.length}/{DESCRIPTION_MAX}
                </span>
              </div>
              <Textarea
                id="notice-description"
                rows={8}
                maxLength={DESCRIPTION_MAX}
                placeholder="Write the full notice. Line breaks are kept."
                className="min-h-44 leading-relaxed"
                {...register("description")}
              />
              {errors.description ? <p className="text-sm text-destructive">{errors.description.message}</p> : null}
            </div>
          </div>
        </FormSection>

        <FormSection id="schedule" title="Priority & schedule" description="How prominent it is and when it shows." icon={Flag}>
          <div className="space-y-5">
            <div role="radiogroup" aria-label="Priority" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PRIORITIES.map((p) => {
                const selected = priority === p.value;
                return (
                  <button
                    key={p.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setValue("priority", p.value)}
                    className={cn(
                      toneClass(statusTone(p.value)),
                      "flex flex-col items-start gap-0.5 rounded-lg border px-3 py-2.5 text-left outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring/40",
                      selected ? "border-tone/60 bg-tone/12" : "border-border bg-muted/30 hover:border-border-strong"
                    )}
                  >
                    <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                      <span aria-hidden className="size-2 rounded-full bg-tone" />
                      {p.label}
                    </span>
                    <span className="text-xs text-muted-foreground">{p.hint}</span>
                  </button>
                );
              })}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="notice-publish">Publish on</Label>
                <Input id="notice-publish" type="date" {...register("publishDate")} />
                {errors.publishDate ? <p className="text-sm text-destructive">{errors.publishDate.message}</p> : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor="notice-expiry">
                  Expires on <span className="font-normal text-subtle-foreground">(optional)</span>
                </Label>
                <Input id="notice-expiry" type="date" {...register("expiryDate", { setValueAs: (v) => v || undefined })} />
                {errors.expiryDate ? <p className="text-sm text-destructive">{errors.expiryDate.message}</p> : null}
              </div>
            </div>
          </div>
        </FormSection>

        <FormSection id="audience" title="Send to" description="Pick groups, specific classes, or both." icon={Users}>
          <AudiencePicker
            audienceTypes={audienceTypes}
            onAudienceTypesChange={(v) => setValue("audienceTypes", v, { shouldValidate: !!errors.audienceTypes })}
            classes={classes}
            classIds={classIds}
            onClassIdsChange={(v) => setValue("classIds", v, { shouldValidate: !!errors.audienceTypes })}
          />
          {errors.audienceTypes ? <p className="mt-3 text-sm text-destructive">{errors.audienceTypes.message}</p> : null}
        </FormSection>

        <FormActions hint={audienceLabels.length ? `Goes to ${audienceLabels.length} audience${audienceLabels.length === 1 ? "" : "s"}` : "No audience selected yet"}>
          <Button asChild variant="ghost">
            <Link href={notice ? `/notices/${notice.id}` : "/notices"}>Cancel</Link>
          </Button>
          <Button type="submit" disabled={isPending}>
            {isPending ? "Saving…" : notice ? "Save changes" : "Publish notice"}
          </Button>
        </FormActions>
      </div>

      <aside className="hidden lg:block">
        <div className="sticky top-20 space-y-2.5">
          <p className="text-label flex items-center gap-1.5">
            <Eye className="size-3.5" /> Live preview
          </p>
          <div className={cn("surface relative overflow-hidden pl-1", toneClass(statusTone(priority)), priority === "URGENT" && "border-tone/35 bg-tone/[0.05]")}>
            <span aria-hidden className="absolute inset-y-0 left-0 w-1 bg-tone" />
            <div className="space-y-3 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={priority} />
                {publishDate ? (
                  <span className="ml-auto inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <CalendarDays className="size-3.5" />
                    {formatDate(publishDate)}
                    {expiryDate ? <span className="text-subtle-foreground">→ {formatDate(expiryDate)}</span> : null}
                  </span>
                ) : null}
              </div>
              <h3 className={cn("text-heading text-balance [overflow-wrap:anywhere]", !title && "text-subtle-foreground")}>
                {title || "Your notice title"}
              </h3>
              <p
                className={cn(
                  "max-h-72 overflow-y-auto text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]",
                  description ? "text-foreground/90" : "text-subtle-foreground"
                )}
              >
                {description || "The full notice text appears here, exactly as people will read it."}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 border-t pt-3 text-xs text-muted-foreground">
                <Users className="size-3.5" />
                {audienceLabels.length ? (
                  audienceLabels.map((a) => (
                    <span key={a} className="rounded-md bg-muted/60 px-1.5 py-0.5 text-foreground/85 ring-1 ring-inset ring-border">
                      {a}
                    </span>
                  ))
                ) : (
                  <span className="text-subtle-foreground">No audience yet</span>
                )}
              </div>
            </div>
          </div>
        </div>
      </aside>
    </form>
  );
}
