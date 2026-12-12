import "server-only";

import type { PlanEventKind, Prisma, SchoolPlan } from "@prisma/client";
import { prisma } from "@/lib/db";
import { PLAN_LABELS } from "@/lib/plans";

type Db = Prisma.TransactionClient | typeof prisma;

/** The subscription fields a plan event is derived from. */
export type PlanState = {
  id: string;
  name: string;
  plan: SchoolPlan;
  planIsTrial: boolean;
  planExpiresAt: Date | null;
  isActive: boolean;
};

export type PlanEventInput = {
  kind: PlanEventKind;
  fromPlan?: SchoolPlan | null;
  toPlan?: SchoolPlan | null;
  isTrial?: boolean;
  planExpiresAt?: Date | null;
  note?: string | null;
};

export const PLAN_EVENT_LABELS: Record<PlanEventKind, string> = {
  CREATED: "Joined",
  TRIAL_STARTED: "Trial started",
  PLAN_CHANGED: "Plan changed",
  EXPIRY_CHANGED: "End date changed",
  CONVERTED: "Trial converted to paid",
  RENEWED: "Renewed",
  DEACTIVATED: "Deactivated",
  REACTIVATED: "Reactivated",
  DELETION_SCHEDULED: "Deletion scheduled",
  DELETION_CANCELLED: "Deletion cancelled",
  DELETED: "Deleted",
};

/**
 * The plan events a change from `before` to `after` amounts to: an upgrade or
 * downgrade, a trial becoming paid, a new end date, (de)activation. Several
 * can come from one save.
 */
export function planChangeEvents(before: PlanState, after: PlanState): PlanEventInput[] {
  const events: PlanEventInput[] = [];
  const base = { isTrial: after.planIsTrial, planExpiresAt: after.planExpiresAt };
  if (before.plan !== after.plan) {
    events.push({ ...base, kind: "PLAN_CHANGED", fromPlan: before.plan, toPlan: after.plan, note: `${PLAN_LABELS[before.plan]} → ${PLAN_LABELS[after.plan]}` });
  }
  if (before.planIsTrial && !after.planIsTrial) {
    events.push({ ...base, kind: "CONVERTED", fromPlan: before.plan, toPlan: after.plan });
  } else if (!before.planIsTrial && after.planIsTrial) {
    events.push({ ...base, kind: "TRIAL_STARTED", toPlan: after.plan });
  }
  const expiryChanged = (before.planExpiresAt?.getTime() ?? null) !== (after.planExpiresAt?.getTime() ?? null);
  if (expiryChanged && !events.some((e) => e.kind === "CONVERTED" || e.kind === "TRIAL_STARTED")) {
    events.push({ ...base, kind: "EXPIRY_CHANGED", toPlan: after.plan });
  }
  if (before.isActive !== after.isActive) {
    events.push({ ...base, kind: after.isActive ? "REACTIVATED" : "DEACTIVATED", toPlan: after.plan });
  }
  return events;
}

/** Writes plan events for a school; pass the transaction client when inside one. */
export async function recordPlanEvents(
  db: Db,
  school: Pick<PlanState, "id" | "name">,
  events: PlanEventInput[],
  actorName: string
): Promise<void> {
  if (events.length === 0) return;
  await db.schoolPlanEvent.createMany({
    data: events.map((e) => ({
      schoolId: school.id,
      schoolName: school.name,
      kind: e.kind,
      fromPlan: e.fromPlan ?? null,
      toPlan: e.toPlan ?? null,
      isTrial: e.isTrial ?? false,
      planExpiresAt: e.planExpiresAt ?? null,
      note: e.note ?? null,
      actorName,
    })),
  });
}

/** Shorthand for the common case: record whatever changed between two school rows. */
export async function recordPlanChange(db: Db, before: PlanState, after: PlanState, actorName: string, note?: string) {
  const events = planChangeEvents(before, after).map((e) => (note && !e.note ? { ...e, note } : e));
  await recordPlanEvents(db, after, events, actorName);
}
