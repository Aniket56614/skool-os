import "server-only";

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { prisma } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";

/**
 * A school's data as a ZIP with one CSV per table, and back again.
 *
 * Export: every table that carries the school's id, plus the child tables
 * that only reach the school through a parent (guardian links, fee
 * allocations, ticket messages…). Restore: rebuilds a deleted school from
 * such a ZIP, parents before children, in one transaction.
 */

type Model = Prisma.DMMF.Model;
type Field = Prisma.DMMF.Field;
type Delegate = {
  findMany: (args: object) => Promise<Record<string, unknown>[]>;
  createMany: (args: { data: Record<string, unknown>[]; skipDuplicates?: boolean }) => Promise<unknown>;
};

/** Never exported, whatever table they're in. */
const SECRET_FIELDS = new Set(["passwordHash", "totpSecret", "totpRecoveryCodes", "tokenHash"]);
/** Platform-wide or transient tables, never part of a school's data. */
const NOT_SCHOOL_DATA = new Set(["PlanPrice", "CronRun", "RateLimit", "PlatformAnnouncement", "PlatformSettings", "SavedReply", "PasswordResetToken"]);

/** Tables whose rows outlive a deleted school (its link set null), e.g. plan history kept for churn figures. */
const SURVIVES_DELETION = new Set(["SchoolPlanEvent", "TrialRequest"]);

const MODELS = Prisma.dmmf.datamodel.models;
const byName = new Map(MODELS.map((m) => [m.name, m]));
const hasSchoolId = (m: Model) => m.fields.some((f) => f.name === "schoolId" && f.kind === "scalar");
const columnsOf = (m: Model) => m.fields.filter((f) => (f.kind === "scalar" || f.kind === "enum") && !SECRET_FIELDS.has(f.name));
const delegateFor = (db: unknown, m: Model) => (db as Record<string, Delegate>)[m.name.charAt(0).toLowerCase() + m.name.slice(1)];

/** Relations whose foreign key lives on this model. */
const foreignKeys = (m: Model) => m.fields.filter((f) => f.kind === "object" && f.relationFromFields?.length);

/** How to find a model's rows for one school: by its own schoolId, or through a parent that has one. */
function schoolFilter(m: Model, schoolId: string): object | null {
  if (m.name === "School") return { id: schoolId };
  if (hasSchoolId(m)) return { schoolId };
  const parent = foreignKeys(m).find((f) => f.isRequired && hasSchoolId(byName.get(f.type)!));
  return parent ? { [parent.name]: { schoolId } } : null;
}

/** Every table in a school's data, parents before children (School first). */
function tablesInOrder(): Model[] {
  const included = MODELS.filter((m) => !NOT_SCHOOL_DATA.has(m.name) && schoolFilter(m, "x"));
  const names = new Set(included.map((m) => m.name));
  const order: Model[] = [];
  const done = new Set<string>();
  const visit = (m: Model) => {
    if (done.has(m.name)) return;
    done.add(m.name);
    // School → current academic year is the one cycle; it is filled in after the import.
    if (m.name !== "School") for (const f of foreignKeys(m)) if (names.has(f.type) && f.type !== m.name) visit(byName.get(f.type)!);
    order.push(m);
  };
  included.forEach(visit);
  return order;
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text =
    value instanceof Date
      ? value.toISOString()
      : value instanceof Prisma.Decimal
        ? value.toString()
        : typeof value === "object"
          ? JSON.stringify(value)
          : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsv(rows: Record<string, unknown>[], columns: string[]): string {
  return [columns.join(","), ...rows.map((r) => columns.map((c) => csvCell(r[c])).join(","))].join("\r\n");
}

/** RFC 4180-style parser: quoted cells may hold commas, quotes ("") and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Signature
// ---------------------------------------------------------------------------

/** Holds the export's signature; not a table. */
const SIGNATURE_FILE = "signature.txt";

/**
 * Keyed signature over every table file in an export, so a restore only
 * accepts a ZIP this server produced, unchanged: an edited archive could
 * otherwise add logins or rewrite a school's records on the way back in.
 */
function signTables(files: Record<string, Uint8Array>): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 16) throw new Error("AUTH_SECRET is missing or too short.");
  const hmac = createHmac("sha256", secret).update("school-export\n");
  for (const name of Object.keys(files).filter((n) => n !== SIGNATURE_FILE).sort()) {
    hmac.update(`${name}\0${createHash("sha256").update(files[name]).digest("hex")}\n`);
  }
  return hmac.digest("base64url");
}

