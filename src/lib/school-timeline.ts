import "server-only";

import { prisma } from "@/lib/db";
import { PLAN_EVENT_LABELS } from "@/lib/plan-events";
import { PLAN_LABELS } from "@/lib/plans";
import { formatInr } from "@/lib/billing";
import { invoiceTotal } from "@/lib/invoice-tax";

export type TimelineKind = "plan" | "invoice" | "ticket" | "note" | "support" | "change";

export type TimelineEntry = {
  id: string;
  kind: TimelineKind;
  at: Date;
  title: string;
  detail: string | null;
  actor: string | null;
  href: string | null;
};

/** Words in the audit log's entity names, for a change's title. */
function humanize(name: string) {
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Everything that happened between the platform and one school, newest
 * first: plan events, invoices raised and paid, tickets, notes, support
 * sign-ins and changes Super Admins made from the platform pages. Six small
 * queries in parallel.
 */
export async function schoolTimeline(schoolId: string, opts: { billing: boolean; support: boolean }, limit = 80): Promise<TimelineEntry[]> {
  const where = { schoolId };
  const [plans, invoices, tickets, notes, sessions, changes] = await Promise.all([
    prisma.schoolPlanEvent.findMany({ where, orderBy: { createdAt: "desc" }, take: 30 }),
    opts.billing ? prisma.invoice.findMany({ where, orderBy: { createdAt: "desc" }, take: 20 }) : Promise.resolve([]),
    prisma.supportTicket.findMany({ where, orderBy: { createdAt: "desc" }, take: 20 }),
    prisma.schoolNote.findMany({ where, orderBy: { createdAt: "desc" }, take: 20 }),
    prisma.supportSession.findMany({ where, orderBy: { startedAt: "desc" }, take: 20 }),
    // Changes Super Admins made from the platform pages. Edits made while signed in to the school for
    // support are the school's own day-to-day records; the support sign-in entry stands for them here.
    prisma.auditLog.findMany({
      where: { schoolId, userRole: "SUPER_ADMIN", impersonatorId: null, entityType: { notIn: ["SchoolNote", "Invoice", "SupportTicket"] } },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
  ]);

  const entries: TimelineEntry[] = [
    ...plans.map((e) => ({
      id: `plan:${e.id}`,
      kind: "plan" as const,
      at: e.createdAt,
      title: PLAN_EVENT_LABELS[e.kind] + (e.note ? ` · ${e.note}` : ""),
      detail: e.toPlan && e.kind !== "PLAN_CHANGED" ? `${PLAN_LABELS[e.toPlan]}${e.isTrial ? " trial" : ""}` : null,
      actor: e.actorName,
      href: "?tab=plan",
    })),
    ...invoices.flatMap((inv) => [
      {
        id: `inv:${inv.id}`,
        kind: "invoice" as const,
        at: inv.createdAt,
        title: `Invoice ${inv.number} raised`,
        detail: `${formatInr(invoiceTotal(inv))}${inv.autoCreated ? " · automatically" : ""}`,
        actor: null,
        href: "?tab=plan",
      },
      ...(inv.status === "PAID" && inv.paidAt
        ? [{ id: `paid:${inv.id}`, kind: "invoice" as const, at: inv.paidAt, title: `Invoice ${inv.number} paid`, detail: inv.paymentRef ? `Ref. ${inv.paymentRef}` : null, actor: null, href: "?tab=plan" }]
        : []),
    ]),
    ...tickets.map((t) => ({
      id: `ticket:${t.id}`,
      kind: "ticket" as const,
      at: t.createdAt,
      title: `Ticket #${t.number} raised`,
      detail: t.subject,
      actor: t.createdByName,
      href: opts.support ? `/platform/tickets/${t.id}` : null,
    })),
    ...notes.map((n) => ({
      id: `note:${n.id}`,
      kind: "note" as const,
      at: n.createdAt,
      title: n.pinned ? "Pinned note" : "Note",
      detail: n.body.length > 160 ? `${n.body.slice(0, 157)}…` : n.body,
      actor: n.authorName,
      href: "?tab=notes",
    })),
    ...sessions.map((s) => ({
      id: `support:${s.id}`,
      kind: "support" as const,
      at: s.startedAt,
      title: `Support sign-in (${s.mode === "READ_ONLY" ? "read-only" : "full access"})`,
      detail: s.reason,
      actor: s.superAdminName,
      href: "?tab=people",
    })),
    ...changes.map((c) => ({
      id: `change:${c.id}`,
      kind: "change" as const,
      at: c.createdAt,
      title: `${humanize(c.entityType)} ${c.action === "CREATE" ? "created" : c.action === "DELETE" ? "deleted" : "updated"}${c.entityLabel ? ` · ${c.entityLabel}` : ""}`,
      detail: c.description,
      actor: c.userName,
      href: null,
    })),
  ];
  return entries.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
}
