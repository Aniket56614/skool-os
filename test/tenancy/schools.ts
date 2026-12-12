import { Prisma } from "@prisma/client";

type Model = Prisma.DMMF.Model;

/**
 * The schools in the suite. The Demo School is seeded by `prisma/seed-demo.ts`
 * (every module filled); the others are copies of it in which every id gets
 * the school's suffix and every name its marker, so a row that crosses
 * schools is recognisable in any output, by id or by name.
 */
export const TEMPLATE_SLUG = "demo-school";
export const CLONES = [
  { tag: "ALPHA", suffix: "_alpha", slug: "alpha-school" },
  { tag: "BETA", suffix: "_beta", slug: "beta-school" },
  { tag: "GAMMA", suffix: "_gamma", slug: "gamma-school" },
] as const;
export type CloneTag = (typeof CLONES)[number]["tag"];

/** Text columns that get the school's marker, e.g. "Aarav" → "BETA_Aarav". */
export const MARKED_FIELDS = new Set(["firstName", "lastName", "name", "title", "fatherName", "motherName", "guardianName", "studentName", "description"]);
export const marker = (tag: string) => `${tag}_`;
export const cloneEmail = (tag: string, email: string) => `${tag.toLowerCase()}.${email}`;

/** Platform tables, not one school's data. */
const NOT_SCHOOL_DATA = new Set(["PlanPrice", "CronRun", "RateLimit", "PlatformAnnouncement", "PlatformSettings", "SavedReply", "PasswordResetToken", "ReleaseNote", "PlatformNotification", "PlatformApproval"]);

export const MODELS = Prisma.dmmf.datamodel.models;
export const byName = new Map(MODELS.map((m) => [m.name, m]));
export const hasSchoolId = (m: Model) => m.fields.some((f) => f.name === "schoolId" && f.kind === "scalar");
export const foreignKeys = (m: Model) => m.fields.filter((f) => f.kind === "object" && f.relationFromFields?.length);
export const delegateName = (m: Model) => m.name.charAt(0).toLowerCase() + m.name.slice(1);

/** Rows of `m` that belong to `schoolId`: by its own schoolId, or through a required parent that has one. */
export function schoolFilter(m: Model, schoolId: string): object | null {
  if (m.name === "School") return { id: schoolId };
  if (hasSchoolId(m)) return { schoolId };
  const parent = foreignKeys(m).find((f) => f.isRequired && hasSchoolId(byName.get(f.type)!));
  return parent ? { [parent.name]: { schoolId } } : null;
}

/** Every per-school table, parents before children (School first). */
export function tablesInOrder(): Model[] {
  const included = MODELS.filter((m) => !NOT_SCHOOL_DATA.has(m.name) && schoolFilter(m, "x"));
  const names = new Set(included.map((m) => m.name));
  const order: Model[] = [];
  const done = new Set<string>();
  const visit = (m: Model) => {
    if (done.has(m.name)) return;
    done.add(m.name);
    if (m.name !== "School") for (const f of foreignKeys(m)) if (names.has(f.type) && f.type !== m.name) visit(byName.get(f.type)!);
    order.push(m);
  };
  included.forEach(visit);
  return order;
}
