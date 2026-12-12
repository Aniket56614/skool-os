import Link from "next/link";
import { notFound } from "next/navigation";
import { addDays, format, formatDistanceToNow } from "date-fns";
import { ArrowLeft, CalendarClock, Check, History, LifeBuoy, LogIn, PencilLine, Pin, Receipt, StickyNote, type LucideIcon } from "lucide-react";
import type { School, UserRole } from "@prisma/client";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { msAgo, nowMs } from "@/lib/clock";
import { ROLE_LABELS, roleCan } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import { toneClass, type Tone } from "@/lib/tones";
import { schoolTimeline, type TimelineKind } from "@/lib/school-timeline";
import { schoolTodayKey } from "@/lib/homework";
import { dataQuality } from "@/lib/data-quality";
import { supportLoginState } from "@/lib/support-login-state";
import { ONBOARDING_STEPS, healthBreakdown, healthFor, onboardingFor, storageUsedBytes, type Health, type HealthLabel } from "@/lib/platform-insights";
import { cyclePrice, formatInr, getPriceList, nextPeriod } from "@/lib/billing";
import { GATED_MODULES, PLAN_LABELS, daysUntilPlanExpiry, effectiveModules, effectivePlan, isPlanLapsed, planIncludes, schoolLimits } from "@/lib/plans";
import { PLAN_EVENT_LABELS } from "@/lib/plan-events";
import { LOGIN_FAILURE_LABELS, describeUserAgent, type LoginFailure } from "@/lib/login-events";
import { getPlatformSettings } from "@/lib/platform-settings";
import { invoiceTotal } from "@/lib/invoice-tax";
import { istDateTime } from "@/lib/ist";
import { personName, withProfileNames } from "@/lib/user-display";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { MetaPill, Meter, PlatformSection, Row, RowList } from "@/components/platform/platform-ui";
import { FlatStats, Heading, QuietEmpty } from "@/components/platform/page-hero";
import { SchoolProfileForm } from "@/components/platform/school-profile-form";
import { SchoolSubscriptionForm } from "@/components/platform/school-subscription-form";
import { SchoolAdminsPanel } from "@/components/platform/school-admins-panel";
import { SupportLoginDialog } from "@/components/platform/support-login-dialog";
import { BillingTermsForm, InvoiceActions, InvoiceDocumentActions, NewInvoiceForm } from "@/components/platform/school-billing";
import { CancelDeletionButton, CopySetupForm, ExportDataButton } from "@/components/platform/school-tools";
import { DeleteSchoolButton } from "@/components/platform/delete-school-button";
import { ToggleSchoolActiveButton } from "@/components/platform/toggle-school-active-button";
import { SchoolContacts, SchoolNotes, SchoolTagsEditor } from "@/components/platform/school-crm";
import { MaintenanceForm, SignOutSchoolButton } from "@/components/platform/security-controls";
import { SchoolPager, SchoolSwitcher } from "@/components/platform/list-memory";
import { SchoolDocuments } from "@/components/platform/school-documents";
import { CrumbLabel } from "@/components/layout/crumb-labels";
import { EarlyAccessForm } from "@/components/platform/early-access-form";
import { EARLY_ACCESS_FEATURES } from "@/lib/early-access";

const HEALTH_TONES: Record<HealthLabel, Tone> = { Healthy: "success", Watch: "warning", "At risk": "danger", New: "neutral" };

type Can = { edit: boolean; plans: boolean; billing: boolean; support: boolean };
type TabKey = "overview" | "activity" | "plan" | "people" | "notes" | "settings";

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

