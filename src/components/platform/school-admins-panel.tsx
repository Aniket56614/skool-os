"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import { Copy, KeyRound, Plus } from "lucide-react";
import { addSchoolAdmin, resetSchoolAdminPassword, setSchoolAdminActive, type AdminCredentialsResult } from "@/actions/platform-admin";
import { signOutUserEverywhere } from "@/actions/platform-security";
import type { SchoolAdminInput } from "@/lib/validations/platform";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Label } from "@/components/ui/label";
import { StatusBadge } from "@/components/shared/status-badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type SchoolAdminRow = {
  userId: string;
  name: string;
  email: string;
  isActive: boolean;
  lastLoginAt: string | null;
};

type Credentials = { email: string; password: string; emailSent: boolean };

function credentialsFrom(result: AdminCredentialsResult): Credentials | null {
  return result.email && result.tempPassword ? { email: result.email, password: result.tempPassword, emailSent: !!result.emailSent } : null;
}

export function SchoolAdminsPanel({ schoolId, admins }: { schoolId: string; admins: SchoolAdminRow[] }) {
  const [isPending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const [adding, setAdding] = useState(false);

  function run(userId: string, action: () => Promise<AdminCredentialsResult>) {
    setBusyId(userId);
    startTransition(async () => {
      const result = await action();
      setBusyId(null);
      if (result.error) return void toast.error(result.error);
      const creds = credentialsFrom(result);
      if (creds) setCredentials(creds);
      else if (result.success) toast.success(result.success);
    });
  }

  return (
    <div className="space-y-3">
      <ul className="divide-y divide-border rounded-lg border">
        {admins.map((a) => (
          <li key={a.userId} className="flex flex-col gap-2 p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="font-medium">
                {a.name} <span className="font-normal text-muted-foreground wrap-anywhere">· {a.email}</span>
              </p>
              <p className="text-xs text-muted-foreground">
                {a.lastLoginAt ? `Last signed in ${formatDistanceToNow(new Date(a.lastLoginAt), { addSuffix: true })}` : "Never signed in"}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
              <StatusBadge status={a.isActive ? "ACTIVE" : "INACTIVE"} label={a.isActive ? "Active" : "Inactive"} />
              {a.isActive ? (
                <Button size="sm" variant="outline" disabled={isPending} loading={busyId === a.userId} onClick={() => run(a.userId, () => resetSchoolAdminPassword(a.userId))}>
                  {busyId !== a.userId ? <KeyRound /> : null}
                  {a.lastLoginAt ? "Reset password" : "Resend welcome"}
                </Button>
              ) : null}
              {a.isActive && a.lastLoginAt ? (
                <Button size="sm" variant="ghost" disabled={isPending} onClick={() => run(a.userId, () => signOutUserEverywhere(a.userId))}>
                  Sign out everywhere
                </Button>
              ) : null}
              <Button size="sm" variant="ghost" disabled={isPending} onClick={() => run(a.userId, () => setSchoolAdminActive(a.userId, !a.isActive))}>
                {a.isActive ? "Deactivate" : "Reactivate"}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
        <Plus /> Add School Admin
      </Button>
      <p className="text-xs text-muted-foreground">To replace an admin, add the new one first, then deactivate the old login.</p>

      <AddAdminDialog
        open={adding}
        onOpenChange={setAdding}
        onAdd={(input) =>
          new Promise<void>((resolve) => {
            startTransition(async () => {
              const result = await addSchoolAdmin(schoolId, input);
              resolve();
              if (result.error) return void toast.error(result.error);
              setAdding(false);
              const creds = credentialsFrom(result);
              if (creds) setCredentials(creds);
            });
          })
        }
        isPending={isPending}
      />

      <Dialog open={!!credentials} onOpenChange={(open) => !open && setCredentials(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New login details</DialogTitle>
            <DialogDescription>
              {credentials?.emailSent
                ? `These were emailed to ${credentials.email}. They must choose a new password when they sign in.`
                : "The email could not be sent. Share these details with the admin securely."}
            </DialogDescription>
          </DialogHeader>
          {credentials ? (
            <div className="space-y-3 rounded-lg border bg-muted/40 p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-muted-foreground">Email</span>
                <span className="min-w-0 font-medium wrap-anywhere">{credentials.email}</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-muted-foreground">Temporary password</span>
                <div className="flex items-center gap-2">
                  <code className="rounded bg-background px-2 py-1 font-mono">{credentials.password}</code>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Copy password"
                    onClick={() => {
                      navigator.clipboard.writeText(credentials.password);
                      toast.success("Copied");
                    }}
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AddAdminDialog({
  open,
  onOpenChange,
  onAdd,
  isPending,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: (input: SchoolAdminInput) => Promise<void>;
  isPending: boolean;
}) {
  const [values, setValues] = useState<SchoolAdminInput>({ firstName: "", lastName: "", email: "", phone: "" });
  const field = (key: keyof SchoolAdminInput, label: string, type = "text") => (
    <div className="space-y-2">
      <Label htmlFor={`new-admin-${key}`}>{label}</Label>
      {key === "phone" ? (
        <PhoneInput id={`new-admin-${key}`} value={values[key] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))} />
      ) : (
        <Input id={`new-admin-${key}`} type={type} value={values[key] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))} />
      )}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add School Admin</DialogTitle>
          <DialogDescription>Creates a School Admin login and emails them a temporary password.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            onAdd(values).then(() => setValues({ firstName: "", lastName: "", email: "", phone: "" }));
          }}
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {field("firstName", "First name")}
            {field("lastName", "Last name")}
          </div>
          {field("email", "Email", "email")}
          {field("phone", "Phone (optional)")}
          <DialogFooter>
            <Button type="submit" loading={isPending}>
              Add admin
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
