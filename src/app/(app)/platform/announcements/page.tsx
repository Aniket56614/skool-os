import { Megaphone } from "lucide-react";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { PLAN_LABELS } from "@/lib/plans";
import { istDateTime } from "@/lib/ist";
import { announcementReads } from "@/lib/announcements";
import { PlatformHero } from "@/components/platform/page-hero";
import { EmptyState } from "@/components/shared/empty-state";
import { AnnouncementForm, CancelScheduledButton } from "@/components/platform/announcement-form";
import { ReleaseNotesManager } from "@/components/platform/release-notes-manager";
import { MetaPill, Meter, PlatformSection, ROW_FX } from "@/components/platform/platform-ui";

export default async function PlatformAnnouncementsPage() {
  await requirePermission("platform.announce");
  const [announcements, scheduled, releaseNotes] = await Promise.all([
    prisma.platformAnnouncement.findMany({ where: { sentAt: { not: null } }, orderBy: { sentAt: "desc" }, take: 50 }),
    prisma.platformAnnouncement.findMany({ where: { sentAt: null }, orderBy: { scheduledFor: "asc" } }),
    prisma.releaseNote.findMany({ orderBy: { publishedAt: "desc" }, take: 10 }),
  ]);
  const reads = await announcementReads(announcements.map((a) => a.id));
  const audienceLabel = (a: (typeof announcements)[number]) =>
    a.schoolIds.length ? `${a.schoolIds.length} selected school${a.schoolIds.length === 1 ? "" : "s"}` : a.plan ? `${PLAN_LABELS[a.plan]} schools` : "Every school";

  return (
    <div className="space-y-5 sm:space-y-6">
      <PlatformHero
        title={scheduled.length ? `${scheduled.length} announcement${scheduled.length === 1 ? "" : "s"} scheduled.` : "Talk to every school."}
        description="Announcements arrive in the notifications of the admins or staff you pick, now or at a set time. “What's new” notes show once to school users when they next open the app."
      />

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <PlatformSection title="New announcement" description="Choose who gets it and when, and optionally show it as a banner." className="xl:sticky xl:top-20">
          <AnnouncementForm />
        </PlatformSection>

        <div className="min-w-0 space-y-5">
          {scheduled.length > 0 ? (
            <PlatformSection flush title="Scheduled" count={scheduled.length}>
              <ul className="divide-y divide-border">
                {scheduled.map((a) => (
                  <li key={a.id} className={`flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5 ${ROW_FX}`}>
                    <div className="min-w-0">
                      <p className="font-medium wrap-anywhere">{a.title}</p>
                      <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
                        Goes out {a.scheduledFor ? istDateTime(a.scheduledFor) : "soon"} · {a.audience === "ADMINS" ? "Admins" : "All staff"} · {audienceLabel(a)}
                      </p>
                    </div>
                    <CancelScheduledButton id={a.id} />
                  </li>
                ))}
              </ul>
            </PlatformSection>
          ) : null}

          <PlatformSection flush title="Sent" count={announcements.length || undefined}>
            {announcements.length === 0 ? (
              <EmptyState icon={Megaphone} bordered={false} title="Nothing sent yet" description="Announcements you send will be listed here." />
            ) : (
              <ul className="divide-y divide-border">
                {announcements.map((a) => {
                  const read = reads.get(a.id) ?? 0;
                  return (
                    <li key={a.id} className={`px-4 py-4 sm:px-5 ${ROW_FX}`}>
                      <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                        <p className="font-medium wrap-anywhere">{a.title}</p>
                        <p className="shrink-0 text-xs text-muted-foreground">{istDateTime(a.sentAt!)}</p>
                      </div>
                      <p className="mt-1 text-sm whitespace-pre-line text-muted-foreground wrap-anywhere">{a.body}</p>
                      <div className="mt-3 flex flex-wrap items-center gap-1.5">
                        <MetaPill>{a.audience === "ADMINS" ? "Admins" : "All staff"}</MetaPill>
                        <MetaPill>{audienceLabel(a)}</MetaPill>
                        <MetaPill tone="muted">
                          {a.recipientCount} recipient{a.recipientCount === 1 ? "" : "s"} · {a.schoolCount} school{a.schoolCount === 1 ? "" : "s"}
                        </MetaPill>
                        {a.bannerEndsAt ? <MetaPill tone="muted">Banner until {istDateTime(a.bannerEndsAt).split(",")[0]}</MetaPill> : null}
                        <MetaPill tone="muted">By {a.createdByName}</MetaPill>
                      </div>
                      <div className="mt-3 flex max-w-sm items-center gap-3 text-xs text-muted-foreground">
                        <Meter value={read} max={a.recipientCount} danger={101} className="flex-1" />
                        <span className="shrink-0 tabular-nums">
                          {read} of {a.recipientCount} read
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </PlatformSection>
        </div>
      </div>

      <PlatformSection
        flush
        className="mt-5"
        title="What's new"
        description="Product updates, shown once in a small panel the next time school users open the app. Use an announcement for anything urgent."
      >
        <ReleaseNotesManager
          notes={releaseNotes.map((n) => ({
            id: n.id,
            title: n.title,
            body: n.body,
            audience: n.audience,
            meta: `${istDateTime(n.publishedAt)} · ${n.createdByName}`,
          }))}
        />
      </PlatformSection>
    </div>
  );
}
