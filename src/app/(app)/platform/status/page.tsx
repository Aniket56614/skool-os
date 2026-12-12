import { format, formatDistanceToNow } from "date-fns";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { nowMs } from "@/lib/clock";
import { roleCan } from "@/lib/rbac";
import { RESENDABLE_KINDS } from "@/lib/email";
import { StatusBadge } from "@/components/shared/status-badge";
import type { BriefItem } from "@/components/dashboard/dashboard-hero";
import { FlatStats, Heading, PlatformHero } from "@/components/platform/page-hero";
import { ResendEmailButton } from "@/components/platform/school-tools";
import { MaintenanceForm } from "@/components/platform/security-controls";
import { getPlatformSettings } from "@/lib/platform-settings";
import { EmptyLine, MetaPill, Meter, ROW_FX, Row, RowList } from "@/components/platform/platform-ui";

/** Scheduled jobs and when they should run (see vercel.json). */
const JOBS = [
  { job: "alert-scan", label: "Smart alert scan", schedule: "daily 07:00 IST" },
  { job: "homework-reminders", label: "Homework reminders", schedule: "daily 18:00 IST" },
  { job: "plan-reminders", label: "Renewals, invoices, announcements & setup nudges", schedule: "daily 09:00 IST" },
  { job: "purge-schools", label: "Purge deleted schools & old sign-ins", schedule: "daily 02:30 IST" },
  { job: "weekly-digest", label: "Weekly digest to Super Admins", schedule: "Mondays 09:00 IST" },
];

/** The hosted pooler's session limit (see the db-pool note in the README). */
const POOL_SIZE = 15;

function weekAgo() {
  return new Date(Date.now() - 7 * 86_400_000);
}

