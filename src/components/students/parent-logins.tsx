"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  enableParentLogins,
  previewParentLogins,
  type ParentLoginBatchResult,
  type ParentLoginPreview,
} from "@/actions/portal-access";
import { toCsv } from "@/lib/import";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ChevronDown, KeyRound, Loader2 } from "lucide-react";

const BATCH = 10;

type RunState = ParentLoginBatchResult & { done: number; total: number };

/**
 * Creates parent logins for a list of guardian emails a few at a time (each
 * login hashes a password and sends an email), keeping a running tally.
 */
export function useParentLoginRun() {
  const router = useRouter();
  const [state, setState] = useState<RunState | null>(null);
  const [running, setRunning] = useState(false);

  async function run(emails: string[]) {
    setRunning(true);
    let tally: RunState = { created: [], linked: 0, skipped: [], done: 0, total: emails.length };
    setState(tally);
    try {
      for (let i = 0; i < emails.length; i += BATCH) {
        const chunk = emails.slice(i, i + BATCH);
        const r = await enableParentLogins(chunk);
        tally = {
          created: [...tally.created, ...r.created],
          linked: tally.linked + r.linked,
          skipped: [...tally.skipped, ...r.skipped],
          done: tally.done + chunk.length,
          total: emails.length,
        };
        setState(tally);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not finish creating logins.");
    } finally {
      setRunning(false);
      router.refresh();
    }
    return tally;
  }

  return { state, running, run, reset: () => setState(null) };
}

function downloadLogins(state: RunState) {
  const rows = [["name", "email", "tempPassword", "emailed"], ...state.created.map((c) => [c.name, c.email, c.tempPassword, c.emailSent ? "yes" : "no"])];
  const url = URL.createObjectURL(new Blob([`﻿${toCsv(rows)}`], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `parent-logins-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Progress and outcome of a parent-login run, with the passwords to download if any email failed. */
export function ParentLoginRunSummary({ state, running }: { state: RunState; running: boolean }) {
  const notEmailed = state.created.filter((c) => !c.emailSent).length;
  return (
    <div className="space-y-3">
      {running ? (
        <div className="space-y-1.5">
          <p className="text-sm text-muted-foreground">
            Creating parent logins… {state.done} of {state.total}
          </p>
          <Progress value={state.total ? (state.done / state.total) * 100 : 0} />
        </div>
      ) : null}
      {state.done > 0 ? (
        <Alert>
          <KeyRound className="h-4 w-4" />
          <AlertDescription className="space-y-2">
            <p>
              {state.created.length} parent login(s) created
              {state.linked > 0 ? `, ${state.linked} existing login(s) now cover more children` : ""}
              {state.skipped.length > 0 ? `, ${state.skipped.length} skipped` : ""}.
              {state.created.length > 0
                ? notEmailed === 0
                  ? " Every new login was emailed its temporary password."
                  : ` ${notEmailed} email(s) could not be sent. Download the passwords and share them; they won't be shown again.`
                : ""}
            </p>
            {notEmailed > 0 ? (
              <Button size="sm" variant="outline" onClick={() => downloadLogins(state)}>
                Download logins
              </Button>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}
      {state.skipped.length > 0 ? (
        <div className="max-h-40 overflow-auto rounded-lg border p-3 text-sm">
          {state.skipped.map((s) => (
            <p key={s.email} className="text-muted-foreground">
              {s.email}: {s.reason}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

const SELECT_CLASS =
  "h-10 w-full cursor-pointer appearance-none rounded-lg border border-input bg-card px-3 pr-9 text-sm shadow-card outline-none hover:border-border-strong focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25";

function ScopeSelect({ id, label, value, onChange, options, allLabel }: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { id: string; name: string }[];
  allLabel: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={SELECT_CLASS}>
          <option value="">{allLabel}</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
      </div>
    </div>
  );
}

/** "Parent logins" on the Students list: give every family in a class, section or the whole school a login. */
export function ParentLoginsDialog({
  classes,
  sections,
  initialClassId = "",
  initialSectionId = "",
}: {
  classes: { id: string; name: string }[];
  sections: { id: string; name: string; classId: string }[];
  initialClassId?: string;
  initialSectionId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [classId, setClassId] = useState(initialClassId);
  const [sectionId, setSectionId] = useState(initialSectionId);
  const [preview, setPreview] = useState<ParentLoginPreview | null>(null);
  const [loading, startLoading] = useTransition();
  const { state, running, run, reset } = useParentLoginRun();

  useEffect(() => {
    if (!open || running) return;
    startLoading(async () => {
      try {
        setPreview(await previewParentLogins({ classId: classId || undefined, sectionId: sectionId || undefined }));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not count families.");
      }
    });
    // Re-count after a run finishes too, so the numbers reflect what's left.
  }, [open, classId, sectionId, running]);

  const classSections = sections.filter((s) => s.classId === classId);
  const scopeLabel = sectionId
    ? `${classes.find((c) => c.id === classId)?.name ?? ""}-${classSections.find((s) => s.id === sectionId)?.name ?? ""}`
    : classId
      ? (classes.find((c) => c.id === classId)?.name ?? "this class")
      : "the whole school";

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (running) return;
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <KeyRound className="h-4 w-4" /> Parent logins
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Enable parent logins</DialogTitle>
          <DialogDescription>
            Each guardian email on file gets one login, emailed with a temporary password. A parent with several children here gets a single login
            that covers all of them.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-2">
          <ScopeSelect
            id="pl-class"
            label="Class"
            value={classId}
            allLabel="Whole school"
            options={classes}
            onChange={(v) => {
              setClassId(v);
              setSectionId("");
            }}
          />
          <ScopeSelect id="pl-section" label="Section" value={sectionId} allLabel="All sections" options={classId ? classSections : []} onChange={setSectionId} />
        </div>

        {preview ? (
          <ul className="space-y-1 text-sm text-muted-foreground">
            <li>
              <span className="font-medium text-foreground">{preview.emails.length}</span> famil{preview.emails.length === 1 ? "y" : "ies"} in {scopeLabel}{" "}
              can be given a login
            </li>
            {preview.alreadyEnabled > 0 ? <li>{preview.alreadyEnabled} guardian(s) already have one</li> : null}
            {preview.withoutEmail > 0 ? <li>{preview.withoutEmail} guardian(s) have no email on file, so they are left out</li> : null}
          </ul>
        ) : null}

        {state ? <ParentLoginRunSummary state={state} running={running} /> : null}

        <div className="flex justify-end">
          <Button disabled={running || loading || !preview || preview.emails.length === 0} onClick={() => preview && void run(preview.emails)}>
            {running || loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
            {preview && preview.emails.length > 0 ? `Enable ${preview.emails.length} login(s)` : "Nothing to enable"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
