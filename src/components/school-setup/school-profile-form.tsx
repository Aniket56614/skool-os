"use client";

import { useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { AlertCircle, ImagePlus, Loader2, Trash2 } from "lucide-react";
import { schoolProfileSchema, type SchoolProfileInput } from "@/lib/validations/school";
import { setSchoolLogo, updateSchoolProfile } from "@/actions/school";
import { UploadButton } from "@/lib/uploadthing";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Field } from "./setup-ui";
import { cn } from "@/lib/utils";

/** Monday first — how Indian school weeks are read. Values are JS weekdays. */
const DAYS = [
  { value: 1, short: "Mon", long: "Monday" },
  { value: 2, short: "Tue", long: "Tuesday" },
  { value: 3, short: "Wed", long: "Wednesday" },
  { value: 4, short: "Thu", long: "Thursday" },
  { value: 5, short: "Fri", long: "Friday" },
  { value: 6, short: "Sat", long: "Saturday" },
  { value: 0, short: "Sun", long: "Sunday" },
];

function weekSummary(days: number[]) {
  if (days.length === 0) return "Pick at least one day";
  const off = DAYS.filter((d) => !days.includes(d.value)).map((d) => d.long);
  return `${days.length}-day week${off.length ? ` · ${off.join(", ")} off` : ""}`;
}

export function SchoolProfileForm({
  school,
  logoUrl,
  canManage,
}: {
  school: SchoolProfileInput;
  logoUrl: string | null;
  canManage: boolean;
}) {
  const [serverError, setServerError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const {
    register,
    handleSubmit,
    control,
    setValue,
    reset,
    formState: { errors, isDirty },
  } = useForm<SchoolProfileInput>({ resolver: zodResolver(schoolProfileSchema), defaultValues: school });

  const workingDays = useWatch({ control, name: "workingDays" }) ?? [];
  const schoolName = useWatch({ control, name: "name" });
  const teachersCanEditAttendance = useWatch({ control, name: "teachersCanEditAttendance" });

  function toggleDay(day: number) {
    const next = workingDays.includes(day) ? workingDays.filter((d) => d !== day) : [...workingDays, day].sort();
    setValue("workingDays", next, { shouldDirty: true, shouldValidate: true });
  }

  function onSubmit(data: SchoolProfileInput) {
    setServerError(null);
    startTransition(async () => {
      const result = await updateSchoolProfile(data);
      if (result.error) setServerError(result.error);
      else {
        toast.success(result.success ?? "Saved.");
        reset(data);
      }
    });
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      {serverError ? (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertDescription>{serverError}</AlertDescription>
        </Alert>
      ) : null}

      <fieldset disabled={!canManage} className="min-w-0 space-y-4">
        <Panel title="Identity" description="Shown on report cards, receipts and printouts.">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
            <LogoControl name={schoolName || school.name} logoUrl={logoUrl} canManage={canManage} />
            <Field label="School name" htmlFor="school-name" error={errors.name?.message} className="min-w-0 flex-1">
              <Input id="school-name" {...register("name")} aria-invalid={!!errors.name} />
            </Field>
          </div>
        </Panel>

        <Panel title="Contact & address">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Address" htmlFor="school-address" className="sm:col-span-2">
              <Textarea id="school-address" rows={2} placeholder="Street, area" {...register("address")} />
            </Field>
            <Field label="City" htmlFor="school-city">
              <Input id="school-city" {...register("city")} />
            </Field>
            <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-3">
              <Field label="State" htmlFor="school-state">
                <Input id="school-state" {...register("state")} />
              </Field>
              <Field label="PIN code" htmlFor="school-pincode" error={errors.pincode?.message}>
                <Input id="school-pincode" inputMode="numeric" {...register("pincode")} aria-invalid={!!errors.pincode} />
              </Field>
            </div>
            <Field label="Phone" htmlFor="school-phone" error={errors.phone?.message}>
              <PhoneInput id="school-phone" {...register("phone")} aria-invalid={!!errors.phone} />
            </Field>
            <Field label="Email" htmlFor="school-email" error={errors.email?.message}>
              <Input id="school-email" type="email" {...register("email")} aria-invalid={!!errors.email} />
            </Field>
            <Field label="Website" htmlFor="school-website" error={errors.website?.message} className="sm:col-span-2">
              <Input id="school-website" placeholder="https://" {...register("website")} aria-invalid={!!errors.website} />
            </Field>
          </div>
        </Panel>

        <Panel title="School week" description="Attendance, timetable and leave counts use these days.">
          <div className="space-y-5">
            <div className="space-y-2">
              <div role="group" aria-label="Working days" className="grid grid-cols-7 gap-1.5 sm:flex sm:flex-wrap">
                {DAYS.map((day) => {
                  const on = workingDays.includes(day.value);
                  return (
                    <button
                      key={day.value}
                      type="button"
                      aria-pressed={on}
                      aria-label={day.long}
                      onClick={() => toggleDay(day.value)}
                      className={cn(
                        "h-9 rounded-lg border text-[0.8125rem] font-medium transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-60 sm:w-14",
                        on
                          ? "border-primary/50 bg-primary/12 text-foreground"
                          : "border-input text-subtle-foreground hover:border-border-strong hover:text-foreground"
                      )}
                    >
                      {day.short}
                    </button>
                  );
                })}
              </div>
              <p className={cn("text-xs", errors.workingDays ? "text-destructive" : "text-subtle-foreground")}>
                {errors.workingDays?.message ?? weekSummary(workingDays)}
              </p>
            </div>

            <label className="flex items-start justify-between gap-4 border-t pt-4">
              <span className="min-w-0">
                <span className="block text-sm font-medium">Teachers can edit attendance after saving</span>
                <span className="block text-xs text-subtle-foreground">
                  When off, a teacher saves their class register once a day and only admins can change it afterwards.
                </span>
              </span>
              <Switch
                className="mt-0.5"
                checked={teachersCanEditAttendance}
                onCheckedChange={(checked) => setValue("teachersCanEditAttendance", !!checked, { shouldDirty: true })}
              />
            </label>
          </div>
        </Panel>
      </fieldset>

      {canManage ? (
        <div
          className={cn(
            "flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 transition-[background-color,border-color,box-shadow] duration-200",
            // Pins above the fold (and the phone tab bar) only while there's something to save.
            isDirty ? "sticky bottom-[calc(var(--mobile-nav-h)+0.75rem)] z-10 border-border-strong bg-popover shadow-raised" : "bg-card"
          )}
        >
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {isDirty ? "You have unsaved changes" : "All changes saved"}
          </p>
          <div className="flex gap-2">
            {isDirty ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => reset()} disabled={isPending}>
                Discard
              </Button>
            ) : null}
            <Button type="submit" size="sm" disabled={isPending || !isDirty}>
              {isPending ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-xs text-subtle-foreground">Only administrators can change the school profile.</p>
      )}
    </form>
  );
}