async function databaseConnections(): Promise<number | null> {
  try {
    const [row] = await prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database()`;
    return row?.n ?? null;
  } catch {
    return null;
  }
}

type SentryIssue = { id: string; title: string; permalink: string; count: string; lastSeen: string };

/** Unresolved Sentry issues seen in the last 24h, when SENTRY_AUTH_TOKEN / SENTRY_ORG / SENTRY_PROJECT are set. */
async function sentryIssues(): Promise<{ configured: false } | { configured: true; issues: SentryIssue[] | null }> {
  const token = process.env.SENTRY_AUTH_TOKEN;
  const org = process.env.SENTRY_ORG;
  const project = process.env.SENTRY_PROJECT;
  if (!token || !org || !project) return { configured: false };
  const base = process.env.SENTRY_BASE_URL || "https://sentry.io";
  try {
    const res = await fetch(`${base}/api/0/projects/${org}/${project}/issues/?statsPeriod=24h&query=is:unresolved&limit=100`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { configured: true, issues: null };
    return { configured: true, issues: (await res.json()) as SentryIssue[] };
  } catch {
    return { configured: true, issues: null };
  }
}

export default async function PlatformStatusPage() {
  const session = await requirePermission("platform.manageSchools");
  const canResend = roleCan(session, "platform.support");
  const canMaintain = roleCan(session, "platform.editSchools");
  const since = weekAgo();

  const [connections, lastRuns, failedRuns, emailCounts, failedEmails] = await Promise.all([
    databaseConnections(),
    prisma.cronRun.findMany({ where: { job: { in: JOBS.map((j) => j.job) } }, orderBy: { startedAt: "desc" }, distinct: ["job"] }),
    prisma.cronRun.findMany({ where: { ok: false, startedAt: { gte: since } }, orderBy: { startedAt: "desc" }, take: 10 }),
    prisma.emailLog.groupBy({ by: ["status"], where: { createdAt: { gte: since } }, _count: { _all: true } }),
    prisma.emailLog.findMany({ where: { status: "FAILED", createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, take: 20 }),
  ]);
  const [sentry, settings] = await Promise.all([sentryIssues(), getPlatformSettings()]);
  const renderedAt = nowMs();
  const sent = emailCounts.find((c) => c.status === "SENT")?._count._all ?? 0;
  const failed = emailCounts.find((c) => c.status === "FAILED")?._count._all ?? 0;
  const jobsOk = JOBS.filter((j) => lastRuns.find((r) => r.job === j.job)?.ok).length;
  const nearLimit = connections !== null && connections >= POOL_SIZE - 2;
  const issueCount = sentry.configured && sentry.issues ? sentry.issues.length : null;

  const maintenanceOn = !!settings.maintenanceUntil && settings.maintenanceUntil.getTime() > renderedAt;
  const chips: BriefItem[] = [
    ...(maintenanceOn ? [{ label: "Maintenance mode is on", href: "#maintenance", tone: "rose" as const }] : []),
    ...(failedRuns.length ? [{ value: String(failedRuns.length), label: failedRuns.length === 1 ? "job failure this week" : "job failures this week", href: "#jobs", tone: "rose" as const }] : []),
    ...(failedEmails.length ? [{ value: String(failedEmails.length), label: failedEmails.length === 1 ? "email failed" : "emails failed", href: "#email", tone: "amber" as const }] : []),
    ...(nearLimit ? [{ label: "Database close to its connection limit", href: "#database", tone: "rose" as const }] : []),
    ...(issueCount ? [{ value: issueCount === 100 ? "100+" : String(issueCount), label: issueCount === 1 ? "new error" : "new errors", href: "#errors", tone: "amber" as const }] : []),
  ];
  const problems = chips.length;

  return (
    <div>
      <PlatformHero
        title={problems === 0 ? "Everything is running normally." : `${problems} thing${problems === 1 ? " needs" : "s need"} a look.`}
        description="Database load, the daily jobs, email delivery and errors, across the whole platform."
        chips={chips}
        emptyChip="No problems found"
      />

      <FlatStats
        label="Health at a glance"
        stats={[
          {
            label: "Database",
            value: connections === null ? "—" : `${connections} / ${POOL_SIZE}`,
            note: connections === null ? "couldn't read stats" : nearLimit ? "close to the limit" : "connections open",
            tone: nearLimit ? "rose" : undefined,
          },
          {
            label: "Daily jobs",
            value: `${jobsOk} / ${JOBS.length}`,
            note: failedRuns.length
              ? `${failedRuns.length} failure${failedRuns.length === 1 ? "" : "s"} this week`
              : lastRuns.length === 0
                ? "no runs yet"
                : jobsOk === JOBS.length
                  ? "last runs OK"
                  : `${JOBS.length - jobsOk} not run yet`,
            tone: failedRuns.length ? "rose" : jobsOk === JOBS.length ? "emerald" : undefined,
          },
          { label: "Emails, 7 days", value: sent.toLocaleString("en-IN"), note: `${failed} failed`, tone: failed ? "rose" : "emerald" },
          {
            label: "Errors, 24 hours",
            value: issueCount === null ? "—" : issueCount === 100 ? "100+" : String(issueCount),
            note: !sentry.configured ? "Sentry not set up" : issueCount === null ? "couldn't reach Sentry" : issueCount ? "unresolved" : "no new errors",
            tone: issueCount ? "rose" : issueCount === 0 ? "emerald" : undefined,
          },
        ]}
      />

      <div className="mt-10 space-y-10">
        {canMaintain ? (
          <section id="maintenance" className="scroll-mt-24">
            <Heading description="Make every school read-only for a while, e.g. during a migration. Users can still sign in and look; a banner explains why. Super Admins aren't affected.">
              Maintenance mode
            </Heading>
            <div className="surface p-4 sm:p-5">
              <MaintenanceForm until={settings.maintenanceUntil?.toISOString() ?? null} message={settings.maintenanceMessage} now={renderedAt} />
            </div>
          </section>
        ) : null}

        <div className="grid grid-cols-1 gap-x-10 gap-y-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <section id="jobs" className="scroll-mt-24">
            <Heading description="The last run of each daily job.">Daily jobs</Heading>
            <RowList className="surface overflow-hidden">
              {JOBS.map((j) => {
                const run = lastRuns.find((r) => r.job === j.job);
                return (
                  <Row
                    key={j.job}
                    title={j.label}
                    meta={j.schedule}
                    aside={
                      run ? (
                        <>
                          <StatusBadge status={run.ok ? "ACTIVE" : "FAILED"} label={run.ok ? "OK" : "Failed"} tone={run.ok ? "success" : "danger"} />
                          <span className="text-xs text-muted-foreground">{formatDistanceToNow(run.startedAt, { addSuffix: true })}</span>
                        </>
                      ) : (
                        <MetaPill tone="muted">No runs yet</MetaPill>
                      )
                    }
                  />
                );
              })}
            </RowList>
            {failedRuns.length > 0 ? (
              <>
                <h3 className="text-label mt-6 mb-2">Failures this week</h3>
                <RowList className="surface overflow-hidden">
                  {failedRuns.map((r) => (
                    <Row key={r.id} title={r.job} meta={r.error} aside={<span className="text-xs text-muted-foreground">{format(r.startedAt, "d MMM, h:mm a")}</span>} />
                  ))}
                </RowList>
              </>
            ) : null}
          </section>

          <section id="database" className="scroll-mt-24">
            <Heading description={`The hosted pooler allows ${POOL_SIZE} connections at once.`}>Database</Heading>
            {connections === null ? (
              <EmptyLine>Couldn&apos;t read connection stats from the database.</EmptyLine>
            ) : (
              <div>
                <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span className="text-metric text-3xl">{connections}</span>
                  <span className="text-muted-foreground">of {POOL_SIZE} connections open</span>
                </p>
                <Meter value={connections} max={POOL_SIZE} danger={85} className="mt-3 h-2" />
                <p className={nearLimit ? "mt-3 text-[0.8125rem] text-destructive" : "mt-3 text-[0.8125rem] text-muted-foreground"}>
                  {nearLimit ? "Close to the limit. Pages may slow down or fail to load." : "Plenty of headroom."}
                </p>
              </div>
            )}
          </section>
        </div>

        <section id="email" className="scroll-mt-24">
          <Heading count={failedEmails.length ? `${failedEmails.length} to check` : undefined} description={`Last 7 days: ${sent} sent, ${failed} failed.`}>
            Email delivery
          </Heading>
          {failedEmails.length === 0 ? (
            <p className="text-sm text-muted-foreground">No failed emails this week.</p>
          ) : (
            <RowList className="surface overflow-hidden">
              {failedEmails.map((e) => (
                <Row
                  key={e.id}
                  title={e.subject}
                  meta={`${e.to} · ${format(e.createdAt, "d MMM, h:mm a")}${e.error ? ` · ${e.error}` : ""}`}
                  aside={canResend && e.userId && RESENDABLE_KINDS.has(e.kind) ? <ResendEmailButton logId={e.id} /> : null}
                />
              ))}
            </RowList>
          )}
        </section>

        <section id="errors" className="scroll-mt-24">
          <Heading description="Unresolved issues seen in the last 24 hours.">Errors (Sentry)</Heading>
          {!sentry.configured ? (
            <p className="text-sm text-muted-foreground">
              Set <code className="rounded bg-muted px-1 py-0.5 text-xs">SENTRY_AUTH_TOKEN</code>, <code className="rounded bg-muted px-1 py-0.5 text-xs">SENTRY_ORG</code> and{" "}
              <code className="rounded bg-muted px-1 py-0.5 text-xs">SENTRY_PROJECT</code> to show error counts here.
            </p>
          ) : sentry.issues === null ? (
            <p className="text-sm text-muted-foreground">Couldn&apos;t reach Sentry.</p>
          ) : sentry.issues.length === 0 ? (
            <p className="text-sm text-muted-foreground">No unresolved errors in the last 24 hours.</p>
          ) : (
            <RowList className="surface overflow-hidden">
              {sentry.issues.slice(0, 8).map((i) => (
                <li key={i.id}>
                  <a
                    href={i.permalink}
                    target="_blank"
                    rel="noreferrer"
                    className={`flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5 ${ROW_FX}`}
                  >
                    <span className="min-w-0 font-medium wrap-anywhere">{i.title}</span>
                    <MetaPill tone="muted" className="shrink-0">
                      {i.count} events
                    </MetaPill>
                  </a>
                </li>
              ))}
            </RowList>
          )}
        </section>
      </div>
    </div>
  );
}
