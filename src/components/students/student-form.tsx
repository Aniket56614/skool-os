"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { studentSchema, type StudentFormInput, type StudentInput } from "@/lib/validations/student";
import { createStudent, updateStudent } from "@/actions/students";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Plus, Trash2, AlertCircle, IdCard, Phone, Users } from "lucide-react";
import { FormActions, FormSection, FormSectionNav } from "@/components/forms/form-layout";

type Option = { id: string; name: string };

export function StudentForm({
  classes,
  sections,
  houses,
  student,
}: {
  classes: Option[];
  sections: (Option & { classId: string })[];
  houses: Option[];
  student?: StudentInput & { id: string };
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    control,
    formState: { errors },
  } = useForm<StudentFormInput, unknown, StudentInput>({
    resolver: zodResolver(studentSchema),
    defaultValues: student ?? {
      admissionNumber: "",
      firstName: "",
      lastName: "",
      gender: "MALE",
      classId: "",
      sectionId: "",
      status: "ACTIVE",
      guardians: [{ firstName: "", lastName: "", relation: "Father", phone: "", email: "", isPrimary: true }],
    },
  });

  const { fields, append, remove } = useFieldArray({ control, name: "guardians" });
  const selectedClassId = watch("classId");
  const filteredSections = sections.filter((s) => s.classId === selectedClassId);

  function onSubmit(data: StudentInput) {
    setServerError(null);
    startTransition(async () => {
      const result = student ? await updateStudent(student.id, data) : await createStudent(data);
      if (result.error) {
        setServerError(result.error);
        return;
      }
      toast.success(result.success ?? "Saved.");
      router.push(student ? `/students/${student.id}` : `/students/${"studentId" in result ? result.studentId : ""}`);
    });
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[200px_minmax(0,1fr)]">
      <FormSectionNav sections={[{ id: "details", title: "Student Details", icon: IdCard }, { id: "contact", title: "Contact & Emergency", icon: Phone }, { id: "guardians", title: "Parents / Guardians", icon: Users }]} />
    <form onSubmit={handleSubmit(onSubmit)} className="min-w-0 space-y-5">
      {serverError ? (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{serverError}</AlertDescription>
        </Alert>
      ) : null}

      <FormSection id="details" title="Student Details" description="Identity, class placement and admission." icon={IdCard} contentClassName="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
            <Label>Admission Number</Label>
            <Input {...register("admissionNumber")} />
            {errors.admissionNumber ? (
              <p className="text-sm text-destructive">{errors.admissionNumber.message}</p>
            ) : null}
          </div>
          <div className="space-y-2">
            <Label>Date of Birth</Label>
            <Input
              type="date"
              defaultValue={student ? new Date(student.dob).toISOString().slice(0, 10) : undefined}
              {...register("dob")}
            />
            {errors.dob ? <p className="text-sm text-destructive">{errors.dob.message}</p> : null}
          </div>
          <div className="space-y-2">
            <Label>Gender</Label>
            <Select
              defaultValue={student?.gender ?? "MALE"}
              onValueChange={(v) => v && setValue("gender", v as StudentInput["gender"])}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="MALE">Male</SelectItem>
                <SelectItem value="FEMALE">Female</SelectItem>
                <SelectItem value="OTHER">Other</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Admission Date</Label>
            <Input
              type="date"
              defaultValue={student ? new Date(student.admissionDate).toISOString().slice(0, 10) : undefined}
              {...register("admissionDate")}
            />
            {errors.admissionDate ? (
              <p className="text-sm text-destructive">{errors.admissionDate.message}</p>
            ) : null}
          </div>

          <div className="space-y-2">
            <Label>Class</Label>
            <Select
              defaultValue={student?.classId}
              onValueChange={(v) => {
                if (!v) return;
                setValue("classId", v);
                setValue("sectionId", "");
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select class" />
              </SelectTrigger>
              <SelectContent>
                {classes.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.classId ? <p className="text-sm text-destructive">{errors.classId.message}</p> : null}
          </div>
          <div className="space-y-2">
            <Label>Section</Label>
            <Select
              value={watch("sectionId")}
              disabled={!selectedClassId}
              onValueChange={(v) => v && setValue("sectionId", v)}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select section" />
              </SelectTrigger>
              <SelectContent>
                {filteredSections.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.sectionId ? <p className="text-sm text-destructive">{errors.sectionId.message}</p> : null}
          </div>
          <div className="space-y-2">
            <Label>Roll Number (optional)</Label>
            <Input {...register("rollNumber")} />
          </div>
          {houses.length > 0 ? (
            <div className="space-y-2">
              <Label>House (optional)</Label>
              <Select defaultValue={student?.houseId} onValueChange={(v) => setValue("houseId", v ?? undefined)}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select house" />
                </SelectTrigger>
                <SelectContent>
                  {houses.map((h) => (
                    <SelectItem key={h.id} value={h.id}>
                      {h.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div className="space-y-2">
            <Label>Blood Group (optional)</Label>
            <Input placeholder="e.g. O+" {...register("bloodGroup")} />
          </div>
        </FormSection>

      <FormSection id="contact" title="Contact & Emergency" description="How to reach the student and who to call in an emergency." icon={Phone} contentClassName="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label>Student Phone (optional)</Label>
            <PhoneInput aria-invalid={!!errors.phone} {...register("phone")} />
            {errors.phone ? <p className="text-sm text-destructive">{errors.phone.message}</p> : null}
          </div>
          <div className="space-y-2">
            <Label>Student Email (optional)</Label>
            <Input type="email" {...register("email")} />
            {errors.email ? <p className="text-sm text-destructive">{errors.email.message}</p> : null}
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label>Address (optional)</Label>
            <Textarea rows={2} {...register("address")} />
          </div>
          <div className="space-y-2">
            <Label>Emergency Contact Name (optional)</Label>
            <Input {...register("emergencyContactName")} />
          </div>
          <div className="space-y-2">
            <Label>Emergency Contact Phone (optional)</Label>
            <PhoneInput aria-invalid={!!errors.emergencyContactPhone} {...register("emergencyContactPhone")} />
            {errors.emergencyContactPhone ? (
              <p className="text-sm text-destructive">{errors.emergencyContactPhone.message}</p>
            ) : null}
          </div>
        </FormSection>

      <FormSection
        id="guardians" title="Parents / Guardians" description="At least one guardian; mark who is the primary contact." icon={Users} contentClassName="space-y-4"
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => append({ firstName: "", lastName: "", relation: "Mother", phone: "", email: "", isPrimary: false })}
          >
            <Plus className="h-4 w-4" /> Add Guardian
          </Button>
        }
      >
          {errors.guardians?.message ? (
            <p className="text-sm text-destructive">{errors.guardians.message}</p>
          ) : null}
          {fields.map((field, index) => {
            const err = errors.guardians?.[index];
            const isPrimary = watch(`guardians.${index}.isPrimary`);
            const relation = watch(`guardians.${index}.relation`);
            return (
              <div key={field.id} className="overflow-hidden rounded-lg border">
                <div className="flex items-center justify-between gap-3 border-b bg-muted/30 px-4 py-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-sm font-medium">{relation?.trim() || `Guardian ${index + 1}`}</span>
                    {isPrimary ? (
                      <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary">
                        Primary contact
                      </span>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id={`primary-${index}`}
                        checked={isPrimary}
                        onCheckedChange={(checked) => {
                          // Only one primary contact: ticking one clears the rest.
                          if (checked) fields.forEach((_, i) => setValue(`guardians.${i}.isPrimary`, i === index));
                          else setValue(`guardians.${index}.isPrimary`, false);
                        }}
                      />
                      <Label htmlFor={`primary-${index}`} className="text-xs font-normal">
                        Primary
                      </Label>
                    </div>
                    {fields.length > 1 ? (
                      <Button type="button" variant="ghost" size="icon" aria-label="Remove guardian" onClick={() => remove(index)}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    ) : null}
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">First Name</Label>
                    <Input aria-invalid={!!err?.firstName} {...register(`guardians.${index}.firstName`)} />
                    {err?.firstName ? <p className="text-xs text-destructive">{err.firstName.message}</p> : null}
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Last Name</Label>
                    <Input aria-invalid={!!err?.lastName} {...register(`guardians.${index}.lastName`)} />
                    {err?.lastName ? <p className="text-xs text-destructive">{err.lastName.message}</p> : null}
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Relation</Label>
                    <Input
                      list="guardian-relations"
                      placeholder="Father / Mother / Guardian"
                      aria-invalid={!!err?.relation}
                      {...register(`guardians.${index}.relation`)}
                    />
                    {err?.relation ? <p className="text-xs text-destructive">{err.relation.message}</p> : null}
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Phone</Label>
                    <PhoneInput aria-invalid={!!err?.phone} {...register(`guardians.${index}.phone`)} />
                    {err?.phone ? <p className="text-xs text-destructive">{err.phone.message}</p> : null}
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Email (for parent portal)</Label>
                    <Input
                      type="email"
                      placeholder="parent@example.com"
                      aria-invalid={!!err?.email}
                      {...register(`guardians.${index}.email`)}
                    />
                    {err?.email ? (
                      <p className="text-xs text-destructive">{err.email.message}</p>
                    ) : (
                      <p className="text-xs text-muted-foreground">Needed to give this parent a login.</p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Occupation (optional)</Label>
                    <Input {...register(`guardians.${index}.occupation`)} />
                  </div>
                </div>
              </div>
            );
          })}
          <datalist id="guardian-relations">
            <option value="Father" />
            <option value="Mother" />
            <option value="Guardian" />
            <option value="Grandparent" />
            <option value="Sibling" />
          </datalist>
        </FormSection>

      <FormActions hint="Fields marked optional can be filled in later.">
          <Button type="button" variant="outline" onClick={() => router.back()}>
            Cancel
          </Button>
          <Button type="submit" loading={isPending}>
            {isPending ? "Saving…" : student ? "Save Changes" : "Admit Student"}
          </Button>
      </FormActions>
    </form>
    </div>
  );
}
