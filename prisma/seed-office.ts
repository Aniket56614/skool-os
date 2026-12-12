/**
 * Adds admissions, certificate and payroll demo data to an already-seeded
 * Demo School (see prisma/office-seed.ts for what it creates).
 *
 *   npm run db:seed:office
 *
 * Safe to re-run. Demo School only; never run this against a real school.
 */
import { PrismaClient } from "@prisma/client";
import { seedOfficeData } from "./office-seed";

const prisma = new PrismaClient();

async function main() {
  const school = await prisma.school.findUnique({ where: { slug: "demo-school" } });
  if (!school) {
    console.log("No Demo School found. Run `npm run db:seed:demo` first.");
    process.exitCode = 1;
    return;
  }

  const result = await prisma.$transaction((tx) => seedOfficeData(tx, school.id), { timeout: 300_000, maxWait: 60_000 });
  console.log("Added to Demo School:", result);
  if (Object.values(result).every((n) => n === 0)) console.log("Everything was already there. Nothing to do.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
