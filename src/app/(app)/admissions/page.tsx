import Link from "next/link";
import type { AdmissionStage, Prisma } from "@prisma/client";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { roleCan } from "@/lib/rbac";
import { utcDay } from "@/lib/library";
import { ADMISSION_STAGES, OPEN_STAGES, SOURCE_LABELS, STAGE_LABELS, STAGE_TONES, conversionRate } from "@/lib/admissions";
import { createEnquiry } from "@/actions/admissions";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormDialog } from "@/components/transport/form-dialog";
import { LibrarySearch } from "@/components/library/library-search";
import { formatDay } from "@/components/library/fields";
import { enquiryFields } from "@/components/admissions/fields";
import { cn } from "@/lib/utils";
import { CalendarClock, CheckCircle2, Inbox, Percent, UserPlus } from "lucide-react";
import { PhoneText } from "@/components/shared/phone-text";

export const dynamic = "force-dynamic";

function FollowUp({ on, today }: { on: Date | null; today: Date }) {
  if (!on) return <span className="text-muted-foreground">—</span>;
  const late = on.getTime() < today.getTime();
  const due = on.getTime() === today.getTime();
  return <span className={late ? "font-medium text-destructive" : due ? "font-medium text-foreground" : "text-muted-foreground"}>{due ? "Today" : formatDay(on)}</span>;
}

