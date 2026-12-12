import Link from "next/link";
import { format, formatDistanceToNow } from "date-fns";
import { LifeBuoy } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import {
  NewTicketForm,
  SupportAccessPolicyForm,
  SupportRequestActions,
} from "@/components/support/ticket-components";
import { TICKET_STATUS_LABELS, TICKET_TONES } from "@/components/support/ticket-thread";

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="surface p-4 sm:p-5">
      <h2 className="text-base font-semibold">{title}</h2>
      {description ? <p className="mt-0.5 text-sm text-muted-foreground">{description}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export default async function HelpPage() {
  const session = await requirePermission("support.tickets");
  if (!session.schoolId) return null;
  const schoolId = session.schoolId;

  const [tickets, school, requests, sessions] = await Promise.all([
    prisma.supportTicket.findMany({ where: { schoolId }, orderBy: { lastMessageAt: "desc" }, take: 50 }),
    prisma.school.findUniqueOrThrow({ where: { id: schoolId }, select: { supportAccess: true } }),
    prisma.supportAccessRequest.findMany({ where: { schoolId }, orderBy: { createdAt: "desc" }, take: 10 }),
    prisma.supportSession.findMany({ where: { schoolId }, orderBy: { startedAt: "desc" }, take: 10 }),
  ]);
  const pending = requests.filter((r) => r.status === "PENDING");

  return (
    <div className="space-y-5">
      <PageHeader icon={LifeBuoy} tone="blue" title="Help & Support" description="Ask platform support for help, and decide when they may sign in to your school." />

      {pending.length > 0 ? (
        <Section title="Access requests" description="Platform support is asking to sign in to your school.">
          <ul className="divide-y divide-border rounded-lg border text-sm">
            {pending.map((r) => (
              <li key={r.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p>
                    <span className="font-medium">{r.superAdminName}</span> wants {r.mode === "READ_ONLY" ? "read-only" : "full"} access
                  </p>
                  <p className="text-muted-foreground">{r.reason}</p>
                </div>
                <SupportRequestActions requestId={r.id} />
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title="Your tickets">
        {tickets.length === 0 ? (
          <p className="text-sm text-muted-foreground">No tickets yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border text-sm">
            {tickets.map((t) => (
              <li key={t.id}>
                <Link href={`/help/${t.id}`} className="flex items-center justify-between gap-3 p-3 hover:bg-muted/40">
                  <span className="min-w-0">
                    <span className="font-medium">
                      #{t.number} {t.subject}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {t.createdByName} · updated {formatDistanceToNow(t.lastMessageAt, { addSuffix: true })}
                    </span>
                  </span>
                  <StatusBadge status={t.status} label={TICKET_STATUS_LABELS[t.status]} tone={TICKET_TONES[t.status]} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="New ticket">
        <NewTicketForm />
      </Section>

      <Section title="Support access" description="Whether platform support may sign in to your school to help.">
        <SupportAccessPolicyForm policy={school.supportAccess} />
        <h3 className="mt-5 text-sm font-medium">Recent support sign-ins</h3>
        {sessions.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">Platform support has not signed in to your school.</p>
        ) : (
          <ul className="mt-2 space-y-2 text-sm">
            {sessions.map((s) => (
              <li key={s.id} className="flex flex-col justify-between gap-1 sm:flex-row">
                <span>
                  <span className="font-medium">{s.superAdminName}</span>
                  <span className="text-muted-foreground"> · {s.mode === "READ_ONLY" ? "read-only" : "full access"} · {s.reason}</span>
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">{format(s.startedAt, "d MMM yyyy, h:mm a")}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
