import Link from "next/link";
import type { SchoolPlan } from "@prisma/client";
import { format, formatDistanceToNow } from "date-fns";
import { ArrowUpRight, Check, IndianRupee, LifeBuoy, PlusCircle, School, Users, CalendarPlus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyLine, MetaPill, Meter, PlatformSection, Row, RowList, compactInr } from "@/components/platform/platform-ui";
import { PLAN_LABELS, SCHOOL_PLANS } from "@/lib/plans";
import { StatRow, type DashboardStat } from "./stat-row";

export type PlatformDashboardData = {
  /** A new platform's first steps; hidden once all are done. */
  setup: { key: string; label: string; done: boolean; href: string }[];
  /** This Super Admin's note follow-ups due today or earlier. */
  followUps: { id: string; schoolId: string; schoolName: string; body: string; due: string }[];
  totalSchools: number;
  activeSchools: number;
  newThisMonth: number;
  /** School users who signed in during the last 30 days. */
  activeUsers: number;
  /** Active schools per plan. */
  byPlan: Partial<Record<SchoolPlan, number>>;
  /** Active schools whose plan ends within 30 days (or already lapsed). */
  expiring: { id: string; name: string; plan: SchoolPlan; planIsTrial: boolean; planExpiresAt: Date; lapsed: boolean }[];
  recentSchools: { id: string; name: string; slug: string; plan: SchoolPlan; isActive: boolean; createdAt: Date }[];
  /** Tickets waiting on platform support. */
  openTickets: number;
  /** Trial requests from the public form waiting for a decision. */
  pendingTrials: number;
  /** Active schools at 90%+ of a plan limit, fullest first (first few). */
  nearLimit: { id: string; name: string; label: string; pct: number }[];
  nearLimitCount: number;
  mrr: number;
  /** Settled schools with a low health score, lowest first. */
  quiet: { id: string; name: string; score: number }[];
  /** Settled schools that have done less than half of the setup checklist. */
  stuck: { id: string; name: string; completed: number; total: number }[];
};

