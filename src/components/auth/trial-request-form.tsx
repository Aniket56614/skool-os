"use client";

import { useState, useTransition } from "react";
import { CheckCircle2 } from "lucide-react";
import { submitTrialRequest, type TrialRequestInput } from "@/actions/trials";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";

type Values = Omit<TrialRequestInput, "studentCount"> & { studentCount: string };

const EMPTY: Values = { schoolName: "", contactName: "", email: "", phone: "", city: "", state: "", studentCount: "", message: "", website: "" };

export function TrialRequestForm({ kind = "trial" }: { kind?: "trial" | "demo" }) {
  const [values, setValues] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const set = (key: keyof Values) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValues((v) => ({ ...v, [key]: e.target.value }));

  if (done) {
    return (
      <Alert>
        <CheckCircle2 className="h-4 w-4" />
        <AlertDescription>{done}</AlertDescription>
      </Alert>
    );
  }

  return (
    <form
      className="space-y-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startTransition(async () => {
          const result = await submitTrialRequest({ ...values, kind, studentCount: values.studentCount ? Number(values.studentCount) : null });
          if (result.error) setError(result.error);
          else setDone(result.success ?? "Thanks!");
        });
      }}
    >
      {/* Fields pair up so the whole form fits a laptop screen without scrolling. */}
      <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="tr-school">School name</Label>
          <Input id="tr-school" value={values.schoolName} onChange={set("schoolName")} required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="tr-name">Your name</Label>
          <Input id="tr-name" autoComplete="name" value={values.contactName} onChange={set("contactName")} required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="tr-email">Email</Label>
          <Input id="tr-email" type="email" autoComplete="email" value={values.email} onChange={set("email")} required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="tr-phone">Mobile</Label>
          <PhoneInput id="tr-phone" autoComplete="tel-national" value={values.phone} onChange={set("phone")} required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="tr-students">Students (roughly)</Label>
          <Input id="tr-students" type="number" min={1} inputMode="numeric" value={values.studentCount} onChange={set("studentCount")} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="tr-city">City</Label>
          <Input id="tr-city" value={values.city} onChange={set("city")} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="tr-state">State</Label>
          <Input id="tr-state" value={values.state} onChange={set("state")} />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="tr-message">Anything we should know? (optional)</Label>
        <Textarea id="tr-message" rows={2} value={values.message} onChange={set("message")} />
      </div>
      {/* Honeypot: hidden from people, filled in by bots. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 overflow-hidden">
        <label htmlFor="tr-website">Website</label>
        <input id="tr-website" tabIndex={-1} autoComplete="off" value={values.website} onChange={set("website")} />
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Button type="submit" className="w-full" loading={isPending}>
        {kind === "demo" ? "Book a demo" : "Request a free trial"}
      </Button>
    </form>
  );
}
