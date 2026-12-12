"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import {
  staffEditSchema,
  staffSchema,
  type StaffEditFormInput,
  type StaffEditInput,
  type StaffInput,
} from "@/lib/validations/staff";
import type { EmploymentStatus } from "@prisma/client";
import { createStaff, updateStaff } from "@/actions/staff";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AlertCircle, Copy, UserRound, Briefcase, BookOpen } from "lucide-react";
import { FormActions, FormSection, FormSectionNav } from "@/components/forms/form-layout";
import { ROLE_LABELS } from "@/lib/rbac";
import type { UserRole } from "@prisma/client";

type Option = { id: string; name: string };

const STAFF_ROLES: UserRole[] = [
  "SCHOOL_ADMIN",
  "PRINCIPAL",
  "VICE_PRINCIPAL",
  "ACADEMIC_COORDINATOR",
  "HR_ADMIN",
  "ACCOUNTANT",
  "TEACHER",
  "TRANSPORT_MANAGER",
  "DRIVER",
  "LIBRARIAN",
  "LAB_ASSISTANT",
];

export function StaffForm({
  departments,
  subjects,
  staff,
}: {
  departments: Option[];
  subjects: Option[];
  staff?: (StaffEditInput & { id: string; email: string });
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [credentials, setCredentials] = useState<{ email: string; password: string; emailSent: boolean } | null>(null);

  // staffSchema and staffEditSchema differ only in `email` (create-only) and
  // `employmentStatus` (edit-only). Rather than fighting react-hook-form's
  // typing with a raw union of the two schemas, the form is typed against a
  // single superset shape that covers both, and the correct schema is still
  // used for actual validation via `zodResolver(schema)`.
  type FormValues = StaffEditFormInput & { email?: string };

  const schema = staff ? staffEditSchema : staffSchema;
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema) as never,
    defaultValues: (staff ?? {
      employeeId: "",
      firstName: "",
      lastName: "",
      role: "TEACHER",
      subjectIds: [],
    }) as never,
  });

  const subjectIds = watch("subjectIds") ?? [];

  function toggleSubject(id: string, checked: boolean) {
    setValue("subjectIds", checked ? [...subjectIds, id] : subjectIds.filter((s: string) => s !== id));
  }

  function onSubmit(data: FormValues) {
    setServerError(null);
    startTransition(async () => {
      if (staff) {
        const result = await updateStaff(staff.id, data as StaffEditInput);
        if (result.error) return setServerError(result.error);
        toast.success(result.success ?? "Saved.");
        router.push(`/staff/${staff.id}`);
      } else {
        const result = await createStaff(data as unknown as StaffInput);
        if (result.error) return setServerError(result.error);
        if (result.tempPassword && data.email) {
          setCredentials({ email: data.email, password: result.tempPassword, emailSent: !!result.emailSent });
        }
      }
    });
  }

  return (
    <>
      <div className="grid gap-8 lg:grid-cols-[200px_minmax(0,1fr)]">
      <FormSectionNav
        sections={[
          { id: "personal", title: "Personal Details" },
          { id: "employment", title: "Employment Details" },
          ...(subjects.length > 0 ? [{ id: "subjects", title: "Subjects Taught" }] : []),
        ]}
      />
      <form onSubmit={handleSubmit(onSubmit)} className="min-w-0 space-y-5">
        {serverError ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        ) : null}

        <FormSection id="personal" title="Personal Details" description="Name, contact details and date of birth." icon={UserRound} contentClassName="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-2">
              <Label>First Name</Label>
              <Input {...register("firstName")} />
              {errors.firstName ? <p className="text-sm text-destructive">{errors.firstName.message}</p> : null}
            </div>
            <div className="space-y-2">
              <Label>Last Name</Label>
              <Input {...register("lastName")} />
              {errors.lastName ? <p className="text-sm text-destructive">{errors.lastName.message}</p> : null}
            </div>
            <div className="space-y-2">
              <Label>Employee ID</Label>
              <Input {...register("employeeId")} />
              {errors.employeeId ? <p className="text-sm text-destructive">{errors.employeeId.message}</p> : null}
            </div>
            <div className="space-y-2">
              <Label>Email {staff ? "" : "(used to log in)"}</Label>
              <Input type="email" disabled={!!staff} defaultValue={staff?.email} {...register("email")} />
              {!staff && errors.email ? <p className="text-sm text-destructive">{errors.email.message}</p> : null}
            </div>
            <div className="space-y-2">
              <Label>Phone</Label>
              <PhoneInput aria-invalid={!!errors.phone} {...register("phone")} />
              {errors.phone ? <p className="text-sm text-destructive">{errors.phone.message}</p> : null}
            </div>
            <div className="space-y-2">
              <Label>Date of Birth (optional)</Label>
              <Input
                type="date"
                defaultValue={staff?.dob ? new Date(staff.dob).toISOString().slice(0, 10) : undefined}
                {...register("dob")}
              />
            </div>
            <div className="space-y-2">
              <Label>Gender (optional)</Label>
              <Select
                defaultValue={staff?.gender}
                onValueChange={(v) => v && setValue("gender", v as FormValues["gender"])}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="MALE">Male</SelectItem>
                  <SelectItem value="FEMALE">Female</SelectItem>
                  <SelectItem value="OTHER">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2 sm:col-span-2 lg:col-span-3">
              <Label>Address (optional)</Label>
              <Textarea rows={2} {...register("address")} />
            </div>
          </FormSection>

        <FormSection id="employment" title="Employment Details" description="Role, department and login access." icon={Briefcase} contentClassName="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-2">
              <Label>Role (login access)</Label>
              <Select
                defaultValue={staff?.role ?? "TEACHER"}
                onValueChange={(v) => v && setValue("role", v as FormValues["role"])}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STAFF_ROLES.map((r) => (
                    <SelectItem key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Designation</Label>
              <Input placeholder="e.g. Senior Teacher" {...register("designation")} />
              {errors.designation ? <p className="text-sm text-destructive">{errors.designation.message}</p> : null}
            </div>
            <div className="space-y-2">
              <Label>Department (optional)</Label>
              <Select defaultValue={staff?.departmentId} onValueChange={(v) => setValue("departmentId", v ?? undefined)}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select department" />
                </SelectTrigger>
                <SelectContent>
                  {departments.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Joining Date</Label>
              <Input
                type="date"
                defaultValue={staff?.joiningDate ? new Date(staff.joiningDate).toISOString().slice(0, 10) : undefined}
                {...register("joiningDate")}
              />
              {errors.joiningDate ? <p className="text-sm text-destructive">{errors.joiningDate.message}</p> : null}
            </div>
            {staff ? (
              <div className="space-y-2">
                <Label>Employment Status</Label>
                <Select
                  defaultValue={staff.employmentStatus}
                  onValueChange={(v) => v && setValue("employmentStatus", v as EmploymentStatus)}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ACTIVE">Active</SelectItem>
                    <SelectItem value="RESIGNED">Resigned</SelectItem>
                    <SelectItem value="TERMINATED">Terminated</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </FormSection>

        {subjects.length > 0 ? (
          <FormSection id="subjects" title="Subjects Taught (optional)" description="Used for timetables and marks entry." icon={BookOpen} contentClassName="flex flex-wrap gap-4">
              {subjects.map((subject) => (
                <label key={subject.id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={subjectIds.includes(subject.id)}
                    onCheckedChange={(checked) => toggleSubject(subject.id, !!checked)}
                  />
                  {subject.name}
                </label>
              ))}
            </FormSection>
        ) : null}

        <FormActions hint={staff ? "Changes apply immediately after saving." : "A login is created and a temporary password shown once."}>
          <Button type="button" variant="outline" onClick={() => router.back()}>
            Cancel
          </Button>
          <Button type="submit" loading={isPending}>
            {isPending ? "Saving…" : staff ? "Save Changes" : "Add Staff Member"}
          </Button>
        </FormActions>
      </form>
      </div>

      <Dialog open={!!credentials} onOpenChange={(open) => !open && router.push("/staff")}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Staff member added</DialogTitle>
            <DialogDescription>
              {credentials?.emailSent
                ? `Login details were emailed to ${credentials.email}. They will be asked to change their password on first login.`
                : "The login email could not be sent. Share these credentials securely. They will be asked to change their password on first login."}
            </DialogDescription>
          </DialogHeader>
          {credentials ? (
            <div className="space-y-3 rounded-lg border bg-muted/40 p-4 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Email</span>
                <span className="font-medium">{credentials.email}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Temporary Password</span>
                <div className="flex items-center gap-2">
                  <code className="rounded bg-background px-2 py-1 font-mono">{credentials.password}</code>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                      navigator.clipboard.writeText(credentials.password);
                      toast.success("Password copied.");
                    }}
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button onClick={() => router.push("/staff")}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
