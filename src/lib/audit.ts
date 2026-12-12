import "server-only";

import { Prisma, type AuditAction } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { SessionPayload } from "@/lib/auth/session";

/**
 * Change audit: who created, updated or deleted what. Only data changes are
 * recorded — never page views, exports, or sign-in/sign-out.
 *
 * Call `recordAudit` from the server action that makes the change, passing the
 * transaction client (`tx`) when the change runs inside `$transaction` so the
 * audit row commits or rolls back together with it. For array-form
 * transactions, add `prisma.auditLog.createMany({ data: auditRows(...) })` to
 * the array instead.
 */

export type AuditActor = Pick<SessionPayload, "userId" | "name" | "role" | "schoolId" | "impersonatorId">;

export type AuditChange = {
  action: AuditAction;
  /** Prisma model name of the changed record, e.g. "FeePayment". */
  entityType: string;
  entityId?: string | null;
  /** Human-readable name of the record (student name, receipt number, …). */
  entityLabel?: string | null;
  /** The record before the change (UPDATE/DELETE). */
  before?: object | null;
  /** The record after the change (CREATE/UPDATE). */
  after?: object | null;
  description?: string | null;
  /** Defaults to the actor's school. */
  schoolId?: string | null;
};

/** Never worth showing as a change on its own. */
const IGNORED_FIELDS = new Set(["updatedAt"]);
/** Recorded as changed, but the value itself is never stored. */
const REDACTED_FIELDS = new Set(["passwordHash", "tokenHash", "codeHash"]);

type Snapshot = Record<string, Prisma.JsonValue>;

/**
 * Flattens a Prisma row into plain JSON (Decimal → string, Date → ISO string)
 * and keeps only its own scalar columns: included relations are dropped so a
 * row fetched with `include` doesn't drag half the database into the log.
 */
function snapshot(value: object | null | undefined): Snapshot | null {
  if (!value) return null;
  // Money columns are Decimals; store them as numbers so a Decimal from the
  // database and a number from a form compare equal.
  const json = JSON.parse(
    JSON.stringify(value, function (this: Record<string, unknown>, key, v) {
      return Prisma.Decimal.isDecimal(this[key]) ? Number(this[key]) : v;
    })
  ) as Record<string, Prisma.JsonValue>;
  const out: Snapshot = {};
  for (const [key, v] of Object.entries(json)) {
    if (IGNORED_FIELDS.has(key)) continue;
    const isRelation =
      (v !== null && typeof v === "object" && !Array.isArray(v)) ||
      (Array.isArray(v) && v.some((x) => x !== null && typeof x === "object"));
    if (isRelation) continue;
    out[key] = REDACTED_FIELDS.has(key) ? "[redacted]" : v;
  }
  return out;
}

/** The fields whose value differs, as parallel before/after objects. */
export function diffFields(before: object | null | undefined, after: object | null | undefined) {
  const prev = snapshot(before) ?? {};
  const next = snapshot(after) ?? {};
  const previousValue: Snapshot = {};
  const newValue: Snapshot = {};
  for (const key of new Set([...Object.keys(prev), ...Object.keys(next)])) {
    // A redacted field reads "[redacted]" on both sides, so compare the raw values.
    const changed = REDACTED_FIELDS.has(key)
      ? JSON.stringify((before as Record<string, unknown>)?.[key]) !== JSON.stringify((after as Record<string, unknown>)?.[key])
      : JSON.stringify(prev[key]) !== JSON.stringify(next[key]);
    if (!changed || !(key in next)) continue;
    previousValue[key] = prev[key] ?? null;
    newValue[key] = next[key] ?? null;
  }
  return { previousValue, newValue, changed: Object.keys(newValue).length > 0 };
}

/**
 * Turns changes into AuditLog rows. An UPDATE whose before/after are both
 * given but identical (ignoring `updatedAt`) produces no row.
 */
export function auditRows(actor: AuditActor, changes: AuditChange | AuditChange[]): Prisma.AuditLogCreateManyInput[] {
  const rows: Prisma.AuditLogCreateManyInput[] = [];
  for (const change of Array.isArray(changes) ? changes : [changes]) {
    let previousValue: Snapshot | null = null;
    let newValue: Snapshot | null = null;

    if (change.action === "UPDATE" && change.before && change.after) {
      const diff = diffFields(change.before, change.after);
      if (!diff.changed) continue;
      previousValue = diff.previousValue;
      newValue = diff.newValue;
    } else {
      previousValue = change.action === "CREATE" ? null : snapshot(change.before);
      newValue = change.action === "DELETE" ? null : snapshot(change.after);
    }

    rows.push({
      schoolId: change.schoolId !== undefined ? change.schoolId : actor.schoolId,
      userId: actor.userId,
      userName: actor.name,
      userRole: actor.role,
      impersonatorId: actor.impersonatorId ?? null,
      action: change.action,
      entityType: change.entityType,
      entityId: change.entityId ?? null,
      entityLabel: change.entityLabel ?? null,
      previousValue: previousValue ?? undefined,
      newValue: newValue ?? undefined,
      description: change.description ?? null,
    });
  }
  return rows;
}

type AuditDb = { auditLog: Pick<Prisma.TransactionClient["auditLog"], "createMany"> };

/**
 * Writes the audit row(s) for a change.
 *
 * Inside a transaction (pass `tx`) a failure here fails the transaction, so a
 * change is never committed without its audit row. Outside one, the change has
 * already been saved, so a failure is logged rather than reported to the user
 * as if their change had not happened.
 */
export async function recordAudit(
  actor: AuditActor,
  changes: AuditChange | AuditChange[],
  db: AuditDb = prisma
): Promise<void> {
  const data = auditRows(actor, changes);
  if (data.length === 0) return;
  if (db !== prisma) {
    await db.auditLog.createMany({ data });
    return;
  }
  try {
    await db.auditLog.createMany({ data });
  } catch (err) {
    console.error("[audit] failed to record change", data, err);
  }
}

/** "First Last" for Student/Staff/Guardian rows. */
export function personLabel(p: { firstName: string; lastName: string } | null | undefined): string | null {
  return p ? `${p.firstName} ${p.lastName}`.trim() : null;
}
