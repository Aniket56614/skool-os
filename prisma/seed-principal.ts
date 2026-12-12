/**
 * Adds the principal's-toolkit demo data (calendar, PTMs, conduct, lesson
 * plans, observations, co-scholastic grades, cover, family requests) to an
 * already-seeded Demo School. See prisma/principal-seed.ts.
 *
 *   npm run db:seed:principal
 *
 * Safe to re-run. Demo School only; never run this against a real school.
 */
import { PrismaClient } from "@prisma/client";
import { runAlertScan } from "../src/lib/alerts/engine";
import { seedPrincipalToolkit } from "./principal-seed";

const prisma = new PrismaClient();

async function main() {
  const school = await prisma.school.findUnique({ where: { slug: "demo-school" } });
  if (!school) {
    console.log("No Demo School found. Run `npm run db:seed:demo` first.");
    process.exitCode = 1;
    return;
  }

  const result = await prisma.$transaction((tx) => seedPrincipalToolkit(tx, school.id), { timeout: 300_000, maxWait: 60_000 });
  console.log("Added to Demo School:", result);
  if (Object.values(result).every((n) => n === 0)) {
    console.log("Everything was already there. Nothing to do.");
    return;
  }
  // Raises the behaviour-concern alert for the student with repeated concerns.
  console.log("Alerts:", await runAlertScan(school.id));
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
