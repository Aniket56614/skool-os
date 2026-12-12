"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { updateSchoolProfile } from "@/actions/platform-admin";
import type { SchoolProfileInput } from "@/lib/validations/platform";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Label } from "@/components/ui/label";

const FIELDS: { key: keyof SchoolProfileInput; label: string; wide?: boolean; type?: string }[] = [
  { key: "name", label: "School name", wide: true },
  { key: "address", label: "Address", wide: true },
  { key: "city", label: "City" },
  { key: "state", label: "State" },
  { key: "pincode", label: "PIN code" },
  { key: "phone", label: "Phone" },
  { key: "email", label: "Email", type: "email" },
  { key: "website", label: "Website" },
  { key: "gstin", label: "GSTIN (printed on invoices)" },
];

export function SchoolProfileForm({ schoolId, initial }: { schoolId: string; initial: SchoolProfileInput }) {
  const [values, setValues] = useState(initial);
  const [isPending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const result = await updateSchoolProfile(schoolId, values);
      if (result.error) toast.error(result.error);
      else toast.success(result.success);
    });
  }

  return (
    <form onSubmit={onSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {FIELDS.map((f) => (
        <div key={f.key} className={f.wide ? "space-y-2 sm:col-span-2" : "space-y-2"}>
          <Label htmlFor={`school-${f.key}`}>{f.label}</Label>
          {f.key === "phone" ? (
            <PhoneInput
              id={`school-${f.key}`}
              value={values[f.key] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
            />
          ) : (
            <Input
              id={`school-${f.key}`}
              type={f.type ?? "text"}
              value={values[f.key] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
            />
          )}
        </div>
      ))}
      <div className="sm:col-span-2">
        <Button type="submit" size="sm" loading={isPending}>
          Save profile
        </Button>
      </div>
    </form>
  );
}
