/**
 * Copies the seeded Demo School into the suite's other schools (see
 * `schools.ts`). Run by the global setup against the throwaway database only.
 */
import { PrismaClient, type Prisma } from "@prisma/client";
import { CLONES, MARKED_FIELDS, TEMPLATE_SLUG, cloneEmail, delegateName, foreignKeys, marker, schoolFilter, tablesInOrder } from "./schools";

type Row = Record<string, unknown>;
type Delegate = { findMany: (a: object) => Promise<Row[]>; createMany: (a: object) => Promise<unknown> };

const prisma = new PrismaClient();
const ID_TOKEN = /[A-Za-z0-9-]{20,40}/g;

async function main() {
  if (!/127\.0\.0\.1|localhost/.test(process.env.DATABASE_URL ?? "")) throw new Error("Refusing to clone schools outside the local test database.");
  const template = await prisma.school.findUniqueOrThrow({ where: { slug: TEMPLATE_SLUG } });
  const delegates = prisma as unknown as Record<string, Delegate>;

  const tables: [Prisma.DMMF.Model, Row[]][] = [];
  const templateIds = new Set<string>();
  for (const model of tablesInOrder()) {
    const rows = await delegates[delegateName(model)].findMany({ where: schoolFilter(model, template.id)! });
    for (const r of rows) if (typeof r.id === "string") templateIds.add(r.id);
    tables.push([model, rows]);
  }

  for (const clone of CLONES) {
    const id = (v: unknown) => (typeof v === "string" && templateIds.has(v) ? v + clone.suffix : v);
    // Ids inside text and JSON (alert links like /conduct?student=…, audit before/after) move with the rows they point at.
    const ids = (text: string) => text.replace(ID_TOKEN, (t) => (templateIds.has(t) ? t + clone.suffix : t));
    const json = (v: unknown) => (v === null || v === undefined ? v : JSON.parse(ids(JSON.stringify(v))));

    for (const [model, rows] of tables) {
      if (rows.length === 0) continue;
      const fkColumns = new Set(foreignKeys(model).flatMap((f) => f.relationFromFields!));
      const copies = rows.map((row) => {
        const out: Row = {};
        for (const f of model.fields) {
          if (f.kind === "object" || !(f.name in row)) continue;
          let v = row[f.name];
          if (f.isId || fkColumns.has(f.name)) v = id(v);
          else if (f.type === "Json") v = json(v) ?? undefined;
          else if (Array.isArray(v)) v = v.map((x) => (typeof x === "string" ? ids(x) : x));
          else if (typeof v === "string" && f.name === "email") v = cloneEmail(clone.tag, v);
          else if (typeof v === "string" && f.isUnique) v = v + clone.suffix;
          else if (typeof v === "string" && MARKED_FIELDS.has(f.name) && v) v = marker(clone.tag) + ids(v);
          else if (typeof v === "string") v = ids(v);
          out[f.name] = v;
        }
        if (model.name === "School") Object.assign(out, { slug: clone.slug, name: `${clone.tag}_Public School`, currentAcademicYearId: null });
        return out;
      });
      const delegate = delegates[delegateName(model)];
      for (let i = 0; i < copies.length; i += 1000) await delegate.createMany({ data: copies.slice(i, i + 1000) });
    }
    if (template.currentAcademicYearId) {
      await prisma.school.update({ where: { slug: clone.slug }, data: { currentAcademicYearId: template.currentAcademicYearId + clone.suffix } });
    }
    console.log(`Cloned the Demo School into ${clone.tag} (${tables.reduce((n, [, r]) => n + r.length, 0)} rows).`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