export default async function AdmissionsPage({ searchParams }: PageProps<"/admissions">) {
  const session = await requirePermission("admissions.view");
  const schoolId = session.schoolId;
  if (!schoolId) return null;
  const canManage = roleCan(session, "admissions.manage");

  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const stageParam = typeof sp.stage === "string" ? sp.stage : "OPEN";
  const stage = stageParam === "ALL" || ADMISSION_STAGES.includes(stageParam as AdmissionStage) ? stageParam : "OPEN";
  const dueOnly = sp.due === "1";
  const today = utcDay();
  const yearStart = new Date(Date.UTC(today.getUTCFullYear(), 0, 1));

  const where: Prisma.AdmissionEnquiryWhereInput = {
    schoolId,
    ...(stage === "OPEN" ? { stage: { in: OPEN_STAGES } } : stage === "ALL" ? {} : { stage: stage as AdmissionStage }),
    ...(dueOnly ? { stage: { in: OPEN_STAGES }, followUpOn: { lte: today } } : {}),
    ...(q
      ? {
          OR: [
            { studentFirstName: { contains: q, mode: "insensitive" } },
            { studentLastName: { contains: q, mode: "insensitive" } },
            { guardianName: { contains: q, mode: "insensitive" } },
            { guardianPhone: { contains: q } },
            { enquiryNumber: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [classes, byStage, due, enquiries, admittedThisYear] = await Promise.all([
    prisma.schoolClass.findMany({ where: { schoolId }, select: { id: true, name: true }, orderBy: { order: "asc" } }),
    prisma.admissionEnquiry.groupBy({ by: ["stage"], where: { schoolId }, _count: true }),
    prisma.admissionEnquiry.count({ where: { schoolId, stage: { in: OPEN_STAGES }, followUpOn: { lte: today } } }),
    prisma.admissionEnquiry.findMany({
      where,
      include: { class: { select: { name: true } } },
      orderBy: [{ followUpOn: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
      take: 100,
    }),
    prisma.admissionEnquiry.count({ where: { schoolId, stage: "ADMITTED", updatedAt: { gte: yearStart } } }),
  ]);

  const counts = Object.fromEntries(byStage.map((g) => [g.stage, g._count])) as Partial<Record<AdmissionStage, number>>;
  const open = OPEN_STAGES.reduce((s, st) => s + (counts[st] ?? 0), 0);
  const rate = conversionRate(counts.ADMITTED ?? 0, counts.LOST ?? 0);
  const classOptions = classes.map((c) => ({ value: c.id, label: c.name }));

  const chips: { key: string; label: string; count: number }[] = [
    { key: "OPEN", label: "All open", count: open },
    ...ADMISSION_STAGES.map((s) => ({ key: s, label: STAGE_LABELS[s], count: counts[s] ?? 0 })),
    { key: "ALL", label: "Everything", count: Object.values(counts).reduce((a, b) => a + (b ?? 0), 0) },
  ];
  const chipHref = (key: string) => {
    const p = new URLSearchParams();
    if (key !== "OPEN") p.set("stage", key);
    if (q) p.set("q", q);
    const s = p.toString();
    return s ? `/admissions?${s}` : "/admissions";
  };

  return (
    <div>
      <PageHeader
        title="Admissions"
        description="Enquiries from first call to admitted student."
        icon={UserPlus}
        actions={
          canManage ? (
            <FormDialog title="New enquiry" mode="add" addLabel="New enquiry" fields={enquiryFields(classOptions)} initial={{ source: "WALK_IN" }} action={createEnquiry} />
          ) : undefined
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
        <KpiCard index={0} label="Open enquiries" value={open} icon={Inbox} tone="info" />
        <KpiCard index={1} label="Follow-ups due" value={due} href="/admissions?due=1" icon={CalendarClock} tone={due > 0 ? "warning" : "success"} />
        <KpiCard index={2} label="Admitted this year" value={admittedThisYear} icon={CheckCircle2} tone="success" />
        <KpiCard index={3} label="Conversion" value={rate ?? 0} suffix={rate === null ? "" : "%"} icon={Percent} tone="violet" context={rate === null ? "Shows once enquiries close" : "Admitted out of all closed"} />
      </div>

      <nav aria-label="Stages" className="mb-4 flex gap-1.5 overflow-x-auto pb-1">
        {chips.map((c) => {
          const active = !dueOnly && stage === c.key;
          return (
            <Link
              key={c.key}
              href={chipHref(c.key)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[0.8125rem] transition-colors",
                active ? "border-primary/60 bg-primary/15 text-foreground" : "border-input text-muted-foreground hover:text-foreground"
              )}
            >
              {c.label}
              <span className="tabular-nums text-subtle-foreground">{c.count}</span>
            </Link>
          );
        })}
      </nav>

      <LibrarySearch placeholder="Search child, parent, phone or enquiry no." />

      {dueOnly ? (
        <p className="mb-3 text-sm text-muted-foreground">
          Showing follow-ups due today or overdue. <Link href="/admissions" className="text-primary underline-offset-4 hover:underline">Show all open</Link>
        </p>
      ) : null}

      {enquiries.length === 0 ? (
        <EmptyState
          icon={UserPlus}
          title={q || dueOnly || stage !== "OPEN" ? "No matching enquiries" : "No open enquiries"}
          description={canManage ? "Record each family that calls or walks in, and the follow-ups will line up here." : "Enquiries recorded by the office will appear here."}
        />
      ) : (
        <>
          {/* Phones: two-line rows instead of a wide table. */}
          <ul className="surface divide-y overflow-hidden md:hidden">
            {enquiries.map((e) => (
              <li key={e.id}>
                <Link href={`/admissions/${e.id}`} className="block space-y-1.5 px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-[0.9375rem] font-medium">
                        {e.studentFirstName} {e.studentLastName}
                      </p>
                      <p className="truncate text-[0.8125rem] text-muted-foreground">
                        {e.class?.name ?? "Class not set"} · {e.guardianName}
                      </p>
                    </div>
                    <StatusBadge status={e.stage} label={STAGE_LABELS[e.stage]} tone={STAGE_TONES[e.stage]} />
                  </div>
                  <p className="text-[0.8125rem] text-muted-foreground">
                    Follow-up <FollowUp on={e.followUpOn} today={today} />
                  </p>
                </Link>
              </li>
            ))}
          </ul>

          <div className="surface overflow-hidden max-md:hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Child</TableHead>
                  <TableHead>Parent</TableHead>
                  <TableHead>Stage</TableHead>
                  <TableHead>Follow-up</TableHead>
                  <TableHead>Source</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {enquiries.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="font-medium">
                      <Link href={`/admissions/${e.id}`} className="hover:underline">
                        {e.studentFirstName} {e.studentLastName}
                      </Link>
                      <span className="block text-xs font-normal text-muted-foreground">
                        {e.enquiryNumber} · {e.class?.name ?? "Class not set"}
                      </span>
                    </TableCell>
                    <TableCell>
                      {e.guardianName}
                      <a href={`tel:${e.guardianPhone}`} className="block text-xs text-muted-foreground hover:text-foreground">
                        <PhoneText phone={e.guardianPhone} />
                      </a>
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={e.stage} label={STAGE_LABELS[e.stage]} tone={STAGE_TONES[e.stage]} />
                    </TableCell>
                    <TableCell>
                      <FollowUp on={e.followUpOn} today={today} />
                    </TableCell>
                    <TableCell className="text-muted-foreground">{SOURCE_LABELS[e.source]}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {enquiries.length === 100 ? <p className="mt-3 text-xs text-muted-foreground">Showing the first 100. Search or pick a stage to narrow the list.</p> : null}
        </>
      )}
    </div>
  );
}
