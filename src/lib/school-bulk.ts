import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { addDays } from "date-fns";
import { z } from "zod";
import type { Prisma, School } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { SessionPayload } from "@/lib/auth/session";
import { recordAudit } from "@/lib/audit";
import { recordPlanChange } from "@/lib/plan-events";
import { GATED_MODULES, PLAN_LABELS, planIncludes } from "@/lib/plans";

/**
 * One change applied to many schools from the Schools list, its undo, and
 * the wording used for both. Shared by the bulk action and by approvals
 * (a large plan change runs once a second Owner approves it).
 */

/** Tags are lower-case words or short phrases; the list is capped so a row stays readable. */
export const tagSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(30, "Keep tags under 30 characters")
  .regex(/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u, "Tags can use letters, numbers, spaces, - and _");

export const idsSchema = z.array(z.string().min(1)).min(1, "Select at least one school").max(500);

export const bulkSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("extend"), days: z.number().int().min(1).max(3660) }),
  z.object({ kind: z.literal("endDate"), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date") }),
  z.object({ kind: z.literal("plan"), plan: z.enum(["BASIC", "STANDARD", "ADVANCED"]) }),
  z.object({ kind: z.literal("module"), module: z.string(), enabled: z.boolean() }),
  z.object({ kind: z.literal("addTag"), tag: tagSchema }),
  z.object({ kind: z.literal("removeTag"), tag: tagSchema }),
]);
export type BulkSchoolAction = z.infer<typeof bulkSchema>;

/** Tag changes are housekeeping; the rest change what schools pay for or can use. */
export const isPlanAffecting = (action: Pick<BulkSchoolAction, "kind">) => action.kind !== "addTag" && action.kind !== "removeTag";

/** What a bulk action changes on one school, or null when it doesn't apply to it. */
function bulkChange(school: School, action: BulkSchoolAction): Prisma.SchoolUpdateInput | null {
  switch (action.kind) {
    case "extend": {
      // From the current end date, or today if it has already lapsed. Plans that never end are left alone.
      if (!school.planExpiresAt) return null;
      const from = school.planExpiresAt > new Date() ? school.planExpiresAt : new Date();
      return { planExpiresAt: addDays(from, action.days) };
    }
    case "endDate":
      return { planExpiresAt: new Date(`${action.date}T23:59:59.999+05:30`) };
    case "plan":
      return school.plan === action.plan ? null : { plan: action.plan };
    case "module": {
      const inPlan = planIncludes(school.plan, GATED_MODULES.find((m) => m.key === action.module)!.plan);
      const extra = new Set(school.extraModules);
      const disabled = new Set(school.disabledModules);
      if (action.enabled) {
        disabled.delete(action.module);
        if (!inPlan) extra.add(action.module);
      } else {
        extra.delete(action.module);
        if (inPlan) disabled.add(action.module);
      }
      return { extraModules: [...extra], disabledModules: [...disabled] };
    }
    case "addTag":
      return school.tags.includes(action.tag) || school.tags.length >= 12 ? null : { tags: [...school.tags, action.tag] };
    case "removeTag":
      return school.tags.includes(action.tag) ? { tags: school.tags.filter((t) => t !== action.tag) } : null;
  }
}

export function bulkDescription(action: BulkSchoolAction): string {
  switch (action.kind) {
    case "extend":
      return `Plan extended by ${action.days} days`;
    case "endDate":
      return `Plan end date set to ${action.date}`;
    case "plan":
      return `Plan changed to ${PLAN_LABELS[action.plan]}`;
    case "module": {
      const label = GATED_MODULES.find((m) => m.key === action.module)?.label ?? action.module;
      return `${label} ${action.enabled ? "switched on" : "switched off"}`;
    }
    case "addTag":
      return `Tagged "${action.tag}"`;
    case "removeTag":
      return `Tag "${action.tag}" removed`;
  }
}

// ---------------------------------------------------------------------------
// Undo tokens
// ---------------------------------------------------------------------------

/** How long the "Undo" on a bulk change stays valid. */
export const UNDO_MINUTES = 10;

type UndoRow = { id: string; plan: School["plan"]; planExpiresAt: string | null; extraModules: string[]; disabledModules: string[]; tags: string[] };
export type UndoPayload = { by: string; kind: BulkSchoolAction["kind"]; rows: UndoRow[]; exp: number };

const undoKey = () => `bulk-undo:${process.env.AUTH_SECRET ?? ""}`;

/** The school values from before a bulk change, signed so the browser can hand them back but not alter them. */
function signUndo(payload: UndoPayload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${createHmac("sha256", undoKey()).update(body).digest("base64url")}`;
}

export function readUndo(token: string): UndoPayload | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", undoKey()).update(body).digest("base64url");
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString()) as UndoPayload;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Apply and undo
// ---------------------------------------------------------------------------

/**
 * Applies the change to each school, one at a time (an update, an audit row
 * and plan events each; the pooler is small). `note` is added to the audit
 * description, e.g. who approved it. Returns the counts and an undo token.
 */
export async function applyBulkUpdate(session: SessionPayload, schoolIds: string[], action: BulkSchoolAction, note?: string) {
  const schools = await prisma.school.findMany({ where: { id: { in: schoolIds } } });
  const previous: UndoRow[] = [];
  const description = `${bulkDescription(action)} (bulk${note ? `, ${note}` : ""})`;
  for (const school of schools) {
    const change = bulkChange(school, action);
    if (!change) continue;
    previous.push({
      id: school.id,
      plan: school.plan,
      planExpiresAt: school.planExpiresAt?.toISOString() ?? null,
      extraModules: school.extraModules,
      disabledModules: school.disabledModules,
      tags: school.tags,
    });
    await prisma.$transaction(async (tx) => {
      const updated = await tx.school.update({ where: { id: school.id }, data: change });
      await recordAudit(
        session,
        { action: "UPDATE", entityType: "School", entityId: school.id, entityLabel: school.name, before: school, after: updated, description, schoolId: school.id },
        tx
      );
      await recordPlanChange(tx, school, updated, session.name || session.email, note);
    });
  }
  const changed = previous.length;
  return {
    changed,
    skipped: schools.length - changed,
    undo: changed ? signUndo({ by: session.userId, kind: action.kind, rows: previous, exp: Date.now() + UNDO_MINUTES * 60_000 }) : undefined,
  };
}

/** Puts every school back the way the undo token recorded. */
export async function applyUndo(session: SessionPayload, payload: UndoPayload) {
  const schools = await prisma.school.findMany({ where: { id: { in: payload.rows.map((r) => r.id) } } });
  for (const school of schools) {
    const row = payload.rows.find((r) => r.id === school.id)!;
    await prisma.$transaction(async (tx) => {
      const restored = await tx.school.update({
        where: { id: school.id },
        data: {
          plan: row.plan,
          planExpiresAt: row.planExpiresAt ? new Date(row.planExpiresAt) : null,
          extraModules: row.extraModules,
          disabledModules: row.disabledModules,
          tags: row.tags,
        },
      });
      await recordAudit(
        session,
        { action: "UPDATE", entityType: "School", entityId: school.id, entityLabel: school.name, before: school, after: restored, description: "Bulk change undone", schoolId: school.id },
        tx
      );
      await recordPlanChange(tx, school, restored, session.name || session.email, "Bulk change undone");
    });
  }
  return schools.length;
}

export function bulkResultMessage(action: BulkSchoolAction, changed: number, skipped: number) {
  return `Updated ${changed} school${changed === 1 ? "" : "s"}${skipped ? `; ${skipped} skipped (${action.kind === "extend" ? "no end date, or " : ""}already set)` : ""}.`;
}
