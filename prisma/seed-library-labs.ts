/**
 * Adds library and lab demo data to the Demo School: 100 books in 14 sections,
 * loans, 6 labs with equipment and bookings, plus a librarian and a lab
 * assistant login if they don't exist yet.
 *
 *   npm run db:seed:library
 *
 * Safe to re-run (see prisma/library-labs-seed.ts). Demo School only; never
 * run this against a real school.
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { seedLibraryAndLabs } from "./library-labs-seed";

const prisma = new PrismaClient();
const DEMO_PASSWORD = "Demo@12345";
const EMAIL_DOMAIN = "demo-school.local";

async function main() {
  const school = await prisma.school.findUnique({ where: { slug: "demo-school" } });
  if (!school) {
    console.log("No Demo School found. Run `npm run db:seed:demo` first.");
    process.exitCode = 1;
    return;
  }

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const result = await prisma.$transaction((tx) => seedLibraryAndLabs(tx, school.id, { passwordHash, emailDomain: EMAIL_DOMAIN }), {
    timeout: 300_000,
    maxWait: 60_000,
  });
  console.log("Added to Demo School:", result);
  if (result.librarianCreated || result.labAssistantCreated) {
    console.log(`New logins use the password ${DEMO_PASSWORD}:`);
    if (result.librarianCreated) console.log(`  librarian      lata.deshmukh@${EMAIL_DOMAIN}`);
    if (result.labAssistantCreated) console.log(`  lab assistant  manish.pawar@${EMAIL_DOMAIN}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