/** The logo saves on its own the moment it's uploaded — it isn't part of the form's save. */
function LogoControl({ name, logoUrl, canManage }: { name: string; logoUrl: string | null; canManage: boolean }) {
  const [isPending, startTransition] = useTransition();
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

  function save(url: string | null) {
    startTransition(async () => {
      const result = await setSchoolLogo({ logoUrl: url });
      if (result.error) toast.error(result.error);
      else toast.success(result.success ?? "Saved.");
    });
  }

  return (
    <div className="flex items-center gap-3.5 sm:flex-col sm:items-start sm:gap-2.5">
      <div className="relative flex size-18 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border-strong bg-surface-raised">
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logoUrl} alt={`${name} logo`} className="size-full object-contain p-1.5" />
        ) : (
          <span className="font-heading text-xl font-semibold text-muted-foreground">{initials || "?"}</span>
        )}
        {isPending ? (
          <span className="absolute inset-0 flex items-center justify-center bg-background/60">
            <Loader2 className="size-5 animate-spin" />
          </span>
        ) : null}
      </div>
      {canManage ? (
        <div className="flex items-center gap-1">
          <UploadButton
            endpoint="schoolLogoUploader"
            // UploadThing ships its own sizing/colours; `!` makes ours win.
            appearance={{
              container: "contents!",
              button:
                "inline-flex! h-7! w-auto! cursor-pointer items-center gap-1.5 overflow-visible! rounded-md! bg-transparent! px-2 text-xs font-medium text-muted-foreground! transition-colors after:hidden! hover:bg-accent! hover:text-foreground! focus-within:ring-2 focus-within:ring-ring/40 [&_svg]:size-3.5",
              allowedContent: "hidden!",
            }}
            content={{
              button: ({ isUploading }) => (
                <>
                  {isUploading ? <Loader2 className="animate-spin" /> : <ImagePlus />}
                  {isUploading ? "Uploading…" : logoUrl ? "Change" : "Upload logo"}
                </>
              ),
            }}
            onClientUploadComplete={(res) => {
              const url = res[0]?.ufsUrl;
              if (url) save(url);
            }}
            onUploadError={(error) => {
              toast.error(error.message);
            }}
          />
          {logoUrl ? (
            <Button type="button" variant="ghost" size="xs" onClick={() => save(null)} disabled={isPending} aria-label="Remove logo">
              <Trash2 />
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