function hasValidSignature(files: Record<string, Uint8Array>): boolean {
  const stored = files[SIGNATURE_FILE];
  if (!stored) return false;
  const given = Buffer.from(strFromU8(stored).trim());
  const expected = Buffer.from(signTables(files));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

/** The school's data as ZIP bytes. Tables are read one at a time (the pooler is small). */
export async function exportSchool(schoolId: string): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  for (const model of tablesInOrder()) {
    const rows = await delegateFor(prisma, model).findMany({ where: schoolFilter(model, schoolId)! });
    if (rows.length > 0) files[`${model.name}.csv`] = strToU8(toCsv(rows, columnsOf(model).map((f) => f.name)));
  }
  files[SIGNATURE_FILE] = strToU8(signTables(files));
  return zipSync(files, { level: 6 });
}

// ---------------------------------------------------------------------------
// Restore
// ---------------------------------------------------------------------------

/** Turns one CSV cell back into the column's value. Empty cells are null for optional columns. */
function fromCell(raw: string, field: Field): unknown {
  if (field.isList) return raw === "" ? [] : JSON.parse(raw);
  // Prisma wants an explicit database NULL for an empty Json column.
  if (field.type === "Json" && raw === "") return Prisma.DbNull;
  if (raw === "" && !field.isRequired) return null;
  switch (field.type) {
    case "Int":
      return Number.parseInt(raw, 10);
    case "Float":
      return Number(raw);
    case "BigInt":
      return BigInt(raw);
    case "Decimal":
      return raw;
    case "Boolean":
      return raw === "true";
    case "DateTime":
      return new Date(raw);
    case "Json":
      return JSON.parse(raw);
    default:
      return raw;
  }
}

export type RestoreSummary = { schoolId: string; schoolName: string; tables: number; rows: number; dropped: Record<string, number>; usersReset: number };

export class RestoreError extends Error {}

/** Most a restore unpacks, so a crafted ZIP (a "zip bomb") can't exhaust the server's memory. */
export const MAX_RESTORE_BYTES = 256 * 1024 * 1024;

/**
 * Rebuilds a school from an export ZIP, inside one transaction. Refuses if the
 * school (or any of its login emails) still exists. Logins come back with a
 * new random password and must change it; the school
 * comes back deactivated so a Super Admin can check it before switching it on.
 * Rows pointing at someone outside the school who no longer exists (e.g. a
 * removed Super Admin) are kept with that link cleared, or dropped when the
 * link is required.
 *
 * `within` runs it inside the caller's transaction instead (used to test a
 * delete-and-restore round trip and roll it back).
 */
