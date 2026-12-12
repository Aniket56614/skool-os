"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import type { PlatformRole } from "@prisma/client";
import { Copy, UserPlus } from "lucide-react";
import {
  inviteSuperAdmin,
  resendSuperAdminInvite,
  setSuperAdminActive,
  setSuperAdminRole,
  type InviteResult,
} from "@/actions/platform-team";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusBadge } from "@/components/shared/status-badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PlatformSection, ROW_FX } from "./platform-ui";

const SELECT_CLASS =
  "h-8 rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

const ROLES: { value: PlatformRole; label: string; hint: string }[] = [
  { value: "OWNER", label: "Owner", hint: "Everything, including billing and managing Super Admins" },
  { value: "SUPPORT", label: "Support", hint: "Support login, school admins, tickets, announcements" },
  { value: "BILLING", label: "Billing", hint: "Plans, limits, prices and invoices" },
];

export type TeamMember = {
  id: string;
  email: string;
  role: PlatformRole;
  isActive: boolean;
  lastLoginAt: string | null;
  isMe: boolean;
};

export function TeamPanel({ members }: { members: TeamMember[] }) {
  const [isPending, startTransition] = useTransition();
  const [credentials, setCredentials] = useState<{ email: string; password: string; emailSent: boolean } | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<PlatformRole>("SUPPORT");

  function run(action: () => Promise<InviteResult>, after?: () => void) {
    startTransition(async () => {
      const result = await action();
      if (result.error) return void toast.error(result.error);
      if (result.email && result.tempPassword) setCredentials({ email: result.email, password: result.tempPassword, emailSent: !!result.emailSent });
      else toast.success(result.success);
      after?.();
    });
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      <PlatformSection flush title="Members" count={members.length}>
        <ul className="divide-y divide-border text-sm">
          {members.map((m) => (
            <li key={m.id} className={`flex flex-col gap-3 px-4 py-3.5 sm:px-5 lg:flex-row lg:items-center lg:justify-between ${ROW_FX}`}>
              <div className="flex min-w-0 items-center gap-3">
                <span
                  aria-hidden
                  className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted/60 text-sm font-semibold text-muted-foreground uppercase ring-1 ring-border ring-inset"
                >
                  {m.email.charAt(0)}
                </span>
                <div className="min-w-0">
                  <p className="font-medium wrap-anywhere">
                    {m.email}
                    {m.isMe ? <span className="font-normal text-muted-foreground"> (you)</span> : null}
                  </p>
                  <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
                    {m.lastLoginAt ? `signed in ${formatDistanceToNow(new Date(m.lastLoginAt), { addSuffix: true })}` : "never signed in"}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pl-12 lg:justify-end lg:pl-0">
                <StatusBadge status={m.isActive ? "ACTIVE" : "INACTIVE"} label={m.isActive ? "Active" : "Inactive"} />
                <select
                  aria-label={`Role for ${m.email}`}
                  className={SELECT_CLASS}
                  value={m.role}
                  disabled={m.isMe || isPending}
                  onChange={(e) => run(() => setSuperAdminRole(m.id, e.target.value as PlatformRole))}
                >
                  {ROLES.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
                {!m.isMe ? (
                  <>
                    {!m.lastLoginAt ? (
                      <Button size="sm" variant="outline" disabled={isPending} onClick={() => run(() => resendSuperAdminInvite(m.id))}>
                        Resend invite
                      </Button>
                    ) : null}
                    <Button size="sm" variant="ghost" disabled={isPending} onClick={() => run(() => setSuperAdminActive(m.id, !m.isActive))}>
                      {m.isActive ? "Deactivate" : "Reactivate"}
                    </Button>
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </PlatformSection>

      <PlatformSection title="Invite a Super Admin" description="They get an email with a temporary password and choose their own password on first sign-in.">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => inviteSuperAdmin({ email, platformRole: role }), () => setEmail(""));
          }}
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="invite-email">Email</Label>
              <Input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-role">Role</Label>
              <select id="invite-role" className={`${SELECT_CLASS} h-9 w-full`} value={role} onChange={(e) => setRole(e.target.value as PlatformRole)}>
                {ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">{ROLES.find((r) => r.value === role)?.hint}</p>
            </div>
          </div>
          <Button type="submit" size="sm" loading={isPending} className="max-sm:w-full">
            <UserPlus /> Invite
          </Button>
        </form>
      </PlatformSection>

      <Dialog open={!!credentials} onOpenChange={(open) => !open && setCredentials(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Login details</DialogTitle>
            <DialogDescription>
              {credentials?.emailSent
                ? `Emailed to ${credentials.email}. They'll set a new password when they sign in.`
                : "The email could not be sent. Share these details securely."}
            </DialogDescription>
          </DialogHeader>
          {credentials ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 p-4 text-sm">
              <span className="min-w-0 text-muted-foreground wrap-anywhere">{credentials.email}</span>
              <span className="flex items-center gap-2">
                <code className="rounded bg-background px-2 py-1 font-mono">{credentials.password}</code>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Copy password"
                  onClick={() => navigator.clipboard.writeText(credentials.password).then(() => toast.success("Copied"))}
                >
                  <Copy className="h-4 w-4" />
                </Button>
              </span>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
