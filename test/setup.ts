// Tests must never reach a real database. Point Prisma at a port nothing
// listens on, so a test that forgets to mock `@/lib/db` fails fast instead of
// reading or writing the hosted Postgres configured in .env.
process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/unreachable";
process.env.DIRECT_URL = process.env.DATABASE_URL;
