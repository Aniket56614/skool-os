import { Prisma } from "@prisma/client";

/**
 * Models whose rows always belong to exactly one school (a required
 * `schoolId`). Read from the schema, so a new model is covered the moment it
 * is added. Models with an optional `schoolId` (User, AuditLog, …) are left
 * out: a null there means a platform-level row, and some lookups on them are
 * deliberately cross-school (email uniqueness, finding Super Admins).
 */
export const TENANT_MODELS: ReadonlySet<string> = new Set(
  Prisma.dmmf.datamodel.models
    .filter((m) => m.fields.some((f) => f.name === "schoolId" && f.isRequired))
    .map((m) => m.name)
);

/** Operations whose `where` is narrowed to the current school. */
const FILTERED_OPERATIONS = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "delete",
  "deleteMany",
  "upsert",
]);

/** Operations whose `data` must not name another school. */
const WRITE_DATA_OPERATIONS = new Set(["create", "createMany", "createManyAndReturn", "update", "updateMany", "updateManyAndReturn"]);

export class CrossSchoolWriteError extends Error {
  constructor(model: string) {
    super(`Refused to write a ${model} record for another school.`);
  }
}

type Args = { where?: Record<string, unknown>; data?: unknown; create?: unknown; update?: unknown } & Record<string, unknown>;

function assertOwnSchool(model: string, data: unknown, schoolId: string) {
  for (const row of Array.isArray(data) ? data : [data]) {
    if (!row || typeof row !== "object") continue;
    const { schoolId: raw, school } = row as { schoolId?: unknown; school?: { connect?: { id?: unknown } } };
    // `schoolId: x` or `schoolId: { set: x }`, and the relation form `school: { connect: { id: x } }`.
    const value = raw && typeof raw === "object" && "set" in raw ? (raw as { set: unknown }).set : raw;
    const connected = school?.connect?.id;
    if ((value !== undefined && value !== schoolId) || (connected !== undefined && connected !== schoolId)) {
      throw new CrossSchoolWriteError(model);
    }
  }
}

/**
 * Narrows one Prisma call to `schoolId`: every lookup, update and delete on a
 * tenant model also has to match the school, and writes may not move a row to
 * (or create it in) another school. The caller's own `where` is kept as is and
 * the school is ANDed onto it, so unique lookups still work (`findUnique` and
 * friends accept extra filters) and a record from another school simply isn't
 * found. Returns the args unchanged for models that aren't per-school.
 */
export function scopeToSchool(model: string | undefined, operation: string, args: Args | undefined, schoolId: string): Args | undefined {
  if (!model || !TENANT_MODELS.has(model)) return args;
  const next: Args = { ...(args ?? {}) };

  if (FILTERED_OPERATIONS.has(operation)) {
    const where = next.where ?? {};
    const and = where.AND === undefined ? [] : Array.isArray(where.AND) ? where.AND : [where.AND];
    next.where = { ...where, AND: [...and, { schoolId }] };
  }
  if (WRITE_DATA_OPERATIONS.has(operation)) assertOwnSchool(model, next.data, schoolId);
  if (operation === "upsert") {
    assertOwnSchool(model, next.create, schoolId);
    assertOwnSchool(model, next.update, schoolId);
  }
  return next;
}
