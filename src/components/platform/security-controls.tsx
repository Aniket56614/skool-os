"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { LogOut, Unlock, Wrench } from "lucide-react";
import { setPlatformMaintenance, setSchoolReadOnly, signOutSchoolEverywhere, signOutUserEverywhere, unlockSignIn } from "@/actions/platform-security";
import { fromIstInput, istDateTime, istInputValue } from "@/lib/ist";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

type Result = { error?: string; success?: string };

function useRun() {
  const [isPending, startTransition] = useTransition();
  const run = (action: () => Promise<Result>, after?: () => void) =>
    startTransition(async () => {
      const result = await action();
      if (result.error) return void toast.error(result.error);
      if (result.success) toast.success(result.success);
      after?.();
    });
  return { isPending, run };
}

/** Ends every session of every login in a school, after a confirmation. */
export function SignOutSchoolButton({ schoolId, schoolName }: { schoolId: string; schoolName: string }) {
  const { isPending, run } = useRun();
  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button size="sm" variant="outline" loading={isPending} />}>
        {!isPending ? <LogOut /> : null}
        Sign everyone out
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Sign everyone at {schoolName} out?</AlertDialogTitle>
          <AlertDialogDescription>
            Every staff, student and parent login at this school is signed out on every device. They can sign straight back in with their
            password. Use this after a suspected account compromise.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => run(() => signOutSchoolEverywhere(schoolId))}>Sign everyone out</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function SignOutUserButton({ userId }: { userId: string }) {
  const { isPending, run } = useRun();
  return (
    <Button size="sm" variant="ghost" loading={isPending} onClick={() => run(() => signOutUserEverywhere(userId))}>
      Sign out everywhere
    </Button>
  );
}

export function UnlockButton({ kind, value }: { kind: "email" | "ip"; value: string }) {
  const { isPending, run } = useRun();
  return (
    <Button size="sm" variant="outline" loading={isPending} onClick={() => run(() => unlockSignIn({ kind, value }))}>
      {!isPending ? <Unlock /> : null}
      Unlock
    </Button>
  );
}

/**
 * Start or end a read-only maintenance window, for one school (`schoolId`) or
 * for the whole platform. Times are entered and shown in Indian time.
 */
export function MaintenanceForm({
  schoolId,
  until,
  message,
  now,
}: {
  schoolId?: string;
  /** ISO time the current window ends, if one is running. */
  until: string | null;
  message: string | null;
  /** The server's render time (ms), so server and browser start from the same suggested end time. */
  now: number;
}) {
  const active = !!until && new Date(until).getTime() > now;
  const [ends, setEnds] = useState(() => istInputValue(new Date(now + 2 * 3_600_000)));
  const [text, setText] = useState(message ?? "");
  const { isPending, run } = useRun();
  const save = (input: { until: string; message?: string }) => run(() => (schoolId ? setSchoolReadOnly(schoolId, input) : setPlatformMaintenance(input)));

  if (active) {
    return (
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm">
          <span className="font-medium text-destructive">Read-only now</span>
          <span className="text-muted-foreground"> until {istDateTime(until!)}</span>
          {message ? <span className="block text-muted-foreground">“{message}”</span> : null}
        </p>
        <Button size="sm" variant="outline" loading={isPending} onClick={() => save({ until: "" })}>
          End maintenance now
        </Button>
      </div>
    );
  }

  return (
    <form
      className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        const date = fromIstInput(ends);
        if (!date) return void toast.error("Enter a valid end time.");
        save({ until: date.toISOString(), message: text });
      }}
    >
      <div className="space-y-2">
        <Label htmlFor={`mnt-until-${schoolId ?? "all"}`}>Read-only until (Indian time)</Label>
        <Input id={`mnt-until-${schoolId ?? "all"}`} type="datetime-local" value={ends} onChange={(e) => setEnds(e.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`mnt-msg-${schoolId ?? "all"}`}>Message (optional)</Label>
        <Input id={`mnt-msg-${schoolId ?? "all"}`} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Upgrading the database, back by 6pm" />
      </div>
      <Button type="submit" size="sm" variant="outline" loading={isPending}>
        {!isPending ? <Wrench /> : null}
        Start maintenance
      </Button>
    </form>
  );
}