export async function restoreSchool(zip: Uint8Array, within?: Prisma.TransactionClient): Promise<RestoreSummary> {
  const db = within ?? prisma;
  const wanted = new Set([SIGNATURE_FILE, ...tablesInOrder().map((m) => `${m.name}.csv`)]);
  let unpacked = 0;
  let files: Record<string, Uint8Array>;
  try {
    // Only the files a restore reads, and only while the running total stays
    // under the cap. Sizes come from the ZIP's index and are checked before
    // inflating; fflate never writes past the declared size.
    files = unzipSync(zip, {
      filter: (f) => wanted.has(f.name) && (unpacked += f.originalSize) <= MAX_RESTORE_BYTES,
    });
  } catch {
    throw new RestoreError("That file isn't a ZIP export.");
  }
  if (unpacked > MAX_RESTORE_BYTES) throw new RestoreError("That ZIP is too large to restore.");
  if (!hasValidSignature(files)) {
    throw new RestoreError("This ZIP can't be restored: it wasn't exported by this server, or it was changed after it was exported.");
  }
  const tables = new Map<string, Record<string, unknown>[]>();
  for (const model of tablesInOrder()) {
    const file = files[`${model.name}.csv`];
    if (!file) continue;
    const [header, ...lines] = parseCsv(strFromU8(file));
    const fields = new Map(columnsOf(model).map((f) => [f.name, f]));
    tables.set(
      model.name,
      lines
        .filter((l) => l.length > 1 || l[0] !== "")
        .map((cells) => {
          const row: Record<string, unknown> = {};
          header.forEach((col, i) => {
            const field = fields.get(col);
            if (field) row[col] = fromCell(cells[i] ?? "", field);
          });
          return row;
        })
    );
  }
  const school = tables.get("School")?.[0];
  if (!school || typeof school.id !== "string") throw new RestoreError("This ZIP has no School.csv, so it isn't a school export.");
  const schoolId = school.id;
  const users = tables.get("User") ?? [];
  // An export only ever holds the school's own logins, never a Super Admin.
  if (users.some((u) => u.role === "SUPER_ADMIN" || u.platformRole != null || u.schoolId !== schoolId)) {
    throw new RestoreError("This export has logins that don't belong to the school, so it can't be restored.");
  }

  const [existing, slugTaken] = await Promise.all([
    db.school.findUnique({ where: { id: schoolId }, select: { id: true } }),
    db.school.findUnique({ where: { slug: String(school.slug) }, select: { id: true } }),
  ]);
  if (existing) throw new RestoreError("This school still exists. Restoring is only for schools that have been permanently deleted.");
  if (slugTaken) throw new RestoreError(`Another school now uses the address /${String(school.slug)}.`);
  const taken = await db.user.findMany({ where: { email: { in: users.map((u) => String(u.email)) } }, select: { email: true } });
  if (taken.length) {
    const list = taken.slice(0, 5).map((u) => u.email).join(", ");
    throw new RestoreError(`These login emails are now used by other accounts: ${list}${taken.length > 5 ? "…" : ""}.`);
  }

  // Ids present per table, to check every link before inserting.
  const ids = new Map<string, Set<unknown>>([...tables].map(([name, rows]) => [name, new Set(rows.map((r) => r.id))]));
  // Links to logins outside the school (Super Admins) are fine if that account still exists.
  const outsideUserIds = new Set<unknown>();
  const refs = new Set<string>();
  for (const [name, rows] of tables) {
    for (const fk of foreignKeys(byName.get(name)!)) {
      if (fk.type !== "User") continue;
      for (const r of rows) {
        const v = r[fk.relationFromFields![0]];
        if (typeof v === "string" && !ids.get("User")?.has(v)) refs.add(v);
      }
    }
  }
  if (refs.size) for (const u of await db.user.findMany({ where: { id: { in: [...refs] } }, select: { id: true } })) outsideUserIds.add(u.id);

  const dropped: Record<string, number> = {};
  const temporaryPassword = await hashPassword(randomBytes(24).toString("base64url"));
  let total = 0;

  const write = async (tx: Prisma.TransactionClient) => {
    for (const model of tablesInOrder()) {
      let rows = tables.get(model.name);
      if (!rows?.length) continue;
      if (model.name === "School") rows = [{ ...rows[0], currentAcademicYearId: null, isActive: false, deletionScheduledAt: null }];
      if (model.name === "User") rows = rows.map((u) => ({ ...u, passwordHash: temporaryPassword, mustChangePassword: true, totpEnabledAt: null, sessionEpoch: 0 }));

      // Clear (or drop rows with) links to records that aren't there.
      const kept: Record<string, unknown>[] = [];
      for (const row of rows) {
        let keep = true;
        for (const fk of model.name === "School" ? [] : foreignKeys(model)) {
          const value = row[fk.relationFromFields![0]];
          if (value === null || value === undefined) continue;
          if (ids.get(fk.type)?.has(value) || (fk.type === "User" && outsideUserIds.has(value))) continue;
          if (fk.isRequired) {
            keep = false;
            break;
          }
          for (const c of fk.relationFromFields!) row[c] = null;
        }
        if (keep) kept.push(row);
        else dropped[model.name] = (dropped[model.name] ?? 0) + 1;
      }
      if (dropped[model.name]) ids.set(model.name, new Set(kept.map((r) => r.id)));

      const delegate = delegateFor(tx, model);
      const survivor = SURVIVES_DELETION.has(model.name);
      for (let i = 0; i < kept.length; i += 1000) await delegate.createMany({ data: kept.slice(i, i + 1000), ...(survivor ? { skipDuplicates: true } : {}) });
      // Rows kept after the deletion (school link cleared) are linked back rather than inserted twice.
      if (survivor) {
        await (tx as unknown as Record<string, { updateMany: (a: object) => Promise<unknown> }>)[model.name[0].toLowerCase() + model.name.slice(1)].updateMany({
          where: { id: { in: kept.map((r) => r.id) }, schoolId: null },
          data: { schoolId },
        });
      }
      total += kept.length;
    }
    if (school.currentAcademicYearId && ids.get("AcademicYear")?.has(school.currentAcademicYearId)) {
      await tx.school.update({ where: { id: schoolId }, data: { currentAcademicYearId: String(school.currentAcademicYearId) } });
    }
  };
  if (within) await write(within);
  else await prisma.$transaction(write, { timeout: 280_000, maxWait: 20_000 });

  return { schoolId, schoolName: String(school.name), tables: tables.size, rows: total, dropped, usersReset: users.length };
}
