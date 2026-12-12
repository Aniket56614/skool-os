import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

/** Same signals `src/lib/features.ts` treats as production (it can't be imported here: server-only). */
function isProduction() {
  const appEnv = process.env.APP_ENV?.trim().toLowerCase();
  if (appEnv) return appEnv === "production";
  return process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production";
}

async function main() {
  if (isProduction() && (!process.env.SEED_SUPER_ADMIN_EMAIL || !process.env.SEED_SUPER_ADMIN_PASSWORD)) {
    throw new Error(
      "Refusing to create the default Super Admin in production. Set SEED_SUPER_ADMIN_EMAIL and SEED_SUPER_ADMIN_PASSWORD."
    );
  }
  const email = process.env.SEED_SUPER_ADMIN_EMAIL ?? "superadmin@platform.local";
  const password = process.env.SEED_SUPER_ADMIN_PASSWORD ?? "ChangeMe123!";

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`Super Admin already exists: ${email}`);
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.user.create({
    data: {
      email,
      passwordHash,
      role: "SUPER_ADMIN",
      mustChangePassword: true,
    },
  });

  console.log("Super Admin account created:");
  console.log(`  Email:    ${email}`);
  // Only echo the built-in default; a password supplied via env shouldn't end up in deploy logs.
  console.log(`  Password: ${process.env.SEED_SUPER_ADMIN_PASSWORD ? "(from SEED_SUPER_ADMIN_PASSWORD)" : password}`);
  console.log("Log in and change this password immediately, then use the Schools page to onboard your first school.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
