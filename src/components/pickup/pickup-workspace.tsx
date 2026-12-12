"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Panel } from "@/components/shared/panel";
import { createPickupPass, verifyPickupPass, confirmPickup, revokePickupPass } from "@/actions/pickup";
import { pickupStatus } from "@/lib/pickup";

type Verified = NonNullable<Awaited<ReturnType<typeof verifyPickupPass>>["pass"]>;
type PassRow = { id: string; studentName: string; collectorName: string; relation: string; status: string; expiresAt: string; createdAt: string; collectedAt: string | null; issuedByName: string };
const dateTime = (value: string) => new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
export function PickupWorkspace({ students, passes, canManage, canCreate, search }: {
  students: { id: string; name: string; classLabel: string; admissionNumber: string }[]; passes: PassRow[]; canManage: boolean; canCreate: boolean; search: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [issued, setIssued] = useState<{ code: string; expiresAt: string } | null>(null);
  const [code, setCode] = useState("");
  const [verified, setVerified] = useState<Verified | null>(null);
  const [identity, setIdentity] = useState(false);
  const [status, setStatus] = useState("");
  function issue(form: FormData) {
    startTransition(async () => {
      const result = await createPickupPass(Object.fromEntries(form));
      setStatus(result.error ?? result.success ?? "");
      if (result.error) { toast.error(result.error); return; }
      if (result.code && result.expiresAt) setIssued({ code: result.code, expiresAt: result.expiresAt });
      setVerified(null); setIdentity(false); router.refresh(); toast.success("Pickup pass created.");
    });
  }
  function verify() {
    startTransition(async () => {
      setVerified(null); setIdentity(false);
      const result = await verifyPickupPass(code);
      if (result.error) { setStatus(result.error); toast.error(result.error); return; }
      if (result.pass) { setVerified(result.pass); setStatus("Pass found. Check the collector's identity before confirming the handover."); }
    });
  }
  function collect() {
    startTransition(async () => {
      const result = await confirmPickup(code, identity);
      setStatus(result.error ?? result.success ?? "");
      setVerified(null); setIdentity(false);
      if (result.error) toast.error(result.error); else { toast.success(result.success); setCode(""); router.refresh(); }
    });
  }
  return <div className="space-y-5">
    <Panel title="How to use" description={canManage ? "School office and authorised gate staff" : canCreate ? "Parents and guardians" : "Student pickup information"}>
      <p className="text-sm text-muted-foreground">{canManage ? "Record the guardian's authorisation, create a pass and share the code with the collector. At the gate, enter the code, check the collector's identity, then confirm handover. Creating a replacement revokes the earlier pass." : canCreate ? "Choose your child and authorise the named collector. Share the one-time code with that person. School staff must verify their identity before releasing the student. You can revoke a pending pass below." : "View the pickup arrangements created by your parent or guardian, including the collector, relationship and pass status. Students cannot create or revoke pickup passes."} Passes last 15 minutes and can be used once.</p>
    </Panel>
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <Panel title={canManage ? "Office authorisation" : canCreate ? "Authorise pickup" : "Pickup details"} icon={KeyRound}>
        {canManage && <form method="get" className="mb-4 flex gap-2"><Input name="q" aria-label="Find a student" placeholder="Name or admission number" defaultValue={search} maxLength={100} /><Button type="submit" variant="outline">Find</Button></form>}
        {canCreate && students.length ? <form action={issue} className="space-y-4">
          <label className="block space-y-1 text-sm">Student<select name="studentId" required className="h-10 w-full rounded-md border border-input bg-background px-3 text-base sm:text-sm">{students.map(student => <option value={student.id} key={student.id}>{student.name} · {student.classLabel} · {student.admissionNumber}</option>)}</select></label>
          {canManage && <p className="text-xs text-muted-foreground">Showing up to 50 matching active students. Use Find to narrow the list.</p>}
          <label className="block space-y-1 text-sm">Collector&apos;s full name<Input name="collectorName" required minLength={2} maxLength={100} placeholder="As shown on their identification" /></label>
          <label className="block space-y-1 text-sm">Relationship to student<Input name="relation" required minLength={2} maxLength={60} placeholder="For example: mother, uncle" /></label>
          {canManage && <label className="block space-y-1 text-sm">Guardian authorisation record<Textarea name="authorisationNote" required minLength={5} maxLength={500} placeholder="How the guardian authorised this collector; do not include ID numbers." /></label>}
          <Button type="submit" disabled={pending}>{pending ? "Working…" : "Create pickup pass"}</Button>
        </form> : canCreate ? <p className="text-sm text-muted-foreground">{canManage ? "No active students match your search." : "No active children are linked to this account. Contact the school office."}</p> : <p className="text-sm text-muted-foreground">Pickup passes are created by your parent or guardian. Any active pickup details will appear in the history below.</p>}
        {issued && <div className="mt-5 rounded-lg border border-border-strong bg-muted/50 p-4" role="status"><p className="text-xs text-muted-foreground">One-time code · shown only on creation</p><p className="my-2 font-mono text-3xl tracking-widest" data-testid="pickup-issued-code">{issued.code}</p><p className="text-sm">Expires {dateTime(issued.expiresAt)}</p><p className="mt-2 text-xs text-muted-foreground">Share privately with the named collector. If lost, create a replacement. Revoked or collected codes will not work.</p></div>}
      </Panel>
      {canManage && <Panel title="Gate verification" icon={ShieldCheck}>
        <form onSubmit={event => { event.preventDefault(); verify(); }} className="space-y-4"><label className="block space-y-1 text-sm">Pickup code<Input value={code} onChange={event => { setCode(event.target.value); setVerified(null); setIdentity(false); }} inputMode="numeric" pattern="[0-9]{8}" maxLength={8} minLength={8} required autoComplete="off" placeholder="8-digit code" /></label><Button type="submit" disabled={pending}>Verify code</Button></form>
        {verified && <div className="mt-5 space-y-4 border-t pt-4"><div><p className="font-medium">{verified.studentName}</p><p className="text-sm text-muted-foreground">{verified.classLabel} · {verified.admissionNumber}</p></div><div><p className="text-sm text-muted-foreground">Authorised collector</p><p className="font-medium">{verified.collectorName} · {verified.relation}</p><p className="text-xs text-muted-foreground">Expires {dateTime(verified.expiresAt)}</p></div><label className="flex items-start gap-2 text-sm"><input className="mt-1 size-4 accent-primary" type="checkbox" checked={identity} onChange={event => setIdentity(event.target.checked)} />I checked the collector&apos;s identity against the authorisation and confirmed the student.</label><Button onClick={collect} disabled={pending || !identity}>Confirm handover</Button></div>}
      </Panel>}
    </div>
    <p role="status" aria-live="polite" className="text-sm">{status}</p>
    <Panel title={canCreate ? "Pickup history" : "Your pickup details"} description="Latest 50 records; expiry is shown when this page loads or refreshes">
      {passes.length ? <div className="divide-y">{passes.map(pass => { const current = pickupStatus(pass); return <div key={pass.id} className="flex flex-wrap items-start justify-between gap-3 py-4 first:pt-0 last:pb-0"><div className="space-y-1"><p className="text-sm font-medium">{pass.studentName} → {pass.collectorName}</p><p className="text-xs text-muted-foreground">{pass.relation} · {current.toLowerCase()} · {dateTime(pass.collectedAt ?? pass.createdAt)}</p><p className="text-xs text-muted-foreground">Authorised by {pass.issuedByName}</p></div>{canCreate && current === "PENDING" && <Button variant="outline" size="sm" disabled={pending} onClick={() => startTransition(async () => { const result = await revokePickupPass(pass.id); setStatus(result.error ?? result.success ?? ""); if (result.error) toast.error(result.error); else { setIssued(null); setVerified(null); router.refresh(); } })}>Revoke pass</Button>}</div>; })}</div> : <p className="text-sm text-muted-foreground">No pickup records yet.</p>}
    </Panel>
  </div>;
}
