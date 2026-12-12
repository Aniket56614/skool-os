import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { msAgo } from "@/lib/clock";
import { currentLockouts } from "@/lib/auth/login-throttle";
import { LOGIN_EVENT_RETENTION_DAYS, LOGIN_FAILURE_LABELS, describeUserAgent, type LoginFailure } from "@/lib/login-events";
import { istDateTime } from "@/lib/ist";
import type { BriefItem } from "@/components/dashboard/dashboard-hero";
import { FlatStats, Heading, PlatformHero, QuietEmpty } from "@/components/platform/page-hero";
import { MetaPill, Row, RowList } from "@/components/platform/platform-ui";
import { UnlockButton } from "@/components/platform/security-controls";

/** Failures from one email or IP within a day that are worth a look. */
const REPEAT_THRESHOLD = 5;

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

export default async function PlatformSecurityPage() {
  await requirePermission("platform.support");
  const since = msAgo(86_400_000);

  const [lockouts, failed24h, ok24h, byEmail, byIp, recentFailures] = await Promise.all([
    currentLockouts(),
    prisma.loginEvent.count({ where: { success: false, createdAt: { gte: since } } }),
    prisma.loginEvent.count({ where: { success: true, createdAt: { gte: since } } }),
    prisma.loginEvent.groupBy({
      by: ["email"],
      where: { success: false, createdAt: { gte: since } },
      _count: { _all: true },
      having: { email: { _count: { gte: REPEAT_THRESHOLD } } },
      orderBy: { _count: { email: "desc" } },
      take: 20,
    }),
    prisma.loginEvent.groupBy({
      by: ["ip"],
      where: { success: false, createdAt: { gte: since }, ip: { not: null } },
      _count: { _all: true },
      having: { ip: { _count: { gte: REPEAT_THRESHOLD } } },
      orderBy: { _count: { ip: "desc" } },
      take: 20,
    }),
    prisma.loginEvent.findMany({
      where: { success: false },
      orderBy: { createdAt: "desc" },
      take: 40,
      include: { school: { select: { id: true, name: true } } },
    }),
  ]);
  // How many different accounts each busy IP tried: one IP guessing many accounts is the pattern to worry about.
  const ipAccounts = byIp.length
    ? await prisma.loginEvent.groupBy({ by: ["ip", "email"], where: { success: false, createdAt: { gte: since }, ip: { in: byIp.map((r) => r.ip!) } } })
    : [];
  const accountsPerIp = new Map<string, number>();
  for (const r of ipAccounts) accountsPerIp.set(r.ip!, (accountsPerIp.get(r.ip!) ?? 0) + 1);

  const repeated = byEmail.length + byIp.length;
  const quiet = lockouts.length === 0 && repeated === 0 && failed24h === 0;
  const chips: BriefItem[] = [
    ...(lockouts.length ? [{ value: String(lockouts.length), label: lockouts.length === 1 ? "locked out now" : "locked out now", href: "#locked", tone: "rose" as const }] : []),
    ...(byIp.length ? [{ value: String(byIp.length), label: byIp.length === 1 ? "IP with repeated failures" : "IPs with repeated failures", href: "#repeated", tone: "amber" as const }] : []),
    ...(byEmail.length ? [{ value: String(byEmail.length), label: byEmail.length === 1 ? "account with repeated failures" : "accounts with repeated failures", href: "#repeated", tone: "amber" as const }] : []),
  ];

  return (
    <div>
      <PlatformHero
        title={quiet ? "All quiet." : failed24h ? `${plural(failed24h, "failed sign-in", "failed sign-ins")} today.` : "Some accounts need a look."}
        description={
          quiet
            ? `No failed sign-ins or lockouts in the last 24 hours, across every school. Sign-in history is kept for ${LOGIN_EVENT_RETENTION_DAYS} days.`
            : `Wrong passwords, unknown emails and lockouts across every school, in the last 24 hours. History is kept for ${LOGIN_EVENT_RETENTION_DAYS} days.`
        }
        chips={chips}
        emptyChip="Nothing to act on"
      />

      <FlatStats
        label="Sign-ins in the last 24 hours"
        stats={[
          { label: "Signed in", value: ok24h.toLocaleString("en-IN"), note: "last 24 hours" },
          { label: "Failed", value: failed24h.toLocaleString("en-IN"), note: failed24h ? "last 24 hours" : "none", tone: failed24h ? undefined : "emerald" },
          { label: "Locked out", value: lockouts.length.toLocaleString("en-IN"), note: lockouts.length ? "right now" : "nobody", tone: lockouts.length ? "rose" : "emerald" },
          { label: "Repeated failures", value: repeated.toLocaleString("en-IN"), note: `${REPEAT_THRESHOLD}+ from one account or IP`, tone: repeated ? "amber" : undefined },
        ]}
      />

      <div className="mt-10 space-y-10">
        {lockouts.length > 0 ? (
          <section id="locked" className="scroll-mt-24">
            <Heading count={lockouts.length} description="Too many failed attempts within 15 minutes. Each lock lifts by itself at the time shown; unlock early once you know it's really them.">
              Locked out now
            </Heading>
            <RowList className="surface overflow-hidden">
              {lockouts.map((l) => (
                <Row
                  key={`${l.kind}:${l.value}`}
                  title={l.value}
                  meta={`${l.kind === "email" ? "Account" : "IP address"} · ${l.attempts} attempts · unlocks by itself ${istDateTime(l.until)}`}
                  aside={<UnlockButton kind={l.kind} value={l.value} />}
                />
              ))}
            </RowList>
          </section>
        ) : null}

        {repeated > 0 ? (
          <section id="repeated" className="grid scroll-mt-24 grid-cols-1 gap-x-8 gap-y-10 lg:grid-cols-2">
            <div>
              <Heading count={byEmail.length || undefined} description="Usually a forgotten password; many in a row can mean guessing.">
                Accounts failing repeatedly
              </Heading>
              {byEmail.length === 0 ? (
                <p className="text-sm text-muted-foreground">None in the last 24 hours.</p>
              ) : (
                <RowList className="surface overflow-hidden">
                  {byEmail.map((r) => (
                    <Row
                      key={r.email}
                      href={`/platform/people?q=${encodeURIComponent(r.email)}`}
                      title={r.email}
                      aside={<MetaPill tone="danger">{r._count._all} failed</MetaPill>}
                    />
                  ))}
                </RowList>
              )}
            </div>
            <div>
              <Heading count={byIp.length || undefined} description="One IP trying many accounts suggests password guessing.">
                IP addresses failing repeatedly
              </Heading>
              {byIp.length === 0 ? (
                <p className="text-sm text-muted-foreground">None in the last 24 hours.</p>
              ) : (
                <RowList className="surface overflow-hidden">
                  {byIp.map((r) => {
                    const accounts = accountsPerIp.get(r.ip!) ?? 1;
                    return (
                      <Row
                        key={r.ip}
                        title={r.ip}
                        meta={`${accounts} account${accounts === 1 ? "" : "s"} tried`}
                        aside={<MetaPill tone={accounts >= 3 ? "danger" : undefined}>{r._count._all} failed</MetaPill>}
                      />
                    );
                  })}
                </RowList>
              )}
            </div>
          </section>
        ) : null}

        <section>
          <Heading count={recentFailures.length || undefined}>Recent failed sign-ins</Heading>
          {recentFailures.length === 0 ? (
            <QuietEmpty icon={<ShieldCheck />} title="No failed sign-ins on record">
              When someone gets a password wrong, it shows up here with their school, device and IP address. After 5 wrong tries
              in 15 minutes the account locks for a while, and you can unlock it from this page.
            </QuietEmpty>
          ) : (
            <RowList className="surface overflow-hidden">
              {recentFailures.map((e) => (
                <Row
                  key={e.id}
                  title={e.email}
                  meta={
                    <>
                      {istDateTime(e.createdAt)}
                      {e.school ? (
                        <>
                          {" · "}
                          <Link href={`/platform/schools/${e.school.id}`} className="hover:text-foreground hover:underline">
                            {e.school.name}
                          </Link>
                        </>
                      ) : null}
                      {[describeUserAgent(e.userAgent), e.ip].filter(Boolean).map((x) => ` · ${x}`)}
                    </>
                  }
                  aside={<MetaPill tone="danger">{LOGIN_FAILURE_LABELS[(e.reason ?? "password") as LoginFailure] ?? "Failed"}</MetaPill>}
                />
              ))}
            </RowList>
          )}
        </section>
      </div>
    </div>
  );
}
