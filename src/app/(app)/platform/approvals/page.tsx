import { formatDistanceToNow } from "date-fns";
import { Hourglass, Layers, ShieldCheck, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { requirePermission } from "@/lib/auth/guard";
import { prisma } from "@/lib/db";
import { APPROVAL_HOURS, BULK_APPROVAL_THRESHOLD, expireApprovals } from "@/lib/platform-approvals";
import { istDateTime } from "@/lib/ist";
import { Heading, PlatformHero, QuietEmpty } from "@/components/platform/page-hero";
import { ROW_FX } from "@/components/platform/platform-ui";
import { ApprovalActions } from "@/components/platform/approval-actions";
import { cn } from "@/lib/utils";

const KIND: Record<string, { label: string; icon: ReactNode; tone: string }> = {
  "delete-school": { label: "Delete school", icon: <Trash2 />, tone: "tone-rose" },
  "bulk-update": { label: "Bulk plan change", icon: <Layers />, tone: "tone-blue" },
};

const STATUS: Record<string, { label: string; tone: string }> = {
  APPROVED: { label: "Approved", tone: "tone-emerald" },
  REJECTED: { label: "Rejected", tone: "tone-rose" },
  EXPIRED: { label: "Lapsed", tone: "" },
  WITHDRAWN: { label: "Withdrawn", tone: "" },
};

/** Load approval records and their request-time clock together, after authorization. */
async function loadApprovalRows() {
  await expireApprovals();
  const [pending, decided] = await Promise.all([
    prisma.platformApproval.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" } }),
    prisma.platformApproval.findMany({ where: { status: { not: "PENDING" } }, orderBy: { decidedAt: "desc" }, take: 30 }),
  ]);
  return { pending, decided, now: Date.now() };
}

/**
 * Risky changes waiting for a second Owner: scheduling a school for deletion,
 * and plan changes across more than ten schools at once.
 */
export default async function ApprovalsPage() {
  const session = await requirePermission("platform.editSchools");
  const { pending, decided, now } = await loadApprovalRows();
  const forMe = pending.filter((p) => p.requestedById !== session.userId);
  const mine = pending.filter((p) => p.requestedById === session.userId);

  const pendingRow = (p: (typeof pending)[number], isMine: boolean) => {
    const kind = KIND[p.kind] ?? { label: p.kind, icon: <ShieldCheck />, tone: "" };
    const hoursLeft = Math.max(0, Math.round((p.expiresAt.getTime() - now) / 3_600_000));
    const urgent = hoursLeft < 24;
    return (
      <li key={p.id} className={cn("flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:gap-5 sm:px-5", ROW_FX)}>
        <span
          aria-hidden
          className={cn("hidden size-9 shrink-0 items-center justify-center rounded-xl bg-tone/10 text-tone sm:flex [&_svg]:size-4", kind.tone)}
        >
          {kind.icon}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-muted-foreground">{kind.label}</p>
          <p className="mt-0.5 font-medium text-pretty wrap-anywhere">{p.summary}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] text-muted-foreground">
            <span>
              Asked by {isMine ? "you" : p.requestedByName} {formatDistanceToNow(p.createdAt, { addSuffix: true })}
            </span>
            <span
              title={`Lapses ${istDateTime(p.expiresAt)}`}
              className={cn("inline-flex items-center gap-1 text-xs tabular-nums", urgent ? "text-rose" : "text-subtle-foreground")}
            >
              <Hourglass className="size-3" aria-hidden />
              {hoursLeft < 1 ? "lapses within the hour" : hoursLeft < 48 ? `${hoursLeft}h left` : `${Math.round(hoursLeft / 24)} days left`}
            </span>
          </p>
        </div>
        <div className="shrink-0">
          <ApprovalActions id={p.id} mine={isMine} />
        </div>
      </li>
    );
  };

  return (
    <div>
      <PlatformHero
        title={
          forMe.length
            ? `${forMe.length} change${forMe.length === 1 ? " needs" : "s need"} your approval.`
            : mine.length
              ? "Waiting on another Owner."
              : "Nothing waiting for approval."
        }
        description={`When there are two or more Owners, deleting a school and plan changes across more than ${BULK_APPROVAL_THRESHOLD} schools at once need a second Owner to say yes. Requests lapse after ${APPROVAL_HOURS / 24} days.`}
      />

      {pending.length === 0 ? (
        <QuietEmpty icon={<ShieldCheck />} title="All clear">
          Nobody is waiting on a decision. Requests show up here, and in the notifications of every other Owner, as soon as they are made.
        </QuietEmpty>
      ) : (
        <div className="space-y-10">
          {forMe.length ? (
            <section>
              <Heading count={forMe.length} description="Another Owner asked. Approving runs the change straight away, in your name.">
                For you to decide
              </Heading>
              <ul className="surface divide-y divide-border overflow-hidden text-sm">{forMe.map((p) => pendingRow(p, false))}</ul>
            </section>
          ) : null}
          {mine.length ? (
            <section>
              <Heading count={mine.length} description="Waiting for another Owner. You'll get a notification when they decide.">
                Asked by you
              </Heading>
              <ul className="surface divide-y divide-border overflow-hidden text-sm">{mine.map((p) => pendingRow(p, true))}</ul>
            </section>
          ) : null}
        </div>
      )}

      {decided.length ? (
        <section className="mt-12">
          <Heading count={decided.length} description="The last 30 decisions.">
            History
          </Heading>
          <ol className="divide-y divide-border border-y text-sm">
            {decided.map((p) => {
              // A withdrawn request is stored as rejected with no one deciding it.
              const status = (p.status === "REJECTED" && !p.decidedByName ? STATUS.WITHDRAWN : STATUS[p.status]) ?? { label: p.status, tone: "" };
              return (
                <li key={p.id} className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-start sm:gap-5">
                  <span
                    className={cn(
                      "inline-flex w-fit shrink-0 items-center gap-1.5 text-xs font-medium sm:mt-0.5 sm:w-24",
                      status.tone ? cn(status.tone, "text-tone") : "text-subtle-foreground"
                    )}
                  >
                    <span aria-hidden className="size-1.5 rounded-full bg-current" />
                    {status.label}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-pretty wrap-anywhere">{p.summary}</p>
                    <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
                      {[
                        `${KIND[p.kind]?.label ?? p.kind}, asked by ${p.requestedByName}`,
                        p.decidedByName ? `${status.label.toLowerCase()} by ${p.decidedByName}` : null,
                        p.outcome,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  {p.decidedAt ? <time className="shrink-0 text-xs text-subtle-foreground tabular-nums sm:mt-0.5">{istDateTime(p.decidedAt)}</time> : null}
                </li>
              );
            })}
          </ol>
        </section>
      ) : null}
    </div>
  );
}