export default async function PlatformSchoolPage({ params, searchParams }: PageProps<"/platform/schools/[id]">) {
  const session = await requirePermission("platform.manageSchools");
  const { id } = await params;
  const sp = await searchParams;
  const can: Can = {
    edit: roleCan(session, "platform.editSchools"),
    plans: roleCan(session, "platform.plans"),
    billing: roleCan(session, "platform.billing"),
    support: roleCan(session, "platform.support"),
  };

  const school = await prisma.school.findUnique({ where: { id } });
  if (!school) notFound();

  const tabs: { key: TabKey; label: string }[] = [
    { key: "overview", label: "Overview" },
    { key: "activity", label: "Activity" },
    { key: "plan", label: can.billing ? "Plan & billing" : "Plan" },
    { key: "people", label: "People & access" },
    { key: "notes", label: "Notes & files" },
    ...(can.edit ? [{ key: "settings" as const, label: "Settings" }] : []),
  ];
  const tab = tabs.find((t) => t.key === sp.tab)?.key ?? "overview";

  // The header's facts, on every tab.
  const [lastLogin, noteCount, login, tagRows, allSchools] = await Promise.all([
    prisma.user.aggregate({ where: { schoolId: id }, _max: { lastLoginAt: true } }),
    prisma.schoolNote.count({ where: { schoolId: id } }),
    can.support ? supportLoginState(id, session.userId) : Promise.resolve(null),
    prisma.school.findMany({ where: { tags: { isEmpty: false } }, select: { tags: true } }),
    prisma.school.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, city: true, state: true, isActive: true } }),
  ]);
  const health = (await healthFor([school])).get(id)!;
  const tagSuggestions = [...new Set(tagRows.flatMap((r) => r.tags))].sort();
  const renderedAt = nowMs();

  const lapsed = isPlanLapsed(school);
  const daysLeft = daysUntilPlanExpiry(school);
  const readOnly = !!school.readOnlyUntil && school.readOnlyUntil.getTime() > renderedAt;
  const planLine = [
    `${PLAN_LABELS[school.plan]}${school.planIsTrial ? " trial" : " plan"}`,
    school.planExpiresAt
      ? lapsed
        ? `lapsed ${format(school.planExpiresAt, "d MMM yyyy")}, running on ${PLAN_LABELS[effectivePlan(school)]}`
        : `ends ${format(school.planExpiresAt, "d MMM yyyy")} (${plural(daysLeft!, "day")})`
      : "no end date",
  ].join(", ");
  const tabHref = (key: TabKey) => `/platform/schools/${id}${key === "overview" ? "" : `?tab=${key}`}`;

  return (
    <div>
      <CrumbLabel id={school.id} label={school.name} tab={tab === "overview" ? null : tabs.find((t) => t.key === tab)?.label} />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link href="/platform/schools">
            <ArrowLeft /> All schools
          </Link>
        </Button>
        <div className="flex items-center gap-2">
          <SchoolPager schoolId={school.id} tab={tab === "overview" ? null : tab} />
          <SchoolSwitcher
            current={school.id}
            tab={tab === "overview" ? null : tab}
            schools={allSchools.map((s) => ({ id: s.id, name: s.name, place: [s.city, s.state].filter(Boolean).join(", ") || null, active: s.isActive }))}
          />
        </div>
      </div>

      <header className="animate-rise mb-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <h1 className="font-heading text-[1.875rem] leading-[1.08] font-semibold tracking-[-0.035em] text-balance wrap-anywhere sm:text-[2.25rem]">{school.name}</h1>
            <p className="mt-2 text-[0.9375rem] text-pretty text-muted-foreground">
              {[[school.city, school.state].filter(Boolean).join(", ") || `/${school.slug}`, planLine].join(" · ")}
            </p>
          </div>
          {login ? (
            <div className="page-actions md:shrink-0">
              <SupportLoginDialog schoolId={school.id} state={login} />
            </div>
          ) : null}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          <StatusBadge status={school.isActive ? "ACTIVE" : "INACTIVE"} label={school.isActive ? "Active" : "Inactive"} />
          <StatusBadge status={health.label} label={health.label === "New" ? "New school" : `Health ${health.score} · ${health.label}`} tone={HEALTH_TONES[health.label]} />
          {lapsed ? <MetaPill tone="danger">Plan lapsed</MetaPill> : null}
          {readOnly ? <MetaPill tone="danger">Read-only for maintenance</MetaPill> : null}
          <MetaPill tone="muted">
            Last sign-in {lastLogin._max.lastLoginAt ? formatDistanceToNow(lastLogin._max.lastLoginAt, { addSuffix: true }) : "never"}
          </MetaPill>
        </div>
        <div className="mt-3">
          <SchoolTagsEditor schoolId={school.id} tags={school.tags} suggestions={tagSuggestions} />
        </div>
      </header>

      {school.deletionScheduledAt ? (
        <div role="alert" className="tone-rose mb-6 flex flex-col gap-3 rounded-xl border border-tone/30 bg-tone/8 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
          <p>
            Scheduled for permanent deletion on <span className="font-medium">{format(school.deletionScheduledAt, "d MMM yyyy")}</span>. Export its data before
            then if the school wants a copy.
          </p>
          {can.edit ? (
            <div className="grid shrink-0 grid-cols-2 gap-2 sm:flex">
              <ExportDataButton schoolId={school.id} />
              <CancelDeletionButton schoolId={school.id} />
            </div>
          ) : null}
        </div>
      ) : null}

      <nav aria-label="School sections" className="mb-8 flex flex-wrap gap-x-1 border-b">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={tabHref(t.key)}
            scroll={false}
            aria-current={tab === t.key ? "page" : undefined}
            className={cn(
              "-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors outline-none focus-visible:text-foreground sm:px-4",
              tab === t.key ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {t.label}
            {t.key === "notes" && noteCount ? <span className="rounded bg-muted px-1.5 text-xs tabular-nums">{noteCount}</span> : null}
          </Link>
        ))}
      </nav>

      {tab === "overview" ? <OverviewTab school={school} health={health} notesHref={tabHref("notes")} /> : null}
      {tab === "activity" ? <ActivityTab schoolId={school.id} can={can} /> : null}
      {tab === "plan" ? <PlanTab school={school} can={can} /> : null}
      {tab === "people" ? <PeopleTab school={school} can={can} /> : null}
      {tab === "notes" ? <NotesTab schoolId={school.id} can={can} /> : null}
      {tab === "settings" && can.edit ? <SettingsTab school={school} renderedAt={renderedAt} /> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Overview: usage, setup, activity, modules
// ---------------------------------------------------------------------------

function usage(label: string, used: number, limit: number | null) {
  const pct = limit ? Math.round((used / limit) * 100) : null;
  return {
    label,
    value: limit === null ? used.toLocaleString("en-IN") : `${used.toLocaleString("en-IN")} / ${limit.toLocaleString("en-IN")}`,
    note: pct === null ? "no limit" : `${pct}% of the limit`,
    tone: pct !== null && pct >= 90 ? ("rose" as const) : undefined,
  };
}

async function OverviewTab({ school, health, notesHref }: { school: School; health: Health; notesHref: string }) {
  const id = school.id;
  const where = { schoolId: id };
  const [activeStudents, activeStaff, roleCounts, pinned] = await Promise.all([
    prisma.student.count({ where: { schoolId: id, status: "ACTIVE" } }),
    prisma.staff.count({ where: { schoolId: id, employmentStatus: "ACTIVE" } }),
    prisma.user.groupBy({ by: ["role"], where: { schoolId: id, isActive: true }, _count: { _all: true } }),
    prisma.schoolNote.findMany({ where: { schoolId: id, pinned: true }, orderBy: { createdAt: "desc" }, take: 3 }),
  ]);
  // How much each paid module is actually used — the signal for an upgrade (or an unused add-on).
  const [exams, syllabus, messages, enquiries, certificates, routes, books] = await Promise.all([
    prisma.exam.count({ where }),
    prisma.syllabusUnit.count({ where }),
    prisma.message.count({ where }),
    prisma.admissionEnquiry.count({ where }),
    prisma.certificate.count({ where }),
    prisma.transportRoute.count({ where }),
    prisma.libraryBook.count({ where }),
  ]);
  const [payrollRuns, labs, alerts, audits] = await Promise.all([
    prisma.payrollRun.count({ where }),
    prisma.lab.count({ where }),
    prisma.alert.count({ where }),
    prisma.auditLog.count({ where }),
  ]);
  // One after another: each runs a few grouped queries in parallel itself (the pooler is small).
  const onboarding = (await onboardingFor([id])).get(id)!;
  const storage = (await storageUsedBytes([id])).get(id) ?? 0;
  const quality = await dataQuality(id);
  const gaps = quality.filter((q) => q.count > 0);
  const limits = schoolLimits(school);
  const modules = new Set(effectiveModules(school));
  const used: Record<string, { count: number; noun: string }> = {
    exams: { count: exams, noun: "exams" },
    academics: { count: syllabus, noun: "syllabus units" },
    messages: { count: messages, noun: "messages" },
    admissions: { count: enquiries, noun: "enquiries" },
    certificates: { count: certificates, noun: "certificates" },
    transport: { count: routes, noun: "routes" },
    library: { count: books, noun: "books" },
    payroll: { count: payrollRuns, noun: "payroll runs" },
    labs: { count: labs, noun: "labs" },
    alerts: { count: alerts, noun: "alerts" },
    audit: { count: audits, noun: "audit entries" },
  };

  return (
    <div className="space-y-12">
      <FlatStats
        className="border-t-0 pt-0"
        label="Usage"
        stats={[
          usage("Active students", activeStudents, limits.students),
          usage("Active staff", activeStaff, limits.staff),
          usage("Storage (MB)", Math.round(storage / 1024 / 1024), limits.storageMb),
          {
            label: "Setup",
            value: `${onboarding.completed} / ${onboarding.total}`,
            note: onboarding.completed === onboarding.total ? "fully set up" : `${plural(onboarding.total - onboarding.completed, "step")} to go`,
            tone: onboarding.completed === onboarding.total ? "emerald" : undefined,
          },
        ]}
      />

      {pinned.length ? (
        <section>
          <Heading action={<Link href={notesHref} className="text-[0.8125rem] text-muted-foreground hover:text-foreground">All notes</Link>}>Pinned notes</Heading>
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {pinned.map((n) => (
              <li key={n.id} className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 text-sm">
                <Pin className="mb-1.5 size-3.5 text-primary" aria-hidden />
                <p className="line-clamp-4 whitespace-pre-line wrap-anywhere">{n.body}</p>
                <p className="mt-2 text-xs text-muted-foreground">
                  {n.authorName} · {formatDistanceToNow(n.createdAt, { addSuffix: true })}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="grid grid-cols-1 gap-x-10 gap-y-12 lg:grid-cols-2">
        <section>
          <Heading count={`${onboarding.completed}/${onboarding.total}`} description="How far the school has got with getting started. Reach out if it stalls.">
            Setup checklist
          </Heading>
          <Meter value={onboarding.completed} max={onboarding.total} danger={101} className="mb-4" />
          <ul className="grid grid-cols-1 gap-2.5 text-sm sm:grid-cols-2">
            {ONBOARDING_STEPS.map((step) => {
              const done = onboarding.done[step.key];
              return (
                <li key={step.key} className="flex items-start gap-2.5">
                  <span
                    aria-hidden
                    className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full", done ? "bg-primary text-primary-foreground" : "border border-muted-foreground/40")}
                  >
                    {done ? <Check className="size-2.5" strokeWidth={3} /> : null}
                  </span>
                  <span className={done ? "" : "text-muted-foreground"}>{step.label}</span>
                  <span className="sr-only">{done ? "(done)" : "(not yet)"}</span>
                </li>
              );
            })}
          </ul>
        </section>

        <section>
          <Heading count={health.label === "New" ? "new school" : `${health.score}/100`} description="What the health score is made of, and what to do where it falls short.">
            Health
          </Heading>
          <ul className="space-y-4">
            {healthBreakdown(health.parts).map((part) => (
              <li key={part.key}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium">{part.label}</span>
                  <span className={cn("tabular-nums", part.points >= part.max ? "text-emerald" : "text-muted-foreground")}>
                    {part.points}/{part.max}
                  </span>
                </div>
                <Meter value={part.points} max={part.max} danger={101} className="mt-1.5" />
                <p className="mt-1.5 text-[0.8125rem] text-muted-foreground">{part.detail}</p>
                {part.suggestion ? <p className="mt-1 text-[0.8125rem] text-pretty text-foreground">{part.suggestion}</p> : null}
              </li>
            ))}
          </ul>
          <h3 className="text-label mt-6 border-t pt-4">Active logins by role</h3>
          {roleCounts.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">No active logins.</p>
          ) : (
            <ul className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
              {roleCounts
                .sort((a, b) => b._count._all - a._count._all)
                .map((r) => (
                  <li key={r.role} className="flex justify-between gap-2">
                    <span className="text-muted-foreground">{ROLE_LABELS[r.role as UserRole]}</span>
                    <span className="font-medium tabular-nums">{r._count._all}</span>
                  </li>
                ))}
            </ul>
          )}
        </section>
      </div>

      <section>
        <Heading count={gaps.length ? `${gaps.length} to look at` : undefined} description="Gaps in the school's records. Lots of these usually means they're stuck or struggling.">
          Data quality
        </Heading>
        {gaps.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Check className="size-4 text-emerald" aria-hidden /> No gaps found: every student has a parent, every section a class teacher, every subject a teacher.
          </p>
        ) : (
          <ul className="surface divide-y overflow-hidden">
            {gaps.map((q) => (
              <li key={q.key} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:gap-6 sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{q.label}</p>
                  <p className="mt-0.5 text-[0.8125rem] text-pretty text-muted-foreground">{q.hint}</p>
                </div>
                <p className="shrink-0 text-sm tabular-nums sm:text-right">
                  <span className="font-semibold text-amber">{q.count.toLocaleString("en-IN")}</span>
                  <span className="text-muted-foreground"> of {q.of.toLocaleString("en-IN")}</span>
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <Heading description="What the plan includes, and how much each module is actually used.">Paid modules</Heading>
        <ul className="grid grid-cols-1 gap-2.5 xs:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {GATED_MODULES.map((m) => {
            const u = used[m.key];
            const on = modules.has(m.key);
            return (
              <li key={m.key} className={cn("flex items-start justify-between gap-3 rounded-lg border p-3", on ? "bg-card" : "border-dashed")}>
                <div className="min-w-0">
                  <p className={cn("text-sm font-medium", !on && "text-muted-foreground")}>{m.label}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">{u ? `${u.count.toLocaleString("en-IN")} ${u.noun}` : on ? "Included" : "Not included"}</p>
                </div>
                <StatusBadge status={on ? "ACTIVE" : "INACTIVE"} label={on ? "On" : "Off"} />
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Activity: one timeline of everything between the platform and the school
// ---------------------------------------------------------------------------

const TIMELINE_ICONS: Record<TimelineKind, { icon: LucideIcon; tone: Tone }> = {
  plan: { icon: CalendarClock, tone: "blue" },
  invoice: { icon: Receipt, tone: "emerald" },
  ticket: { icon: LifeBuoy, tone: "violet" },
  note: { icon: StickyNote, tone: "cyan" },
  support: { icon: LogIn, tone: "amber" },
  change: { icon: PencilLine, tone: "neutral" },
};

async function ActivityTab({ schoolId, can }: { schoolId: string; can: Can }) {
  const entries = await schoolTimeline(schoolId, { billing: can.billing, support: can.support });
  if (entries.length === 0) {
    return (
      <QuietEmpty icon={<History />} title="Nothing yet">
        Plan changes, invoices, tickets, notes, support sign-ins and changes made by Super Admins will build up here as one timeline.
      </QuietEmpty>
    );
  }
  const months = new Map<string, typeof entries>();
  for (const e of entries) {
    const key = format(e.at, "MMMM yyyy");
    months.set(key, [...(months.get(key) ?? []), e]);
  }
  return (
    <div className="max-w-3xl space-y-10">
      {[...months].map(([month, items]) => (
        <section key={month}>
          <h2 className="text-label mb-4">{month}</h2>
          <ol className="relative space-y-5 before:absolute before:top-2 before:bottom-2 before:left-[15px] before:w-px before:bg-border">
            {items.map((e) => {
              const meta = TIMELINE_ICONS[e.kind];
              const Icon = meta.icon;
              const body = (
                <>
                  <p className="text-sm font-medium wrap-anywhere">{e.title}</p>
                  {e.detail ? <p className="mt-0.5 line-clamp-2 text-[0.8125rem] whitespace-pre-line text-muted-foreground wrap-anywhere">{e.detail}</p> : null}
                  <p className="mt-1 text-xs text-subtle-foreground">
                    {istDateTime(e.at)}
                    {e.actor ? ` · ${e.actor}` : ""}
                  </p>
                </>
              );
              return (
                <li key={e.id} className="relative flex gap-3.5">
                  <span aria-hidden className={cn("relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full bg-background ring-1 ring-border", toneClass(meta.tone))}>
                    <Icon className="size-3.5 text-tone" strokeWidth={2} />
                  </span>
                  {e.href ? (
                    <Link href={e.href} scroll={false} className="-mx-2 min-w-0 flex-1 rounded-lg px-2 py-1 transition-colors hover:bg-accent/40">
                      {body}
                    </Link>
                  ) : (
                    <div className="min-w-0 flex-1 py-1">{body}</div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
      {entries.length >= 80 ? <p className="text-xs text-muted-foreground">Showing the latest 80 events.</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Plan & billing
// ---------------------------------------------------------------------------

async function PlanTab({ school, can }: { school: School; can: Can }) {
  const where = { schoolId: school.id };
  const [planEvents, invoices, prices, settings] = await Promise.all([
    prisma.schoolPlanEvent.findMany({ where, orderBy: { createdAt: "desc" }, take: 30 }),
    can.billing ? prisma.invoice.findMany({ where, orderBy: { createdAt: "desc" }, take: 12 }) : Promise.resolve([]),
    can.billing ? getPriceList() : Promise.resolve(null),
    getPlatformSettings(),
  ]);
  // The subscription form shows the configured modules, not the lapsed fallback.
  const configuredModules = GATED_MODULES.filter((m) =>
    school.disabledModules.includes(m.key) ? false : planIncludes(school.plan, m.plan) || school.extraModules.includes(m.key)
  ).map((m) => m.key);
  // Next invoice: one billing cycle from the end of the current plan (or today), due in 15 days.
  const today = new Date();
  const invoiceFrom = school.planExpiresAt && school.planExpiresAt > today ? addDays(school.planExpiresAt, 1) : today;
  const period = nextPeriod(school.billingCycle, invoiceFrom);
  const ymd = (d: Date) => format(d, "yyyy-MM-dd");

  return (
    <div className="space-y-10">
      {can.plans ? (
        <PlatformSection title="Plan, modules & limits" description="Changes apply to the school's users on their next page load.">
          <SchoolSubscriptionForm
            schoolId={school.id}
            initial={{
              plan: school.plan,
              planExpiresOn: school.planExpiresAt ? format(school.planExpiresAt, "yyyy-MM-dd") : "",
              planIsTrial: school.planIsTrial,
              modules: configuredModules,
              maxStudents: school.maxStudents,
              maxStaff: school.maxStaff,
              maxStorageMb: school.maxStorageMb,
            }}
          />
        </PlatformSection>
      ) : null}

      {can.billing && prices ? (
        <PlatformSection title="Billing" description="Invoices are recorded by hand; mark them paid when the money arrives.">
          <BillingTermsForm schoolId={school.id} cycle={school.billingCycle} customPrice={school.customPrice === null ? null : Number(school.customPrice)} listPrices={prices[school.plan]} />
          <h3 className="text-label mt-6 border-t pt-5">Invoices</h3>
          {invoices.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">No invoices yet.</p>
          ) : (
            <RowList className="mt-3 overflow-hidden rounded-lg border">
              {invoices.map((inv) => {
                const overdue = inv.status === "UNPAID" && inv.dueDate < today;
                return (
                  <Row
                    key={inv.id}
                    className="sm:px-4"
                    title={`${inv.number} · ${formatInr(invoiceTotal(inv))}${Number(inv.gstRate) > 0 ? " incl. GST" : ""}`}
                    meta={
                      <>
                        {PLAN_LABELS[inv.plan]} · {format(inv.periodStart, "d MMM yyyy")} – {format(inv.periodEnd, "d MMM yyyy")} ·{" "}
                        {inv.status === "PAID"
                          ? `paid ${inv.paidAt ? format(inv.paidAt, "d MMM yyyy") : ""}${inv.paymentRef ? ` (${inv.paymentRef})` : ""}`
                          : inv.status === "VOID"
                            ? "void"
                            : `due ${format(inv.dueDate, "d MMM yyyy")}`}
                        {overdue ? <span className="text-destructive"> · overdue</span> : null}
                        {inv.sentAt ? ` · emailed ${format(inv.sentAt, "d MMM")}` : ""}
                        {inv.autoCreated ? " · raised automatically" : ""}
                      </>
                    }
                    aside={
                      inv.status === "VOID" ? null : (
                        <>
                          <InvoiceDocumentActions invoiceId={inv.id} sent={!!inv.sentAt} />
                          {inv.status === "UNPAID" ? <InvoiceActions invoiceId={inv.id} number={inv.number} today={ymd(today)} /> : null}
                        </>
                      )
                    }
                  />
                );
              })}
            </RowList>
          )}
          <h3 className="text-label mt-6 mb-3 border-t pt-5">New invoice</h3>
          <NewInvoiceForm
            schoolId={school.id}
            defaults={{ periodStart: ymd(period.periodStart), periodEnd: ymd(period.periodEnd), dueDate: ymd(addDays(today, 15)), amount: cyclePrice(school, prices) }}
            gstRate={settings.gstRate}
          />
        </PlatformSection>
      ) : null}

      <section>
        <Heading count={planEvents.length || undefined} description="Trials, upgrades and downgrades, renewals and (de)activation, newest first.">
          Plan history
        </Heading>
        {planEvents.length === 0 ? (
          <QuietEmpty icon={<History />} title="No plan changes yet">
            Upgrades, renewals, trials converting and deactivations are recorded here as they happen.
          </QuietEmpty>
        ) : (
          <ol className="relative ml-1.5 space-y-5 border-l pl-6">
            {planEvents.map((e) => (
              <li key={e.id} className="relative">
                <span aria-hidden className="absolute top-1.5 -left-[29px] size-2.5 rounded-full border-2 border-background bg-primary" />
                <p className="text-sm font-medium">
                  {PLAN_EVENT_LABELS[e.kind]}
                  {e.note ? <span className="font-normal text-muted-foreground"> · {e.note}</span> : null}
                </p>
                <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
                  {[
                    format(e.createdAt, "d MMM yyyy"),
                    e.toPlan && e.kind !== "PLAN_CHANGED" ? `${PLAN_LABELS[e.toPlan]}${e.isTrial ? " trial" : ""}` : null,
                    e.planExpiresAt && e.kind !== "DELETION_SCHEDULED" ? `runs to ${format(e.planExpiresAt, "d MMM yyyy")}` : null,
                    e.kind === "DELETION_SCHEDULED" && e.planExpiresAt ? `purge on ${format(e.planExpiresAt, "d MMM yyyy")}` : null,
                    `by ${e.actorName}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// People & access: admins, support sessions, sign-ins
// ---------------------------------------------------------------------------

function supportStatus(s: { endedAt: Date | null; expiresAt: Date }, now: number) {
  return s.endedAt ? "Ended" : s.expiresAt.getTime() <= now ? "Expired" : "In progress";
}

async function PeopleTab({ school, can }: { school: School; can: Can }) {
  const where = { schoolId: school.id };
  const [admins, supportSessions, loginEvents, failedLogins] = await Promise.all([
    can.support
      ? prisma.user.findMany({
          where: { schoolId: school.id, role: "SCHOOL_ADMIN" },
          orderBy: { createdAt: "asc" },
          select: { id: true, email: true, isActive: true, lastLoginAt: true, staff: { select: { firstName: true, lastName: true } } },
        })
      : Promise.resolve([]),
    prisma.supportSession.findMany({ where, orderBy: { startedAt: "desc" }, take: 10 }),
    can.support ? prisma.loginEvent.findMany({ where, orderBy: { createdAt: "desc" }, take: 15, include: { user: withProfileNames } }) : Promise.resolve([]),
    can.support ? prisma.loginEvent.count({ where: { ...where, success: false, createdAt: { gte: msAgo(7 * 86_400_000) } } }) : Promise.resolve(0),
  ]);
  const now = nowMs();
  const supportAccess = school.supportAccess === "ALLOWED" ? "allowed" : school.supportAccess === "APPROVAL_REQUIRED" ? "approval required" : "off";

  return (
    <div className="space-y-10">
      {can.support ? (
        <PlatformSection title="School Admins" description="Reset passwords, resend welcome emails, and add or replace admins.">
          <SchoolAdminsPanel
            schoolId={school.id}
            admins={admins.map((a) => ({
              userId: a.id,
              name: a.staff ? `${a.staff.firstName} ${a.staff.lastName}` : a.email,
              email: a.email,
              isActive: a.isActive,
              lastLoginAt: a.lastLoginAt?.toISOString() ?? null,
            }))}
          />
        </PlatformSection>
      ) : null}

      {can.support ? (
        <section>
          <Heading
            count={failedLogins ? `${failedLogins} failed this week` : undefined}
            description="The latest sign-in attempts at this school. Kept for 90 days."
            action={<SignOutSchoolButton schoolId={school.id} schoolName={school.name} />}
          >
            Sign-in activity
          </Heading>
          {loginEvents.length === 0 ? (
            <p className="text-sm text-muted-foreground">No sign-ins recorded yet.</p>
          ) : (
            <RowList className="surface overflow-hidden">
              {loginEvents.map((e) => (
                <Row
                  key={e.id}
                  title={
                    <>
                      {e.user ? personName(e.user) : e.email}
                      {e.user ? <span className="font-normal text-muted-foreground"> · {e.email}</span> : null}
                    </>
                  }
                  meta={[istDateTime(e.createdAt), describeUserAgent(e.userAgent), e.ip].filter(Boolean).join(" · ")}
                  aside={
                    e.success ? (
                      <MetaPill tone="muted">Signed in</MetaPill>
                    ) : (
                      <MetaPill tone="danger">{LOGIN_FAILURE_LABELS[(e.reason ?? "password") as LoginFailure] ?? "Failed"}</MetaPill>
                    )
                  }
                />
              ))}
            </RowList>
          )}
        </section>
      ) : null}

      <section>
        <Heading count={supportSessions.length || undefined} description={`Every time a Super Admin signed in to this school, and why. The school's support access setting: ${supportAccess}.`}>
          Support sessions
        </Heading>
        {supportSessions.length === 0 ? (
          <p className="text-sm text-muted-foreground">No support sessions yet.</p>
        ) : (
          <RowList className="surface overflow-hidden">
            {supportSessions.map((s) => (
              <Row
                key={s.id}
                title={
                  <>
                    {s.superAdminName}
                    <span className="font-normal text-muted-foreground"> as {s.targetUserLabel}</span>
                  </>
                }
                meta={s.reason}
                aside={
                  <>
                    <MetaPill>{s.mode === "READ_ONLY" ? "Read-only" : "Full access"}</MetaPill>
                    <MetaPill tone="muted">
                      {supportStatus(s, now)} · {format(s.startedAt, "d MMM yyyy, h:mm a")}
                    </MetaPill>
                  </>
                }
              />
            ))}
          </RowList>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Notes & contacts
// ---------------------------------------------------------------------------

async function NotesTab({ schoolId, can }: { schoolId: string; can: Can }) {
  // Follow-up dates are calendar days in Indian time.
  const today = schoolTodayKey("Asia/Kolkata");
  const [notes, contacts, documents] = await Promise.all([
    prisma.schoolNote.findMany({ where: { schoolId }, orderBy: [{ pinned: "desc" }, { createdAt: "desc" }], take: 50 }),
    prisma.schoolContact.findMany({ where: { schoolId }, orderBy: [{ isPrimary: "desc" }, { name: "asc" }] }),
    prisma.schoolDocument.findMany({ where: { schoolId }, orderBy: { createdAt: "desc" } }),
  ]);
  const soon = new Date(`${today}T00:00:00.000Z`).getTime() + 30 * 86_400_000;
  const fileSize = (b: number | null) => (b === null ? null : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);
  return (
    <div className="grid grid-cols-1 items-start gap-x-10 gap-y-12 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section>
        <Heading count={notes.length || undefined} description="Private to Super Admins: calls, agreements, follow-ups. Pin the ones everyone should see first.">
          Notes
        </Heading>
        {notes.length === 0 ? (
          <div className="mb-4">
            <QuietEmpty icon={<StickyNote />} title="No notes yet">
              Write down what was agreed on a call, a discount promised, or when to follow up. Pinned notes also show on the Overview tab.
            </QuietEmpty>
          </div>
        ) : null}
        <SchoolNotes
          schoolId={schoolId}
          today={today}
          notes={notes.map((n) => {
            const remindOn = n.remindOn ? n.remindOn.toISOString().slice(0, 10) : null;
            return {
              id: n.id,
              body: n.body,
              pinned: n.pinned,
              authorName: n.authorName,
              when: formatDistanceToNow(n.createdAt, { addSuffix: true }),
              edited: n.updatedAt.getTime() - n.createdAt.getTime() > 60_000,
              remindOn,
              remindLabel: remindOn ? (remindOn === today ? "Today" : format(new Date(`${remindOn}T00:00:00`), "d MMM")) : null,
              due: !!remindOn && remindOn <= today && !n.doneAt,
              done: !!n.doneAt,
            };
          })}
        />
      </section>
      <section>
        <Heading count={contacts.length || undefined} description="People at the school you deal with, with or without a login.">
          Contacts
        </Heading>
        <SchoolContacts schoolId={schoolId} contacts={contacts.map(({ id, name, title, phone, email, notes, isPrimary }) => ({ id, name, title, phone, email, notes, isPrimary }))} />

        <div className="mt-10">
          <Heading count={documents.length || undefined} description="Signed agreements, purchase orders and quotes. Billing is reminded 30 days before a renewal date.">
            Files
          </Heading>
          <SchoolDocuments
            schoolId={schoolId}
            canManage={can.edit || can.billing}
            documents={documents.map((d) => ({
              id: d.id,
              title: d.title,
              kind: d.kind,
              fileName: d.fileName,
              fileUrl: d.fileUrl,
              size: fileSize(d.fileSize),
              renewsLabel: d.renewsOn ? format(d.renewsOn, "d MMM yyyy") : null,
              renewsSoon: !!d.renewsOn && d.renewsOn.getTime() <= soon,
              meta: `${d.uploadedByName}, ${formatDistanceToNow(d.createdAt, { addSuffix: true })}`,
            }))}
          />
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Settings: profile, setup copy, maintenance, data and deletion
// ---------------------------------------------------------------------------

async function SettingsTab({ school, renderedAt }: { school: School; renderedAt: number }) {
  const otherSchools = await prisma.school.findMany({ where: { id: { not: school.id } }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  return (
    <div className="space-y-10">
      <PlatformSection title="School profile">
        <SchoolProfileForm
          schoolId={school.id}
          initial={{
            name: school.name,
            address: school.address ?? "",
            city: school.city ?? "",
            state: school.state ?? "",
            pincode: school.pincode ?? "",
            phone: school.phone ?? "",
            email: school.email ?? "",
            website: school.website ?? "",
            gstin: school.gstin ?? "",
          }}
        />
      </PlatformSection>

      <PlatformSection title="Copy setup from another school" description="Start this school from a template: classes, subjects, periods, leave and fee categories.">
        <CopySetupForm schoolId={school.id} sources={otherSchools} />
      </PlatformSection>

      <PlatformSection title="Early access" description="Give this school new features before everyone else, to try them with a friendly school first.">
        {EARLY_ACCESS_FEATURES.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing is in early access right now. New features in testing will be listed here to switch on per school.</p>
        ) : (
          <EarlyAccessForm schoolId={school.id} features={EARLY_ACCESS_FEATURES} enabled={school.earlyAccess} />
        )}
      </PlatformSection>

      <PlatformSection
        title="Maintenance"
        description="Make this school read-only for a while (e.g. during a data fix). Its users can still sign in and look; a banner explains why changes are paused."
      >
        <MaintenanceForm schoolId={school.id} until={school.readOnlyUntil?.toISOString() ?? null} message={school.readOnlyMessage} now={renderedAt} />
      </PlatformSection>

      {!school.deletionScheduledAt ? (
        <section className="surface tone-rose border-tone/25 p-4 sm:p-5">
          <h2 className="text-heading">Data and deletion</h2>
          <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">Export everything the school owns, deactivate it, or schedule it for deletion (30-day grace period).</p>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap [&>*:last-child:nth-child(odd)]:col-span-2">
            <ExportDataButton schoolId={school.id} />
            <ToggleSchoolActiveButton schoolId={school.id} isActive={school.isActive} />
            {!school.isActive ? <DeleteSchoolButton schoolId={school.id} schoolName={school.name} /> : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}

