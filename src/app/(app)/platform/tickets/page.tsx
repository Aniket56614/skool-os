import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { LifeBuoy } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { msAgo } from "@/lib/clock";
import { getPlatformSettings } from "@/lib/platform-settings";
import { StatusBadge } from "@/components/shared/status-badge";
import { TICKET_STATUS_LABELS, TICKET_TONES } from "@/components/support/ticket-thread";
import { SavedRepliesManager, SlaHoursForm } from "@/components/support/ticket-components";
import type { BriefItem } from "@/components/dashboard/dashboard-hero";
import { Heading, PlatformHero, QuietEmpty } from "@/components/platform/page-hero";
import { MetaPill, PlatformSection, Row, RowList } from "@/components/platform/platform-ui";
import { cn } from "@/lib/utils";
import { rememberedFilters } from "@/lib/remembered-filters";
import { RememberFilters } from "@/components/platform/list-memory";

type Filter = { value: string; label: string; where: (ctx: { userId: string; lateBefore: Date }) => Prisma.SupportTicketWhereInput };

const FILTERS: Filter[] = [
  { value: "open", label: "Needs reply", where: () => ({ status: "OPEN" }) },
  { value: "late", label: "Late", where: ({ lateBefore }) => ({ status: "OPEN", lastMessageAt: { lt: lateBefore } }) },
  { value: "mine", label: "Assigned to me", where: ({ userId }) => ({ status: { not: "RESOLVED" }, assignedToId: userId }) },
  { value: "unassigned", label: "Unassigned", where: () => ({ status: { not: "RESOLVED" }, assignedToId: null }) },
  { value: "waiting", label: "Waiting on school", where: () => ({ status: "WAITING_ON_SCHOOL" }) },
  { value: "resolved", label: "Resolved", where: () => ({ status: "RESOLVED" }) },
  { value: "all", label: "All", where: () => ({}) },
];

const EMPTY: Record<string, string> = {
  open: "Nothing is waiting on support. New tickets from schools land here first.",
  late: "No ticket has waited longer than the response time.",
  mine: "Nothing is assigned to you. Replying to a ticket assigns it to you.",
  unassigned: "Every open ticket has someone looking after it.",
  waiting: "No ticket is waiting on a school's reply.",
  resolved: "No resolved tickets yet.",
  all: "Schools raise tickets from their Help & Support page.",
};

export default async function PlatformTicketsPage({ searchParams }: PageProps<"/platform/tickets">) {
  const session = await requirePermission("platform.support");
  const sp = await searchParams;
  const filters = await rememberedFilters("tickets", sp, ["status"]);
  const filter = FILTERS.find((f) => f.value === filters.params.status) ?? FILTERS[0];

  const settings = await getPlatformSettings();
  const lateBefore = msAgo(settings.ticketSlaHours * 3_600_000);
  const ctx = { userId: session.userId, lateBefore };

  // Counts for every filter in one round trip each; seven small counts stay well under the pool size.
  const [tickets, savedReplies, ...counts] = await Promise.all([
    prisma.supportTicket.findMany({
      where: filter.where(ctx),
      orderBy: { lastMessageAt: "desc" },
      take: 100,
      include: { school: { select: { name: true } }, assignedTo: { select: { id: true, name: true, email: true } } },
    }),
    prisma.savedReply.findMany({ orderBy: { title: "asc" } }),
    ...FILTERS.map((f) => prisma.supportTicket.count({ where: f.where(ctx) })),
  ]);
  const countFor = (value: string) => counts[FILTERS.findIndex((f) => f.value === value)] as number;
  const open = countFor("open");
  const late = countFor("late");
  const mine = countFor("mine");
  const unassigned = countFor("unassigned");

  const chips: BriefItem[] = [
    ...(late ? [{ value: String(late), label: late === 1 ? "is late" : "are late", href: "/platform/tickets?status=late", tone: "rose" as const }] : []),
    ...(mine ? [{ value: String(mine), label: "assigned to you", href: "/platform/tickets?status=mine", tone: "blue" as const }] : []),
    ...(unassigned ? [{ value: String(unassigned), label: "unassigned", href: "/platform/tickets?status=unassigned", tone: "amber" as const }] : []),
  ];

  return (
    <div>
      <PlatformHero
        title={open ? `${open} ticket${open === 1 ? " needs" : "s need"} a reply.` : "Inbox clear."}
        description={`Questions and problems raised by schools. Tickets waiting on support for more than ${settings.ticketSlaHours} hours are flagged as late.`}
        chips={chips}
        emptyChip="Nothing late or unassigned"
      />

      <RememberFilters scope="tickets" query={filter.value === "open" ? "" : `status=${filter.value}`} reset={!!sp.reset} />
      <nav aria-label="Filter tickets" className="mb-5 flex flex-wrap gap-2">
        {FILTERS.map((f) => {
          const active = f === filter;
          const count = countFor(f.value);
          return (
            <Link
              key={f.value}
              href={`/platform/tickets?status=${f.value}`}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[0.8125rem] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                active ? "border-primary/40 bg-primary/10 text-primary" : "bg-card text-muted-foreground hover:border-border-strong hover:text-foreground"
              )}
            >
              {f.label}
              <span className={cn("font-semibold tabular-nums", f.value === "late" && count > 0 && !active && "text-rose")}>{count}</span>
            </Link>
          );
        })}
      </nav>

      <section>
        <Heading count={tickets.length || undefined}>{filter.label}</Heading>
        {tickets.length === 0 ? (
          <QuietEmpty icon={<LifeBuoy />} title={filter.value === "open" ? "Nothing waiting on you" : "No tickets here"}>
            {EMPTY[filter.value]}
          </QuietEmpty>
        ) : (
          <RowList className="surface overflow-hidden">
            {tickets.map((t) => {
              const isLate = t.status === "OPEN" && t.lastMessageAt < lateBefore;
              return (
                <Row
                  key={t.id}
                  href={`/platform/tickets/${t.id}`}
                  title={
                    <>
                      <span className="text-subtle-foreground tabular-nums">#{t.number}</span> {t.subject}
                    </>
                  }
                  meta={`${t.school.name} · ${t.createdByName} · ${formatDistanceToNow(t.lastMessageAt, { addSuffix: true })}`}
                  aside={
                    <>
                      {isLate ? <MetaPill tone="danger">Late</MetaPill> : null}
                      <MetaPill tone="muted">{t.assignedTo ? (t.assignedTo.id === session.userId ? "You" : t.assignedTo.name || t.assignedTo.email) : "Unassigned"}</MetaPill>
                      <StatusBadge status={t.status} label={TICKET_STATUS_LABELS[t.status]} tone={TICKET_TONES[t.status]} />
                    </>
                  }
                />
              );
            })}
          </RowList>
        )}
      </section>

      <div className="mt-12 grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <PlatformSection title="Saved replies" count={savedReplies.length || undefined} description="Answers you give often, ready to drop into a reply.">
          <SavedRepliesManager replies={savedReplies.map(({ id, title, body }) => ({ id, title, body }))} />
        </PlatformSection>
        <PlatformSection title="Response time" description="Tickets waiting on support longer than this are flagged as late.">
          <SlaHoursForm hours={settings.ticketSlaHours} />
        </PlatformSection>
      </div>
    </div>
  );
}
