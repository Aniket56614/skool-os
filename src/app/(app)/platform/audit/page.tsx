import Link from "next/link";
import { format } from "date-fns";
import { History } from "lucide-react";
import type { AuditAction, Prisma } from "@prisma/client";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { Heading, PlatformHero, QuietEmpty } from "@/components/platform/page-hero";
import { PaginationBar } from "@/components/shared/pagination-bar";
import { StatusBadge } from "@/components/shared/status-badge";
import { MetaPill, ROW_FX } from "@/components/platform/platform-ui";
import type { Tone } from "@/lib/tones";

const PAGE_SIZE = 30;

const ACTIONS: Record<AuditAction, { label: string; tone: Tone }> = {
  CREATE: { label: "Created", tone: "emerald" },
  UPDATE: { label: "Updated", tone: "blue" },
  DELETE: { label: "Deleted", tone: "rose" },
};

/** "PlatformAnnouncement" → "Platform announcement". */
function humanize(name: string) {
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Changes made at platform level: anything a Super Admin changed (schools,
 * plans, admins, announcements) plus changes made inside a school during a
 * full-access support session. Like the school audit log, data changes only.
 */
export default async function PlatformAuditPage({ searchParams }: PageProps<"/platform/audit">) {
  await requirePermission("platform.audit");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);

  const where: Prisma.AuditLogWhereInput = {
    OR: [{ userRole: "SUPER_ADMIN" }, { schoolId: null }, { impersonatorId: { not: null } }],
  };
  const [entries, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { school: { select: { id: true, name: true } } },
    }),
    prisma.auditLog.count({ where }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      <PlatformHero
        title={total ? `${total.toLocaleString("en-IN")} change${total === 1 ? "" : "s"} on record.` : "No platform changes yet."}
        description="Everything Super Admins changed (schools, plans, admins, announcements, settings), plus changes made inside a school during a full-access support sign-in. Data changes only; sign-ins are on the Security page."
      />

      {entries.length === 0 ? (
        <QuietEmpty icon={<History />} title="Nothing changed yet">
          Creating a school, changing a plan, resetting an admin&apos;s password or sending an announcement each leaves a line here, with who did it and when.
        </QuietEmpty>
      ) : (
        <section className="space-y-3">
          <Heading count={`page ${page} of ${totalPages}`}>Newest first</Heading>
          <ol className="surface divide-y divide-border overflow-hidden text-sm">
            {entries.map((e) => (
              <li
                key={e.id}
                className={`grid grid-cols-1 gap-x-4 gap-y-2 px-4 py-3.5 sm:grid-cols-[6.5rem_minmax(0,1fr)] sm:px-5 lg:grid-cols-[6.5rem_minmax(0,1fr)_14rem] ${ROW_FX}`}
              >
                <div>
                  <StatusBadge status={e.action} label={ACTIONS[e.action].label} tone={ACTIONS[e.action].tone} />
                </div>
                <div className="min-w-0">
                  <p className="wrap-anywhere">
                    <span className="text-muted-foreground">{humanize(e.entityType)}</span>
                    {e.entityLabel ? <span className="font-medium"> · {e.entityLabel}</span> : null}
                  </p>
                  {e.description ? <p className="mt-0.5 text-[0.8125rem] text-muted-foreground wrap-anywhere">{e.description}</p> : null}
                  {e.school ? (
                    <Link href={`/platform/schools/${e.school.id}`} className="mt-1.5 inline-flex max-w-full">
                      <MetaPill className="transition-colors hover:border-border-strong hover:text-primary">{e.school.name}</MetaPill>
                    </Link>
                  ) : null}
                </div>
                <div className="min-w-0 text-[0.8125rem] sm:col-start-2 lg:col-start-auto lg:text-right">
                  <p className="font-medium wrap-anywhere">{e.userName}</p>
                  <p className="text-muted-foreground">
                    {e.impersonatorId ? "via Super Admin sign-in · " : ""}
                    {format(e.createdAt, "d MMM yyyy, h:mm a")}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          <PaginationBar
            page={page}
            totalPages={totalPages}
            totalItems={total}
            pageSize={PAGE_SIZE}
            buildHref={(p) => (p === 1 ? "/platform/audit" : `/platform/audit?page=${p}`)}
          />
        </section>
      )}
    </div>
  );
}