export function PlatformDashboard({
  data,
  showRevenue,
  canSupport,
  canCreate,
}: {
  data: PlatformDashboardData;
  showRevenue: boolean;
  /** The Super Admin's platform role can open tickets (else the figure isn't a link). */
  canSupport: boolean;
  /** …and can create schools (else no "New school" button). */
  canCreate: boolean;
}) {
  const inactive = data.totalSchools - data.activeSchools;
  const stats: DashboardStat[] = [
    {
      label: "Active schools",
      value: data.activeSchools.toLocaleString("en-IN"),
      icon: School,
      note: `${data.totalSchools.toLocaleString("en-IN")} total${inactive ? ` · ${inactive} inactive` : ""}`,
      href: "/platform/schools",
    },
    { label: "Active users", value: data.activeUsers.toLocaleString("en-IN"), icon: Users, note: "Signed in, last 30 days" },
    {
      label: "Open tickets",
      value: data.openTickets.toLocaleString("en-IN"),
      icon: LifeBuoy,
      note: data.openTickets ? "Waiting on support" : "Inbox clear",
      noteTone: data.openTickets ? "amber" : "emerald",
      href: canSupport ? "/platform/tickets" : undefined,
    },
    showRevenue
      ? {
          label: "Monthly revenue",
          value: compactInr(data.mrr),
          icon: IndianRupee,
          note: `${data.newThisMonth} new school${data.newThisMonth === 1 ? "" : "s"} this month`,
          href: "/platform/billing",
        }
      : { label: "New this month", value: data.newThisMonth.toLocaleString("en-IN"), icon: CalendarPlus, note: "Schools onboarded" },
  ];

  // Quiet (low health) and stuck (setup unfinished) schools, as one follow-up list.
  const nudges = [
    ...data.quiet.map((s) => ({ id: s.id, name: s.name, reason: `Health ${s.score}/100`, danger: s.score < 20 })),
    ...data.stuck
      .filter((s) => !data.quiet.some((q) => q.id === s.id))
      .map((s) => ({ id: s.id, name: s.name, reason: `Setup ${s.completed}/${s.total}`, danger: false })),
    // Nearly full: the conversation is an upgrade, not a rescue.
    ...data.nearLimit
      .filter((s) => !data.quiet.some((q) => q.id === s.id) && !data.stuck.some((q) => q.id === s.id))
      .map((s) => ({ id: s.id, name: s.name, reason: s.label, danger: s.pct >= 100 })),
  ];

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Owners set the platform up; the steps link to Owner-only pages. */}
      {canCreate && data.setup.some((s) => !s.done) ? <SetupChecklist steps={data.setup} /> : null}

      <StatRow stats={stats} label="Platform in numbers" delay={240} />

      {data.followUps.length ? (
        <div id="follow-ups" className="scroll-mt-24">
          <PlatformSection
            flush
            title="Your follow-ups"
            count={data.followUps.length}
            description="Notes you asked to be reminded about. Tick them off on the school's page."
          >
            <RowList>
              {data.followUps.map((f) => (
                <Row
                  key={f.id}
                  href={`/platform/schools/${f.schoolId}?tab=notes`}
                  title={f.schoolName}
                  meta={f.body}
                  aside={<MetaPill tone={f.due === "today" ? undefined : "danger"}>Due {f.due}</MetaPill>}
                />
              ))}
            </RowList>
          </PlatformSection>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <PlatformSection
          flush
          title="Needs a nudge"
          count={nudges.length || undefined}
          description="Settled schools going quiet or stuck in setup, and schools nearly at a plan limit."
        >
          {nudges.length === 0 ? (
            <EmptyLine flush>Every school is active and set up. Health counts sign-ins, attendance, fees and record keeping.</EmptyLine>
          ) : (
            <RowList>
              {nudges.map((s) => (
                <Row
                  key={s.id}
                  href={`/platform/schools/${s.id}`}
                  title={s.name}
                  aside={<MetaPill tone={s.danger ? "danger" : undefined}>{s.reason}</MetaPill>}
                />
              ))}
            </RowList>
          )}
        </PlatformSection>

        <PlatformSection flush title="Plans ending soon" count={data.expiring.length || undefined} description="Lapsed, or ending within 30 days.">
          {data.expiring.length === 0 ? (
            <EmptyLine flush>No plans end in the next 30 days.</EmptyLine>
          ) : (
            <RowList>
              {data.expiring.map((s) => (
                <Row
                  key={s.id}
                  href={`/platform/schools/${s.id}`}
                  title={s.name}
                  meta={`${PLAN_LABELS[s.plan]}${s.planIsTrial ? " trial" : ""}`}
                  aside={
                    <MetaPill tone={s.lapsed ? "danger" : undefined}>
                      {s.lapsed ? "Lapsed" : "Ends"} {format(s.planExpiresAt, "d MMM")}
                    </MetaPill>
                  }
                />
              ))}
            </RowList>
          )}
        </PlatformSection>
      </div>

      <PlatformSection title="Plan mix" description={`Across ${data.activeSchools} active school${data.activeSchools === 1 ? "" : "s"}.`}>
        <ul className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-3">
          {SCHOOL_PLANS.map((plan) => {
            const count = data.byPlan[plan] ?? 0;
            return (
              <li key={plan}>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="font-medium">{PLAN_LABELS[plan]}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {count} · {data.activeSchools ? Math.round((count / data.activeSchools) * 100) : 0}%
                  </span>
                </div>
                <Meter value={count} max={data.activeSchools} danger={101} className="mt-2" />
              </li>
            );
          })}
        </ul>
      </PlatformSection>

      <PlatformSection
        flush
        title="Recently onboarded"
        action={
          <>
            <Button asChild size="sm" variant="ghost">
              <Link href="/platform/schools">
                All schools <ArrowUpRight />
              </Link>
            </Button>
            {canCreate ? (
              <Button asChild size="sm">
                <Link href="/platform/schools?new=1">
                  <PlusCircle /> New school
                </Link>
              </Button>
            ) : null}
          </>
        }
      >
        {data.recentSchools.length === 0 ? (
          <EmptyState icon={School} bordered={false} title="No schools yet" description="Onboard your first school to get started." />
        ) : (
          <RowList>
            {data.recentSchools.map((s) => (
              <Row
                key={s.id}
                href={`/platform/schools/${s.id}`}
                title={s.name}
                meta={`/${s.slug} · ${PLAN_LABELS[s.plan]} · joined ${formatDistanceToNow(s.createdAt, { addSuffix: true })}`}
                aside={<StatusBadge status={s.isActive ? "ACTIVE" : "INACTIVE"} label={s.isActive ? "Active" : "Inactive"} />}
              />
            ))}
          </RowList>
        )}
      </PlatformSection>
    </div>
  );
}

/** First steps for a new platform, shown at the top of the dashboard until they're all done. */
function SetupChecklist({ steps }: { steps: PlatformDashboardData["setup"] }) {
  const done = steps.filter((s) => s.done).length;
  return (
    <section aria-labelledby="setup-heading" className="surface p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="setup-heading" className="text-heading">
          Get the platform ready
        </h2>
        <span className="text-[0.8125rem] text-muted-foreground tabular-nums">
          {done} of {steps.length} done
        </span>
      </div>
      <Meter value={done} max={steps.length} danger={101} className="mt-3" />
      <ol className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {steps.map((s) => (
          <li key={s.key}>
            <Link
              href={s.href}
              className={cn(
                "flex items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors",
                s.done ? "text-muted-foreground" : "hover:border-border-strong hover:bg-accent/40",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-full",
                  s.done ? "bg-primary text-primary-foreground" : "border border-muted-foreground/40",
                )}
              >
                {s.done ? <Check className="size-3" strokeWidth={3} /> : null}
              </span>
              <span className={cn("min-w-0 flex-1", s.done && "line-through decoration-muted-foreground/50")}>{s.label}</span>
              <span className="sr-only">{s.done ? "(done)" : "(to do)"}</span>
              {!s.done ? <ArrowUpRight className="size-4 shrink-0 text-subtle-foreground" aria-hidden /> : null}
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
