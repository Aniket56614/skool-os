"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Copy } from "lucide-react";
import type { SchoolPlan } from "@prisma/client";
import { approveTrialRequest, rejectTrialRequest } from "@/actions/trials";
import { PLAN_LABELS, SCHOOL_PLANS } from "@/lib/plans";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const SELECT_CLASS =
  "h-9 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

type Credentials = { schoolId: string; email: string; password: string; emailSent: boolean };

/** Approve (into a trial school) or reject one pending trial request. */
export function TrialRequestActions({ id, schoolName, contactName }: { id: string; schoolName: string; contactName: string }) {
  const router = useRouter();
  const [first, ...rest] = contactName.trim().split(/\s+/);
  const [open, setOpen] = useState<"approve" | "reject" | null>(null);
  const [values, setValues] = useState({
    schoolName,
    adminFirstName: first ?? "",
    adminLastName: rest.join(" "),
    plan: "ADVANCED" as SchoolPlan,
    trialDays: "14",
  });
  const [note, setNote] = useState("");
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const [isPending, startTransition] = useTransition();

  return (
    <div className="flex gap-2">
      <Button size="sm" onClick={() => setOpen("approve")}>
        <Check /> Approve
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setOpen("reject")}>
        Reject
      </Button>

      <Dialog open={open === "approve"} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Start a trial for {schoolName}</DialogTitle>
            <DialogDescription>Creates the school with the requester as its School Admin and emails them their sign-in.</DialogDescription>
          </DialogHeader>
          <form
            className="grid grid-cols-1 gap-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              startTransition(async () => {
                const result = await approveTrialRequest(id, { ...values, trialDays: Number(values.trialDays) });
                if (result.error) return void toast.error(result.error);
                toast.success(result.success);
                setOpen(null);
                if (result.schoolId && result.adminEmail && result.tempPassword) {
                  setCredentials({ schoolId: result.schoolId, email: result.adminEmail, password: result.tempPassword, emailSent: !!result.emailSent });
                }
              });
            }}
          >
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor={`tr-school-${id}`}>School name</Label>
              <Input id={`tr-school-${id}`} value={values.schoolName} onChange={(e) => setValues((v) => ({ ...v, schoolName: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`tr-first-${id}`}>Admin first name</Label>
              <Input id={`tr-first-${id}`} value={values.adminFirstName} onChange={(e) => setValues((v) => ({ ...v, adminFirstName: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`tr-last-${id}`}>Admin last name</Label>
              <Input id={`tr-last-${id}`} value={values.adminLastName} onChange={(e) => setValues((v) => ({ ...v, adminLastName: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`tr-plan-${id}`}>Trial plan</Label>
              <select id={`tr-plan-${id}`} className={SELECT_CLASS} value={values.plan} onChange={(e) => setValues((v) => ({ ...v, plan: e.target.value as SchoolPlan }))}>
                {SCHOOL_PLANS.map((p) => (
                  <option key={p} value={p}>
                    {PLAN_LABELS[p]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor={`tr-days-${id}`}>Trial length (days)</Label>
              <Input id={`tr-days-${id}`} type="number" min={1} max={90} value={values.trialDays} onChange={(e) => setValues((v) => ({ ...v, trialDays: e.target.value }))} />
            </div>
            <DialogFooter className="sm:col-span-2">
              <Button type="submit" loading={isPending}>
                Create school
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={open === "reject"} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject the request from {schoolName}?</DialogTitle>
            <DialogDescription>Nothing is sent to them; the note is for the platform team.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              startTransition(async () => {
                const result = await rejectTrialRequest(id, note);
                if (result.error) return void toast.error(result.error);
                toast.success(result.success);
                setOpen(null);
              });
            }}
          >
            <div className="space-y-2">
              <Label htmlFor={`tr-note-${id}`}>Note (optional)</Label>
              <Input id={`tr-note-${id}`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Duplicate, spam, not a school" />
            </div>
            <DialogFooter>
              <Button type="submit" variant="destructive" loading={isPending}>
                Reject
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!credentials} onOpenChange={(o) => !o && setCredentials(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Trial school created</DialogTitle>
            <DialogDescription>
              {credentials?.emailSent
                ? "The sign-in details were emailed to the admin. You can also share them yourself."
                : "The email could not be sent. Share these sign-in details with the admin yourself."}
            </DialogDescription>
          </DialogHeader>
          {credentials ? (
            <div className="space-y-2 rounded-lg border bg-muted/40 p-3 font-mono text-sm">
              <p>Email: {credentials.email}</p>
              <p>Password: {credentials.password}</p>
            </div>
          ) : null}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                if (!credentials) return;
                navigator.clipboard?.writeText(`Email: ${credentials.email}\nPassword: ${credentials.password}`).then(() => toast.success("Copied."));
              }}
            >
              <Copy /> Copy
            </Button>
            <Button onClick={() => credentials && router.push(`/platform/schools/${credentials.schoolId}`)}>Open school</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
