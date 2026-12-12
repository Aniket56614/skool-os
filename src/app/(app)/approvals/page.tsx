import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { requirePermission } from "@/lib/auth/guard";
import { APPROVAL_KIND_LABELS, loadApprovals, type ApprovalItem, type ApprovalKind } from "@/lib/school-approvals";
import { PageHeader } from "@/components/shared/page-header";
import { Panel } from "@/components/shared/panel";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { ApproveAllButton, DecisionControls } from "@/components/approvals/decision-controls";
import { cn } from "@/lib/utils";
import { nowMs } from "@/lib/clock";
import { ArrowUpRight, BookOpenCheck, CalendarRange, ClipboardCheck, GraduationCap, HandCoins, ScrollText, Stamp, UserPlus, Wallet, type LucideIcon } from "lucide-react";

const KIND_ICONS: Record<ApprovalKind, LucideIcon> = {
  staffLeave: CalendarRange,
  studentLeave: GraduationCap,
  refund: Wallet,
  admission: UserPlus,
  lessonPlan: BookOpenCheck,
  certificate: ScrollText,
  concession: HandCoins,
  task: ClipboardCheck,
};
const ORDER: ApprovalKind[] = ["staffLeave", "studentLeave", "concession", "refund", "certificate", "admission", "lessonPlan", "task"];
const BULK: ApprovalKind[] = ["staffLeave", "studentLeave", "lessonPlan"];
/** In the "All" view each type shows its oldest few, so one busy type can't bury the rest. */
const PREVIEW = 5;
/** Waiting longer than this many days is called out. */
const STALE_DAYS = 2;

export default async function ApprovalsPage({ searchParams }: PageProps<"/approvals">) {
  const session = await requirePermission("approvals.view");
  if (!session.schoolId) return null;
  const sp = await searchParams;
  const items = await loadApprovals(session);
  const kinds = ORDER.filter((k) => items.some((i) => i.kind === k));
  const kind = typeof sp.kind === "string" && kinds.includes(sp.kind as ApprovalKind) ? (sp.kind as ApprovalKind) : null;
  const shown = kind ? items.filter((i) => i.kind === kind) : items;
  const staleBefore = nowMs() - STALE_DAYS * 86_400_000;
  const stale = items.filter((i) => Date.parse(i.createdAt) < staleBefore).length;

  return (
    <div>
      <PageHeader
        icon={Stamp}
        title="Approvals"
        description={
          items.length === 0
            ? "Everything waiting for your decision, from every module, in one place."
            : `${items.length} waiting for you${stale ? ` · ${stale} for more than ${STALE_DAYS} days` : ""}. Oldest first.`
        }
      />

      {kinds.length > 1 ? (
        <nav aria-label="Filter by type" className="mb-5 flex flex-wrap gap-2">
          <FilterChip href="/approvals" active={!kind} label={`All (${items.length})`} />
          {kinds.map((k) => (
            <FilterChip key={k} href={`/approvals?kind=${k}`} active={kind === k} label={`${APPROVAL_KIND_LABELS[k]} (${items.filter((i) => i.kind === k).length})`} />
          ))}
        </nav>
      ) : null}

      {items.length === 0 ? (
        <EmptyState icon={Stamp} title="All caught up" description="Leave, refunds, concessions, certificate requests, admissions and lesson plans will appear here when they need you." />
      ) : (
        <div className="space-y-5">
          {(kind ? [kind] : kinds).map((k) => {
            const all = shown.filter((i) => i.kind === k);
            const list = kind ? all : all.slice(0, PREVIEW);
            const Icon = KIND_ICONS[k];
            return (
              <Panel
                key={k}
                flush
                icon={Icon}
                title={APPROVAL_KIND_LABELS[k]}
                description={`${all.length} waiting`}
                action={BULK.includes(k) && all.length > 1 ? <ApproveAllButton kind={k} ids={all.map((i) => i.id)} label={`Approve all ${all.length}`} /> : null}
              >
                <ul className="divide-y">
                  {list.map((item) => (
                    <ApprovalRow key={`${item.kind}:${item.id}`} item={item} stale={Date.parse(item.createdAt) < staleBefore} />
                  ))}
                </ul>
                {all.length > list.length ? (
                  <Link href={`/approvals?kind=${k}`} className="block border-t px-4 py-2.5 text-sm text-primary hover:underline sm:px-5">
                    Show all {all.length} {APPROVAL_KIND_LABELS[k].toLowerCase()}
                  </Link>
                ) : null}
              </Panel>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ApprovalRow({ item, stale }: { item: ApprovalItem; stale: boolean }) {
  return (
    <li className="flex flex-col gap-3 px-4 py-4 sm:px-5 lg:flex-row lg:items-start lg:gap-6">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link href={item.href} className="font-medium text-foreground hover:underline">
            {item.title}
          </Link>
          <span className={cn("text-xs", stale ? "text-amber" : "text-subtle-foreground")}>{formatDistanceToNow(new Date(item.createdAt), { addSuffix: true })}</span>
        </div>
        <p className="text-xs text-subtle-foreground">{item.subtitle}</p>
        {item.meta ? <p className="text-sm text-foreground">{item.meta}</p> : null}
        {item.detail ? <p className="line-clamp-3 text-sm text-pretty whitespace-pre-line text-muted-foreground">{item.detail}</p> : null}
      </div>
      {item.linkOnly ? (
        <Button asChild size="sm" variant="outline" className="lg:w-72">
          <Link href={item.href}>
            {item.approveLabel} <ArrowUpRight className="h-4 w-4" />
          </Link>
        </Button>
      ) : (
        <DecisionControls kind={item.kind} id={item.id} approveLabel={item.approveLabel} rejectLabel={item.rejectLabel} rejectNeedsNote={item.rejectNeedsNote} />
      )}
    </li>
  );
}

function FilterChip({ href, active, label }: { href: string; active: boolean; label: string }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn("rounded-full border px-3 py-1 text-[0.8125rem] transition-colors", active ? "border-primary/60 bg-primary/15 text-foreground" : "border-input text-muted-foreground hover:text-foreground")}
    >
      {label}
    </Link>
  );
}
